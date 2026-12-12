/* ===== functions/api/digest.js —— 站点情报接口（2026-10-30） =====
   GET  ?action=preview&kind=daily|weekly|today  → { ok, text }（只看不发）
   GET  ?action=status                           → 自动开关 + 通道 + 最近发送记录
   POST ?action=send&kind=daily|weekly|today     → 生成并发送
   POST ?action=custom  { text }                 → 原样发一条（站长下指令）
   POST ?action=auto    { daily, weekly, hour }  → 保存自动通报开关（KV digest:auto）
   ★ 鉴权：Authorization: Bearer <admin token>（同 /api/admin）或 ?pass=<ADMIN_PASS>。
     ?pass 是给外部定时器（GitHub Actions / Worker cron / curl）用的，别把密码写进公开地方。
   ★ 真正干活的是 src/digest.js，这里只做鉴权 + 参数。
   ★ Cloudflare Pages 没有 cron：自动发送是 _middleware.js 在「每天第一个 HTML 访问」时触发的
     （见 ARCHITECTURE 坑 20）；要精确到点就用外部定时器打这个接口。 */
import { buildDigest, sendDigest, sendCustom, autoConfig, saveAutoConfig, digestLog } from '../../src/digest.js';
import { webhookChannel } from '../../src/webhook.js';
import { adminAuthOk } from '../../src/adminauth.js';

function json(d, s) {
  return new Response(JSON.stringify(d), {
    status: s || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

/* 后台令牌：HttpOnly cookie / Bearer <token>（KV admin_token）或 ?pass=<ADMIN_PASS>
   ★ 2026-10-30：令牌校验走 src/adminauth.js（cookie 优先）。
   ★ ?pass 保留给外部定时器，但**优先读 `X-Admin-Pass` 头**（query 会进日志 / 历史）。 */
async function authOk(env, request, url) {
  const pass = request.headers.get('X-Admin-Pass') || url.searchParams.get('pass') || '';
  if (pass && env.ADMIN_PASS && pass === env.ADMIN_PASS) return true;
  return await adminAuthOk(env, request);
}

export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'status';
  const kind = url.searchParams.get('kind') || 'daily';

  if (!(await authOk(env, request, url))) return json({ error: '未授权' }, 401);

  /* 预览：只生成文本，不发送、不写 KV
     ★ 同时回 text（纯文本，飞书 / 通用地址用）和 markdown（企微 / 钉钉 / Slack 用），
       后台预览框优先显示 markdown —— 那才是群里真正看到的样子。 */
  if (action === 'preview' && request.method === 'GET') {
    const b = await buildDigest(env, kind);
    return json({ ok: true, kind: b.kind, text: b.text, markdown: b.md, title: b.title });
  }

  /* 状态：自动开关 / 通道 / 最近 10 条发送记录 */
  if (action === 'status') {
    return json({
      ok: true,
      auto: await autoConfig(env),
      webhook: { configured: !!env.MOD_WEBHOOK_URL, channel: webhookChannel(env.MOD_WEBHOOK_URL) },
      log: await digestLog(env)
    });
  }

  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  if (action === 'send') {
    if (!env.MOD_WEBHOOK_URL) return json({ ok: false, error: '未配置 MOD_WEBHOOK_URL，发不出去' }, 400);
    const r = await sendDigest(env, kind);
    return json({ ok: r.ok, kind: r.kind, channel: r.channel, errs: r.errs, text: r.text });
  }

  if (action === 'custom') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }
    const r = await sendCustom(env, (body && body.text) || '');
    return json({ ok: r.ok, channel: r.channel, errs: r.errs });
  }

  if (action === 'auto') {
    let body;
    try { body = await request.json(); } catch (e) { body = {}; }
    return json({ ok: true, auto: await saveAutoConfig(env, body || {}) });
  }

  return json({ error: '未知 action' }, 400);
}
