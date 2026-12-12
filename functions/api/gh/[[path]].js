/* ===== functions/api/gh/[[path]].js —— 媒体仓库「自家代理」（替代 jsDelivr） =====
   ★ 为什么要有它（2026-10-16 实测，别再改回直接用 jsDelivr）：
     媒体文件存在 GitHub 公开仓库（GH_OWNER/GH_REPO），以前前端直接用 jsDelivr：
       https://cdn.jsdelivr.net/gh/<owner>/<repo>@main/<file>
     jsDelivr 官方 README 明写两条硬限制：
       · 单文件 > 20MB  → 403
         （实测 msshxv8r_pm2pfl.mp4 20.15MB 就是 403，body 只有 140 字节的错误文本）
       · 仓库 > 150MB   → **不再服务新文件**（老文件靠它自己的 CDN 缓存还能访问，
         所以症状特别像「上传成功了但图出不来」，极难排查）
     本站媒体仓库当时 378.6MB / 430 个文件，早就越线。
     改成走这里：Pages Functions 回源 GitHub raw，自己吃 Cloudflare 边缘缓存，
     跟 jsDelivr 的体积 / 单文件限制彻底无关。

   用法：/api/gh/<文件名>  或  /api/gh/<子目录>/<文件名>
   ★ 前缀（MEDIA_BASE）在 upload.js / media.js 里也各有一份，改一处要一起改。
   ★ 上游顺序：
       ① raw.githubusercontent.com —— 支持 Range（视频 / 音频拖进度必需），实测可用
       ② cdn.jsdelivr.net          —— 兜底，老文件在它那还有缓存，raw 被限流时还能出图 */

const BRANCH = 'main';                       /* 与 upload.js / media.js 写入的分支一致 */

/* 上游不给 Content-Type 时按后缀兜底（跟 api/lib/[[path]].js 同一套写法） */
function guessType(p) {
  if (/\.(png)$/i.test(p)) return 'image/png';
  if (/\.(jpe?g)$/i.test(p)) return 'image/jpeg';
  if (/\.(gif)$/i.test(p)) return 'image/gif';
  if (/\.(webp)$/i.test(p)) return 'image/webp';
  if (/\.(avif)$/i.test(p)) return 'image/avif';
  if (/\.(bmp)$/i.test(p)) return 'image/bmp';
  if (/\.(svg)$/i.test(p)) return 'image/svg+xml';
  if (/\.(ico)$/i.test(p)) return 'image/x-icon';
  if (/\.(mp4|m4v)$/i.test(p)) return 'video/mp4';
  if (/\.(mov)$/i.test(p)) return 'video/quicktime';
  if (/\.(webm|ogv)$/i.test(p)) return 'video/webm';
  if (/\.(mp3)$/i.test(p)) return 'audio/mpeg';
  if (/\.(wav)$/i.test(p)) return 'audio/wav';
  if (/\.(m4a)$/i.test(p)) return 'audio/mp4';
  if (/\.(aac)$/i.test(p)) return 'audio/aac';
  if (/\.(ogg|opus)$/i.test(p)) return 'audio/ogg';
  if (/\.(flac)$/i.test(p)) return 'audio/flac';
  if (/\.(pdf)$/i.test(p)) return 'application/pdf';
  if (/\.(txt|md)$/i.test(p)) return 'text/plain; charset=utf-8';
  if (/\.(json)$/i.test(p)) return 'application/json; charset=utf-8';
  if (/\.(csv|tsv)$/i.test(p)) return 'text/csv; charset=utf-8';
  return 'application/octet-stream';
}

export async function onRequest(context) {
  const { params, request, env } = context;

  const owner = env.GH_OWNER;
  const repo  = env.GH_REPO;
  if (!owner || !repo) return new Response('media not configured', { status: 500 });

  /* ★ params.path 是 URL 里的**原始**片段 —— Cloudflare Pages 不替你解码：
     浏览器请求汉字文件时会发成 /api/gh/xxx_%E4%BB%8E…jpg，params.path 拿到的
     就是带 % 的这一串（不是汉字）。所以这里先按段解码回真名。
     ★ `%2F` 在 pathname 里会被上游规范化成 `/`，逐段解码后不会再生成新的段，
       段内解出来的 `/` 交给下面 encodeURIComponent 变成 `%2F`，不会跨目录。
     ★ 文件名里不会有 %（upload.js 只保留汉字 / 字母 / 数字 / _ -），
       解码失败（畸形转义）就当原样用，不让整个请求 500。 */
  function decSeg(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  const segs = (Array.isArray(params.path) ? params.path : [String(params.path || '')])
    .map(function (s) { return decSeg(String(s == null ? '' : s)); })
    .filter(function (s) { return s !== ''; });

  /* ★ 仓库别名（2026-10-29）：/api/gh/@sports/<path> → env.GH_REPO_SPORTS
     为什么要有它：运动会这种一次几百个文件的专题单独放一个仓库，
     主媒体仓库（约 380MB）就不会被顶到 GitHub 的 1GB 警告线；
     两个仓库互不影响，清理 / 备份也能分开做。
     ★ 没有配 GH_REPO_SPORTS 时，`@sports` 只当普通文件名用 —— 老 URL 行为不变。
     ★ 别名段在切仓库后被 shift 掉，不会进 path（也不会进回源 URL）。
     ★ 缓存 key 还是完整请求 URL，天然带 @sports，两个仓库不会串缓存。 */
  let repoName = repo;
  const head = segs[0] || '';
  if (head.charAt(0) === '@') {
    const key = head.slice(1).toLowerCase();
    const map = { sports: env.GH_REPO_SPORTS };
    if (key && map[key]) {
      repoName = String(map[key]);
      segs.shift();
    }
  }

  const path = segs.join('/');
  if (!path) return new Response('not found', { status: 404 });

  /* 路径安全：不放过 .. 穿越 / 协议头 / 超长路径。
     ★ 必须在**解码之后**校验：`%2e%2e` / `%3A` 这类写法解码前看着人畜无害，
       放到这里再查才拦得住。
     （upload.js 生成的文件名只含 [A-Za-z0-9_-]、汉字和扩展名里的点，正常请求不会命中这里） */
  if (path.length > 300 || path.indexOf('..') >= 0 || path.indexOf(':') >= 0 || path.charAt(0) === '/') {
    return new Response('bad path', { status: 400 });
  }

  const method = String(request.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('method not allowed', { status: 405, headers: { 'Allow': 'GET, HEAD' } });
  }

  /* ★ 逐段 encode：文件名可能是汉字（upload.js 会保留汉字），必须编码后才能回源。
     ★ 只编这**一次**：path 上面已经解码成真名，这里编出来才是回源要的 %E4%BB%8E…。
       以前这里直接对「还带着 % 的 params.path」又编了一遍，
       % → %25 → 上游 URL 变成 %25E4%25BB%25…（双重编码），
       GitHub 上没有这种文件名的东西，两个源全 404。
       症状特别像上传接口坏了：**纯 ASCII 文件名的图正常，中文文件名的图全裂**，
       而 /api/upload 返回 200、/api/media 也能列出这些文件（见 ARCHITECTURE.md 坑 17）。 */
  const enc = path.split('/').map(function (s) { return encodeURIComponent(s); }).join('/');

  /* ★ 缓存只吃「不带 Range 的 GET」：
     Cache API 存的是整份响应，带 Range 的请求必须透传，
     否则视频拖进度会拿到 200 全量而不是 206 片段。 */
  const range = request.headers.get('Range');
  const useCache = method === 'GET' && !range;
  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).toString());
  if (useCache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const urls = [
    'https://raw.githubusercontent.com/' + owner + '/' + repoName + '/' + BRANCH + '/' + enc,
    /* 兜底源：老文件在 jsDelivr 上通常还有缓存（新文件它已经不服务了） */
    'https://cdn.jsdelivr.net/gh/' + owner + '/' + repoName + '@' + BRANCH + '/' + enc
  ];

  let upstream = null;
  for (let i = 0; i < urls.length; i++) {
    const init = {
      method: method,
      headers: range ? { 'Range': range } : {}
    };
    /* ★ 带 Range 时不能开 cacheEverything：
       Cloudflare 缓存对象不支持 Range 时会吐整份文件，拖动就废了。 */
    if (!range) init.cf = { cacheTtl: 31536000, cacheEverything: true };
    try {
      const r = await fetch(urls[i], init);
      if (r.ok || r.status === 206) { upstream = r; break; }
      upstream = r;                       /* 记下最后一个错误响应，两个源都挂了就原样透传 */
    } catch (e) { /* 换下一个源 */ }
  }
  if (!upstream) return new Response('upstream failed', { status: 502 });

  const uh = upstream.headers;
  const headers = new Headers();
  /* ★ 上游（raw.githubusercontent.com）对 mp4 / 音频经常回 `application/octet-stream`，
     浏览器 <video> 虽然大多能嗅探，但 iOS Safari 对 MIME 很挑，会直接不出画面。
     扩展名是 upload.js / 脚本生成的、可靠，所以上游给 octet-stream 时按后缀纠正；
     上游给了明确类型（image/jpeg 等）就原样保留，不覆盖。 */
  const upType = String(uh.get('content-type') || '');
  const guessed = guessType(path);
  headers.set('Content-Type',
    (!upType || /^application\/octet-stream/i.test(upType)) ? guessed : upType);
  /* ★ 长缓存只给「真拿到文件」的响应：
     文件名带「时间戳 + 随机串」，内容不会变 → 200 / 206 给 immutable 是安全的。
     ★ 4xx / 5xx 一律 no-store —— 以前这里是无条件 immutable，
       连 404 也被浏览器和 Cloudflare 边缘**缓存一年**：
       临时故障、或像坑 17 那种代码 bug 修好并部署之后，
       缓存命中时 Functions 根本不会执行，线上看着就是「明明修好了还是一片裂图」
       （2026-10-17 就踩了：curl 同一个 URL 加个 ?x=1 是 200，不带 query 还是 404，
        响应头里 Age: 36750 / cf-cache-status: HIT）。 */
  if (upstream.ok || upstream.status === 206) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    headers.set('Cache-Control', 'no-store');
  }
  headers.set('Access-Control-Allow-Origin', '*');   /* 文章页 canvas 取首帧 / 取色要用 */
  headers.set('X-Content-Type-Options', 'nosniff');
  /* ★ 2026-10-30 安全修复：svg 一律进沙箱。
     svg 是唯一能内嵌脚本的图片格式，而这里又是**同源**直出（zhaosotsu.com/api/gh/x.svg），
     直接在地址栏打开就会以本站源执行里面的 <script> / onload → 可读走 localStorage 的 admin_token。
     纵深层：upload.js 已经不允许再传 svg（新文件进不来），这里管的是**仓库里已有的历史 svg**。
     CSP sandbox 让文档变成不透明源、禁脚本、禁表单，同时不影响 <img src="...svg"> 的正常显示
     （子资源加载不执行脚本，本来就不受影响）。 */
  if (/\.svg$/i.test(path)) {
    headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  headers.set('Accept-Ranges', 'bytes');
  headers.set('X-Media-Repo', repoName);            /* 排查「到底读的哪个仓库」用 */
  const cr = uh.get('content-range');
  if (cr) headers.set('Content-Range', cr);          /* 206 必须带 */
  /* ★ 不手动写 Content-Length：body 是流，交给运行时算，写死了反而会不一致 */

  const res = new Response(method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: headers
  });

  if (useCache && upstream.ok) {
    context.waitUntil(cache.put(cacheKey, res.clone()));
  }
  return res;
}
