/* ===== xmas-page.js —— /xmas「クリスマス·感謝感激と未来」期许墙（2026-12-12） =====
   只干三件事：
     1) 对时：算今天是不是平安夜 / 圣诞，不是就显示倒计时（北京时间 +08:00）
     2) 写：POST /api/wish，成功后把新的那张插到墙最前面（不整页重刷）
     3) 读：GET /api/wish 分页，按 id 倒序，点「載入更早的期許」再取一页
   ★ 保持 ES5 写法（var / function / 不写可选链）：Android WebView 壳里也要能跑。 */
(function () {
  'use strict';

  /* ---------- 图桉：跟 /api/wish 的白名单一一对应 ---------- */
  var MOODS = ['snow', 'star', 'gift', 'heart', 'candle', 'bell'];
  var ICON = {
    snow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M4 9.5h16v10.5H4z"/><path d="M4 9.5h16M12 9.5V20"/><path d="M12 9.5S10.8 4.5 8.4 4.5a2.1 2.1 0 000 5zM12 9.5s1.2-5 3.6-5a2.1 2.1 0 010 5z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 20s-7.5-4.7-7.5-9.4A4.1 4.1 0 0112 8.2a4.1 4.1 0 017.5 2.4C19.5 15.3 12 20 12 20z"/></svg>',
    candle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M9 10h6v10H9z"/><path d="M12 3.5c1.6 1.7 2.2 2.9 2.2 3.9a2.2 2.2 0 11-4.4 0c0-1 .6-2.2 2.2-3.9z"/><path d="M12 10V8"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M6.5 17h11c-1.3-1.3-1.8-3-1.8-5V10a3.7 3.7 0 10-7.4 0v2c0 2-.5 3.7-1.8 5z"/><path d="M10 19.5a2 2 0 004 0"/></svg>'
  };

  /* ---------- 小工具 ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* 北京时间（+08:00）：直接加 8 小时再用 UTC getter，绕开本地时区 */
  function bj(ts) { return new Date(ts + 8 * 3600 * 1000); }
  function mdhm(ts) {
    var d = bj(ts);
    return pad2(d.getUTCMonth() + 1) + '.' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }

  /* ---------- 对时 ---------- */
  /* 2026-12-24 00:00 +08:00 = UTC 2026-12-23 16:00 */
  var EVE = Date.UTC(2026, 11, 23, 16, 0, 0);
  var DAY = Date.UTC(2026, 11, 24, 16, 0, 0);   /* 圣诞 00:00 */
  var END = Date.UTC(2026, 11, 25, 16, 0, 0);   /* 12-26 00:00 */

  function paintState() {
    var st = $('xm-state'), t = $('xm-state-t');
    if (!st || !t) return;
    var now = Date.now();
    st.className = 'xm-state';
    if (now < EVE) {
      var left = EVE - now;
      var days = Math.floor(left / 86400000);
      var hrs = Math.floor((left % 86400000) / 3600000);
      t.innerHTML = '距 <b>平安夜</b> 還有 <b>' + days + '</b> 天 ' + hrs + ' 小時 · 期許牆已經可以先寫';
    } else if (now < DAY) {
      st.className = 'xm-state on';
      t.innerHTML = '<b>今天是平安夜</b> · 寫一句給 2026 的感謝，和一句給 2027 的期許';
    } else if (now < END) {
      st.className = 'xm-state on';
      t.innerHTML = '<b>今天是聖誕節</b> · 期許牆還開著，冬至之後就是新的一年';
    } else {
      t.innerHTML = '2026 的聖誕活動已經結束了 · 期許牆保留，隨時可以回來看';
    }
  }

  /* ---------- 图案选择 ---------- */
  var mood = 'snow';
  (function buildMoods() {
    var box = $('xm-moods');
    if (!box) return;
    var html = '';
    for (var i = 0; i < MOODS.length; i++) {
      var m = MOODS[i];
      html += '<button type="button" class="xm-mood' + (i === 0 ? ' on' : '') +
        '" data-mood="' + m + '" aria-label="' + m + '" title="' + m + '">' + ICON[m] + '</button>';
    }
    box.innerHTML = html;
    box.addEventListener('click', function (e) {
      var b = e.target;
      while (b && b !== box && !b.getAttribute('data-mood')) b = b.parentNode;
      if (!b || b === box) return;
      var m = b.getAttribute('data-mood');
      if (MOODS.indexOf(m) < 0) return;
      mood = m;
      var all = box.getElementsByTagName('button');
      for (var j = 0; j < all.length; j++) {
        all[j].className = 'xm-mood' + (all[j].getAttribute('data-mood') === m ? ' on' : '');
      }
    });
  })();

  /* ---------- 字数 ---------- */
  (function counter() {
    var ta = $('xm-text'), c = $('xm-count');
    if (!ta || !c) return;
    function upd() {
      var n = Array.from ? Array.from(ta.value).length : ta.value.length;
      c.textContent = n + ' / 200';
      c.className = 'xm-count' + (n > 200 ? ' over' : '');
    }
    ta.addEventListener('input', upd);
    upd();
  })();

  /* ---------- 期许墙 ---------- */
  var wall = $('xm-wall');
  var moreBtn = $('xm-more');
  var totalEl = $('xm-total');
  var oldest = 0;
  var loading = false;

  function cardHTML(it, fresh) {
    var icon = ICON[it.mood] || ICON.snow;
    return '<div class="xm-card' + (fresh ? ' fresh' : '') + '" data-id="' + (it.id || 0) + '">' +
      '<div class="xm-cw">' + esc(it.text) + '</div>' +
      '<div class="xm-cf">' +
        '<span class="xm-cm">' + icon + '</span>' +
        '<span class="xm-cn">' + esc(it.name || '匿名') + '</span>' +
        '<span class="xm-ct">' + mdhm(it.created_at || Date.now()) + '</span>' +
      '</div></div>';
  }

  function setTotal(n) {
    if (totalEl && typeof n === 'number') totalEl.textContent = n + ' 張';
  }

  function loadMore(reset) {
    if (loading || !wall) return;
    loading = true;
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = '取回中…'; }
    var url = '/api/wish?limit=24' + (reset || !oldest ? '' : '&before=' + oldest);
    fetch(url, { credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        loading = false;
        if (!d || !d.ok) {
          if (reset) wall.innerHTML = '<div class="xm-empty">期許牆暫時取不回來（' + esc((d && d.error) || '接口没响应') + '）</div>';
          if (moreBtn) { moreBtn.style.display = 'none'; }
          return;
        }
        var items = d.items || [];
        if (typeof d.total === 'number') setTotal(d.total);
        if (reset) {
          wall.innerHTML = '';
          oldest = 0;
        }
        if (!items.length) {
          if (reset) wall.innerHTML = '<div class="xm-empty">還沒有人寫。第一張留給你。</div>';
          if (moreBtn) moreBtn.style.display = 'none';
          return;
        }
        var html = '';
        for (var i = 0; i < items.length; i++) {
          html += cardHTML(items[i], false);
          var id = Number(items[i].id) || 0;
          if (id && (!oldest || id < oldest)) oldest = id;
        }
        wall.insertAdjacentHTML('beforeend', html);
        if (moreBtn) {
          moreBtn.disabled = false;
          moreBtn.textContent = '載入更早的期許';
          moreBtn.style.display = d.hasMore ? 'inline-flex' : 'none';
        }
        if (d.disabled) {
          wall.innerHTML = '<div class="xm-empty">期許牆還沒接上存儲（本地預覽時正常），線上就能寫。</div>';
        }
      })
      .catch(function () {
        loading = false;
        if (reset) wall.innerHTML = '<div class="xm-empty">期許牆取不回來，檢查網路後重新整理。</div>';
        if (moreBtn) { moreBtn.disabled = false; moreBtn.style.display = 'none'; }
      });
  }

  if (moreBtn) moreBtn.addEventListener('click', function () { loadMore(false); });

  /* ---------- 提交 ---------- */
  var form = $('xm-form');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = $('xm-msg');
      var btn = $('xm-send');
      var ta = $('xm-text');
      var nm = $('xm-name');
      var hp = $('xm-hp');
      var text = (ta && ta.value || '').trim();
      var n = Array.from ? Array.from(text).length : text.length;
      function say(s, cls) { if (msg) { msg.className = 'xm-msg ' + (cls || ''); msg.textContent = s; } }

      if (n < 4) { say('再多写几个字吧（至少 4 个字）', 'err'); if (ta) ta.focus(); return; }
      if (n > 200) { say('超了 200 字，删一点吧', 'err'); if (ta) ta.focus(); return; }

      btn.disabled = true;
      btn.textContent = '正在貼…';
      say('');

      fetch('/api/wish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: (nm && nm.value || '').trim(),
          text: text,
          mood: mood,
          hp: (hp && hp.value || '')
        })
      }).then(function (r) {
        return r.json().then(function (d) { return { s: r.status, d: d }; });
      }).then(function (res) {
        btn.disabled = false;
        btn.textContent = '貼上期許牆';
        var d = res.d || {};
        if (!d.ok) { say(d.error || '沒貼上去，稍後再試', 'err'); return; }
        say('貼上了。2027 見。', 'ok');
        if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input')); }
        if (d.item && wall) {
          var empty = wall.querySelector('.xm-empty');
          if (empty) wall.innerHTML = '';
          wall.insertAdjacentHTML('afterbegin', cardHTML(d.item, true));
          var first = wall.firstChild;
          if (first && first.scrollIntoView) {
            try { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (err) {}
          }
        }
        if (totalEl && /\d+/.test(totalEl.textContent || '')) {
          setTotal((parseInt(totalEl.textContent, 10) || 0) + 1);
        }
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = '貼上期許牆';
        say('網路不太順，稍後再試一次', 'err');
      });
    });
  }

  /* ---------- 启动 ---------- */
  paintState();
  setInterval(paintState, 60000);
  loadMore(true);
})();
