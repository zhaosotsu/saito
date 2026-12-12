/* ===== 文章 AI 助手 (MiMo) — 供发帖框调用 ===== */
(function () {
  var LOAD_TIME = Date.now();

  function inline(t) {
    var x = String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    x = x.replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,.06);padding:2px 6px;border-radius:5px">$1</code>');
    x = x.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
    x = x.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    x = x.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    x = x.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    x = x.replace(/\*\*/g, '');
    return x;
  }
  function cellsOf(line) {
    var cs = line.split('|').map(function (c) { return c.trim(); });
    if (cs[0] === '') cs.shift();
    if (cs[cs.length - 1] === '') cs.pop();
    return cs;
  }
  function isSepRow(line) { return /^[\s:|-]+$/.test(line.trim()) && /-{2,}/.test(line); }
  function md(s) {
    var lines = String(s || '').split('\n'), out = [], i = 0;
    while (i < lines.length) {
      var line = lines[i], tline = line.trim();
      if (tline.indexOf('|') >= 0 && (i + 1 < lines.length) && isSepRow(lines[i + 1])) {
        var tbl = [line]; i++;
        while (i < lines.length && lines[i].indexOf('|') >= 0) { tbl.push(lines[i]); i++; }
        var head = cellsOf(tbl[0]);
        var h = '<table style="border-collapse:collapse;margin:14px 0;width:100%;font-size:13px"><thead><tr>';
        h += head.map(function (x) { return '<th style="border:1px solid rgba(0,0,0,.12);padding:6px 10px;background:rgba(59,130,246,.06);text-align:left">' + inline(x) + '</th>'; }).join('');
        h += '</tr></thead><tbody>';
        for (var k = 2; k < tbl.length; k++) {
          h += '<tr>' + cellsOf(tbl[k]).map(function (x) { return '<td style="border:1px solid rgba(0,0,0,.12);padding:6px 10px">' + inline(x) + '</td>'; }).join('') + '</tr>';
        }
        h += '</tbody></table>';
        out.push(h); continue;
      }
      var hm = tline.match(/^(#{1,6})\s+(.*)$/);
      if (hm) { out.push('<div style="font-size:15px;font-weight:700;margin:12px 0 6px">' + inline(hm[2]) + '</div>'); i++; continue; }
      var qm = tline.match(/^>\s?(.*)$/);
      if (qm) { out.push('<blockquote style="border-left:3px solid #3b82f6;padding-left:10px;margin:8px 0;color:#6b7280">' + inline(qm[1]) + '</blockquote>'); i++; continue; }
      var um = tline.match(/^[-*]\s+(.*)$/);
      if (um) { out.push('<div style="margin:4px 0 4px 12px">• ' + inline(um[1]) + '</div>'); i++; continue; }
      var om = tline.match(/^\d+[.、]\s+(.*)$/);
      if (om) { out.push('<div style="margin:4px 0 4px 12px">' + tline + '</div>'); i++; continue; }
      if (/^[-*_]{3,}$/.test(tline)) { out.push('<hr style="border:none;border-top:1px solid rgba(0,0,0,.12);margin:14px 0">'); i++; continue; }
      if (!tline) { i++; continue; }
      out.push(inline(line));
      i++;
    }
    return out.join('\n');
  }

  /* ===== 样式 ===== */
  var css = document.createElement('style');
  css.textContent =
    '.ai-out{display:none;font-size:14.5px;line-height:2;margin-top:0;white-space:pre-wrap;color:inherit;max-height:360px;overflow:auto;padding-right:4px;font-family:Georgia,"Noto Serif SC","Songti SC","SimSun",serif}' +
    '.ai-out.streaming::after{content:"";display:inline-block;width:2px;height:15px;background:#3b82f6;vertical-align:-3px;margin-left:2px;animation:aiBlink 1s step-end infinite}' +
    '.ai-out .ai-thinking{display:flex;align-items:center;gap:9px;color:#9ca3af;font-size:12.5px;padding:8px 0}' +
    '.ai-out .ai-dot3{width:6px;height:6px;border-radius:50%;background:#3b82f6;animation:aiDot 1s ease-in-out infinite}' +
    '.ai-out .ai-dot3:nth-child(2){animation-delay:.15s}' +
    '.ai-out .ai-dot3:nth-child(3){animation-delay:.3s}' +
    '@keyframes aiDot{0%,100%{opacity:.2;transform:scale(.8)}50%{opacity:1;transform:scale(1.2)}}' +
    '@keyframes aiBlink{50%{opacity:0}}' +
    '.ai-reason{font-size:12px;color:#6b7280;background:rgba(0,0,0,.03);border:1px solid rgba(0,0,0,.05);border-radius:11px;padding:9px 12px;margin:0 0 10px}' +
    '.dark .ai-reason{background:rgba(255,255,255,.03);border-color:rgba(255,255,255,.06);color:#9ca3af}' +
    '.ai-reason summary{cursor:pointer;font-weight:600;color:#9ca3af;user-select:none;font-size:12px}' +
    '.ai-reason-body{margin-top:8px;line-height:1.7;white-space:pre-wrap;color:#6b7280;font-size:12px;max-height:220px;overflow:auto;font-family:ui-monospace,Menlo,Consolas,monospace}' +
    '.dark .ai-reason-body{color:#9ca3af}' +
    '.ai-out.ai-guardbox{border:0;background:transparent;box-shadow:none;white-space:normal;font-family:inherit;font-size:13px;max-height:none;overflow:visible;padding:0;line-height:1.6}' +
    '@keyframes aiGuardIn{from{opacity:0;transform:translateY(-7px)}to{opacity:1;transform:none}}' +
    '.ai-guard{display:flex;align-items:center;gap:9px;margin-top:10px;padding:9px 12px;border-radius:10px;background:rgba(59,130,246,.06);border:1px solid rgba(59,130,246,.18);animation:aiGuardIn .34s cubic-bezier(.22,1,.36,1) both}' +
    '.ai-guard>*{animation:aiGuardIn .36s cubic-bezier(.22,1,.36,1) both}' +
    '.ai-guard>*:nth-child(1){animation-delay:.03s}' +
    '.ai-guard>*:nth-child(2){animation-delay:.08s}' +
    '.ai-guard>*:nth-child(3){animation-delay:.13s}' +
    '.ai-guard svg{flex-shrink:0;color:#3b82f6;opacity:.85}' +
    '.ai-guard span{flex:1;color:#6b7280}' +
    '.ai-guard-btn{flex-shrink:0;font-size:12px;font-weight:600;color:#2563eb;text-decoration:none;padding:4px 11px;border-radius:999px;border:1px solid rgba(59,130,246,.35);transition:background .2s,color .2s,transform .15s}' +
    '.ai-guard-btn:hover{background:rgba(59,130,246,.12)}' +
    '.ai-guard-btn:active{transform:scale(.94)}' +
    '.dark .ai-guard{background:rgba(59,130,246,.10);border-color:rgba(59,130,246,.22)}' +
    '.dark .ai-guard span{color:#9ca3af}' +
    '.dark .ai-guard-btn{color:#60a5fa;border-color:rgba(96,165,250,.35)}' +
    '.dark .ai-guard-btn:hover{background:rgba(96,165,250,.14)}' +
    '.ai-tip{font-size:11px;color:#9ca3af;margin-top:10px;padding-top:8px;border-top:1px solid rgba(0,0,0,.06)}' +
    '.dark .ai-tip{border-top-color:rgba(255,255,255,.08)}';
  document.head.appendChild(css);

  /* ===== 状态 ===== */
  var _out = null, _artText = '', _reason = '', _ans = '', _q = '', _after = null, _busy = false;

  function escH(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
  /* ★ 提示词别把模型锁死在文章里：用户反馈「只能聊文章、回答还特别短」。
     文章正文只当背景参考，与文章无关的问题也要正常答。 */
  function sys() {
    return [{
      role: 'system',
      content:
        '你是 zhaosotsu.com 文章页的 AI 助手 MiMo，用简体中文作答。\n' +
        '1. 用户消息里给的文章正文只是**背景参考**：问题与文章有关时，优先结合正文回答，尽量引用原文里的细节、数据、原话。\n' +
        '2. 与文章无关的问题（闲聊、常识、翻译、写作、算数、代码等）也要正常、完整地回答。\n' +
        '   绝对不要用「我只负责回答这篇文章相关的问题」这类理由拒绝或推脱。\n' +
        '3. 回答要完整、有细节、有依据，不要为了简短而省略要点；内容多时用小标题或分条列表。\n' +
        '4. 遇到需要最新实时信息（新闻、股价、天气、今天发生的事）或你确实没把握的问题，' +
        '   直接说明你不确定、没有联网能力，不要编造，也不要用这个理由拒绝回答其它问题。'
    }];
  }

  function renderAI() {
    if (!_out) return;
    var r = '';
    if (_reason.trim()) r += '<div class="ai-reason"><details><summary>思考过程（' + _reason.trim().length + ' 字，点开看）</summary><div class="ai-reason-body">' + escH(_reason) + '</div></details></div>';
    if (_ans.trim()) r += md(_ans);
    _out.innerHTML = r;
    _out.scrollTop = _out.scrollHeight;
  }
  function startUI() {
    if (!_out) return;
    _out.style.display = 'block';
    _out.classList.remove('ai-guardbox');
    _out.classList.add('streaming');
    _reason = ''; _ans = '';
    _out.innerHTML = '<div class="ai-thinking"><span class="ai-dot3"></span><span class="ai-dot3"></span><span class="ai-dot3"></span>正在思考…</div>';
  }
  function finishUI() { if (_out) _out.classList.remove('streaming'); }

  /* ===== 登录态（只查一次，之后复用） ===== */
  var _loggedIn = null, _loginCbs = [];
  var LOGIN_URL = '/login';   /* ★ 如果你的登录页不是这个，改这里 */

  var ICON_LOCK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

  function needLoginHtml() {
    return '<div class="ai-guard">' + ICON_LOCK +
           '<span>AI 助手需要登录后使用</span>' +
           '<a class="ai-guard-btn" href="' + LOGIN_URL + '?back=' +
             encodeURIComponent(location.pathname + location.search) + '">去登录</a></div>';
  }

  function showGuard(mount) {
    if (!mount) return;
    mount.classList.add('ai-guardbox');
    mount.style.display = 'block';
    mount.innerHTML = needLoginHtml();
  }
  function checkLogin(cb) {
    if (_loggedIn !== null) { cb(_loggedIn); return; }
    _loginCbs.push(cb);
    if (_loginCbs.length > 1) return;
    fetch('/api/auth?action=me')
      .then(function (r) { return r.json(); })
      .then(function (d) { _loggedIn = !!(d && d.loggedIn); })
      .catch(function () { _loggedIn = false; })
      .then(function () {
        var cbs = _loginCbs; _loginCbs = [];
        cbs.forEach(function (f) { f(_loggedIn); });
      });
  }

  function askBody(q, mount, after) {
    _busy = true;
    _q = q; _out = mount || null; _after = after || null;
    if (_out) _out.classList.remove('ai-guardbox');
    if (!_artText) {
      var a = document.querySelector('.article');
      /* ★ 用 textContent 而不是 innerText：innerText 会跳过被 CSS 隐藏的内容
         （注音 / 译文 / 0 宽折叠块），正文会莫名其妙少一截 —— AI 就会说「只看到部分正文」。
         textContent 拿到的是干净文本，再顺手压掉多余空白。 */
      _artText = ((a && (a.textContent || a.innerText)) || '')
        .replace(/\r\n?/g, '\n').replace(/[ \t\u00a0]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    }
    var art = _artText;
    if (art.length < 20) art = '（这篇正文很短，请依据标题与上下文作答）';
    /* ★ 正文过长时保留前半段（模型上下文有限，硬塞整篇反而会触发上游报错） */
    var MAXART = 30000;
    if (art.length > MAXART) art = art.slice(0, MAXART) + '\n\n（正文过长，上面是前 ' + MAXART + ' 字）';
    /* ★ 标题原来没传（正文短的文章光看正文根本不知道在讲什么） */
    var title = '';
    try {
      var h1 = document.querySelector('.article h1') || document.querySelector('h1');
      if (h1) title = (h1.textContent || '').replace(/\s+/g, ' ').trim();
    } catch (e) {}
    stream(sys().concat([{
      role: 'user',
      content: (title ? '【文章标题】' + title + '\n\n' : '') + '【当前文章正文】\n' + art + '\n\n【用户的问题】\n' + q
    }]));
  }

  function MiMoAsk(q, mount, after) {
    if (_busy || !q) return false;
    checkLogin(function (ok) {
      if (ok) { askBody(q, mount, after); return; }
      showGuard(mount);
      if (after) after(false, '未登录');
    });
    return true;
  }
  window.MiMoAsk = MiMoAsk;

  function stream(messages) {
    startUI();
    fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: messages, stream: true }) })
      .then(function (res) {
        if (!res.ok || !res.body) {
          return res.json().then(function (d) {
            d = d || {};
            if (d.needLogin) {
              _loggedIn = false;
              showGuard(_out);
            } else if (_out) {
              /* ★ 后端现在会把上游的状态码 + 原始错误带回来，直接显示出来，
                 别再只给一句「请求失败」让人猜是哪个接口掉了 */
              _out.innerHTML = md('请求失败：' + (d.error || '') + (d.upstream ? '\n（上游 ' + d.upstream.status + ' · 模型 ' + d.upstream.model + '）' : ''));
            }
            finishUI(); _busy = false;
            if (_after) _after(false, d.error || '请求失败');
          });
        }
        try { console.log('[ai] 本次使用的模型：' + (res.headers.get('X-AI-Model') || '未知')); } catch (e) {}
        var reader = res.body.getReader(), dec = new TextDecoder(), buf = '';
        function pump() {
          return reader.read().then(function (r) {
            if (r.done) return;
            buf += dec.decode(r.value, { stream: true });
            var lines = buf.split('\n'); buf = lines.pop();
            lines.forEach(function (l) {
              l = l.trim();
              if (l.indexOf('data:') !== 0) return;
              var data = l.slice(5).trim();
              if (data === '[DONE]') return;
              try {
                var j = JSON.parse(data);
                var delta = (j.choices && j.choices[0] && j.choices[0].delta) || null;
                if (!delta) return;
                if (delta.reasoning_content) _reason += delta.reasoning_content;
                if (delta.content) {
                  var c = delta.content;
                  if (Array.isArray(c)) c = c.map(function (x) { return x.text || x.content || ''; }).join('');
                  if (typeof c === 'string') _ans += c;
                }
                renderAI();
              } catch (e) {}
            });
            return pump();
          });
        }
        return pump();
      })
      .then(function () {
        finishUI();
        if (!_ans.trim()) {
          /* ★ 流式没拿到正文时再走一次非流式兜底（上游偶尔只吐思考、或流被截断），
             并且把失败原因如实显示出来，不再只回一句「未取到内容」。 */
          fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: messages, stream: false }) })
            .then(function (r) { return r.json(); })
            .then(function (d) {
              d = d || {};
              if (d.ok && d.text) { _ans = d.text; renderAI(); publish(); return; }
              _busy = false;
              if (d.reason) {
                _reason = d.reason; renderAI();
                if (_out) _out.innerHTML += '<div class="ai-tip">模型这次只输出了思考过程，没有给出正式回答，再发一次或换个问法试试</div>';
                if (_after) _after(false, '模型只回了思考，没给回答');
                return;
              }
              var why = d.error || '未取到内容';
              if (d.needLogin) { _loggedIn = false; showGuard(_out); }
              else if (_out) { _out.innerHTML = md('失败：' + why + (d.upstream ? '\n（上游 ' + d.upstream.status + ' · 模型 ' + d.upstream.model + '）' : '')); }
              if (_after) _after(false, why);
            })
            .catch(function () { _busy = false; if (_after) _after(false, '网络错误'); });
        } else { publish(); }
      })
      .catch(function (e) { finishUI(); _busy = false; if (_after) _after(false, 'AI 请求出错：' + ((e && e.message) || e)); });
  }

  function publish() {
    var cr = document.querySelector('#comments-root');
    if (!cr || !_ans) { _busy = false; return; }
    var slug = cr.getAttribute('data-slug') || '';
    var content = (_q ? '问：' + _q + '\n' : '');
    if (_reason.trim()) content += '【思考】\n' + _reason + '\n';
    content += '【回答】\n' + _ans;
    fetch('/api/comment', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: slug, nickname: 'MiMo', content: content, hp: '', loadTime: LOAD_TIME })
    }).then(function (r) { return r.json(); })
      .then(function (d) {
        _busy = false;
        if (d.ok) {
          if (_out) _out.innerHTML += '<div class="ai-tip">已作为评论发出，正在刷新…</div>';
          if (_after) _after(true);
          setTimeout(function () { location.reload(); }, 900);
        } else if (_after) { _after(false, d.error || '发表失败'); }
      })
      .catch(function () { _busy = false; if (_after) _after(false, '网络错误'); });
  }
})();
