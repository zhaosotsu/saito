/* ===== appearance.js —— 站内外观：只换墙纸 =====
   2026-11-16：撤掉液态玻璃与看板娘。入口从浮动小按钮移到
   右上角账号胶囊菜单（「外观 / 墙纸」），面板是普通不透明弹层。
   选择只存在本机：localStorage['wr:wall']。
   墙纸值：none | dog | chii | sanrio | perfume |
           media-dawn | media-blue | media-dongzhi | media-lotus */
(function () {
  'use strict';

  var WALL_KEY = 'wr:wall';
  var DEFAULT_WALL = 'dog';

  var WALLS = [
    { id: 'none',          label: 'Classic',  sub: '纯色' },
    { id: 'dog',           label: 'Line Dog', sub: '本地' },
    { id: 'chii',          label: 'Chiikawa', sub: '本地' },
    { id: 'sanrio',        label: 'Sanrio',   sub: '本地' },
    { id: 'perfume',       label: 'Perfume',  sub: '本地' },
    { id: 'media-dawn',    label: 'Dawn',     sub: 'Media' },
    { id: 'media-blue',    label: 'Blue',     sub: 'Media' },
    { id: 'media-dongzhi', label: 'Solstice', sub: 'Media' },
    { id: 'media-lotus',   label: 'Lotus',    sub: 'Media' }
  ];
  var VALID = {};
  WALLS.forEach(function (w) { VALID[w.id] = true; });

  function read(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }
  function normalize(v) {
    v = String(v || '');
    return VALID[v] ? v : DEFAULT_WALL;
  }

  var current = normalize(
    document.documentElement.getAttribute('data-wr-wall') || read(WALL_KEY, '')
  );

  function apply(wall, persist) {
    wall = normalize(wall);
    current = wall;
    var root = document.documentElement;
    root.setAttribute('data-wr-wall', wall);
    /* 旧版留下的玻璃开关一并清掉，避免残留样式继续生效 */
    root.classList.remove('wr-glass');
    root.removeAttribute('data-wr-glass');
    if (persist !== false) {
      write(WALL_KEY, wall);
      /* 写作台仍读 wr:theme；基础墙纸同步过去，老页面不会闪回默认 */
      if (wall === 'none' || /^media-/.test(wall)) write('wr:theme', 'dog');
      else write('wr:theme', wall);
    }
    syncUI();
    try {
      window.dispatchEvent(new CustomEvent('wr:wallchange', { detail: { wall: wall } }));
    } catch (e) {}
  }

  window.WR_APPEARANCE = {
    apply: function (wall, persist) { apply(wall, persist); },
    get: function () { return { wall: current }; },
    open: openPanel,
    close: closePanel
  };

  var layer = null;
  var panel = null;
  var lastFocus = null;

  function thumbOf(id) {
    if (id === 'none') return '';
    return '/assets/img/wall/thumb-' + (id === 'chii' ? 'chii' : id === 'sanrio' ? 'sanrio' : id === 'perfume' ? 'perfume' : id === 'dog' ? 'dog' : id.replace('media-', '')) + '.jpg';
  }

  function build() {
    if (layer) return;

    layer = document.createElement('div');
    layer.className = 'wr-ap-layer';
    layer.id = 'wr-ap-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML =
      '<div class="wr-ap-backdrop" data-wr-ap-close></div>' +
      '<section class="wr-ap" role="dialog" aria-modal="true" aria-labelledby="wr-ap-title">' +
        '<header class="wr-ap-head">' +
          '<div>' +
            '<h2 id="wr-ap-title">外观</h2>' +
            '<p>APPEARANCE</p>' +
          '</div>' +
          '<button type="button" class="wr-ap-x" aria-label="关闭" data-wr-ap-close>×</button>' +
        '</header>' +
        '<div class="wr-ap-body">' +
          '<div class="wr-ap-label"><span>墙纸</span><em>WALLPAPER</em></div>' +
          '<div class="wr-ap-grid" id="wr-ap-grid"></div>' +
          '<p class="wr-ap-note">只改变背景，不影响正文阅读。选择自动保存在这台设备上。</p>' +
        '</div>' +
        '<footer class="wr-ap-foot">' +
          '<button type="button" class="wr-ap-reset" id="wr-ap-reset">恢复默认</button>' +
          '<small>本机保存</small>' +
        '</footer>' +
      '</section>';

    panel = layer.querySelector('.wr-ap');
    var grid = layer.querySelector('#wr-ap-grid');

    WALLS.forEach(function (w) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'wr-ap-wall' + (w.id === 'none' ? ' classic' : '');
      b.setAttribute('data-wall', w.id);
      b.setAttribute('aria-pressed', 'false');
      var bg = thumbOf(w.id);
      b.innerHTML =
        '<i' + (bg ? ' style="background-image:url(\'' + bg + '\')"' : '') + '></i>' +
        '<span>' + w.label + '<em>' + w.sub + '</em></span>';
      grid.appendChild(b);
    });

    layer.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-wr-ap-close]')) closePanel();
    });
    grid.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-wall]') : null;
      if (!b) return;
      apply(b.getAttribute('data-wall'), true);
    });
    layer.querySelector('#wr-ap-reset').addEventListener('click', function () {
      apply('dog', true);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && layer.classList.contains('open')) closePanel();
    });

    document.body.appendChild(layer);
    syncUI();
  }

  function openPanel() {
    build();
    if (layer.classList.contains('open')) return;
    lastFocus = document.activeElement;
    layer.classList.add('open');
    layer.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('wr-ap-lock');
    syncUI();
    var x = layer.querySelector('.wr-ap-x');
    if (x) setTimeout(function () { x.focus(); }, 30);
  }

  function closePanel() {
    if (!layer || !layer.classList.contains('open')) return;
    layer.classList.remove('open');
    layer.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('wr-ap-lock');
    if (lastFocus && lastFocus.focus) {
      try { lastFocus.focus(); } catch (e) {}
    }
  }

  function syncUI() {
    if (!layer) return;
    var wall = current;
    Array.prototype.forEach.call(layer.querySelectorAll('[data-wall]'), function (b) {
      var on = b.getAttribute('data-wall') === wall;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function preload() {
    WALLS.forEach(function (w) {
      var src = thumbOf(w.id);
      if (!src) return;
      var img = new Image();
      img.src = src;
    });
  }

  function boot() {
    apply(current, false);
    /* 面板第一次打开前先把缩略图取回来，避免刚打开是一片灰块 */
    if (window.requestIdleCallback) window.requestIdleCallback(preload, { timeout: 2000 });
    else setTimeout(preload, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.addEventListener('storage', function (e) {
    if (e.key === WALL_KEY) apply(read(WALL_KEY, current), false);
  });
})();
