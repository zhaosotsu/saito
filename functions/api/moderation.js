/* ===== functions/api/moderation.js —— 敏感词通报的查看 / 手动检测 / 通道自检 =====
   GET  ?action=log&limit=50   → 最近的通报记录（modlog 表，倒序，含 mailed / notify_err）
   GET  ?action=words          → 当前生效的词库（内置 + 自定义），并附自定义原始配置给后台编辑
   GET  ?action=status         → 通报通道配置情况（只回「配没配」与脱敏收件人，不回密钥）
   POST ?action=savewords      → 保存自定义词库（★ 2026-11-09 起写 D1 表 `modwords`），当前实例立即生效
   POST ?action=test           → 真发一条测试通报（写 modlog，kind=test），返回成败与失败原因
   POST { text }               → 手动检测一段文本（只返回命中，不写库）
   ★ 全部需要后台 token（跟 /api/admin 同一把：Authorization: Bearer <token>）。
   ★ 词库热更新：POST ?action=savewords 写入；60 秒内全站生效。
     ★ 不要直接去写 KV `mod:words` —— 那只在 D1 不可用时才作为兜底读取。
   ★ 站长邮箱通报走 /api/blog、/api/comment、/api/message 三个入口，见同一个共享模块。 */
import { scan, loadWords, readCustom, clearWordCache, report, saveWordStore } from '../../src/moderation.js';
import { adminAuthOk } from '../../src/adminauth.js';

/* ★ 2026-10-30：令牌校验改走共享模块（HttpOnly cookie 优先，Authorization 头兼容） */
async function authOk(request, env) {
  return await adminAuthOk(env, request);
}
function json(d, s) {
  return new Response(JSON.stringify(d), {
    status: s || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
/* 收件人脱敏：a***@example.com（后台面板要看得见「配了谁」，但不能把地址全吐回浏览器日志） */
function maskMail(s) {
  const t = String(s || '');
  const at = t.indexOf('@');
  if (at < 1) return t ? (t.slice(0, 1) + '***') : '';
  return t.slice(0, Math.min(2, at)) + '***' + t.slice(at);
}

export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'log';

  if (!(await authOk(request, env))) return json({ error: '未授权' }, 401);

  /* 当前词库 */
  if (action === 'words') {
    const w = await loadWords(env);
    const custom = await readCustom(env);
    return json({
      ok: true,
      count: w.list.length,
      builtin: w.builtin || 0,
      custom: custom,
      list: w.list.map(function (x) { return { word: x.word, cat: x.cat }; })
    });
  }

  /* 通报记录 */
  if (action === 'log') {
    if (!env.DB) return json({ ok: false, error: '没有绑定 D1' }, 500);
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 50));
    try {
      const r = await env.DB.prepare('SELECT * FROM modlog ORDER BY created_at DESC LIMIT ' + limit).all();
      return json({ ok: true, ready: true, list: (r && r.results) || [] });
    } catch (e) {
      /* 表还没建（一条都没命中过）——不是错误 */
      return json({ ok: true, ready: false, list: [], note: '还没有记录（或 modlog 表未建）' });
    }
  }

  /* 通道自检：后台「敏感词通报」面板顶部用。
     只回「配没配 / 发给谁」，密钥本身绝不回传；配错了给出人话提示。 */
  if (action === 'status') {
    const key = !!env.RESEND_API_KEY;
    const raw = env.ADMIN_EMAIL || env.MAIL_TO || '';
    const to = String(raw).split(/[,;\s]+/).filter(Boolean);
    const hook = String(env.MOD_WEBHOOK_URL || '');
    let host = '';
    if (hook) { try { host = new URL(hook).host; } catch (e) { host = '（地址格式不对）'; } }
    const from = env.MAIL_FROM || 'zhaosotsu <onboarding@resend.dev>';
    const tips = [];
    if (!key && !hook) tips.push('一个通报通道都没配：命中只会记进 D1 modlog，不会发出去。去 Cloudflare → Workers & Pages → 本项目 → Settings → Variables and Secrets 配 RESEND_API_KEY + ADMIN_EMAIL（或 MOD_WEBHOOK_URL），保存后要重新部署才生效。');
    if (key && !to.length) tips.push('配了 RESEND_API_KEY 却没有 ADMIN_EMAIL / MAIL_TO：邮件发不出去。');
    if (!key && to.length) tips.push('配了收件地址却没有 RESEND_API_KEY：邮件发不出去。');
    if (key && !/^re_/i.test(String(env.RESEND_API_KEY || ''))) tips.push('RESEND_API_KEY 不是以 re_ 开头，可能粘错了（Resend 的 API Key 形如 re_xxxxxxxx）。');
    if (to.length && to.some(function (x) { return x.indexOf('@') < 1; })) tips.push('ADMIN_EMAIL / MAIL_TO 里有不像邮箱的值，检查一下（多个地址用逗号分隔）。');
    if (env.MAIL_FROM && String(env.MAIL_FROM).indexOf('@') < 0) tips.push('MAIL_FROM 格式不对：应写成「名字 <no-reply@你的域名>」。');
    if (key && /onboarding@resend\.dev/i.test(from)) tips.push('发件人还是 Resend 默认的 onboarding@resend.dev：它只能发给 Resend 账号本人的邮箱，其它收件地址会被 403 拒绝。请配 MAIL_FROM 成你已在 Resend 验证过的域名邮箱。');
    return json({
      ok: true,
      d1: !!env.DB,
      resend: { key: key, to: to.map(maskMail), from: from },
      webhook: { url: host },
      tips: tips
    });
  }

  /* 保存自定义词库：★ 2026-11-09 起写 D1 表 `modwords`（D1 不可用才退回 KV）。
     ★ 这里只校验形状（条数 / 长度 / 去重 / 体积），不判断某个词该不该进库 ——
       那是站长的决定，代码不预置、也不替人做内容判断。 */
  if (action === 'savewords' && request.method === 'POST') {
    if (!env.DB && !env.BLOG_KV) return json({ ok: false, error: 'D1（DB）/ KV（BLOG_KV）都没绑定，词库无法保存' }, 500);
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }

    const MAX_WORDS = 3000, MAX_ALLOW = 1000, MAX_LEN = 40, MAX_CAT = 24, MAX_BYTES = 200000;
    const words = [], allow = [];
    const seen = {}, seenAllow = {};
    let dropped = 0;

    const rawWords = Array.isArray(body && body.words) ? body.words : [];
    for (let i = 0; i < rawWords.length; i++) {
      if (words.length >= MAX_WORDS) { dropped += rawWords.length - i; break; }
      const it = rawWords[i];
      const w = String((it && typeof it === 'object') ? (it.word || it.w || '') : (it == null ? '' : it)).trim();
      if (!w || w.length > MAX_LEN) { dropped++; continue; }
      const key = w.toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;
      const cat = String((it && typeof it === 'object' && it.cat) ? it.cat : '').trim().slice(0, MAX_CAT);
      words.push(cat ? { word: w, cat: cat } : w);
    }

    const rawAllow = Array.isArray(body && body.allow) ? body.allow : [];
    for (let i = 0; i < rawAllow.length; i++) {
      if (allow.length >= MAX_ALLOW) break;
      const a = String(rawAllow[i] == null ? '' : rawAllow[i]).trim();
      if (!a || a.length > MAX_LEN) continue;
      const key = a.toLowerCase();
      if (seenAllow[key]) continue;
      seenAllow[key] = 1;
      allow.push(a);
    }

    const text = JSON.stringify({ words: words, allow: allow });
    if (text.length > MAX_BYTES) {
      return json({ ok: false, error: '词库太大（' + Math.round(text.length / 1024) + 'KB，上限 ' + Math.round(MAX_BYTES / 1024) + 'KB），请精简' }, 400);
    }
    try {
      const saved = await saveWordStore(env, text);
      if (!saved.ok) {
        return json({ ok: false, error: '写词库失败：' + (saved.error || '未知原因') }, 500);
      }
      clearWordCache();
      const after = await loadWords(env);
      const where = saved.where === 'd1' ? 'D1 表 modwords' : 'KV mod:words（D1 不可用，退回 KV）';
      return json({
        ok: true,
        words: words.length,
        allow: allow.length,
        dropped: dropped,
        bytes: text.length,
        store: saved.where,
        builtin: after.builtin || 0,
        count: after.list.length,
        note: (words.length || allow.length)
          ? ('已保存到 ' + where + '。当前实例立即生效；其它实例最多 60 秒后生效。')
          : ('已清空自定义词库（' + where + '），只剩内置词库。')
      });
    } catch (e) {
      return json({ ok: false, error: '写词库失败：' + ((e && e.message) || e) }, 500);
    }
  }

  /* 发一条测试通报：真走邮件 / Webhook，成败与失败原因原样回给后台 */
  if (action === 'test' && request.method === 'POST') {
    const r = await report(env, {
      kind: 'test',
      slug: '（后台自检）',
      uid: 'admin',
      nick: '站长自检',
      hits: [{ word: '测试通报', cat: '自检' }],
      text: '这条来自后台「敏感词通报」面板，收到就说明通报通道是通的。',
      request: request
    });
    return json({ ok: !!(r.mail && r.mail.ok), saved: r.saved, id: r.id, mail: r.mail });
  }

  /* 手动检测（不写库、不通报） */
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }
    const t = String((body && body.text) || '').slice(0, 20000);
    if (!t) return json({ error: '缺 text' }, 400);
    const hit = await scan(env, t);
    return json({ ok: true, hits: hit.hits });
  }

  return json({ error: 'method not allowed' }, 405);
}
