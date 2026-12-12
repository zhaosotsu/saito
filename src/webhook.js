/* ===== src/webhook.js —— 通用「发一条消息」出口（2026-10-30） =====
   谁在用：
     · src/moderation.js —— 敏感词通报
     · src/digest.js     —— 日报 / 周报 / 站长下指令
   ★ 只有这一份实现。企微 / 飞书 / Slack / 钉钉的 payload 结构互斥
     （企微的 text 是对象、Slack 的 text 是字符串），按 Webhook 域名自动适配；
     其余地址发通用 JSON。
   ★ 企微 / 钉钉的 text.content 上限 2048 字节（UTF-8，中文 3 字节/字）：
     超了不是「只显示前面」而是整条拒收（errcode 40058），所以必须按字节截断。
   ★ 业务失败是 HTTP 200 + errcode≠0，且企微有负数错误码（-1 系统繁忙），
     判定走 JSON 解析而不是正则。 */

/* 按 UTF-8 字节截断 */
export function clampBytes(s, max) {
  const t = String(s == null ? '' : s);
  if (!max) return t;
  const enc = new TextEncoder();
  if (enc.encode(t).length <= max) return t;
  let out = '', n = 0;
  for (const ch of t) {
    const b = enc.encode(ch).length;
    if (n + b > max - 3) break;   /* -3 给结尾的省略号留位置 */
    out += ch; n += b;
  }
  return out + '…';
}

export function webhookChannel(hook) {
  const u = String(hook || '');
  if (/qyapi\.weixin\.qq\.com/i.test(u)) return '企微';
  if (/open\.feishu\.cn|open\.larksuite\.com/i.test(u)) return '飞书';
  if (/hooks\.slack\.com/i.test(u)) return 'Slack';
  if (/oapi\.dingtalk\.com/i.test(u)) return '钉钉';
  return 'Webhook';
}

/* ---------- payload 组装 ----------
   isMd=true 表示 body 已经是该平台的富文本（企微 / 钉钉 markdown、Slack mrkdwn）。
   ★ 企微 / 钉钉的 text 上限 2048 字节、markdown 上限 4096 字节，都必须按字节截断，
     超了不是「只显示前面」而是整条拒收（errcode 40058）。 */
function buildPayload(channel, body, title, isMd) {
  const wxLimit = isMd ? 4000 : 2000;
  if (isMd && channel === '企微') {
    return { msgtype: 'markdown', markdown: { content: clampBytes(body, wxLimit) } };
  }
  if (isMd && channel === '钉钉') {
    return { msgtype: 'markdown', markdown: { title: String(title || '站点情报').slice(0, 40), text: clampBytes(body, wxLimit) } };
  }
  if (channel === '企微' || channel === '钉钉') {
    return { msgtype: 'text', text: { content: clampBytes(body, 2000) } };
  }
  if (channel === '飞书') return { msg_type: 'text', content: { text: body } };
  if (channel === 'Slack') return { text: body };
  return { subject: String(title || body.split('\n')[0] || '').slice(0, 120), text: body, channel: 'generic' };
}

/* 各平台的富文本语法不完全一样：
   · 企微：认 <font color="info|comment|warning">，原样发
   · 钉钉：不认 font 标签，去掉（标题 / 加粗 / 引用都认）
   · Slack：加粗是 *单星号*，也没有 # 标题 —— 把 **x** 换成 *x*、去掉 # 前缀 */
function mdForChannel(md, channel) {
  let s = String(md || '');
  if (channel === '钉钉' || channel === 'Slack') s = s.replace(/<\/?font[^>]*>/gi, '');
  if (channel === 'Slack') {
    s = s.replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*\n]+)\*\*/g, '*$1*');
  }
  return s;
}

/* 真正 POST 一次，返回 { ok, channel, errs }
   业务失败是 HTTP 200 + errcode≠0（企微还有负数错误码），只能解析 JSON 判断。 */
async function post(hook, channel, payload) {
  try {
    const r = await fetch(hook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) return { ok: false, channel: channel, errs: ['webhook HTTP ' + r.status] };
    let body = '';
    try { body = String(await r.text()).slice(0, 300); } catch (e) {}
    let bad = false, parsed = null;
    try { parsed = JSON.parse(body); } catch (e) {}
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.errcode === 'number' && parsed.errcode !== 0) bad = true;        /* 企微 / 钉钉 */
      if (typeof parsed.code === 'number' && parsed.code !== 0) bad = true;              /* 飞书新格式 */
      if (typeof parsed.StatusCode === 'number' && parsed.StatusCode !== 0) bad = true;  /* 飞书老格式 */
      if (parsed.ok === false) bad = true;                                               /* Slack */
    }
    if (bad) return { ok: false, channel: channel, errs: ['webhook 业务失败 ' + body] };
    return { ok: true, channel: channel, errs: [] };
  } catch (e) {
    return { ok: false, channel: channel, errs: ['webhook ' + String((e && e.message) || e)] };
  }
}

/* 发一条消息。返回 { ok, channel, errs, format }
   text           —— 纯文本，所有平台都能显示（飞书 / 通用地址只走它）
   opts.markdown  —— 富文本源文（企微 / 钉钉 / Slack 会用）
   opts.title     —— 钉钉 / 通用通道的标题，不传就取纯文本第一行
   ★ 富文本被拒（老机器人 / 语法不支持）会**自动降级成纯文本重发一次**：
     宁可样式朴素，也不能让「样式没发出去」变成「消息没收到」。 */
export async function sendWebhook(env, text, opts) {
  const hook = String((env && env.MOD_WEBHOOK_URL) || '');
  const channel = webhookChannel(hook);
  if (!hook) return { ok: false, channel: '', errs: ['未配置 MOD_WEBHOOK_URL'], format: 'text' };

  const plain = String(text == null ? '' : text);
  const md = String((opts && opts.markdown) || '');
  const title = String((opts && opts.title) || plain.split('\n')[0] || '');
  const rich = !!md && (channel === '企微' || channel === '钉钉' || channel === 'Slack');

  if (!rich) {
    const r = await post(hook, channel, buildPayload(channel, plain, title, false));
    r.format = 'text';
    return r;
  }

  const r1 = await post(hook, channel, buildPayload(channel, mdForChannel(md, channel), title, true));
  if (r1.ok) { r1.format = 'markdown'; return r1; }

  const r2 = await post(hook, channel, buildPayload(channel, plain, title, false));
  r2.format = 'text';
  r2.degraded = true;
  r2.errs = r2.ok ? [] : (r2.errs.length ? r2.errs : r1.errs);
  return r2;
}
