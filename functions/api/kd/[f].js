/* ===== functions/api/kd/[f].js —— kuromoji 脚本 + 词典代理（边缘缓存） ===== */

const BASES = [
  'https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/',
  'https://unpkg.com/kuromoji@0.1.2/'
];

export async function onRequest(context) {
  const { params, request } = context;
  const f = String(params.f || '');

  /* 只放行 kuromoji 自己的文件，避免变成开放代理 */
  let upstream = '';
  if (/^[a-z_]+\.dat\.gz$/.test(f)) upstream = 'dict/' + f;
  else if (f === 'kuromoji.js') upstream = 'build/kuromoji.js';
  else return new Response('not found', { status: 404 });

  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).toString(), request);

  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  let body = null, ok = false;
  for (let i = 0; i < BASES.length; i++) {
    try {
      const r = await fetch(BASES[i] + upstream, {
        cf: { cacheTtl: 31536000, cacheEverything: true }
      });
      if (r.ok) { body = r.body; ok = true; break; }
    } catch (e) { /* 换下一个源 */ }
  }
  if (!ok) return new Response('upstream failed', { status: 502 });

  const res = new Response(body, {
    status: 200,
    headers: {
      'Content-Type': f.endsWith('.gz')
        ? 'application/gzip'
        : 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*'
    }
  });
  context.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}
