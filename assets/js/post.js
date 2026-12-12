/* ===== post.js — 文章页增强（进度条 / 目录 / 阅读时长 / 上一篇下一篇） ===== */
(function () {
  'use strict';

  function esc(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  function progress() {
    var bar = document.getElementById('post-progress');
    if (!bar) return;
    function update() {
      var doc = document.documentElement;
      var total = doc.scrollHeight - doc.clientHeight;
      var pct = total > 0 ? (doc.scrollTop / total) * 100 : 0;
      bar.style.width = pct + '%';
    }
    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  function toc() {
    var box = document.getElementById('post-toc');
    var article = document.querySelector('.article');
    if (!box || !article) return;
    var heads = article.querySelectorAll('h2, h3');
    if (!heads.length) { box.style.display = 'none'; return; }
    heads.forEach(function (h, i) {
      var id = 'sec-' + i;
      h.id = id;
      var a = document.createElement('a');
      a.href = '#' + id;
      a.textContent = h.textContent;
      a.className = 'block text-xs ' + (h.tagName === 'H3' ? 'pl-4 ' : 'font-bold ') + 'text-gray-500 dark:text-gray-400 hover:text-blue-500 dark:hover:text-blue-400 transition-colors py-1';
      box.appendChild(a);
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var top = h.getBoundingClientRect().top + window.pageYOffset - 90;
        window.scrollTo({ top: top, behavior: 'smooth' });
      });
    });
  }

  function readTime() {
    var el = document.getElementById('post-readtime');
    var article = document.querySelector('.article');
    if (!el || !article) return;
    var text = article.innerText || '';
    var len = text.replace(/\s+/g, ' ').length;
    var min = Math.max(1, Math.round(len / 350));
    el.textContent = '约 ' + min + ' 分钟';
  }

  /* 文章列表：refs.js 的 [[标题]] / #编号 也要用，存成共享 Promise，避免重复请求 */
  function getPosts() {
    if (window.__POSTS_PROMISE) return window.__POSTS_PROMISE;
    window.__POSTS_PROMISE = fetch('/api/blog').then(function (r) { return r.json(); }).then(function (d) {
      window.__BLOG_POSTS = (d && d.posts) || [];
      return window.__BLOG_POSTS;
    }).catch(function () {
      window.__BLOG_POSTS = [];
      return [];
    });
    return window.__POSTS_PROMISE;
  }
  window.__getPosts = getPosts;

  function postNav() {
    var box = document.getElementById('post-nav');
    if (!box) return;
    var cur = box.getAttribute('data-slug') || '';
    getPosts().then(function (posts) {
      var idx = -1;
      posts.forEach(function (p, i) { if (p.slug === cur) idx = i; });
      if (idx < 0) { box.style.display = 'none'; return; }
      var prev = posts[idx + 1];
      var next = posts[idx - 1];
      var html = '<div class="flex items-center justify-between gap-4">';
      html += prev ? '<a href="/blog/' + encodeURIComponent(prev.slug) + '" class="text-xs text-gray-500 dark:text-gray-400 hover:text-blue-500 dark:hover:text-blue-400 transition-colors">← 上一篇 · ' + esc(prev.title) + '</a>' : '<span></span>';
      html += next ? '<a href="/blog/' + encodeURIComponent(next.slug) + '" class="text-xs text-gray-500 dark:text-gray-400 hover:text-blue-500 dark:hover:text-blue-400 transition-colors text-right">' + esc(next.title) + ' · 下一篇 →</a>' : '<span></span>';
      html += '</div>';
      box.innerHTML = html;
    });
  }

  function init() {
    progress();
    toc();
    readTime();
    postNav();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
