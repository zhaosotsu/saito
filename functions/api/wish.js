/* ===== functions/api/wish.js —— 圣诞活动「クリスマス·感謝感激と未来」期许墙 =====
   2026-12-12 新建。活动页 /xmas 用它读写「对 2027 的期许」：

     GET  /api/wish?limit=24&before=<id>   读：公开，按 id 倒序翻页（before 传上一页最小 id）
     POST /api/wish {name,text,mood,hp}    写：一条期许，写完立刻出现在墙上

   约束（都在服务端兜底，前端只是提示）：
     · name ≤ 16 字，留空记「匿名」；text 4–200 字（按字符算，中文算 1 个）
     · mood 只认白名单，乱传一律落 'snow'
     · 同 IP 每小时最多 5 条（src/rl.js 的 bumpRate，D1 计数、KV 兜底）
     · 蜜罐字段 hp 有值 = 机器人，直接返回成功但不入库（别让它探测出规则）
     · 敏感词命中直接拒绝（src/moderation.js），不做「二次确认」那一套
     · 没绑 D1（本地 / 老部署）时读返回空墙、写返回 503，页面会说明「暂时不可用」

   表 wishes 懒建，不需要去 D1 控制台手写 SQL（跟 rl / modlog 一个路子）：
     id INTEGER PK AUTOINCREMENT, uid, name, text, mood, ip, ua, created_at INTEGER, hidden INTEGER
   hidden=1 相当于下架，GET 里过滤掉；要删某条直接 UPDATE hidden=1 即可。
*/

import { bumpRate } from '../../src/rl.js';
import { scan as modScan } from '../../src/moderation.js';

/* 期许卡上的小图案（前端同名映射成 SVG），乱传就落 snow */
const MOODS = ['snow', 'star', 'gift', 'heart', 'candle', 'bell'];
const NAME_MAX = 16;
const TEXT_MIN = 4;
const TEXT_MAX = 200;
const MAX_PAGE = 50;

let SCHEMA = 0; /* 0 没试过 / 1 就绪 / -1 建表失败 */

function json(obj, status, headers) {
  const h = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, headers || {});
  return new Response(JSON.stringify(obj), { status: status || 200, headers: h });
}

async function ensure(DB) {
  if (SCHEMA === 1) return true;
  if (SCHEMA === -1) return false;
  try {
    await DB.prepare(
      'CREATE TABLE IF NOT EXISTS wishes (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, name TEXT NOT NULL, text TEXT NOT NULL, ' +
      'mood TEXT, ip TEXT, ua TEXT, created_at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)'
    ).run();
    try { await DB.prepare('CREATE INDEX IF NOT EXISTS idx_wishes_time ON wishes (created_at)').run(); } catch (e) {}
    SCHEMA = 1;
    return true;
  } catch (e) {
    console.error('wishes-schema:', e);
    SCHEMA = -1;
    return false;
  }
}

/* 期许正文：去控制字符、折叠空白、砍长度（按码点算，别把 emoji 劈成两半） */
function cleanText(v) {
  var s = String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  var cp = Array.from(s);
  if (cp.length > TEXT_MAX) s = cp.slice(0, TEXT_MAX).join('');
  return s;
}
function cleanName(v) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  var cp = Array.from(s);
  if (cp.length > NAME_MAX) s = cp.slice(0, NAME_MAX).join('');
  return s || '匿名';
}

export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const DB = env && env.DB;

  /* ---------- 读 ---------- */
  if (request.method === 'GET') {
    if (!DB) return json({ ok: true, items: [], total: 0, disabled: true });
    if (!(await ensure(DB))) return json({ ok: false, error: '存储未就绪' }, 503);
    var limit = Math.min(MAX_PAGE, Math.max(1, parseInt(url.searchParams.get('limit') || '24', 10) || 24));
    var before = parseInt(url.searchParams.get('before') || '0', 10) || 0;
    try {
      var st, rs;
      if (before > 0) {
        st = DB.prepare('SELECT id, name, text, mood, created_at FROM wishes WHERE COALESCE(hidden,0)=0 AND id < ? ORDER BY id DESC LIMIT ?').bind(before, limit);
      } else {
        st = DB.prepare('SELECT id, name, text, mood, created_at FROM wishes WHERE COALESCE(hidden,0)=0 ORDER BY id DESC LIMIT ?').bind(limit);
      }
      rs = await st.all();
      var items = (rs && rs.results) || [];
      var tot = 0;
      try {
        var t = await DB.prepare('SELECT COUNT(*) AS n FROM wishes WHERE COALESCE(hidden,0)=0').first();
        tot = Number(t && t.n) || 0;
      } catch (e) {}
      return json({ ok: true, items: items, total: tot, hasMore: items.length >= limit });
    } catch (e) {
      console.error('wishes-list:', e);
      return json({ ok: false, error: '读取失败' }, 500);
    }
  }

  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  /* ---------- 写 ---------- */
  var body = null;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '格式不对' }, 400); }
  body = body || {};

  /* 蜜罐：填了就当垃圾，假装成功 */
  if (String(body.hp || '').trim()) return json({ ok: true, item: null, ghost: true });

  var name = cleanName(body.name);
  var text = cleanText(body.text);
  var mood = MOODS.indexOf(String(body.mood || '')) >= 0 ? String(body.mood) : 'snow';
  if (Array.from(text).length < TEXT_MIN) return json({ ok: false, error: '再多写几个字吧（至少 4 个字）' }, 400);

  if (!DB) return json({ ok: false, error: '期许墙暂时不可用，请稍后再来' }, 503);
  if (!(await ensure(DB))) return json({ ok: false, error: '期许墙暂时不可用，请稍后再来' }, 503);

  var ip = request.headers.get('CF-Connecting-IP') || '';
  /* 同 IP 每小时 5 条；bumpRate 返回 true = 已超限。限流本身出错要放行。 */
  try {
    if (ip && await bumpRate(env, 'wish:' + ip, 5, 3600)) {
      return json({ ok: false, error: '写得有点急，休息一下再来' }, 429);
    }
  } catch (e) {}

  /* 敏感词：命中就拒绝，别把活动的墙变成过滤器的战场 */
  try {
    var sc = await modScan(env, name + ' ' + text);
    if (sc && sc.hits && sc.hits.length) {
      return json({ ok: false, error: '这段内容没通过自动审核，换个说法试试' }, 400);
    }
  } catch (e) {}

  var now = Date.now();
  var ua = (request.headers.get('User-Agent') || '').slice(0, 200);
  try {
    var ins = await DB.prepare(
      'INSERT INTO wishes (uid, name, text, mood, ip, ua, created_at, hidden) VALUES (?,?,?,?,?,?,?,0)'
    ).bind('', name, text, mood, ip, ua, now).run();
    var id = (ins && ins.meta && ins.meta.last_row_id) || 0;
    return json({
      ok: true,
      item: { id: id, name: name, text: text, mood: mood, created_at: now }
    });
  } catch (e) {
    console.error('wishes-insert:', e);
    return json({ ok: false, error: '没写进去，请稍后再试' }, 500);
  }
}
