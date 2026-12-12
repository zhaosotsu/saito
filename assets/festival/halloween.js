/* ===== 万圣节主题 halloween · 装饰层 ===== */
(function () {
  'use strict';
  if (window.__festHw) return;
  window.__festHw = 1;

  var ROOT = document.documentElement;
  /* ★ 关闭记忆按节庆分开：这个键必须和 _middleware.js 里 head 内联脚本用的那份一致，
     否则点了「×」刷新又回来（或者反过来，永远关不掉）。 */
  var OFF_KEY = 'fest-off:halloween';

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
    var ids = ['hw-bar', 'hw-dust', 'hw-mark'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    var rs = document.querySelectorAll('.hw-rule');
    for (var j = 0; j < rs.length; j++) if (rs[j].parentNode) rs[j].parentNode.removeChild(rs[j]);
  }
  window.__festClose = closeFest;

  /* ---------- 南瓜灯（横幅 / logo / 飘落共用一份） ---------- */
  var PUMPKIN = '<svg viewBox="0 0 100 100" aria-hidden="true">'
    + '<rect x="45" y="9" width="10" height="17" rx="4.5" fill="#4D7C0F" transform="rotate(-8 50 17)"/>'
    + '<ellipse cx="50" cy="60" rx="37" ry="30" fill="#F97316"/>'
    + '<ellipse cx="50" cy="60" rx="37" ry="30" fill="none" stroke="#EA580C" stroke-opacity=".35" stroke-width="2"/>'
    + '<ellipse cx="50" cy="60" rx="24" ry="29" fill="none" stroke="#C2410C" stroke-opacity=".42" stroke-width="2.4"/>'
    + '<ellipse cx="50" cy="60" rx="11" ry="28" fill="none" stroke="#C2410C" stroke-opacity=".36" stroke-width="2.4"/>'
    + '<path d="M31 56 L45 56 L38 44 Z M55 56 L69 56 L62 44 Z" fill="#3B1202"/>'
    + '<path d="M33 65 h34 l-4 10 c-3 4 -23 4 -26 0 z" fill="#3B1202"/>'
    + '</svg>';

  /* ---------- 蝙蝠剪影（fill 用 currentColor，颜色由 CSS 给） ---------- */
  var BAT = '<svg viewBox="0 0 120 58" aria-hidden="true">'
    + '<path fill="currentColor" d="M56 26 C48 12 34 8 6 14 C18 20 24 23 25 28 '
    +   'C19 30 13 35 11 42 C25 39 35 35 43 30 C48 27 53 28 56 31 Z"/>'
    + '<path fill="currentColor" d="M64 26 C72 12 86 8 114 14 C102 20 96 23 95 28 '
    +   'C101 30 107 35 109 42 C95 39 85 35 77 30 C72 27 67 28 64 31 Z"/>'
    + '<ellipse cx="60" cy="27" rx="9" ry="12" fill="currentColor"/>'
    + '<path fill="currentColor" d="M52 18 L48 6 L59 15 Z M68 18 L72 6 L61 15 Z"/>'
    + '</svg>';

  /* ---------- ① 顶部横幅 ---------- */
  function bar() {
    if (document.getElementById('hw-bar')) return;
    var b = document.createElement('div');
    b.id = 'hw-bar';
    b.innerHTML =
      '<span class="hw-pk">' + PUMPKIN + '</span>'
    + '<span class="hw-bar-t">Halloween</span>'
    + '<span class="hw-bar-jp">ハロウィーン</span>'
    + '<span class="hw-bar-sub">10 · 31</span>'
    + '<span class="hw-pk rev">' + PUMPKIN + '</span>'
    + '<button type="button" class="hw-x" aria-label="关闭节日装饰" title="关闭节日装饰">×</button>';

    b.querySelector('.hw-x').addEventListener('click', function (e) {
      e.stopPropagation();
      closeFest();
    });

    document.body.appendChild(b);
  }

  /* ---------- ② logo 后的小南瓜 ----------
     首页的 logo 是 <div class="text-xl">，其它页是 <a href="/">，两种都要认。 */
  function logoMark() {
    var logo = document.querySelector('header a[href="/"], header div.text-xl');
    if (!logo || logo.querySelector('#hw-mark')) return;
    var s = document.createElement('span');
    s.id = 'hw-mark';
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = PUMPKIN;
    logo.appendChild(s);
  }

  /* ---------- ③ 飘落的蝙蝠 / 小南瓜 ---------- */
  function dust() {
    if (document.getElementById('hw-dust')) return;
    var wrap = document.createElement('div');
    wrap.id = 'hw-dust';
    wrap.setAttribute('aria-hidden', 'true');
    document.body.appendChild(wrap);

    var N = window.innerWidth < 700 ? 8 : 14;
    for (var i = 0; i < N; i++) {
      var isBat = i % 3 !== 2;                    /* 两只蝙蝠配一只小南瓜 */
      var p = document.createElement('div');
      p.className = 'hw-p' + (isBat ? ' bat' : ' pk');

      var w = isBat ? (22 + Math.random() * 14) : (15 + Math.random() * 9);
      p.style.left = (Math.random() * 100) + '%';
      p.style.width = w.toFixed(1) + 'px';
      p.style.height = (isBat ? w * 0.483 : w).toFixed(1) + 'px';
      p.style.setProperty('--o', (isBat ? 0.30 + Math.random() * 0.30
                                       : 0.36 + Math.random() * 0.26).toFixed(2));
      p.style.setProperty('--dx', ((Math.random() * 2 - 1) * 90).toFixed(0) + 'px');
      p.style.setProperty('--rot', (isBat ? (Math.random() * 60 - 30)
                                          : (Math.random() * 200 + 180)).toFixed(0) + 'deg');
      p.style.animationDuration = (14 + Math.random() * 12).toFixed(1) + 's';
      p.style.animationDelay = (-Math.random() * 26).toFixed(1) + 's';
      p.innerHTML = isBat ? BAT : PUMPKIN;
      wrap.appendChild(p);
    }
  }

  /* ---------- ④ 页脚上方的紫橙细线 ---------- */
  function rule() {
    var foot = document.getElementById('site-footer');
    if (!foot) return;
    var prev = foot.previousElementSibling;
    if (prev && prev.classList && prev.classList.contains('hw-rule')) return;
    var r = document.createElement('div');
    r.className = 'hw-rule';
    r.setAttribute('aria-hidden', 'true');
    foot.parentNode.insertBefore(r, foot);
  }

  function boot() { bar(); logoMark(); dust(); rule(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
