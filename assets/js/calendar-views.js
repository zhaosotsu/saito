/* ===== 首页视图切换 + 统一筛选（2026-11-11 新版式） =====
   ★ 月序：以**当前月**为起点循环排列（11 月打开 = 11, 12, 1 … 10），
     月历 / 時間線 / 卡片 / 列表四种视图共用 `sortCyclic()` 这一套口径，
     函数在 config.js（monthOrder / monthRank / monthYearOffset）。
   ★ 保留的对外 API（别乱改，别处还在调）：
     window.renderCurrentView / switchView / setTagFilter / clearTagFilter / clearAllFilters
     window.__clearTag / __clearQuery / runFilters / initViews
   ★ DOM 锚点（搜索、日选择器、倒计时定位都靠它们）：
     #calendar-flow .month-block[data-month] .day-picker-container
     .month-list .event-item .day-label .event-name .tag .wiki-link .empty-hint */
(function () {
  'use strict';

  var VIEW_KEY = 'home_view';
  var VIEWS = [
    { id: 'month',    label: '月历' },
    { id: 'timeline', label: '時間線' },
    { id: 'card',     label: '卡片' },
    { id: 'list',     label: '列表' }
  ];

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function monthOf(e) { return parseInt(String(e.Month || e.month || '').replace(/[^\d]/g, '')) || 0; }
  function dayVal(e) { return e.Day || e.day; }
  function dayText(v) {
    if (v === null || v === undefined || v === '') return '浮动';
    var s = String(v);
    if (s.indexOf('日') >= 0 || s === '浮动') return s;
    return s + '日';
  }
  function tagOf(e) {
    var t = e.Type || e.Types || e.type || '节日·节气';
    if (Array.isArray(t)) t = t.join(' / ');
    return t;
  }
  function classOf(e) { return e._vaultTag || getTagClass(tagOf(e)); }
  function nameHtml(e) {
    var kw = (e.Wiki && e.Wiki.trim() !== '') ? e.Wiki : e.Name;
    return '<span class="wiki-link" data-k="' + esc(kw) + '">' + esc(e.Name) + '</span>';
  }
  function tagChip(e) {
    var t = tagOf(e);
    return '<span class="tag ' + classOf(e) + '" onclick="window.setTagFilter(\'' + esc(t).replace(/'/g, "\\'") + '\')">' + esc(t) + '</span>';
  }
  /* 事件锚点：`#ev-<月>-<日>-<名字 hash>`，文章里 [[事件:…]] 和分享链接都跳到这里。
     ★ 算法必须和 assets/js/refs.js 的 evHash() 完全一致，改一处要改两处。 */
  function evHash(s) {
    var t = String(s || ''), h = 0;
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    return h.toString(36).slice(0, 4);
  }

  /* ---------- 当前月 / 今天 ---------- */
  function nowParts() {
    var d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
  }
  function isToday(m, day, yearOffset) {
    var n = nowParts();
    var dayNum = parseInt(day);
    return yearOffset === 0 && m === n.m && !isNaN(dayNum) && dayNum === n.d;
  }

  /* ---------- 循环月序排序（四种视图共用） ---------- */
  function sortCyclic(a, b) {
    var ra = monthRank(monthOf(a)), rb = monthRank(monthOf(b));
    if (ra !== rb) return ra - rb;
    return (parseInt(dayVal(a)) || 999) - (parseInt(dayVal(b)) || 999);
  }

  /* ---------- 私密事件（解锁后由 vault.js 写入） ---------- */
  window.__vaultItems = window.__vaultItems || [];
  function allEventsWithVault() {
    var base = window.allEvents || [];
    var extra = window.__vaultItems || [];
    if (!extra.length) return base;
    var seen = {};
    base.forEach(function (e) {
      seen['v_' + (e.Month || e.month) + '_' + (e.Day || e.day) + '_' + e.Name] = 1;
    });
    return base.concat(extra.filter(function (e) {
      return !seen['v_' + (e.Month || e.month) + '_' + (e.Day || e.day) + '_' + e.Name];
    }));
  }

  /* ---------- 筛选状态（唯一来源：window.activeTag） ---------- */
  function currentTag() { return window.activeTag || null; }
  function currentQuery() {
    var el = document.getElementById('searchInput');
    return el ? el.value.toLowerCase().trim() : '';
  }
  function matchEvent(e, q, tag) {
    var hay = (String(e.Name || '') + ' ' + tagOf(e)).toLowerCase();
    if (q && hay.indexOf(q) === -1) return false;
    if (tag && hay.indexOf(String(tag).toLowerCase()) === -1) return false;
    return true;
  }
  function filteredEvents() {
    var q = currentQuery(), tag = currentTag();
    return allEventsWithVault().filter(function (e) {
      var m = monthOf(e);
      return m >= 1 && m <= 12 && matchEvent(e, q, tag);
    }).sort(sortCyclic);
  }

  /* ---------- 筛选状态栏 ---------- */
  function updateFilterBar() {
    var bar = document.getElementById('filterState');
    var box = document.getElementById('fs-pills');
    var tag = currentTag(), q = currentQuery();
    var on = !!(tag || q);

    if (bar) bar.classList.toggle('fs-on', on);

    if (box) {
      var key = (tag || '') + '|' + (q || '');
      if (box.getAttribute('data-key') !== key) {
        box.setAttribute('data-key', key);
        var html = '';
        if (tag) {
          html += '<span class="fs-pill"><span class="fs-k">标签</span>' + esc(tag) +
                  '<button type="button" onclick="window.__clearTag()" aria-label="移除">×</button></span>';
        }
        if (q) {
          html += '<span class="fs-pill fs-pill-q"><span class="fs-k">搜索</span>' + esc(q) +
                  '<button type="button" onclick="window.__clearQuery()" aria-label="移除">×</button></span>';
        }
        box.innerHTML = html;
      }
    }
  }

  /* ---------- 月历 ---------- */
  function renderMonthView(root) {
    var q = currentQuery(), tag = currentTag(), any = !!(q || tag);
    var data = allEventsWithVault();
    var n = nowParts();
    root.innerHTML = '';

    monthOrder().forEach(function (m) {
      var yr = monthYearOffset(m);
      var isCur = m === n.m;
      var mEvents = data.filter(function (e) { return monthOf(e) === m && matchEvent(e, q, tag); });
      mEvents.sort(function (a, b) {
        return (parseInt(dayVal(a)) || 999) - (parseInt(dayVal(b)) || 999);
      });

      var listHtml = '';
      mEvents.forEach(function (e) {
        var dt = dayText(dayVal(e));
        var isFloat = dt === '浮动';
        var today = isToday(m, dayVal(e), yr);
        var tagStr = tagOf(e);
        var dayNum = parseInt(dayVal(e));
        var dayKey = isNaN(dayNum) ? String(dayVal(e) || 'x') : String(dayNum);
        var anchor = 'ev-' + m + '-' + dayKey + '-' + evHash(e.Name);
        listHtml +=
          '<li class="event-item' + (isFloat ? ' is-float' : '') + (today ? ' is-today' : '') + '" id="' + anchor + '">' +
            '<span class="day-label' + (isFloat ? ' is-float' : '') + '">' + esc(dt) + '</span>' +
            '<span class="event-name">' +
              nameHtml(e) +
              (today ? '<span class="ev-today">今天</span>' : '') +
            '</span>' +
            '<span class="ev-tags">' + tagChip(e) + '</span>' +
          '</li>';
      });

      var showHint = (mEvents.length === 0) && any;
      var block = document.createElement('div');
      block.className = 'month-block' + (isCur ? ' is-current' : '') + (mEvents.length ? '' : ' is-empty');
      block.setAttribute('data-month', m);
      block.setAttribute('data-year-offset', yr);
      block.innerHTML =
        '<div class="mb-head">' +
          '<div class="mb-title">' +
            '<span class="mb-num">' + m + '</span>' +
            '<span class="mb-unit">月</span>' +
            (isCur ? '<span class="mb-tag now">本月</span>' : (yr ? '<span class="mb-tag next">翌年</span>' : '')) +
            '<span class="mb-count">' + mEvents.length + ' 個</span>' +
          '</div>' +
          '<div class="day-picker-container hide-scroll"></div>' +
        '</div>' +
        '<ul class="month-list">' + listHtml +
          '<li class="empty-hint' + (showHint ? '' : ' hidden') + '">📭 本月暂无匹配的事件</li>' +
        '</ul>';
      root.appendChild(block);
    });
  }

  /* ---------- 時間線 ---------- */
  function renderTimelineView(root) {
    var list = filteredEvents();
    var n = nowParts();
    if (!list.length) { root.innerHTML = '<div class="view-empty">暂无匹配的事件</div>'; return; }
    var html = '<div class="tl">', lastM = 0;
    list.forEach(function (e) {
      var m = monthOf(e);
      if (m !== lastM) {
        html += '<div class="tl-month' + (m === n.m ? ' is-current' : '') + '">' + m + ' 月' +
          (m === n.m ? '<span class="mb-tag now">本月</span>' : (monthYearOffset(m) ? '<span class="mb-tag next">翌年</span>' : '')) +
          '</div>';
        lastM = m;
      }
      var today = isToday(m, dayVal(e), monthYearOffset(m));
      html += '<div class="tl-item' + (today ? ' is-today' : '') + '">' +
        '<span class="tl-dot"></span>' +
        '<span class="tl-day">' + esc(dayText(dayVal(e))) + '</span>' +
        '<span class="tl-body">' + nameHtml(e) + tagChip(e) + (today ? '<span class="ev-today">今天</span>' : '') + '</span>' +
      '</div>';
    });
    root.innerHTML = html + '</div>';
  }

  /* ---------- 卡片 ---------- */
  function renderCardView(root) {
    var list = filteredEvents();
    var n = nowParts();
    if (!list.length) { root.innerHTML = '<div class="view-empty">暂无匹配的事件</div>'; return; }
    root.innerHTML = '<div class="cv-grid">' + list.map(function (e) {
      var m = monthOf(e);
      var yr = monthYearOffset(m);
      var today = isToday(m, dayVal(e), yr);
      return '<div class="cv-card' + (today ? ' is-today' : '') + (m === n.m ? ' is-current' : '') + '">' +
        '<div class="cv-top">' +
          '<span class="cv-month">' + m + '月' + (yr ? '·翌年' : '') + '</span>' +
          '<span class="cv-day">' + esc(dayText(dayVal(e))) + '</span>' +
        '</div>' +
        '<div class="cv-name">' + nameHtml(e) + '</div>' +
        '<div class="cv-foot">' + tagChip(e) + (today ? '<span class="ev-today">今天</span>' : '') + '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  /* ---------- 列表 ---------- */
  function renderListView(root) {
    var list = filteredEvents();
    if (!list.length) { root.innerHTML = '<div class="view-empty">暂无匹配的事件</div>'; return; }
    root.innerHTML = '<div class="lv">' + list.map(function (e) {
      var m = monthOf(e);
      var yr = monthYearOffset(m);
      var today = isToday(m, dayVal(e), yr);
      return '<div class="lv-item' + (today ? ' is-today' : '') + '">' +
        '<span class="lv-date"><span class="lv-m">' + m + '月' + (yr ? '·翌年' : '') + '</span>' +
        '<span class="lv-d">' + esc(dayText(dayVal(e))) + '</span></span>' +
        '<span class="lv-name">' + nameHtml(e) + '</span>' +
        (today ? '<span class="ev-today">今天</span>' : '') +
        tagChip(e) +
      '</div>';
    }).join('') + '</div>';
  }

  /* ---------- 视图状态 ---------- */
  var animateOnce = false;   /* 只有首屏 / 切视图时给卡片加入场动画，筛选重渲染不重复播 */
  var hashJumped = false;    /* 锚点（#ev-…）只跳一次 */

  /* 从文章里的 [[事件:…]] 或分享链接进来：滚到那条事件并闪一下 */
  function jumpToHash() {
    if (hashJumped) return;
    var h = location.hash || '';
    if (h.indexOf('#ev-') !== 0) return;
    var el = document.getElementById(h.slice(1));
    if (!el) return;
    hashJumped = true;
    setTimeout(function () {
      var top = el.getBoundingClientRect().top + window.pageYOffset - 110;
      window.scrollTo({ top: top, behavior: 'smooth' });
      el.classList.add('is-flash');
      setTimeout(function () { el.classList.remove('is-flash'); }, 2600);
    }, 80);
  }

  function animateView(v) {
    if (typeof window.hmEnter !== 'function') return;
    if (v === 'month') window.hmEnter('#calendar-flow > .month-block', 45, 8);
    else if (v === 'timeline') window.hmEnter('#calendar-flow .tl-item', 22, 14);
    else if (v === 'card') window.hmEnter('#calendar-flow .cv-card', 22, 14);
    else window.hmEnter('#calendar-flow .lv-item', 18, 14);
  }

  function currentView() {
    var v = '';
    try { v = localStorage.getItem(VIEW_KEY) || ''; } catch (e) {}
    for (var i = 0; i < VIEWS.length; i++) if (VIEWS[i].id === v) return v;
    try {
      var q = new URLSearchParams(location.search).get('view');
      for (var j = 0; j < VIEWS.length; j++) if (VIEWS[j].id === q) return q;
    } catch (e) {}
    return 'month';
  }
  function syncSeg() {
    var cur = currentView();
    document.querySelectorAll('#view-seg .vs-btn').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === cur);
    });
  }

  /* ---------- 总渲染 ---------- */
  function render() {
    var root = document.getElementById('calendar-flow');
    if (!root || !window.allEvents) return;

    /* 数据还没回来时别先铺 12 个空月块（加载提示还在就继续等） */
    var loading = document.getElementById('notion-loading');
    var vaultN = (window.__vaultItems || []).length;
    if (!window.allEvents.length && !vaultN &&
        loading && loading.style.display !== 'none' && loading.offsetParent !== null) return;

    var v = currentView();
    var map = { month: renderMonthView, timeline: renderTimelineView, card: renderCardView, list: renderListView };
    (map[v] || renderMonthView)(root);

    if (v === 'month' && typeof initDayPickers === 'function') initDayPickers();
    if (typeof initWikiLinks === 'function') initWikiLinks();
    if (typeof window.decorateWikiLinks === 'function') window.decorateWikiLinks();

    if (animateOnce) { animateView(v); animateOnce = false; }
    if (v === 'month') jumpToHash();

    updateFilterBar();

    var q = currentQuery(), tag = currentTag();
    var total = filteredEvents().length;
    var nr = document.getElementById('no-results');
    if (nr) nr.style.display = (total === 0 && (q || tag)) ? 'block' : 'none';

    var cnt = document.getElementById('event-count');
    if (cnt) cnt.textContent = total + ' 個事件';

    /* 纪念日打卡条依赖事件数据：数据到了就重算一次（checkin.js 提供） */
    if (typeof window.renderMemorialStrip === 'function') window.renderMemorialStrip();

    if (typeof window.applyEditButtons === 'function') window.applyEditButtons();
  }
  window.renderCurrentView = render;

  /* ---------- 对外 API ---------- */
  window.switchView = function (v) {
    if (v === currentView()) return;
    try { localStorage.setItem(VIEW_KEY, v); } catch (e) {}
    syncSeg();
    var root = document.getElementById('calendar-flow');
    if (!root) { render(); return; }
    root.classList.add('view-swap');
    setTimeout(function () {
      animateOnce = true;
      render();
      root.classList.remove('view-swap');
      try {
        history.replaceState(null, '', v === 'month' ? location.pathname : location.pathname + '?view=' + v);
      } catch (e) {}
    }, 170);
  };

  window.setTagFilter = function (t) {
    t = String(t);
    window.activeTag = (window.activeTag === t) ? null : t;
    var root = document.getElementById('calendar-flow');
    if (root) {
      root.classList.add('view-swap');
      setTimeout(function () { render(); root.classList.remove('view-swap'); }, 170);
    } else { render(); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  window.__clearTag = function () {
    window.activeTag = null;
    render();
  };
  window.__clearQuery = function () {
    var si = document.getElementById('searchInput');
    if (si) si.value = '';
    render();
  };
  window.clearTagFilter = window.clearAllFilters = function () {
    window.activeTag = null;
    var si = document.getElementById('searchInput');
    if (si) si.value = '';
    document.querySelectorAll('.day-btn.active').forEach(function (b) { b.classList.remove('active'); });
    render();
  };
  /* 兼容旧调用：任何地方调 runFilters 都走统一渲染 */
  window.runFilters = function () { render(); };

  /* ---------- 启动 ---------- */
  window.initViews = function () {
    var root = document.getElementById('calendar-flow');
    if (!root) return;
    /* 带 #ev-… 进来（文章里的 [[事件:…]]）时强制用月历视图，否则锚点根本不存在 */
    if ((location.hash || '').indexOf('#ev-') === 0) {
      try { localStorage.setItem(VIEW_KEY, 'month'); } catch (e) {}
    }
    if (!document.getElementById('view-seg')) {
      var seg = document.createElement('div');
      seg.id = 'view-seg';
      seg.className = 'view-seg';
      seg.innerHTML = VIEWS.map(function (v) {
        return '<button type="button" class="vs-btn" data-v="' + v.id + '" onclick="window.switchView(\'' + v.id + '\')">' + v.label + '</button>';
      }).join('');
      root.parentNode.insertBefore(seg, root);
    }
    syncSeg();
    animateOnce = true;
    render();
  };

  /* 搜索框 → 重新渲染（120ms 防抖：连打时不至于每个字都整块重渲染一次） */
  document.addEventListener('DOMContentLoaded', function () {
    var si = document.getElementById('searchInput');
    var timer = null;
    function kick() {
      var root = document.getElementById('calendar-flow');
      if (root) {
        root.classList.add('view-swap');
        setTimeout(function () { render(); root.classList.remove('view-swap'); }, 170);
      } else { render(); }
    }
    if (si) {
      si.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(kick, 120);
      });
    }
    /* 数据比 DOMContentLoaded 先到（缓存命中）时，initViews 已经渲染并播过入场动画，
       这里别再整块重建一次，否则动画会被刚生成的静态 DOM 顶掉 */
    var root = document.getElementById('calendar-flow');
    if (root && root.children.length) return;
    render();
  });
})();
