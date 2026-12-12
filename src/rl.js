/* ===== 限流计数（D1 优先，KV 兜底）—— 2026-11-11 =====

   起因：免费版 Workers KV 每天只有 **1000 次写 / 1000 次 list**，而限流是
   「按 IP 按分钟」计数，天然是「一页一写」——一篇阅读打两次（track 的 tk: 和
   blog 的 pv:view），几百次阅读就把写额度吃穿，之后所有 KV 写（登录、发评论、
   发文）一起 429。收到 Cloudflare 的配额告警邮件才暴露出来。

   现在计数改走 D1（免费额度 10 万行写 / 天，宽 100 倍）：
   表 rl(k TEXT PRIMARY KEY, n INTEGER, exp INTEGER)，懒建，过期的桶下一次写自动重置。
   没绑 D1（老部署 / 本地没带 --d1）时自动退回 KV，行为和以前完全一样。

   用法：
     if (await bumpRate(env, key, limit, ttlSec)) return 拒绝;
   —— 返回 true 表示这次已经超限；计数本身失败一律放行（限流挂了不能把站点拦死）。
*/

let READY = 0;   /* 0 = 没试过 / 1 = 就绪 / -1 = 建表失败（本 isolate 内不再重试） */

async function ensure(env) {
  if (READY === 1) return true;
  if (READY === -1) return false;
  try {
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS rl (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, exp INTEGER NOT NULL DEFAULT 0)'
    ).run();
    READY = 1;
    return true;
  } catch (e) {
    /* 只读副本 / 没有写权限之类：退回 KV，不要每次请求都再试一次 */
    READY = -1;
    return false;
  }
}

/* 计数 +1 并判断是否超限。返回 true = 超限。 */
export async function bumpRate(env, key, limit, ttlSec) {
  if (!env || !key) return false;
  const lim = Number(limit) || 1;
  const ttl = Math.max(60, Number(ttlSec) || 60) * 1000;   /* KV TTL 最低 60 秒 */
  const now = Date.now();

  if (env.DB) {
    try {
      if (await ensure(env)) {
        /* 一条语句完成「插入 / 累加 / 过期重置」，原子，不用先读后写 */
        const r = await env.DB.prepare(
          'INSERT INTO rl (k, n, exp) VALUES (?, 1, ?) ' +
          'ON CONFLICT(k) DO UPDATE SET ' +
          'n = CASE WHEN rl.exp < ? THEN 1 ELSE rl.n + 1 END, ' +
          'exp = CASE WHEN rl.exp < ? THEN excluded.exp ELSE rl.exp END ' +
          'RETURNING n'
        ).bind(key, now + ttl, now, now).all();
        const row = (r && r.results && r.results[0]) || null;
        const n = Number(row && row.n) || 1;
        /* 顺手清过期桶：1% 概率，别每次写都多一条 DELETE（D1 也按行计费） */
        if (Math.random() < 0.01) {
          try { await env.DB.prepare('DELETE FROM rl WHERE exp < ?').bind(now).run(); } catch (e) {}
        }
        return n > lim;
      }
    } catch (e) { /* D1 出错 → 走 KV 兜底 */ }
  }

  if (env.BLOG_KV) {
    try {
      const n0 = parseInt((await env.BLOG_KV.get(key)) || '0', 10) || 0;
      if (n0 >= lim) return true;
      await env.BLOG_KV.put(key, String(n0 + 1), { expirationTtl: Math.max(60, Math.round(ttl / 1000)) });
      return false;
    } catch (e) { return false; }
  }

  return false;
}
