/* ===== functions/api/lib/[[path]].js —— 前端库 CDN 代理（白名单 + 边缘缓存） ===== */

const SOURCES = [
  {
    /* 国内镜像优先 */
    base: 'https://registry.npmmirror.com/',
    fmt: function (p) {
      const m = p.match(/^([^@/]+)@([^/]+)\/(.+)$/);
      return m ? (m[1] + '/' + m[2] + '/files/' + m[3]) : null;
    }
  },
  { base: 'https://cdn.jsdelivr.net/npm/', fmt: function (p) { return p; } },
  { base: 'https://unpkg.com/', fmt: function (p) { return p; } }
];

/* 白名单：只放行这几个包的这几个目录 */
const ALLOW = [
  /^katex@[0-9.]+\/dist\//,
  /^mermaid@[0-9.]+\/dist\//,
  /^xlsx@[0-9.]+\/dist\//,
  /^highlight\.js@[0-9.]+\/(styles|lib)\//,
  /^@highlightjs\/cdn-assets@[0-9.]+\//
];

function guessType(p) {
  if (/\.css$/.test(p)) return 'text/css; charset=utf-8';
  if (/\.js$/.test(p)) return 'application/javascript; charset=utf-8';
  if (/\.json$/.test(p)) return 'application/json; charset=utf-8';
  if (/\.woff2$/.test(p)) return 'font/woff2';
  if (/\.woff$/.test(p)) return 'font/woff';
  if (/\.ttf$/.test(p)) return 'font/ttf';
  if (/\.svg$/.test(p)) return 'image/svg+xml';
  return 'application/octet-stream';
}

export async function onRequest(context) {
  const { params, request } = context;
  const path = Array.isArray(params.path) ? params.path.join('/') : String(params.path || '');
  if (!path) return new Response('not found', { status: 404 });

  /* ★ 2026-11-11 安全整改：白名单只锚定「前缀」，`katex@0.16.9/dist/../../某个包`
     照样能通过下面的正则；到了 jsDelivr / unpkg 那边会被规范化成上游根目录，
     于是这个接口就等于一个**能拉 npm 上任意包的开放代理**。
     所以在正则之前先做路径检查：
       · 出现 `..` 段 / 反斜杠 / 冒号 / 开头斜杠 → 直接拒；
       · URL 编码的 `%2e`(.) `%2f`(/) `%5c`(\) `%00` 也拒（解码后就能穿越）。 */
  const lp = path.toLowerCase();
  if (path.length > 300 || path.indexOf('..') >= 0 || path.indexOf('\\') >= 0
      || path.indexOf(':') >= 0 || path.charAt(0) === '/'
      || lp.indexOf('%2e') >= 0 || lp.indexOf('%2f') >= 0
      || lp.indexOf('%5c') >= 0 || lp.indexOf('%00') >= 0) {
    return new Response('bad path', { status: 400 });
  }

  if (!ALLOW.some(function (re) { return re.test(path); })) {
    return new Response('not allowed', { status: 403 });
  }

  const method = String(request.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('method not allowed', { status: 405, headers: { 'Allow': 'GET, HEAD' } });
  }

  const cache = caches.default;
  const key = new Request(new URL(request.url).toString(), request);
  const hit = await cache.match(key);
  if (hit) return hit;

  let body = null, ctype = '';
  for (let i = 0; i < SOURCES.length; i++) {
    const rel = SOURCES[i].fmt(path);
    if (!rel) continue;
    try {
      const r = await fetch(SOURCES[i].base + rel, {
        cf: { cacheTtl: 31536000, cacheEverything: true }
      });
      if (r.ok) { body = r.body; ctype = r.headers.get('content-type') || ''; break; }
    } catch (e) { /* 换下一个源 */ }
  }
  if (!body) return new Response('upstream failed', { status: 502 });

  const res = new Response(body, {
    status: 200,
    headers: {
      'Content-Type': ctype && ctype.indexOf('text/html') < 0 ? ctype : guessType(path),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff'
    }
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}
