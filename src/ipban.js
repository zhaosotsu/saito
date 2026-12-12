/* ===== IP 封禁（后台「IP 封禁」面板 + functions/_middleware.js 共用）=====

   ★ 数据存 KV，不动 D1：封禁要在**每个请求**上判断，而 D1 每请求一次查询
     既慢又按行计费。条目又很少（几十条顶天），所以策略是
     「整份清单存一个键 + isolate 内缓存 30 秒」。

   ★ 2026-11-11 改版（收到 KV 配额告警邮件后）：
     以前是「list 一次 + 逐条 get」，而拦截器每 30 秒就重读一次 —— 免费版 KV
     每天只有 **1000 次 list**，一个持续有流量的 isolate 一天就要 2880 次，
     list 一 429，listBans 静默返回 []，**封禁其实每天很早就失效了**。
     现在清单只存一个键 `ipban:index`，热路径只有 get（10 万 / 天，够用），
     不再 list。旧版每规则一个 `ipban:<规则>` 键会在首次读不到索引时自动迁移。

   键：`ipban:index` → `[{ ip, rule, reason, at, until, by }, ...]`
   值里每项：
       · `ip`    规范化后的规则（跟 rule 相同，老字段保留）
       · `rule`  同上
       · `reason` 站长填的原因（≤120 字）
       · `at`    写入时间（毫秒时间戳）
       · `until` 解封时间（毫秒时间戳）；**0 = 永久**
       · `by`    操作者（目前固定 admin）

   ★ 支持三种写法：
     · 单个 IP      1.2.3.4 / 2001:db8::1
     · IPv4 网段    1.2.3.0/24
     · IPv6 网段    2001:db8::/32（封 IPv6 建议按 /64，单个地址换个后缀就绕开了）

   ★ 两个必须保留的设计：
     1. **KV 读失败 / 没绑定 → 一律放行**。拦截器自己挂了也不能把整站带崩；
     2. **写完必须清缓存**：`banIp` / `unbanIp` 里都调了 `clearCache()`，
        否则同一个 isolate 里最长 30 秒还按老清单判断（面板显示已解封、实际还拦着）。

   ★ KV 是最终一致：写入后全球生效最长可能延迟 60 秒左右，
     后台面板上那句「最多 1 分钟生效」就是这么来的，别当成 bug。
*/

export const IPBAN_PREFIX = 'ipban:';
/* ★ 新版整份清单一个键（2026-11-11）。旧版是 IPBAN_PREFIX + 规则，只用于迁移读取 */
export const IPBAN_INDEX = 'ipban:index';

/* isolate 内缓存（30 秒）—— 只有拦截器用；后台面板走 listBans() 拿实时数据 */
const CACHE_MS = 30000;
let _cache = { t: 0, list: null };

export function cleanIp(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, '');
}

export function clearCache() {
  _cache = { t: 0, list: null };
}

/* ---------- IPv4 / IPv6 解析（返回字节数组，解析不了返回 null） ---------- */

function ip4Bytes(s) {
  const p = String(s || '').split('.');
  if (p.length !== 4) return null;
  const b = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(p[i])) return null;
    const n = parseInt(p[i], 10);
    if (n > 255) return null;
    b[i] = n;
  }
  return b;
}

function ip6Bytes(s) {
  let str = String(s || '');
  if (str.indexOf(':') < 0) return null;
  str = str.split('%')[0];                  /* 去掉 fe80::1%eth0 这种 zone id */
  if (str.indexOf('::') !== str.lastIndexOf('::')) return null;

  let head = str, tail = '';
  const dc = str.indexOf('::');
  if (dc >= 0) {
    head = str.slice(0, dc);
    tail = str.slice(dc + 2);
  }

  const parsePart = function (part) {
    const out = [];
    if (!part) return out;
    const segs = part.split(':');
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      /* 最后一段允许嵌 IPv4（::ffff:1.2.3.4） */
      if (i === segs.length - 1 && seg.indexOf('.') >= 0) {
        const v4 = ip4Bytes(seg);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/.test(seg)) return null;
      out.push(parseInt(seg, 16));
    }
    return out;
  };

  const h = parsePart(head), t = parsePart(tail);
  if (!h || !t) return null;

  let groups;
  if (dc >= 0) {
    const fill = 8 - h.length - t.length;
    if (fill < 0) return null;
    groups = h.concat(new Array(fill).fill(0), t);
  } else {
    if (h.length !== 8) return null;
    groups = h;
  }
  if (groups.length !== 8) return null;

  const b = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    b[i * 2] = (groups[i] >> 8) & 255;
    b[i * 2 + 1] = groups[i] & 255;
  }
  return b;
}

export function ipBytes(ip) {
  const s = cleanIp(ip);
  if (!s) return null;
  if (s.indexOf(':') >= 0) return ip6Bytes(s);
  return ip4Bytes(s);
}

function v4Str(b) {
  return b[0] + '.' + b[1] + '.' + b[2] + '.' + b[3];
}

function v6Str(b) {
  const g = [];
  for (let i = 0; i < 16; i += 2) g.push(((b[i] << 8) | b[i + 1]).toString(16));

  /* 找最长的一段连续 0，压成 ::（RFC 5952；只有 1 个 0 不压） */
  let best = -1, bestLen = 0, cur = -1, curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (g[i] === '0') {
      if (cur < 0) { cur = i; curLen = 0; }
      curLen++;
      if (curLen > bestLen) { bestLen = curLen; best = cur; }
    } else {
      cur = -1; curLen = 0;
    }
  }
  if (bestLen < 2) return g.join(':');
  return g.slice(0, best).join(':') + '::' + g.slice(best + bestLen).join(':');
}

/* ---------- 规则规范化 / 匹配 ---------- */

/* 把后台输入的规则规范化；非法返回 ''。
   CIDR 会把主机位清零（1.2.3.5/24 → 1.2.3.0/24），避免同一网段存出两个键。 */
export function normalizeRule(rule) {
  const s = cleanIp(rule);
  if (!s) return '';

  const slash = s.indexOf('/');
  if (slash < 0) {
    const b = ipBytes(s);
    if (!b) return '';
    return b.length === 4 ? v4Str(b) : v6Str(b);
  }

  const netStr = s.slice(0, slash);
  const bits = parseInt(s.slice(slash + 1), 10);
  const b = ipBytes(netStr);
  if (!b || isNaN(bits) || bits < 0 || bits > b.length * 8) return '';

  const full = Math.floor(bits / 8);
  const rem = bits % 8;
  if (rem) b[full] = b[full] & ((0xff << (8 - rem)) & 0xff);
  for (let i = full + (rem ? 1 : 0); i < b.length; i++) b[i] = 0;

  return (b.length === 4 ? v4Str(b) : v6Str(b)) + '/' + bits;
}

export function ipInRule(ip, rule) {
  const a = ipBytes(ip);
  const r = cleanIp(rule);
  if (!a || !r) return false;

  /* 单地址：直接比字节（规范化后大小写 / 压缩形式一致） */
  const slash = r.indexOf('/');
  if (slash < 0) {
    const b = ipBytes(r);
    if (!b || b.length !== a.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  const net = ipBytes(r.slice(0, slash));
  const bits = parseInt(r.slice(slash + 1), 10);
  if (!net || net.length !== a.length || isNaN(bits)) return false;
  if (bits < 0 || bits > a.length * 8) return false;

  const full = Math.floor(bits / 8);
  const rem = bits % 8;
  for (let i = 0; i < full; i++) if (a[i] !== net[i]) return false;
  if (rem) {
    const mask = (0xff << (8 - rem)) & 0xff;
    if ((a[full] & mask) !== (net[full] & mask)) return false;
  }
  return true;
}

/* ---------- KV 读写 ---------- */

/* 旧版布局（每规则一个 `ipban:<规则>` 键）—— 只在「还没有索引」时扫一次做迁移。
   ★ 这里故意让 list 的异常抛出去：list 额度满（429）时若当成「没有封禁」，
     会写出一个空索引，把以前的记录全抹掉。 */
async function scanLegacy(env) {
  const out = [];
  let cursor = null, pages = 0;
  do {
    const opt = { prefix: IPBAN_PREFIX };
    if (cursor) opt.cursor = cursor;
    const res = await env.BLOG_KV.list(opt);
    const keys = (res && res.keys) || [];
    for (let i = 0; i < keys.length; i++) {
      const name = keys[i].name;
      if (name === IPBAN_INDEX) continue;
      const rule = name.slice(IPBAN_PREFIX.length);
      let v = null;
      try { v = JSON.parse((await env.BLOG_KV.get(name)) || 'null'); } catch (e) { continue; }
      if (!v) continue;
      out.push({
        ip: v.ip || rule,
        rule: rule,
        reason: v.reason || '',
        at: Number(v.at) || 0,
        until: Number(v.until) || 0,
        by: v.by || ''
      });
    }
    cursor = (res && !res.list_complete && res.cursor) ? res.cursor : null;
    pages++;
  } while (cursor && pages < 10);
  return out;
}

/* 读全量清单（已过滤过期）。读失败返回 [] —— 上层据此放行。 */
export async function listBans(env) {
  if (!env || !env.BLOG_KV) return [];

  let arr = null;
  try {
    const raw = await env.BLOG_KV.get(IPBAN_INDEX);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    }
  } catch (e) { return []; }

  if (!arr) {
    try { arr = await scanLegacy(env); } catch (e) { return []; }
    /* 迁移只在扫描**成功**时写索引（见 scanLegacy 上面那段） */
    try { await env.BLOG_KV.put(IPBAN_INDEX, JSON.stringify(arr)); } catch (e) {}
  }

  const now = Date.now();
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i];
    if (!b) continue;
    const until = Number(b.until) || 0;
    if (until && until <= now) continue;
    out.push({
      ip: b.ip || b.rule || '',
      rule: b.rule || b.ip || '',
      reason: b.reason || '',
      at: Number(b.at) || 0,
      until: until,
      by: b.by || ''
    });
  }

  out.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
  return out;
}

/* 拦截器专用：30 秒缓存 */
export async function cachedBans(env) {
  if (_cache.list && Date.now() - _cache.t < CACHE_MS) return _cache.list;
  const list = await listBans(env);
  _cache = { t: Date.now(), list: list };
  return list;
}

/* 这个 IP 命中哪条封禁？没有返回 null */
export async function findBan(env, ip) {
  const s = cleanIp(ip);
  if (!s) return null;
  let list = [];
  try { list = await cachedBans(env); } catch (e) { return null; }
  for (let i = 0; i < list.length; i++) {
    if (ipInRule(s, list[i].rule)) return list[i];
  }
  return null;
}

/* 写一条封禁。until=0 表示永久。
   读-改-写整份索引（封禁是低频操作，只有站长点按钮才会走这里）。 */
export async function banIp(env, rule, opts) {
  const r = normalizeRule(rule);
  if (!r) return null;

  const now = Date.now();
  const o = opts || {};
  const until = Number(o.until) || 0;
  /* 给了一个已经过去的时间：不要当成「永久」（那是最危险的误解），直接不写 */
  if (until && until <= now) return null;
  const obj = {
    ip: r,
    rule: r,
    reason: String(o.reason || '').slice(0, 120),
    at: now,
    until: until,
    by: String(o.by || 'admin').slice(0, 40)
  };

  if (env && env.BLOG_KV) {
    let cur = [];
    try { cur = await listBans(env); } catch (e) { cur = []; }
    /* listBans 已经滤掉过期项，所以这次重写顺手把过期的清出去了 */
    const next = cur.filter(function (b) { return b.rule !== r && b.ip !== r; });
    next.push(obj);
    await env.BLOG_KV.put(IPBAN_INDEX, JSON.stringify(next));
  }

  clearCache();
  return obj;
}

/* 解封。raw 可以传规范化后的规则，也可以传原文。 */
export async function unbanIp(env, raw) {
  const s = cleanIp(raw);
  if (!s || !env || !env.BLOG_KV) return false;

  const r = normalizeRule(s) || s;
  let cur = [];
  try { cur = await listBans(env); } catch (e) { cur = []; }
  const next = cur.filter(function (b) { return b.rule !== r && b.rule !== s && b.ip !== s; });
  try { await env.BLOG_KV.put(IPBAN_INDEX, JSON.stringify(next)); } catch (e) {}

  /* 旧版每规则一个键：顺手删掉（解封是低频操作，不心疼 delete 额度） */
  try { await env.BLOG_KV.delete(IPBAN_PREFIX + r); } catch (e) {}
  if (r !== s) { try { await env.BLOG_KV.delete(IPBAN_PREFIX + s); } catch (e) {} }

  clearCache();
  return true;
}
