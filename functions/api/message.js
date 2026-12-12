/* ===== functions/api/message.js —— 私信（D1） =====
   GET  /api/message?action=threads           → { ok, ready, threads:[{uid,nick,avatar,last,lastDate,unread,mine}] }
   GET  /api/message?action=list&with=<uid>   → { ok, ready, list:[{id,content,date,mine}] }（顺手把对方发的标已读）
   GET  /api/message?action=unread            → { ok, count }
   POST { to, content, ack? }                 → { ok, item } ；命中敏感词且没带 ack → { ok:false, needAck:true, hits }
   POST { action:'read', with:<uid> }         → { ok }
   POST { action:'readall' }                  → { ok, changed }（把 to_uid=我的未读一次全标已读）
   POST { action:'recall', id }               → { ok, changed }（★ 2026-11-09 撤回：只能撤回自己发的、2 分钟内）
   POST { action:'del', id }                  → 同 recall（兼容旧前端；同样受 2 分钟时限约束）
   POST { action:'clear', with:<uid> }        → { ok, changed }（★ 2026-11-09 改成只从**自己这边**隐藏，对方仍保留）
   GET  { action:'export', with? }            → { ok, items, peer?, truncated }（导出当前会话 / 全部会话）
   ★ 表是**懒建**的（CREATE TABLE IF NOT EXISTS，每个 isolate 只跑一次），
     不用去 D1 控制台手写 SQL；建不出来就给 ready:false / 人话错误，前端不崩。
   ★ 身份沿用评论区那一套（cookie blog_auth → KV session:<token> → users）；
     **私信必须登录**（不像评论 / 弹幕允许匿名），发件人 / 收件人都会被查 banned。
   ★ 敏感词：命中先返回 needAck，前端弹「三思而行」；用户确认后带 ack=1 重发，
     才真正写库 + 记 modlog + 通报站长（见 src/moderation.js）。
   ★ 限流在 KV（msgrl:<uid>）：3 秒 1 条 + 每分钟 15 条。
   ★ 消息类型：content 存 `i:<URL>` 图片 / `f:<URL>|<名字>|<字节>` 文件 /
     `v:<URL>|<秒数>` 语音 / `l:<纬度>,<经度>|<名字>` 位置（后端原样存，不区分类型）。 */
import { scan, report, NEED_ACK_MSG } from '../../src/moderation.js';

const CONTENT_MAX = 1000;
const PAGE_MAX = 300;
/* ★ 2026-11-09：撤回时限 —— 跟微信一致，2 分钟。前后端必须用同一个值。 */
const RECALL_MS = 2 * 60 * 1000;
const EXPORT_MAX = 5000;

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

let SCHEMA_DONE = false;
async function ensure(D1) {
  if (SCHEMA_DONE) return true;
  try {
    await D1.prepare('CREATE TABLE IF NOT EXISTS messages ('
      + 'id TEXT PRIMARY KEY, from_uid TEXT NOT NULL, to_uid TEXT NOT NULL, '
      + 'from_nick TEXT, to_nick TEXT, content TEXT NOT NULL, date TEXT, read_at INTEGER, created_at INTEGER, '
      + 'recalled_at INTEGER DEFAULT 0, from_hidden INTEGER DEFAULT 0, to_hidden INTEGER DEFAULT 0)').run();
    /* ★ 2026-11-09：老表没有这三列，逐条 ALTER 补上（已经存在就忽略）。
       recalled_at = 撤回时间；from_hidden / to_hidden = 清空后「仅自己可见」的标记。 */
    for (const ddl of [
      'recalled_at INTEGER DEFAULT 0',
      'from_hidden INTEGER DEFAULT 0',
      'to_hidden INTEGER DEFAULT 0'
    ]) {
      try { await D1.prepare('ALTER TABLE messages ADD COLUMN ' + ddl).run(); } catch (e) {}
    }
    try { await D1.prepare('CREATE INDEX IF NOT EXISTS idx_msg_to ON messages (to_uid, created_at)').run(); } catch (e) {}
    try { await D1.prepare('CREATE INDEX IF NOT EXISTS idx_msg_from ON messages (from_uid, created_at)').run(); } catch (e) {}
    SCHEMA_DONE = true;
    return true;
  } catch (e) {
    console.error('messages-schema:', e);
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

async function userOf(D1, uid) {
  try { return await D1.prepare('SELECT uid, nick, avatar, banned FROM users WHERE uid = ?').bind(uid).first(); }
  catch (e) { return null; }
}

export async function onRequest(context) {
  const { env, request } = context;
  const D1 = env.DB;
  if (!D1) return json({ error: '没有绑定 D1' }, 500);
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || '';

  const sess = await sessionOf(env, request);
  const me = String((sess && sess.uid) || '').slice(0, 64);
  if (!me) return json({ error: '请先登录', login: false }, 401);

  /* ---------- 未读数（account.js 的红点用；不建表，免得没发过私信也建表） ---------- */
  if (request.method === 'GET' && action === 'unread') {
    try {
      /* ★ 2026-11-09：自己清空过的会话（to_hidden=1）与撤回的消息都不算未读，
         口径必须跟 threads 里那段 unread 统计一致。 */
      const r = await D1.prepare('SELECT COUNT(*) AS n FROM messages WHERE to_uid = ? AND (read_at IS NULL OR read_at = 0) '
        + 'AND COALESCE(to_hidden, 0) = 0 AND COALESCE(recalled_at, 0) = 0').bind(me).first();
      /* ★ 显式转数字：前端靠「> 0」判断红点，别把 '0' 这种字符串真值漏出去 */
      return json({ ok: true, count: Number((r && r.n) || 0) });
    } catch (e) {
      /* 表还没建出来（从没发过私信）→ 未读当然是 0，不是错误 */
      return json({ ok: true, count: 0 });
    }
  }

  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!(await ensure(D1))) return json({ error: '私信表没建起来（检查 D1 绑定）', ready: false }, 500);

  /* ---------- 导出聊天记录（★ 2026-11-09） ----------
     GET ?action=export&with=<uid> → 当前会话；不带 with → 我这边可见的全部会话。
     只导出「我参与且没有被我清空」的消息，撤回的正文已经清空，只留 recalled 标记。
     LIMIT EXPORT_MAX + 1 用来判断是否截断，别偷偷少了最后几条还装作完整。 */
  if (request.method === 'GET' && action === 'export') {
    const other = clean(url.searchParams.get('with'), 64);
    let rows = [];
    try {
      if (other) {
        const r = await D1.prepare(
          'SELECT * FROM messages WHERE '
          + '((from_uid = ? AND to_uid = ? AND COALESCE(from_hidden, 0) = 0) '
          + 'OR (from_uid = ? AND to_uid = ? AND COALESCE(to_hidden, 0) = 0)) '
          + 'ORDER BY created_at DESC LIMIT ' + (EXPORT_MAX + 1)
        ).bind(me, other, other, me).all();
        rows = (r && r.results) || [];
      } else {
        const r = await D1.prepare(
          'SELECT * FROM messages WHERE '
          + '((from_uid = ? AND COALESCE(from_hidden, 0) = 0) '
          + 'OR (to_uid = ? AND COALESCE(to_hidden, 0) = 0)) '
          + 'ORDER BY created_at DESC LIMIT ' + (EXPORT_MAX + 1)
        ).bind(me, me).all();
        rows = (r && r.results) || [];
      }
    } catch (e) {
      console.error('msg-export:', e);
      return json({ ok: false, error: '导出失败，请稍后再试' }, 500);
    }
    const truncated = rows.length > EXPORT_MAX;
    if (truncated) rows = rows.slice(0, EXPORT_MAX);
    rows.reverse();   /* 上面按 DESC 取「最近 5000 条」，导出时恢复成时间正序 */
    let peer = null;
    if (other) {
      const u = await userOf(D1, other);
      peer = { uid: other, nick: (u && u.nick) || '', avatar: (u && u.avatar) || '' };
    }
    return json({
      ok: true, with: other, peer: peer, truncated: truncated,
      items: rows.map(function (m) {
        return {
          id: m.id,
          from: m.from_uid,
          to: m.to_uid,
          fromNick: m.from_nick || '',
          toNick: m.to_nick || '',
          content: Number(m.recalled_at || 0) ? '' : (m.content || ''),
          date: m.date || '',
          mine: m.from_uid === me,
          recalled: Number(m.recalled_at || 0) > 0
        };
      })
    });
  }

  /* ---------- 会话列表 ---------- */
  if (request.method === 'GET' && action === 'threads') {
    let rows = [];
    try {
      const r = await D1.prepare('SELECT * FROM messages WHERE '
        + '((from_uid = ? AND COALESCE(from_hidden, 0) = 0) OR (to_uid = ? AND COALESCE(to_hidden, 0) = 0)) '
        + 'ORDER BY created_at DESC LIMIT 800').bind(me, me).all();
      rows = (r && r.results) || [];
    } catch (e) {
      console.error('msg-threads:', e);
      return json({ ok: false, error: '读取失败' }, 500);
    }
    const map = {};      /* 对方 uid → 概要 */
    const order = [];
    rows.forEach(function (m) {
      const other = (m.from_uid === me) ? m.to_uid : m.from_uid;
      if (!other) return;
      if (!map[other]) {
        map[other] = {
          uid: other, nick: (m.from_uid === me) ? m.to_nick : m.from_nick, avatar: '',
          last: '', lastDate: m.date || '', lastRecalled: false, unread: 0, mine: false,
          hasLast: false
        };
        order.push(other);
      }
      const t = map[other];
      /* ★ 2026-11-09：不能再用 `if (!t.last)` 判断「是不是最后一条」——
         撤回的消息正文是空串，会被当成「还没取到」，于是预览退回到更早的一条。
         这里用 hasLast 表示已经取过最新一条。 */
      if (!t.hasLast) {
        t.hasLast = true;
        t.last = m.content || '';
        t.lastDate = m.date || '';
        t.mine = (m.from_uid === me);
        t.lastRecalled = Number(m.recalled_at || 0) > 0;
      }
      /* ★ 口径必须跟上面 unread 那条 SQL 一致（`read_at IS NULL OR read_at = 0`）：
         写 `!m.read_at` 的话，read_at 存成 '0' / 空串时两边结论相反 ——
         会出现「头部红点亮着、会话列表里却没有未读角标」，用户根本不知道点哪个会话才能清掉。
         ★ 2026-11-09：撤回的消息不再计入未读（跟 unread 那条 SQL 同步）。 */
      if (m.to_uid === me && (m.read_at == null || Number(m.read_at) === 0)
        && Number(m.recalled_at || 0) === 0) t.unread += 1;
    });
    /* 补对方昵称 / 头像（库里没行就退回消息里存的 from_nick / to_nick） */
    const uids = order.slice(0, 60);
    if (uids.length) {
      try {
        const ph = uids.map(function () { return '?'; }).join(',');
        const stmt = D1.prepare('SELECT uid, nick, avatar FROM users WHERE uid IN (' + ph + ')');
        const ur = await stmt.bind(...uids).all();
        ((ur && ur.results) || []).forEach(function (u) {
          if (map[u.uid]) {
            if (u.nick) map[u.uid].nick = u.nick;
            if (u.avatar) map[u.uid].avatar = u.avatar;
          }
        });
      } catch (e) { console.error('msg-threads-users:', e); }
    }
    return json({
      ok: true, ready: true,
      threads: order.map(function (u) {
        const t = map[u];
        delete t.hasLast;
        return t;
      })
    });
  }

  /* ---------- 与某人的消息（顺手标已读） ---------- */
  if (request.method === 'GET' && action === 'list') {
    const other = clean(url.searchParams.get('with'), 64);
    if (!other) return json({ error: '缺少 with' }, 400);
    let list = [];
    try {
      const r = await D1.prepare('SELECT * FROM messages WHERE '
        + '((from_uid = ? AND to_uid = ? AND COALESCE(from_hidden, 0) = 0) '
        + 'OR (from_uid = ? AND to_uid = ? AND COALESCE(to_hidden, 0) = 0)) '
        + 'ORDER BY created_at ASC LIMIT ' + PAGE_MAX)
        .bind(me, other, other, me).all();
      list = (r && r.results) || [];
    } catch (e) {
      console.error('msg-list:', e);
      return json({ ok: false, error: '读取失败' }, 500);
    }
    try {
      await D1.prepare('UPDATE messages SET read_at = ? WHERE to_uid = ? AND from_uid = ? '
        + 'AND (read_at IS NULL OR read_at = 0) AND COALESCE(to_hidden, 0) = 0')
        .bind(Date.now(), me, other).run();
    } catch (e) {}
    const u = await userOf(D1, other);
    return json({
      ok: true, ready: true, with: other,
      peer: { uid: other, nick: (u && u.nick) || '', avatar: (u && u.avatar) || '' },
      list: list.map(function (m) {
        const recalled = Number(m.recalled_at || 0) > 0;
        return {
          id: m.id, content: recalled ? '' : m.content, date: m.date, mine: m.from_uid === me,
          recalled: recalled,
          /* ts 是撤回时限的判断依据（前端不信任本地时间差，用服务端 created_at） */
          ts: Number(m.created_at || 0) || Date.parse(m.date || '') || 0
        };
      })
    });
  }

  /* ---------- 发送 / 标已读 ---------- */
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }

    if (body && body.action === 'read') {
      const other = clean(body.with, 64);
      if (!other) return json({ error: '缺少 with' }, 400);
      try {
        await D1.prepare('UPDATE messages SET read_at = ? WHERE to_uid = ? AND from_uid = ? AND (read_at IS NULL OR read_at = 0)')
          .bind(Date.now(), me, other).run();
      } catch (e) {}
      return json({ ok: true });
    }

    /* ★ 全部标已读（兜底出口）：会话列表是按对手分组的 ——
       ① `from_uid` 为空的孤儿行会被 threads 里那句 `if (!other) return;` 跳过；
       ② 消息超过 800 条时，老会话可能落在 `LIMIT 800` 之外。
       这两种行 unread 计数算得到、界面上却没有任何入口可点开去标已读，
       于是「红点永远亮着」。给一个不挑会话的一键口子。 */
    if (body && body.action === 'readall') {
      try {
        const r = await D1.prepare('UPDATE messages SET read_at = ? WHERE to_uid = ? AND (read_at IS NULL OR read_at = 0)')
          .bind(Date.now(), me).run();
        return json({ ok: true, changed: (r && r.meta && r.meta.changes) || 0 });
      } catch (e) {
        console.error('msg-readall:', e);
        return json({ error: '标记失败，请稍后再试' }, 500);
      }
    }

    /* ★ 2026-11-09：撤回（旧前端的 del 也走这里）。
       规则跟微信一致：只能撤回**自己发的**消息，并且必须在 **2 分钟**内。
       撤回不是物理删除 —— 正文清空、记 recalled_at，双方都看到「撤回了一条消息」；
       这样既保留了会话时间线，也避免「对方那边凭空少一条」的困惑。 */
    if (body && (body.action === 'recall' || body.action === 'del')) {
      const id = clean(body.id, 64);
      if (!id) return json({ error: '缺少 id' }, 400);
      let row = null;
      try {
        row = await D1.prepare('SELECT id, from_uid, to_uid, created_at, date, recalled_at '
          + 'FROM messages WHERE id = ? AND (from_uid = ? OR to_uid = ?)')
          .bind(id, me, me).first();
      } catch (e) {
        console.error('msg-recall-find:', e);
        return json({ error: '撤回失败，请稍后再试' }, 500);
      }
      if (!row) return json({ error: '找不到这条消息' }, 404);
      if (row.from_uid !== me) return json({ error: '只能撤回自己发的消息' }, 403);
      if (Number(row.recalled_at || 0) > 0) return json({ ok: true, changed: 0, recalled: true });
      const created = Number(row.created_at || 0) || Date.parse(row.date || '') || 0;
      if (!created || Date.now() - created > RECALL_MS) {
        return json({ error: '超过 2 分钟，不能再撤回' }, 403);
      }
      try {
        const r = await D1.prepare('UPDATE messages SET content = \'\', recalled_at = ? '
          + 'WHERE id = ? AND from_uid = ? AND COALESCE(recalled_at, 0) = 0')
          .bind(Date.now(), id, me).run();
        return json({ ok: true, changed: (r && r.meta && r.meta.changes) || 0, recalled: true });
      } catch (e) {
        console.error('msg-recall:', e);
        return json({ error: '撤回失败，请稍后再试' }, 500);
      }
    }

    if (body && body.action === 'clear') {
      const other = clean(body.with, 64);
      if (!other) return json({ error: '缺少 with' }, 400);
      try {
        /* ★ 2026-11-09：清空只影响自己 —— 微信的「清空聊天记录」也是本地行为。
           发出去的 from_hidden=1，收到的 to_hidden=1，对方那边一条不动。 */
        const a = await D1.prepare('UPDATE messages SET from_hidden = 1 '
          + 'WHERE from_uid = ? AND to_uid = ? AND COALESCE(from_hidden, 0) = 0')
          .bind(me, other).run();
        const b = await D1.prepare('UPDATE messages SET to_hidden = 1 '
          + 'WHERE to_uid = ? AND from_uid = ? AND COALESCE(to_hidden, 0) = 0')
          .bind(me, other).run();
        const changed = ((a && a.meta && a.meta.changes) || 0) + ((b && b.meta && b.meta.changes) || 0);
        return json({ ok: true, changed: changed });
      } catch (e) {
        console.error('msg-clear:', e);
        return json({ error: '清空失败，请稍后再试' }, 500);
      }
    }

    const toUid = clean(body.to, 64);
    const content = String(body.content == null ? '' : body.content).trim();
    if (!toUid) return json({ error: '缺少收件人' }, 400);
    if (toUid === me) return json({ error: '不能给自己发私信' }, 400);
    if (!content) return json({ error: '内容不能为空' }, 400);
    if (content.length > CONTENT_MAX) return json({ error: '私信最多 ' + CONTENT_MAX + ' 个字' }, 400);

    const peer = await userOf(D1, toUid);
    if (!peer) return json({ error: '找不到这个用户' }, 404);
    if (peer.banned) return json({ error: '对方已被封禁，无法发送' }, 403);
    const my = await userOf(D1, me);
    if (!my) return json({ error: '账号不存在或已注销，请重新登录' }, 403);
    if (my.banned) return json({ error: '账号已被封禁，无法发送私信' }, 403);

    /* 限流：3 秒 1 条 + 每分钟 15 条（跟弹幕同一套思路，键前缀 msgrl:） */
    const rk = 'msgrl:' + me;
    if (env.BLOG_KV) {
      let rl = {};
      try { rl = JSON.parse((await env.BLOG_KV.get(rk)) || '{}'); } catch (e) { rl = {}; }
      const now = Date.now();
      if (rl.last && now - rl.last < 3000) {
        return json({ error: '发太快啦，' + Math.ceil((3000 - (now - rl.last)) / 1000) + ' 秒后再试' }, 429);
      }
      if (!rl.win || now - rl.win > 60000) { rl.win = now; rl.n = 0; }
      if ((rl.n || 0) >= 15) return json({ error: '每分钟最多 15 条私信' }, 429);
      rl.n = (rl.n || 0) + 1; rl.last = now;
      try { await env.BLOG_KV.put(rk, JSON.stringify(rl), { expirationTtl: 120 }); } catch (e) {}
    }

    /* ★ 敏感词门禁：第一次只提醒；用户确认（ack=1）才写库 + 通报站长 */
    const hit = await scan(env, content);
    if (hit.hits.length && String(body.ack || '') !== '1') {
      return json({ ok: false, needAck: true, hits: hit.hits, error: NEED_ACK_MSG });
    }

    const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
             : (String(Date.now()) + Math.random().toString(16).slice(2));
    const date = new Date().toISOString();
    const createdAt = Date.now();
    const fromNick = (my && my.nick) || (sess && sess.name) || '匿名';
    try {
      await D1.prepare('INSERT INTO messages (id, from_uid, to_uid, from_nick, to_nick, content, date, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)')
        .bind(id, me, toUid, fromNick, peer.nick || '', content, date, createdAt).run();
    } catch (e) {
      console.error('msg-insert:', e);
      return json({ error: '发送失败，请稍后再试' }, 500);
    }
    if (hit.hits.length) {
      await report(env, { kind: 'message', slug: '', uid: me, nick: fromNick, hits: hit.hits, text: content, request: request });
    }
    return json({ ok: true, item: { id: id, content: content, date: date, mine: true, ts: createdAt } });
  }

  return json({ error: 'method not allowed' }, 405);
}

