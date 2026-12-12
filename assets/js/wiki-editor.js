/* ===== 百科编辑器（2026-11-11）=====
   发帖页的第三种模式：左源码 / 右实时预览。
   · 解析器只有一份：/assets/js/wiki-parser.js（服务端也 import 同一份）。
   · 保存时提交 `<!--wiki-->\n<源码>`，文章页据此走 wikitext 渲染；老 HTML 正文不转换，
     切进百科模式会原样显示 HTML（解析器对裸 HTML 放行），改完保存即变成 wikitext。
   · 工具条只做「插入语法」，不做富文本 DOM 操作 —— 源码永远是唯一真源。 */
(function () {
  'use strict';

  var WT = null;
  var ready = null;
  var state = {
    source: '',
    lastHtml: '',
    active: false,
    previewTimer: 0,
    built: false
  };

  var $ = function (id) { return document.getElementById(id); };

  function loadParser() {
    if (WT) return Promise.resolve(WT);
    if (ready) return ready;
    ready = import('/assets/js/wiki-parser.js').then(function (m) {
      WT = m;
      return m;
    }).catch(function () {
      /* 老浏览器 / 模块被拦：退回 window 上的全局 */
      if (window.WikiText) { WT = window.WikiText; return WT; }
      throw new Error('解析器加载失败');
    });
    return ready;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function sourceEl() { return $('wiki-source'); }

  function getSelection() {
    var ta = sourceEl();
    if (!ta) return { start: 0, end: 0, text: '' };
    return { start: ta.selectionStart, end: ta.selectionEnd, text: ta.value.slice(ta.selectionStart, ta.selectionEnd) };
  }

  function replaceRange(start, end, text, selStart, selEnd) {
    var ta = sourceEl();
    if (!ta) return;
    var v = ta.value;
    ta.value = v.slice(0, start) + text + v.slice(end);
    var s = selStart == null ? start + text.length : selStart;
    var e = selEnd == null ? s : selEnd;
    ta.focus();
    ta.setSelectionRange(s, e);
    onInput();
  }

  function wrap(before, after, placeholder) {
    var sel = getSelection();
    var text = sel.text || placeholder || '';
    replaceRange(sel.start, sel.end, before + text + after, sel.start + before.length, sel.start + before.length + text.length);
  }

  function insertLine(prefix) {
    var ta = sourceEl();
    if (!ta) return;
    var sel = getSelection();
    var v = ta.value;
    var lineStart = v.lastIndexOf('\n', sel.start - 1) + 1;
    var lineEnd = v.indexOf('\n', sel.end);
    if (lineEnd < 0) lineEnd = v.length;
    var block = v.slice(lineStart, lineEnd);
    var lines = block.split('\n').map(function (l) { return prefix + l; }).join('\n');
    replaceRange(lineStart, lineEnd, lines, lineStart, lineStart + lines.length);
  }

  function promptText(title, def) {
    var v = window.prompt(title, def || '');
    return v == null ? null : v.trim();
  }

  /* ---------- 工具条 ---------- */
  var TOOLS = [
    { g: '标题' },
    { id: 'h2', label: 'H2', title: '二级标题（== 标题 ==）', run: function () { heading(2); } },
    { id: 'h3', label: 'H3', title: '三级标题（=== 标题 ===）', run: function () { heading(3); } },
    { g: '格式' },
    { id: 'bold', label: 'B', title: '粗体（Ctrl/⌘+B）', run: function () { wrap("'''", "'''", '粗体'); } },
    { id: 'italic', label: 'I', title: '斜体（Ctrl/⌘+I）', run: function () { wrap("''", "''", '斜体'); } },
    { id: 'strike', label: 'S', title: '删除线', run: function () { wrap('{{删除线|', '}}', '文字'); } },
    { id: 'hide', label: '黑幕', title: '黑幕（点击显示）', run: function () { wrap('{{黑幕|', '}}', '隐藏文字'); } },
    { id: 'ruby', label: '注音', title: '振假名 / 注音', run: ruby },
    { id: 'color', label: '颜色', title: '文字颜色', run: color },
    { g: '链接' },
    { id: 'ilink', label: '内链', title: '站内链接（[[文章:178|显示]]）', run: ilink },
    { id: 'elink', label: '外链', title: '外部链接（[https://… 显示]）', run: elink },
    { id: 'cat', label: '分类', title: '条目分类', run: category },
    { id: 'ref', label: '脚注', title: '插入 <ref> 脚注', run: function () { wrap('<ref>', '</ref>', '来源'); } },
    { id: 'reflist', label: '脚注列表', title: '插入 <references/>', run: function () { insertBlock('\n<references/>\n'); } },
    { g: '块' },
    { id: 'list', label: '列表', title: '无序列表（*）', run: function () { insertLine('* '); } },
    { id: 'table', label: '表格', title: '插入 wikitable', run: table },
    { id: 'quote', label: '引用', title: '引用块（>）', run: function () { insertLine('> '); } },
    { id: 'infobox', label: '信息栏', title: '插入信息栏模板', run: infoboxDialog },
    { id: 'navbox', label: '导航框', title: '插入导航框模板', run: navbox },
    { g: '更多' },
    { id: 'import', label: '导入', title: '从 .wiki / .txt 导入源码', run: importFile },
    { id: 'help', label: '?', title: '语法帮助', run: toggleHelp }
  ];

  function buildToolbar() {
    var bar = $('wiki-toolbar');
    if (!bar || state.built) return;
    state.built = true;
    TOOLS.forEach(function (t) {
      if (t.g) {
        var g = document.createElement('span');
        g.className = 'wiki-ed-group';
        g.textContent = t.g;
        bar.appendChild(g);
        return;
      }
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'wiki-ed-btn' + (t.id === 'bold' || t.id === 'italic' ? ' wiki-ed-strong' : '');
      b.textContent = t.label;
      b.title = t.title || t.label;
      b.addEventListener('click', function (e) { e.preventDefault(); t.run(); });
      bar.appendChild(b);
    });
  }

  function heading(level) {
    var ta = sourceEl();
    if (!ta) return;
    var sel = getSelection();
    var v = ta.value;
    var lineStart = v.lastIndexOf('\n', sel.start - 1) + 1;
    var lineEnd = v.indexOf('\n', sel.end);
    if (lineEnd < 0) lineEnd = v.length;
    var line = v.slice(lineStart, lineEnd).replace(/^=+\s*|\s*=+$/g, '').trim();
    var mark = new Array(level + 1).join('=');
    var text = mark + ' ' + (line || '标题') + ' ' + mark;
    replaceRange(lineStart, lineEnd, text, lineStart, lineStart + text.length);
  }

  function insertBlock(text) {
    var sel = getSelection();
    var ta = sourceEl();
    var v = ta.value;
    var needBefore = sel.start > 0 && v[sel.start - 1] !== '\n' ? '\n' : '';
    var needAfter = sel.end < v.length && v[sel.end] !== '\n' ? '\n' : '';
    replaceRange(sel.start, sel.end, needBefore + text + needAfter, sel.start + needBefore.length, sel.start + needBefore.length + text.length);
  }

  /* ★ 2026-11-11：站内其它插入入口（上传图片 / 视频 / 音频、拖入文件、B 站 / 网易云）
     一律走这里写进源码。以前它们写的是隐藏的 #compose-content，百科模式下看不见、发布也会丢。 */
  function insertAtCursor(text) {
    var ta = sourceEl();
    if (!ta) return false;
    var sel = getSelection();
    var v = ta.value;
    var before = v.slice(0, sel.start);
    var after = v.slice(sel.end);
    var pre = (before && !/\n$/.test(before)) ? '\n' : '';
    var post = (after && !/^\n/.test(after)) ? '\n' : '';
    var pos = before.length + pre.length + String(text).length;
    ta.value = before + pre + text + post + after;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    onInput();
    return true;
  }

  function ruby() {
    var base = promptText('注音：要注音的汉字（例：汉字）');
    if (base == null) return;
    var rt = promptText('注音：假名 / 读音（例：かんじ）');
    if (rt == null) return;
    wrap('{{ruby|' + base + '|' + rt + '}}', '', '');
  }

  function color() {
    var c = promptText('颜色（#hex 或 red / tomato）', '#eb9776');
    if (c == null) return;
    wrap('{{color|' + c + '|', '}}', '彩色文字');
  }

  function ilink() {
    var target = promptText('内链目标：\n文章:178  /  事件:香遇日  /  条目名', '文章:');
    if (target == null) return;
    var label = promptText('显示文字（留空 = 用目标名）', '');
    var inner = target + (label ? '|' + label : '');
    wrap('[[' + inner + ']]', '', '');
  }

  function elink() {
    var url = promptText('外部链接 URL（https://…）', 'https://');
    if (url == null) return;
    var label = promptText('显示文字（留空 = 显示 URL）', '');
    wrap('[' + url + (label ? ' ' + label : '') + ']', '', '');
  }

  function category() {
    var c = promptText('分类名（例：歌唱组合）');
    if (c == null) return;
    insertBlock('[[分类:' + c + ']]');
  }

  function table() {
    var t = '{| class="wikitable"\n! 列 1 !! 列 2\n|-\n| 内容 1 || 内容 2\n|-\n| 内容 3 || 内容 4\n|}\n';
    insertBlock(t);
  }

  function navbox() {
    var t = '{{导航框\n| 标题 = 主题\n| 分组1 = 分组\n| 列表1 = [[文章:1|条目]]\n}}';
    insertBlock(t);
  }

  function infoboxDialog() {
    var title = promptText('信息栏标题（通常是条目名）', ($('compose-title') && $('compose-title').value.trim()) || '');
    if (title == null) return;
    var image = promptText('图片 URL（可留空）', '');
    if (image == null) return;
    var cap = promptText('图片说明（可留空）', '');
    if (cap == null) return;
    var rows = promptText('其它字段：每行「字段 = 内容」\n例：组合本名 = Perfume\n（可留空，稍后在源码里补）', '');
    if (rows == null) return;
    var t = '{{信息栏\n| 标题 = ' + title + '\n';
    if (image) t += '| 图片 = ' + image + '\n';
    if (cap) t += '| 图片说明 = ' + cap + '\n';
    if (rows.trim()) {
      rows.split('\n').forEach(function (line) {
        var i = line.indexOf('=');
        if (i > 0) t += '| ' + line.slice(0, i).trim() + ' = ' + line.slice(i + 1).trim() + '\n';
      });
    }
    t += '}}';
    insertBlock(t);
  }

  function importFile() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.wiki,.txt,.html,.htm,text/plain';
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        setSource(String(r.result || '').replace(/^\s*<!--\s*wiki(?:text)?\s*-->\s*/i, ''));
        toast('已导入 ' + f.name);
      };
      r.readAsText(f, 'utf-8');
    });
    input.click();
  }

  function toggleHelp() {
    var help = $('wiki-help');
    if (!help) return;
    var show = help.classList.contains('hidden');
    help.classList.toggle('hidden', !show);
    if (show && !help.dataset.built) {
      help.dataset.built = '1';
      help.innerHTML = [
        '<div class="wiki-help-cols">',
        '<div><b>标题 / 段落</b><code>== 标题 ==</code><code>=== 子标题 ===</code><code>空行分段</code></div>',
        '<div><b>文字</b><code>\'\'\'粗体\'\'\' / **粗体**</code><code>\'\'斜体\'\'</code><code>{{删除线|文字}}</code><code>{{黑幕|文字}}</code></div>',
        '<div><b>链接</b><code>[[文章:178|显示]]</code><code>[[事件:香遇日]]</code><code>[https://… 外链]</code></div>',
        '<div><b>模板</b><code>{{ruby|汉字|かんじ}}</code><code>{{color|#eb9776|文字}}</code><code>{{信息栏|标题=…}}</code></div>',
        '<div><b>脚注</b><code>&lt;ref&gt;来源&lt;/ref&gt;</code><code>&lt;references/&gt;</code></div>',
        '<div><b>列表 / 表格</b><code>* 列表</code><code># 有序</code><code>{| class="wikitable" … |}</code></div>',
        '</div>',
        '<p class="wiki-help-note">源码里的裸 HTML 会原样输出；老文章切进百科模式时看到的就是 HTML 原文。</p>'
      ].join('');
    }
  }

  /* ---------- 预览 ---------- */
  function schedulePreview() {
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(paintPreview, 220);
  }

  function paintPreview() {
    var box = $('wiki-preview');
    var ta = sourceEl();
    if (!box || !ta) return;
    if (!WT) return;
    var src = ta.value;
    var slug = (new URLSearchParams(location.search).get('edit') || '').trim();
    var title = ($('compose-title') && $('compose-title').value.trim()) || '';
    var data;
    try {
      data = WT.renderWiki(src, { slug: slug, title: title });
    } catch (e) {
      box.innerHTML = '<div class="wiki-preview-error">预览出错：' + esc(e && e.message ? e.message : e) + '</div>';
      return;
    }
    var html = '';
    if (data.infobox) html += '<div class="wiki-preview-infobox">' + data.infobox + '</div>';
    html += '<div class="wiki-preview-body wiki-body article">' + data.html + '</div>';
    if (data.categories && data.categories.length) {
      html += '<div class="wiki-cats"><b>分类：</b>' + data.categories.map(function (c) {
        return '<span class="wiki-cat">' + esc(c) + '</span>';
      }).join('') + '</div>';
    }
    box.innerHTML = html || '<div class="wiki-preview-empty">在左边写点什么，这里会实时显示百科条目效果。</div>';
    var chars = src.replace(/\s/g, '').length;
    var stat = $('wiki-stat');
    if (stat) stat.textContent = chars + ' 字 · ' + data.toc.length + ' 节 · ' + data.refs.length + ' 脚注' + (data.infobox ? ' · 含信息栏' : '');
  }

  function onInput() {
    var ta = sourceEl();
    if (!ta) return;
    state.source = ta.value;
    schedulePreview();
  }

  /* ---------- 对外 ---------- */
  function enter() {
    var box = $('wiki-editor');
    var ta = sourceEl();
    var compose = $('compose-content');
    if (!box || !ta) return;
    state.active = true;
    buildToolbar();
    box.classList.remove('hidden');
    /* 已有正文：优先用 state.source（切走再切回），否则从 compose-content 拿 */
    if (state.source && compose && compose.value === state.lastHtml) {
      /* 保持 */
    } else if (compose && compose.value) {
      state.source = compose.value.replace(/^\s*<!--\s*wiki(?:text)?\s*-->\s*/i, '');
    }
    ta.value = state.source || '';
    if (!WT) {
      loadParser().then(function () { paintPreview(); onInput(); }).catch(function (e) {
        var box2 = $('wiki-preview');
        if (box2) box2.innerHTML = '<div class="wiki-preview-error">' + esc(e.message) + '</div>';
      });
    } else {
      paintPreview();
    }
    schedulePreview();
    var stat = $('wiki-stat');
    if (stat && !ta.value) stat.textContent = '0 字';
    setTimeout(function () { ta.focus(); }, 60);
    try { localStorage.setItem('wiki-mode', '1'); } catch (e) {}
  }

  function leave() {
    if (!state.active) return;
    state.active = false;
    var ta = sourceEl();
    var compose = $('compose-content');
    if (ta && compose && WT) {
      try {
        var html = WT.renderWiki(ta.value, { slug: '', title: '' }).html;
        state.lastHtml = html;
        compose.value = html;
      } catch (e) {
        compose.value = ta.value;
      }
    }
    var box = $('wiki-editor');
    if (box) box.classList.add('hidden');
  }

  function getContent() {
    var ta = sourceEl();
    var src = ta ? ta.value : state.source;
    return '<!--wiki-->\n' + String(src || '');
  }

  function getText() {
    var ta = sourceEl();
    var src = ta ? ta.value : state.source;
    return String(src || '').replace(/\{\{[^}]*\}\}/g, ' ').replace(/\[\[|\]\]/g, '').replace(/'''|''/g, '').replace(/<[^>]*>/g, ' ').replace(/[=|{}]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function setSource(src) {
    state.source = String(src || '');
    var ta = sourceEl();
    if (ta) ta.value = state.source;
    onInput();
  }

  function toast(text) {
    var el = $('wiki-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'wiki-toast';
      el.className = 'wiki-toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('on'); }, 1800);
  }

  /* ---------- 键盘 ---------- */
  document.addEventListener('keydown', function (e) {
    if (!state.active) return;
    /* ★ Ctrl+B / Ctrl+I 只在光标真的在源码框里时才抢；
       否则在标题、摘要、标签里按 Ctrl+B 会把粗体标记插到正文里（浏览器书签也被吞掉）。
       Ctrl+S 仍然全局生效 —— 那是「保存本条」，在哪一栏按都合理。 */
    var ta = sourceEl();
    var inSource = !!(ta && document.activeElement === ta);
    var meta = e.ctrlKey || e.metaKey;
    if (inSource && meta && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); wrap("'''", "'''", '粗体'); }
    else if (inSource && meta && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); wrap("''", "''", '斜体'); }
    else if (meta && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      if (typeof window.publishPost === 'function') window.publishPost();
    }
  });

  function init() {
    var ta = sourceEl();
    if (!ta) return;
    ta.addEventListener('input', onInput);
    ta.addEventListener('paste', function () { setTimeout(onInput, 0); });
    var full = $('wiki-full-btn');
    if (full) full.addEventListener('click', function () {
      var box = $('wiki-editor');
      box.classList.toggle('wiki-full');
      full.textContent = box.classList.contains('wiki-full') ? '退出全屏' : '全屏';
    });
    var help = $('wiki-help-btn');
    if (help) help.addEventListener('click', toggleHelp);
    /* 解析器等第一次进百科模式再加载（不然每个博客页都多一个 30KB 请求） */
    /* 从 ?edit= 进来且网址带 wiki=1：等发帖框展开后自动切模式 */
    var qs = new URLSearchParams(location.search);
    if (qs.get('wiki') === '1') {
      setTimeout(function () {
        if (typeof window.openCompose === 'function') window.openCompose();
        if (typeof window.switchEditorMode === 'function') window.switchEditorMode('wiki', true);
        var sec = qs.get('section');
        if (sec && ta) {
          var idx = ta.value.indexOf(sec.replace(/_/g, ' '));
          if (idx > 0) {
            ta.focus();
            ta.setSelectionRange(idx, idx + sec.length);
            ta.scrollTop = Math.max(0, ta.value.slice(0, idx).split('\n').length * 20 - 80);
          }
        }
      }, 360);
    }
  }

  window.WikiEditor = {
    enter: enter,
    leave: leave,
    getContent: getContent,
    getText: getText,
    setSource: setSource,
    insertAtCursor: insertAtCursor,
    preview: paintPreview,
    isActive: function () { return state.active; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
