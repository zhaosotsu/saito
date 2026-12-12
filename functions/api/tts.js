function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const ref = request.headers.get('Referer') || '';
  if (!/^https:\/\/([a-z0-9-]+\.)*zhaosotsu\.com\//i.test(ref)) return new Response('no-ref', { status: 403 });
  if (request.method !== 'POST') return new Response('method', { status: 405 });

  /* ★ 2026-10-30 安全修复：必须登录 + 限流。
     以前只验 Referer —— 而 Referer 是客户端随便写的请求头，
     任何人 `curl -H 'Referer: https://zhaosotsu.com/'` 就能白嫖 MIMO_API_KEY 无限生成语音。
     Referer 检查保留（挡站外随手调用），但真正的门是下面这两道： */
  let sess = null;
  try {
    const tk = cookieOf(request, 'blog_auth');
    if (tk && env.BLOG_KV) {
      const s = await env.BLOG_KV.get('session:' + tk);
      if (s) sess = JSON.parse(s);
    }
  } catch (e) {}
  if (!sess || !sess.uid) return new Response('need-login', { status: 401 });

  if (env.BLOG_KV) {
    try {
      const rk = 'rl:tts:' + sess.uid + ':' + Math.floor(Date.now() / 60000);
      const n = parseInt((await env.BLOG_KV.get(rk)) || '0', 10) || 0;
      if (n >= 6) return new Response('too-many', { status: 429 });
      await env.BLOG_KV.put(rk, String(n + 1), { expirationTtl: 120 });
    } catch (e) {}
  }

  let body; try { body = await request.json(); } catch (e) { return new Response('bad-json', { status: 400 }); }
  if (body.hp) return new Response('hp', { status: 403 });
  const text = String(body.text || '').trim();
  if (!text || text.length > 1000) return new Response('len', { status: 403 });
  if (!env.MIMO_API_KEY) return new Response('NO-MIMO-KEY', { status: 500 });

  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 20000);
  const voice = body.voice || 'DefaultZh';
  let audio = null, err = '';

  // 方式1：OpenAI 标准 /v1/audio/speech（返回二进制，最干净）
  try {
    const a = await fetch('https://api.xiaomimimo.com/v1/audio/speech', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'api-key': env.MIMO_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'mimo-v2-tts', input: text, voice: voice, format: 'mp3' })
    });
    if (a.ok) audio = await a.arrayBuffer();
    else err += 'audio-speech:' + a.status;
  } catch (e) {
    if (e.name === 'AbortError') return new Response('TIMEOUT', { status: 504 });
    err += 'audio-speech-err:' + (e.message || e);
  }

  // 方式2：回退官方 /v1/chat/completions（解析 base64）
  if (!audio) {
    try {
      const c = await fetch('https://api.xiaomimimo.com/v1/chat/completions', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'api-key': env.MIMO_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'mimo-v2-tts', messages: [{ role: 'assistant', content: text }], audio: { format: 'mp3', voice: voice }, stream: false })
      });
      if (c.ok) {
        const data = await c.json();
        let b64 = data.audio?.base64 || data.audio || data.data?.[0]?.audio?.base64 || data.choices?.[0]?.message?.audio?.base64;
        if (typeof data.audio === 'string') b64 = data.audio;
        if (b64) {
          const bin = atob(b64); const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          audio = bytes;
        } else err += ' | chat-no-audio:' + JSON.stringify(data).slice(0, 150);
      } else { const t = await c.text(); err += ' | chat:' + c.status + ':' + t.slice(0, 150); }
    } catch (e) {
      if (e.name === 'AbortError') return new Response('TIMEOUT', { status: 504 });
      err += ' | chat-err:' + (e.message || e);
    }
  }

  clearTimeout(tid);
  if (!audio) return new Response('FAIL: ' + err, { status: 502 });
  return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg' } });
}
