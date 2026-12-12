/* ===== article-danmaku.js —— 文章页视频弹幕（B 站风格） =====
   挂在 article-video.js 造出来的 .xv-card 上（只认主 .article 里的卡片）：
   · 控制条加一颗「弹」开关 + 一颗「发弹幕」胶囊
   · 舞台底部是发送条：输入框 + 发送 + 颜色 / 类型（滚动·顶·底）/ 速度 / 透明度
   · 弹幕层的位置由「当前时间」直接算：暂停自动停、拖进度自动对齐（不自己累计动画）
   · 数据：GET /api/danmaku?slug= / POST /api/danmaku（见 functions/api/danmaku.js）
   ★ 弹幕按**视频**存：第一个视频沿用文章 slug（老弹幕不丢），后面每个视频各自
     '#v-<视频地址 hash>' —— 以前整篇共用一个 slug，同一篇文章里几个视频的弹幕一模一样
   ★ 弹幕层一律 pointer-events:none，否则点不到播放键 */
(function () {
  'use strict';
  var ROOT = document.querySelector('.article');
  if (!ROOT) return;

  /* 文章 slug */
  var slugEl = document.querySelector('#comments-root[data-slug], #post-nav[data-slug]');
  var SLUG = slugEl ? (slugEl.getAttribute('data-slug') || '') : '';
  if (!SLUG) {
    var seg = location.pathname.replace(/\/+$/, '').split('/');
    SLUG = seg[seg.length - 1] || '';
  }
  SLUG = SLUG.replace(/\/+$/, '');
  if (!SLUG) return;

  var K_ON = 'xv-dm', K_SET = 'xv-dm-set';
  /* 触屏设备：聚焦输入框时不能 preventScroll（要让浏览器把输入框滚进键盘上方） */
  var TOUCH = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
  var DEF = { color: '#ffffff', mode: 'scroll', speed: 1, op: 1 };
  var COLORS = ['#ffffff', '#ff5c5c', '#ffa53b', '#ffd21e', '#7ee787', '#4cc9f0', '#8ab4f8', '#c792ea', '#ff9de2'];
  var SPEEDS = [{ v: 0.8, t: '慢' }, { v: 1, t: '中' }, { v: 1.35, t: '快' }];
  var OPS = [{ v: 1, t: '100%' }, { v: 0.78, t: '75%' }, { v: 0.5, t: '50%' }, { v: 0.25, t: '25%' }];
  var MODES = [{ v: 'scroll', t: '滚动' }, { v: 'top', t: '顶部' }, { v: 'bottom', t: '底部' }];

  function lsGet(k, dflt) {
    try { var s = localStorage.getItem(k); return s === null ? dflt : s; } catch (e) { return dflt; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var ON = lsGet(K_ON, '1') !== '0';
  var SET = (function () {
    var o = {}, i;
    for (i in DEF) if (Object.prototype.hasOwnProperty.call(DEF, i)) o[i] = DEF[i];
    try {
      var s = JSON.parse(lsGet(K_SET, '{}')) || {};
      if (COLORS.indexOf(s.color) >= 0) o.color = s.color;
      if (s.mode === 'scroll' || s.mode === 'top' || s.mode === 'bottom') o.mode = s.mode;
      if (typeof s.speed === 'number' && s.speed > 0) o.speed = s.speed;
      if (typeof s.op === 'number' && s.op >= 0 && s.op <= 1) o.op = s.op;
    } catch (e) {}
    return o;
  })();
  function saveSet() { lsSet(K_SET, JSON.stringify(SET)); }

  /* ============ 样式 ============ */
  var CSS =
    '.xd-layer{position:absolute;inset:0;z-index:3;display:none;overflow:hidden;pointer-events:none}'
  + '.xv-card.xd-on .xd-layer{display:block}'
  + '.xd-i{position:absolute;left:0;top:0;display:block;white-space:pre;font-weight:600;line-height:1.3;'
  +   'color:#fff;will-change:transform;transition:opacity .3s linear;'
  +   'text-shadow:0 1px 2px rgba(0,0,0,.62),0 0 3px rgba(0,0,0,.85)}'
  + '.xd-i.me{text-shadow:0 1px 2px rgba(0,0,0,.62),0 0 3px rgba(0,0,0,.85),0 0 8px rgba(255,255,255,.5)}'

    /* 发送条：贴在舞台底部；全屏时让开控制条
       ★ 用 visibility + opacity + transform 过渡，不要 display:none（那样弹出/消失都是硬切）
       ★ **不要再铺整条的黑色渐变** —— 那会把画面底部压成一块黑蒙版（用户：「好 low」）。
         改成整行一颗悬浮**毛玻璃胶囊**：底色 + 模糊都在胶囊自己身上，胶囊以外一点都不遮，
         跟画面、跟控制条互不打扰（B 站手机版也是这个路子）。
       ★ bottom 走 `--xv-barh`（article-video.js 实测的控制条高度，非全屏恒为 0）：
         全屏控制条是浮在画面上的，手机上还是**两排**（比一排高一大截），
         以前写死 74px → 发送条会压住「时间 / 进度」那一排（踩过）。 */
  + '.xd-input{position:absolute;left:0;right:0;bottom:var(--xv-barh,0px);z-index:8;padding:14px 16px;'
  +   'opacity:0;visibility:hidden;transform:translateY(14px);'
  +   'transition:opacity .22s cubic-bezier(.22,1,.36,1),transform .26s cubic-bezier(.22,1,.36,1),visibility .26s}'
  + '.xd-input.on{opacity:1;visibility:visible;transform:none}'
  + '.xv-card:fullscreen .xd-input{bottom:calc(var(--xv-barh,74px) + 12px + var(--xd-kb,0px));padding:14px 16px}'
    /* ★ 手机全屏里输入法一弹起来，控制条已经被压在键盘底下了 —— 这时只留 12px 呼吸、不再叠加
       --xv-barh，否则发送条会被顶到画面中间去（--xd-kb 由下面的 syncKb() 实测写入） */
  + '.xv-card:fullscreen.xd-kb .xd-input{bottom:calc(var(--xd-kb,0px) + 12px)}'
    /* 输入行：B 站网页版那种「小圆角工具条」，不是大胶囊。
       输入框占左侧，右侧依次是「发送」文字（低饱和钢蓝、无白底）、设置、关闭。
       ★ 尺寸：控件 30px + 上下各 5px + 1px 边框 ≈ 42px（手机 32 + 4 ≈ 42px，同高）。
       ★ 颜色只用两种：中性灰白 + 站内评论区的低饱和钢蓝（#a3b8ca 系），不再出现纯白大色块。 */
  + '.xd-row{display:flex;align-items:center;gap:2px;padding:5px 5px 5px 14px;border-radius:10px;'
  +   'background:rgba(23,24,27,.72);border:1px solid rgba(255,255,255,.08);'
  +   '-webkit-backdrop-filter:blur(18px) saturate(100%);backdrop-filter:blur(18px) saturate(100%);'
  +   'box-shadow:0 10px 26px -20px rgba(0,0,0,.6);transition:background .2s,border-color .2s}'
  + '.xd-row:focus-within{background:rgba(23,24,27,.82);border-color:rgba(163,184,202,.32)}'
  + '.xd-in{flex:1 1 auto;min-width:0;height:30px;padding:0;border:0;border-radius:0;font-family:inherit;'
  +   'font-size:13px;color:rgba(255,255,255,.9);background:transparent;'
  +   'outline:none;box-shadow:none;-webkit-appearance:none;appearance:none}'
    /* 聚焦时只亮工具条的 1px 描边，输入框自己不要画焦点环（有的浏览器会给 input 补一圈蓝色） */
  + '.xd-in:focus,.xd-in:focus-visible{outline:none;box-shadow:none}'
  + '.xd-in::placeholder{color:rgba(255,255,255,.34)}'
    /* 发送：文字按钮、无底（B 站网页版就是「发送」两个字）。
       颜色取站内评论区的低饱和钢蓝，hover 才浮一层很淡的底；高度比输入框再矮 2px。
       ★ 别再改回白底圆钮 / 白底胶囊 —— 用户明确说过「太壮」「不协调」。 */
  + '.xd-send{flex:0 0 auto;height:28px;padding:0 9px;border:0;border-radius:6px;'
  +   'background:transparent;color:#a3b8ca;'
  +   'font-family:inherit;font-size:13px;font-weight:500;letter-spacing:.02em;cursor:pointer;'
  +   'transition:background .18s,color .18s,opacity .2s}'
  + '.xd-send:hover{background:rgba(163,184,202,.14);color:#d7e1ea}'
  + '.xd-send:active{background:rgba(163,184,202,.2)}'
  + '.xd-send:focus-visible{outline:2px solid rgba(163,184,202,.55);outline-offset:1px}'
  + '.xd-send[disabled]{opacity:.4;cursor:default}'
    /* 齿轮 / 关闭：默认只有灰色图标，悬停才浮一层很淡的底 */
  + '.xd-ico{flex:0 0 auto;width:30px;height:30px;padding:0;border:0;border-radius:8px;cursor:pointer;'
  +   'background:transparent;color:rgba(255,255,255,.58);'
  +   'display:inline-flex;align-items:center;justify-content:center;'
  +   'transition:background .18s,color .18s}'
  + '.xd-ico:hover{background:rgba(255,255,255,.08);color:rgba(255,255,255,.9)}'
  + '.xd-ico.on{background:rgba(163,184,202,.16);color:#c9d7e3}'
  + '.xd-ico svg{width:15px;height:15px;display:block}'

    /* 设置面板（点齿轮展开，再点收起）
       ★ 同样不能用 display:none —— 面板高度也要跟着动，所以用 max-height + padding/margin 一起过渡
       ★★ 必须显式写 display:block：这个面板是 document.createElement('span') 造的，不写就是**行内盒**，
          行内盒上 max-height / overflow / transform 全都**不生效**，背景和边框还会被「行内盒被块级子元素
          切开」拆成几段 —— 表现就是「元素位置怪怪的、展开动画缺一截」（用户反馈过）。
          同文件的 .xd-layer / .xd-tip / .xd-input 都是 position:absolute（absolute 会顺带块化）才没这个问题，
          别照抄它们省掉 display。 */
  + '.xd-set{display:block;text-align:left;width:min(320px,100%);margin:0 0 0 auto;padding:0 12px;max-height:0;overflow:hidden;border-radius:10px;'
  +   'border:1px solid rgba(255,255,255,.08);background:rgba(24,25,28,.94);'
  +   '-webkit-backdrop-filter:blur(20px) saturate(100%);backdrop-filter:blur(20px) saturate(100%);'
  +   'box-shadow:0 18px 40px -26px rgba(0,0,0,.85);'
  +   'opacity:0;visibility:hidden;transform:translateY(-6px);'
  +   'transition:max-height .3s cubic-bezier(.22,1,.36,1),margin .3s cubic-bezier(.22,1,.36,1),'
  +   'padding .3s cubic-bezier(.22,1,.36,1),opacity .22s cubic-bezier(.22,1,.36,1),'
  +   'transform .26s cubic-bezier(.22,1,.36,1),visibility .3s}'
  + '.xd-set.on{margin-top:8px;padding:10px 12px 11px;max-height:320px;opacity:1;visibility:visible;transform:none}'
    /* 一行 = 「标签 + 选项」。标签列**固定宽度**，各行选项才会左边对齐 ——
       以前手机上是 width:auto：颜色 2 个字、透明度 3 个字，两行的选项起点就差了一个字的宽度（歪的就是这里） */
  + '.xd-srow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:3px 0}'
  + '.xd-srow em{flex:0 0 42px;width:42px;font-style:normal;font-size:11.5px;color:rgba(255,255,255,.42)}'
  + '.xd-pill{height:26px;padding:0 11px;border-radius:6px;border:1px solid rgba(255,255,255,.12);'
  +   'background:transparent;color:rgba(255,255,255,.62);font-family:inherit;font-size:11.5px;cursor:pointer;'
  +   'transition:background .18s,color .18s,border-color .18s}'
  + '.xd-pill:hover{border-color:rgba(255,255,255,.28);color:rgba(255,255,255,.86)}'
    /* 选中不再用整块纯白（一列白胶囊太扎眼），改成低饱和钢蓝底 + 浅蓝字 */
  + '.xd-pill.on{background:rgba(163,184,202,.2);border-color:rgba(163,184,202,.42);color:#d6e2ec;font-weight:500}'
  + '.xd-dot{width:18px;height:18px;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.28);'
  +   'cursor:pointer;transition:transform .18s}'
  + '.xd-dot:hover{transform:scale(1.12)}'
    /* 选中色点：深色间隔 + 白细环（不要粗白描边） */
  + '.xd-dot.on{box-shadow:0 0 0 2px rgba(24,25,28,.95),0 0 0 3px rgba(255,255,255,.8)}'
  + '.xd-count{margin-left:auto;font-size:11.5px;color:rgba(255,255,255,.4);font-variant-numeric:tabular-nums}'

    /* 提示气泡：跟着控制条高度走（全屏时它在画面里，非全屏时 --xv-barh 是 0），
       键盘弹起来时也要一起往上让，否则「弹幕已发送」正好藏在键盘后面。
       ★ 96px 不是随手写的：全屏时发送条顶边 = --xv-barh + 12 + 70（桌面总高 14+42+14）
         = --xv-barh + 82，这里留 14px 间隙；改成 72 会被发送条压住一截。 */
  + '.xd-tip{position:absolute;left:50%;bottom:calc(var(--xv-barh,0px) + 96px + var(--xd-kb,0px));z-index:9;'
  +   'transform:translate(-50%,6px);'
  +   'padding:6px 13px;border-radius:999px;background:rgba(17,19,22,.9);color:#fff;font-size:12px;'
  +   'white-space:nowrap;opacity:0;pointer-events:none;'
  +   'transition:opacity .2s ease,transform .24s cubic-bezier(.22,1,.36,1)}'
  + '.xd-tip.on{opacity:1;transform:translate(-50%,0)}'

    /* 控制条上那两颗：弹幕开关 + 发弹幕 */
  + '.xd-btn.on{opacity:1;font-weight:700}'
  + '.xd-write{display:inline-flex;align-items:center;gap:4px;height:25px;padding:0 10px;border-radius:999px;'
  +   'border:1px solid rgba(15,23,42,.1);background:rgba(15,23,42,.045);color:#1c1c1e;font-family:inherit;'
  +   'font-size:11px;line-height:1;cursor:pointer;white-space:nowrap;'
  +   'transition:background .2s,color .2s,border-color .2s,transform .2s}'
  + '.dark .xd-write{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.12);color:#f2f2f7}'
  + '.xd-write:hover{background:rgba(15,23,42,.09)}'
  + '.dark .xd-write:hover{background:rgba(255,255,255,.16)}'
  + '.xd-write:active{transform:scale(.94)}'
  + '.xd-write.on{background:#1c1c1e;border-color:#1c1c1e;color:#fff}'
  + '.dark .xd-write.on{background:rgba(245,245,247,.9);border-color:transparent;color:#111}'
  + '.xv-card:fullscreen .xd-write{border-color:rgba(255,255,255,.2);background:rgba(255,255,255,.1);color:#fff}'

  + '@media(max-width:520px){'
    /* 输入框字号给到 16px：手机上看得清，也躲开 iOS「聚焦小于 16px 的输入框就放大整页」的老毛病 */
  +   '.xd-in{font-size:16px;height:32px;padding:0}.xd-send{height:30px;padding:0 8px}'
  +   '.xd-ico{width:30px;height:30px}'
    /* 手机：控件 32 + 上下各 4px + 1px 边框 ≈ 42px，跟桌面同高，别贴边 */
  +   '.xd-row{gap:2px;padding:4px 4px 4px 12px}'
  +   '.xd-input{padding:12px 10px}'
    /* 手机上设置面板铺满整行（固定 320px 会让左边空一大片） */
  +   '.xd-set{width:100%}'
    /* 控制条两排的排位（order 7 / 8）写在 article-video.js 的手机区块里，这里只管尺寸 */
  +   '.xd-write{height:28px;padding:0 12px;font-size:11px}'   /* 手机上是撑满中间的那一段，高度跟按钮齐平 */
    /* 窄屏：标签列收窄、间距收紧（★ 标签列**仍然是固定宽度**，各行选项照样对齐），
       让最挤的「9 个颜色点」那一行在 320px 小屏上也不换行 */
  +   '.xd-srow{gap:6px;padding:2px 0}'
  +   '.xd-srow em{flex-basis:38px;width:38px}'
  +   '.xd-dot{width:18px;height:18px}'
  +   '.xd-pill{height:26px;padding:0 10px}'
  +   '.xd-set.on{max-height:300px}'
  + '}';

  if (!document.getElementById('xd-css')) {
    var stc = document.createElement('style');
    stc.id = 'xd-css';
    stc.textContent = CSS;
    document.head.appendChild(stc);
  }

  /* ============ 手机全屏 + 输入法（键盘）让位 ============
     ★ 现象（用户反馈）：全屏里点发送条，输入法一弹起来就把输入框整个盖住，看不见自己在打什么。
       原因：全屏元素铺满整屏，发送条是 position:absolute;bottom:0(+控制条高度) 的 ——
             而键盘是**浮在画面上**的（布局视口不会变矮），所以发送条还留在屏幕最底下、正好藏在键盘后面。
       解法：用 visualViewport 量出「屏幕底部被键盘挡住的高度」，写进卡片上的 --xd-kb，
             CSS 里发送条的 bottom 加上它，输入框就自动升到键盘上方（收键盘后量出来是 0，自己落回去）。
       ★ 只在全屏里生效：非全屏时页面本身能滚，浏览器会把聚焦的输入框滚进视野（那边交给 focus 的默认行为）。 */
  function isFs(card) {
    var el = document.fullscreenElement || document.webkitFullscreenElement;
    return !!(el && (el === card || (el.contains && el.contains(card))));
  }
  function syncKb(card, st) {
    if (!card || !st || !st.ui) return;
    var vv = window.visualViewport, kb = 0;
    if (vv && isFs(card)) {
      /* 用**舞台矩形**和视觉视口比，比用 innerHeight 稳：
         布局视口跟着键盘变矮（resizes-content）时这里算出来正好是 0，不会重复让位。 */
      var r = st.stage.getBoundingClientRect();
      kb = Math.round(r.bottom - ((vv.offsetTop || 0) + vv.height));
      if (kb < 24) kb = 0;                                    /* 量出来的零头 / 桌面全屏，忽略 */
      var cap = Math.round(r.height - (st.ui.el.offsetHeight || 0) - 8);
      if (cap > 0 && kb > cap) kb = cap;                      /* 别把发送条顶出舞台 */
    }
    if (card.__xdKb === kb) return;
    card.__xdKb = kb;
    card.style.setProperty('--xd-kb', kb + 'px');
    card.classList.toggle('xd-kb', kb > 0);                   /* 键盘开着 → 不再为控制条让位（它在键盘后面） */
  }
  function syncKbAll() {
    var cards = ROOT.querySelectorAll('.xv-card'), i;
    for (i = 0; i < cards.length; i++) if (cards[i].__xd) syncKb(cards[i], cards[i].__xd);
  }
  /* 键盘是**动画**弹出来的（视觉视口要几百毫秒才稳定）→ 多量几次；事件本身用 rAF 合并 */
  function syncKbSoon(card) {
    syncKb(card, card.__xd);
    var at = [100, 280, 560, 900];
    for (var i = 0; i < at.length; i++) {
      setTimeout(function () { syncKb(card, card.__xd); }, at[i]);
    }
  }
  var kbTick = 0;
  function onViewportChange() {
    if (kbTick) return;
    kbTick = requestAnimationFrame(function () { kbTick = 0; syncKbAll(); });
  }
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', function () { onViewportChange(); setTimeout(syncKbAll, 300); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onViewportChange);
    window.visualViewport.addEventListener('scroll', onViewportChange);
  }
  document.addEventListener('fullscreenchange', function () { syncKbAll(); setTimeout(syncKbAll, 150); });
  document.addEventListener('webkitfullscreenchange', function () { syncKbAll(); setTimeout(syncKbAll, 150); });

  /* ============ 图标 / 数据 ============ */
  var ST = ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  var ICON_GEAR = '<svg viewBox="0 0 24 24"' + ST + '><circle cx="12" cy="12" r="3.1"/>'
                + '<path d="M12 2.6h0a1.9 1.9 0 0 1 1.9 1.9v.3a1.4 1.4 0 0 0 2.2 1l.2-.2a1.9 1.9 0 1 1 2.7 2.7l-.2.2a1.4 1.4 0 0 0 1 2.2h.3a1.9 1.9 0 1 1 0 3.8h-.3a1.4 1.4 0 0 0-1 2.2l.2.2a1.9 1.9 0 1 1-2.7 2.7l-.2-.2a1.4 1.4 0 0 0-2.2 1v.3a1.9 1.9 0 1 1-3.8 0v-.3a1.4 1.4 0 0 0-2.2-1l-.2.2a1.9 1.9 0 1 1-2.7-2.7l.2-.2a1.4 1.4 0 0 0-1-2.2h-.3a1.9 1.9 0 1 1 0-3.8h.3a1.4 1.4 0 0 0 1-2.2l-.2-.2a1.9 1.9 0 1 1 2.7-2.7l.2.2a1.4 1.4 0 0 0 2.2-1v-.3A1.9 1.9 0 0 1 12 2.6z"/></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24"' + ST + '><path d="M18 6L6 18M6 6l12 12"/></svg>';

  /* ★ 弹幕池按 slug 分开存。以前 LIST / LOADING / READY 是三个**全局**变量：
     同一篇文章里第 2、第 3 个视频都从同一个池里取 → 几个视频的弹幕完全一样。
     现在每个 slug 一份 { list, p, ready }，互不干扰。 */
  var POOLS = Object.create(null);
  function poolOf(slug) {
    if (!POOLS[slug]) POOLS[slug] = { list: null, p: null, ready: true };
    return POOLS[slug];
  }
  function load(slug) {
    var pool = poolOf(slug);
    if (pool.p) return pool.p;
    pool.p = fetch('/api/danmaku?slug=' + encodeURIComponent(slug))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        pool.ready = !!(d && d.ready !== false);
        pool.list = (d && d.list) || [];
        pool.list.sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
        return pool.list;
      })
      .catch(function () { pool.ready = false; pool.list = []; return pool.list; });
    return pool.p;
  }

  /* 视频地址：article-video.js 一般会在卡片上留一份 __xvSrc，
     但卡片被 read-mode 重建过就可能丢，所以要能从 <video> / <source> 自己读 */
  function vSrc(v) {
    var s = v.getAttribute('src');
    if (!s) { var c = v.querySelector('source'); s = c ? c.getAttribute('src') : ''; }
    return s || v.currentSrc || '';
  }
  /* 稳定短哈希（djb2 → base36）：同一段视频地址永远得到同一串，
     所以正文里换顺序 / 插新视频都不会把弹幕串到别的视频上 */
  function hashStr(s) {
    var h = 5381, i;
    s = String(s || '');
    for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  /* 这张卡片的弹幕 slug：
       · 第一个视频 → 直接用文章 slug（单视频文章行为完全不变，已发布的弹幕一条都不丢）
       · 后面的视频 → 文章 slug + '#v-<视频地址 hash>'，各自独立
     读不到视频地址就退回序号 —— 宁可换个位置就换一组，也不要几个视频共用一堆弹幕 */
  function dmSlugOf(card, v, idx) {
    if (!idx) return SLUG;
    var src = card.__xvSrc || vSrc(v);
    return SLUG + '#v-' + (src ? hashStr(src) : 'i' + idx);
  }
  /* 按时间插到列表里（发完立刻能在本地看到，不用刷新） */
  function insertSorted(list, it) {
    var lo = 0, hi = list.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if ((list[mid].t || 0) <= it.t) lo = mid + 1; else hi = mid; }
    list.splice(lo, 0, it);
  }

  /* ============ 发送条 / 设置面板 ============ */
  function setHtml() {
    var out = '<span class="xd-srow"><em>颜色</em>', i;
    for (i = 0; i < COLORS.length; i++) {
      out += '<button type="button" class="xd-dot' + (SET.color === COLORS[i] ? ' on' : '') + '"'
          +  ' data-c="' + COLORS[i] + '" style="background:' + COLORS[i] + '"'
          +  ' aria-label="颜色 ' + COLORS[i] + '"></button>';
    }
    out += '</span><span class="xd-srow"><em>类型</em>';
    for (i = 0; i < MODES.length; i++) {
      out += '<button type="button" class="xd-pill' + (SET.mode === MODES[i].v ? ' on' : '') + '"'
          +  ' data-m="' + MODES[i].v + '">' + MODES[i].t + '</button>';
    }
    out += '</span><span class="xd-srow"><em>速度</em>';
    for (i = 0; i < SPEEDS.length; i++) {
      out += '<button type="button" class="xd-pill' + (SET.speed === SPEEDS[i].v ? ' on' : '') + '"'
          +  ' data-s="' + SPEEDS[i].v + '">' + SPEEDS[i].t + '</button>';
    }
    out += '</span><span class="xd-srow"><em>透明度</em>';
    for (i = 0; i < OPS.length; i++) {
      out += '<button type="button" class="xd-pill' + (SET.op === OPS[i].v ? ' on' : '') + '"'
          +  ' data-o="' + OPS[i].v + '">' + OPS[i].t + '</button>';
    }
    out += '</span><span class="xd-srow"><em>弹幕数</em><span class="xd-count">0 条</span></span>';
    return out;
  }
  function buildInput() {
    var wrap = document.createElement('span');
    wrap.className = 'xd-input';
    var row = document.createElement('span');
    row.className = 'xd-row';
    var input = document.createElement('input');
    input.className = 'xd-in'; input.type = 'text'; input.maxLength = 50;
    input.placeholder = TOUCH ? '发个弹幕呗～' : '发个弹幕呗～（回车发送）';   /* 手机上没有回车键，有「发送」按钮 */
    input.setAttribute('aria-label', '弹幕内容');
    input.setAttribute('enterkeyhint', 'send');      /* 手机键盘右下角那颗键显示「发送」，别是「换行」 */
    var sendB = document.createElement('button');
    sendB.type = 'button'; sendB.className = 'xd-send';
    sendB.textContent = '发送';
    sendB.setAttribute('aria-label', '发送弹幕');
    sendB.title = '发送（回车）';
    var gear = document.createElement('button');
    gear.type = 'button'; gear.className = 'xd-ico'; gear.innerHTML = ICON_GEAR; gear.setAttribute('aria-label', '弹幕设置');
    gear.setAttribute('aria-expanded', 'false');
    var closeB = document.createElement('button');
    closeB.type = 'button'; closeB.className = 'xd-ico'; closeB.innerHTML = ICON_X; closeB.setAttribute('aria-label', '收起输入框');
    row.appendChild(input); row.appendChild(sendB); row.appendChild(gear); row.appendChild(closeB);
    var set = document.createElement('span');
    set.className = 'xd-set';
    set.innerHTML = setHtml();
    /* ★ 面板放在输入行**上面**（发送条是贴着底边的，这样展开时输入行不会跳）
       ★ 顺序必须是 set → row，别调换 */
    wrap.appendChild(set);
    wrap.appendChild(row);
    return { el: wrap, input: input, send: sendB, gear: gear, close: closeB, set: set };
  }

  /* ============ 渲染引擎 ============
     位置 = f(当前时间)，不是自己累计的动画：
       滚动弹幕 x = 舞台宽 −(当前时间 − 这条弹幕的时间)× 速度
     所以暂停自动停住、拖进度自动对齐、切回标签页也不会「整屏弹幕飞出去」。 */
  function measure(st) {
    var w = st.stage.clientWidth || 640;
    st.W = w;
    st.H = st.stage.clientHeight || Math.round(w * 9 / 16);
    st.fs = Math.max(13, Math.min(22, Math.round(w / 46)));     /* 字号跟播放器宽度走 */
    st.laneH = Math.round(st.fs * 1.62);
    st.dur = 9 / (SET.speed || 1);                              /* 划过屏幕的秒数：慢 ≈11.3s / 中 9s / 快 ≈6.7s */
  }
  function laneFor(st, it, w) {
    var cur = st.v.currentTime || 0;
    var n = Math.max(1, Math.min(24, Math.floor((st.H - 10) / st.laneH)));
    var i, best = 0, bestAt = Infinity;
    if (it.mode === 'scroll') {
      var px = (st.W + w) / st.dur;                             /* px / 秒 */
      var enter = (w + 12) / px;                                /* 尾巴完全进屏需要多久 */
      for (i = 0; i < n; i++) {
        var f = st.laneAt[i] || 0;
        if (f <= cur) { best = i; bestAt = f; break; }
        if (f < bestAt) { bestAt = f; best = i; }               /* 全占满 → 挑最早空出来的那条（允许轻微重叠） */
      }
      st.laneAt[best] = cur + enter;
      return { y: 6 + best * st.laneH };
    }
    /* 顶部 / 底部：各占一轨 5 秒，占满就先不上屏 */
    for (i = 0; i < Math.min(n, 6); i++) {
      var key = (it.mode === 'top' ? 't' : 'b') + i;
      if ((st.laneFix[key] || 0) <= cur) {
        st.laneFix[key] = cur + 5;
        return it.mode === 'top' ? { y: 6 + i * st.laneH } : { y: Math.max(6, st.H - 8 - (i + 1) * st.laneH) };
      }
    }
    return null;
  }
  function fire(st, it) {
    if (it.__live || !st.W) return;
    var el = document.createElement('span');
    el.className = 'xd-i' + (it.__mine ? ' me' : '');
    el.textContent = String(it.text == null ? '' : it.text);
    el.style.color = it.color || '#ffffff';
    el.style.fontSize = st.fs + 'px';
    st.layer.appendChild(el);
    var w = el.offsetWidth || Math.max(20, el.textContent.length * st.fs * 0.95);
    var lane = laneFor(st, it, w);
    if (!lane) { st.layer.removeChild(el); return; }
    it.__live = true;
    st.live.push({ it: it, el: el, w: w, y: lane.y, px: (st.W + w) / st.dur, fixed: it.mode !== 'scroll' });
  }
  function drop(st, i) {
    var e = st.live[i];
    e.it.__live = false;
    if (e.el.parentNode) e.el.parentNode.removeChild(e.el);
    st.live.splice(i, 1);
  }
  function clearLive(st) {
    for (var i = st.live.length - 1; i >= 0; i--) drop(st, i);
    st.laneAt = {}; st.laneFix = {};
  }
  function paint(st, cur) {
    for (var i = st.live.length - 1; i >= 0; i--) {
      var e = st.live[i], x;
      if (e.fixed) {
        var age = cur - e.it.t;
        if (age > 5) { drop(st, i); continue; }
        x = Math.max(6, (st.W - e.w) / 2);
        e.el.style.opacity = age > 4.4 ? '0' : '';
      } else {
        x = st.W - (cur - e.it.t) * e.px;
        if (x + e.w < -10) { drop(st, i); continue; }
      }
      e.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + e.y + 'px,0)';
    }
  }
  /* 拖进度 / 切回标签页：清屏 + 指针挪到当前时间 + 补一波「按时间还该在屏幕上」的弹幕
     ★ 顶部 / 底部弹幕寿命 5 秒、滚动弹幕 9 秒，两种都要补 ——
       只补滚动的话，切回标签页 / 一次大跳转会让顶部底部弹幕凭空消失。 */
  function resync(st, cur) {
    clearLive(st);
    var list = st.list || [], i = 0;
    while (i < list.length && list[i].t < cur - 0.05) i++;
    st.idx = i;
    for (var k = i - 1; k >= 0; k--) {
      var it = list[k];
      var back = cur - it.t;
      if (back > 9) break;                                  /* 列表按时间升序，再往前都不可能还在屏上 */
      if (back <= (it.mode === 'scroll' ? 9 : 5)) fire(st, it);
    }
  }
  function step(st) {
    var cur = st.v.currentTime || 0;
    if (st.last >= 0 && (cur < st.last - 0.35 || cur > st.last + 2.5)) resync(st, cur);
    st.last = cur;
    var list = st.list || [];
    while (st.idx < list.length && list[st.idx].t <= cur + 0.06) { fire(st, list[st.idx]); st.idx++; }
    paint(st, cur);
  }
  function loop(card) {
    var st = card.__xd;
    if (!st || st.raf || !card.parentNode) return;
    st.raf = requestAnimationFrame(function () {
      st.raf = 0;
      if (!card.parentNode) return;
      step(st);
      if (st.on && !st.v.paused && !st.v.ended) loop(card);
    });
  }

  /* ============ 开关 / 发送条 / 发送 ============ */
  function paintSetCount(st) {
    var c = st.ui.set.querySelector('.xd-count');
    if (c) c.textContent = ((st.list || []).length) + ' 条';
  }
  function toast(st, txt) {
    st.tip.textContent = txt;
    st.tip.classList.add('on');
    clearTimeout(st.__tipT);
    st.__tipT = setTimeout(function () { st.tip.classList.remove('on'); }, 1700);
  }
  function openInput(card, st, focus) {
    if (!st.on) setOn(card, true);
    st.ui.el.classList.add('on');          /* ★ article-video.js 的 uiShow() 会看这个类：输入时不自动收控制条 */
    st.write.classList.add('on');
    if (focus) {
      /* ★ 触屏上别再用 preventScroll：键盘弹起来时得让浏览器把输入框滚进视野（非全屏那条路靠它）；
         桌面保持 preventScroll，免得点一下「发弹幕」页面就跳走 */
      try { st.ui.input.focus(TOUCH ? undefined : { preventScroll: true }); }
      catch (e) { try { st.ui.input.focus(); } catch (e2) {} }
    }
    syncKbSoon(card);                      /* ★ 键盘马上弹起来 → 跟着量几次，全屏里把发送条顶到键盘上方 */
  }
  function closeInput(card, st) {
    st.ui.el.classList.remove('on');
    st.ui.set.classList.remove('on');
    if (st.ui.gear) { st.ui.gear.classList.remove('on'); st.ui.gear.setAttribute('aria-expanded', 'false'); }
    st.write.classList.remove('on');
    syncKbSoon(card);                      /* 键盘也会跟着收 → 让 --xd-kb 归零，发送条落回原位 */
  }
  function setOn(card, on) {
    var st = card.__xd;
    if (!st) return;
    st.on = !!on;
    ON = st.on;
    lsSet(K_ON, st.on ? '1' : '0');
    card.classList.toggle('xd-on', st.on);
    st.btn.classList.toggle('on', st.on);
    if (st.on) enable(card, st);
    else {
      clearLive(st);
      if (st.ui.el.classList.contains('on')) closeInput(card, st);
    }
  }
  function enable(card, st) {
    var pool = poolOf(st.slug);
    st.pool = pool;
    load(st.slug).then(function (list) {
      if (!card.parentNode || !card.__xd) return;
      st.list = pool.list || list || [];
      st.idx = 0; st.last = -1;
      measure(st);
      resync(st, st.v.currentTime || 0);
      step(st);
      loop(card);
      paintSetCount(st);
    });
  }
  function onSetClick(card, st, e) {
    var t = e.target, b;
    if (!t || !t.closest) return;
    if ((b = t.closest('.xd-dot'))) SET.color = b.getAttribute('data-c');
    else if ((b = t.closest('[data-m]'))) SET.mode = b.getAttribute('data-m');
    else if ((b = t.closest('[data-s]'))) SET.speed = parseFloat(b.getAttribute('data-s')) || 1;
    else if ((b = t.closest('[data-o]'))) { SET.op = parseFloat(b.getAttribute('data-o')); if (isNaN(SET.op)) SET.op = 1; }
    else return;
    e.stopPropagation();
    saveSet();
    st.layer.style.opacity = String(SET.op);
    measure(st);
    paintSet(st);          /* ★ 只刷选中态：重建 innerHTML 会把展开/收起过渡打断 */
    step(st);
  }
  /* 刷设置面板的选中态（不重建 DOM） */
  function paintSet(st) {
    var box = st.ui.set;
    if (!box) return;
    var i, el, els = box.querySelectorAll('.xd-dot');
    for (i = 0; i < els.length; i++) {
      el = els[i];
      el.classList.toggle('on', el.getAttribute('data-c') === SET.color);
    }
    els = box.querySelectorAll('.xd-pill');
    for (i = 0; i < els.length; i++) {
      el = els[i];
      var on;
      if (el.hasAttribute('data-m')) on = (el.getAttribute('data-m') === SET.mode);
      else if (el.hasAttribute('data-s')) on = (parseFloat(el.getAttribute('data-s')) === SET.speed);
      else on = (parseFloat(el.getAttribute('data-o')) === SET.op);
      el.classList.toggle('on', on);
    }
    paintSetCount(st);
  }
  function send(card, st) {
    var v = st.v, ui = st.ui, pool = poolOf(st.slug);
    var txt = String(ui.input.value || '').replace(/[\r\n\t]+/g, ' ').trim();
    if (!txt) { toast(st, '先写点啥再发～'); return; }
    if (txt.length > 50) { toast(st, '弹幕最多 50 个字'); return; }
    if (!pool.ready) { toast(st, '弹幕服务还没准备好，稍后再试'); return; }
    ui.send.disabled = true;
    var nick = '';
    try { nick = localStorage.getItem('blog_nick') || ''; } catch (e) {}
    var body = { slug: st.slug, t: Math.max(0, v.currentTime || 0), text: txt, color: SET.color, mode: SET.mode };
    if (nick) body.nick = nick;            /* 没有昵称就让后端按匿名处理 */
    fetch('/api/danmaku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (d) { return { ok: r.ok, d: d || {} }; });
    }).then(function (res) {
      ui.send.disabled = false;
      if (!res.ok || res.d.ok === false) { toast(st, res.d.error || '发送失败'); return; }
      var it = res.d.item || { t: body.t, text: txt, mode: SET.mode, color: SET.color };
      if (typeof it.t !== 'number') it.t = body.t;
      it.__mine = true;
      if (!st.list) st.list = pool.list || [];
      insertSorted(st.list, it);           /* ★ 只进这个视频的池：同页别的视频看不到它 */
      ui.input.value = '';
      closeInput(card, st);
      if (st.on) {
        measure(st);
        if (it.t <= (v.currentTime || 0) + 0.25) { it.__live = false; fire(st, it); paint(st, v.currentTime || 0); }
        paintSetCount(st);
      }
      toast(st, '弹幕已发送');
    }).catch(function () {
      ui.send.disabled = false;
      toast(st, '网络错误，发送失败');
    });
  }

  /* ============ 装配 ============ */
  function bind(card, st) {
    var v = st.v, ui = st.ui;

    st.btn.addEventListener('click', function () { setOn(card, !st.on); });
    st.write.addEventListener('click', function () { openInput(card, st, true); });
    ui.close.addEventListener('click', function () { closeInput(card, st); });
    ui.gear.addEventListener('click', function () {
      var on = ui.set.classList.toggle('on');
      ui.gear.classList.toggle('on', on);
      ui.gear.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) paintSet(st);
    });
    ui.send.addEventListener('click', function () { send(card, st); });
    ui.set.addEventListener('click', function (e) { onSetClick(card, st, e); });
    ui.input.addEventListener('keydown', function (e) {
      e.stopPropagation();                 /* ★ 别让空格 / 回车冒泡到播放器的快捷键 */
      if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); send(card, st); }
      else if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); closeInput(card, st); }
    });
    /* 失焦 → 键盘收起（也可能只是点到别处）→ 重新量一次，把 --xd-kb 归零 */
    ui.input.addEventListener('blur', function () { syncKbSoon(card); });
    /* 点别处收起输入条 */
    document.addEventListener('click', function (e) {
      if (!ui.el.classList.contains('on')) return;
      var t = e.target;
      if (t && t.closest && t.closest('.xd-input, .xd-write')) return;
      closeInput(card, st);
    });

    /* 视频事件：播放推进、暂停停住、拖进度重排 */
    v.addEventListener('play', function () { if (st.on) { enable(card, st); loop(card); } });
    v.addEventListener('timeupdate', function () { if (st.on) step(st); });
    v.addEventListener('seeking', function () { if (st.on) { measure(st); resync(st, v.currentTime || 0); step(st); } });
    v.addEventListener('ended', function () { if (st.on) { step(st); loop(card); } });
    window.addEventListener('resize', function () { if (st.on) { measure(st); step(st); } });
    var refit = function () { if (st.on) { measure(st); step(st); } };     /* 全屏切换 → 舞台尺寸变了 */
    document.addEventListener('fullscreenchange', refit);
    document.addEventListener('webkitfullscreenchange', refit);

    /* 键盘 d = 打开发送条（输入框里不算） */
    card.addEventListener('keydown', function (e) {
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'd' || e.key === 'D') { e.preventDefault(); openInput(card, st, true); }
    });
  }

  function init(card) {
    if (card.__xd) return;                            /* 这个元素已经装过了 */
    var stage = card.querySelector('.xv-stage');
    var v = card.querySelector('video');
    var bar = card.querySelector('.xv-bar');
    if (!stage || !v || !bar) return;                 /* 不是视频卡片 */
    /* ★ article-video.js 的卡片会被 read-mode.js 用**旧快照**整块重写 innerHTML，
       而那份快照里已经含我们加过的 DOM —— 还原出来的是**新元素**（没有任何监听），
       所以这里要先把残骸清掉再重建，否则「开关还在、点了没反应」。 */
    var junk = card.querySelectorAll('.xd-layer, .xd-input, .xd-write, .xd-btn');
    for (var j = 0; j < junk.length; j++) if (junk[j].parentNode) junk[j].parentNode.removeChild(junk[j]);

    /* 这是文章里的第几个视频 —— 决定弹幕 slug（见 dmSlugOf）。
       只数**真的有 video** 的卡片：被重建过的残卡不该把序号顶歪。 */
    var cards = ROOT.querySelectorAll('.xv-card'), vi = 0, seen = 0, ci;
    for (ci = 0; ci < cards.length; ci++) {
      if (!cards[ci].querySelector('video')) continue;
      if (cards[ci] === card) { vi = seen; break; }
      seen++;
    }

    var st = {
      card: card, v: v, stage: stage, bar: bar, on: ON,
      slug: dmSlugOf(card, v, vi),
      live: [], idx: 0, raf: 0, last: -1, W: 0, H: 0, fs: 16, laneH: 26, dur: 9,
      laneAt: {}, laneFix: {}
    };

    var layer = document.createElement('span');
    layer.className = 'xd-layer';
    layer.style.opacity = String(SET.op);
    stage.appendChild(layer);
    var tip = document.createElement('span');
    tip.className = 'xd-tip';
    stage.appendChild(tip);
    st.layer = layer;
    st.tip = tip;

    var ui = buildInput();
    st.ui = ui;
    stage.appendChild(ui.el);

    var write = document.createElement('button');
    write.type = 'button'; write.className = 'xd-write'; write.textContent = '发弹幕';
    write.setAttribute('aria-label', '发弹幕');
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'xv-btn xd-btn' + (ON ? ' on' : '');
    btn.textContent = '弹'; btn.setAttribute('aria-label', '弹幕开关');
    var pip = bar.querySelector('.xv-pip');
    bar.insertBefore(write, pip || null);
    bar.insertBefore(btn, pip || null);
    st.write = write; st.btn = btn;

    card.__xd = st;
    card.classList.toggle('xd-on', ON);
    bind(card, st);
    if (ON) enable(card, st);
  }

  function initAll() {
    var cards = ROOT.querySelectorAll('.xv-card');
    for (var i = 0; i < cards.length; i++) init(cards[i]);
  }
  function boot() {
    initAll();
    if (!('MutationObserver' in window)) return;
    var mo = new MutationObserver(function () {
      if (mo.__t) return;
      mo.__t = setTimeout(function () { mo.__t = 0; try { initAll(); } catch (e) {} }, 200);
    });
    mo.observe(ROOT, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
