/* ===== article-rich.js —— 文章里的公式 / 流程图 / 表格 =====
   语法：
     行内公式   $E = mc^2$
     块公式     $$...$$          或   公式: \frac{a}{b}
     流程图     mermaid: graph TD; A-->B; B-->C
     表格       csv: https://你的站/data.csv
     Excel      xlsx: https://你的站/data.xlsx
     多行写法   放在 <pre> 里，第一行写 mermaid: / csv: / xlsx:
   只在文章页生效 */
(function () {
  'use strict';
  var ARTICLE = document.querySelector('.article');
  if (!ARTICLE) return;

  var LIB = '/api/lib/';
  var KATEX = '0.16.11';
  var MERMAID = '11.4.1';
  var XLSX = '0.18.5';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function loadCss(href, id) {
    if (document.getElementById(id)) return;
    var l = document.createElement('link');
    l.id = id; l.rel = 'stylesheet'; l.href = href;
    document.head.appendChild(l);
  }
  function loadJs(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = function () { rej(new Error('加载失败')); };
      document.head.appendChild(s);
    });
  }
  function safeUrl(u) {
    u = String(u || '').trim().replace(/[\r\n\t]/g, '');
    return /^https?:\/\//.test(u) || u.charAt(0) === '/' ? u : '';
  }
  function blocks() {
    var out = [];
    ARTICLE.querySelectorAll('p, div, pre').forEach(function (el) {
      if (el.closest('.embed, .rich-done, .lb, .readable, .katex, .mermaid-host')) return;
      out.push(el);
    });
    return out;
  }
  /* 只跳过"含块级子元素"的容器；行内元素和 tts.js 注入的朗读按钮不算 */
  function hasBlockChild(el) {
    for (var k = 0; k < el.children.length; k++) {
      if (/^(DIV|P|UL|OL|TABLE|FIGURE|PRE|SECTION|ARTICLE|BLOCKQUOTE|H[1-6])$/.test(el.children[k].tagName)) return true;
    }
    return false;
  }
  /* ============ 样式 ============ */
  if (!document.getElementById('rich-css')) {
  var css = document.createElement('style');
  css.id = 'rich-css';
  css.textContent =
    '.rich-done{margin:1.7rem 0;animation:richIn .42s cubic-bezier(.22,1,.36,1) both}'
  + '@keyframes richIn{from{opacity:0;transform:translateY(9px)}to{opacity:1;transform:none}}'
  + '.rich-cap{font-size:11px;color:#9ca3af;font-family:ui-monospace,monospace;margin-top:8px;letter-spacing:.02em}'
  + '.rich-err{font-size:12.5px;color:#ef4444;background:rgba(239,68,68,.07);border:1px solid rgba(239,68,68,.2);'
  +   'border-radius:10px;padding:10px 13px;font-family:ui-monospace,monospace;line-height:1.7}'
  + '.rich-load{display:flex;align-items:center;gap:9px;font-size:12px;color:#9ca3af;'
  +   'font-family:ui-monospace,monospace;padding:14px 0}'
    /* 表格 */
  + '.rich-table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:12px}'
  + '.rich-table{width:100%;border-collapse:collapse;font-size:13.5px;line-height:1.7}'
  + '.rich-table th{text-align:left;font-weight:700;color:#111827;padding:10px 14px;'
  +   'border-bottom:1px solid #e5e7eb;background:rgba(0,0,0,.028);white-space:nowrap}'
  + '.dark .rich-table th{color:#f3f4f6;border-bottom-color:#2a2a2a;background:rgba(255,255,255,.04)}'
  + '.rich-table td{padding:10px 14px;border-bottom:1px solid #f1f3f5;color:#374151;vertical-align:top}'
  + '.dark .rich-table td{color:#cbd5e1;border-bottom-color:#1f1f1f}'
  + '.rich-table tbody tr:last-child td{border-bottom:0}'
  + '.rich-table tbody tr{transition:background .18s cubic-bezier(.22,1,.36,1)}'
  + '.rich-table tbody tr:hover{background:rgba(59,130,246,.045)}'
  + '.dark .rich-table tbody tr:hover{background:rgba(59,130,246,.08)}'
  + '.rich-table td:first-child,.rich-table th:first-child{padding-left:16px}'
    /* 公式 */
  + '.mo-tex-block{text-align:center;overflow-x:auto;overflow-y:hidden;padding:4px 0}'
  + '.katex{font-size:1.02em}'
  + '.dark .katex{color:#e5e7eb}'
  + '.katex-display{margin:0}'
    /* Mermaid */
  + '.mermaid-host{display:flex;justify-content:center;width:100%;overflow-x:auto}'
  + '.mermaid-host svg{max-width:100%;height:auto}'
  + '.article pre{border-radius:12px!important;overflow-x:auto!important;'
  +   'font-size:13px!important;line-height:1.75!important;position:relative}'
  + '.article pre code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace!important;'
  +   'background:none!important;padding:0!important}'
  + '.article pre code.hljs{padding:16px 18px!important;border-radius:12px!important}'
  + '.dark .article pre code.hljs{background:#0d1117!important}' 
  + '@media(max-width:700px){.rich-table{font-size:12.5px}.rich-table th,.rich-table td{padding:8px 11px}}';
  document.head.appendChild(css);
  }

  /* ============ 1. Mermaid ============ */
  function findMermaid() {
    var out = [];
    blocks().forEach(function (el) {
      if (el.tagName === 'PRE') {
        var lines = String(el.textContent || '').split('\n');
        if (/^mermaid[:：]?\s*$/.test((lines[0] || '').trim())) {
          out.push({ el: el, code: lines.slice(1).join('\n') });
        }
        return;
      }
      if (hasBlockChild(el)) return;
      var t = (el.textContent || '').trim();
      var m = t.match(/^mermaid[:：]\s*([\s\S]+)$/);
      if (m) out.push({ el: el, code: m[1].replace(/;\s*/g, '\n') });
    });
    return out;
  }

  var mermaidItems = [];
  function renderMermaid() {
    if (!mermaidItems.length) return;
    loadJs(LIB + 'mermaid@' + MERMAID + '/dist/mermaid.min.js').then(function () {
      if (!window.mermaid) return;
      var dark = document.documentElement.classList.contains('dark');
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: dark ? 'dark' : 'default',
        fontFamily: 'inherit',
        flowchart: { curve: 'basis', htmlLabels: false }
      });
      mermaidItems.forEach(function (it, i) {
        var host = document.createElement('div');
        host.className = 'rich-done mermaid-host';
        it.el.parentNode.insertBefore(host, it.el);
        it.el.style.display = 'none';
        it._host = host;
        drawOne(it, i);
      });
    }).catch(function () {
      mermaidItems.forEach(function (it) { showErr(it.el, 'Mermaid 库加载失败'); });
    });
  }
  function drawOne(it, i) {
    if (!window.mermaid || !it._host) return;
    window.mermaid.render('mmd' + Date.now() + i, it.code).then(function (r) {
      it._host.innerHTML = r.svg;
    }).catch(function (e) {
      it._host.innerHTML = '<div class="rich-err">Mermaid 语法有误：' + esc((e && e.message) || '') + '</div>';
    });
  }

  /* ============ 2. CSV / Excel ============ */
  function parseCsv(text) {
    var d = detectDelim(text);
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') { q = true; }
      else if (c === d) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') { cur += c; }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }
  function detectDelim(text) {
    var head = text.split('\n').slice(0, 4).join('\n');
    var best = ',', max = -1;
    [',', '\t', ';', '|'].forEach(function (d) {
      var n = head.split(d).length - 1;
      if (n > max) { max = n; best = d; }
    });
    return best;
  }
  function buildTable(rows, cap) {
    if (!rows.length) return '<div class="rich-err">表格是空的</div>';
    var h = '<div class="rich-table-wrap"><table class="rich-table"><thead><tr>';
    h += (rows[0] || []).map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('');
    h += '</tr></thead><tbody>';
    for (var i = 1; i < rows.length; i++) {
      h += '<tr>' + (rows[i] || []).map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
    }
    h += '</tbody></table></div>';
    h += '<div class="rich-cap">' + esc(cap || ('共 ' + (rows.length - 1) + ' 行 × ' + ((rows[0] || []).length) + ' 列')) + '</div>';
    return h;
  }

  function findTables() {
    var out = [];
    blocks().forEach(function (el) {
      if (el.tagName === 'PRE') {
        var lines = String(el.textContent || '').split('\n');
        var f0 = (lines[0] || '').trim();
        var m0 = f0.match(/^(csv|xlsx)[:：]\s*(\S+)/);
        if (m0) out.push({ el: el, kind: m0[1], url: m0[2], inline: lines.slice(1).join('\n') });
        return;
      }
      if (hasBlockChild(el)) return;
      var t = (el.textContent || '').trim();
      var m = t.match(/^(csv|xlsx)[:：]\s*(\S+)$/);
      if (m) out.push({ el: el, kind: m[1], url: m[2] });
    });
    return out;
  }

  function renderTables() {
    var items = findTables();
    if (!items.length) return;

    items.forEach(function (it) {
      var host = document.createElement('div');
      host.className = 'rich-done';
      it.el.parentNode.insertBefore(host, it.el);
      it.el.style.display = 'none';

      if (it.inline) {
        if (it.kind === 'csv') host.innerHTML = buildTable(parseCsv(it.inline));
        else renderXlsxText(host, it.inline);
        return;
      }

      var u = safeUrl(it.url);
      if (!u) { host.innerHTML = '<div class="rich-err">地址不合法</div>'; return; }
      host.innerHTML = '<div class="rich-load"><span class="ai-dot3"></span>正在读取表格…</div>';

      fetch(u).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        if (it.kind === 'csv') return r.text().then(function (t) { host.innerHTML = buildTable(parseCsv(t), '来自 ' + u.split('/').pop()); });
        return r.arrayBuffer().then(function (buf) { return renderXlsxBuf(host, buf, u); });
      }).catch(function (e) {
        host.innerHTML = '<div class="rich-err">读取失败：' + esc((e && e.message) || '') +
          '<br>（跨域的文件读不到，请把表格放在你自己站上）</div>';
      });
    });
  }

  function rowsFromSheet(ws, X) {
    return X.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' })
      .filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }
  function renderXlsxBuf(host, buf, u) {
    return loadJs(LIB + 'xlsx@' + XLSX + '/dist/xlsx.full.min.js').then(function () {
      var X = window.XLSX;
      if (!X) throw new Error('SheetJS 加载失败');
      var wb = X.read(buf, { type: 'array' });
      var name = wb.SheetNames[0];
      var rows = rowsFromSheet(wb.Sheets[name], X);
      host.innerHTML = buildTable(rows, name + ' · 共 ' + wb.SheetNames.length + ' 个工作表' +
        (wb.SheetNames.length > 1 ? '（只显示第一个）' : ''));
    }).catch(function (e) {
      host.innerHTML = '<div class="rich-err">Excel 解析失败：' + esc((e && e.message) || '') + '</div>';
    });
  }
  function renderXlsxText(host, csvText) {
    host.innerHTML = buildTable(parseCsv(csvText));
  }

  /* ============ 3. 公式 ============ */
  function findDisplayMath() {
    var out = [];
    blocks().forEach(function (el) {
      if (el.tagName === 'PRE' || hasBlockChild(el)) return;
      var t = (el.textContent || '').trim();
      if (!t || t.length > 20000) return;
      var m = t.match(/^\$\$([\s\S]+?)\$\$$/) || t.match(/^公式[:：]\s*([\s\S]+)$/);
      if (m) out.push({ el: el, tex: m[1].trim() });
    });
    return out;
  }
  function renderMath() {
    var hasDisplay = findDisplayMath().length > 0;
    var hasInline = /\$[^$\n]{1,300}\$/.test(ARTICLE.textContent || '');
    if (!hasDisplay && !hasInline) return;

    loadCss(LIB + 'katex@' + KATEX + '/dist/katex.min.css', 'katex-css');
    loadJs(LIB + 'katex@' + KATEX + '/dist/katex.min.js').then(function () {
      if (!window.katex) return;

      findDisplayMath().forEach(function (it) {
        var host = document.createElement('div');
        host.className = 'rich-done mo-tex-block';
        it.el.parentNode.insertBefore(host, it.el);
        it.el.style.display = 'none';
        try { window.katex.render(it.tex, host, { displayMode: true, throwOnError: false }); }
        catch (e) { host.innerHTML = '<div class="rich-err">公式错误：' + esc(e.message || '') + '</div>'; }
      });

      /* 行内 $...$ */
      var walker = document.createTreeWalker(ARTICLE, NodeFilter.SHOW_TEXT, null);
      var nodes = [], n;
      while ((n = walker.nextNode())) {
        if (!n.nodeValue || n.nodeValue.indexOf('$') < 0) continue;
        var p = n.parentElement;
        if (!p || p.closest('pre, code, .katex, .rich-done, script, style, .lb, .readable')) continue;
        nodes.push(n);
      }
      nodes.forEach(function (node) {
        var text = node.nodeValue;
        var re = /\$([^$\n]{1,300})\$/g, m, last = 0, frag = document.createDocumentFragment(), hit = false;
        while ((m = re.exec(text)) !== null) {
          hit = true;
          if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
          var sp = document.createElement('span');
          try { window.katex.render(m[1], sp, { displayMode: false, throwOnError: false }); }
          catch (e) { sp.textContent = m[0]; }
          frag.appendChild(sp);
          last = re.lastIndex;
        }
        if (!hit) return;
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(frag, node);
      });
    }).catch(function () {});
  }

  /* ============ 跑起来 ============ */
  /* ============ 4. 代码语法高亮 ============ */
  function codeBlocks() {
    var out = [];
    ARTICLE.querySelectorAll('pre').forEach(function (pre) {
      if (pre.closest('.rich-done, .mermaid-host')) return;
      var code = pre.querySelector('code') || pre;
      if (code.getAttribute('data-hl')) return;
      var t = (code.textContent || '').trim();
      if (!t || t.length > 20000) return;
      out.push(code);
    });
    return out;
  }

  var HL_CSS = 'https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.10.0/build/styles/';
  function applyHlTheme(dark) {
    var l = document.getElementById('hljs-theme');
    if (!l) {
      l = document.createElement('link');
      l.id = 'hljs-theme'; l.rel = 'stylesheet';
      document.head.appendChild(l);
    }
    l.href = HL_CSS + (dark ? 'github-dark.min.css' : 'github.min.css');
  }

  function renderCode() {
    var list = codeBlocks();
    if (!list.length) return;
    loadJs(LIB + 'highlight.js@11.10.0/lib/common.min.js').then(function () {
      if (!window.hljs) return;
      applyHlTheme(document.documentElement.classList.contains('dark'));
      list.forEach(function (code) {
        code.setAttribute('data-hl', '1');
        try { window.hljs.highlightElement(code); } catch (e) {}
      });
    }).catch(function () {});
  }

  function run() {
    mermaidItems = findMermaid();
    renderTables();
    renderMath();
    renderMermaid();
    renderCode();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();

  /* 深浅色切换后重新画流程图 */
  var lastDark = document.documentElement.classList.contains('dark');
  if ('MutationObserver' in window) {
    new MutationObserver(function () {
      var d = document.documentElement.classList.contains('dark');
      if (d === lastDark) return;
      lastDark = d;
      applyHlTheme(d);
      if (!window.mermaid || !mermaidItems.length) return;
      window.mermaid.initialize({
        startOnLoad: false, securityLevel: 'strict',
        theme: d ? 'dark' : 'default', fontFamily: 'inherit',
        flowchart: { curve: 'basis', htmlLabels: false }
      });
      mermaidItems.forEach(function (it, i) { drawOne(it, i); });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
})();
