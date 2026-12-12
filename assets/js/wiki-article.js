/* ===== 百科条目页的小交互（2026-11-11） =====
   只做四件事：目录高亮 / 折叠、历史弹窗接线、页面信息、复制固定链接。
   正文的 HTML 是服务端渲染好的，这里不改正文结构（read-mode.js 会重写 innerHTML）。 */
(function () {
  'use strict';

  var body = document.querySelector('.wiki-body');
  if (!body) return;

  /* ---------- 目录 ---------- */
  var toc = document.querySelector('.wiki-toc');
  var tocBody = toc && toc.querySelector('.wiki-toc-body');
  var links = toc ? Array.prototype.slice.call(toc.querySelectorAll('a[href^="#"]')) : [];
  var heads = links.map(function (a) {
    var id = decodeURIComponent(a.getAttribute('href').slice(1));
    return document.getElementById(id);
  }).filter(Boolean);

  if (toc) {
    var saved = '';
    try { saved = localStorage.getItem('wiki-toc') || ''; } catch (e) {}
    if (saved === 'off') toc.classList.add('is-collapsed');
    /* 窄屏默认收起：目录在窄屏是正文上方的一整块，展开会把首屏吃掉 */
    else if (!saved && window.matchMedia('(max-width: 1099px)').matches) toc.classList.add('is-collapsed');
    var toggle = toc.querySelector('.wiki-toc-toggle');
    if (toggle) {
      toggle.textContent = toc.classList.contains('is-collapsed') ? '[展开]' : '[收起]';
      toggle.addEventListener('click', function () {
        toc.classList.toggle('is-collapsed');
        var off = toc.classList.contains('is-collapsed');
        toggle.textContent = off ? '[展开]' : '[收起]';
        try { localStorage.setItem('wiki-toc', off ? 'off' : 'on'); } catch (e) {}
      });
    }
    /* 「目录」那一整行都可点：按钮被 CSS 藏起来了，点行等于点按钮 */
    var tocHead = toc.querySelector('.wiki-toc-head');
    if (tocHead && toggle) {
      tocHead.addEventListener('click', function (e) {
        if (e.target === toggle) return;
        toggle.click();
      });
    }
  }

  /* ---------- 目录：当前小节指示条（滑动，不硬切） ----------
     以前是每个链接自己刷 border-left，换小节时颜色「啪」地跳过去；现在只留一根
     绝对定位的竖线，用 top/height 过渡滑到新位置。 */
  var tocOl = tocBody && tocBody.querySelector('ol');
  var ind = null;
  if (tocOl) {
    ind = document.createElement('span');
    ind.className = 'wiki-toc-ind';
    ind.setAttribute('aria-hidden', 'true');
    tocOl.insertBefore(ind, tocOl.firstChild);
  }
  function placeInd(a) {
    if (!ind || !a) return;
    ind.style.top = a.offsetTop + 'px';
    ind.style.height = a.offsetHeight + 'px';
    ind.style.opacity = '1';
  }
  /* 目录长了之后当前项会滚出可视区：只在它「真的看不见」时才平滑带过去，别抢滚动 */
  function followToc(a) {
    if (!a || !window.matchMedia('(min-width: 1100px)').matches) return;
    var rail = document.querySelector('.wk-rail');
    if (!rail || rail.scrollHeight <= rail.clientHeight + 4) return;
    var rr = rail.getBoundingClientRect(), ar = a.getBoundingClientRect();
    if (ar.top >= rr.top + 4 && ar.bottom <= rr.bottom - 4) return;
    rail.scrollTo({
      top: Math.max(0, rail.scrollTop + (ar.top - rr.top) - (rail.clientHeight - ar.height) / 2),
      behavior: 'smooth'
    });
  }

  /* 滚动时高亮当前小节（用 rAF 节流，别在 scroll 里反复 layout） */
  var ticking = false;
  function paintActive() {
    ticking = false;
    if (!heads.length) return;
    var y = window.scrollY + 140;
    var idx = 0;
    for (var i = 0; i < heads.length; i++) {
      var top = heads[i].getBoundingClientRect().top + window.scrollY;
      if (top <= y) idx = i;
    }
    links.forEach(function (a, i) {
      var on = i === idx;
      if (a.classList.contains('on') === on) return;
      a.classList.toggle('on', on);
      if (on) { placeInd(a); followToc(a); }
    });
  }
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(paintActive);
  }, { passive: true });
  window.addEventListener('resize', function () {
    var on = toc && toc.querySelector('a.on');
    if (on) placeInd(on);
  });
  paintActive();

  /* 快速信息（details）现在完全交给 CSS：限高 + 内部滚动 + max-height 过渡。
     不再用 JS 控高度、也不再做「点外面关闭」—— 浮层那套在部分宽度下会出现背景
     接缝、看着又像蒙版，一个折叠面板不值得这种复杂度（2026-11-12 二次调整）。 */


  /* ---------- 题图里的无声视频（2026-11-12）----------
     只在「宽屏 + 用户没要求减少动态」时才播；离开视口 / 切到后台就暂停。
     手机一律只留 poster：省流量也省电，别拿首屏去解码视频。 */
  (function () {
    var hero = document.querySelector('.wk-hero');
    if (!hero) return;
    var v = hero.querySelector('video.wk-hero-media');
    if (!v) return;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var narrow = window.matchMedia('(max-width: 700px)').matches;
    if (reduce || narrow) return;
    v.muted = true;              /* iOS 必须显式设，写在 HTML 上有时会被忽略 */
    var play = function () {
      var p = v.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting) play(); else v.pause(); });
      }, { threshold: 0.15 }).observe(hero);
    } else { play(); }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) v.pause(); else play();
    });
  })();

  /* ---------- 历史 / 信息 / 复制 ---------- */
  function openHistory() {
    var btn = document.getElementById('hist-btn');
    if (btn) { btn.click(); return; }
    /* article-history.js 还没跑完：稍等一拍再点 */
    setTimeout(function () {
      var b = document.getElementById('hist-btn');
      if (b) b.click();
      else toast('历史面板暂时不可用');
    }, 120);
  }
  ['wiki-hist-tab', 'wiki-hist-link'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', openHistory);
  });

  function toast(text) {
    var el = document.getElementById('wiki-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'wiki-toast';
      el.className = 'wiki-toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('on'); }, 1800);
  }

  var copyBtn = document.getElementById('wiki-copy-link');
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var url = location.href.split('#')[0];
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { toast('固定链接已复制'); }, function () { prompt('复制这个链接：', url); });
      } else {
        prompt('复制这个链接：', url);
      }
    });
  }

  var infoBtn = document.getElementById('wiki-info-link');
  if (infoBtn) {
    infoBtn.addEventListener('click', function () {
      var h1 = document.querySelector('.wiki-head h1');
      var meta = document.querySelector('.wiki-head .wiki-meta');
      var text = body.innerText || '';
      var chars = text.replace(/\s/g, '').length;
      var refs = body.querySelectorAll('.wiki-references li').length;
      var sections = body.querySelectorAll('h2, h3').length;
      var html = '<div class="wiki-modal-mask" id="wiki-modal-mask">' +
        '<div class="wiki-modal" role="dialog" aria-modal="true" aria-label="页面信息">' +
          '<div class="wiki-modal-head"><b>页面信息</b><button type="button" class="wiki-modal-x" aria-label="关闭">×</button></div>' +
          '<div class="wiki-modal-body">' +
            '<div class="wiki-info-row"><span>条目</span><b>' + esc(h1 ? h1.textContent.trim() : document.title) + '</b></div>' +
            '<div class="wiki-info-row"><span>地址</span><code>' + esc(location.pathname) + '</code></div>' +
            '<div class="wiki-info-row"><span>正文字数</span><b>' + chars + '</b></div>' +
            '<div class="wiki-info-row"><span>章节 / 脚注</span><b>' + sections + ' / ' + refs + '</b></div>' +
            '<div class="wiki-info-row"><span>页面元数据</span><span>' + esc(meta ? meta.textContent.replace(/\s+/g, ' ').trim() : '') + '</span></div>' +
          '</div>' +
        '</div></div>';
      var wrap = document.createElement('div');
      wrap.innerHTML = html;
      var mask = wrap.firstChild;
      document.body.appendChild(mask);
      document.body.style.overflow = 'hidden';
      function close() {
        mask.classList.remove('show');
        document.body.style.overflow = '';
        setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }, 180);
      }
      mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
      mask.querySelector('.wiki-modal-x').addEventListener('click', close);
      document.addEventListener('keydown', function onKey(e) {
        if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); }
      });
      requestAnimationFrame(function () { mask.classList.add('show'); });
    });
  }

  /* ---------- 主题色：只改本机，不动服务端 ---------- */
  (function () {
    var dots = Array.prototype.slice.call(document.querySelectorAll('.wiki-theme-dot[data-color]'));
    if (!dots.length) return;
    var KEY = 'wiki-accent';
    var DEF = '#eb9776';
    function paint(color) {
      color = color || DEF;
      document.body.style.setProperty('--wk-accent-base', color);
      dots.forEach(function (d) {
        d.classList.toggle('on', (d.getAttribute('data-color') || '').toLowerCase() === color.toLowerCase());
      });
    }
    var saved = '';
    try { saved = localStorage.getItem(KEY) || ''; } catch (e) {}
    paint(saved);
    dots.forEach(function (d) {
      d.addEventListener('click', function () {
        var c = d.getAttribute('data-color') || '';
        paint(c);
        try {
          if (c && c.toLowerCase() !== DEF) localStorage.setItem(KEY, c);
          else localStorage.removeItem(KEY);
        } catch (e) {}
      });
    });
  })();

  /* ---------- 条目主图 / 图库 ----------
     ★ 2026-11-11：很多条目正文里一张图都没有（{{信息栏}} 也没写 图片=），整页纯文字。
     约定：assets/img/wiki/<slug>.jpg 当主图（塞进信息栏标题下面），
     同名 .json 可以给主图写 caption / credit / source，还可以带 gallery[] 追加「图库」小节。
     正文或信息栏里已经有图（[[文件:…]] / 图片=）就不再插主图，但图库照旧。 */
  (function () {
    var m = location.pathname.match(/\/blog\/([^\/?#]+)/);
    if (!m) return;
    var slug = decodeURIComponent(m[1]);
    var body = document.querySelector('.wiki-body');
    if (!body) return;

    /* 静态资源带 4 小时强缓存（max-age=14400），图片换过之后浏览器还会拿旧的；
       统一挂一个版本号，改图/改脚本时把它 +1 就行。 */
    var MV = '?v=20261111d';
    function mv(u) {
      u = String(u || '');
      return u + (u.indexOf('?') < 0 ? MV : '');
    }

    var card = document.querySelector('.wiki-rail-infobox');
    /* 页面顶部已经挂了大题图就别再往信息栏里塞同一张：
       一是看着重复，二是那行 208px 的图片格会把固定表格的列宽带歪。 */
    var hasHero = !!document.querySelector('.wk-hero');
    var hasImg = hasHero || !!body.querySelector('img') || !!(card && card.querySelector('.wiki-infobox-image'));
    var capEl = null;

    function creditInto(el, meta) {
      if (!meta) return;
      if (meta.caption) el.textContent = meta.caption;
      if (meta.credit) {
        var s = document.createElement('span');
        s.className = 'wiki-cover-credit';
        s.textContent = (el.textContent ? ' · ' : '') + meta.credit;
        el.appendChild(s);
      }
      if (meta.source) {
        var a = document.createElement('a');
        a.className = 'wiki-cover-src';
        a.href = meta.source;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = '来源';
        el.appendChild(document.createTextNode(' '));
        el.appendChild(a);
      }
    }

    if (!hasImg) {
      var img = document.createElement('img');
      img.alt = (document.querySelector('.wiki-head h1') || {}).textContent || '';
      img.loading = 'lazy';
      img.className = 'wiki-cover';
      var table = card && card.querySelector('table.wiki-infobox');
      var titleRow = table && table.querySelector('tr.wiki-infobox-title');
      var th = titleRow && titleRow.querySelector('th');

      if (th) {
        /* ★ 信息栏标题栏直接做成「アー写」（艺人写真）头图：名字压在照片底部，下面是图注。
           图片加载失败就保持原来的纯色标题栏，什么都不会坏。 */
        var name = (th.textContent || '').trim();
        var url = '/assets/img/wiki/' + encodeURIComponent(slug) + '.jpg';
        var probe = new Image();
        probe.onload = function () {
          th.textContent = '';
          var span = document.createElement('span');
          span.className = 'wiki-title-name';
          span.textContent = name;
          th.appendChild(span);
          th.style.backgroundImage = 'url("' + url + '")';
          titleRow.classList.add('has-photo');

          var ctr = document.createElement('tr');
          var ctd = document.createElement('td');
          ctd.colSpan = 2;
          ctd.className = 'wiki-infobox-captioncell';
          capEl = document.createElement('div');
          capEl.className = 'wiki-infobox-caption';
          ctd.appendChild(capEl);
          ctr.appendChild(ctd);
          titleRow.parentNode.insertBefore(ctr, titleRow.nextSibling);
        };
        probe.src = mv(url);
      } else if (table && table.tBodies[0]) {
        var tr = document.createElement('tr');
        var td = document.createElement('td');
        td.colSpan = 2;
        td.className = 'wiki-infobox-imagecell';
        var wrap = document.createElement('div');
        wrap.className = 'wiki-infobox-image';
        wrap.appendChild(img);
        td.appendChild(wrap);
        capEl = document.createElement('div');
        capEl.className = 'wiki-infobox-caption';
        td.appendChild(capEl);
        tr.appendChild(td);
        table.tBodies[0].insertBefore(tr, table.tBodies[0].firstChild);
        img.onerror = function () { tr.remove(); capEl = null; };
        img.src = mv('/assets/img/wiki/' + encodeURIComponent(slug) + '.jpg');
      } else {
        var fig = document.createElement('figure');
        fig.className = 'wiki-cover-fig';
        fig.appendChild(img);
        capEl = document.createElement('figcaption');
        fig.appendChild(capEl);
        body.insertBefore(fig, body.firstChild);
        img.onerror = function () { fig.remove(); capEl = null; };
        img.src = mv('/assets/img/wiki/' + encodeURIComponent(slug) + '.jpg');
      }
    }

    fetch('/assets/img/wiki/' + encodeURIComponent(slug) + '.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (meta) {
        if (!meta) return;
        if (capEl) creditInto(capEl, meta);

        var list = meta.gallery;
        if (list && list.length) {
          var h = document.createElement('h2');
          h.className = 'wiki-gallery-title';
          h.textContent = '图库';
          var grid = document.createElement('div');
          grid.className = 'wiki-gallery';
          list.forEach(function (g) {
            if (!g || !g.src) return;
            var f = document.createElement('figure');
            var im = document.createElement('img');
            im.src = mv(g.src);
            im.alt = g.caption || '';
            im.loading = 'lazy';
            var a = document.createElement('a');
            a.className = 'wiki-gallery-link';
            a.href = mv(g.src);
            a.target = '_blank';
            a.rel = 'noopener';
            a.appendChild(im);
            f.appendChild(a);
            var cap = document.createElement('figcaption');
            creditInto(cap, g);
            f.appendChild(cap);
            grid.appendChild(f);
          });
          if (grid.children.length) {
            body.appendChild(h);
            body.appendChild(grid);
          }
        }

        /* 历代写真：交给站里现成的「堆叠照片」模块（article-stack.js）渲染，
           这里只丢一行 `s: 图1 | 图2 | …` 进正文，再让它扫一遍。
           ★ article-stack.js 在页面靠后加载，加上这份 JSON 可能走缓存先回来，
           直接调会踩空（脚本顺序竞态）—— 曾经就这样整块「历代アー写」消失。
           所以先把 DOM 挂好，再等 __stackRun 出现（最多 2 秒）。 */
        var stack = meta.stack;
        if (stack && stack.length) {
          var sh = document.createElement('h2');
          sh.className = 'wiki-gallery-title';
          sh.textContent = meta.stackTitle || '历代写真';
          var sp = document.createElement('p');
          sp.className = 'wiki-stack-src';
          sp.textContent = 's: ' + stack.map(mv).join(' | ');
          body.appendChild(sh);
          body.appendChild(sp);
          if (meta.stackNote) {
            var note = document.createElement('p');
            note.className = 'wiki-stack-note';
            note.textContent = meta.stackNote;
            body.appendChild(note);
          }
          var tries = 0;
          (function kick() {
            if (typeof window.__stackRun === 'function') { window.__stackRun(); return; }
            if (++tries > 40) return;
            setTimeout(kick, 50);
          })();
        }
      })
      .catch(function () {});
  })();

  /* ---------- 快速信息：摘要行填字段名（2026-11-12） ----------
     服务端只留一个空 .wk-facts-p，这里从信息栏取前几个字段名拼成一行，
     比在 functions 里用正则拆 HTML 稳。 */
  (function () {
    var slot = document.querySelector('.wk-facts-p');
    var box = document.querySelector('.wk-facts .wiki-infobox');
    if (!slot || !box) return;
    var names = [];
    Array.prototype.forEach.call(box.querySelectorAll('tbody tr'), function (tr) {
      if (tr.classList.contains('wiki-infobox-title') || tr.classList.contains('wiki-infobox-group')) return;
      var th = tr.querySelector('th');
      var t = th ? (th.textContent || '').trim() : '';
      if (t && names.length < 5 && names.indexOf(t) === -1) names.push(t);
    });
    if (names.length) slot.textContent = names.join('、');
  })();

  /* ---------- 快速信息：展开 / 收起动画（2026-11-12 六调） ----------
     面板已从 <details> 换成 button + div（见 functions/blog/[slug].js）：
     <details> 的内容槽在 Chrome 里是 content-visibility: hidden，收起时仍占布局，
     展开时过渡又不跑。现在只做一件事——量高度、写 max-height，交给 CSS 过渡。
       展开：.is-open → max-height 0 → reflow → max-height = 内容高 → 结束置 none
       收起：max-height 写当前像素值 → reflow → 0（内容先不删，动画走完再说） */
  (function () {
    var f = document.querySelector('.wk-facts');
    if (!f) return;
    var btn = f.querySelector('.wk-facts-sum');
    var body = f.querySelector('.wk-facts-body');
    if (!btn || !body) return;

    var DUR = 340;
    var busy = false;

    btn.addEventListener('click', function () {
      if (busy) return;
      busy = true;
      var open = f.classList.contains('is-open');

      if (!open) {
        f.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
        body.style.maxHeight = '0px';
        void body.offsetHeight;                 /* 强制 reflow，起点 0 才算数 */
        body.style.maxHeight = body.scrollHeight + 'px';
        setTimeout(function () {
          /* 动画结束后回到 none：之后内容长高（图注、字体加载）也不会被裁 */
          if (f.classList.contains('is-open')) body.style.maxHeight = 'none';
          busy = false;
        }, DUR + 80);
      } else {
        f.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
        body.style.maxHeight = body.scrollHeight + 'px';
        void body.offsetHeight;
        body.style.maxHeight = '0px';
        setTimeout(function () { busy = false; }, DUR + 80);
      }
    });
  })();

  /* ---------- 引用浮层（2026-11-12） ----------
     原先点 [22] 直接跳到页脚，阅读被打断。现在：桌面悬停、手机点一下，
     先浮一张卡片显示引文；卡片里再点「跳到脚注」才滚动过去并高亮。 */
  (function () {
    var links = document.querySelectorAll('.wiki-body sup.wiki-ref a[href^="#cite_note"]');
    if (!links.length) return;

    var card = document.createElement('div');
    card.className = 'wk-cite';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', '引用预览');
    card.innerHTML = '<div class="wk-cite-h">引用</div>'
      + '<div class="wk-cite-body"></div>'
      + '<div class="wk-cite-f"><a class="wk-cite-go" href="#">跳到脚注 ↓</a>'
      + '<button type="button" class="wk-cite-x">关闭</button></div>';
    document.body.appendChild(card);

    var body = card.querySelector('.wk-cite-body');
    var go = card.querySelector('.wk-cite-go');
    var x = card.querySelector('.wk-cite-x');
    var timer = null;
    var cur = null;

    function noteOf(a) {
      var id = decodeURIComponent((a.getAttribute('href') || '').slice(1));
      return id ? document.getElementById(id) : null;
    }

    function place(a) {
      card.style.left = '0px';
      card.style.top = '0px';
      var cw = card.offsetWidth;
      var ch = card.offsetHeight;
      var r = a.getBoundingClientRect();
      var left = r.left + r.width / 2 - cw / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - cw - 8));
      var top = r.bottom + 8;
      if (top + ch > window.innerHeight - 8) top = Math.max(8, r.top - ch - 8);
      card.style.left = Math.round(left) + 'px';
      card.style.top = Math.round(top) + 'px';
    }

    function show(a) {
      var note = noteOf(a);
      if (!note) return;
      cur = a;
      body.innerHTML = note.innerHTML.replace(/<a[^>]*wiki-ref-back[^>]*>[\s\S]*?<\/a>/i, '');
      go.setAttribute('href', a.getAttribute('href'));
      card.classList.add('on');
      place(a);
    }

    function hide() {
      card.classList.remove('on');
      cur = null;
    }

    Array.prototype.forEach.call(links, function (a) {
      a.addEventListener('mouseenter', function () { clearTimeout(timer); show(a); });
      a.addEventListener('mouseleave', function () { timer = setTimeout(hide, 200); });
      a.addEventListener('focus', function () { show(a); });
      a.addEventListener('click', function (e) {
        /* 触屏没有 hover：第一次点只出卡片，卡片里的「跳到脚注」负责跳转 */
        e.preventDefault();
        show(a);
      });
    });
    card.addEventListener('mouseenter', function () { clearTimeout(timer); });
    card.addEventListener('mouseleave', function () { timer = setTimeout(hide, 200); });
    x.addEventListener('click', hide);
    go.addEventListener('click', function (e) {
      e.preventDefault();
      var note = cur && noteOf(cur);
      hide();
      if (!note) return;
      note.scrollIntoView({ behavior: 'smooth', block: 'center' });
      note.classList.remove('wk-ref-flash');
      void note.offsetWidth;
      note.classList.add('wk-ref-flash');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') hide();
    });
    window.addEventListener('scroll', function () {
      if (cur) place(cur);
    }, { passive: true });
    window.addEventListener('resize', hide);
  })();

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- 黑幕：触屏也能点开 ---------- */
  body.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('.wiki-hide') : null;
    if (!el) return;
    el.classList.toggle('open');
  });

  /* ---------- 打开带 # 的链接时给一点上方留白 ---------- */
  if (location.hash.length > 1) {
    var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) setTimeout(function () { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 200);
  }
})();
