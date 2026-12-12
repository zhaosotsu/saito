/* ===== functions/api/img.js —— 图片代理（域名白名单 + 边缘缓存）
   用途：音频封面兜底时抓来的外站图（iTunes / Deezer / Cover Art Archive）走这里，
        避免热链、避免防盗链、顺便吃 Cloudflare 边缘缓存。
   用法：/api/img?u=<encodeURIComponent(图片URL)> */

const ALLOW_HOST = [
  /(^|\.)mzstatic\.com$/i,          /* Apple / iTunes 封面 */
  /(^|\.)dzcdn\.net$/i,             /* Deezer 封面 */
  /(^|\.)coverartarchive\.org$/i,   /* MusicBrainz Cover Art Archive */
  /(^|\.)archive\.org$/i,
  /(^|\.)jsdelivr\.net$/i,          /* 站内媒体库（GitHub → jsDelivr） */
  /(^|\.)githubusercontent\.com$/i,
  /(^|\.)zhaosotsu\.com$/i
];

export async function onRequest(context) {
  const { request } = context;
  const raw = new URL(request.url).searchParams.get('u') || '';
  if (!raw) return new Response('need u', { status: 400 });

  let target;
  try { target = new URL(raw); } catch (e) { return new Response('bad url', { status: 400 }); }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    return new Response('bad protocol', { status: 400 });
  }
  if (!ALLOW_HOST.some(function (re) { return re.test(target.hostname); })) {
    return new Response('host not allowed', { status: 403 });
  }

  const cache = caches.default;
  const key = new Request(new URL(request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      headers: { 'User-Agent': 'zhaosotsu-img-proxy', 'Accept': 'image/*' },
      cf: { cacheTtl: 2592000, cacheEverything: true }
    });
  } catch (e) {
    return new Response('upstream error', { status: 502 });
  }
  if (!upstream.ok) return new Response('upstream ' + upstream.status, { status: 502 });

  const ct = upstream.headers.get('content-type') || '';
  if (ct && ct.indexOf('image/') !== 0) return new Response('not an image', { status: 415 });

  const res = new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': ct || 'image/jpeg',
      'Cache-Control': 'public, max-age=2592000, immutable',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff'
    }
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}
