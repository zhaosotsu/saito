/* ===== checkin.js — 首页「纪念日打卡」（2026-11-11 改版） =====
   ★ 需求变更：打卡属于**首页的纪念日事件**，不是 blog 文章。
     所以这里不再读 `#checkin-root`（那个已经删掉），改成：
       · 日历里打过「紀念日 / 纪念日」标签的事件行多一颗「打卡」按钮；
       · 点按钮弹出这张卡：今日 / 累计 / 今年 / 我的天数 + 最近打卡的人；
       · 打完之后，事件行上的按钮变成「已打卡」。
   数据仍然走 `/api/checkin`（D1 表 checkins，懒建、一天一条、北京时间）；
   事件的身份 key = `ev:<月>-<日>:<事件名>`，和文章 slug 不会撞。

   ★ 身份：登录 = uid；游客 = localStorage['ci_did']（8–40 位字母数字）。 */
(function () {
  'use strict';

  var MODAL_ID = 'evc-modal';
  var BUSY = false;
  var STATE = null;
  var CURRENT = null;   /* {key, name, date, btn} */

  /* ---------- 设备标识（和以前同一个 key，老访客的打卡记录还在） ---------- */
  function getDid() {
    var key = 'ci_did';
    var v = '';
    try { v = localStorage.getItem(key) || ''; } catch (e) {}
    if (/^[a-z0-9]{8,40}$/i.test(v)) return v;
    var s = '';
    try { if (window.crypto && crypto.randomUUID) s = crypto.randomUUID().replace(/-/g, ''); } catch (e) {}
    if (!s) {
      s = '';
      var abc = 'abcdef0123456789';
      for (var i = 0; i < 32; i++) s += abc[Math.floor(Math.random() * abc.length)];
    }
    try { localStorage.setItem(key, s); } catch (e) {}
    return s;
  }
  var DID = getDid();

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function bjToday() {
    var d = new Date(Date.now() + 8 * 3600000);
    return d.toISOString().slice(0, 10);
  }

  /* ---------- 样式 ---------- */
  function injectCSS() {
    if (document.getElementById('evc-css')) return;
    var s = document.createElement('style');
    s.id = 'evc-css';
    s.textContent = [
      '#evc-modal{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;padding:16px;',
      'opacity:0;visibility:hidden;pointer-events:none;transition:opacity .22s ease,visibility 0s linear .22s}',
      '#evc-modal.open{opacity:1;visibility:visible;pointer-events:auto;transition:opacity .22s ease,visibility 0s}',
      '.evc-mask{position:absolute;inset:0;background:rgba(17,24,39,.45);backdrop-filter:blur(3px)}',
      '.evc-card{position:relative;width:100%;max-width:382px;max-height:calc(100vh - 32px);overflow-y:auto;',
      'border-radius:18px;background:#fff;border:1px solid #e8eaed;box-shadow:0 24px 60px rgba(16,24,40,.24);',
      'padding:16px 18px 14px;transform:translateY(10px) scale(.985);transition:transform .26s cubic-bezier(.22,1,.36,1)}',
      '#evc-modal.open .evc-card{transform:none}',
      '.dark .evc-card{background:#1a1a1a;border-color:#2a2a2a;box-shadow:0 24px 60px rgba(0,0,0,.6)}',
      '.evc-head{display:flex;align-items:center;gap:8px}',
      '.evc-kicker{font-size:9.5px;font-family:ui-monospace,monospace;letter-spacing:.13em;text-transform:uppercase;color:#9ca3af}',
      '.dark .evc-kicker{color:#6b7280}',
      '.evc-x{margin-left:auto;width:28px;height:28px;display:flex;align-items:center;justify-content:center;',
      'border:0;border-radius:8px;background:transparent;color:#9ca3af;font-size:17px;line-height:1;cursor:pointer;',
      'transition:background .16s,color .16s}',
      '.evc-x:hover{background:#f3f4f6;color:#374151}.dark .evc-x:hover{background:#262626;color:#e5e7eb}',
      '.evc-title{margin:7px 0 0;font-size:18px;font-weight:700;line-height:1.4;color:#111827;overflow-wrap:break-word}',
      '.dark .evc-title{color:#f3f4f6}',
      '.evc-date{margin:3px 0 0;font-size:10.5px;font-family:ui-monospace,monospace;color:#9ca3af}',
      '.dark .evc-date{color:#6b7280}',
      '.evc-date .today{display:inline-flex;align-items:center;height:15px;margin-left:5px;padding:0 5px;border-radius:4px;',
      'font-size:9px;font-weight:700;color:#059669;background:rgba(16,185,129,.12);vertical-align:1px}',
      '.dark .evc-date .today{color:#34d399;background:rgba(52,211,153,.14)}',
      '.evc-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;margin-top:13px}',
      '.evc-stat{display:flex;flex-direction:column;align-items:center;gap:1px;padding:7px 3px;border-radius:10px;',
      'background:#f8f9fb;border:1px solid #eef0f3}',
      '.dark .evc-stat{background:#151515;border-color:#242424}',
      '.evc-stat b{font-size:16px;font-weight:700;font-family:ui-monospace,monospace;color:#111827;font-variant-numeric:tabular-nums;line-height:1.2}',
      '.dark .evc-stat b{color:#f3f4f6}',
      '.evc-stat b.hot{color:#2563eb}.dark .evc-stat b.hot{color:#60a5fa}',
      '.evc-stat span{font-size:8.5px;font-family:ui-monospace,monospace;color:#a0a7b1;letter-spacing:.03em}',
      '.dark .evc-stat span{color:#6b7280}',
      '.evc-btn{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:40px;margin-top:13px;',
      'border:0;border-radius:11px;background:#3b82f6;color:#fff;font-size:12.5px;font-weight:700;font-family:inherit;',
      'cursor:pointer;box-shadow:0 2px 8px rgba(59,130,246,.28);transition:background .18s,transform .16s}',
      '.evc-btn:hover{background:#2563eb}.evc-btn:active{transform:scale(.98)}',
      '.evc-btn:disabled{opacity:.7;cursor:not-allowed;box-shadow:none}',
      '.evc-btn.done{background:#10b981;box-shadow:0 2px 8px rgba(16,185,129,.24)}.evc-btn.done:hover{background:#059669}',
      '.evc-btn svg{width:14px;height:14px}',
      '.evc-foot{display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-top:11px}',
      '.evc-recent{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;flex:1}',
      '.evc-chip{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;font-size:9.5px;',
      'font-family:ui-monospace,monospace;background:rgba(107,114,128,.08);color:#6b7280;max-width:150px;',
      'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dark .evc-chip{background:rgba(255,255,255,.05);color:#9ca3af}',
      '.evc-chip.mine{background:rgba(59,130,246,.1);color:#2563eb}.dark .evc-chip.mine{background:rgba(96,165,250,.14);color:#93c5fd}',
      '.evc-msg{font-size:9.5px;font-family:ui-monospace,monospace;color:#b0b6bf;white-space:nowrap;margin-left:auto}',
      '.dark .evc-msg{color:#525b66}',
      '.evc-msg.ok{color:#059669}.dark .evc-msg.ok{color:#34d399}',
      '.evc-msg.err{color:#dc2626}.dark .evc-msg.err{color:#f87171}',
      '.evc-empty{font-size:10px;font-family:ui-monospace,monospace;color:#b0b6bf}.dark .evc-empty{color:#525b66}',
      '@media(max-width:640px){.evc-card{padding:14px 14px 12px;border-radius:16px}.evc-stat b{font-size:15px}.evc-msg{margin-left:0}}',
      '@media(prefers-reduced-motion:reduce){#evc-modal,.evc-card{transition:none!important}}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ---------- 弹窗 DOM ---------- */
  function ensureModal() {
    var m = document.getElementById(MODAL_ID);
    if (m) return m;
    m = document.createElement('div');
    m.id = MODAL_ID;
    m.setAttribute('aria-hidden', 'true');
    m.innerHTML =
      '<div class="evc-mask"></div>' +
      '<div class="evc-card" role="dialog" aria-modal="true" aria-labelledby="evc-title">' +
        '<div class="evc-head">' +
          '<span class="evc-kicker">紀念日打卡 / CHECK-IN</span>' +
          '<button type="button" class="evc-x" aria-label="关闭">×</button>' +
        '</div>' +
        '<h3 class="evc-title" id="evc-title">—</h3>' +
        '<p class="evc-date" id="evc-date">—</p>' +
        '<div class="evc-stats">' +
          '<div class="evc-stat"><b class="hot" id="evc-today">–</b><span>今日</span></div>' +
          '<div class="evc-stat"><b id="evc-total">–</b><span>累计</span></div>' +
          '<div class="evc-stat"><b id="evc-year">–</b><span>今年</span></div>' +
          '<div class="evc-stat"><b id="evc-mine">–</b><span>我的天数</span></div>' +
        '</div>' +
        '<button type="button" class="evc-btn" id="evc-btn">打 卡</button>' +
        '<div class="evc-foot">' +
          '<div class="evc-recent" id="evc-recent"></div>' +
          '<span class="evc-msg" id="evc-msg"></span>' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);

    m.querySelector('.evc-mask').addEventListener('click', close);
    m.querySelector('.evc-x').addEventListener('click', close);
    m.querySelector('#evc-btn').addEventListener('click', submit);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && m.classList.contains('open')) close();
    });
    return m;
  }

  function open() {
    var m = ensureModal();
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  function close() {
    var m = document.getElementById(MODAL_ID);
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  /* ---------- 渲染 ---------- */
  function setText(id, v) {
    var el = document.getElementById(id);
    if (el) el.textContent = v;
  }

  function render(data) {
    STATE = data;
    var me = data && data.me;
    var done = !!(me && me.today);

    setText('evc-total', Number(data && data.total) || 0);
    setText('evc-today', Number(data && data.today) || 0);
    setText('evc-year', Number(data && data.year) || 0);
    setText('evc-mine', me ? (me.days || 0) : 0);

    var btn = document.getElementById('evc-btn');
    if (btn) {
      btn.disabled = done;
      btn.className = 'evc-btn' + (done ? ' done' : '');
      btn.innerHTML = done
        ? '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>今天已打卡'
        : '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>打 卡';
    }

    /* 最近打卡的人：按昵称合并，匿名都是「旅人」，铺开像刷屏 */
    var box = document.getElementById('evc-recent');
    var recent = (data && data.recent) || [];
    if (box) {
      if (!recent.length) {
        box.innerHTML = '<span class="evc-empty">还没有人打卡，你可以是第一个。</span>';
      } else {
        var order = [], count = {};
        recent.forEach(function (r) {
          var n = r.nick || '旅人';
          if (!count[n]) { count[n] = 0; order.push(n); }
          count[n]++;
        });
        box.innerHTML = '<span class="evc-empty" style="margin-right:2px">最近</span>' +
          order.slice(0, 6).map(function (n) {
            return '<span class="evc-chip">' + esc(n) + (count[n] > 1 ? ' ×' + count[n] : '') + '</span>';
          }).join('') +
          (me && me.streak > 1 ? '<span class="evc-chip mine" title="连续打卡">连续 ' + me.streak + ' 天</span>' : '');
      }
    }
    updateRowButton(done);
  }

  function updateRowButton(done) {
    if (!CURRENT || !CURRENT.btn) return;
    var b = CURRENT.btn;
    if (done) {
      b.classList.add('done');
      b.textContent = '已打卡';
      b.title = '今天已经打过卡啦';
    }
  }

  function setMsg(text, kind) {
    var el = document.getElementById('evc-msg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'evc-msg' + (kind ? ' ' + kind : '');
  }

  /* ---------- 数据 ---------- */
  function summary() {
    return fetch('/api/checkin?slug=' + encodeURIComponent(CURRENT.key) + '&did=' + encodeURIComponent(DID), {
      headers: { 'Accept': 'application/json' }
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.error) || '读取失败');
      return d;
    });
  }

  function submit() {
    if (BUSY || !CURRENT) return;
    if (STATE && STATE.me && STATE.me.today) return;
    BUSY = true;
    var btn = document.getElementById('evc-btn');
    if (btn) btn.disabled = true;
    setMsg('打卡中…', '');

    fetch('/api/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: CURRENT.key, did: DID })
    }).then(function (r) { return r.json(); }).then(function (d) {
      BUSY = false;
      if (!d || !d.ok) {
        setMsg((d && d.error) || '打卡失败', 'err');
        if (btn) btn.disabled = false;
        return;
      }
      render(d);
      setMsg(d.already ? '今天已经打过卡啦' : '打卡成功 · 明天见', 'ok');
    }).catch(function () {
      BUSY = false;
      setMsg('网络异常，稍后再试', 'err');
      if (btn) btn.disabled = false;
    });
  }

  /* ---------- 打开：来自事件行上的「打卡」按钮 ---------- */
  function openFor(btn) {
    if (!btn) return;
    CURRENT = {
      key: btn.getAttribute('data-ev-key') || '',
      name: btn.getAttribute('data-ev-name') || '',
      date: btn.getAttribute('data-ev-date') || '',
      btn: btn
    };
    if (!CURRENT.key) return;

    injectCSS();
    var m = ensureModal();
    var title = document.getElementById('evc-title');
    if (title) title.textContent = CURRENT.name || '紀念日';
    var dateEl = document.getElementById('evc-date');
    if (dateEl) {
      var today = bjToday();
      var isToday = btn.getAttribute('data-ev-is-today') === '1';
      dateEl.innerHTML = esc(CURRENT.date) +
        (isToday ? '<span class="today">今天</span>' : '') +
        (btn.getAttribute('data-ev-tag') ? ' · ' + esc(btn.getAttribute('data-ev-tag')) : '');
    }
    setMsg('', '');
    open();

    /* 先清空旧数据，避免上一张卡的数字停在新事件上 */
    setText('evc-total', '–'); setText('evc-today', '–'); setText('evc-year', '–'); setText('evc-mine', '–');
    var box = document.getElementById('evc-recent');
    if (box) box.innerHTML = '<span class="evc-empty">读取中…</span>';
    var b = document.getElementById('evc-btn');
    if (b) { b.disabled = true; b.className = 'evc-btn'; b.textContent = '读取中…'; }

    summary().then(function (d) {
      render(d);
    }).catch(function (e) {
      setMsg(e && e.message ? e.message : '读取失败', 'err');
      if (b) { b.disabled = false; b.textContent = '打 卡'; }
    });
  }
  window.openEventCheckin = openFor;

  /* ---------- 首页「最近的纪念日」打卡条 ----------
     不在每个事件行上都放按钮（Perfume 記念日 有几十条，会把日历铺满），
     只在首页挑最近的 4 个纪念日列出来；点「打卡」开同一张卡。 */
  function bjNowParts() {
    var d = new Date(Date.now() + 8 * 3600000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }
  function daysUntil(m, day) {
    var n = bjNowParts();
    var base = Date.UTC(n.y, n.m - 1, n.d);
    var t = Date.UTC(n.y, m - 1, day);
    var diff = Math.round((t - base) / 86400000);
    if (diff < 0) {
      t = Date.UTC(n.y + 1, m - 1, day);
      diff = Math.round((t - base) / 86400000);
    }
    return diff;
  }
  var stripSig = '';

  function renderMemorialStrip() {
    var box = document.getElementById('memorial-list');
    var sec = document.getElementById('memorial-section');
    if (!box) return;
    var events = window.allEvents || [];
    if (!events.length) return;

    var list = [];
    events.forEach(function (e) {
      var tag = e.Type || e.Types || e.type || '';
      if (Array.isArray(tag)) tag = tag.join(' / ');
      if (!/記念|纪念/.test(String(tag))) return;
      var m = parseInt(String(e.Month || e.month || '').replace(/[^\d]/g, ''));
      var d = parseInt(String(e.Day || e.day || '').replace(/[^\d]/g, ''));
      if (!m || !d) return;
      list.push({ e: e, m: m, d: d, days: daysUntil(m, d), tag: String(tag) });
    });
    list.sort(function (a, b) { return a.days - b.days; });
    list = list.slice(0, 4);

    var sig = list.map(function (x) { return x.m + '-' + x.d + '-' + x.e.Name + ':' + x.days; }).join('|');
    if (sig === stripSig) return;
    stripSig = sig;

    if (!list.length) {
      if (sec) sec.classList.add('hidden');
      return;
    }
    if (sec) sec.classList.remove('hidden');

    box.innerHTML = list.map(function (x) {
      var key = 'ev:' + x.m + '-' + x.d + ':' + String(x.e.Name || '');
      var date = x.m + ' 月 ' + x.d + ' 日';
      var left = x.days === 0 ? '今天' : (x.days === 1 ? 'あと 1 日' : 'あと ' + x.days + ' 日');
      return '<div class="mem-item' + (x.days === 0 ? ' is-today' : '') + '">' +
        '<span class="mem-date">' + esc(date) + '</span>' +
        '<span class="mem-name">' + esc(x.e.Name || '') + '</span>' +
        '<span class="mem-left">' + esc(left) + '</span>' +
        '<button type="button" class="ev-check" title="给这个纪念日打卡"' +
          ' data-ev-key="' + esc(key) + '"' +
          ' data-ev-name="' + esc(x.e.Name || '') + '"' +
          ' data-ev-date="' + esc(date) + '"' +
          ' data-ev-tag="' + esc(x.tag) + '"' +
          ' data-ev-is-today="' + (x.days === 0 ? '1' : '0') + '">打卡</button>' +
      '</div>';
    }).join('');

    if (typeof window.hmEnter === 'function') window.hmEnter('#memorial-list .mem-item', 45, 4, 40);
  }
  window.renderMemorialStrip = renderMemorialStrip;

  /* 事件数据是 calendar.js 异步拉的：先等一会儿，拿到再渲染 */
  function waitForEvents(tries) {
    if ((window.allEvents || []).length || tries <= 0) {
      renderMemorialStrip();
      return;
    }
    setTimeout(function () { waitForEvents(tries - 1); }, 300);
  }

  /* document 委托：日历重渲染后按钮也不会丢 */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('.ev-check') : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    openFor(btn);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { waitForEvents(30); });
  } else {
    waitForEvents(30);
  }
})();
