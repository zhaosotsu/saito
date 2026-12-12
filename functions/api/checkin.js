/* ===== functions/api/checkin.js —— 纪念日事件打卡（2026-11-11） =====
   用途：**首页日历里的纪念日事件**打卡（以前挂在文章页，2026-11-11 按要求挪走）。
         `slug` 传的是事件 key：`ev:<月>-<日>:<事件名>`（不是什么文章 slug）；
         一个身份（登录 uid 或游客设备标识）对同一个事件**每天只能打一次**。

   身份口径（跟评论区保持一致，但更轻）：
   · 已登录：cookie blog_auth → KV session:<token> → users.uid；昵称取 users.nick。
     封禁账号直接拒绝，别让旧 session 继续刷。
   · 游客：前端 localStorage 里的随机设备 id（`did`，8–40 位字母数字），存成 `d:<did>`。
     设备 id 可以被伪造，所以 POST 另按 IP 每分钟限流；打卡本身不带正文，没有内容风险。

   表 `checkins` **懒建**（官方 D1 每 isolate 只跑一次 CREATE TABLE IF NOT EXISTS）：
     id / slug / who / nick / date / created_at
     UNIQUE(slug, who, date) —— 一天一条靠索引兜底，不用先查后写。
   `date` 一律按**北京时间**切（跟日报口径一致，见 src/digest.js）。

   GET  ?slug=<slug>&did=<设备id>   → 汇总（累计 / 今日 / 旅人数 / 我的连续天数 / 最近打卡）
   POST {slug, did}                 → 打一次卡，返回同样的汇总 + already 标记
*/
import { bumpRate } from '../../src/rl.js';

let READY = 0;   /* 0=没试过 1=就绪 -1=建表失败 */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}

/* 北京日期 YYYY-MM-DD：读 UTC 字段，跟设备时区无关 */
function bjDate(offsetDays) {
  const d = new Date(Date.now() + 8 * 3600000 + (offsetDays || 0) * 86400000);
  return d.toISOString().slice(0, 10);
}

async function ensure(DB) {
  if (READY === 1) return true;
  if (READY === -1) return false;
  try {
    await DB.prepare(
      'CREATE TABLE IF NOT EXISTS checkins (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ' +
      'slug TEXT NOT NULL, ' +
      'who TEXT NOT NULL, ' +
      'nick TEXT, ' +
      'date TEXT NOT NULL, ' +
      'created_at TEXT)'
    ).run();
    await DB.prepare(
      'CREATE UNIQUE INDEX IF NOT EXISTS ux_checkins ON checkins(slug, who, date)'
    ).run();
    await DB.prepare(
      'CREATE INDEX IF NOT EXISTS ix_checkins_slug ON checkins(slug, date)'
    ).run();
    READY = 1;
    return true;
  } catch (e) {
    console.error('checkin-ddl:', e);
    READY = -1;
    return false;
  }
}

/* 解析身份：登录优先，退化到游客设备 id。返回 { who, nick, loggedIn } 或 { error } */
async function whoOf(env, request, did) {
  try {
    const tk = cookieOf(request, 'blog_auth');
    if (tk && env.BLOG_KV) {
      const s = await env.BLOG_KV.get('session:' + tk);
      if (s) {
        const sess = JSON.parse(s);
        if (sess && sess.uid) {
          let nick = '', banned = 0;
          if (env.DB) {
            try {
              const u = await env.DB.prepare('SELECT nick, banned FROM users WHERE uid = ?').bind(String(sess.uid)).first();
              if (u) { nick = u.nick || ''; banned = Number(u.banned) || 0; }
            } catch (e) { /* 查不到昵称也不挡打卡 */ }
          }
          if (banned === 1) return { error: '账号已被封禁，无法打卡', status: 403 };
          return { who: 'u:' + String(sess.uid), nick: nick || '已登录用户', loggedIn: true };
        }
      }
    }
  } catch (e) { /* 会话坏了就当游客 */ }

  const d = String(did || '').trim();
  if (!/^[a-z0-9]{8,40}$/i.test(d)) return { error: '缺少设备标识', status: 400 };
  return { who: 'd:' + d.toLowerCase(), nick: '旅人', loggedIn: false };
}

/* 连续天数：从今天（今天没打就从昨天）往回数 */
function streakOf(dates, today) {
  const set = {};
  dates.forEach(function (d) { set[d] = 1; });
  let cur = set[today] ? today : bjDate(-1);
  let n = 0;
  let guard = 0;
  while (set[cur] && guard < 4000) {
    n++;
    guard++;
    cur = (function (s) {
      const t = new Date(s + 'T00:00:00Z').getTime() - 86400000;
      return new Date(t).toISOString().slice(0, 10);
    })(cur);
  }
  return n;
}

async function summary(DB, slug, who, nick, loggedIn) {
  const today = bjDate();
  const totalRow = await DB.prepare(
    'SELECT COUNT(*) AS total, COUNT(DISTINCT who) AS people FROM checkins WHERE slug = ?'
  ).bind(slug).first();
  const todayRow = await DB.prepare(
    'SELECT COUNT(*) AS n FROM checkins WHERE slug = ? AND date = ?'
  ).bind(slug, today).first();
  /* 今年（按北京时间）的打卡次数：纪念日页面上「今年 N 次」比累计更有意义 */
  const yearRow = await DB.prepare(
    "SELECT COUNT(*) AS n FROM checkins WHERE slug = ? AND date LIKE ?"
  ).bind(slug, today.slice(0, 4) + '-%').first();
  const mine = await DB.prepare(
    'SELECT date FROM checkins WHERE slug = ? AND who = ? ORDER BY date DESC LIMIT 400'
  ).bind(slug, who).all();
  const recent = await DB.prepare(
    'SELECT nick, date FROM checkins WHERE slug = ? ORDER BY id DESC LIMIT 10'
  ).bind(slug).all();

  const dates = (mine.results || []).map(function (r) { return r.date; });
  return {
    date: today,
    total: Number(totalRow && totalRow.total) || 0,
    people: Number(totalRow && totalRow.people) || 0,
    today: Number(todayRow && todayRow.n) || 0,
    year: Number(yearRow && yearRow.n) || 0,
    me: {
      nick: nick || '',
      loggedIn: !!loggedIn,
      days: dates.length,
      streak: streakOf(dates, today),
      last: dates[0] || '',
      today: dates.indexOf(today) >= 0
    },
    recent: (recent.results || []).map(function (r) { return { nick: r.nick || '旅人', date: r.date || '' }; })
  };
}

export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const DB = env.DB;
  if (!DB) return json({ ok: false, error: 'D1 未绑定' }, 500);

  if (request.method === 'GET') {
    const slug = String(url.searchParams.get('slug') || '').slice(0, 120);
    if (!slug) return json({ ok: false, error: '缺少 slug' }, 400);
    if (!(await ensure(DB))) return json({ ok: false, error: '打卡表还没建好，稍后再试' }, 500);

    const me = await whoOf(env, request, url.searchParams.get('did') || '');
    /* GET 不因为设备标识缺失而报错：第一次访问时 did 可能还没生成，
       这时只回汇总，前端照样能显示人数，只是没有「我的」数据。 */
    if (me.error) {
      try {
        const s = await summary(DB, slug, 'd:__none__', '', false);
        return json({ ok: true, slug: slug, ...s, me: null });
      } catch (e) {
        return json({ ok: false, error: '读取失败' }, 500);
      }
    }
    try {
      const s = await summary(DB, slug, me.who, me.nick, me.loggedIn);
      return json({ ok: true, slug: slug, ...s });
    } catch (e) {
      console.error('checkin-get:', e);
      return json({ ok: false, error: '读取失败' }, 500);
    }
  }

  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: '无效请求' }, 400); }
    const slug = String((body && body.slug) || '').slice(0, 120);
    if (!slug) return json({ ok: false, error: '缺少 slug' }, 400);

    /* 按 IP + 分钟限流：32 次/分钟足够一个班的人轮流用同一出口，也拦得住脚本 */
    try {
      const ip = request.headers.get('CF-Connecting-IP') || 'x';
      const rk = 'ci:' + ip + ':' + Math.floor(Date.now() / 60000);
      if (await bumpRate(env, rk, 32, 180)) return json({ ok: false, error: '打卡太频繁，稍后再试', throttled: true }, 429);
    } catch (e) { /* 限流失败不挡正常打卡 */ }

    const me = await whoOf(env, request, body && body.did);
    if (me.error) return json({ ok: false, error: me.error }, me.status || 400);

    if (!(await ensure(DB))) return json({ ok: false, error: '打卡表还没建好，稍后再试' }, 500);

    let already = false;
    try {
      const r = await DB.prepare(
        'INSERT OR IGNORE INTO checkins (slug, who, nick, date, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(slug, me.who, me.nick, bjDate(), new Date().toISOString()).run();
      /* D1 的 INSERT OR IGNORE 命中唯一索引时 changes = 0 */
      already = !(r && (r.meta ? r.meta.changes : r.changes));
    } catch (e) {
      console.error('checkin-insert:', e);
      return json({ ok: false, error: '打卡失败，稍后再试' }, 500);
    }

    try {
      const s = await summary(DB, slug, me.who, me.nick, me.loggedIn);
      return json({ ok: true, slug: slug, already: already, ...s });
    } catch (e) {
      console.error('checkin-post-summary:', e);
      return json({ ok: true, slug: slug, already: already }, 200);
    }
  }

  return json({ ok: false, error: 'method not allowed' }, 405);
}
