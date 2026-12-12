/* ===== 发帖 / 编辑 ===== */
var editorObj = null;
var _editorMode = 'text';
var _wangPromise = null;
var _richLoading = false;
var _pendingRichHtml = null;

/* wangEditor 压缩后 260KB：不再放在 <head> 里堵首屏，第一次切「富文本」时才加载。
   脚本已自托管在站内（assets/vendor），不依赖 unpkg 的跨境速度。 */
function ensureWangEditor() {
  if (window.wangEditor) return Promise.resolve();
  if (_wangPromise) return _wangPromise;
  _wangPromise = new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = '/assets/vendor/wangEditor.min.js?v=20261114a';
    s.async = true;
    s.onload = function () { resolve(); };
    s.onerror = function () {
      _wangPromise = null;
      reject(new Error('富文本编辑器加载失败'));
    };
    document.head.appendChild(s);
  });
  return _wangPromise;
}

/* 载入编辑 / 恢复草稿时富文本库可能还在路上：先把 HTML 存起来，
   编辑器创建完成后再灌进去，避免「切到富文本正文变空」。 */
function setRichHtml(html) {
  _pendingRichHtml = String(html == null ? '' : html);
  if (editorObj) {
    try { editorObj.txt.html(_pendingRichHtml); } catch (e) {}
  }
}
window.wrSetRichHtml = setRichHtml;

/* 鼠标移到「富文本」/ 手机按下时先起跑；点下去通常已经下完，不会先看到「加载中」。 */
(function bindRichPreload() {
  function bind() {
    var b = document.getElementById('editor-mode-rich');
    if (!b || b.__wrRichPreload) return;
    b.__wrRichPreload = true;
    ['mouseenter', 'focus', 'touchstart'].forEach(function (evt) {
      b.addEventListener(evt, function () { ensureWangEditor().catch(function () {}); }, { passive: true });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();

function openCompose() {
  var b = document.getElementById('compose-box');
  if (!b) return;
  /* 写作台：默认进整屏专注模式（知乎 / B站创作中心那种），收起后仍回到内联卡片 */
  var card = document.querySelector('.cb-card');
  if (card) card.classList.add('wr-focus');
  document.body.classList.add('wr-focus');
  b.classList.remove('compose-collapse');
  b.classList.add('compose-open');
  if (window.wrOnOpen) window.wrOnOpen();
  setTimeout(function () {
    if (document.activeElement && document.activeElement !== document.body) return;
    var ta = document.getElementById('compose-content');
    if (ta) ta.focus();
  }, 220);
}

function closeCompose() {
  var b = document.getElementById('compose-box');
  if (!b) return;
  if (window.wrOnClose) window.wrOnClose();
  var card = document.querySelector('.cb-card');
  if (card) card.classList.remove('wr-focus');
  document.body.classList.remove('wr-focus');
  b.classList.remove('compose-open');
  b.classList.add('compose-collapse');
}

function toggleMore() {
  var m = document.getElementById('cb-more');
  if (m) m.classList.toggle('open');
}

function switchEditorMode(mode, instant) {
  var wrap = document.querySelector('.cb-editorwrap');
  if (instant || !wrap) { applyEditorMode(mode); return; }
  if (wrap._busy) return;
  wrap._busy = true;
  wrap.classList.add('swap');
  clearTimeout(wrap._t);
  wrap._t = setTimeout(function () {
    applyEditorMode(mode);
    wrap.classList.remove('swap');
    wrap._busy = false;
  }, 170);
}

function applyEditorMode(mode) {
  var ta = document.getElementById('compose-content');
  var box = document.getElementById('editor-container');
  var btnT = document.getElementById('editor-mode-text');
  var btnR = document.getElementById('editor-mode-rich');
  var btnW = document.getElementById('editor-mode-wiki');
  var wikiBox = document.getElementById('wiki-editor');
  if (!ta || !box || !btnT || !btnR) return;

  /* ★ 离开百科模式：先把源码渲染成 HTML 回填 compose-content（再切文本 / 富文本都不会丢） */
  if (_editorMode === 'wiki' && mode !== 'wiki' && window.WikiEditor) {
    window.WikiEditor.leave();
  }

  if (_editorMode === 'rich' && editorObj && mode !== 'rich') {
    ta.value = (mode === 'wiki') ? editorObj.txt.html() : htmlToMarkdown(editorObj.txt.html());
  }

  _editorMode = mode;

  if (mode === 'rich') {
    ta.classList.add('hidden');
    box.classList.remove('hidden');
    if (wikiBox) wikiBox.classList.add('hidden');
    btnR.classList.add('on');
    btnT.classList.remove('on');
    if (btnW) btnW.classList.remove('on');
    if (!editorObj && !window.wangEditor) {
      box.innerHTML = '<div class="wr-ed-loading">富文本编辑器加载中…<small>首次使用才加载，之后会走浏览器缓存</small></div>';
      if (!_richLoading) {
        _richLoading = true;
        ensureWangEditor().then(function () {
          _richLoading = false;
          if (_editorMode !== 'rich') return;
          box.innerHTML = '';
          applyEditorMode('rich');
        }).catch(function (e) {
          _richLoading = false;
          box.innerHTML = '<div class="wr-ed-loading">富文本编辑器加载失败<small>检查网络后重新点「富文本」，或先用「文本」模式</small></div>';
          if (window.composeErr) window.composeErr((e && e.message) || '富文本编辑器加载失败');
        });
      }
      return;
    }
    if (!editorObj && window.wangEditor) {
      box.innerHTML = '';
      editorObj = new window.wangEditor(box);
      editorObj.config.placeholder = '写下你的文章...';
      editorObj.config.customUpload = function (files, insert) {
        if (!files || !files[0]) return;
        var fd = new FormData();
        fd.append('file', files[0]);
        fetch('/api/upload', { method: 'POST', body: fd })
          .then(function (r) { return r.json(); })
          .then(function (d) { if (d.ok) insert(d.url, '', ''); });
      };
      editorObj.create();
      bindM163Paste();
    }
    if (editorObj && _pendingRichHtml != null) {
      var pending = _pendingRichHtml;
      _pendingRichHtml = null;
      try { editorObj.txt.html(pending); } catch (e) {}
    } else if (editorObj && ta.value && ta.value.trim()) {
      /* 从百科模式切过来时 ta.value 已经是 HTML，别再走 markdown 转义 */
      var looksHtml = /<(p|h[1-6]|div|table|ul|ol|blockquote|figure)\b/i.test(ta.value);
      editorObj.txt.html(looksHtml ? ta.value : markdownToHtml(ta.value));
    }
  } else if (mode === 'wiki') {
    ta.classList.add('hidden');
    box.classList.add('hidden');
    if (wikiBox) wikiBox.classList.remove('hidden');
    btnT.classList.remove('on');
    btnR.classList.remove('on');
    if (btnW) btnW.classList.add('on');
    if (window.WikiEditor) window.WikiEditor.enter();
  } else {
    box.classList.add('hidden');
    if (wikiBox) wikiBox.classList.add('hidden');
    ta.classList.remove('hidden');
    btnT.classList.add('on');
    btnR.classList.remove('on');
    if (btnW) btnW.classList.remove('on');
  }

  /* 写作台：切完模式刷新 Markdown 工具条 / 字数 / 目录（write-mode.js 挂了钩子才跑） */
  if (window.wrAfterMode) setTimeout(window.wrAfterMode, mode === 'rich' ? 60 : 0);
}

/* ===== 富文本粘贴拦截 =====
   ★ wangEditor 会把 <iframe> 过滤掉，而网易云官方的「嵌入代码」正好就是一段 iframe。
     剪贴板里只要出现 music.163.com，就在粘贴那一刻拦下来，转成「网易云: ID」文本语法；
     发布时 markdown/html 转换会把它变成真正的播放器条。其它内容一律放行，不干扰正常粘贴。 */
function bindM163Paste() {
  var box = document.querySelector('#editor-container .w-e-text');
  if (!box || box._m163Paste) return;
  box._m163Paste = true;
  box.addEventListener('paste', function (e) {
    var dt = e.clipboardData;
    if (!dt) return;
    var txt = '', html = '';
    try {
      txt = dt.getData('text/plain') || '';
      html = dt.getData('text/html') || '';
    } catch (err) {}
    if (!/music\.163\.com/i.test(txt + html)) return;
    var line = window.m163Line ? window.m163Line(txt.trim() || html, true) : '';
    if (!line) return;
    e.preventDefault();
    e.stopPropagation();
    if (window.insBlock) window.insBlock(line);
  }, true);
}

/* ★ 统一走这里发 /blog 请求：后端回 needAck（命中敏感词）时先弹「三思而行」，
   用户点「仍要发布」才带 ack=1 重发；取消就停下，不会留下通报记录。 */
function postBlog(payload, ack, onDone) {
  if (ack) payload.ack = '1';
  fetch('/api/blog', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).then(readJson).then(function (d) {
    if (d && d.needAck) {
      var ask = window.modWarn ? window.modWarn(d.hits, { kind: 'post' }) : Promise.resolve(false);
      ask.then(function (ok) {
        if (ok) postBlog(payload, true, onDone);
        else composeErr('已取消发布，改完再发', '#f59e0b');
      });
      return;
    }
    onDone(d);
  }).catch(function (e) { pubFail(netErrText(e)); });
}

function publishPost() {
  var err = document.getElementById('compose-err');
  if (!err) return;
  err.textContent = '';
  var editing = new URLSearchParams(window.location.search).get('edit') || '';
  function v(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  var content = (_editorMode === 'wiki' && window.WikiEditor)
    ? window.WikiEditor.getContent()
    : (_editorMode === 'rich' && editorObj) ? editorObj.txt.html() : markdownToHtml(v('compose-content'));
  var payload = {
    title: v('compose-title').trim(),
    slug: v('compose-slug').trim(),
    desc: v('compose-desc').trim(),
    tags: v('compose-tags').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean),
    content: content,
    author: v('compose-author').trim(),
    cover: v('compose-cover').trim(),
    hp: v('compose-hp'),
    loadTime: LOAD_TIME
  };

  /* 标题 / 正文为空：直接拦下不发请求，免得后端 400 之后还要猜是哪一步 */
  if (!payload.title) { composeErr('标题不能为空，已拦下，没有发出请求'); return; }
  var contentText = (_editorMode === 'wiki' && window.WikiEditor)
    ? window.WikiEditor.getText()
    : (_editorMode === 'rich' && editorObj)
      ? String(editorObj.txt.html() || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim()
      : v('compose-content').trim();
  if (!contentText) { composeErr('正文不能为空，已拦下，没有发出请求'); return; }

  /* 摘要 / Slug / 投稿者 / 标签为空：弹一次确认，点确定照样发（编辑时 slug 由 URL 决定，不参与判断） */
  var missing = [];
  if (!payload.desc) missing.push('摘要');
  if (!editing && !payload.slug) missing.push('Slug');
  if (!payload.author) missing.push('投稿者');
  if (!payload.tags.length) missing.push('标签');
  if (missing.length && !window.confirm('这些是空的：' + missing.join('、') + '\n仍要继续吗？')) {
    composeErr('已取消发布（' + missing.join('、') + '为空）');
    return;
  }

  if (editing) {
    payload.action = 'edit';
    payload.slug = editing;
    payload.content = content;
    /* ★ 走 postBlog（命中敏感词要走 ack 确认）—— 原来是裸 fetch，见函数开头注释 */
    postBlog(payload, false, function (d) {
      var bad = reportFailText(d);
      if (!d.ok || bad) {
        pubFail([d.error || '后端返回 ok=false 但没给错误信息', bad].filter(Boolean).join(' ｜ '), '保存失败');
        return;
      }
      clearPubErr();
      if (window.wrClearDraft) window.wrClearDraft();
      composeErr('保存成功', '#16a34a');
      setTimeout(function () { window.location.href = '/blog/' + encodeURIComponent(editing); }, 800);
    });
    return;
  }
  postBlog(payload, false, function (d) {
    /* report.kv / report.d1 以 FAIL 开头的项，原文必须让用户看见 */
    var bad = reportFailText(d);
    if (!d.ok || bad) {
      var parts = [];
      if (!d.ok) parts.push(d.error || '后端返回 ok=false 但没给错误信息');
      /* 这种情况 Notion 页面已经建出来了，带上 slug 才好收拾 */
      if (bad) parts.push('文章已建号但存储写入失败' + (d.slug ? '（slug: ' + d.slug + '）' : '') + ' · ' + bad);
      pubFail(parts.join(' ｜ '));
      return;
    }
    clearPubErr();
    if (window.wrClearDraft) window.wrClearDraft();
    composeErr('发布成功' + (d.location ? '（发布自 ' + d.location + '）' : ''), '#16a34a');
    setTimeout(function () { location.reload(); }, 800);
  });
}

function clearBlocks(slug, done) {
  function loop() {
    fetch('/api/blog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'clearblocks', slug: slug }) })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d.ok && d.more) { loop(); } else { done(); } })
      .catch(function () { done(); });
  }
  loop();
}

function uploadMedia(type) {
  var fileInput = type === 'img' ? document.getElementById('compose-img-file') : (type === 'video' ? document.getElementById('compose-video-file') : document.getElementById('compose-audio-file'));
  var err = document.getElementById('compose-err');
  var ta = document.getElementById('compose-content');
  /* 「插入」面板里的「影片当MV」按钮会先把标志置上；这里读一次就清，避免影响下一次普通上传 */
  var asMv = (type === 'video' && !!window.__cbiVideoMv);
  window.__cbiVideoMv = false;
  if (!fileInput || !err || !ta || !fileInput.files || !fileInput.files.length) return;
  var files = Array.prototype.slice.call(fileInput.files);
  var prefix = type === 'img' ? 'i:' : (type === 'video' ? 'v:' : 'a:');
  var suffix = asMv ? ' #mv' : '';
  err.textContent = '上传中... ' + files.length + ' 个文件';
  err.style.color = '#f59e0b';
  var done = 0;
  var total = files.length;
  /* ★ 必须自己记成功 / 失败数：以前 finally 里无条件写「上传完成」，
     于是「429 上传太频繁」时下面还是绿色的「上传完成，已插入正文」，
     两句话互相打架、用户不知道到底传上没有（多选图片时尤其常见）。 */
  var okCount = 0, failCount = 0, lastErr = '';
  files.forEach(function (file) {
    var fd = new FormData();
    fd.append('file', file);
    fetch('/api/upload', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok) {
          okCount++;
          if (_editorMode === 'rich' && editorObj) {
            var tag = type === 'img' ? '<img src="' + d.url + '" style="max-width:100%">'
                    : (type === 'video'
                        ? '<figure' + (asMv ? ' data-mv="1"' : '') + '><video src="' + d.url + '" controls style="max-width:100%"></video></figure>'
                        : '<audio src="' + d.url + '" controls preload="metadata" style="width:100%"></audio>');
            editorObj.txt.html(editorObj.txt.html() + tag);
          } else if (_editorMode === 'wiki' && window.insBlock) {
            /* ★ 百科模式：写进 wikitext 源码（i: / v: / a: 由 wiki-parser 渲染成媒体块） */
            window.insBlock(prefix + d.url + suffix);
          } else {
            ta.value = ta.value ? ta.value + '\n' + prefix + d.url + suffix : prefix + d.url + suffix;
          }
        } else {
          failCount++;
          lastErr = (d && d.error) || '上传失败';
        }
      })
      .catch(function () { failCount++; lastErr = '网络错误，请检查网络后重试'; })
      .finally(function () {
        done++;
        /* 还没传完：只报进度（失败数也带上），别让中间的失败被后续成功的请求冲掉 */
        if (done < total) {
          err.textContent = '上传中… ' + done + '/' + total + (failCount ? '（失败 ' + failCount + '）' : '');
          err.style.color = '#f59e0b';
          return;
        }
        fileInput.value = '';
        if (!failCount) {
          err.textContent = '上传完成，已插入正文';
          err.style.color = '#16a34a';
        } else if (!okCount) {
          err.textContent = lastErr;
          err.style.color = '#ef4444';
        } else {
          err.textContent = '已上传 ' + okCount + ' 个，失败 ' + failCount + ' 个：' + lastErr;
          err.style.color = '#f59e0b';
        }
      });
  });
}

/* 画板：导出 PNG → 上传 → 插进正文（文本模式插「i:URL」，富文本模式插 <img>，和上传图片一致） */
function openComposeDrawPad() {
  var err = document.getElementById('compose-err');
  if (!window.openDrawPad) {
    if (err) { err.textContent = '画板脚本没加载上，刷新页面再试'; err.style.color = '#ef4444'; }
    return;
  }
  window.openDrawPad({
    title: '画板',
    onDone: function (blob, ext) {
      var fd = new FormData();
      fd.append('file', blob, 'doodle.' + (ext || 'png'));   /* 扩展名跟着画板导出的真实格式走 */
      if (err) { err.textContent = '画板图片上传中…'; err.style.color = '#f59e0b'; }
      return fetch('/api/upload', { method: 'POST', body: fd })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.ok) throw new Error((d && d.error) || '上传失败');
          if (_editorMode === 'rich' && editorObj) {
            editorObj.txt.html(editorObj.txt.html() + '<img src="' + d.url + '" style="max-width:100%">');
          } else {
            var ta = document.getElementById('compose-content');
            if (ta) ta.value = ta.value ? ta.value + '\ni:' + d.url : 'i:' + d.url;
          }
          if (err) { err.textContent = '画板图片已插入正文'; err.style.color = '#16a34a'; }
        });
    }
  });
}

/* ===== 实况组件折回文本 =====
   ★ 文章页渲染好的实况图是 <figure class="lp"> + <img> + <video> + LIVE/悬停提示。
     用户把它复制进编辑器时，wangEditor 会拆成「图 + 视频 + LIVE + 悬停播放实况」，一保存就散架。
     载入编辑前先把完整的 figure.lp 折回一行 `l: 图片 | 视频`，编辑器里始终保持结构。 */
function foldLiveHtml(html) {
  if (!html || !/(?:class=["'][^"']*\blp\b|lp-tag|lp-hint|LIVE|播放实况)/i.test(html)) return html;
  var NOISE = /^(?:LIVE)?(?:长按|悬停|点击|轻点|按下)?播放实况$|^LIVE$/i;
  function noise(el) {
    var t = String(el.textContent || '').replace(/\s+/g, '');
    return !!t && NOISE.test(t);
  }
  /* 已经被 wangEditor 拆平的 live：<p><img></p><p><video></video></p><p>LIVE</p><p>悬停播放实况</p>
     → 一行 l: 图片 | 视频（中间的视频块与提示块一起删掉） */
  function foldFlat(root) {
    var kids = Array.prototype.slice.call(root.children), changed = false;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (!k.parentNode || !/^(P|DIV|FIGURE)$/.test(k.tagName)) continue;
      var im = k.querySelector('img');
      if (!im || k.querySelector('video') || String(k.textContent || '').trim()) continue;
      var j = i + 1, count = 0, vd = null;
      for (; j < kids.length && j <= i + 4; j++) {
        var b = kids[j];
        if (!b.parentNode) continue;
        var v = b.querySelector('video');
        if (v && !String(b.textContent || '').trim()) { vd = v; break; }
        if (noise(b)) { count++; continue; }
        break;
      }
      if (!vd) continue;
      var end = j;
      for (var q = j + 1; q < kids.length && q <= j + 3; q++) {
        if (noise(kids[q])) { count++; end = q; } else break;
      }
      if (!count) continue;
      var iu = String(im.getAttribute('src') || '').trim();
      var vu = String(vd.getAttribute('src') || '').trim();
      if (!iu || !vu) continue;
      var p = document.createElement('p');
      p.textContent = 'l: ' + iu + ' | ' + vu;
      root.replaceChild(p, k);
      for (var m = i + 1; m <= end; m++) if (kids[m].parentNode) kids[m].parentNode.removeChild(kids[m]);
      changed = true;
    }
    return changed;
  }
  try {
    var d = document.createElement('div');
    d.innerHTML = html;
    var changed = foldFlat(d);
    var figs = d.querySelectorAll('figure.lp, .lp');
    Array.prototype.forEach.call(figs, function (f) {
      var im = f.querySelector('img'), vd = f.querySelector('video');
      var iu = im && String(im.getAttribute('src') || '').trim();
      var vu = vd && String(vd.getAttribute('src') || '').trim();
      if (!iu || !vu) return;
      var p = document.createElement('p');
      p.textContent = 'l: ' + iu + ' | ' + vu;
      if (f.parentNode) { f.parentNode.replaceChild(p, f); changed = true; }
    });
    return changed ? d.innerHTML : html;
  } catch (e) { return html; }
}

function loadEdit() {
  if (!EDIT_SLUG) return;
  fetch('/api/blog?slug=' + encodeURIComponent(EDIT_SLUG))
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d.ok && d.post) {
        document.getElementById('compose-title').value = d.post.title || '';
        document.getElementById('compose-author').value = d.post.author || '';
        document.getElementById('compose-desc').value = d.post.desc || '';
        document.getElementById('compose-tags').value = (d.post.tags || []).join(', ');
        var coverEl = document.getElementById('compose-cover');
        if (coverEl) coverEl.value = d.post.cover || '';
        var rawContent = String(d.post.content || '');
        var isWiki = /^\s*<!--\s*wiki/i.test(rawContent);
        /* ★ 2026-11-12：原位编辑过之后 content 是渲染后的 HTML，wikitext 镜像在 KV 里。
           源码视图优先给镜像 —— 不然「编辑本页」会看到一坨 HTML。
           如果 content 本身就是 wikitext（源码编辑器存的），以 content 为准，镜像已经删了。 */
        var wtMirror = String(d.post.wikitext || '');
        if (!isWiki && /^\s*<!--\s*wiki/i.test(wtMirror)) { rawContent = wtMirror; isWiki = true; }
        var forceWiki = new URLSearchParams(location.search).get('wiki') === '1';
        var c = isWiki ? rawContent : foldLiveHtml(rawContent);
        var isHtml = !isWiki && /<[a-z][^>]*>/i.test(c);
        document.getElementById('compose-content').value = (isHtml && !forceWiki) ? '' : c;
        var errEl = document.getElementById('compose-err');
        var keep = String(errEl.textContent || '').trim();   /* 可能已经回显了上次的失败信息，别覆盖掉 */
        errEl.textContent = '正在编辑：' + EDIT_SLUG + (keep ? ' ｜ ' + keep : '');
        errEl.style.color = keep ? '#ef4444' : '#2563eb';
        restorePubErr();   /* 上次的发布失败信息接在后面，别被「正在编辑」盖掉 */
        openCompose();
        var mo = document.getElementById('cb-more');
        if (mo) mo.classList.add('open');
        if (isWiki || forceWiki) {
          switchEditorMode('wiki', true);
          if (window.WikiEditor) window.WikiEditor.setSource(c);
        } else if (isHtml) {
          setRichHtml(c);                 /* 编辑器还没加载好也不会丢正文 */
          switchEditorMode('rich', true);
        }
      }
    });
}

window.toggleMore = toggleMore;
window.switchEditorMode = switchEditorMode;
window.openCompose = openCompose;
window.closeCompose = closeCompose;
window.publishPost = publishPost;
window.openComposeDrawPad = openComposeDrawPad;
window.uploadMedia = uploadMedia;

/* ===== 发布失败信息：写进 localStorage，刷新页面之后仍然能看到 ===== */
var PUB_ERR_KEY = 'blog-pub-err';
var _pubErrShown = false;

/* 写发帖框里的提示区（id=compose-err）；不传颜色就是红的，代表失败 */
function composeErr(msg, color) {
  var err = document.getElementById('compose-err');
  if (!err) return;
  err.textContent = msg;
  err.style.color = color || '#ef4444';
}

function savePubErr(msg) {
  try { localStorage.setItem(PUB_ERR_KEY, JSON.stringify({ msg: String(msg), ts: Date.now() })); } catch (e) {}
}

function clearPubErr() {
  try { localStorage.removeItem(PUB_ERR_KEY); } catch (e) {}
}

function loadPubErr() {
  var raw = null;
  try { raw = localStorage.getItem(PUB_ERR_KEY); } catch (e) { return null; }
  if (!raw) return null;
  try {
    var o = JSON.parse(raw);
    if (o && o.msg) return o;
  } catch (e) {}
  clearPubErr();
  return null;
}

/* 发布 / 保存失败：先写界面，再写 localStorage，返回写进界面的那一整句 */
function pubFail(msg, head) {
  var full = (head || '发布失败') + '：' + (msg || '未知错误');
  composeErr(full);
  savePubErr(full);
  return full;
}

/* 刷新（或重新进页面）后把上次的失败信息回显出来，并展开发帖框 */
function restorePubErr() {
  if (_pubErrShown) return;
  var o = loadPubErr();
  if (!o) return;
  var err = document.getElementById('compose-err');
  if (!err) return;
  _pubErrShown = true;
  var when = '';
  try { when = new Date(o.ts).toLocaleString(); } catch (e) {}
  var old = String(err.textContent || '').trim();
  err.textContent = (old ? old + ' ｜ ' : '') + o.msg + (when ? '（记录于 ' + when + '）' : '');
  err.style.color = '#ef4444';
  openCompose();
}

/* 后端 report（kv / d1 …）里以 FAIL 开头的项，原样拼成一句给用户看 */
function reportFailText(d) {
  if (!d || !d.report) return '';
  var bad = [];
  for (var k in d.report) {
    if (Object.prototype.hasOwnProperty.call(d.report, k) && String(d.report[k]).indexOf('FAIL') === 0) {
      bad.push(k + ': ' + d.report[k]);
    }
  }
  return bad.join(' ｜ ');
}

/* 统一读响应：非 2xx / 不是 JSON（502、504 的错误页等）也算失败，尽量把后端的话带出来 */
function readJson(r) {
  return r.text().then(function (txt) {
    var d = null;
    try { d = JSON.parse(txt); } catch (e) {}
    if (!r.ok) {
      throw new Error('HTTP ' + r.status + (r.statusText ? ' ' + r.statusText : '')
        + (d && d.error ? ' · ' + d.error : (txt ? ' · ' + txt.slice(0, 200) : '')));
    }
    if (!d) throw new Error('后端没有返回 JSON：' + (txt ? txt.slice(0, 200) : '(空响应)'));
    return d;
  });
}

/* 断网 / 超时 / 被浏览器拦下时 fetch 给的是英文短句，翻成人话 */
function netErrText(e) {
  var m = (e && e.message) ? String(e.message) : '';
  if (!m) m = '没有响应';
  var low = m.toLowerCase();
  if (low.indexOf('failed to fetch') > -1 || low.indexOf('load failed') > -1 || low.indexOf('networkerror') > -1) {
    m = '请求没能完成（Failed to fetch）：先看网络是不是断了；网络正常的话，可能是超时或后端没响应 [' + m + ']';
  }
  var ts = '';
  try { ts = new Date().toLocaleString(); } catch (e2) {}
  return m + (ts ? '（' + ts + '）' : '');
}

/* loadEdit 是异步的，所以两边都叫一次 restorePubErr，先落地的那次生效 */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', function () { setTimeout(restorePubErr, 600); });
} else {
  setTimeout(restorePubErr, 600);
}
