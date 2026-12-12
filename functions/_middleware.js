/* ===== 节庆主题：远程开关 + 60 秒缓存 ===== */
let FEST = { t: 0, head: '', body: '' };
async function festivalAssets(env) {
  if (Date.now() - FEST.t < 60000) return FEST;
  let head = '', body = '';
  try {
    const raw = await env.BLOG_KV.get('festival:active');
    const cfg = raw ? JSON.parse(raw) : null;
    if (cfg && cfg.id && /^[a-z0-9_-]+$/i.test(cfg.id) && (!cfg.until || Date.now() < cfg.until)) {
      /* 先上内联脚本（决定要不要开），再上样式 → 无闪烁。
         ★ 关闭记忆按节庆分开存 `fest-off:<id>`：以前统一用 `fest-off`，
         国庆点过「×」的访客就永远看不到下一个节日的装饰了。
         各套装的 assets/festival/<id>.js 里的 OFF_KEY 必须跟这里一模一样。 */
      head = '<script>(function(){try{if(localStorage.getItem("fest-off:' + cfg.id + '")==="1")return;'
           + '}catch(e){}document.documentElement.classList.add("fest-on");})();<\/script>'
           + '<link rel="stylesheet" href="/assets/festival/' + cfg.id + '.css">';
      body = '<script src="/assets/festival/' + cfg.id + '.js" defer></script>';
    }
  } catch (e) {}
  FEST = { t: Date.now(), head: head, body: body };
  return FEST;
}

// functions/_middleware.js —— 给整个域名下所有 HTML 页面自动注入脚本
import { maybeAutoDigest } from '../src/digest.js';
import { findBan } from '../src/ipban.js';
import { adminAuthOk } from '../src/adminauth.js';

/* ★ 媒体 URL 缓存破坏（2026-10-17，详见 ARCHITECTURE.md 坑 17）
   旧代码给 /api/gh 的 404 / 403 也发了 `Cache-Control: immutable`（一年），
   于是这些错误被浏览器缓存**和** Cloudflare 各边缘节点缓存（节点之间互相独立）。
   结果就是：我这边 curl 是 200，你那边（无痕也一样）还是 404/403 ——
   强刷 / 清浏览器缓存只能清本地那份，**清不到边缘节点**。
   唯一不依赖后台 purge 的解法：给媒体 URL 补 `?v=2`，换一个缓存 key，绕过所有旧错误缓存。
   ★ 以后若再出现「所有人都缓存了坏结果」，把 MEDIA_VER 改成 v=3 再发一次即可。 */
const MEDIA_VER = 'v=2';
const MEDIA_RE = /(\/api\/gh\/[^"'\s<>?#]+\.(?:jpe?g|png|gif|webp|avif|bmp|ico|svg|mp4|m4v|mov|webm|ogv|mp3|wav|m4a|aac|ogg|opus|flac|pdf|csv|tsv|xlsx|xls|ods|txt|md|json))(?=["'\s<>|)]|$)/gi;

function bustMediaUrls(html) {
  return String(html).replace(MEDIA_RE, '$1?' + MEDIA_VER);
}

/* 客户端兜底：评论 / 用户主页这些是 JS 动态插入的 img，服务端替换够不到，用 MutationObserver 补 */
const BUST_SCRIPT = '<script>(function(){var V="' + MEDIA_VER + '";'
  + 'function bust(u){if(!u||u.indexOf("/api/gh/")<0)return u;if(u.indexOf(V)>=0)return u;'
  +   'return u+(u.indexOf("?")>=0?"&":"?")+V;}'
  + 'function fix(el){if(!el||el.nodeType!==1)return;var t=el.tagName;'
  +   'if(t!=="IMG"&&t!=="VIDEO"&&t!=="AUDIO"&&t!=="SOURCE")return;'
  +   '["src","poster"].forEach(function(k){var a=el.getAttribute(k);if(!a)return;var b=bust(a);if(b!==a)el.setAttribute(k,b);});}'
  + 'function scan(r){if(!r)return;if(r.nodeType===1)fix(r);'
  +   'if(r.querySelectorAll)Array.prototype.forEach.call(r.querySelectorAll("img,video,audio,source"),fix);}'
  + 'scan(document);'
  + 'try{new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var m=ms[i];'
  +   'if(m.type==="attributes"){fix(m.target);continue;}'
  +   'for(var j=0;j<m.addedNodes.length;j++)scan(m.addedNodes[j]);}'
  +   '}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["src","poster"]});}catch(e){}'
  + '})();<\/script>';

/* ===== IP 封禁（2026-11-07）=====
   后台「IP 封禁」面板写 KV `ipban:index`（整份清单一个键，2026-11-11 起；
   以前每规则一个键 + 每 30 秒 list，list 额度 1000/天 撑不住，见 ARCHITECTURE.md 坑 22），
   这里在**每个请求**进来时先查一遍：
   命中就整站拦掉（HTML 给拦截页、/api/ 给 JSON、静态资源给纯 403）。

   三条放行规则，都是有原因的，别删：
   1. **管理员 cookie 有效就放行** —— 站长不小心封到自己（或者公司 / 学校出口 IP
      被封），仍然能进后台解封；
   2. **登录 / 退出 / 校验放行** —— `/api/admin?action=login|logout|check` 这三个
      action 不参与拦截；会话过期时若连登录接口都被拦，就没有任何入口能解开
      （登录本身有 Turnstile + 同 IP 15 分钟 5 次失败的限制）；
   3. **KV 读失败一律放行** —— 拦截器自己挂了，不能把整站带下水。 */
const BAN_HTML_ESC = function (s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};

/* 毫秒时间戳 → 北京时间字符串（拦截页 / JSON 都用这个，访客和中国站长看到的是同一时区） */
function banTimeText(ms) {
  const n = Number(ms) || 0;
  if (!n) return '';
  const d = new Date(n + 8 * 3600000);
  return d.toISOString().slice(0, 16).replace('T', ' ') + '（北京时间）';
}

/* 登录 / 退出 / 校验这几个 action 不参与拦截（见上面第 2 条） */
function isAdminGate(request) {
  try {
    const u = new URL(request.url);
    if (u.pathname !== '/api/admin') return false;
    const a = u.searchParams.get('action') || '';
    return a === 'login' || a === 'logout' || a === 'check';
  } catch (e) {
    return false;
  }
}

async function adminBypass(request, env) {
  if (isAdminGate(request)) return true;
  try { return await adminAuthOk(env, request); } catch (e) { return false; }
}

/* 命中封禁后的响应：接口 / 静态资源给紧凑 JSON + 纯文本，HTML 给一页人话 */
function banResponse(request, ban, ip) {
  const reason = (ban && ban.reason) || '';
  const until = Number(ban && ban.until) || 0;
  let path = '/';
  try { path = new URL(request.url).pathname; } catch (e) {}

  const headers = new Headers();
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (until) {
    headers.set('Retry-After', String(Math.max(1, Math.ceil((until - Date.now()) / 1000))));
  }

  /* 前缀路由判断只能靠「最后一段有没有静态资源扩展名」：
     /blog/xxx、/user、/melody 这些是真实页面（没有 .html），必须给拦截页；
     /assets/js/admin.js、/favicon.ico、/api/gh/x.png 这种才给纯文本。 */
  const lastSeg = path.slice(path.lastIndexOf('/') + 1);
  const isAsset = path !== '/' && /\.[a-z0-9]{1,8}$/i.test(lastSeg)
    && !/\.(?:html?|xhtml)$/i.test(lastSeg);

  if (isAsset) {
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    return new Response('403 Forbidden：该 IP 已被封禁', { status: 403, headers: headers });
  }

  if (path.indexOf('/api/') === 0) {
    headers.set('Content-Type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify({
      error: '该 IP 已被封禁，无法访问本站',
      banned: true,
      reason: reason,
      until: until || 0,
      ip: ip
    }), { status: 403, headers: headers });
  }

  headers.set('Content-Type', 'text/html; charset=utf-8');
  /* 拦截页没有任何脚本 / 外部资源，顺手把 CSP 收到最紧 */
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  headers.set('Referrer-Policy', 'no-referrer');
  const when = until ? (banTimeText(until) + ' 自动解封') : '永久封禁';
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex,nofollow">'
    + '<title>访问受限 · zhaosotsu.com</title><style>'
    + ':root{color-scheme:light dark}'
    + 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
    + 'font:15px/1.7 -apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Microsoft YaHei",sans-serif;'
    + 'background:#f5f6f8;color:#111827;padding:24px}'
    + '@media (prefers-color-scheme:dark){body{background:#121212;color:#f3f4f6}'
    + '.box{background:#1a1a1a!important;border-color:#2a2a2a!important}'
    + '.kv span{color:#9ca3af!important}.kv b{color:#f3f4f6!important}}'
    + '.box{max-width:520px;width:100%;background:#fff;border:1px solid #e5e7eb;border-radius:16px;'
    + 'padding:32px 30px;box-shadow:0 12px 34px rgba(0,0,0,.08)}'
    + '.ico{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;'
    + 'background:rgba(239,68,68,.12);color:#ef4444;font-size:24px;margin-bottom:16px}'
    + 'h1{font-size:21px;margin:0 0 8px;letter-spacing:.02em}'
    + 'p{margin:0 0 16px;color:#6b7280;font-size:14px}'
    + '.kv{font:12px/1.9 ui-monospace,SFMono-Regular,Consolas,monospace;background:rgba(127,127,127,.08);'
    + 'border-radius:10px;padding:12px 14px;margin-bottom:18px;word-break:break-all}'
    + '.kv span{color:#6b7280;display:inline-block;min-width:64px}.kv b{font-weight:600;color:#111827}'
    + '.tip{font-size:12px;color:#9ca3af;border-top:1px solid rgba(127,127,127,.18);padding-top:14px}'
    + 'a{color:#3b82f6;text-decoration:none}'
    + '</style></head><body><div class="box"><div class="ico">⛔</div>'
    + '<h1>访问已被限制</h1>'
    + '<p>你当前使用的 IP 被本站列入了黑名单，暂时无法访问。</p>'
    + '<div class="kv">'
    + '<div><span>IP</span><b>' + BAN_HTML_ESC(ip) + '</b></div>'
    + '<div><span>原因</span><b>' + BAN_HTML_ESC(reason || '未填写') + '</b></div>'
    + '<div><span>期限</span><b>' + BAN_HTML_ESC(when) + '</b></div>'
    + '</div>'
    + '<div class="tip">如果你认为这是误判，请联系站长申诉，并附上上面的 IP 与访问时间。'
    + '<br><a href="/">返回首页</a></div>'
    + '</div></body></html>';

  return new Response(html, { status: 403, headers: headers });
}

export async function onRequest(context) {
  /* ★ IP 封禁：放在 context.next() 之前 —— 命中就根本不进入站点。
     KV 没绑定 / 读失败时 findBan 返回 null，正常放行。 */
  const clientIp = context.request.headers.get('CF-Connecting-IP') || '';
  if (clientIp) {
    try {
      const ban = await findBan(context.env, clientIp);
      if (ban && !(await adminBypass(context.request, context.env))) {
        return banResponse(context.request, ban, clientIp);
      }
    } catch (e) { /* 拦截失败就走正常流程，宁可漏拦也不能白屏 */ }
  }

  const response = await context.next();


  // 只处理 HTML（js/css/图片/接口都跳过）
  const ct = response.headers.get('content-type') || '';
  if (!ct.includes('text/html')) return response;

  try {
    const html = await response.text();
    /* ★ 站点情报自动通报（2026-10-30）：Pages 没有 cron，就用「当天第一个 HTML 访问」当触发器。
       waitUntil 不阻塞响应；maybeAutoDigest 内部有 5 分钟节流 + KV 去重，
       没配 MOD_WEBHOOK_URL / D1 / KV 时直接 return，不会影响页面。 */
    try { if (context.waitUntil) context.waitUntil(maybeAutoDigest(context.env)); } catch (e) {}
    /* ★ blog-publish.js 排在第一个：它要尽早把 window.fetch 包起来，
       这样后面无论哪个页面的上传 / 发布 / 评论 / AI 请求都能出进度浮层。
       页面自己引过一次也没关系，脚本内部有 __pubPanelLoaded 去重。 */
    const script = '<script src="/assets/js/blog-publish.js"></script><script src="/assets/js/motion.js"></script><script src="/assets/js/track.js"></script><script src="/assets/js/site-meta.js"></script><script src="/assets/js/account.js?v=20261116a"></script><script src="/assets/js/moderation.js"></script><script src="/assets/js/profile.js"></script><script src="/assets/js/article-media.js"></script><script src="/assets/js/audio-tag.js"></script><script src="/assets/js/article-audio.js"></script><script src="/assets/js/article-video.js"></script><script src="/assets/js/article-danmaku.js"></script><script src="/assets/js/article-rich.js"></script><script src="/assets/js/article-stack.js"></script><script src="/assets/js/article-live.js"></script>';

    /* ★ 2026-11-16：只保留墙纸。
       液态玻璃 / 动态看板娘全部撤掉：它们带来的 DOM 扫描、backdrop-filter
       和弹层动画让低配电脑明显卡顿，也压低了正文可读性。
       外观入口改到右上角账号胶囊菜单（见 account.js），后台 / 私信不注入。
       内联脚本必须在样式前执行，避免先白一下再上墙纸。 */
    const reqPath = new URL(context.request.url).pathname;
    const withAppearance = !/^\/(?:admin|messages)(?:\.html)?(?:\/|$)/.test(reqPath);
    const appearanceHead = withAppearance
      ? '<script>(function(){try{var d=document.documentElement,K=["none","dog","chii","sanrio","perfume","media-dawn","media-blue","media-dongzhi","media-lotus"],w=localStorage.getItem("wr:wall");if(!w||K.indexOf(w)<0){var t=localStorage.getItem("wr:theme");w=K.indexOf(t)>=0?t:"dog";}d.setAttribute("data-wr-wall",w);d.classList.remove("wr-glass");d.removeAttribute("data-wr-glass");}catch(e){}})();<\/script>'
        + '<link rel="stylesheet" href="/assets/css/appearance.css?v=20261212a">'
      : '';
    const appearanceScript = withAppearance
      ? '<script src="/assets/js/appearance.js?v=20261116b"></script>'
      : '';

    /* ★★★ 改动 1：取节庆资源 */
    const fest = await festivalAssets(context.env);

    /* ★★★ 改动 2：script 后面再拼上节庆的 js */
    let out = html.includes('</body>')
      ? html.replace('</body>', script + appearanceScript + BUST_SCRIPT + fest.body + '</body>')
      : html + script + appearanceScript + BUST_SCRIPT + fest.body;

    /* ★ 服务端就把 /api/gh 的媒体 URL 换成 ?v=2：
       正文图片 / 视频 / 音频、用户头像背景都写死在 HTML 里，这里一次换干净，
       浏览器和边缘节点都会按新 URL 重新取（旧 404/403 全部绕开）。 */
    out = bustMediaUrls(out);

    /* ★★★ 改动 3：节庆 / 外观的 css 塞进 </head>（避免灯笼 / 墙纸闪一下） */
    if (out.includes('</head>')) {
      out = out.replace('</head>', fest.head + appearanceHead + '</head>');
    }

    const headers = new Headers(response.headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    /* ★ 我们这个响应改过 HTML 内容（注入脚本 + 媒体 URL 加 ?v=2），
       体积 / 校验值都跟原响应不一致了，三样必须删掉：
       Content-Length 会导致截断、Content-Encoding 会导致解压错、ETag 会让浏览器拿 304 用回旧内容。 */
    headers.delete('Content-Length');
    headers.delete('Content-Encoding');
    headers.delete('ETag');

    /* ★ 安全响应头 */
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    headers.set('X-Frame-Options', 'SAMEORIGIN');
    headers.set('Permissions-Policy', 'geolocation=(), camera=(), microphone=(self)');

    /* ★ 一次性清浏览器缓存 —— 配合 ARCHITECTURE.md 坑 17（2026-10-17）
       修复前 /api/gh 的 404 / 403 被旧代码按 `Cache-Control: immutable` 写进了
       访客浏览器缓存（一年有效），普通刷新不会重新验证 →
       现象是「服务端早就返回 200 了，访客那边还是满屏裂图」，而且访客不会去强刷。
       这里让每个访客**只清一次**：第一次 HTML 导航回一次 `Clear-Site-Data: "cache"`，
       同时落一个记号 cookie，之后不再发。
       ★ 代价：本域名缓存的 CSS / JS / 图片下次要重新下载一遍（一次性）；
         只清 cache，不动 cookie / localStorage / IndexedDB（那是 "storage"/"cookies" 的事）。
       ★ 浏览器不支持这个头（老 Safari 等）也没关系，那些访客就是老样子（手动强刷才行）。 */
    const ck = context.request.headers.get('Cookie') || '';
    if (ck.indexOf('csd1=1') < 0) {
      headers.set('Clear-Site-Data', '"cache"');
      headers.append('Set-Cookie', 'csd1=1; Path=/; Max-Age=31536000; SameSite=Lax');
    }

    /* CSP 先上 Report-Only：只报告不拦截，观察一段时间再改成强制 */
    headers.set('Content-Security-Policy-Report-Only',
      "default-src 'self'; "
    + "script-src 'self' 'unsafe-inline' 'unsafe-eval' "
    +   "https://cdn.tailwindcss.com https://unpkg.com https://cdn.jsdelivr.net "
    +   "https://challenges.cloudflare.com https://static.cloudflareinsights.com; "
    + "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdn.tailwindcss.com "
    +   "https://cdnjs.cloudflare.com; "
    + "img-src 'self' data: blob: https:; "
    + "media-src 'self' blob: https:; "
    + "font-src 'self' data: https:; "
    + "connect-src 'self' https:; "
    + "frame-src 'self' https:; "
    + "worker-src 'self' blob:; "
    + "base-uri 'self'; "
    + "form-action 'self'; "
    + "object-src 'none'; "
    + "frame-ancestors 'self'");

    /* ★ 2026-10-30：把「零风险那几条」单独**强制**上（跟上面那份并存，两者会合并生效）。
       为什么不整份转正：页面里到处都是内联 <script> 和 onclick=，而 script-src 还带着
       'unsafe-inline' / 'unsafe-eval'（Tailwind CDN 依赖 eval）—— 直接强制要么白屏，
       要么等于没拦。但下面这几条不依赖任何外部资源，强制了也不会破页面，收益是实打实的：
       · object-src 'none'      → 挡 <object>/<embed> 注入（老式 XSS 载体）
       · base-uri 'self'        → 挡「注入 <base href> 把站内相对地址全拐到外域」
       · frame-ancestors 'self' → 挡被别人 iframe 嵌套做点劫持（X-Frame-Options 的现代版）
       等内联脚本改成 nonce 后，再把整份 Report-Only 转成强制。 */
    headers.set('Content-Security-Policy',
      "object-src 'none'; base-uri 'self'; frame-ancestors 'self'");

    return new Response(out, { status: response.status, headers: headers });
  } catch (e) {
    return response;
  }
}
