/* ===== award-page.js —— /awards 年度博文評選名单页（2026-12-12） =====
   名单本身是评出来的，写死在 assets/js/award-data.js（评语、奖项、slug）；
   这里只负责渲染，并且**顺带用 /api/blog 把数据换成实时的**：
     · 拉得到 → 用线上的浏览 / 讚 / 评论
     · 拉不到（接口挂了、本地预览）→ 退回 award-data.js 里 baked 的数字，页面照常可读
   ★ ES5 写法：Android WebView 壳里也要能跑。 */
(function () {
  'use strict';

  var D = window.AWARD_2026 || null;
  var BLOG = {};   /* no -> 线上文章对象 */

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(v) { return Number(v) || 0; }
  /* 数字取实时优先，没有就用 baked 的 */
  function met(slug, baked) {
    var p = BLOG[String(slug)] || null;
    if (!p) return baked || {};
    return { views: num(p.views), likes: num(p.likes), comments: num(p.comments) };
  }
  function chips(m, q) {
    var out = '<span class="aw-nums">';
    if (typeof q === 'number' && q > 0) {
      out += '<span class="aw-num"><b>' + q.toFixed(1) + '</b><i>評審</i></span>';
    }
    out += '<span class="aw-num"><b>' + num(m.views) + '</b><i>瀏覽</i></span>' +
      '<span class="aw-num"><b>' + num(m.likes) + '</b><i>讚</i></span>' +
      '<span class="aw-num"><b>' + num(m.comments) + '</b><i>評論</i></span>' +
      '</span>';
    return out;
  }
  function href(slug) { return '/blog/' + encodeURIComponent(String(slug)); }

  /* ---------- ① 年度之選 ---------- */
  function renderTop() {
    var box = $('aw-top');
    if (!box || !D || !D.top) return;
    var t = D.top;
    var m = met(t.slug, t.num);
    box.innerHTML = '<div class="aw-top">' +
      '<span class="aw-sash">年度之選 · GRAND PRIX</span>' +
      '<h2><a href="' + href(t.slug) + '">' + esc(t.title) + '</a></h2>' +
      '<p class="aw-quote">' + esc(t.blurb) + '</p>' +
      '<div class="aw-by"><b>' + esc(t.author || '') + '</b>' +
        (t.date ? '<span>' + esc(t.date) + '</span>' : '') +
        chips(m, t.q) +
      '</div></div>';
  }

  /* ---------- ② 六个分区 ---------- */
  function renderAreas() {
    var box = $('aw-areas');
    if (!box || !D || !D.areas) return;
    var html = '';
    for (var i = 0; i < D.areas.length; i++) {
      var a = D.areas[i];
      if (!a) continue;
      var w = a.winner || null;
      /* id="aw-<areaId>"：横幅上的分区小胶囊直接跳到这里 */
      html += '<div class="act-sec" id="aw-' + esc(a.id || '') + '">' +
        '<div class="act-sech"><span class="cn">' + esc(a.name) + '</span>' +
        '<span class="en">' + esc(a.en || '') + '</span>' +
        '<span class="n">' + (a.count ? a.count + ' 篇參評' : '') + '</span></div>' +
        (a.note ? '<p class="aw-anote">' + esc(a.note) + '</p>' : '');
      if (w) {
        var wm = met(w.slug, w.num);
        html += '<div class="aw-win"><h3><a href="' + href(w.slug) + '">' + esc(w.title) + '</a></h3>' +
          '<p class="aw-quote">' + esc(w.blurb) + '</p>' +
          '<div class="aw-by"><b>' + esc(w.author || '') + '</b>' +
            (w.date ? '<span>' + esc(w.date) + '</span>' : '') + chips(wm, w.q) +
          '</div></div>';
      }
      var picks = a.picks || [];
      if (picks.length) {
        html += '<div style="margin-top:4px">';
        for (var j = 0; j < picks.length; j++) {
          var p = picks[j];
          var pm = met(p.slug, p.num);
          html += '<a class="aw-row" href="' + href(p.slug) + '">' +
            '<span class="aw-rv">' + (typeof p.q === 'number' ? '評審 ' + p.q.toFixed(1) + ' · ' : '') +
              num(pm.views) + ' 覽</span>' +
            '<span class="aw-rt">' + esc(p.title) + '</span>' +
            '<span class="aw-rs">' + esc(p.line) + '</span>' +
          '</a>';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    box.innerHTML = html;
  }

  /* ---------- ③ 特別獎 ---------- */
  function renderSpecial() {
    var box = $('aw-special');
    if (!box || !D || !D.special) return;
    var html = '';
    for (var i = 0; i < D.special.length; i++) {
      var s = D.special[i];
      var label = (s.en ? s.en + ' · ' : '') + (s.name || '');
      html += '<div class="aw-spc">' +
        '<div class="aw-spn">' + esc(label) + '</div>' +
        '<a class="aw-spt" href="' + href(s.slug) + '">' + esc(s.title) + '</a>' +
        '<p class="aw-spd">' + esc(s.line) + '</p>' +
      '</div>';
    }
    box.innerHTML = html;
    var n = $('aw-sp-n');
    if (n) n.textContent = D.special.length + ' 項';
  }

  /* ---------- ④ 評選方式 ---------- */
  function renderMethod() {
    var box = $('aw-method');
    if (!box || !D || !D.method) return;
    var html = '';
    for (var i = 0; i < D.method.length; i++) {
      var m = D.method[i];
      html += '<div class="aw-mrow"><b>' + esc(m.k) + '</b><span>' + esc(m.v) + '</span></div>';
    }
    box.innerHTML = html;
  }

  /* ---------- 启动：先按 baked 数据渲染，拿到线上数据再刷一次 ---------- */
  function bail() {
    var t = $('aw-top');
    if (t) t.innerHTML = '<div class="aw-top"><p class="aw-by">名單沒載入成功（assets/js/award-data.js 沒取到）</p></div>';
    var s = $('aw-sp-sec'); if (s) s.style.display = 'none';
  }
  if (!D || !D.areas) { bail(); return; }
  renderTop(); renderAreas(); renderSpecial(); renderMethod();

  fetch('/api/blog', { credentials: 'omit' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var list = (d && (d.posts || d)) || [];
      if (!list || !list.length) return;
      BLOG = {};
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (p && p.no != null) BLOG[String(p.no)] = p;
      }
      renderTop(); renderAreas(); renderSpecial();
    })
    .catch(function () { /* 拿不到就保持 baked 数字，页面不报错 */ });
})();
