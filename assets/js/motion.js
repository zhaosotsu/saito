/* ===== motion.js —— 全站动效与渲染细节（只加过渡，不改任何静态样式） ===== */
(function () {
  'use strict';

  var CSS =
    /* ---- 动效 token ---- */
    ':root{'
  +   '--e-out:cubic-bezier(.22,1,.36,1);'
  +   '--e-io:cubic-bezier(.65,0,.35,1);'
  +   '--e-pop:cubic-bezier(.34,1.56,.64,1);'
  +   '--d-1:120ms;--d-2:220ms;--d-3:320ms;--d-4:460ms;'
  + '}'

    /* ---- 字体渲染（这一条提质感最明显） ---- */
  + 'body{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility}'

    /* ---- 数字统一等宽，避免跳动 ---- */
  + '.c-meta,.cc-num,.cc-count,.rp-count,#bjBig,#bjDate,#bjTime{font-variant-numeric:tabular-nums}'

    /* ---- 正文细节 ---- */
  + '.article p{letter-spacing:.012em}'
  + '.article h2,.article h3,.article h4{letter-spacing:-.012em}'
  + '.article a{text-underline-offset:3px;text-decoration-thickness:1px}'

    /* ---- 焦点环统一（键盘可见） ---- */
  + ':where(a,button,input,textarea,select,[tabindex]):focus-visible{'
  +   'outline:none;border-radius:8px;'
  +   'box-shadow:0 0 0 3px rgba(59,130,246,.26);'
  +   'transition:box-shadow var(--d-1) var(--e-out)}'
  + '.dark :where(a,button,input,textarea,select,[tabindex]):focus-visible{'
  +   'box-shadow:0 0 0 3px rgba(96,165,250,.3)}'

    /* ---- 选中文本 ---- */
  + '::selection{background:rgba(59,130,246,.22)}'

    /* ---- 滚动条 ---- */
  + '*::-webkit-scrollbar{width:10px;height:10px}'
  + '*::-webkit-scrollbar-track{background:transparent}'
  + '*::-webkit-scrollbar-thumb{background:rgba(148,163,184,.34);border-radius:99px;'
  +   'border:3px solid transparent;background-clip:content-box;'
  +   'transition:background var(--d-2) var(--e-out)}'
  + '*::-webkit-scrollbar-thumb:hover{background:rgba(148,163,184,.6);background-clip:content-box}'
  + '.dark *::-webkit-scrollbar-thumb{background:rgba(148,163,184,.22);background-clip:content-box}'
  + '.dark *::-webkit-scrollbar-thumb:hover{background:rgba(148,163,184,.44);background-clip:content-box}'

    /* ---- 平滑滚动 ---- */
  + 'html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}'

    /* ---- 通用进场类，给别的脚本复用 ---- */
  + '.mo-in{animation:moIn .44s var(--e-out) both}'
  + '@keyframes moIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}'

    /* ---- 无障碍：系统设了"减少动态效果"就全部关掉 ---- */
  + '@media (prefers-reduced-motion:reduce){'
  +   'html{scroll-behavior:auto}'
  +   '*,*::before,*::after{'
  +     'animation-duration:.01ms!important;animation-iteration-count:1!important;'
  +     'transition-duration:.01ms!important}'
  + '}';

  var st = document.createElement('style');
  st.id = 'mo-tokens';
  st.textContent = CSS;
  document.head.appendChild(st);

  /* ---- 图片加载完成淡入（只对还没加载完的生效） ---- */
  function fadeIn(scope) {
    var imgs = (scope || document).querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      (function (im) {
        if (im.getAttribute('data-mo-ld')) return;
        im.setAttribute('data-mo-ld', '1');
        if (im.complete && im.naturalWidth) return;
        im.style.opacity = '0';
        im.addEventListener('load', function () {
          im.style.transition = 'opacity .5s cubic-bezier(.22,1,.36,1)';
          im.style.opacity = '1';
        });
        im.addEventListener('error', function () { im.style.opacity = '1'; });
      })(imgs[i]);
    }
  }
  fadeIn();

  /* 动态插入的图片（评论发出来、灯箱切换之类）也管上 */
  if ('MutationObserver' in window) {
    var pend = null;
    new MutationObserver(function () {
      clearTimeout(pend);
      pend = setTimeout(function () { fadeIn(); }, 120);
    }).observe(document.body, { childList: true, subtree: true });
  }
})();
