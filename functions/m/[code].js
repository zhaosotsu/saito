/* ===== functions/m/[code].js —— 媒体短链 =====
   GET /m/<6位短码>.<ext>  →  302 到真实媒体地址（默认是 /api/gh/...）

   ★ 为什么用 302 而不是在这里直接代理文件：
     媒体流已经有 functions/api/gh/[[path]].js 在管（Range / 边缘缓存 / CORS / MIME 纠正），
     再抄一份必然会走样。这里只做「短码 → 真地址」一次跳转，
     302 带一年缓存，浏览器以后连这一跳都不用再问服务器。

   ★ 短码由 /api/upload 上传成功后写入 KV：key = `m:<code>`，value = 目标 URL。
     · **只给图片发短码**（音频要同名 .lrc / 视频要文件名当标题，短码会打坏它们）；
     · 老文章里的长 URL 原样保留，永远不会失效。
     · 带扩展名（/m/a1b2c3.jpg）是故意的：浏览器兜底 MIME、正文解析都看后缀。
   ★ KV 里存的是完整目标 URL（而不是仓库 + 路径），这样以后把 MEDIA_BASE 换成 R2 / 别的域名，
     老短链还能继续指到当时那个地址。 */

const CODE_RE = /^([a-z0-9]{3,16})(?:\.[a-z0-9]{1,8})?$/i;

function text(msg, status) {
  return new Response(msg, {
    status: status || 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

/* 只允许 http(s)，并且目标是本站或 MEDIA_BASE 那个域 ——
   防的是「KV 被人写脏了以后变成开放跳转」。 */
function targetUrl(raw, request, env) {
  let t = String(raw || '').trim();
  if (!t) return '';
  /* 兼容两种存法：纯 URL 字符串 / JSON {"u":"..."} */
  if (t.charAt(0) === '{') {
    try {
      const j = JSON.parse(t);
      if (j && typeof j === 'object') t = j.u || j.url || '';
    } catch (e) {}
  }
  if (!t) return '';
  try {
    const abs = new URL(t, request.url);
    if (abs.protocol !== 'https:' && abs.protocol !== 'http:') return '';
    const selfHost = new URL(request.url).host;
    let baseHost = selfHost;
    try { baseHost = new URL(env.MEDIA_BASE || request.url, request.url).host; } catch (e) {}
    if (abs.host !== selfHost && abs.host !== baseHost) return '';
    return abs.toString();
  } catch (e) { return ''; }
}

export async function onRequest(context) {
  const { env, params, request } = context;

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (!env.BLOG_KV) return text('短链服务未配置（缺 KV 绑定）', 500);

  /* ★ Cloudflare Pages 不替你解码 path 参数（见 /api/gh 的同类注释） */
  let raw = String(params.code || '');
  try { raw = decodeURIComponent(raw); } catch (e) {}
  const m = raw.match(CODE_RE);
  if (!m) return text('短链格式不对', 400);

  const code = m[1].toLowerCase();
  let value = '';
  try { value = (await env.BLOG_KV.get('m:' + code)) || ''; } catch (e) {}
  if (!value) return text('短链不存在', 404);

  const dest = targetUrl(value, request, env);
  if (!dest) return text('短链目标无效', 500);

  return new Response(null, {
    status: 302,
    headers: {
      Location: dest,
      /* 映射一旦写入就不再变（文件名里带时间戳 + 随机串），可以放心长缓存 */
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Short-Code': code,
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
