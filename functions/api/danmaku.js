/* ===== functions/api/danmaku.js —— 视频弹幕（D1） =====
   GET  /api/danmaku?slug=<slug>                        → { ready, list:[{id,t,text,mode,color,nick,date}] }
   POST /api/danmaku  {slug,t,text,mode,color,nick}      → { ok:true, item:{...} }
   ★ 表是**懒建**的（CREATE TABLE IF NOT EXISTS，每个 isolate 只跑一次）——
     不用去 D1 控制台手写 SQL。万一建不出来（没绑 D1 / 权限问题），
     GET 返回 ready:false、POST 给一句人话错误，前端不会崩。
   ★ 身份沿用评论区那一套：登录了（cookie blog_auth → KV session:<token>）用账号，
     没登录就退到昵称；两者都查一次 users.banned。
   ★ 限流用 KV（跟 admlock 一个思路）：3 秒一条 + 每分钟 12 条。 */
const TEXT_MAX = 50;
const COLORS = ['#ffffff', '#ff5c5c', '#ffa53b', '#ffd21e', '#7ee787', '#4cc9f0', '#8ab4f8', '#c792ea', '#ff9de2'];
const MODES = { scroll: 1, top: 1, bottom: 1 };
const MAX_ROWS = 3000;

function json(d, status = 200) {
  return new Response(JSON.stringify(d), {
    status: status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
function clean(s, n) { return String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n); }

/* 懒建表：一个 isolate 只跑一次 */
let SCHEMA_DONE = false;
async function ensure(D1) {
  if (SCHEMA_DONE) return true;
  try {
    await D1.prepare('CREATE TABLE IF NOT EXISTS danmaku ('
      + 'id TEXT PRIMARY KEY, slug TEXT NOT NULL, t REAL NOT NULL, text TEXT NOT NULL, '
      + 'mode TEXT, color TEXT, uid TEXT, nick TEXT, date TEXT, created_at INTEGER)').run();
    try { await D1.prepare('CREATE INDEX IF NOT EXISTS idx_danmaku_slug ON danmaku (slug, t)').run(); } catch (e) {}
    SCHEMA_DONE = true;
    return true;
  } catch (e) {
    console.error('danmaku-schema:', e);
    return false;
  }
}
async function sessionOf(env, request) {
  try {
    const tk = cookieOf(request, 'blog_auth');
    if (!tk || !env.BLOG_KV) return null;
    const s = await env.BLOG_KV.get('session:' + tk);
    return s ? JSON.parse(s) : null;
  } catch (e) { return null; }
}

export async function onRequest(context) {
  const { env, request } = context;
  const D1 = env.DB;
  if (!D1) return json({ error: '没有绑定 D1' }, 500);

  /* ---------- 取列表 ---------- */
  if (request.method === 'GET') {
    const slug = clean(new URL(request.url).searchParams.get('slug'), 120);
    if (!slug) return json({ error: '缺少 slug' }, 400);
    if (!(await ensure(D1))) return json({ ready: false, list: [] });
    try {
      const r = await D1.prepare('SELECT id, t, text, mode, color, nick, date FROM danmaku WHERE slug = ? ORDER BY t ASC LIMIT ' + MAX_ROWS).bind(slug).all();
      return json({ ready: true, list: r.results || [] });
    } catch (e) {
      console.error('danmaku-get:', e);
      return json({ ready: false, list: [] });
    }
  }

  /* ---------- 发一条 ---------- */
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }
    const slug = clean(body.slug, 120);
    const text = clean(body.text, TEXT_MAX + 20);
    if (!slug) return json({ error: '缺少 slug' }, 400);
    if (!text) return json({ error: '弹幕不能为空' }, 400);
    if (text.length > TEXT_MAX) return json({ error: '弹幕最多 ' + TEXT_MAX + ' 个字' }, 400);
    let t = Number(body.t);
    if (!isFinite(t) || t < 0) t = 0;
    if (t > 86400) t = 86400;
    const mode = MODES[body.mode] ? body.mode : 'scroll';
    const cRaw = String(body.color || '').toLowerCase();
    const color = COLORS.indexOf(cRaw) >= 0 ? cRaw : '#ffffff';

    const sess = await sessionOf(env, request);
    let uid = '', nick = clean(body.nick, 20) || '匿名';
    if (sess && sess.uid) {
      uid = String(sess.uid).slice(0, 64);
      try {
        const u = await D1.prepare('SELECT nick, banned FROM users WHERE uid = ?').bind(uid).first();
        if (u) {
          if (u.banned) return json({ error: '账号已被封禁，无法发弹幕' }, 403);
          nick = u.nick || nick;
        } else {
          return json({ error: '账号不存在或已注销，请重新登录' }, 403);
        }
      } catch (e) {}
    } else {
      try {
        const nu = await D1.prepare('SELECT banned FROM users WHERE uid = ?').bind('n:' + nick).first();
        if (nu && nu.banned) return json({ error: '该昵称已被封禁，无法发弹幕' }, 403);
      } catch (e) {}
    }

    /* 限流 */
    const ip = request.headers.get('CF-Connecting-IP') || 'x';
    const rk = 'dmrl:' + (uid || ip);
    let rl = {};
    if (env.BLOG_KV) {
      try { rl = JSON.parse((await env.BLOG_KV.get(rk)) || '{}'); } catch (e) { rl = {}; }
      const now = Date.now();
      if (rl.last && now - rl.last < 3000) {
        return json({ error: '发太快啦，' + Math.ceil((3000 - (now - rl.last)) / 1000) + ' 秒后再试' }, 429);
      }
      if (!rl.win || now - rl.win > 60000) { rl.win = now; rl.n = 0; }
      if ((rl.n || 0) >= 12) return json({ error: '每分钟最多 12 条弹幕' }, 429);
      rl.n = (rl.n || 0) + 1; rl.last = now;
      try { await env.BLOG_KV.put(rk, JSON.stringify(rl), { expirationTtl: 120 }); } catch (e) {}
    }

    if (!(await ensure(D1))) return json({ error: '弹幕表没建起来（检查 D1 绑定）' }, 500);
    const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
             : (String(Date.now()) + Math.random().toString(16).slice(2));
    const date = new Date().toISOString();
    try {
      await D1.prepare('INSERT INTO danmaku (id, slug, t, text, mode, color, uid, nick, date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, slug, t, text, mode, color, uid, nick, date, Date.now()).run();
    } catch (e) {
      console.error('danmaku-insert:', e);
      return json({ error: '写入失败，请稍后再试' }, 500);
    }
    return json({ ok: true, item: { id: id, t: t, text: text, mode: mode, color: color, nick: nick, date: date } });
  }

  return json({ error: 'method not allowed' }, 405);
}
