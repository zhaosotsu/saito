// functions/api/track.js —— 访客打点（D1 版）
import { bumpRate } from '../../src/rl.js';
/* ★ 2026-10-30 安全修复：加防刷。
   以前这个接口无鉴权、无限流，每次 GET 都 INSERT 一行 visits 并更新 stats_daily，
   一个 `for` 循环就能把 D1 的存储 / 写入次数刷爆（D1 按行读写计费），统计也全废。
   现在按「IP + 分钟」分桶，每分钟最多 6 次写入；超了**静默返回 ok**（不报错，
   前端 track.js 不关心返回值），正常访客一页一次，完全不受影响。 */
export async function onRequest(context) {
  const { env, request } = context;
  const DB = env.DB;
  if (!DB) return new Response('ok');
  const url = new URL(request.url);
  const page = (url.searchParams.get('slug') || 'home').slice(0, 120);
  const ip = (request.headers.get('CF-Connecting-IP') || '');
  const cc = (request.headers.get('CF-IPCountry') || '').toUpperCase();

  /* 每分钟每 IP 最多 6 次 —— ★ 2026-11-11 起计数走 D1（src/rl.js），不再写 KV。
     KV 免费版一天只有 1000 次写，这里以前是一页一写，几百次阅读就把写额度吃穿，
     之后登录 / 发文 / 评论的 KV 写全部 429。D1 免费 10 万行写 / 天，防刷效果一样。 */
  try {
    const mk = 'tk:' + Math.floor(Date.now() / 60000) + ':' + ip;
    if (await bumpRate(env, mk, 6, 180)) return new Response('ok');
  } catch (e) { /* 限流挂了就照常写，不因为限流把统计搞停 */ }

  try {
    const t = Date.now();
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    /* 今天该 IP 是否首次（UV 判断）——必须在 INSERT 前查 */
    const seen = await DB.prepare('SELECT 1 FROM visits WHERE t >= ? AND ip = ? LIMIT 1')
      .bind(dayStart.getTime(), ip).first();
    /* 写访问明细 */
    await DB.prepare('INSERT INTO visits (t, ip, page, cc) VALUES (?, ?, ?, ?)')
      .bind(t, ip, page, cc).run();
    /* PV +1 */
    const date = new Date().toISOString().slice(0, 10);
    const day = await DB.prepare('SELECT pv FROM stats_daily WHERE date = ?').bind(date).first();
    if (day) await DB.prepare('UPDATE stats_daily SET pv = pv + 1 WHERE date = ?').bind(date).run();
    else await DB.prepare('INSERT INTO stats_daily (date, pv, uv) VALUES (?, 1, 0)').bind(date).run();
    /* UV +1（首次访问） */
    if (!seen) await DB.prepare('UPDATE stats_daily SET uv = uv + 1 WHERE date = ?').bind(date).run();
  } catch (e) {}
  return new Response('ok');
}
