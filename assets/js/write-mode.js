/* ===== write-mode.js —— 发帖「写作台」交互 =====
   负责：专注模式 / 自动草稿 / 字数与目录 / Markdown 工具条 / 封面 / 全屏预览。
   ★ 不改发布协议：publishPost 仍然读原来那批 id；这里只做增强。
   ★ 草稿只存在本机 localStorage（键 wr:draft:<slug|new>），不会上传。 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var DRAFT_PREFIX = 'wr:draft:';
  var saveTimer = null;
  var suppress = false;
  var bound = false;
  var skipNextSave = false;

  function editSlug() {
    return window.EDIT_SLUG || (new URLSearchParams(location.search).get('edit') || '');
  }
  function mode() { return window._editorMode || 'text'; }
  function draftKey() { return DRAFT_PREFIX + (editSlug() || 'new'); }
  function isFocus() {
    var c = document.querySelector('.cb-card');
    return !!(c && c.classList.contains('wr-focus'));
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function nowTime() {
    try { return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return ''; }
  }

  /* ---------- 状态 / 字数 ---------- */
  function setStatus(kind, text) {
    var box = $('wr-status');
    if (box) {
      box.classList.remove('saving', 'saved', 'error');
      if (kind) box.classList.add(kind);
      var lab = box.querySelector('span');
      if (lab) lab.textContent = text || '';
    }
    var side = $('wr-draft-state');
    if (side && kind === 'saved') side.textContent = text || '草稿已保存';
  }

  function currentText() {
    if (mode() === 'rich') {
      var box = document.querySelector('#editor-container .w-e-text');
      return box ? String(box.innerText || '') : '';
    }
    if (mode() === 'wiki') {
      var w = $('wiki-source');
      return w ? String(w.value || '') : '';
    }
    var t = $('compose-content');
    return t ? String(t.value || '') : '';
  }

  function updateStats() {
    var text = currentText().replace(/\s+/g, '');
    var n = text.length;
    var words = $('wr-words');
    if (words) words.textContent = n ? n.toLocaleString() : '0';
    var read = $('wr-read');
    if (read) read.textContent = '约 ' + Math.max(1, Math.round(n / 350)) + ' 分钟';
  }

  /* ---------- 目录 ---------- */
  function headings() {
    var out = [];
    if (mode() === 'rich') {
      var box = document.querySelector('#editor-container .w-e-text');
      if (!box) return out;
      Array.prototype.forEach.call(box.querySelectorAll('h1,h2,h3,h4'), function (el) {
        var ch = parseInt(el.tagName.slice(1), 10) || 2;
        out.push({ level: ch, text: String(el.textContent || '').trim(), el: el });
      });
      return out;
    }
    var src = currentText();
    var lines = src.split('\n');
    var offset = 0;
    var fence = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^\s*```/.test(line)) fence = !fence;
      if (!fence) {
        var m = (mode() === 'wiki')
          ? line.match(/^\s*(={2,6})\s*(.+?)\s*\1\s*$/)
          : line.match(/^\s*(#{1,4})\s+(.+?)\s*#*\s*$/);
        if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`\[\]]/g, ''), index: offset, line: i });
      }
      offset += line.length + 1;
    }
    return out;
  }

  function updateOutline() {
    var list = $('wr-outline-list');
    if (!list) return;
    var hs = headings();
    if (!hs.length) {
      list.innerHTML = '<p class="wr-empty">写出标题后会出现在这里</p>';
      return;
    }
    var html = '';
    hs.forEach(function (h, i) {
      html += '<button type="button" class="wr-outline-btn' + (h.level >= 3 ? ' lv3' : '') + '" data-hi="' + i + '">'
        + esc(h.text || '未命名标题') + '</button>';
    });
    list.innerHTML = html;
    list.onclick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-hi]') : null;
      if (!b) return;
      var h = hs[Number(b.getAttribute('data-hi'))];
      if (!h) return;
      if (h.el) {
        try { h.el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (err) {}
        return;
      }
      var ta = (mode() === 'wiki') ? $('wiki-source') : $('compose-content');
      if (!ta) return;
      var idx = Math.max(0, Math.min(ta.value.length, h.index));
      ta.focus();
      ta.setSelectionRange(idx, idx);
      var ratio = ta.value.length ? idx / ta.value.length : 0;
      ta.scrollTop = Math.max(0, ratio * ta.scrollHeight - ta.clientHeight * 0.3);
    };
  }

  /* ---------- Markdown 工具条 ---------- */
  function fireInput(el) {
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
  }

  function applyMd(kind) {
    var ta = $('compose-content');
    if (!ta) return;
    var v = ta.value;
    var s = ta.selectionStart == null ? v.length : ta.selectionStart;
    var e = ta.selectionEnd == null ? s : ta.selectionEnd;
    var sel = v.slice(s, e);
    var before = v.slice(0, s);
    var after = v.slice(e);

    function replace(text, caretStart, caretEnd) {
      ta.focus();
      ta.value = before + text + after;
      var a = (caretStart == null) ? before.length + text.length : before.length + caretStart;
      var b = (caretEnd == null) ? a : before.length + caretEnd;
      ta.setSelectionRange(a, b);
      fireInput(ta);
    }

    if (kind === 'bold' || kind === 'italic' || kind === 'strike' || kind === 'code') {
      var pair = kind === 'bold' ? '**' : kind === 'italic' ? '*' : kind === 'strike' ? '~~' : '`';
      var body = sel || (kind === 'bold' ? '粗体' : kind === 'italic' ? '斜体' : kind === 'strike' ? '删除线' : '代码');
      replace(pair + body + pair, pair.length, pair.length + body.length);
      return;
    }
    if (kind === 'link') {
      var label = sel || '链接文字';
      var text = '[' + label + '](https://)';
      var urlAt = 1 + label.length + 2;
      replace(text, urlAt, urlAt + 8);
      return;
    }
    if (kind === 'table') {
      var tpl = '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |';
      var tpre = before && !/\n$/.test(before) ? '\n\n' : '';
      var tpost = after && !/^\n/.test(after) ? '\n\n' : '';
      replace(tpre + tpl + tpost, tpre.length, tpre.length + tpl.length);
      return;
    }
    if (kind === 'codeblock') {
      var code = sel || '代码';
      var fence = '```\n' + code + '\n```';
      replace(fence, 4, 4 + code.length);
      return;
    }
    if (kind === 'hr') {
      var pre = before && !/\n$/.test(before) ? '\n\n' : '';
      var post = after && !/^\n/.test(after) ? '\n\n' : '';
      replace(pre + '---' + post);
      return;
    }
    if (kind === 'h1' || kind === 'h2' || kind === 'h3' || kind === 'quote' || kind === 'ul' || kind === 'ol' || kind === 'task') {
      var ls = v.lastIndexOf('\n', s - 1) + 1;
      var le = v.indexOf('\n', e);
      if (le < 0) le = v.length;
      var block = v.slice(ls, le);
      var lines = block.split('\n');
      var prefix = kind === 'h1' ? '# ' : kind === 'h2' ? '## ' : kind === 'h3' ? '### '
        : kind === 'quote' ? '> ' : kind === 'ul' ? '- ' : kind === 'task' ? '- [ ] ' : '1. ';
      var next = lines.map(function (line, i) {
        var clean = line
          .replace(/^\s*#{1,6}\s+/, '')
          .replace(/^\s*>\s?/, '')
          .replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s*)?/, '')
          .replace(/^\s*\d+\.\s+/, '');
        return (kind === 'ol' ? (i + 1) + '. ' : prefix) + clean;
      }).join('\n');
      ta.focus();
      ta.value = v.slice(0, ls) + next + v.slice(le);
      var caret = ls + next.length;
      ta.setSelectionRange(caret, caret);
      fireInput(ta);
      return;
    }
  }

  function bindMdBar() {
    var bar = $('md-bar');
    if (!bar || bar.__wrBound) return;
    bar.__wrBound = true;
    bar.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-md]') : null;
      if (!b) return;
      e.preventDefault();
      applyMd(b.getAttribute('data-md'));
    });
  }

  /* ---------- 背景主题（Line Dog / Chiikawa / Sanrio / Perfume + 全站外观） ----------
     写作台的四套文字配色只跟「基础墙纸」走；如果全站选的是 Media 墙纸 / 纯色，
     这里用同一张图（或 none）覆盖 --wr-wall，文章页和写作台不会各看各的。 */
  var THEMES = ['dog', 'chii', 'sanrio', 'perfume'];
  var THEME_KEY = 'wr:theme';
  var WALL_KEY = 'wr:wall';
  var WALLS = {
    none:          null,
    dog:           { url: '/assets/img/write/bg-dog.jpg',       pos: '62% center' },
    chii:          { url: '/assets/img/write/bg-chiikawa.jpg',   pos: 'center 42%' },
    sanrio:        { url: '/assets/img/write/bg-sanrio.jpg',     pos: 'center 36%' },
    perfume:       { url: '/assets/img/write/bg-perfume.jpg',    pos: '68% center' },
    'media-dawn':  { url: '/assets/img/wall/media-dawn.jpg',     pos: 'center 54%' },
    'media-blue':  { url: '/assets/img/wall/media-blue.jpg',     pos: 'center 50%' },
    'media-dongzhi': { url: '/assets/img/wall/media-dongzhi.jpg', pos: 'center 56%' },
    'media-lotus': { url: '/assets/img/wall/media-lotus.jpg',    pos: 'center 46%' }
  };
  var PALETTE = {
    none: 'dog', dog: 'dog', chii: 'chii', sanrio: 'sanrio', perfume: 'perfume',
    'media-dawn': 'dog', 'media-blue': 'perfume', 'media-dongzhi': 'sanrio', 'media-lotus': 'chii'
  };
  var WALL_LABELS = {
    none: 'Classic', dog: 'Line Dog', chii: 'Chiikawa', sanrio: 'Sanrio', perfume: 'Perfume',
    'media-dawn': 'Dawn', 'media-blue': 'Blue', 'media-dongzhi': 'Solstice', 'media-lotus': 'Lotus'
  };
  var wallTimer = null;

  function readStore(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function currentTheme() {
    var t = readStore(WALL_KEY) || readStore(THEME_KEY);
    return Object.prototype.hasOwnProperty.call(WALLS, t) ? t : 'dog';
  }

  function applyTheme(name, persist, animate) {
    var card = document.querySelector('.cb-card');
    if (!card) return;
    if (!Object.prototype.hasOwnProperty.call(WALLS, name)) name = 'dog';
    var palette = PALETTE[name] || 'dog';
    var prev = card.getAttribute('data-wr-theme-current') || '';
    THEMES.forEach(function (t) { card.classList.remove('wr-theme-' + t); });
    card.classList.add('wr-theme-' + palette);
    card.setAttribute('data-wr-theme-current', name);

    /* 墙纸地址内联在卡片上，Media / 纯色也能复用同一套文字配色 */
    card.style.setProperty('--wr-wall', WALLS[name] ? 'url("' + WALLS[name].url + '")' : 'none');
    card.style.setProperty('--wr-wall-pos', WALLS[name] ? WALLS[name].pos : 'center');

    /* 只有「已经有一张旧墙纸 + 这次不是初始化」才播交叉淡出 */
    if (animate && prev && prev !== name && WALLS[prev]) {
      card.style.setProperty('--wr-wall-prev', 'url("' + WALLS[prev].url + '")');
      card.style.setProperty('--wr-wall-pos-prev', WALLS[prev].pos);
      card.classList.remove('wr-wall-fading');
      void card.offsetWidth;              /* 强制重排一次，保证连续切换也能重新播动画 */
      card.classList.add('wr-wall-fading');
      clearTimeout(wallTimer);
      wallTimer = setTimeout(function () { card.classList.remove('wr-wall-fading'); }, 560);
    }

    var btns = document.querySelectorAll('[data-wr-theme]');
    Array.prototype.forEach.call(btns, function (b) {
      var on = b.getAttribute('data-wr-theme') === name;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var note = $('wr-theme-note');
    if (note) {
      var base = THEMES.indexOf(name) >= 0;
      note.hidden = base;
      note.textContent = base ? '' : '当前全站外观：' + (WALL_LABELS[name] || name) + '；点上面四套可覆盖。';
    }
    if (persist !== false) {
      try { localStorage.setItem(THEME_KEY, palette); localStorage.setItem(WALL_KEY, name); } catch (e) {}
      if (window.WR_APPEARANCE) {
        window.WR_APPEARANCE.apply(name, true);
      } else {
        document.documentElement.setAttribute('data-wr-wall', name);
      }
    }
  }

  function bindTheme() {
    var box = $('wr-themes');
    if (!box || box.__wrBound) return;
    box.__wrBound = true;
    box.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-wr-theme]') : null;
      if (!b) return;
      e.preventDefault();
      applyTheme(b.getAttribute('data-wr-theme'), true, true);
    });
    applyTheme(currentTheme(), false, false);
    /* 全站「外观」面板切换 Media / 纯色时，正开着的写作台跟着换 */
    window.addEventListener('wr:wallchange', function (e) {
      var w = e.detail && e.detail.wall;
      if (w && Object.prototype.hasOwnProperty.call(WALLS, w)) applyTheme(w, false, true);
    });
  }

  /* ---------- 富文本变化 ---------- */
  function scheduleSave() {
    if (suppress) return;
    skipNextSave = false;
    setStatus('saving', '保存中…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (writeDraft()) setStatus('saved', '草稿已保存 ' + nowTime());
      updateDraftUI();
    }, 750);
  }

  function bindRichObserver() {
    var box = document.querySelector('#editor-container .w-e-text');
    if (!box || box.__wrObs) return;
    box.__wrObs = true;
    box.addEventListener('input', function () { updateStats(); updateOutline(); scheduleSave(); });
    if (window.MutationObserver) {
      new MutationObserver(function () { updateStats(); updateOutline(); scheduleSave(); })
        .observe(box, { childList: true, subtree: true, characterData: true });
    }
  }

  /* ---------- 草稿 ---------- */
  function gather() {
    var rich = '';
    try { if (window.editorObj) rich = window.editorObj.txt.html(); } catch (e) {}
    var wiki = ($('wiki-source') || {}).value || '';
    return {
      v: 1,
      ts: Date.now(),
      mode: mode(),
      title: ($('compose-title') || {}).value || '',
      text: ($('compose-content') || {}).value || '',
      wiki: wiki,
      rich: rich,
      desc: ($('compose-desc') || {}).value || '',
      slug: ($('compose-slug') || {}).value || '',
      author: ($('compose-author') || {}).value || '',
      tags: ($('compose-tags') || {}).value || '',
      cover: ($('compose-cover') || {}).value || ''
    };
  }

  function writeDraft() {
    if (skipNextSave) return false;
    var o = gather();
    if (!o.title.trim() && !o.text.trim() && !o.wiki.trim() && !String(o.rich || '').replace(/<[^>]*>/g, '').trim()) return false;
    try {
      localStorage.setItem(draftKey(), JSON.stringify(o));
      return true;
    } catch (e) {
      /* 草稿太大（富文本 HTML 很占地方）时退化成纯文本，至少别把正文弄丢 */
      try {
        var slim = gather();
        delete slim.rich;
        localStorage.setItem(draftKey(), JSON.stringify(slim));
        return true;
      } catch (e2) {
        setStatus('error', '本机存储已满，草稿未保存');
        return false;
      }
    }
  }

  function readDraft() {
    try {
      var raw = localStorage.getItem(draftKey());
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !o.v) return null;
      return o;
    } catch (e) { return null; }
  }

  function applyDraft(d) {
    if (!d) return;
    suppress = true;
    var setv = function (id, v) { var el = $(id); if (el) el.value = v || ''; };
    setv('compose-title', d.title);
    setv('compose-content', d.text);
    setv('compose-desc', d.desc);
    setv('compose-slug', d.slug);
    setv('compose-author', d.author);
    setv('compose-tags', d.tags);
    setv('compose-cover', d.cover);
    var m = d.mode === 'rich' || d.mode === 'wiki' ? d.mode : 'text';
    if (window.switchEditorMode) window.switchEditorMode(m, true);
    setTimeout(function () {
      if (m === 'wiki' && d.wiki && window.WikiEditor) window.WikiEditor.setSource(d.wiki);
      if (m === 'rich' && d.rich) {
        if (window.wrSetRichHtml) window.wrSetRichHtml(d.rich);
        else if (window.editorObj) window.editorObj.txt.html(d.rich);
      }
      updateCoverPreview();
      updateStats();
      updateOutline();
      suppress = false;
      setStatus('saved', '已恢复草稿 ' + (d.ts ? new Date(d.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''));
      updateDraftUI();
    }, m === 'text' ? 40 : 260);
  }

  function clearDraft() {
    skipNextSave = true;
    try { localStorage.removeItem(draftKey()); } catch (e) {}
    updateDraftUI();
  }
  window.wrClearDraft = clearDraft;

  function updateDraftUI() {
    var d = readDraft();
    var btn = $('wr-draft-restore');
    if (btn) btn.classList.toggle('hidden', !d);
    var state = $('wr-draft-state');
    if (state) {
      if (!d) state.textContent = '暂无草稿';
      else {
        var t = '';
        try { t = new Date(d.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) {}
        state.textContent = d.ts ? '上次 ' + t : '已有草稿';
      }
    }
  }

  /* ---------- 封面 ---------- */
  function updateCoverPreview() {
    var input = $('compose-cover');
    var pv = $('wr-cover-pv');
    if (!input || !pv) return;
    var u = String(input.value || '').trim();
    if (!u) { pv.classList.add('hidden'); pv.innerHTML = ''; return; }
    pv.classList.remove('hidden');
    pv.innerHTML = '<img src="' + esc(u) + '" alt="封面预览" onerror="this.style.opacity=.25">';
  }

  function uploadCover() {
    var fin = $('compose-cover-file');
    if (!fin) return;
    fin.click();
  }

  function bindCover() {
    var up = $('wr-cover-up');
    if (up && !up.__wrBound) {
      up.__wrBound = true;
      up.addEventListener('click', uploadCover);
    }
    var fin = $('compose-cover-file');
    if (fin && !fin.__wrBound) {
      fin.__wrBound = true;
      fin.addEventListener('change', function () {
        var f = fin.files && fin.files[0];
        if (!f) return;
        var fd = new FormData();
        fd.append('file', f);
        setStatus('saving', '封面上传中…');
        fetch('/api/upload', { method: 'POST', body: fd })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!d || !d.ok) throw new Error((d && d.error) || '上传失败');
            var input = $('compose-cover');
            if (input) { input.value = d.url; fireInput(input); }
            updateCoverPreview();
            setStatus('saved', '封面已上传');
          })
          .catch(function (e) {
            setStatus('error', '封面上传失败');
            if (window.composeErr) window.composeErr('封面上传失败：' + (e && e.message ? e.message : e));
          })
          .finally(function () { fin.value = ''; });
      });
    }
    var input = $('compose-cover');
    if (input && !input.__wrBound) {
      input.__wrBound = true;
      input.addEventListener('input', updateCoverPreview);
    }
  }

  /* ---------- 发布格式：自动识别摘要里的 #编号 ----------
     任何带「前缀 #数字」的摘要都当成一种可复用格式（比如 #103、
     一生Perfume宣言 #009、分享一只嵩 #004、心是冰冰的 #001…）。
     编号按该前缀的最大值 +1；标签 / 投稿者取该前缀最新一篇。
     ★ 不写死任何人的名字，发新格式只需要先发一篇带 #001 的摘要。 */
  var formatsCache = [];

  function collectFormats() {
    var map = {};
    var list = window.allPosts || [];
    if (Object.prototype.toString.call(list) !== '[object Array]') return [];
    list.forEach(function (p) {
      var d = String((p && p.desc) || '').trim();
      var m = d.match(/^(.*?)\s*#\s*(\d{1,4})(?=\s|$|[，。,.!?！？、])/);
      if (!m) return;
      var prefix = m[1].replace(/\s+/g, ' ').trim();
      if (!prefix) return;
      var n = parseInt(m[2], 10);
      if (!map[prefix]) map[prefix] = { prefix: prefix, max: n, count: 0, latest: p };
      var f = map[prefix];
      f.count++;
      if (n > f.max || (n === f.max && String(p.date || '') > String((f.latest && f.latest.date) || ''))) {
        f.max = n;
        f.latest = p;
      }
    });
    return Object.keys(map).map(function (k) {
      var f = map[k];
      var next = String(f.max + 1).padStart(Math.max(3, String(f.max + 1).length), '0');
      var latest = f.latest || {};
      return {
        prefix: f.prefix,
        next: next,
        max: f.max,
        count: f.count,
        author: String(latest.author || ''),
        tags: (latest.tags || []).slice(0, 3)
      };
    }).sort(function (a, b) {
      return b.count - a.count || b.max - a.max || a.prefix.localeCompare(b.prefix);
    });
  }

  function refreshFormats() {
    var box = $('wr-tpl-list');
    if (!box) return;
    formatsCache = collectFormats();
    if (!formatsCache.length) {
      box.innerHTML = '<p class="wr-tpl-empty">还没有带 #编号 的摘要；先发一篇「前缀 #001」就会自动出现。</p>';
      return;
    }
    box.innerHTML = formatsCache.map(function (f, i) {
      var extra = (f.tags || []).filter(function (t) { return t !== f.author; });
      var meta = [f.author || '未署名'].concat(extra).join(' · ');
      return '<button type="button" class="wr-fmt" data-fmt="' + i + '" title="套用 ' + esc(f.prefix) + ' #' + f.next + '">'
        + '<span>' + esc(f.prefix) + '</span>'
        + '<b>#' + f.next + '</b>'
        + '<small>' + esc(meta) + '</small>'
        + '</button>';
    }).join('');
  }
  window.wrRefreshFormats = refreshFormats;

  function applyFormat(index) {
    if (editSlug()) {
      setStatus('', '编辑旧文章时不套格式');
      return;
    }
    var f = formatsCache[index];
    if (!f) return;
    var fields = [
      ['compose-desc', f.prefix + ' #' + f.next],
      ['compose-author', f.author || ''],
      ['compose-tags', (f.tags || []).join(', ')]
    ];
    fields.forEach(function (pair) {
      var el = $(pair[0]);
      if (!el) return;
      el.value = pair[1];
      fireInput(el);
    });
    scheduleSave();
    setStatus('saved', '已套用「' + f.prefix + ' #' + f.next + '」');
    var title = $('compose-title');
    if (title && !title.value.trim()) {
      try { title.focus({ preventScroll: true }); } catch (e) { title.focus(); }
    }
  }

  function bindFormats() {
    var box = $('wr-tpl-list');
    if (!box || box.__wrBound) return;
    box.__wrBound = true;
    box.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-fmt]') : null;
      if (!b) return;
      e.preventDefault();
      applyFormat(Number(b.getAttribute('data-fmt')));
    });
  }

  /* ---------- 预览 ---------- */
  function previewHeader() {
    var title = ($('compose-title') || {}).value || '未命名文章';
    var desc = ($('compose-desc') || {}).value || '';
    var tags = String(($('compose-tags') || {}).value || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
    var h = '<h1 class="wr-pv-title">' + esc(title) + '</h1>';
    if (desc) h += '<p class="wr-pv-desc">' + esc(desc) + '</p>';
    if (tags.length) h += '<div class="wr-pv-meta">' + tags.slice(0, 8).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</div>';
    return h;
  }

  function processPreview() {
    setTimeout(function () {
      if (window.__liveRun) { try { window.__liveRun(); } catch (e) {} }
      if (window.__stackRun) { try { window.__stackRun(); } catch (e) {} }
      var old = document.getElementById('wr-pv-rich');
      if (old) old.remove();
      var s = document.createElement('script');
      s.id = 'wr-pv-rich';
      s.src = '/assets/js/article-rich.js?t=' + Date.now();
      document.head.appendChild(s);
    }, 30);
  }

  function wrPreview() {
    var modal = $('wr-pv-modal');
    var body = $('wr-pv-body');
    if (!modal || !body) return;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('wr-pv-open');
    body.innerHTML = '<div class="wr-pv-desc">正在生成预览…</div>';

    var m = mode();
    if (m === 'wiki') {
      var src = ($('wiki-source') || {}).value || '';
      import('/assets/js/wiki-parser.js').then(function (mod) {
        var d = mod.renderWiki(src, { slug: editSlug(), title: ($('compose-title') || {}).value || '' });
        body.innerHTML = previewHeader()
          + '<div class="wiki-page">'
          + (d.infobox ? '<div class="wiki-preview-infobox">' + d.infobox + '</div>' : '')
          + '<div class="wiki-body article">' + d.html + '</div></div>';
        processPreview();
      }).catch(function (e) {
        body.innerHTML = previewHeader() + '<p class="wr-pv-desc">预览失败：' + esc(e && e.message ? e.message : e) + '</p>';
      });
      return;
    }

    var html = '';
    if (m === 'rich') {
      var box = document.querySelector('#editor-container .w-e-text');
      html = box ? box.innerHTML : '';
    } else {
      var srcText = ($('compose-content') || {}).value || '';
      html = (typeof window.markdownToHtml === 'function')
        ? window.markdownToHtml(srcText)
        : srcText.split('\n').map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('');
    }
    body.innerHTML = previewHeader() + '<div class="article">' + html + '</div>';
    processPreview();
  }
  window.wrPreview = wrPreview;

  function closePreview() {
    var modal = $('wr-pv-modal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('wr-pv-open');
  }

  /* ---------- 打开 / 关闭 ---------- */
  window.wrOnOpen = function () {
    bindMdBar();
    bindTheme();
    bindRichObserver();
    refreshFormats();
    var tpl = $('wr-tpl');
    if (tpl) tpl.classList.toggle('hidden', !!editSlug());
    updateCoverPreview();
    updateDraftUI();
    updateStats();
    updateOutline();
    var btn = $('wr-publish');
    if (btn) {
      btn.textContent = editSlug() ? '保存修改' : '发布';
      btn.title = editSlug() ? '保存对这篇的修改' : '发布文章';
    }
    var d = readDraft();
    if (d && !editSlug()) {
      var t = ($('compose-title') || {}).value || '';
      var c = ($('compose-content') || {}).value || '';
      var w = ($('wiki-source') || {}).value || '';
      if (!t.trim() && !c.trim() && !w.trim()) {
        applyDraft(d);
      }
    } else if (d) {
      setStatus('saved', '有本地草稿');
    }
    setTimeout(function () {
      var ta = $('compose-content');
      var title = $('compose-title');
      if (isFocus() && document.activeElement === document.body) {
        if (title && !title.value.trim()) { try { title.focus({ preventScroll: true }); } catch (e) { title.focus(); } }
        else if (ta) { try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } }
      }
    }, 180);
  };

  window.wrOnClose = function () {
    clearTimeout(saveTimer);
    writeDraft();
    updateDraftUI();
  };

  /* ---------- 事件绑定 ---------- */
  function bindOnce() {
    if (bound) return;
    bound = true;

    bindMdBar();
    bindCover();
    bindTheme();

    var publish = $('wr-publish');
    if (publish) publish.addEventListener('click', function () {
      if (window.publishPost) window.publishPost();
    });
    bindFormats();
    var preview = $('wr-preview');
    if (preview) preview.addEventListener('click', wrPreview);

    var restore = $('wr-draft-restore');
    if (restore) restore.addEventListener('click', function () {
      var d = readDraft();
      if (d) applyDraft(d);
    });
    var clear = $('wr-draft-clear');
    if (clear) clear.addEventListener('click', function () {
      if (!readDraft()) { setStatus('', '暂无草稿'); return; }
      if (!window.confirm('清空本机保存的草稿？正文不会被删除。')) return;
      clearDraft();
      setStatus('', '草稿已清空');
    });

    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-wr-pv-close]')) closePreview();
    });

    /* 所有输入（标题 / 摘要 / 正文 / wiki / 标签）统一防抖保存 */
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.closest || !t.closest('#compose-box')) return;
      if (t.id === 'compose-cover') updateCoverPreview();
      updateStats();
      updateOutline();
      scheduleSave();
    }, true);
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.closest || !t.closest('#compose-box')) return;
      scheduleSave();
    }, true);

    /* 切模式后的刷新由 blog-compose.js 的 applyEditorMode 直接调 window.wrAfterMode，
       不再套 window.switchEditorMode（函数声明和 window 属性在部分浏览器里不是同一个绑定，
       套一层会时灵时不灵）。 */

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var modal = $('wr-pv-modal');
        if (modal && modal.classList.contains('open')) { e.preventDefault(); closePreview(); return; }
        if (isFocus()) { e.preventDefault(); if (window.closeCompose) window.closeCompose(); }
        return;
      }
      var meta = e.ctrlKey || e.metaKey;
      if (!meta) return;
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        if (writeDraft()) setStatus('saved', '草稿已保存 ' + nowTime());
        updateDraftUI();
        return;
      }
      if (mode() !== 'text') return;
      if (e.target && e.target.id && e.target.id !== 'compose-content') return;
      if (e.key === 'b' || e.key === 'B') { e.preventDefault(); applyMd('bold'); }
      else if (e.key === 'i' || e.key === 'I') { e.preventDefault(); applyMd('italic'); }
    });

    window.addEventListener('beforeunload', function () {
      if (isFocus()) writeDraft();
    });

    afterMode();
  }

  function afterMode() {
    var bar = $('md-bar');
    if (bar) bar.classList.toggle('hidden', mode() !== 'text');
    bindRichObserver();
    updateStats();
    updateOutline();
    /* 百科的 setSource / 载入编辑是在切模式之后才写进去的，晚一拍再刷新统计和目录 */
    setTimeout(function () {
      updateStats();
      updateOutline();
      if (mode() === 'wiki') scheduleSave();
    }, 500);
  }
  window.wrAfterMode = afterMode;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindOnce);
  } else {
    bindOnce();
  }
})();
