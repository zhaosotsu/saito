export async function onRequest(context) {
  const { env, request } = context;
  const TOKEN = env.MIMO_API_KEY;
  if (!TOKEN) return json({ error: 'MIMO_API_KEY 未配置' }, 500);

  /* ★ 必须登录 */
  const sess = await getSess(request, env);
  if (!sess || !sess.uid) {
    return json({ error: '仅限登录用户使用哦', needLogin: true }, 401);
  }
  if (sess.login && (await env.BLOG_KV.get('ban:' + sess.login))) {
    return json({ error: '账号已被规制' }, 403);
  }

  /* ★ 按 uid 限流：每分钟 15 次 */
  const rk = 'rl:ai:' + sess.uid + ':' + Math.floor(Date.now() / 60000);
  const n = parseInt((await env.BLOG_KV.get(rk)) || '0', 10);
  if (n >= 15) return json({ error: '请求过于频繁，请稍等再试' }, 429);
  await env.BLOG_KV.put(rk, String(n + 1), { expirationTtl: 120 });

  /* ★ 2026-11-11 安全整改（P2「/api/ai 的成本面」）：按 UID 的**日**配额。
     每分钟 15 次只能挡「一瞬间打爆」，挡不住「一天慢慢烧」——
     ASR 收 base64 音频、AI 代写走同一个入口，一次就可能上千 token，账单是站长在付。
     每日 300 次（≈ 每 5 分钟 1 次）对正常用户绰绰有余，被刷也只是多等一天。
     ★ key 按 UTC 日切；KV 的 expirationTtl 给 2 天，够跨日后再过期。 */
  const day = Math.floor(Date.now() / 86400000);
  const dk = 'rl:aid:' + sess.uid + ':' + day;
  const dn = parseInt((await env.BLOG_KV.get(dk)) || '0', 10) || 0;
  if (dn >= 300) return json({ error: '今天的 AI 额度用完了，明天再来吧' }, 429);
  await env.BLOG_KV.put(dk, String(dn + 1), { expirationTtl: 172800 });

  let body;
  try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }

  /* ===== 语音识别 ASR ===== */
  if (body && body.action === 'asr') {
    const audio = String(body.audio || '');
    if (!audio) return json({ error: '缺少音频' }, 400);
    /* ★ 2026-11-11：base64 音频上限。以前不限，一个人能一直往上游灌大文件；
       14MB 的 base64 ≈ 10MB 原始音频，足够一分钟以上的语音备忘 / 长句朗读。 */
    if (audio.length > 14 * 1024 * 1024) {
      return json({ error: '音频太长了（上限约 10MB），请分段识别' }, 413);
    }
    const url = audio.indexOf('data:') === 0 ? audio : ('data:audio/webm;base64,' + audio);
    try {
      const r = await fetch('https://api.xiaomimimo.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'mimo-v2.5-asr',
          messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: url } }] }],
          asr_options: { language: 'auto' }
        })
      });
      const d = await r.json();
      /* ★ 上游出错时原样带回来，别再当成「识别成功但没文字」 */
      if (!r.ok) return json({ error: 'ASR 上游返回 ' + r.status + '：' + errMsg(JSON.stringify(d || {})) }, 502);
      const text = grab(d);
      return json({ ok: true, text: text.trim() });
    } catch (e) {
      return json({ error: 'ASR 请求失败: ' + (e && e.message || e) }, 500);
    }
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length) return json({ error: '缺少内容' }, 400);

  /* ★ 2026-11-11（P2）：输入长度 / 条数上限。
     以前 messages 内容完全不限，一条几百 KB 的 prompt 也能直接转发给上游（按 token 计费）。
     6 万字符对正常对话（含贴一段代码）已经绰绰有余。 */
  if (messages.length > 100) return json({ error: '对话太长了，请新开一轮' }, 413);
  let inChars = 0;
  messages.forEach(function (m) {
    if (!m) return;
    if (typeof m.content === 'string') inChars += m.content.length;
    else if (Array.isArray(m.content)) {
      m.content.forEach(function (c) {
        if (c && typeof c.text === 'string') inChars += c.text.length;
      });
    }
  });
  if (inChars > 60000) return json({ error: '内容太长了，请分段提问' }, 413);

  const stream = !!body.stream;

  /* ★ 模型候选表（2026-10-16）
     平台已上 MiMo-V2.5 / V2.6-Pro / V2.6-Flash 等，写死一个模型名的话，
     上游一换版本（下线 / 改名）整个 AI 当场「掉线」，而且看不出原因。
     这里改成：前端可以指定（白名单内），否则按 DEFAULT_MODELS 顺序逐个试，
     哪一个先成功就用哪一个（响应头 X-AI-Model 会写明实际用的模型）。 */
  const DEFAULT_MODELS = ['mimo-v2.5', 'mimo-v2.6-flash', 'mimo-v2.6-pro'];
  const ALLOW = DEFAULT_MODELS.concat(['mimo-v2.5-pro', 'mimo-v2-flash']);
  const queue = [];
  if (ALLOW.indexOf(body.model) >= 0) queue.push(body.model);
  DEFAULT_MODELS.forEach(function (m) { if (queue.indexOf(m) < 0) queue.push(m); });

  /* ★ 输出上限：以前一个参数都不传 → 上游用默认的小上限，思考一多，
     正式回答就被截断（用户反馈「能回答的太少了」）。前端可用 max_tokens 覆盖。 */
  const maxTokens = Math.min(Math.max(parseInt(body.max_tokens, 10) || 4096, 256), 8192);
  const payload = { messages: messages, stream: stream, max_tokens: maxTokens };
  if (body.temperature != null) {
    const t = Number(body.temperature);
    if (!isNaN(t)) payload.temperature = Math.min(Math.max(t, 0), 2);
  }

  function grab(d) {
    if (!d) return '';
    if (d.choices && d.choices[0]) {
      var m = d.choices[0].message;
      if (m) {
        if (typeof m.content === 'string') return m.content;
        if (Array.isArray(m.content)) return m.content.map(function (c) { return c.text || c.content || ''; }).join('');
      }
      if (typeof d.choices[0].text === 'string') return d.choices[0].text;
    }
    if (typeof d.output_text === 'string') return d.output_text;
    if (typeof d.text === 'string') return d.text;
    return '';
  }
  /* ★ 只回了「思考」、没有正文时把它捞出来（否则前端只能显示「未取到内容」） */
  function grabReason(d) {
    try {
      const m = d && d.choices && d.choices[0] && d.choices[0].message;
      return (m && typeof m.reasoning_content === 'string') ? m.reasoning_content : '';
    } catch (e) { return ''; }
  }

  /* 单次上游调用：一次 fetch + 110 秒超时（guard 里的 timer 在返回流之前就清掉，
     所以流式响应不会被 110 秒掐断） */
  async function callUpstream(model, params) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, 110000);
    try {
      return await fetch('https://api.xiaomimimo.com/v1/chat/completions', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({}, params, { model: model }))
      });
    } finally {
      clearTimeout(timer);
    }
  }

  function reply(r, model) {
    if (stream) {
      return new Response(r.body, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'X-AI-Model': model
        }
      });
    }
    return null;
  }

  let lastErr = null, hit = null;
  for (let i = 0; i < queue.length && !hit; i++) {
    const model = queue[i];
    try {
      const r = await callUpstream(model, payload);
      if (r.ok) {
        hit = { r: r, model: model };
        break;
      }
      /* ★ 上游非 2xx：老代码把这条错误整个吞了 —— stream 分支直接拿空流当 200 透传，
         非 stream 分支还把空字符串当成功返回，前端只会看到「未取到内容」，
         根本不知道是模型下线 / key 欠费 / 限流。现在把状态码和原始错误带回去。 */
      const raw = await r.text().catch(function () { return ''; });
      lastErr = { status: r.status, model: model, msg: errMsg(raw) };
      console.error('ai upstream', r.status, model, lastErr.msg);
    } catch (e) {
      const aborted = !!(e && (e.name === 'AbortError'));
      lastErr = { status: 0, model: model, msg: aborted ? '上游超时（110 秒）' : String((e && e.message) || e) };
      console.error('ai upstream error', model, lastErr.msg);
    }
  }

  /* ★ 参数安全网：万一上游不认识我们多带的参数（max_tokens / temperature 回 400），
     就用「只有 model + messages + stream」再试一次 —— 别让新加的默认值把老功能弄坏。 */
  if (!hit && lastErr && lastErr.status === 400) {
    const model = queue[0];
    try {
      const r = await callUpstream(model, { messages: messages, stream: stream });
      if (r.ok) {
        hit = { r: r, model: model };
      } else {
        const raw = await r.text().catch(function () { return ''; });
        lastErr = { status: r.status, model: model, msg: errMsg(raw) };
      }
      console.warn('ai 参数降级重试：', model, r.status);
    } catch (e) {
      console.error('ai 参数降级重试失败：', (e && e.message) || e);
    }
  }

  if (!hit) {
    return json({
      error: 'AI 上游返回 ' + lastErr.status + '（' + lastErr.model + '）：' + lastErr.msg,
      upstream: lastErr
    }, 502);
  }
  const streamed = reply(hit.r, hit.model);
  if (streamed) return streamed;
  const d = await hit.r.json();
  const clean = grab(d).trim();
  return json({ ok: true, text: clean, reason: clean ? '' : grabReason(d).trim(), model: hit.model });
}

/* ===== 登录态 ===== */
const COOKIE = 'blog_auth';
const SESS_PREFIX = 'session:';

function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}

async function getSess(request, env) {
  const tok = cookieOf(request, COOKIE);
  if (!tok) return null;
  try {
    const raw = await env.BLOG_KV.get(SESS_PREFIX + tok);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

/* ★ 把上游的原始错误体压成一行短文案（上游可能返回 JSON，也可能是 HTML / 纯文本） */
function errMsg(raw) {
  const s = String(raw || '').slice(0, 400).trim();
  if (!s) return '（上游没有返回内容）';
  try {
    const j = JSON.parse(s);
    const m = (j && j.error && (j.error.message || j.error.code)) || (j && j.message) || '';
    if (m) return String(m).slice(0, 300);
  } catch (e) {}
  return s;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
