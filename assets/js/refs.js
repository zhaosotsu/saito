/* ===== refs.js — 站内引用 / 自动标蓝（2026-11-11） =====
   目标：像 B 站那样，正文里写到「能被认出来的东西」就自动变成可点的链接。

   支持的写法（正文、评论区都生效）：
     av10088 / BV1xx411c7mD      → B 站视频（新标签打开，外链带 ↗）
     #41                         → 第 41 号文章（按 Notion 的 No）
     [[初音ミク]]                 → 站内引用：先找文章标题，再找纪念日事件，最后当作用户
     [[文章:初音ミク]] / [[事件:初音ミク]] / [[用户:zhaosotsu]]  → 指定类型
     @zhaosotsu                  → 用户主页（/user?nick=…）

   实现原则：
   · 只改**文本节点**，不动已有 HTML；`<a>` / `<code>` / `<pre>` 里一律跳过。
   · 站内文章 / 事件列表 **按需加载**：正文里没有 `[[` / `#数字` 就一次请求都不发。
   · 文章页的 `/api/blog` 如果 post.js 已经取过，就直接复用（window.__BLOG_POSTS）。
   · 事件锚点与首页 calendar-views.js 的 evHash() 必须一致（#ev-<月>-<日>-<hash>）。 */
(function () {
  'use strict';

  var POSTS = null, EVENTS = null;
  var POSTS_REQ = null, EVENTS_REQ = null;

  /* ---------- 小工具 ---------- */
  function norm(s) {
    var t = String(s == null ? '' : s);
    try { t = t.normalize('NFKC'); } catch (e) {}
    return t.toLowerCase().replace(/[\s\u3000·・,，.。、:：;；!！?？'"“”‘’()（）\[\]【】「」『』<>《》/\\|—–\-~～_+*#@&]/g, '');
  }
  function evHash(s) {
    var t = String(s || ''), h = 0;
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    return h.toString(36).slice(0, 4);
  }
  function monthOf(e) { return parseInt(String(e.Month || e.month || '').replace(/[^\d]/g, '')); }
  function dayOf(e) { return parseInt(String(e.Day || e.day || '').replace(/[^\d]/g, '')); }

  /* ---------- 索引（按需） ---------- */
  function loadPosts() {
    if (POSTS) return Promise.resolve(POSTS);
    if (window.__BLOG_POSTS && window.__BLOG_POSTS.length) { POSTS = window.__BLOG_POSTS; return Promise.resolve(POSTS); }
    /* 文章页的 post.js 已经在拉列表：复用它，别再打一次 /api/blog */
    if (window.__POSTS_PROMISE) {
      return window.__POSTS_PROMISE.then(function (list) {
        POSTS = list || [];
        return POSTS;
      });
    }
    if (POSTS_REQ) return POSTS_REQ;
    POSTS_REQ = fetch('/api/blog').then(function (r) { return r.json(); }).then(function (d) {
      POSTS = (d && d.posts) || [];
      return POSTS;
    }).catch(function () { POSTS = []; return POSTS; });
    return POSTS_REQ;
  }
  function loadEvents() {
    if (EVENTS) return Promise.resolve(EVENTS);
    if (EVENTS_REQ) return EVENTS_REQ;
    EVENTS_REQ = fetch('/api/notion').then(function (r) { return r.json(); }).then(function (d) {
      EVENTS = Array.isArray(d) ? d : [];
      return EVENTS;
    }).catch(function () { EVENTS = []; return EVENTS; });
    return EVENTS_REQ;
  }

  /* ---------- 解析 [[…]] ---------- */
  function postLink(p, label) {
    return { href: '/blog/' + encodeURIComponent(p.slug), label: label || p.title || p.slug,
      kind: 'post', tip: '文章 · No.' + (p.no == null ? '--' : p.no) };
  }
  function findPostByNo(num) {
    if (!POSTS) return null;
    var n = String(parseInt(num, 10));
    for (var i = 0; i < POSTS.length; i++) if (String(POSTS[i].no) === n) return POSTS[i];
    return null;
  }
  function findPostByTitle(title) {
    if (!POSTS) return null;
    var nt = norm(title);
    if (!nt) return null;
    var best = null, bestLen = 999;
    for (var i = 0; i < POSTS.length; i++) {
      var p = POSTS[i], nti = norm(p.title);
      if (nti === nt) return p;
      if (nt.length >= 2 && nti.indexOf(nt) >= 0) {
        if (String(p.title).length < bestLen) { best = p; bestLen = String(p.title).length; }
      }
    }
    return best;
  }
  function eventLink(ev, label) {
    var m = monthOf(ev), d = dayOf(ev);
    if (!m || !d) return null;
    return { href: '/#ev-' + m + '-' + d + '-' + evHash(ev.Name),
      label: label || ev.Name || '事件', kind: 'event',
      tip: '纪念日 · ' + m + ' 月 ' + d + ' 日' };
  }
  function findEventByName(name) {
    if (!EVENTS) return null;
    var nn = norm(name);
    if (!nn) return null;
    var best = null, bestLen = 999;
    for (var i = 0; i < EVENTS.length; i++) {
      var e = EVENTS[i];
      if (!monthOf(e) || !dayOf(e)) continue;
      var n1 = norm(e.Name), n2 = norm(e.Wiki);
      if (n1 === nn || (n2 && n2 === nn)) return e;
      if (nn.length >= 2 && (n1.indexOf(nn) >= 0 || (n2 && n2.indexOf(nn) >= 0))) {
        if (String(e.Name).length < bestLen) { best = e; bestLen = String(e.Name).length; }
      }
    }
    return best;
  }
  function userLink(nick) {
    var n = String(nick || '').replace(/^@+/, '').trim();
    if (!n) return null;
    return { href: '/user?nick=' + encodeURIComponent(n), label: '@' + n, kind: 'user', tip: '用户主页' };
  }

  /* 返回 {href,label,kind,tip} 或 null；resolved 表示索引已经在了 */
  function resolveBracket(raw) {
    var token = String(raw || '').trim();
    if (!token) return null;
    var m = token.match(/^(文章|事件|用户|用户主页)\s*[:：]\s*(.+)$/);
    var mode = m ? m[1] : '';
    var name = (m ? m[2] : token).trim();
    if (!name) return null;

    if (mode === '用户' || mode === '用户主页') return userLink(name);
    if (mode === '事件') { var ev0 = findEventByName(name); return ev0 ? eventLink(ev0) : null; }
    if (mode === '文章') {
      var p0 = /^\d+$/.test(name) ? findPostByNo(name) : findPostByTitle(name);
      return p0 ? postLink(p0) : null;
    }
    /* 不写类型：编号 → 文章；否则 文章 → 事件 → 用户 */
    if (/^\d+$/.test(name)) {
      var pn = findPostByNo(name);
      return pn ? postLink(pn) : null;
    }
    var pa = findPostByTitle(name);
    if (pa) return postLink(pa);
    var ev = findEventByName(name);
    if (ev) return eventLink(ev);
    return userLink(name);
  }

  /* ---------- 文本节点 → 链接 ---------- */
  var SKIP = { A: 1, CODE: 1, PRE: 1, SCRIPT: 1, STYLE: 1, TEXTAREA: 1, IFRAME: 1, SVG: 1 };

  /* 交替顺序：B站 / [[…]] / #编号 / @昵称。
     ★ 用「前缀字符 + 目标」的写法（不用 lookbehind），兼容老 Safari。 */
  var RE = /(^|[^\w])(av\d{3,}|BV[0-9A-Za-z]{10})(?![\w])|\[\[([^\[\]]{1,80})\]\]|(^|[^\w#])#(\d{1,6})(?!\d)|(^|[\s\u3000()（）「」『』【】,，.。、；;：:!?！？>》])@([\w\u4e00-\u9fa5][\w\u4e00-\u9fa5._-]{0,23})/gi;

  function makeLink(info) {
    var a = document.createElement('a');
    a.className = 'ref ' + (info.kind === 'out' ? 'ref-out' : 'ref-' + info.kind);
    a.href = info.href;
    a.textContent = info.label;
    a.title = info.tip || '';
    if (info.kind === 'out') {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    return a;
  }

  function biliInfo(id) {
    var isBv = /^bv/i.test(id);
    return {
      href: 'https://www.bilibili.com/video/' + (isBv ? id : 'av' + id.replace(/^av/i, '')),
      label: id, kind: 'out', tip: 'B 站视频'
    };
  }

  function applyToText(node, withRefs) {
    var text = node.nodeValue;
    if (!text) return;
    RE.lastIndex = 0;
    var frag = null, last = 0, m;
    while ((m = RE.exec(text)) !== null) {
      var prefix = m[1] || m[4] || m[6] || '';
      var info = null;

      if (m[2]) {
        info = biliInfo(m[2]);
      } else if (m[3] != null) {
        if (withRefs) info = resolveBracket(m[3]);
      } else if (m[5]) {
        if (withRefs) {
          var p = findPostByNo(m[5]);
          if (p) info = postLink(p);
        }
      } else if (m[7]) {
        info = userLink(m[7]);
      }

      if (!info) continue;
      var ans = makeLink(info);

      if (!frag) frag = document.createDocumentFragment();
      /* ★ 链接之间那段普通文字必须补回去（以前漏了这行，标蓝之后正文会被吃掉一截） */
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      if (prefix) frag.appendChild(document.createTextNode(prefix));
      frag.appendChild(ans);
      last = RE.lastIndex;
    }
    if (!frag) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  function walk(root, withRefs) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = node.parentNode;
        while (p && p !== root) {
          if (p.nodeType === 1) {
            if (SKIP[p.tagName]) return NodeFilter.FILTER_REJECT;
            if (p.classList && p.classList.contains('ref')) return NodeFilter.FILTER_REJECT;
          }
          p = p.parentNode;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (var i = 0; i < nodes.length; i++) applyToText(nodes[i], withRefs);
  }

  /* 对外入口：先立刻处理 B站 / @；有 [[ 或 #编号 再等索引回来补一轮 */
  function linkify(root) {
    if (!root) return;
    var txt = root.textContent || '';
    walk(root, false);
    if (!/\[\[|#\d/.test(txt)) return;
    var jobs = [];
    jobs.push(loadPosts());
    if (/\[\[/.test(txt)) jobs.push(loadEvents());
    Promise.all(jobs).then(function () {
      walk(root, true);
    }).catch(function () {});
  }
  window.linkifyRefs = linkify;

  /* ---------- 注入样式 ---------- */
  function css() {
    if (document.getElementById('refs-css')) return;
    var s = document.createElement('style');
    s.id = 'refs-css';
    s.textContent = [
      '.ref{text-decoration:none;border-bottom:1px dashed rgba(59,130,246,.4);',
      'transition:color .16s,border-color .16s,background .16s}',
      '.ref:hover{background:rgba(59,130,246,.09);border-bottom-style:solid;border-radius:3px}',
      '.ref-post{color:#2563eb}.dark .ref-post{color:#60a5fa}',
      '.ref-event{color:#7c3aed;border-bottom-color:rgba(124,58,237,.35)}',
      '.dark .ref-event{color:#c084fc;border-bottom-color:rgba(192,132,252,.35)}',
      '.ref-user{color:#0f766e;border-bottom-color:rgba(15,118,110,.35)}',
      '.dark .ref-user{color:#2dd4bf;border-bottom-color:rgba(45,212,191,.35)}',
      '.ref-out{color:#2563eb}.dark .ref-out{color:#60a5fa}',
      '.ref-out::after{content:"↗";font-size:.78em;margin-left:1px;opacity:.65;vertical-align:1px}',
      /* 文章页的 .article a 有下划线，站内引用只要虚线，别叠两条 */
      '.article .ref{text-decoration:none}',
      /* ★ 统一链接观感：正文 / 评论里的普通链接（markdown 生成的 <a>、自动识别出来的 URL）
         也走 ref 的虚线样式，否则同一段里「实线 + 虚线」并存，看着像两套设计。 */
      '.article a:not(.ref),.cmt-body a:not(.ref),.u-bio a:not(.ref),.u-cmt-body a:not(.ref){',
      'text-decoration:none;border-bottom:1px dashed rgba(59,130,246,.4);',
      'transition:color .16s,border-color .16s,background .16s}',
      '.article a:not(.ref):hover,.cmt-body a:not(.ref):hover,.u-bio a:not(.ref):hover,.u-cmt-body a:not(.ref):hover{',
      'background:rgba(59,130,246,.09);border-bottom-style:solid;border-radius:3px}'
    ].join('');
    document.head.appendChild(s);
  }

  /* 动态内容（评论区 / 用户主页）：按容器打标只处理一次；新节点进来再扫 */
  function observeBoxes(rootSel, selector) {
    var root = document.querySelector(rootSel);
    if (!root) return;
    var timer = null;
    var scan = function () {
      var boxes = root.querySelectorAll(selector);
      for (var i = 0; i < boxes.length; i++) {
        var box = boxes[i];
        if (box.getAttribute('data-ref') === '1') continue;
        box.setAttribute('data-ref', '1');
        linkify(box);
      }
    };
    scan();
    new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(scan, 150);
    }).observe(root, { childList: true, subtree: true });
  }

  /* ---------- 启动 ---------- */
  function init() {
    css();
    var article = document.querySelector('.article');
    if (article) linkify(article);

    observeBoxes('#comments-root', '.cmt-body, .cmt-sub-body');
    observeBoxes('#u-root', '.u-bio, .u-cmt-body, .u-reply-body');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
