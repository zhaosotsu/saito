/* ===== 国庆主题 gq · 装饰层 ===== */
(function () {
  'use strict';
  if (window.__festGq) return;
  window.__festGq = 1;

  var ROOT = document.documentElement;
  /* ★ 关闭记忆按节庆分开（fest-off:<id>），必须和 _middleware.js 的内联脚本一致 */
  var OFF_KEY = 'fest-off:gq';

  /* ---- URL 参数（测试 / 恢复用） ---- */
  var qs = new URLSearchParams(location.search);
  if (qs.get('fest') === 'off') {
    try { localStorage.setItem(OFF_KEY, '1'); } catch (e) {}
    ROOT.classList.remove('fest-on');
    return;
  }
  if (qs.get('fest') === 'on') {
    try { localStorage.setItem(OFF_KEY, '0'); } catch (e) {}
    ROOT.classList.add('fest-on');
  }

  /* ---- head 里的内联脚本已经决定开不开；这里只做"确认" ---- */
  if (!ROOT.classList.contains('fest-on')) return;

  /* ---------- 关闭 ---------- */
  function closeFest() {
    try { localStorage.setItem(OFF_KEY, '1'); } catch (e) {}
    ROOT.classList.remove('fest-on');            /* 所有 CSS 一起失效 */
    var ids = ['gq-bar', 'gq-dust', 'gq-star'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    var rs = document.querySelectorAll('.gq-rule');
    for (var j = 0; j < rs.length; j++) if (rs[j].parentNode) rs[j].parentNode.removeChild(rs[j]);
  }
  window.__festClose = closeFest;

  /* ---------- 简单五角星（飘落用） ---------- */
  var STAR = '<svg viewBox="0 0 100 100" fill="currentColor">'
           + '<path d="M50 4l13.2 32.4 34.8 2.5-26.5 22.6 8.2 33.9L50 78.2 20.3 95.4l8.2-33.9L2 38.9l34.8-2.5z"/>'
           + '</svg>';

  /* ---------- 五星红旗（GB 12982 标准比例） ---------- */
  function flagSVG(h) {
    var RED = '#EE1C25', YEL = '#FFDE00';

    function star(cx, cy, R, ax, ay) {
      var rot = 0;
      if (ax != null) rot = Math.atan2(ay - cy, ax - cx) * 180 / Math.PI + 90;
      var pts = [];
      for (var i = 0; i < 5; i++) {
        var a1 = (-90 + rot + i * 72) * Math.PI / 180;
        pts.push((cx + R * Math.cos(a1)).toFixed(1) + ',' + (cy + R * Math.sin(a1)).toFixed(1));
        var a2 = (-90 + rot + i * 72 + 36) * Math.PI / 180;
        var r2 = R * 0.382;
        pts.push((cx + r2 * Math.cos(a2)).toFixed(1) + ',' + (cy + r2 * Math.sin(a2)).toFixed(1));
      }
      return 'M' + pts.join('L') + 'Z';
    }

    /* 旗面 300 × 200（对应标准 30 × 20 放大 10 倍） */
    var d = star(50, 50, 30, null, null)
          + star(100, 20, 10, 50, 50)
          + star(120, 40, 10, 50, 50)
          + star(120, 70, 10, 50, 50)
          + star(100, 90, 10, 50, 50);

    return '<svg viewBox="0 0 300 200" width="' + (h * 1.5) + '" height="' + h + '"'
         + ' preserveAspectRatio="xMidYMid meet" role="img" aria-label="五星红旗">'
         +   '<rect width="300" height="200" fill="' + RED + '"/>'
         +   '<path d="' + d + '" fill="' + YEL + '"/>'
         + '</svg>';
  }

  /* ---------- ① 顶部横幅 ---------- */
  function bar() {
    if (document.getElementById('gq-bar')) return;
    var b = document.createElement('div');
    b.id = 'gq-bar';
    b.innerHTML =
      '<span class="gq-flag">' + flagSVG(19) + '</span>'
    + '<span class="gq-bar-t">热烈庆祝中华人民共和国成立 77 周年</span>'
    + '<span class="gq-bar-sub">1949 — 2026</span>'
    + '<span class="gq-flag rev">' + flagSVG(19) + '</span>'
    + '<button type="button" class="gq-x" aria-label="关闭节日装饰" title="关闭节日装饰">×</button>';

    b.querySelector('.gq-x').addEventListener('click', function (e) {
      e.stopPropagation();
      closeFest();
    });

    document.body.appendChild(b);
  }

  /* ---------- ③ logo 后的小金星 ---------- */
  function logoStar() {
    var logo = document.querySelector('header a[href="/"]');
    if (!logo || logo.querySelector('#gq-star')) return;
    var s = document.createElement('span');
    s.id = 'gq-star';
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = STAR;
    logo.appendChild(s);
  }

  /* ---------- ⑥ 飘落的金色小星 ---------- */
  function dust() {
    if (document.getElementById('gq-dust')) return;
    var wrap = document.createElement('div');
    wrap.id = 'gq-dust';
    wrap.setAttribute('aria-hidden', 'true');
    document.body.appendChild(wrap);

    var N = window.innerWidth < 700 ? 9 : 15;
    for (var i = 0; i < N; i++) {
      var p = document.createElement('div');
      p.className = 'gq-p';
      var size = 6 + Math.random() * 7;
      p.style.left = (Math.random() * 100) + '%';
      p.style.width = size + 'px';
      p.style.height = size + 'px';
      p.style.setProperty('--o', (0.13 + Math.random() * 0.17).toFixed(2));
      p.style.animationDuration = (13 + Math.random() * 12).toFixed(1) + 's';
      p.style.animationDelay = (-Math.random() * 22).toFixed(1) + 's';
      p.innerHTML = STAR;
      wrap.appendChild(p);
    }
  }

  /* ---------- 页脚上方的红金细线 ---------- */
  function rule() {
    var foot = document.getElementById('site-footer');
    if (!foot) return;
    var prev = foot.previousElementSibling;
    if (prev && prev.classList && prev.classList.contains('gq-rule')) return;
    var r = document.createElement('div');
    r.className = 'gq-rule';
    r.setAttribute('aria-hidden', 'true');
    foot.parentNode.insertBefore(r, foot);
  }

  function boot() { bar(); logoStar(); dust(); rule(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
