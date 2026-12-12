/* ===== article-live.js —— 实况照片（l: 图片URL | 视频URL，旧写法 live: / 实况:） ===== */
(function () {
  'use strict';

  /* ---------- 找正文容器 ---------- */
  function findRoot() {
    var list = ['.article', 'article', '#article', '.post-body', '.entry-content', '.prose'];
    for (var i = 0; i < list.length; i++) {
      var el = document.querySelector(list[i]);
      if (el && el.querySelector('p, div')) return el;
    }
    return document.querySelector('main') || document.body;
  }
  var root = findRoot();
  if (!root) return;

  var isTouch = (window.matchMedia && window.matchMedia('(hover: none)').matches)
             || ('ontouchstart' in window && navigator.maxTouchPoints > 0);

  /* ---------- 样式 ---------- */
  if (!document.getElementById('lp-css')) {
    var st = document.createElement('style');
    st.id = 'lp-css';
    st.textContent =
      /* 容器 */
      '.lp{position:relative;margin:1.75rem 0;border-radius:14px;overflow:hidden;'
    + 'line-height:0;cursor:pointer;background:transparent;'
    + '-webkit-tap-highlight-color:transparent;touch-action:manipulation;'
    + '-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;'
    + 'transition:transform .26s cubic-bezier(.34,1.3,.64,1),'
    + 'box-shadow .34s cubic-bezier(.22,1,.36,1)}'
    + '.lp:hover{box-shadow:0 2px 6px rgba(0,0,0,.07),0 16px 44px -16px rgba(0,0,0,.46)}'

      /* 长按激活中 */
    + '.lp.pressing{transform:scale(1.012)}'
    + '.lp.pressing::after{content:"";position:absolute;inset:0;z-index:2;'
    + 'background:rgba(0,0,0,.13);pointer-events:none;border-radius:inherit;'
    + 'animation:lpDim .16s ease both}'
    + '@keyframes lpDim{from{opacity:0}to{opacity:1}}'

      /* 静态图 */
    + '.lp-img{display:block;width:100%;height:auto;'
    + '-webkit-touch-callout:none;-webkit-user-drag:none;user-select:none;'
    + 'transition:opacity .3s ease}'

       /* ★ 屏蔽长按选择/拖拽/系统菜单（覆盖容器内所有元素） */
    + '.lp,.lp *{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;'
    + '-webkit-user-drag:none;-khtml-user-drag:none;-moz-user-drag:none}'    

      /* 视频 */
    + '.lp-vid{position:absolute;inset:0;width:100%;height:100%;'
    + 'object-fit:cover;opacity:0;pointer-events:none;'
    + 'transition:opacity .3s ease}'
    + '.lp.playing .lp-img{opacity:0}'
    + '.lp.playing .lp-vid{opacity:1}'

      /* ★ LIVE 角标：纯白小字 + 柔和阴影，没有圆点、没有背景 */
    + '.lp-tag{position:absolute;left:14px;top:13px;z-index:3;'
    + 'font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",'
    +   '"PingFang SC","Hiragino Sans GB",system-ui,sans-serif;'
    + 'font-size:10.5px;font-weight:600;letter-spacing:.145em;line-height:1;'
    + 'color:#fff;'
    + 'text-shadow:0 0 2px rgba(0,0,0,.3),0 1px 4px rgba(0,0,0,.42);'
    + 'pointer-events:none;user-select:none;-webkit-user-select:none;'
    + 'transition:opacity .22s ease}'
    + '.lp.playing .lp-tag{opacity:.6}'

      /* 底部提示 */
    + '.lp-hint{position:absolute;left:0;right:0;bottom:0;z-index:2;'
    + 'padding:30px 14px 12px;font-size:11px;color:rgba(255,255,255,.92);'
    + 'text-align:center;text-shadow:0 1px 4px rgba(0,0,0,.5);'
    + 'background:linear-gradient(to top,rgba(0,0,0,.4),transparent);'
    + 'opacity:0;transition:opacity .26s ease;pointer-events:none}'
    + '.lp:hover .lp-hint{opacity:1}'
    + '.lp.playing .lp-hint{opacity:0}'

      /* 小屏 */
    + '@media(max-width:640px){'
    + '.lp{margin:1.2rem 0;border-radius:12px}'
    + '.lp-tag{left:12px;top:11px;font-size:10px;letter-spacing:.13em}'
    + '.lp-hint{display:none}'
    + '}'

      /* 减弱动效 */
    + '@media(prefers-reduced-motion:reduce){'
    + '.lp.pressing::after{animation:none}'
    + '.lp,.lp-img,.lp-vid,.lp-tag{transition:none}'
    + '}';
    document.head.appendChild(st);
  }

  /* ---------- 工具 ---------- */
  function safeUrl(u) {
    u = String(u || '').trim().replace(/[\r\n\t]/g, '');
    return /^https?:\/\//i.test(u) ? u : '';
  }
  function hasBlockChild(el) {
    for (var i = 0; i < el.children.length; i++) {
      if (/^(DIV|P|UL|OL|TABLE|FIGURE|PRE|SECTION|ARTICLE|BLOCKQUOTE|H[1-6])$/.test(el.children[i].tagName)) return true;
    }
    return false;
  }

  var RE = /^(?:l|lp|live|lives|实况)[:：]\s*(\S+)\s*[|｜]\s*(\S+)\s*$/i;

  /* ---------- 造组件 ---------- */
  function build(imgUrl, vidUrl) {
    var fig = document.createElement('figure');
    fig.className = 'lp';

    var im = document.createElement('img');
    im.className = 'lp-img';
    im.src = imgUrl;
    im.alt = '';
    im.loading = 'lazy';
    im.draggable = false;

    var vd = document.createElement('video');
    vd.className = 'lp-vid';
    vd.src = vidUrl;
    vd.muted = true;
    vd.loop = false;
    vd.preload = 'none';
    vd.setAttribute('muted', '');
    vd.setAttribute('playsinline', '');
    vd.setAttribute('webkit-playsinline', '');
    vd.setAttribute('aria-hidden', 'true');

    /* ★ 就一行纯文字，没有 <i> 圆点 */
    var tag = document.createElement('span');
    tag.className = 'lp-tag';
    tag.textContent = 'LIVE';

    var hint = document.createElement('span');
    hint.className = 'lp-hint';
    hint.textContent = isTouch ? '长按播放实况' : '悬停播放实况';

    fig.appendChild(im);
    fig.appendChild(vd);
    fig.appendChild(tag);
    fig.appendChild(hint);

    bind(fig, vd);
    return fig;
  }

  /* ---------- 交互 ---------- */
  function bind(fig, vid) {
    var playing = false;
    var suppressClick = false;
    var pressTimer = null;
    var held = false;
    var startX = 0, startY = 0;

    function play(loop) {
      if (playing) return;
      playing = true;
      vid.loop = !!loop;
      fig.classList.add('playing');
      try { vid.currentTime = 0; } catch (e) {}
      var p = vid.play();
      if (p && p.catch) p.catch(function () { stop(); });
    }
    function stop() {
      if (!playing) return;
      playing = false;
      fig.classList.remove('playing');
      try { vid.pause(); } catch (e) {}
    }

    vid.addEventListener('ended', stop);

    if (isTouch) {
      /* ★ 屏蔽长按时的系统菜单（Android 会弹「下载图片 / 在新标签页打开」） */
      fig.addEventListener('contextmenu', function (e) { e.preventDefault(); });

      fig.addEventListener('touchstart', function (e) {
        var t = e.touches && e.touches[0];
        if (t) { startX = t.clientX; startY = t.clientY; }
        clearTimeout(pressTimer);
        fig.classList.add('pressing');
        pressTimer = setTimeout(function () {
          held = true;
          suppressClick = true;
          play(true);
          try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) {}
        }, 220);
      }, { passive: true });

      function release() {
        clearTimeout(pressTimer);
        fig.classList.remove('pressing');
        if (!held) return;
        held = false;
        stop();
        setTimeout(function () { suppressClick = false; }, 500);
      }

      fig.addEventListener('touchend', release);
      fig.addEventListener('touchcancel', release);
      fig.addEventListener('touchmove', function (e) {
        if (!held) return;
        var t = e.touches && e.touches[0];
        if (!t) return;
        if (Math.abs(t.clientX - startX) > 12 || Math.abs(t.clientY - startY) > 12) release();
      }, { passive: true });

      fig.addEventListener('click', function (e) {
        if (suppressClick) { e.preventDefault(); e.stopPropagation(); }
      }, true);

    } else {
      fig.addEventListener('mouseenter', function () { play(false); });
      fig.addEventListener('mouseleave', function () {
        stop();
        fig.classList.remove('pressing');
      });
      fig.addEventListener('mousedown', function () { fig.classList.add('pressing'); });
      fig.addEventListener('mouseup',   function () { fig.classList.remove('pressing'); });
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        for (var i = 0; i < es.length; i++) {
          if (es[i].isIntersecting) {
            try { vid.preload = 'metadata'; vid.load(); } catch (e) {}
            io.disconnect();
            return;
          }
        }
      }, { rootMargin: '400px' });
      io.observe(fig);
    }

    fig.__lpPlay = function () { play(true); };
    fig.__lpStop = stop;
  }

  /* ---------- 扫描并替换 ---------- */
  function run() {
    var els = root.querySelectorAll('p, div');
    var made = 0;

    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el.parentNode) continue;
      if (el.closest('.embed, .lp, .rich-done, .lb, .readable, pre, code')) continue;
      if (hasBlockChild(el)) continue;

      var t = (el.textContent || '').trim();
      if (!t || t.length > 1500) continue;

      var m = t.match(RE);
      if (!m) continue;

      var imgUrl = safeUrl(m[1]);
      var vidUrl = safeUrl(m[2]);
      if (!imgUrl || !vidUrl) continue;

      el.replaceWith(build(imgUrl, vidUrl));
      made++;
    }
    if (made) console.log('[live] 渲染了 ' + made + ' 组实况照片');
    return made;
  }

  window.__liveRun  = run;
  window.__liveRoot = root;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();

  if (window.MutationObserver) {
    var timer = null;
    new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(run, 150);
    }).observe(root, { childList: true, subtree: true });
  }
})();
