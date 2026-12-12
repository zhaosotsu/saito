// functions/api/site.js
// 公开读站点 SEO 配置（来自 Cloudflare KV 的 site_settings，后台「站点设置」写入）
// ★ 缓存只留 60 秒：以前是 300 秒，后台改完要等 5 分钟才生效，很像「设置了没用」。
// ★ 2026-11-11：加一层 isolate 内 60 秒缓存 —— 这是每个页面都会拉一次的接口，
//   以前每个访客每分钟都要真读一次 KV，白吃读额度（免费版 10 万 / 天）。
const CACHE_MS = 60000;
let CACHE = { t: 0, body: '' };
export async function onRequest(context){
  const {env}=context;
  const now = Date.now();
  if (CACHE.body && now - CACHE.t < CACHE_MS) {
    return new Response(CACHE.body, {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' }
    });
  }
  let s={};
  try{ s=JSON.parse((await env.BLOG_KV.get('site_settings'))||'{}'); }catch(e){}
  const body = JSON.stringify(s);
  CACHE = { t: now, body: body };
  return new Response(body,{
    status:200,
    headers:{
      'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'public, max-age=60'
    }
  });
}
