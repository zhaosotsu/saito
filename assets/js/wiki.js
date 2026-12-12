/* ===== 站内百科（2026-11-11 改版）=====
   以前：点事件名 → 弹窗 → 只能去百度百科 / 维基百科（横幅写着「站外内容」）。
   现在：**站内条目优先**。博客里打上「百科」标签的文章就是百科条目（/api/wiki 提供），
         · 首页「百科專區」书架列出最新条目；
         · 事件名有对应条目 → 直接进 /blog/<slug>（不再弹站外窗）；
         · 没有条目 → 才退回原来的站外弹窗，并提示「站内条目整理中」。
   这样站长只要持续发「百科」帖，站外导链就会一篇篇自然换成站内链接（逐步迁移）。

   ★ 约定：`/api/wiki` 只返回 Tags 含「百科」且未下架的文章。
   ★ 不要把 /api/blog 拖进来做全量匹配 —— 那个接口要翻 Notion 全库 + 评论库，太重。 */
(function () {
  'use strict';

  var MODAL_ID = 'wiki-modal';

  /* ---------- 小工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  /* 归一化：全角/半角、大小写、标点、空白都抹平，只留可比较的字符 */
  function norm(s) {
    var t = String(s == null ? '' : s);
    try { t = t.normalize('NFKC'); } catch (e) {}
    return t.toLowerCase().replace(/[\s\u3000·・,，.。、:：;；!！?？'"“”‘’()（）\[\]【】「」『』<>《》/\\|—–\-~～_+*#@&]/g, '');
  }
  function fmtDate(d) {
    var s = String(d || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  /* ---------- 百科索引（一次请求，全站复用） ---------- */
  var INDEX = { items: null, promise: null, error: false };

  function loadWikiIndex() {
    if (INDEX.items) return Promise.resolve(INDEX.items);
    if (INDEX.promise) return INDEX.promise;
    INDEX.promise = fetch('/api/wiki').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      INDEX.items = (d && d.ok && Array.isArray(d.items)) ? d.items : [];
      INDEX.error = false;
      return INDEX.items;
    }).catch(function (e) {
      INDEX.error = true;
      INDEX.promise = null;      /* 失败允许下次重试 */
      throw e;
    });
    return INDEX.promise;
  }

  /* ---------- 匹配：事件名 / Wiki 关键字 → 站内条目 ---------- */
  function scoreOf(post, kw) {
    var nk = norm(kw);
    if (!nk) return 0;
    var nt = norm(post.title);
    var tags = (post.tags || []).map(norm);
    var nd = norm(post.desc);

    if (nt === nk) return 100;
    /* ★ startsWith / endsWith 必须自己判长度：
       直接用 `nt.lastIndexOf(nk) === nt.length - nk.length`，
       当 nk 比 nt 长时两边都是 -1，会误判成「命中」（七夕 匹配 大晦日 就是这么来的）。 */
    if (nk.length <= nt.length && (nt.indexOf(nk) === 0 || nt.lastIndexOf(nk) === nt.length - nk.length)) return 82;
    if (nk.length >= 2 && nt.indexOf(nk) >= 0) return 70;
    if (nt.length >= 2 && nk.indexOf(nt) >= 0) return 60;
    if (tags.indexOf(nk) >= 0) return 45;
    /* 标签被事件名包含也算（例：事件「Perfume 結成記念日」→ 条目标签 "perfume"）；
       「百科」这个标签每篇都有，必须排除，否则任何带「百科」二字的名字都会命中 */
    var strongTags = tags.filter(function (t) { return t && t !== '百科' && t.length >= 3; });
    if (strongTags.some(function (t) { return nk.indexOf(t) >= 0; })) return 47;
    if (nk.length >= 3 && nd.indexOf(nk) >= 0) return 20;
    return 0;
  }
  function findPost(kw) {
    if (!INDEX.items || !INDEX.items.length) return null;
    var best = null, bestScore = 0, bestLen = 999;
    INDEX.items.forEach(function (p) {
      var s = scoreOf(p, kw);
      if (s <= 0) return;
      /* 同分取标题更短的那个（更像正条目，而不是「XXX 百科资料合集（一）」） */
      if (s > bestScore || (s === bestScore && String(p.title).length < bestLen)) {
        best = p; bestScore = s; bestLen = String(p.title).length;
      }
    });
    return bestScore >= 45 ? best : null;
  }

  /* ---------- 弹窗 ---------- */
  function modalEl() { return document.getElementById(MODAL_ID); }

  window.closeWikiModal = function () {
    var m = modalEl();
    if (!m) return;
    m.classList.remove('open');
    document.body.style.overflow = '';
  };

  function openModal() {
    var m = modalEl();
    if (!m) return;
    m.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function setExternalLinks(kw, label) {
    var baidu = document.getElementById('link-baidu');
    var wiki = document.getElementById('link-wiki');
    var enc = encodeURIComponent(kw || label);
    if (baidu) baidu.href = 'https://baike.baidu.com/item/' + enc;
    if (wiki) wiki.href = 'https://zh.wikipedia.org/wiki/' + enc;
  }

  function renderLoading(label) {
    var kwEl = document.getElementById('wiki-keyword-display');
    if (kwEl) kwEl.textContent = label || '—';
    var box = document.getElementById('wiki-site-entry');
    if (box) {
      box.innerHTML =
        '<div class="wk-entry-lab">站內條目 / WIKI</div>' +
        '<div class="wk-entry-title">正在翻百科專區…</div>' +
        '<div class="wk-entry-desc">稍等一下，找到就直接进条目页。</div>';
    }
  }

  /* 没有站内条目：把站外链接摆到台前，并说明为什么还是站外 */
  function renderExternal(kw, label) {
    var kwEl = document.getElementById('wiki-keyword-display');
    if (kwEl) kwEl.textContent = label || kw || '—';
    setExternalLinks(kw, label);

    var box = document.getElementById('wiki-site-entry');
    if (box) {
      box.innerHTML =
        '<div class="wk-entry-lab">站內條目 / WIKI <span class="wk-hit-badge pending">整理中</span></div>' +
        '<div class="wk-entry-title">站內還沒有「' + esc(label || kw) + '」的條目</div>' +
        '<div class="wk-entry-desc">先看下面的站外百科。等博客裡發了打上「百科」標籤的文章，這個名字就會自動換成站內連結。</div>';
    }
    var zone = document.getElementById('wiki-zone-link');
    if (zone) zone.href = '/blog?tag=' + encodeURIComponent('百科');
    openModal();
  }

  /* 有站内条目：直接进文章页（这就是「站外导链 → 站内导链」的落点） */
  function gotoPost(post) {
    window.location.href = '/blog/' + encodeURIComponent(post.slug);
  }

  function openEntry(kw, label) {
    var text = String(kw || label || '').trim();
    if (!text) return;

    if (INDEX.items) {
      var hit0 = findPost(text) || (label && label !== text ? findPost(label) : null);
      if (hit0) { gotoPost(hit0); return; }
      renderExternal(text, label || text);
      return;
    }

    /* 索引还没回来：先给 220ms 的直连机会，别让「有站内条目」也闪一下弹窗 */
    renderLoading(label || text);
    var shown = setTimeout(function () { openModal(); }, 220);

    loadWikiIndex().then(function () {
      clearTimeout(shown);
      var hit = findPost(text) || (label && label !== text ? findPost(label) : null);
      if (hit) { window.closeWikiModal(); gotoPost(hit); return; }
      renderExternal(text, label || text);
    }).catch(function () {
      clearTimeout(shown);
      renderExternal(text, label || text);
    });
  }
  window.openWikiEntry = openEntry;

  /* ---------- 事件名绑定：document 委托（重渲染也不会丢） ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('.wiki-link') : null;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    openEntry(el.getAttribute('data-k') || el.textContent.trim(), el.textContent.trim());
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var m = modalEl();
      if (m && m.classList.contains('open')) window.closeWikiModal();
    }
  });

  /* 兼容老调用：calendar-views.js 每次渲染后会调它 */
  function initWikiLinks() {
    if (INDEX.items) decorateWikiLinks();
  }
  window.initWikiLinks = initWikiLinks;

  /* ---------- 给有站内条目的事件名加标记 ---------- */
  function decorateWikiLinks() {
    if (!INDEX.items) {
      loadWikiIndex().then(decorateWikiLinks).catch(function () {});
      return;
    }
    var links = document.querySelectorAll('.wiki-link');
    for (var i = 0; i < links.length; i++) {
      var el = links[i];
      var kw = el.getAttribute('data-k') || el.textContent.trim();
      var hit = findPost(kw);
      if (hit) {
        el.classList.add('wiki-hit');
        el.setAttribute('title', '站內條目：' + hit.title);
      } else if (el.classList.contains('wiki-hit')) {
        el.classList.remove('wiki-hit');
        el.removeAttribute('title');
      }
    }
  }
  window.decorateWikiLinks = decorateWikiLinks;

  /* ---------- 首页「百科專區」书架 ---------- */
  function renderShelf(items) {
    var box = document.getElementById('wiki-shelf');
    if (!box) return;

    if (!items || !items.length) {
      box.innerHTML =
        '<div class="wk-empty">' +
          '<span>百科專區還在整理中：在博客裡發一篇文章、給它打上「百科」標籤，就會出現在這裡。</span>' +
          '<a href="/blog">去博客發一篇 →</a>' +
        '</div>';
      if (typeof window.hmEnter === 'function') window.hmEnter('#wiki-shelf > .wk-empty', 0, 1, 40);
      return;
    }

    box.innerHTML = items.slice(0, 4).map(function (p) {
      var no = (p.no === null || p.no === undefined) ? '' :
        ('NO ' + String(p.no).padStart(3, '0'));
      var tags = (p.tags || []).filter(function (t) { return t !== '百科'; }).slice(0, 2);
      return '<a class="wk-card" href="/blog/' + encodeURIComponent(p.slug) + '">' +
        '<span class="wk-kicker">WIKI' + (no ? ' · ' + esc(no) : '') +
          (p.pinned ? ' <span class="wk-hit-badge pin">置顶</span>' : '') +
          '<span class="wk-no">' + esc(fmtDate(p.date)) + '</span></span>' +
        '<span class="wk-title">' + esc(p.title) + '</span>' +
        (p.desc ? '<span class="wk-desc">' + esc(p.desc) + '</span>' : '') +
        '<span class="wk-foot">' + esc(fmtDate(p.date) || '百科條目') +
          (tags.length ? '<span class="wk-tags">' + tags.map(function (t) {
            return '<span class="wk-tag">' + esc(t) + '</span>';
          }).join('') + '</span>' : '') +
        '</span>' +
      '</a>';
    }).join('');

    if (typeof window.hmEnter === 'function') window.hmEnter('#wiki-shelf > .wk-card', 55, 4, 40);
  }

  function loadWikiShelf() {
    var box = document.getElementById('wiki-shelf');
    if (!box) return;
    loadWikiIndex().then(function (items) {
      renderShelf(items);
      decorateWikiLinks();
    }).catch(function () {
      box.innerHTML =
        '<div class="wk-empty">' +
          '<span>百科專區暫時讀不出來（接口或 Notion 沒配好）。</span>' +
          '<a href="/blog">先去博客看看 →</a>' +
        '</div>';
    });
  }
  window.loadWikiShelf = loadWikiShelf;

  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('wiki-shelf')) loadWikiShelf();
  });
})();
