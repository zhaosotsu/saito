(function () {
  try {
    if (!('speechSynthesis' in window)) return;
    var body = document.querySelector('.article') || document.querySelector('main') || document.body;

    var ICON_PLAY = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
    var ICON_PAUSE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
    var ICON_VOL = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4.07v8.14A4.5 4.5 0 0 0 16.5 12z"/></svg>';

    var st = document.createElement('style');
    st.textContent =
      '.article,.ai-out,#comment-list .text-sm.text-gray-600{font-family:var(--reading-font,"-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif")}' +
      '#read-fab{display:inline-flex;align-items:center;gap:4px;padding:5px 10px;border-radius:9999px;background:rgba(59,130,246,.12);border:1px solid rgba(59,130,246,.3);color:#2563eb;font-size:11px;font-weight:600;cursor:pointer;transition:all .25s;flex-shrink:0}' +
      'html.dark #read-fab{color:#60a5fa;background:rgba(59,130,246,.14)}#read-fab:hover{background:rgba(59,130,246,.22)}' +
      '#read-panel{position:fixed;z-index:180;width:272px;padding:12px 14px;border-radius:16px;background:#fff;border:1px solid #e5e7eb;box-shadow:0 28px 70px rgba(0,0,0,.2);color:#374151;opacity:0;visibility:hidden;transform:translateY(-8px) scale(.96);transform-origin:top right}' +
      '.dark #read-panel{background:#1a1a1a;border-color:#2a2a2a;color:#cbd5e1}' +
      '#read-panel.show{opacity:1;visibility:visible;transform:none;transition:transform .35s cubic-bezier(.22,1,.36,1),opacity .28s ease}' +
      '#read-panel:not(.show){transition:transform .2s ease,opacity .18s ease,visibility .2s}' +
      '.rp-head{display:flex;align-items:center;margin-bottom:10px}' +
      '.rp-title{font-size:12px;font-weight:700;color:#111827}' +
      '.dark .rp-title{color:#f3f4f6}' +
      '.rp-count{font-family:ui-monospace,monospace;font-size:12px;color:#2563eb;margin-left:auto;margin-right:8px}' +
      '.dark .rp-count{color:#60a5fa}' +
      '.rp-close{width:22px;height:22px;border:0;background:transparent;color:#9ca3af;font-size:15px;cursor:pointer;line-height:1;border-radius:6px}.rp-close:hover{color:#fff;background:rgba(0,0,0,.1)}' +
      '.dark .rp-close:hover{color:#fff;background:rgba(255,255,255,.15)}' +
      '.rp-controls{display:flex;align-items:center;gap:8px}' +
      '.rp-segs{display:flex;gap:3px;margin-bottom:11px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-ms-overflow-style:none;animation:rpSegIn .42s cubic-bezier(.22,1,.36,1)}' +
      '.rp-segs::-webkit-scrollbar{display:none}' +
      '@keyframes rpSegIn{from{opacity:0;transform:translateY(6px) scale(.97)}to{opacity:1;transform:none}}' +
      '.rp-seg{flex:0 0 10px;height:5px;border-radius:3px;background:rgba(156,163,175,.3);transition:background .2s;cursor:pointer}' +
      '.rp-seg.seen{background:rgba(59,130,246,.35)}.rp-seg.cur{background:#3b82f6}' +
      '.rp-btn{position:relative;width:36px;height:36px;border:0;background:transparent;color:#2563eb;cursor:pointer;flex-shrink:0;transition:transform .2s,color .2s}' +
      '.dark .rp-btn{color:#60a5fa}.rp-btn:hover{color:#3b82f6}.rp-btn:active{transform:scale(.88)}' +
      '.rp-btn .pi{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;transition:transform .38s cubic-bezier(.22,1,.36,1),opacity .3s ease}' +
      '.rp-btn[data-state="playing"] .pi-play{opacity:0;transform:scale(.4) rotate(-45deg)}' +
      '.rp-btn[data-state="playing"] .pi-pause{opacity:1;transform:scale(1) rotate(0)}' +
      '.rp-btn[data-state="idle"] .pi-play{opacity:1;transform:scale(1) rotate(0)}' +
      '.rp-btn[data-state="idle"] .pi-pause{opacity:0;transform:scale(.4) rotate(45deg)}' +
      '#read-panel select{flex:1;min-width:0;background:#fff;color:#374151;border:1px solid #e5e7eb;border-radius:8px;padding:6px 8px;font-size:12px;outline:none}' +
      '.dark #read-panel select{background:#1f1f1f;color:#cbd5e1;border-color:#2a2a2a}' +
      '.rp-divider{height:1px;background:#e5e7eb;margin:12px 0 9px}' +
      '.dark .rp-divider{background:#2a2a2a}' +
      '.rp-sec{font-size:10px;letter-spacing:.5px;color:#9ca3af;text-transform:uppercase;margin:0 0 6px;font-family:ui-monospace,monospace}' +
      '.rp-opts{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-bottom:10px}' +
      '.rp-grp{display:inline-flex;align-items:center;gap:5px}' +
      '#rp-furis::before{content:"";width:1px;height:14px;background:rgba(156,163,175,.4)}' +
      '.rp-opt{font-size:11px;padding:4px 10px;border-radius:999px;border:1px solid #e5e7eb;background:transparent;color:#4b5563;cursor:pointer;transition:all .2s}' +
      '.dark .rp-opt{color:#cbd5e1;border-color:#2a2a2a}' +
      '.rp-opt:hover{border-color:rgba(59,130,246,.5);color:#2563eb}' +
      '.dark .rp-opt:hover{color:#60a5fa}' +
      '.rp-opt.on{background:#3b82f6;border-color:#3b82f6;color:#fff}' +
      '@keyframes rpFadeIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}' +
      '#rp-srclang{display:none;width:fit-content;align-items:center;font-size:10.5px;font-family:ui-monospace,monospace;color:#6b7280;letter-spacing:.02em;margin:-3px 0 10px;animation:rpFadeIn .32s cubic-bezier(.22,1,.36,1) both}' +
      '.dark #rp-srclang{color:#9ca3af}' +
      '.rp-load{font-size:11px;color:#2563eb;animation:rpFadeIn .32s cubic-bezier(.22,1,.36,1) both}' +
      '.dark .rp-load{color:#60a5fa}' +
      '.article{transition:opacity .16s ease}' +
      '.article.fading{opacity:.18}' +
      '.article.furi-on{line-height:2.9}' +
      '.article ruby{display:ruby;ruby-position:over;-webkit-ruby-position:over;ruby-align:center}' +
      '.article ruby rt{display:ruby-text;font-size:.62em;color:#5b6472;font-weight:500;letter-spacing:.02em;line-height:1.15;font-family:"Hiragino Kaku Gothic ProN","Yu Gothic",Meiryo,"MS PGothic",sans-serif}' +
      '.dark .article ruby rt{color:#a8b3c2}' +
      '.article pre ruby rt,.article code ruby rt{display:none}' +
      '.readable{position:relative;border-radius:6px}' +
      '.readable.reading{background:rgba(59,130,246,.08)}' +
      '.read-btn{position:absolute;right:6px;top:6px;opacity:0;transform:scale(.7);transition:opacity .18s ease,transform .22s cubic-bezier(.34,1.56,.64,1);display:inline-flex;align-items:center;justify-content:center;width:26px;height:25px;background:rgba(59,130,246,.18);border-radius:8px;color:#93c5fd;cursor:pointer;border:0;z-index:5}' +
      '.readable:hover .read-btn,.readable.show-read .read-btn{opacity:1;transform:scale(1)}' +
      '@media(max-width:640px){.read-btn{display:none}.readable.show-read .read-btn{display:inline-flex;opacity:1;transform:scale(1)}.article.furi-on{line-height:3.1}.article ruby rt{font-size:.68em}}';
    document.head.appendChild(st);

    var tbtn = document.getElementById('themeToggle');
    var fab = document.createElement('button');
    fab.id = 'read-fab';
    fab.innerHTML = ICON_VOL + '<span>朗读</span>';
    fab.title = '朗读';
    if (tbtn) tbtn.parentNode.insertBefore(fab, tbtn); else document.body.appendChild(fab);

    var panel = document.createElement('div');
    panel.id = 'read-panel';
    panel.innerHTML =
      '<div class="rp-head"><span class="rp-title">朗读</span><span class="rp-count" id="rp-count">0 / 0</span><button class="rp-close" id="rp-close">×</button></div>' +
      '<div class="rp-segs" id="rp-segs"></div>' +
      '<div class="rp-controls"><button class="rp-btn" id="rp-play" data-state="idle"><span class="pi pi-play">' + ICON_PLAY + '</span><span class="pi pi-pause">' + ICON_PAUSE + '</span></button><select id="rp-voice"></select></div>' +
      '<div class="rp-divider"></div>' +
      '<div class="rp-sec">字体</div>' +
      '<div class="rp-opts" id="rp-fonts"><button class="rp-opt" data-f="sans">黑体</button><button class="rp-opt" data-f="song">宋体</button><button class="rp-opt" data-f="kai">楷体</button><button class="rp-opt" data-f="erjian">二简</button></div>' +
      '<div class="rp-sec">内容</div>' +
      '<div class="rp-opts" id="rp-langs"><button class="rp-opt" data-l="zh">原文</button><button class="rp-opt" data-l="zhcn">中文</button><button class="rp-opt" data-l="en">英语</button><button class="rp-opt" data-l="ja">日语</button></div>' +
      '<div id="rp-srclang"></div>' +
      '<div class="rp-sec">字形 / 振假名</div>' +
      '<div class="rp-opts">' +
        '<span class="rp-grp" id="rp-scripts"><button class="rp-opt" data-s="cn">简体</button><button class="rp-opt" data-s="tw">繁体</button></span>' +
        '<span class="rp-grp" id="rp-furis" style="display:none"><button class="rp-opt" id="rp-furi-toggle">振假名</button></span>' +
      '</div>' +
      '<div class="rp-load" id="rp-load" style="display:none">正在翻译整篇…</div>';
    document.body.appendChild(panel);

    var countEl = panel.querySelector('#rp-count'),
        segsEl = panel.querySelector('#rp-segs'),
        playBtn = panel.querySelector('#rp-play'),
        sel = panel.querySelector('#rp-voice'),
        close = panel.querySelector('#rp-close');

    function positionPanel() {
      var r = fab.getBoundingClientRect();
      var w = 272, vw = window.innerWidth;
      var left = Math.max(8, Math.min(vw - w - 8, r.right - w));
      var top = Math.max(64, Math.min(window.innerHeight - 320, r.bottom + 8));
      panel.style.left = left + 'px';
      panel.style.top = top + 'px';
    }
    fab.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!panel.classList.contains('show')) positionPanel();
      panel.classList.toggle('show');
    });
    document.addEventListener('click', function () { panel.classList.remove('show'); });
    close.onclick = function () { panel.classList.remove('show'); };
    window.addEventListener('resize', function () { if (panel.classList.contains('show')) positionPanel(); });

    function zhVoices() { return speechSynthesis.getVoices().filter(function (v) { return /zh|Chinese|中文/i.test(v.lang + ' ' + v.name); }); }
    function fillSel() {
      var vs = zhVoices();
      sel.innerHTML = '<option value="">自动</option>' + vs.map(function (v) { return '<option value="' + v.name + '"' + (v.name === localStorage.getItem('tts-voice') ? ' selected' : '') + '>' + (v.name || v.lang) + '</option>'; }).join('');
    }
    fillSel(); if (!zhVoices().length) speechSynthesis.onvoiceschanged = fillSel;
    sel.onchange = function () { localStorage.setItem('tts-voice', this.value); };

    var readables = [];
    body.querySelectorAll('p, h2, h3, li, blockquote').forEach(function (n) {
      if (!n.innerText.trim()) return;
      /* ★ 2026-11-12：百科条目的小节标题右上角已经有「编辑」链接，朗读按钮也钉在那里
         （opacity 0 但仍然挡着鼠标），结果鼠标移到「编辑」上弹出来的提示是
         「从这里开始朗读」—— 用户反馈「编辑弹出来的提示是朗读」就是这个。
         标题就让给「编辑」，段落 / 列表 / 引用照常可以点读。 */
      if (n.querySelector('.wiki-ed')) return;
      readables.push(n);
    });

    var seq = [], qi = 0, playing = false, paused = false, runId = 0;
    function buildSeq() { seq = readables.map(function (n) { return n.innerText.trim(); }).filter(function (t) { return t; }); }
    function renderSegs() {
      segsEl.innerHTML = '';
      for (var i = 0; i < seq.length; i++) {
        (function (i) {
          var d = document.createElement('div');
          d.className = 'rp-seg';
          d.title = '第 ' + (i + 1) + ' 段';
          d.addEventListener('click', function (e) { e.stopPropagation(); playFrom(i); });
          segsEl.appendChild(d);
        })(i);
      }
    }
    function updateUI(cur) {
      var all = segsEl.children;
      for (var i = 0; i < all.length; i++) {
        all[i].classList.toggle('seen', cur >= 0 && i < cur);
        all[i].classList.toggle('cur', i === cur);
      }
      countEl.textContent = (cur >= 0) ? (cur + 1) + ' / ' + seq.length : '0 / ' + seq.length;

      /* 自动把当前刻度滚到中间 */
      if (cur >= 0 && all[cur]) {
        var el = all[cur];
        var want = el.offsetLeft - segsEl.clientWidth / 2 + el.offsetWidth / 2;
        var max = segsEl.scrollWidth - segsEl.clientWidth;
        try { segsEl.scrollTo({ left: Math.max(0, Math.min(max, want)), behavior: 'smooth' }); }
        catch (e) { segsEl.scrollLeft = Math.max(0, Math.min(max, want)); }
      }
    }
    function clearReading() { readables.forEach(function (n) { n.classList.remove('reading'); }); }
    function markReading(i) { clearReading(); if (i < readables.length) readables[i].classList.add('reading'); }
    function syncPlay() { playBtn.setAttribute('data-state', (playing && !paused) ? 'playing' : 'idle'); }
    function resetUI() { playing = false; paused = false; clearReading(); updateUI(-1); syncPlay(); }
    /* ★ 2026-11-11 修「读不了」：
       Chrome / Edge 对一条 utterance 大约 15 秒就掐断，长段落还会直接不出声（没有任何回调）；
       另外 cancel() 之后同步 speak() 也常被吞掉。现在按句切成 ≤120 字的小段接力，并在 cancel 后隔一拍再开口。 */
    function splitSpeech(text) {
      var s = String(text || '').replace(/\s+/g, ' ').trim();
      if (!s) return [];
      var parts = s.match(/[^。！？!?；;\.]+[。！？!?；;\.]*/g) || [s];
      var out = [], buf = '';
      parts.forEach(function (p) {
        if (buf && (buf + p).length > 120) { out.push(buf); buf = ''; }
        buf += p;
        while (buf.length > 160) { out.push(buf.slice(0, 160)); buf = buf.slice(160); }
      });
      if (buf) out.push(buf);
      /* 句点切出来的碎片（「Ver.」「3。」）并到相邻段，别一段只有两三个字 */
      var merged = [];
      out.forEach(function (x) {
        if (merged.length && (x.length < 10 || merged[merged.length - 1].length < 10)) {
          merged[merged.length - 1] += x;
        } else {
          merged.push(x);
        }
      });
      return merged;
    }

    function speakSeg(idx, rid) {
      var parts = splitSpeech(seq[idx]);
      if (!parts.length) { advance(idx, rid); return; }
      var vs = zhVoices();
      var saved = localStorage.getItem('tts-voice');
      var v = vs.find(function (x) { return x.name === saved; }) ||
              vs.find(function (x) { return /zh/i.test(x.lang); }) ||
              vs[0] || null;
      var i = 0;
      function next() {
        if (rid !== runId) return;
        if (i >= parts.length) { advance(idx, rid); return; }
        var u;
        try { u = new SpeechSynthesisUtterance(parts[i++]); } catch (e) { advance(idx, rid); return; }
        /* ★ 语音对象可能是失效的（换过系统语音 / 不在 getVoices 里），赋值会抛 TypeError。
           以前这一抛把整段朗读打断、界面上什么都不发生 —— 现在静默降级用默认语音。 */
        try { if (v) u.voice = v; } catch (e) {}
        u.lang = (v && v.lang) || 'zh-CN';
        u.onend = next;
        u.onerror = next;
        try { speechSynthesis.speak(u); } catch (e) { next(); }
      }
      next();
    }
    function advance(idx, rid) {
      if (rid !== runId) return;
      qi++;
      if (qi >= seq.length) { resetUI(); return; }
      markReading(qi);
      updateUI(qi);
      speakSeg(qi, rid);
    }
    function playFrom(i) {
      runId++;
      var rid = runId;
      speechSynthesis.cancel();
      buildSeq();
      if (!seq.length) return;
      qi = Math.max(0, Math.min(seq.length - 1, i));
      playing = true; paused = false;
      renderSegs();
      markReading(qi);
      updateUI(qi);
      syncPlay();
      /* cancel() 之后同步 speak() 会被 Chrome 吞掉，隔一拍再开口 */
      setTimeout(function () { if (rid === runId) speakSeg(qi, rid); }, 90);
    }
    function stop() { runId++; speechSynthesis.cancel(); resetUI(); }
    function togglePause() {
      if (!playing) return;
      if (paused) { speechSynthesis.resume(); paused = false; syncPlay(); }
      else { speechSynthesis.pause(); paused = true; syncPlay(); }
    }
    playBtn.onclick = function () { if (playing) { togglePause(); return; } playFrom(0); };
    function hideRead() { readables.forEach(function (n) { n.classList.remove('show-read'); }); }
    readables.forEach(function (n, idx) {
      var b = document.createElement('button');
      b.className = 'read-btn';
      b.innerHTML = ICON_VOL;
      b.title = '从这里开始朗读';
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (playing && qi === idx) { stop(); return; }
        playFrom(idx);
      });
      n.appendChild(b);
      n.addEventListener('click', function (e) {
        if (e.target === b) return;
        hideRead();
        n.classList.add('show-read');
        if (!window._readHide) {
          window._readHide = function () { hideRead(); document.removeEventListener('click', window._readHide, true); window._readHide = null; };
          document.addEventListener('click', window._readHide, true);
        }
      });
    });

    /* ===== 阅读设置 ===== */
    var RKEY = 'blog-read';
    var FONT_CSS = {
      sans: '-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
      song: 'Georgia,"Songti SC","Noto Serif SC","SimSun",serif',
      kai: 'KaiTi,"STKaiti","Kaiti SC","SimSun",serif',
      /* 开源版未收录原「二简字」字体文件（授权不明），这个选项回落到系统宋体 */
      erjian: '"Songti SC","Noto Serif SC","SimSun",serif'
    };

    var rs = { font: 'sans', text: 'zh', script: 'cn', furi: 'off' };
    function rsave() { try { localStorage.setItem(RKEY, JSON.stringify(rs)); } catch (e) {} }
    function rload() {
      try {
        var s = JSON.parse(localStorage.getItem(RKEY)) || {};
        rs.font = s.font || 'sans';
        var oldLang = s.lang || '';
        rs.script = (s.script === 'tw' || (!s.script && oldLang === 'tw')) ? 'tw' : 'cn';
        var t = s.text || (oldLang === 'tw' ? 'zh' : oldLang) || 'zh';
        rs.text = ['zh', 'zhcn', 'en', 'ja'].indexOf(t) >= 0 ? t : 'zh';
        rs.furi = s.furi === 'on' ? 'on' : 'off';
      } catch (e) {}
    }

    var origHTML = null, opencc = null;
    var SRC = 'zh';
    var SRC_TEXTS = null;
    var TEXTS_CACHE = {};

    function ensureOpencc(cb) {
      if (typeof OpenCC !== 'undefined' && OpenCC.Converter) { cb(); return; }
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/opencc-js@1.0.5/dist/umd/full.js';
      s.onload = cb;
      document.head.appendChild(s);
    }
    function saveOrig() { var a = document.querySelector('.article'); if (origHTML === null && a) origHTML = a.innerHTML; }
    function restoreOrig() { var a = document.querySelector('.article'); if (a && origHTML !== null) a.innerHTML = origHTML; }
    function walkText(node, fn) {
      if (node.nodeType === 3) { node.nodeValue = fn(node.nodeValue); return; }
      if (node.nodeType !== 1) return;
      var t = node.tagName;
      if (t === 'SCRIPT' || t === 'STYLE' || t === 'PRE' || t === 'CODE' || t === 'IMG' || t === 'IFRAME' || t === 'VIDEO' || t === 'AUDIO') return;
      for (var i = 0; i < node.childNodes.length; i++) walkText(node.childNodes[i], fn);
    }
    function toTW() {
      ensureOpencc(function () {
        if (!opencc) opencc = OpenCC.Converter({ from: 'cn', to: 'tw' });
        var a = document.querySelector('.article');
        if (a) walkText(a, function (x) { return opencc(x); });
      });
    }

    function blocksNow() {
      var a = document.querySelector('.article');
      if (!a) return [];
      var sel = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,td,th,figcaption';
      var els = [];
      a.querySelectorAll(sel).forEach(function (el) {
        if (el.closest('pre,code')) return;
        if (!(el.textContent || '').trim()) return;
        els.push(el);
      });
      return els;
    }

    function srcTexts() {
      if (SRC_TEXTS) return SRC_TEXTS;
      saveOrig();
      SRC_TEXTS = blocksNow().map(function (el) { return (el.textContent || '').trim(); });
      return SRC_TEXTS;
    }

    function detectSrc() {
      var t = (SRC_TEXTS || []).join('\n');
      var kana = (t.match(/[\u3040-\u309f\u30a0-\u30ff]/g) || []).length;
      var han  = (t.match(/[\u4e00-\u9fff]/g) || []).length;
      var lat  = (t.match(/[A-Za-z]/g) || []).length;
      if (kana >= 3 && kana * 6 > han) return 'ja';
      if (han < 5 && lat > 30) return 'en';
      return 'zh';
    }

    function slugOf() {
      var cr = document.querySelector('#comments-root');
      return (cr && cr.dataset && cr.dataset.slug) || location.pathname.split('/').pop() || 'x';
    }

    function applyTexts(arr) {
      var els = blocksNow();
      for (var i = 0; i < els.length && i < arr.length; i++) {
        if (arr[i] == null) continue;
        var el = els[i];
        /* 标题后面挂着「编辑」链接：只换前面那段文字，别把链接一起 textContent 掉 */
        var ed = el.querySelector && el.querySelector('.wiki-ed');
        if (ed && el.firstChild && el.firstChild.nodeType === 3) {
          el.firstChild.nodeValue = arr[i];
          continue;
        }
        el.textContent = arr[i];
      }
    }

    function fetchTranslate(lang) {
      /* ★ 2026-11-11：/api/translate 单次上限 50 段 / 2 万字。以前整篇一次性发过去，
         长条目直接吃「一次最多 50 段」或「文本太长」，用户看到的就是「超限」。
         现在按 40 段 / 1.5 万字分批，串行发，进度写在面板的 loading 行。 */
      var all = srcTexts();
      var CH_N = 40, CH_C = 15000;
      var chunks = [], cur = [], len = 0;
      all.forEach(function (t) {
        var s = String(t || '');
        if (cur.length && (cur.length >= CH_N || len + s.length > CH_C)) { chunks.push(cur); cur = []; len = 0; }
        cur.push(s); len += s.length;
      });
      if (cur.length) chunks.push(cur);

      var out = [];
      var load = document.getElementById('rp-load');
      return chunks.reduce(function (p, c, i) {
        return p.then(function () {
          if (load) { load.style.display = 'block'; load.textContent = '正在翻译 ' + (i + 1) + ' / ' + chunks.length + '…'; }
          return fetch('/api/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ texts: c, target: lang, slug: slugOf() })
          })
            .then(function (r) { return r.json(); })
            .then(function (d) {
              var tr = (d && d.translations) || [];
              if (!tr.length) throw new Error((d && d.error) || '翻译失败');
              if (tr.length !== c.length) throw new Error('翻译结果不完整');
              out = out.concat(tr);
            });
        });
      }, Promise.resolve()).then(function () { return out; });
    }

    /* 淡出淡入，避免生硬跳变 */
    function fadeThen(fn) {
      var a = document.querySelector('.article');
      if (!a) { fn(); return; }
      a.classList.add('fading');
      setTimeout(function () {
        fn();
        a.classList.remove('fading');
      }, 150);
    }

    var trBusy = false;
    function render() {
      var a = document.querySelector('.article');
      var load = document.getElementById('rp-load');
      var need = rs.text;

      if (a) a.classList.remove('furi-on');

      if (need === 'zh' || (need === 'zhcn' && SRC === 'zh')) {
        restoreOrig();
        if (rs.script === 'tw') toTW();
        if (rs.furi === 'on' && SRC === 'ja') renderFuri();
        return;
      }

      if (TEXTS_CACHE[need]) {
        applyTexts(TEXTS_CACHE[need]);
        if (rs.script === 'tw') toTW();
        return;
      }

      if (trBusy) return;
      trBusy = true;
      if (a) a.setAttribute('data-busy', '1');
      if (load) { load.style.display = 'block'; load.textContent = '正在翻译整篇…（机翻，请稍候）'; }

      fetchTranslate(need)
        .then(function (arr) {
          if (arr && arr.length) {
            TEXTS_CACHE[need] = arr;
            var a3 = document.querySelector('.article');
            if (a3) a3.classList.add('fading');
            setTimeout(function () {
              applyTexts(arr);
              if (rs.script === 'tw') toTW();
              if (a3) a3.classList.remove('fading');
            }, 80);
          } else if (load) {
            load.textContent = '翻译失败，已保持原文';
          }
        })
        .catch(function (err) {
          if (load) load.textContent = '翻译失败：' + ((err && err.message) || '未知错误');
        })
        .then(function () {
          trBusy = false;
          if (a) a.removeAttribute('data-busy');
          if (load) setTimeout(function () {
            load.style.display = 'none';
            load.textContent = '正在翻译整篇…（机翻，请稍候）';
          }, 1400);
        });
    }

    /* ===== 振假名：kuromoji 本地分词，直接生成 ruby HTML ===== */
    var FURI_CK = 'blog-furi';
    var TK = null;
    var TK_LOADING = null;

    function escHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function kataToHira(s) {
      var o = '';
      for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        o += (c >= 0x30a1 && c <= 0x30f6) ? String.fromCharCode(c - 0x60) : s[i];
      }
      return o;
    }

    function ensureKuromoji() {
      if (TK) return Promise.resolve(TK);
      if (TK_LOADING) return TK_LOADING;

      TK_LOADING = new Promise(function (resolve, reject) {
        function buildTk() {
          var load = document.getElementById('rp-load');
          if (load) { load.style.display = 'block'; load.textContent = '正在构建词典…（首次约 10 秒）'; }
          try {
            kuromoji.builder({ dicPath: '/api/kd/' }).build(function (err, tk) {
              if (err || !tk) { TK_LOADING = null; reject(new Error('词典构建失败')); return; }
              TK = tk;
              resolve(tk);
            });
          } catch (e) { TK_LOADING = null; reject(e); }
        }
        if (window.kuromoji) { buildTk(); return; }
        var load = document.getElementById('rp-load');
        if (load) { load.style.display = 'block'; load.textContent = '正在下载日语词典…（首次约 9MB，之后免下载）'; }
        var s = document.createElement('script');
        s.src = '/api/kd/kuromoji.js';
        s.onload = buildTk;
        s.onerror = function () { TK_LOADING = null; reject(new Error('kuromoji 脚本加载失败')); };
        document.head.appendChild(s);
      });
      return TK_LOADING;
    }

    function toRubyHtml2(text, tk) {
      var toks = tk.tokenize(String(text || ''));
      var out = '';
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i];
        var sf = t.surface_form || '';
        var rd = t.reading || '';
        if (!sf) continue;
        if (rd && rd !== '*' && /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3005]/.test(sf)) {
          out += '<ruby>' + escHtml(sf) + '<rt>' + escHtml(kataToHira(rd)) + '</rt></ruby>';
        } else {
          out += escHtml(sf);
        }
      }
      return out;
    }

    function furiCache() {
      try { var m = JSON.parse(localStorage.getItem(FURI_CK)) || {}; return m[slugOf()] || null; } catch (e) { return null; }
    }
    function furiSave(arr) {
      try {
        var m = JSON.parse(localStorage.getItem(FURI_CK)) || {};
        m[slugOf()] = arr;
        var ks = Object.keys(m);
        if (ks.length > 10) ks.slice(0, ks.length - 10).forEach(function (k) { delete m[k]; });
        localStorage.setItem(FURI_CK, JSON.stringify(m));
      } catch (e) {}
    }

    function applyFurigana(arr) {
      var els = blocksNow();
      for (var i = 0; i < els.length && i < arr.length; i++) {
        if (arr[i] != null) els[i].innerHTML = arr[i];
      }
      var a = document.querySelector('.article');
      if (a) a.classList.add('furi-on');
    }

    function fetchFurigana() {
      var texts = srcTexts();
      return ensureKuromoji().then(function (tk) {
        var load = document.getElementById('rp-load');
        if (load) load.textContent = '正在生成振假名…';
        var out = texts.map(function (t) { return toRubyHtml2(t, tk); });
        furiSave(out);
        return out;
      });
    }

    var furiBusy = false;
    function renderFuri() {
      var load = document.getElementById('rp-load');
      var a = document.querySelector('.article');
      if (a) a.classList.add('furi-on');

      var hit = furiCache();
      if (hit) { applyFurigana(hit); return; }

      if (furiBusy) return;
      furiBusy = true;

      fetchFurigana()
        .then(function (arr) {
          if (arr) {
            applyFurigana(arr);
            if (load) load.textContent = '振假名已生成';
          } else if (load) {
            load.textContent = '振假名生成失败';
          }
        })
        .catch(function (err) {
          if (load) load.textContent = '振假名失败：' + ((err && err.message) || '未知错误');
        })
        .then(function () {
          furiBusy = false;
          if (load) setTimeout(function () {
            load.style.display = 'none';
            load.textContent = '正在翻译整篇…（机翻，请稍候）';
          }, 1600);
        });
    }

    /* ===== 各轴的 UI 同步 ===== */
    function applyFont(f, animate) {
      if (!animate) { document.documentElement.style.setProperty('--reading-font', FONT_CSS[f]); return; }
      var a = document.querySelector('.article');
      if (a) a.classList.add('fading');
      setTimeout(function () {
        document.documentElement.style.setProperty('--reading-font', FONT_CSS[f]);
        if (a) a.classList.remove('fading');
      }, 140);
    }
    function syncFont() {
      var bs = document.querySelectorAll('#rp-fonts .rp-opt');
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-f') === rs.font);
    }
    function syncText() {
      var bs = document.querySelectorAll('#rp-langs .rp-opt');
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-l') === rs.text);
    }
    function syncScript() {
      var bs = document.querySelectorAll('#rp-scripts .rp-opt');
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-s') === rs.script);
    }
    function syncFuri() {
      var b = document.getElementById('rp-furi-toggle');
      if (b) b.classList.toggle('on', rs.furi === 'on');
    }
    function showSrcHint() {
      var el = document.getElementById('rp-srclang');
      if (el) {
        if (SRC === 'zh') {
          el.style.display = 'none';
        } else {
          el.style.display = 'flex';
          el.textContent = '原文是' + (SRC === 'ja' ? '日文' : '英文');
        }
      }
      var isJa = (SRC === 'ja');
      var fo = document.getElementById('rp-furis');
      if (fo) fo.style.display = isJa ? 'inline-flex' : 'none';
      if (!isJa) { rs.furi = 'off'; rsave(); }
    }

    panel.addEventListener('click', function (e) {
      e.stopPropagation();

      var f = e.target.closest('#rp-fonts .rp-opt');
      if (f) { rs.font = f.getAttribute('data-f'); rsave(); applyFont(rs.font, true); syncFont(); return; }

      var l = e.target.closest('#rp-langs .rp-opt');
      if (l) {
        var v = l.getAttribute('data-l');
        rs.text = (v === 'zhcn' && SRC === 'zh') ? 'zh' : v;
        rsave(); syncText(); fadeThen(render);
        return;
      }

      var s = e.target.closest('#rp-scripts .rp-opt');
      if (s) { rs.script = s.getAttribute('data-s'); rsave(); syncScript(); fadeThen(render); return; }

      var r2 = e.target.closest('#rp-furi-toggle');
      if (r2) { rs.furi = (rs.furi === 'on') ? 'off' : 'on'; rsave(); syncFuri(); fadeThen(render); return; }
    });

    /* ===== 初始化 ===== */
    rload();
    applyFont(rs.font);
    syncFont();

    saveOrig();
    srcTexts();
    SRC = detectSrc();
    if (rs.text === 'zhcn' && SRC === 'zh') rs.text = 'zh';

    showSrcHint();
    syncText();
    syncScript();
    syncFuri();
    render();
  } catch (e) { console.error('tts-init-error', e); }
})();