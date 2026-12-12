/* ★ 2026-11-11 安全整改（P2）：恒定时间比较。
   以前是 `password !== env.SECRET_PASSWORD` —— JS 字符串比较遇到第一个不同字符就返回，
   「错在第 1 位」和「错在第 20 位」耗时不同，理论上能按耗时逐位把口令猜出来。
   现在两边先各自 SHA-256 再按字节异或累加：长度差异、内容差异都不体现在时间上，
   而且摘要计算本身耗时与原文无关。 */
async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const pair = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a == null ? '' : a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b == null ? '' : b)))
  ]);
  const x = new Uint8Array(pair[0]);
  const y = new Uint8Array(pair[1]);
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}

export async function onRequest(context) {
  try {
    const { env, request } = context;

    if (request.method !== 'POST') {
      return json({ error: 'method not allowed' }, 405);
    }

    const body = await request.json().catch(() => ({}));
    const password = String(body.password || '');

    /* ★ 2026-10-30 安全修复：加防爆破。
       原来这个接口一点限流都没有，SECRET_PASSWORD 可以一直猜（每次请求都能试一个）。
       现在按 IP 计失败次数：15 分钟内错 10 次就锁，密码对了才清零。
       ★ 另外 env.SECRET_PASSWORD 没配时直接拒绝 —— 不能让「未配置」变成「空密码可进」。 */
    if (!env.SECRET_PASSWORD) return json({ error: '未配置 SECRET_PASSWORD' }, 500);

    const ip = request.headers.get('CF-Connecting-IP') || 'x';
    const rk = 'seclock:' + ip;
    let fails = 0;
    try { fails = parseInt((await env.BLOG_KV.get(rk)) || '0', 10) || 0; } catch (e) {}
    if (fails >= 10) {
      return json({ error: '尝试次数过多，请 15 分钟后再试' }, 429, { 'Retry-After': '900' });
    }

    /* ★ 错口令和空口令走同一条分支、同一句文案：以前虽然文案一样，
       但比较方式会泄露「长度是否相同」，现在统一进 safeEqual。 */
    if (!password || !(await safeEqual(password, env.SECRET_PASSWORD))) {
      try { await env.BLOG_KV.put(rk, String(fails + 1), { expirationTtl: 900 }); } catch (e) {}
      return json({ error: '身份验证失败，请核对密钥。' }, 401);
    }
    try { await env.BLOG_KV.delete(rk); } catch (e) {}

    const res = await fetch(`https://api.notion.com/v1/databases/${env.CALENDAR_SECRET_DATABASE_ID}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.IKEMEN_NOTION_TOKEN}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ page_size: 100 })
    });

    const data = await res.json();

    const items = (data.results || []).map(page => {
      const p = page.properties || {};
      return {
        id: page.id,                                          /* ← 新增 */
        m:  p.m?.number ?? 0,
        d:  p.d?.rich_text?.[0]?.plain_text ?? '',
        n:  p.n?.title?.[0]?.plain_text ?? '',
        t:  p.t?.select?.name ?? '',
        tn: p.tn?.rich_text?.[0]?.plain_text ?? ''
      };
    });

    return json(items, 200);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

function json(data, status = 200, extra) {
  /* ★ 2026-11-11（P0-2 配套）：私密日历**不允许任何缓存** ——
     以前没写 Cache-Control，浏览器 / 中间层可能把它存下来；
     现在前端也不再往 sessionStorage 里放（见 assets/js/vault.js）。 */
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (extra) Object.keys(extra).forEach(function (k) { headers[k] = extra[k]; });
  return new Response(JSON.stringify(data), { status: status, headers: headers });
}
