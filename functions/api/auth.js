// functions/api/auth.js —— GitHub OAuth + 用户名密码 登录
const COOKIE = 'blog_auth';
const MAX_AGE = 2592000; // 30 天
const PBKDF2_ITER = 10000;

function json(d, s) {
  return new Response(JSON.stringify(d), { status: s || 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}

/* ★ 2026-11-11 安全整改（P1-4）：`back` 一律过这里，防开放重定向。
   login / callback / logout 都会把 back 拼进 302 的 Location：
   以前传 `back=//evil.com`（协议相对）就能从 zhaosotsu.com 跳到任意站点，
   拿来钓鱼时地址栏看着还是自己域名，很容易上钩。
   规则：只接受**站内绝对路径** —— 必须以单个 `/` 开头，且不是 `//` / `/\`；
   反斜杠（`/\evil.com` 在部分浏览器等价于 `//evil.com`）、控制字符（会拆坏响应头）一律拒绝。
   其它情况退回 fallback。 */
function safeBack(raw, fallback) {
  const fb = String(fallback || '/');
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return fb;
  if (s.charAt(0) !== '/') return fb;
  if (s.charAt(1) === '/' || s.charAt(1) === '\\') return fb;
  if (s.indexOf('\\') >= 0) return fb;
  /* eslint-disable-next-line no-control-regex */
  if (/[\u0000-\u001f\u007f]/.test(s)) return fb;
  return s.slice(0, 512);
}

/* ===== 密码工具 ===== */
function toHex(buf) {
  return Array.from(new Uint8Array(buf)).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
}
function randHex(bytes) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return toHex(b.buffer);
}
async function pbkdf2(password, saltHex, iter) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const pairs = String(saltHex).match(/.{2}/g) || [];
  const salt = new Uint8Array(pairs.map(function (h) { return parseInt(h, 16); }));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt, iterations: iter || PBKDF2_ITER, hash: 'SHA-256' },
    key, 256
  );
  return toHex(bits);
}
function safeEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
/* ★ users 表的「主页背景图」列 bg：懒建（老库没这列时自动补，不用去 D1 控制台手写 SQL）。
   用 PRAGMA 先查列是否存在 —— 直接 ALTER 已存在的列会抛错，那样会误判成「不支持」而退回旧写法。 */
let BG_COL = 0;   /* 0=未检测 1=可用 -1=不可用（退回旧 SQL，只是不存 bg） */
async function ensureBgColumn(DB) {
  if (BG_COL) return BG_COL === 1;
  try {
    const r = await DB.prepare('PRAGMA table_info(users)').all();
    const has = ((r && r.results) || []).some(function (c) { return c && c.name === 'bg'; });
    if (!has) await DB.prepare('ALTER TABLE users ADD COLUMN bg TEXT').run();
    BG_COL = 1;
  } catch (e) {
    console.error('users-bg-column:', e);
    BG_COL = -1;
  }
  return BG_COL === 1;
}

/* 恢复码：去掉 I O 0 1 这些容易看错的字符。
   ★ 必须留在模块最上面：以前它写在 `if (action === 'signup')` 分支**后面**，
   const 处在「暂时性死区」——注册请求执行到 newRecovery() 时这行声明还没被求值，
   读 REC_CHARS 抛 ReferenceError，而且不在 try/catch 里 → 注册接口直接吐一版空白 500
   （2026-10-02 修：搬到顶部，紧挨其它 helper）。 */
const REC_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRecovery() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < 12; i++) s += REC_CHARS[b[i] % 32];
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12);
}

/* ★ users 表「密码注册 / 登录」要用的列：懒建（跟上面 bg 列同一套写法）。
   起因：注册的 INSERT 要写 username / email / rec_hash / rec_salt / created_at 等列，
   而 rec_hash、rec_salt 这两列代码在写、迁移脚本里从来没建过，
   库里缺列时 D1 直接抛 "table users has no column named rec_hash"，注册整个 500。
   这里先 PRAGMA 查、缺哪列补哪列；查不到（PRAGMA 自己抛错）就返回 null 表示「不知道」，
   调用方保持老行为，不乱判。 */
const USER_COLS = [
  ['username', 'TEXT'], ['email', 'TEXT'], ['pass_hash', 'TEXT'], ['salt', 'TEXT'],
  ['rec_hash', 'TEXT'], ['rec_salt', 'TEXT'], ['nick', 'TEXT'], ['avatar', 'TEXT'],
  ['bio', 'TEXT'], ['count', 'INTEGER'], ['exp_override', 'INTEGER'], ['exp_bonus', 'INTEGER'],
  ['verified', 'INTEGER'], ['banned', 'INTEGER'], ['first_login', 'INTEGER'], ['created_at', 'INTEGER']
];
let UCOLS = null;   /* null=还没查过；Set=已确认存在的列名 */
async function ensureUserColumns(DB) {
  if (UCOLS) return UCOLS;
  const set = new Set();
  try {
    const r = await DB.prepare('PRAGMA table_info(users)').all();
    ((r && r.results) || []).forEach(function (c) { if (c && c.name) set.add(c.name); });
  } catch (e) {
    console.error('users-columns:', e);
    return null;
  }
  if (!set.size) return null;   /* 一列都读不到（比如库是空的）就当「不知道」，别去乱 ALTER，保持老行为 */
  for (let i = 0; i < USER_COLS.length; i++) {
    const name = USER_COLS[i][0];
    if (set.has(name)) continue;
    try { await DB.prepare('ALTER TABLE users ADD COLUMN ' + name + ' ' + USER_COLS[i][1]).run(); set.add(name); }
    catch (e) { console.error('users-columns add ' + name + ':', e); }
  }
  UCOLS = set;
  return set;
}

async function newSession(env, user) {
  const token = crypto.randomUUID();
  await env.BLOG_KV.put('session:' + token, JSON.stringify({
    login: user.login || '', name: user.name || '',
    uid: String(user.uid || ''), verified: !!user.verified, t: Date.now()
  }), { expirationTtl: MAX_AGE });
  return token;
}
/* ★ 2026-10-30：线上（https）自动加 Secure —— 登录态 cookie 不该在明文 http 下传输。
   本地 wrangler dev 是 http://localhost，所以按协议判断，不写死。 */
function cookieHeader(token, request) {
  const secure = request && /^https:/i.test(String(request.url)) ? '; Secure' : '';
  return COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax' + secure + '; Max-Age=' + MAX_AGE;
}
function jsonWithCookie(data, token, request) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': cookieHeader(token, request) }
  });
}

export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || '';
  const CALLBACK = url.origin + '/api/auth?action=callback';

  /* 登录：跳转 GitHub 授权页 */
  if (action === 'login') {
    if (!env.GITHUB_CLIENT_ID) return json({ error: '未配置 GITHUB_CLIENT_ID' }, 500);
    const state = crypto.randomUUID();
    /* ★ 存进 KV 前就洗干净，回调时再用 safeBack 过滤一次（老 state 里可能是脏值） */
    const back = safeBack(url.searchParams.get('back'), '/');
    await env.BLOG_KV.put('oauth_state:' + state, back, { expirationTtl: 600 });
    const p = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: CALLBACK, scope: 'read:user', state: state });
    return Response.redirect('https://github.com/login/oauth/authorize?' + p.toString(), 302);
  }

  /* 回调：换 token → 取用户 → 写 session → 设 cookie */
  if (action === 'callback') {
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    if (!code || !state) return json({ error: '缺少参数' }, 400);
    const back = safeBack((await env.BLOG_KV.get('oauth_state:' + state)) || '/', '/');
    await env.BLOG_KV.delete('oauth_state:' + state);
    if (!env.GITHUB_CLIENT_SECRET) return json({ error: '未配置 GITHUB_CLIENT_SECRET' }, 500);

    const tr = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code: code, redirect_uri: CALLBACK })
    });
    const td = await tr.json();
    const at = td.access_token;
    if (!at) return json({ error: '换取 token 失败' }, 400);

    const ur = await fetch('https://api.github.com/user', { headers: { 'Authorization': 'Bearer ' + at, 'User-Agent': 'zhaosotsu-blog' } });
    const u = await ur.json();
    const login = u.login || '';
    const verified = !!env.AUTHOR_GITHUB && login === env.AUTHOR_GITHUB;

    const uid = String(u.id || '');
    const token = crypto.randomUUID();
    await env.BLOG_KV.put('session:' + token, JSON.stringify({ login: login, name: u.name || login, uid: uid, ghId: u.id || 0, verified: verified, t: Date.now() }), { expirationTtl: MAX_AGE });
    if (env.DB && uid) {
      try {
        const old = await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(String(uid)).first() || {};
        const authorNick = env.AUTHOR_NICK || '';
        /* ★ 认证状态不能被普通登录冲掉：管理员在后台勾的「已认证」存在 D1，
           这里以前无条件写 verified ? 1 : 0（非站长一律 0），一登录蓝勾就没了，
           upload.js 的「已认证 300 次」也会跟着失效。没勾选时才沿用旧值。 */
        const keepVer = verified ? 1 : (old.verified ? 1 : 0);
        await env.DB.prepare('INSERT INTO users (uid,nick,avatar,count,verified,first_login) VALUES (?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET nick=excluded.nick, avatar=excluded.avatar, verified=excluded.verified, count=excluded.count, first_login=excluded.first_login')
          .bind(String(uid), old.nick || (verified && authorNick ? authorNick : (u.name || login)), old.avatar || u.avatar_url || '', (old.count || 0) + 1, keepVer, old.first_login || Date.now()).run();
        await env.BLOG_KV.put('users:' + uid, JSON.stringify({
          uid: uid, nick: old.nick || (verified && authorNick ? authorNick : (u.name || login)), avatar: old.avatar || u.avatar_url || '',
          ghLogin: login, verified: !!keepVer, count: (old.count || 0) + 1,
          firstLogin: old.firstLogin || Date.now(), lastLogin: Date.now()
        }));
      } catch (e) {}
    }

    const sep = back.indexOf('?') > -1 ? '&' : '?';
    return new Response(null, {
      status: 302,
      headers: {
        'Location': back + sep + 'authok=1&name=' + encodeURIComponent(u.name || login),
        'Set-Cookie': COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax'
          + (/^https:/i.test(String(request.url)) ? '; Secure' : '') + '; Max-Age=' + MAX_AGE
      }
    });
  }

  /* 查登录态 */
  if (action === 'me') {
    try {
      const token = cookieOf(request, COOKIE);
      if (!token) return json({ loggedIn: false });
      const s = await env.BLOG_KV.get('session:' + token);
      if (!s) return json({ loggedIn: false });
      const u = JSON.parse(s);
      const banned = !!(await env.BLOG_KV.get('ban:' + (u.login || '')));
      let nick = '', ver = !!u.verified;
      try {
        if (env.DB) {
          const p2 = await env.DB.prepare('SELECT nick, verified FROM users WHERE uid=?').bind(String(u.uid || '')).first();
          /* ★ 2026-11-07：users 表里没有这一行时回退到登录会话里的 name。
             以前这里只取 p2.nick，登录账号没在 users 表落库时 nick 是空串，
             前端「我的主页」就没法用昵称兜底（uid 查不到 → 直接 404）。 */
          nick = (p2 && p2.nick) || u.name || '';
          /* ★ 后台刚勾选 / 取消「已认证」时，session 里还是登录那一刻的旧快照；
             D1 有这一行就以 D1 为准（upload.js 的「已认证 300 次」也是同一口径）。 */
          if (p2) ver = !!p2.verified;
        }
      } catch (e) {}
      return json({ loggedIn: true, login: u.login || '', name: u.name || '', nick: nick, uid: u.uid || '', verified: ver, banned: banned });
    } catch (e) {
      return json({ loggedIn: false, error: String((e && e.message) || e) });
    }
  }

  /* ===== 用户名密码：注册 ===== */
  if (action === 'signup') {
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!env.DB) return json({ error: 'no db' }, 500);

    let body = {};
    try { body = await request.json(); } catch (e) { return json({ error: '请求格式错误' }, 400); }

    /* ★ 2026-10-30 安全修复：注册限流。
       以前 signup 完全不限流 —— 一个 for 循环就能无限创建账号（每次都跑 PBKDF2 10000 轮 + 写 D1），
       既把 users 表刷成垃圾，也白烧 CPU 时间。
       每 IP 每小时最多 5 次注册请求（不管成不成功都计数）。 */
    if (env.BLOG_KV) {
      try {
        const ip0 = request.headers.get('CF-Connecting-IP') || 'x';
        const rk0 = 'su:' + ip0 + ':' + Math.floor(Date.now() / 3600000);
        const n0 = parseInt((await env.BLOG_KV.get(rk0)) || '0', 10) || 0;
        if (n0 >= 5) return json({ error: '注册太频繁，请 15 分钟后再试' }, 429);
        await env.BLOG_KV.put(rk0, String(n0 + 1), { expirationTtl: 7200 });
      } catch (e) { /* KV 挂了就放行，别把注册整个打挂 */ }
    }
    const cols = await ensureUserColumns(env.DB);
    if (cols) {
      const miss = USER_COLS.filter(function (c) { return !cols.has(c[0]); }).map(function (c) { return c[0]; });
      if (miss.length) {
        return json({ error: '注册暂不可用：users 表缺少字段 ' + miss.join(' / ') + '，请先访问 /api/migrate4?pass=<ADMIN_PASS> 自动补列' }, 500);
      }
    }

    let username = String(body.username || '').trim();
    const password = String(body.password || '');
    let nick = String(body.nick || '').trim().slice(0, 20);

    const isEmail = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(username);
    const isName  = /^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/.test(username);
    if (!isEmail && !isName) return json({ error: '请填 3-20 位用户名，或有效的邮箱地址' }, 400);
    if (username.length > 100) return json({ error: '太长了' }, 400);
    if (password.length < 6) return json({ error: '密码至少 6 位' }, 400);

    /* 邮箱统一小写，避免 A@b.com 和 a@b.com 变成两个账号 */
    if (isEmail) username = username.toLowerCase();
    const emailVal = isEmail ? username : null;

    /* 昵称默认值：邮箱取 @ 前面那段，别拿整个邮箱当昵称 */
    if (!nick) nick = (isEmail ? username.split('@')[0] : username).slice(0, 20);

    /* ★ 2026-11-09：昵称允许重复，但重名会让「按昵称找作者」的整条链路串号
       （两个同名账号会互相看到对方的文章 / 评论）。注册时发现重名就自动加序号，
       不让新账号再制造出第二个同名身份。 */
    try {
      const base = nick;
      for (let i = 0; i < 100; i++) {
        const cand = i === 0
          ? base
          : (base.slice(0, Math.max(1, 20 - String(i + 1).length)) + (i + 1));
        const u = await env.DB.prepare('SELECT uid FROM users WHERE nick=?').bind(cand).first();
        if (!u) { nick = cand; break; }
      }
    } catch (e) { /* 查重失败就保持原昵称，别把注册整个打挂 */ }

    /* ★ 查重：大小写不敏感（跟登录的 lower() 保持一致）。
       以前是 username=? 精确匹配，而登录走 lower()：老账号叫 Zhaosotsu 时，
       用 zhaosotsu 注册能过掉查重 → 库里出现两个只差大小写的账号，
       登录时 lower() 谁在前面匹配到谁，密码对也可能报「用户名或密码不对」。
       顺便把这条 SQL 的异常变成 JSON 错误，别让它变成裸 500（前端 res.json() 会失败）。 */
    let dup = null;
    try {
      dup = await env.DB.prepare('SELECT uid FROM users WHERE lower(username)=? OR lower(email)=?')
        /* emailVal 为 null 时是「用户名注册」，lower(email)=NULL 不会误命中 email 为空串的老行 */
        .bind(username.toLowerCase(), emailVal ? emailVal.toLowerCase() : null).first();
    } catch (e) {
      return json({ error: '注册失败：' + ((e && e.message) || e) }, 500);
    }
    if (dup) return json({ error: isEmail ? '这个邮箱已经注册过了' : '这个用户名已经被用了' }, 409);

    const salt = randHex(16);
    const hash = await pbkdf2(password, salt);
    const uid = 'p' + randHex(8);

    /* ★ 同时生成恢复码 */
    const recovery = newRecovery();
    const recSalt = randHex(16);
    const recHash = await pbkdf2(recovery.replace(/-/g, ''), recSalt);

    try {
      await env.DB.prepare(
        /* ★ email 列一起写：以前因为库里没这列被摘掉了，现在 ensureUserColumns 保证它存在 */
        'INSERT INTO users (uid,username,email,pass_hash,salt,rec_hash,rec_salt,nick,avatar,bio,count,exp_override,exp_bonus,verified,banned,first_login,created_at) ' +
        'VALUES (?,?,?,?,?,?,?,?,?,?,0,-1,0,0,0,?,?)'
      ).bind(uid, username, emailVal, hash, salt, recHash, recSalt, nick, '', '', Date.now(), Date.now()).run();
    } catch (e) {
      return json({ error: '注册失败：' + ((e && e.message) || e) }, 500);
    }

    const token = await newSession(env, { login: username, name: nick, uid: uid, verified: false });
    return jsonWithCookie({ ok: true, uid: uid, username: username, nick: nick, recovery: recovery }, token, request);
  }

  /* ===== 用户名密码：登录 ===== */
  if (action === 'signin') {
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!env.DB) return json({ error: 'no db' }, 500);

    let body = {};
    try { body = await request.json(); } catch (e) { return json({ error: '请求格式错误' }, 400); }
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!username || !password) return json({ error: '请填写用户名和密码' }, 400);

    const rlKey = 'lf:' + username.toLowerCase();
    const fails = parseInt((await env.BLOG_KV.get(rlKey)) || '0', 10) || 0;
    if (fails >= 10) return json({ error: '尝试次数过多，请 15 分钟后再试' }, 429);

    /* ★ 2026-10-30 安全修复：除了按用户名锁，再按 IP 锁一道。
       只锁用户名的话，攻击者换着用户名撞库完全不受影响（每个名字都有 10 次机会）；
       按 IP 锁才能挡住「同一台机器拿一堆账号去试」。
       两条是「与」的关系：任一超限就拦。 */
    const ipKey = 'lfip:' + (request.headers.get('CF-Connecting-IP') || 'x');
    const ipFails = parseInt((await env.BLOG_KV.get(ipKey)) || '0', 10) || 0;
    if (ipFails >= 20) return json({ error: '尝试次数过多，请 15 分钟后再试' }, 429);

    async function fail(msg) {
      try { await env.BLOG_KV.put(rlKey, String(fails + 1), { expirationTtl: 900 }); } catch (e) {}
      try { await env.BLOG_KV.put(ipKey, String(ipFails + 1), { expirationTtl: 900 }); } catch (e) {}
      return json({ error: msg }, 401);
    }

    /* ★ 老库缺 email 列时，下面这条 lower(email) 查询会直接抛错 → 先补列 */
    await ensureUserColumns(env.DB);
    const key = username.toLowerCase();
    const u = await env.DB.prepare(
      'SELECT * FROM users WHERE lower(username)=? OR lower(email)=?'
    ).bind(key, key).first();
    if (!u || !u.pass_hash || !u.salt) return fail('用户名或密码不对');
    if (u.banned) return json({ error: '这个账号已被封禁' }, 403);

    const hash = await pbkdf2(password, u.salt);
    if (!safeEq(hash, u.pass_hash)) return fail('用户名或密码不对');

    try { await env.BLOG_KV.delete(rlKey); } catch (e) {}
    try { await env.BLOG_KV.delete(ipKey); } catch (e) {}
    try { await env.DB.prepare('UPDATE users SET count=COALESCE(count,0)+1 WHERE uid=?').bind(u.uid).run(); } catch (e) {}

    const token = await newSession(env, { login: username, name: u.nick || username, uid: u.uid, verified: !!u.verified });
    return jsonWithCookie({ ok: true, uid: u.uid, username: username, nick: u.nick || username, verified: !!u.verified }, token, request);
  }

  /* ===== 改密码 ===== */
  if (action === 'setpass') {
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!env.DB) return json({ error: 'no db' }, 500);

    let sess = null;
    try {
      const tk = cookieOf(request, COOKIE);
      if (tk) { const s = await env.BLOG_KV.get('session:' + tk); if (s) sess = JSON.parse(s); }
    } catch (e) {}
    if (!sess || !sess.uid) return json({ error: '请先登录' }, 401);

    let body = {};
    try { body = await request.json(); } catch (e) { return json({ error: '请求格式错误' }, 400); }
    const oldPass = String(body.oldPassword || '');
    const newPass = String(body.newPassword || '');
    if (newPass.length < 6) return json({ error: '新密码至少 6 位' }, 400);

    const u = await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(String(sess.uid)).first();
    if (!u) return json({ error: '账号不存在' }, 404);

    if (u.pass_hash && u.salt) {
      const h = await pbkdf2(oldPass, u.salt);
      if (!safeEq(h, u.pass_hash)) return json({ error: '原密码不对' }, 401);
    }

    const salt = randHex(16);
    const hash = await pbkdf2(newPass, salt);
    await env.DB.prepare('UPDATE users SET pass_hash=?, salt=? WHERE uid=?').bind(hash, salt, String(sess.uid)).run();
    try { await env.BLOG_KV.delete('rp:' + String(sess.login || '').toLowerCase()); } catch (e) {}
    return json({ ok: true });
  }

  /* 我的资料：GET 读 / POST 存（D1 users 表） */
  if (action === 'profile') {
    let body = null;
    try { if (request.method === 'POST') body = await request.json(); } catch (e) {}
    let uid = '';
    try {
      const tk = cookieOf(request, COOKIE);
      if (tk) { const s = await env.BLOG_KV.get('session:' + tk); if (s) uid = JSON.parse(s).uid || ''; }
    } catch (e) {}
    if (request.method === 'POST') {
      if (!uid) return json({ error: '请先登录' }, 401);
    } else if (!uid) {
      uid = String(url.searchParams.get('uid') || '').slice(0, 64);
    }
    if (!uid) return json({ error: '未识别身份' }, 400);
    const DB = env.DB;

    if (request.method === 'GET') {
      /* ★ 只回前端用得到的列：以前是 SELECT *，会把 pass_hash / salt / rec_hash 一起发到浏览器。
         bg 列可能还没懒建出来，所以列名要按实际情况拼。 */
      const hasBgCol = DB ? await ensureBgColumn(DB) : false;
      const cols = 'uid, nick, bio, avatar, verified, banned, count, exp_override, exp_bonus, first_login'
                 + (hasBgCol ? ', bg' : '');
      const u = DB ? await DB.prepare('SELECT ' + cols + ' FROM users WHERE uid=?').bind(uid).first() : null;
      return json({ ok: true, profile: u || {} });
    }
    if (!DB) return json({ error: 'no db' }, 500);
    /* ★ 背景图列懒建（老库自动补列；实在建不出来就退回旧 SQL，保存其它字段照常） */
    const hasBg = await ensureBgColumn(DB);
    const old = await DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first() || {};
    const newNick = String((body && body.nick) || '').trim().slice(0, 20);
    /* ★ 2026-11-09：改名也要查重 —— 昵称不是身份，但重名会让文章 / 评论归属串号。 */
    if (newNick && newNick !== String(old.nick || '')) {
      try {
        const dup = await DB.prepare('SELECT uid FROM users WHERE nick=? AND uid<>?').bind(newNick, uid).first();
        if (dup) return json({ error: '这个昵称已经被别人用了，换一个吧' }, 409);
      } catch (e) { /* 查重失败时放行，不把资料保存整个打挂 */ }
    }
    const newBio = String((body && body.bio) || '').slice(0, 200);
    const newAva = String((body && body.avatar) || '').slice(0, 1000);
    /* bg 只在请求里真的带了才改 —— 老调用方不带 bg 时别把已有背景图清掉 */
    const bgGiven = !!(body && Object.prototype.hasOwnProperty.call(body, 'bg'));
    const newBg = bgGiven ? String(body.bg || '').slice(0, 1000) : String(old.bg || '');
    if (hasBg) {
      await DB.prepare('INSERT INTO users (uid,nick,bio,avatar,bg,count,exp_override,exp_bonus,verified,banned,first_login) VALUES (?,?,?,?,?,0,-1,0,0,0,?) ON CONFLICT(uid) DO UPDATE SET nick=excluded.nick, bio=excluded.bio, avatar=excluded.avatar, bg=excluded.bg')
        .bind(uid, newNick || old.nick || '匿名', newBio, newAva, newBg, old.first_login || Date.now()).run();
    } else {
      await DB.prepare('INSERT INTO users (uid,nick,bio,avatar,count,exp_override,exp_bonus,verified,banned,first_login) VALUES (?,?,?,?,0,-1,0,0,0,?) ON CONFLICT(uid) DO UPDATE SET nick=excluded.nick, bio=excluded.bio, avatar=excluded.avatar')
        .bind(uid, newNick || old.nick || '匿名', newBio, newAva, old.first_login || Date.now()).run();
    }
    return json({ ok: true });
  }

  /* 一次性迁移：把旧昵称（AUTHOR_NICK）的评论/经验合并进作者账号 */
  if (action === 'migrate') {
    let sess = null;
    try {
      const tk = cookieOf(request, COOKIE);
      if (tk) { const s = await env.BLOG_KV.get('session:' + tk); if (s) sess = JSON.parse(s); }
    } catch (e) {}
    if (!sess || !sess.verified || !sess.uid) return json({ error: '仅作者可操作' }, 403);
    const authorUid = sess.uid;
    const oldNick = env.AUTHOR_NICK || '';
    if (!oldNick) return json({ error: '请先配置 AUTHOR_NICK' }, 400);
    let merged = 0, tagged = 0;

    const ukey = 'users:' + authorUid;
    const old = JSON.parse((await env.BLOG_KV.get(ukey)) || '{}');
    const oldCnt = Number(await env.BLOG_KV.get('cnt:' + oldNick) || '0');
    const oldFirst = Number(await env.BLOG_KV.get('first:' + oldNick) || '0');
    const oldAva = await env.BLOG_KV.get('avatar:' + oldNick);
    if (oldCnt || oldFirst) {
      await env.BLOG_KV.put(ukey, JSON.stringify({
        uid: authorUid, nick: old.nick || oldNick, avatar: old.avatar || oldAva || '',
        ghLogin: old.ghLogin || '', verified: true, count: (old.count || 0) + oldCnt,
        firstLogin: (old.firstLogin && oldFirst) ? Math.min(old.firstLogin, oldFirst) : (old.firstLogin || oldFirst || Date.now()),
        lastLogin: Date.now()
      }));
      merged++;
      await env.BLOG_KV.delete('cnt:' + oldNick);
      await env.BLOG_KV.delete('first:' + oldNick);
    }

    let cursor = null;
    const TOKEN = env.IKEMEN_NOTION_TOKEN;
    const CDB = env.COMMENT_DATABASE_ID;
    do {
      const qb = { page_size: 100 };
      if (cursor) qb.start_cursor = cursor;
      const qr = await fetch('https://api.notion.com/v1/databases/' + CDB + '/query', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify(qb)
      });
      const qd = await qr.json();
      for (const it of (qd.results || [])) {
        const nick = it.properties && it.properties.Nickname && it.properties.Nickname.rich_text && it.properties.Nickname.rich_text[0] ? it.properties.Nickname.rich_text[0].plain_text : '';
        if (nick === oldNick) {
          const has = await env.BLOG_KV.get('cuid:' + it.id);
          if (!has) { await env.BLOG_KV.put('cuid:' + it.id, authorUid); tagged++; }
        }
      }
      cursor = qd.has_more ? qd.next_cursor : null;
    } while (cursor);

    return json({ ok: true, merged: merged, tagged: tagged });
  }

  /* ===== 用 ADMIN_PASS 直接给某个账号设置用户名密码 ===== */
  if (action === 'setpassadmin') {
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!env.DB) return json({ error: 'no db' }, 500);

    let body = {};
    try { body = await request.json(); } catch (e) { return json({ error: '请求格式错误' }, 400); }

    if (!env.ADMIN_PASS || String(body.pass || '') !== env.ADMIN_PASS) {
      return json({ error: '未授权' }, 401);
    }

    const tUid  = String(body.uid || '').trim().slice(0, 64);
    const tUser = String(body.username || '').trim();
    const tPass = String(body.password || '');

    if (!tUid) return json({ error: '缺 uid' }, 400);
    const tIsEmail = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(tUser);
    if (!tIsEmail && !/^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/.test(tUser)) {
      return json({ error: '请填 3-20 位用户名，或有效的邮箱地址' }, 400);
    }
    if (tPass.length < 6) return json({ error: '密码至少 6 位' }, 400);

    const target = await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(tUid).first();
    if (!target) return json({ error: '找不到这个 uid' }, 404);

    const dup = await env.DB.prepare('SELECT uid FROM users WHERE username=? AND uid<>?').bind(tUser, tUid).first();
    if (dup) return json({ error: '这个用户名已经被用了' }, 409);

    const salt = randHex(16);
    const hash = await pbkdf2(tPass, salt);

    await env.DB.prepare('UPDATE users SET username=?, email=?, pass_hash=?, salt=? WHERE uid=?')
      .bind(tIsEmail ? tUser.toLowerCase() : tUser, tIsEmail ? tUser.toLowerCase() : null, hash, salt, tUid).run();

    return json({ ok: true, uid: tUid, username: tUser, nick: target.nick || '' });
  }


  /* ===== 用恢复码重置密码 ===== */
  if (action === 'resetpass') {
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!env.DB) return json({ error: 'no db' }, 500);

    let body = {};
    try { body = await request.json(); } catch (e) { return json({ error: '请求格式错误' }, 400); }

    const id = String(body.id || '').trim();
    const code = String(body.code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const newPass = String(body.newPassword || '');

    if (!id || !code) return json({ error: '请填写账号和恢复码' }, 400);
    if (newPass.length < 6) return json({ error: '新密码至少 6 位' }, 400);

    const rk = 'rp:' + id.toLowerCase();
    const fails = parseInt((await env.BLOG_KV.get(rk)) || '0', 10) || 0;
    if (fails >= 5) return json({ error: '尝试次数过多，请 15 分钟后再试' }, 429);

    async function rfail(msg) {
      try { await env.BLOG_KV.put(rk, String(fails + 1), { expirationTtl: 900 }); } catch (e) {}
      return json({ error: msg }, 401);
    }

    await ensureUserColumns(env.DB);
    const key = id.toLowerCase();
    const u = await env.DB.prepare(
      'SELECT * FROM users WHERE lower(username)=? OR lower(email)=?'
    ).bind(key, key).first();
    if (!u || !u.rec_hash || !u.rec_salt) return rfail('账号或恢复码不对');

    const h = await pbkdf2(code, u.rec_salt);
    if (!safeEq(h, u.rec_hash)) return rfail('账号或恢复码不对');

    try { await env.BLOG_KV.delete(rk); } catch (e) {}

    /* ★ 换新密码的同时，换一把新的恢复码（旧的作废） */
    const salt = randHex(16);
    const hash = await pbkdf2(newPass, salt);
    const newCode = newRecovery();
    const recSalt = randHex(16);
    const recHash = await pbkdf2(newCode.replace(/-/g, ''), recSalt);

    await env.DB.prepare(
      'UPDATE users SET pass_hash=?, salt=?, rec_hash=?, rec_salt=? WHERE uid=?'
    ).bind(hash, salt, recHash, recSalt, u.uid).run();

    return json({ ok: true, recovery: newCode, nick: u.nick || '' });
  }

  /* ===== 已登录时补发一把恢复码（给老用户）===== */
  if (action === 'mkrecovery') {
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!env.DB) return json({ error: 'no db' }, 500);

    let sess = null;
    try {
      const tk = cookieOf(request, COOKIE);
      if (tk) { const s = await env.BLOG_KV.get('session:' + tk); if (s) sess = JSON.parse(s); }
    } catch (e) {}
    if (!sess || !sess.uid) return json({ error: '请先登录' }, 401);

    await ensureUserColumns(env.DB);
    const code = newRecovery();
    const recSalt = randHex(16);
    const recHash = await pbkdf2(code.replace(/-/g, ''), recSalt);
    await env.DB.prepare('UPDATE users SET rec_hash=?, rec_salt=? WHERE uid=?')
      .bind(recHash, recSalt, String(sess.uid)).run();

    return json({ ok: true, recovery: code });
  }
  
  /* 登出 */
  if (action === 'logout') {
    /* ★ 2026-11-11 安全整改（P1-4）：登出从 GET 改成 **POST**。
       以前任意网页放一句 `<img src="https://zhaosotsu.com/api/auth?action=logout">`
       就能把你登出（CSRF，虽然只是「被登出」，但属实）；而且 `back` 原样拼进 Location，
       `?back=//evil.com` 就是开放重定向（见上面 safeBack）。
       现在只认 POST；back 只允许站内路径，回给前端自己跳（前端会补 authout=1 保留提示）。
       ★ 前端调用方：assets/js/account.js 的 accLogout()。 */
    if (request.method !== 'POST') {
      return json({ error: '请用 POST 退出登录' }, 405);
    }
    try {
      const token = cookieOf(request, COOKIE);
      if (token) await env.BLOG_KV.delete('session:' + token);
    } catch (e) { /* KV 挂了也要清 cookie，别让用户卡在登录态 */ }
    const lo = safeBack(url.searchParams.get('back'), '/');
    return new Response(JSON.stringify({ ok: true, back: lo }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'
          + (/^https:/i.test(String(request.url)) ? '; Secure' : '')
      }
    });
  }

  return json({ error: 'not found' }, 404);
}
