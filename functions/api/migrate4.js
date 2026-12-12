// functions/api/migrate4.js —— 给 users 表补齐代码要用到的列（登录 / 恢复码 / 邮箱 / 背景图）
// 用法：/api/migrate4?pass=<ADMIN_PASS>          → 缺什么补什么，并返回 missing / columns
//      /api/migrate4?pass=<ADMIN_PASS>&dry=1    → 只体检不写库（先看清缺哪些列再用）
function json(d, s) {
  return new Response(JSON.stringify(d), { status: s || 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

export async function onRequest(context) {
  const { env, request } = context;

  let pass = '';
  try {
    const u = new URL(request.url);
    /* ★ 2026-10-30：优先读 `X-Admin-Pass` 头（不进 URL / 日志 / 浏览器历史） */
    pass = request.headers.get('X-Admin-Pass') || u.searchParams.get('pass') || '';
    if (!pass && request.method === 'POST') {
      const b = await request.json().catch(function () { return {}; });
      pass = (b && b.pass) || '';
    }
  } catch (e) {}

  if (!env.ADMIN_PASS) return json({ error: '未配置 ADMIN_PASS' }, 500);
  if (pass !== env.ADMIN_PASS) return json({ error: '未授权' }, 401);

  const DB = env.DB;
  if (!DB) return json({ error: 'no db' }, 500);

  const done = [];
  const cols = ((await DB.prepare('PRAGMA table_info(users)').all()).results) || [];
  const has = {};
  cols.forEach(function (c) { has[c.name] = 1; });

  /* ★ ?dry=1：只体检不写库（想先看清 users 表缺哪些列时用） */
  const dry = new URL(request.url).searchParams.get('dry') === '1';

  async function add(name, ddl) {
    if (has[name]) { done.push(name + ' 已存在，跳过'); return; }
    if (dry) { done.push(name + ' ★缺少（dry 模式，未写库）'); return; }
    try { await DB.prepare('ALTER TABLE users ADD COLUMN ' + ddl).run(); done.push(name + ' 已添加'); }
    catch (e) { done.push(name + ' 失败：' + ((e && e.message) || e)); }
  }

  await add('username',   'username TEXT');
  await add('pass_hash',  'pass_hash TEXT');
  await add('salt',       'salt TEXT');
  await add('created_at', 'created_at INTEGER');
  /* ★ 2026-10-02 补：这几列代码一直在写，却从没进过迁移脚本 —— 库里缺列时
     /api/auth?action=signup 直接 500（D1 抛 "table users has no column named rec_hash"）。
     email = 邮箱登录，rec_hash / rec_salt = 恢复码，bg = 用户主页背景图。 */
  await add('email',    'email TEXT');
  await add('rec_hash', 'rec_hash TEXT');
  await add('rec_salt', 'rec_salt TEXT');
  await add('bg',       'bg TEXT');

  try {
    const d = dry ? null : await DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)').run();
    done.push(dry ? 'dry 模式：跳过唯一索引' : '唯一索引 idx_users_username 就绪');
  } catch (e) {
    done.push('索引失败：' + ((e && e.message) || e));
  }

  const after = ((await DB.prepare('PRAGMA table_info(users)').all()).results) || [];
  const have = {};
  after.forEach(function (c) { have[c.name] = 1; });
  /* 代码里用到、这张表必须有的列（跟 auth.js 的 USER_COLS 对齐） */
  const NEED = ['uid', 'username', 'email', 'pass_hash', 'salt', 'rec_hash', 'rec_salt',
    'nick', 'avatar', 'bio', 'count', 'exp_override', 'exp_bonus', 'verified', 'banned',
    'first_login', 'created_at', 'bg'];
  const missing = NEED.filter(function (n) { return !have[n]; });
  return json({ ok: true, dry: dry, done: done, missing: missing, columns: after.map(function (c) { return c.name; }) });
}
