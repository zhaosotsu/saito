/* ===== article-media.js —— 正文图片查看入口（统一走 article-stack.js 的灯箱）+ iframe / pdf / 网易云 ===== */
(function () {
  'use strict';
  var ARTICLE = document.querySelector('.article');
  if (!ARTICLE) return;

  /* ============ 样式 ============ */
  /* ★ 图片灯箱已经统一到 article-stack.js（window.__stkViewer）：
     这里只留「正文图片可以点」的光标提示 + 块级嵌入（iframe / pdf / 网易云）的样式。
     别再往这里加灯箱 CSS —— 两套灯箱并存时，普通图那套没有缩略图 / 弹幕，
     还会把整篇堆叠照片的封面一起拼进相册（以前是 1 / 91）。 */
  var CSS =
    '.article img,#comment-list img{cursor:zoom-in}'
    /* 块级嵌入 */
  + '.article .embed{position:relative;width:100%;aspect-ratio:var(--ar,16/9);'
  +   'margin:1.7rem 0;border-radius:12px;overflow:hidden;background:rgba(0,0,0,.045)}'
  + '.dark .article .embed{background:rgba(255,255,255,.05)}'
  + '.article .embed iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block}'
  + '.article .embed.pdf{background:#fff}'
    /* 网易云播放器条：固定 86px 高，别再套 16/9 */
  + '.article .embed.m163{aspect-ratio:auto;height:86px;background:transparent}'
  + '@media(max-width:700px){.article .embed{margin:1.2rem 0;border-radius:10px}}';

  if (!document.getElementById('abm-css')) {
    var st = document.createElement('style');
    st.id = 'abm-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ============ 工具 ============ */
  function escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ============ 点图片 → 交给统一灯箱（article-stack.js） ============
     · 分组口径没变：评论区一组、正文一组
     · 过滤掉不属于「正文普通图」的东西：堆叠照片 / 实况 / 音频封面 / 嵌入块
     · 灯箱本身（DOM / 手势 / 缩略图 / 键盘 / 弹幕）全在 article-stack.js，
       这里只负责把 items 递过去，别再自己造一个 lb。 */
  function slice(list) { return Array.prototype.slice.call(list || []); }

  var EXCLUDE = '.stk, .lp, .embed, .xa-card, .xa-fs, .stk-lb, .cc-avawrap, .c-ava-wrap,'
              + ' .c-ava, .gm-item, #gallery-grid, #user-card, .stat-row, header';

  function groupOf(im) {
    var box = im.closest('#comment-list');
    if (box) return slice(box.querySelectorAll('img')).filter(function (x) {
      return !(x !== im && x.closest(EXCLUDE));
    });
    var art = im.closest('.article');
    if (art) return slice(art.querySelectorAll('img')).filter(function (x) {
      return !(x !== im && x.closest(EXCLUDE));
    });
    return [im];
  }

  function openList(list, start) {
    var items = [], at = 0;
    for (var i = 0; i < list.length; i++) {
      var im = list[i];
      var u = (im && (im.currentSrc || im.src)) || '';
      if (!u) continue;
      if (im === list[start]) at = items.length;
      items.push({ img: u, vid: '' });
    }
    if (!items.length) return;
    var V = window.__stkViewer;
    if (V && V.open) {
      /* closeOnBlank：普通图沿用「点空白关闭」；堆叠相册不开这个口子 */
      V.open(items, at, { closeOnBlank: true });
      return;
    }
    /* 兜底：article-stack.js 没加载时，至少别让点击没反应 */
    try { window.open(items[at].img, '_blank', 'noopener'); } catch (e) {}
  }

  document.addEventListener('click', function (e) {
    var im = e.target && e.target.closest ? e.target.closest('img') : null;
    if (!im) return;
    if (im.closest(EXCLUDE)) return;
    if (!im.closest('.article') && !im.closest('#comment-list')) return;
    if (im.naturalWidth && im.naturalWidth < 80) return;   /* 小图标 / 表情不弹灯箱 */

    var list = groupOf(im);
    if (!list.length) return;
    e.preventDefault();
    e.stopPropagation();       /* 抢在别的委托前，避免同时开两个查看器 */
    openList(list, Math.max(0, list.indexOf(im)));
  }, true);

  /* 兼容老调用：window.openLightbox([img...], i) */
  window.openLightbox = function (list, i) { openList(slice(list), i || 0); };

  /* ============ 块级语法：iframe: / pdf: / 网易云: ============ */
  function safeSrc(u) {
    u = String(u || '').trim().replace(/[\r\n\t]/g, '');
    if (/^\/\//.test(u)) u = 'https:' + u;          /* 网易云外链代码是协议相对地址，补上 https: */
    return /^https?:\/\//i.test(u) ? u : '';
  }
  function frameBlock(src, ratio, allow) {
    return '<div class="embed" style="--ar:' + escAttr(ratio) + '">'
         + '<iframe src="' + escAttr(src) + '" loading="lazy" allowfullscreen allow="' + escAttr(allow) + '"></iframe>'
         + '</div>';
  }

  /* ---- 网易云音乐：单曲 / 歌单 / 专辑 / 电台 ----
     写法（三种任选，都写成一行）：
       网易云: 186016                      ← 纯数字 ID（按单曲）
       网易云: 歌单:24381616               ← 类型:ID（歌单 / 专辑 / 电台 / 单曲，中英文都认）
       网易云: https://music.163.com/#/song?id=186016
       网易云: <iframe src="//music.163.com/outchain/player?..."></iframe>   ← 官方整段代码
     也可以不加「网易云:」前缀，直接把官方整段嵌入代码粘进正文。 */
  var M163_TYPE = { song: 2, album: 1, playlist: 0, djradio: 3, program: 4 };
  var M163_CN   = { '单曲': 'song', '歌曲': 'song', '专辑': 'album', '歌单': 'playlist', '电台': 'djradio', '节目': 'program' };
  function m163Type(v) {
    var s = String(v || '').trim();
    if (/^\d+$/.test(s)) return Number(s);
    var k = s.toLowerCase();
    var code = M163_TYPE[k] != null ? M163_TYPE[k] : M163_TYPE[M163_CN[s]];
    return code == null ? 2 : code;
  }
  function m163Parse(text) {
    /* &amp; 先还原：富文本/后台来回转几次之后，参数可能已经被转义过，不然 ?id= 认不出来 */
    var s = String(text || '').replace(/[\r\n\t]+/g, ' ')
                             .replace(/&amp;/gi, '&').trim();
    if (!s) return null;
    /* ① 官方嵌入代码 / 分享链接 */
    var fm = s.match(/<iframe[^>]*\ssrc\s*=\s*["']?([^"'\s>]+)/i);
    var u = fm ? fm[1] : (s.match(/^https?:\/\/[^\s"'<>|]+/i) || [''])[0];
    if (u && /music\.163\.com/i.test(u)) {
      var k = u.match(/(?:[?&#/])(song|album|playlist|djradio|program)/i);
      var id = u.match(/[?&]id=(\d+)/);
      if (!id) {
        /* 路径式：music.163.com/song/186016、/#/playlist/24381616 */
        var path = u.match(/\/(song|album|playlist|djradio|program)\/(\d{3,})/i);
        if (!path) return null;
        return { type: m163Type(path[1]), id: path[2] };
      }
      var t = u.match(/[?&]type=(\d+)/);
      return { type: t ? Number(t[1]) : (k ? m163Type(k[1]) : 2), id: id[1] };
    }
    /* ② 类型:ID  —— song:186016 / 歌单:24381616 / 0:24381616 */
    var pm = s.match(/^([^\s:：]{1,8})\s*[:：]\s*(\d{3,})$/);
    if (pm) return { type: m163Type(pm[1]), id: pm[2] };
    /* ③ 纯 ID */
    var nm = s.match(/^\d{3,}$/);
    if (nm) return { type: 2, id: nm[0] };
    return null;
  }
  function m163Block(type, id) {
    var src = 'https://music.163.com/outchain/player?type=' + type + '&id=' + id + '&auto=0&height=66';
    /* 样式写一份内联的：万一本文件的 <style> 还没生效，播放器也不会被 16/9 拉成大方块 */
    return '<div class="embed m163" style="position:relative;aspect-ratio:auto;height:86px;overflow:hidden;margin:1.7rem 0">'
         + '<iframe src="' + escAttr(src) + '" loading="lazy" scrolling="no" frameborder="no"'
         + ' style="position:absolute;inset:0;width:100%;height:100%;border:0;display:block"></iframe></div>';
  }
  /* ============ 手机端：把网易云地址换成移动版 ============
     ★ 为什么非换不可（2026-10-02 实测）：
         https://music.163.com/outchain/player?...        + 桌面 UA → 200 直出
         https://music.163.com/outchain/player?...        + 移动 UA → 302 到 http://music.163.com/m/outchain/player
         https://music.163.com/m/outchain/player?...      + 移动 UA → 200 直出
         https://music.163.com/m/outchain/player?...      + 桌面 UA → 302 回 http://...
       而站点是 https 的，Chrome 会把「https 页面里的 iframe 跳去 http」当混合内容拦掉
       → 手机上整块空白，切「电脑版网页」UA 一变就好了。两边内容其实是同一套播放器，
       所以只能按 UA 选地址。 */
  function m163MobileUA() {
    return /Android|iPhone|iPad|iPod|Windows Phone|HarmonyOS|Mobile/i.test(navigator.userAgent || '');
  }
  function fixM163Src(root) {
    if (!m163MobileUA()) return;
    var list = (root || document).querySelectorAll('.embed.m163 iframe');
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (f.getAttribute('data-m163-m') === '1') continue;      /* 已经换过就别动，避免反复触发加载 */
      var src = f.getAttribute('src') || '';
      if (!/music\.163\.com\/outchain\/player/i.test(src)) continue;
      f.setAttribute('src', src.replace('music.163.com/outchain/player', 'music.163.com/m/outchain/player'));
      f.setAttribute('data-m163-m', '1');
    }
  }
  /* 历史预览 / 动态插入的正文（article-history.js 等）也要照顾到 */
  var m163FixTimer = null;
  function watchM163() {
    if (!window.MutationObserver || !ARTICLE) return;
    new MutationObserver(function () {
      clearTimeout(m163FixTimer);
      m163FixTimer = setTimeout(function () { fixM163Src(document); }, 300);
    }).observe(ARTICLE, { childList: true, subtree: true });
  }

  function hasBlockChild(el) {
    for (var k = 0; k < el.children.length; k++) {
      if (/^(DIV|P|UL|OL|TABLE|FIGURE|PRE|SECTION|ARTICLE|BLOCKQUOTE|H[1-6])$/.test(el.children[k].tagName)) return true;
    }
    return false;
  }
  /* 富文本直接粘进来的 <iframe src="//music.163.com/outchain/..."> → 套上站内的播放器条样式 */
  function wrapNativeM163() {
    var fr = ARTICLE.querySelectorAll('iframe');
    for (var i = 0; i < fr.length; i++) {
      var f = fr[i];
      if (!f.parentNode) continue;
      if (f.closest('.embed')) continue;
      if (!/music\.163\.com\/outchain/i.test(f.getAttribute('src') || '')) continue;
      var box = document.createElement('div');
      box.className = 'embed m163';
      f.parentNode.replaceChild(box, f);
      box.appendChild(f);
    }
  }
  /* 老正文里存的 B站外链播放器没有 `autoplay=0` —— 一篇文章放几个视频，打开页面会一起自动播
     （2026-10-30 用户反馈「群魔乱舞」就是这个）。这里把参数补齐；
     标了 `#mv` 的那块由 article-audio.js 整个摘掉（src 换成 about:blank），这里先跳过。 */
  function fixBiliAutoplay(root) {
    var fr = (root || document).querySelectorAll('iframe[src*="player.bilibili.com"]');
    for (var i = 0; i < fr.length; i++) {
      var f = fr[i];
      if (f.closest('[data-mv]')) continue;
      var s = f.getAttribute('src') || '';
      if (!s || /[?&]autoplay=/i.test(s)) continue;
      f.setAttribute('src', s + (s.indexOf('?') < 0 ? '?' : '&') + 'autoplay=0');
    }
  }

  function processBlocks() {
    var els = ARTICLE.querySelectorAll('p, div');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest('.embed, pre, code, .lb, .stk-lb, .readable')) continue;
      if (hasBlockChild(el)) continue;
      var t = (el.textContent || '').trim();
      if (!t || t.length > 500) continue;

      var m = t.match(/^iframe[:：]\s*(\S+)(?:\s*\|\s*(\S+))?(?:\s*\|\s*(.+))?$/);
      if (m) {
        var u = safeSrc(m[1]);
        if (!u) continue;
        var em = m163Parse(u);            /* 网易云的地址直接出播放器条，不套 16/9 */
        el.outerHTML = em ? m163Block(em.type, em.id)
                          : frameBlock(u, m[2] || '16/9', m[3] || 'fullscreen; picture-in-picture; autoplay; clipboard-write');
        continue;
      }
      /* 网易云：网易云: 186016 / 歌单:24381616 / 分享链接 / 整段官方嵌入代码 */
      m = t.match(/^(?:网易云音乐|网易云|music163|netease)[:：]\s*([\s\S]+)$/i);
      var m163 = m ? m163Parse(m[1]) : (/^<iframe[\s>]/i.test(t) ? m163Parse(t) : null);
      if (m163) { el.outerHTML = m163Block(m163.type, m163.id); continue; }
      m = t.match(/^pdf[:：]\s*(\S+)$/);
      if (m) {
        var u2 = safeSrc(m[1]);
        if (!u2) continue;
        el.outerHTML = '<div class="embed pdf" style="--ar:1/1.414">'
                     + '<iframe src="' + escAttr(u2) + '" loading="lazy"></iframe></div>';
        continue;
      }
    }
    wrapNativeM163();          /* 富文本粘进来的原生 iframe 也套上样式 */
  }

  /* ---- 启动：先解析块级语法，再修手机上的网易云地址 ---- */
  function boot() {
    processBlocks();
    fixM163Src(document);      /* 传 document：正文和评论区里的播放器一起修 */
    fixBiliAutoplay(document); /* B站外链：老内容补 autoplay=0，别一进页面就全开始播 */
    watchM163();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
