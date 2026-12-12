/* ===== assets/js/study.js —— 博客页「学习」板块 =====
   · 顶部「文章 / 学习」分段开关（`#blog-seg`，直接复用页面的 .cb-seg 外观）
   · 学习视图：概览卡 + 各科趋势折线（手写 SVG）+ 按场次分组的成绩表（点一行展开明细）
   · 数据一次拉全：GET /api/study?action=all
   ★ 动效一律跟本页既有那套对齐，别自创语言：
     · 视图切换 = `.st-view-out` 淡出上移 → hidden → `.ba-in` 淡入上滑（跟 #posts / #archive 一模一样）
     · 卡片入场 = 页面/blog.css 现成的 `.card-in`（cardIn .35s ease both）+ animation-delay 错峰
     · 列表错峰 = `.ba-in` + animation-delay（跟 #archive 的 .arch-in 同一节奏：40ms 一档）
     · 交互 = hover translateY(-1~-2px) / active scale(.95~.96) / 弹簧 cubic-bezier(.34,1.56,.64,1)
     · 展开收起 = grid-template-rows 0fr→1fr（跟 .cb-more / #compose-box 同一手法）
     · chip 用站点自带的 `.tag` / `.tag-*` 配色；按钮用跟 #archive-btn 同一串 Tailwind 类
     · 折线「画出来」= pathLength=1 + stroke-dashoffset 动画；点位弹簧弹出
   ★ 不动 blog-list.js：只把 #view-post 显示 / 隐藏（#posts / #pager / #archive / #searchInput 的 id 一个都没改）
   ★ 直接链接 /blog?view=study 或 /blog#study。 */
(function () {
  'use strict';

  var API = '/api/study';
  var D = null;              /* 接口数据 { list, exams, subjects, meta } */
  var BUSY = false;
  var BOUND = false;
  var SWITCH_T = 0;
  var READY = false;         /* 首次切换不做过渡，免得刷新时闪一下 */
  var PLACE_ORIG = null;     /* header 搜索框原来的 placeholder */

  var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var EASE = 'cubic-bezier(.22,1,.36,1)';
  /* 跟 #archive-btn 完全同一串类，保证观感一致 */
  var PILL_BTN = 'text-[11px] font-mono px-3 py-1.5 rounded-full bg-gray-100 dark:bg-[#1e1e1e] '
               + 'hover:bg-gray-200 dark:hover:bg-[#2a2a2a] text-gray-500 dark:text-gray-400 '
               + 'transition-colors active:scale-95';

  var S = {
    view: 'post',
    metric: 'rate',    /* rate = 得分率(%) / score = 原始分 */
    range: 10,         /* 折线只画最近几场，0 = 全部 */
    kind: '',          /* 类型筛选 */
    kw: '',            /* 关键词（复用 header 的 #searchInput） */
    subjects: [],      /* 选中的科目，空 = 自动取记录最多的 3 科 */
    manual: false,
    anSort: 'rate'     /* 学情分析排序：rate 得分率 / delta 进步 / std 稳定性 */
  };
  var OPEN = {};       /* 展开的场次：key → true（重渲染后仍然记得） */

  /* 学科配色：多巴胺色（高饱和、明快）。
     ★ 以前是「科目名哈希取色」，历史 / 英语撞到同一个绿；后来手工挑的粉红系
       又让语文 / 政治撞色（CIE Lab ΔE 只有 29.5）。现在这一组固定色用色差算过：
       10 个常见科目两两 ΔE ≥ 32（肉眼能明确区分），换色前请先验色差。
     ★ 分配规则：常见科目固定色；其余科目按名字排序领还没被占的颜色；
       同一份数据里尽量不撞色，刷新后颜色也不会变。 */
  var PALETTE = ['#FF3B30', '#0091EA', '#3949AB', '#FF7A00', '#00C853', '#00BFA5',
                 '#FFB300', '#D500F9', '#6D4C41', '#FF4081', '#546E7A', '#9C27B0'];
  var FIXED_COLOR = {
    '语文': '#FF3B30', '数学': '#0091EA', '英语': '#3949AB', '物理': '#FF7A00',
    '化学': '#00C853', '生物': '#00BFA5', '历史': '#FFB300', '政治': '#D500F9',
    '地理': '#6D4C41', '日语': '#FF4081'
  };
  var COLOR_MAP = {};

  /* ================= 小工具 ================= */
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtDate(d) { return d ? String(d).replace(/-/g, '/') : ''; }
  function fmtMD(d) {
    var p = String(d || '').split('-');
    return p.length === 3 ? (Number(p[1]) + '/' + Number(p[2])) : String(d || '');
  }
  /* 按当前全量科目重排一次颜色：固定色先占位，剩下的科目按名字排序领剩余色 */
  function initColors() {
    COLOR_MAP = {};
    var subs = [];
    ((D && D.list) || []).forEach(function (r) {
      if (r.subject && subs.indexOf(r.subject) < 0) subs.push(r.subject);
    });
    var used = {};
    subs.forEach(function (s) {
      var c = FIXED_COLOR[s];
      if (c && !used[c]) { COLOR_MAP[s] = c; used[c] = 1; }
    });
    subs.filter(function (s) { return !COLOR_MAP[s]; }).sort().forEach(function (s) {
      for (var i = 0; i < PALETTE.length; i++) {
        if (!used[PALETTE[i]]) { COLOR_MAP[s] = PALETTE[i]; used[PALETTE[i]] = 1; return; }
      }
      /* 12 色都用完了（科目特别多）才允许重复 */
      COLOR_MAP[s] = PALETTE[subs.indexOf(s) % PALETTE.length];
    });
  }
  function colorOf(s) {
    s = String(s == null ? '' : s);
    return COLOR_MAP[s] || FIXED_COLOR[s] || PALETTE[0];
  }
  function rateCls(rate) { return rate >= 85 ? 'g' : rate >= 70 ? 'b' : rate >= 60 ? 'y' : 'r'; }
  /* 数字滚动：禁用动效时直接落到终值 */
  function countTo(node, to, suffix, dec) {
    if (!node) return;
    suffix = suffix || '';
    var txt = function (v) { return (dec ? Number(v).toFixed(dec) : Math.round(v)) + suffix; };
    if (REDUCED || !to || typeof requestAnimationFrame !== 'function') { node.textContent = txt(to || 0); return; }
    var t0 = 0, dur = 620;
    function step(ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);                       /* ease-out cubic */
      node.textContent = (p < 1) ? txt(to * e) : txt(to);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function debounce(fn, ms) {
    var t = 0;
    return function () {
      var a = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, a); }, ms);
    };
  }
  /* 重新触发一次动画（页面的既有写法：先删类 → 强制重排 → 再加类） */
  function replay(node, cls) {
    if (!node) return;
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  }
  /* ================= 样式（跟页面同一套调色板与动效值） ================= */
  function styles() {
    if (el('study-css')) return;
    var s = document.createElement('style');
    s.id = 'study-css';
    s.textContent = [
      /* ---- 视图切换：跟 #posts / #archive / #pager 同一套过渡 ---- */
      '#view-post,#view-study{transition:opacity .18s ease, translate .22s ease}',
      '.st-view-out{opacity:0;translate:0 -6px}',

      '.st-wrap{display:flex;flex-direction:column;gap:14px}',
      '.st-card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;box-shadow:0 1px 2px rgba(0,0,0,.04);overflow:hidden}',
      '.dark .st-card{background:#1a1a1a;border-color:#262626}',

      /* ---- 概览卡（跟 .cb-card 同色同圆角同阴影） ---- */
      '.st-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}',
      '.st-kpi{position:relative;overflow:hidden;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:14px 16px 14px 18px;box-shadow:0 1px 2px rgba(0,0,0,.04);',
      '  transition:transform .2s cubic-bezier(.22,1,.36,1),box-shadow .2s ease,border-color .2s ease}',
      '.dark .st-kpi{background:#1a1a1a;border-color:#262626}',
      '.st-kpi:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(15,23,42,.08);border-color:#dbe4f0}',
      '.dark .st-kpi:hover{border-color:#333;box-shadow:0 10px 24px rgba(0,0,0,.5)}',
      '.st-kpi::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:linear-gradient(180deg,#3b82f6,#8b5cf6);opacity:.9}',
      '.st-kpi-l{font-size:10px;font-family:ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase;color:#9ca3af}',
      '.dark .st-kpi-l{color:#6b7280}',
      '.st-kpi-v{font-size:23px;font-weight:800;line-height:1.2;margin-top:5px;color:#111827;font-variant-numeric:tabular-nums;animation:stPop .42s cubic-bezier(.34,1.56,.64,1) both}',
      '.dark .st-kpi-v{color:#f3f4f6}',
      '@keyframes stPop{from{scale:.94;opacity:0}to{scale:1;opacity:1}}',
      '.st-kpi-s{font-size:10.5px;font-family:ui-monospace,monospace;color:#9ca3af;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dark .st-kpi-s{color:#6b7280}',
      '.st-kpi.up .st-kpi-v{color:#059669}.dark .st-kpi.up .st-kpi-v{color:#34d399}',
      '.st-kpi.down .st-kpi-v{color:#dc2626}.dark .st-kpi.down .st-kpi-v{color:#f87171}',

      /* ---- 卡头 ---- */
      '.st-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:13px 16px;border-bottom:1px solid #f0f0f0}',
      '.dark .st-head{border-bottom-color:#242424}',
      '.st-title{font-size:12px;font-weight:700;color:#111827;display:inline-flex;align-items:center;gap:7px}',
      '.dark .st-title{color:#f3f4f6}',
      '.st-title::before{content:"";width:3px;height:12px;border-radius:2px;background:#3b82f6}',
      '.st-sub{font-size:10px;font-family:ui-monospace,monospace;color:#9ca3af}',
      '.dark .st-sub{color:#6b7280}',
      '.st-tools{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',

      /* ---- 分段开关（跟 .cb-seg / .gm-tabs 一致） ---- */
      '.st-seg{display:inline-flex;background:#f3f4f6;border-radius:9px;padding:2px}',
      '.dark .st-seg{background:#242424}',
      '.st-seg button{border:0;background:transparent;font-size:11px;font-weight:600;color:#6b7280;padding:5px 11px;border-radius:7px;cursor:pointer;font-family:inherit;transition:background .18s,color .18s,box-shadow .18s,transform .16s}',
      '.st-seg button:hover{color:#374151}.dark .st-seg button:hover{color:#d1d5db}',
      '.st-seg button:active{transform:scale(.96)}',
      '.st-seg button.on{background:#3b82f6;color:#fff;box-shadow:0 1px 3px rgba(59,130,246,.35)}',

      /* ---- 类型下拉 ---- */
      '.st-select{font-size:11px;font-family:inherit;padding:5px 8px;border-radius:8px;border:1px solid #e5e7eb;background:#f9fafb;color:#374151;outline:0;cursor:pointer;transition:border-color .18s,background .18s}',
      '.dark .st-select{background:#141414;border-color:#262626;color:#d1d5db}',
      '.st-select:focus{border-color:#3b82f6;background:#fff}',
      '.dark .st-select:focus{background:#181818}',

      /* ---- 科目胶囊（中性外观 + 色点，跟站内标签同一语言） ---- */
      '.st-subj{display:flex;flex-wrap:wrap;gap:6px;padding:12px 16px 2px}',
      '.st-pill{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:600;padding:5px 10px;border-radius:8px;border:1px solid transparent;background:#f3f4f6;color:#6b7280;cursor:pointer;font-family:inherit;transition:background .16s,color .16s,box-shadow .16s,transform .16s}',
      '.dark .st-pill{background:#222;color:#9ca3af}',
      '.st-pill:hover{color:#374151;transform:translateY(-1px)}.dark .st-pill:hover{color:#d1d5db}',
      '.st-pill:active{transform:scale(.96)}',
      '.st-pill.on{background:#3b82f6;color:#fff;box-shadow:0 1px 3px rgba(59,130,246,.35)}',
      '.st-pill i{width:7px;height:7px;border-radius:50%;display:inline-block;flex-shrink:0;transition:box-shadow .2s}',
      '.st-pill.on i{box-shadow:0 0 0 2px rgba(255,255,255,.35)}',
      '.st-pill em{font-style:normal;font-size:10px;font-family:ui-monospace,monospace;opacity:.6}',
      '.st-pill.spin{animation:stPillIn .26s cubic-bezier(.34,1.56,.64,1)}',
      '@keyframes stPillIn{from{scale:.86}to{scale:1}}',
      /* ---- 折线图 ---- */
      '.st-chartwrap{position:relative;padding:6px 10px 10px}',
      '.st-chart{width:100%}',
      '.st-chart svg{display:block;width:100%;height:auto;overflow:visible}',
      '.st-chart .gl{stroke:#eef0f3;stroke-width:1}',
      '.dark .st-chart .gl{stroke:#242424}',
      '.st-chart .al{fill:#9ca3af;font-size:10px;font-family:ui-monospace,monospace;animation:stFade .4s ease both}',
      '@keyframes stFade{from{opacity:0}to{opacity:1}}',
      /* 折线：pathLength=1 → 统一用 0→1 的 dashoffset 动画，长度不用算 */
      '.st-ln{fill:none;stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round;stroke-dasharray:1;stroke-dashoffset:1;animation:stDraw .95s cubic-bezier(.22,1,.36,1) forwards}',
      '@keyframes stDraw{to{stroke-dashoffset:0}}',
      /* 点位弹簧弹出 + 最近一次的光环脉冲 */
      '.st-dot{transform-box:fill-box;transform-origin:center}',
      '.st-dotin{animation:stDotIn .34s cubic-bezier(.34,1.56,.64,1) both}',
      '@keyframes stDotIn{from{scale:.2;opacity:0}to{scale:1;opacity:1}}',
      '.st-last{transform-box:fill-box;transform-origin:center;animation:stRing 1.9s ease-out infinite}',
      '@keyframes stRing{0%{scale:1;opacity:.5}70%{scale:2.2;opacity:0}100%{scale:2.2;opacity:0}}',
      '.st-guide{stroke:#3b82f6;stroke-width:1;stroke-dasharray:3 3;opacity:0;transition:opacity .16s ease}',
      '.st-guide.on{opacity:.45}',
      '.st-tip{position:absolute;z-index:6;pointer-events:none;background:rgba(17,24,39,.94);color:#fff;font-size:11px;line-height:1.5;font-family:ui-monospace,monospace;padding:6px 9px;border-radius:9px;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,.24);opacity:0;translate:0 4px;transition:opacity .14s ease,translate .18s cubic-bezier(.22,1,.36,1)}',
      '.dark .st-tip{background:rgba(244,244,245,.96);color:#111827}',
      '.st-tip.on{opacity:1;translate:0 0}',
      '.st-tip b{font-weight:700}',

      /* ---- 场次列表 ---- */
      '.st-exams{padding:4px 10px 10px}',
      '.st-exam{border-radius:12px;transition:background .16s ease}',
      '.st-exam + .st-exam{border-top:1px solid #f0f0f0}',
      '.dark .st-exam + .st-exam{border-top-color:#242424}',
      '.st-exam:hover{background:rgba(59,130,246,.05)}',
      '.st-examhead{display:flex;align-items:center;gap:9px;flex-wrap:wrap;width:100%;background:none;border:0;text-align:left;cursor:pointer;padding:12px 10px;font-family:inherit;border-radius:12px}',
      '.st-caret{width:0;height:0;border-left:5px solid #9ca3af;border-top:4px solid transparent;border-bottom:4px solid transparent;flex-shrink:0;transition:transform .28s cubic-bezier(.22,1,.36,1)}',
      '.st-exam.open .st-caret{transform:rotate(90deg)}',
      '.st-date{font-size:11px;font-family:ui-monospace,monospace;color:#9ca3af}',
      '.st-name{font-size:13px;font-weight:700;color:#111827}',
      '.dark .st-name{color:#f3f4f6}',
      '.st-total{margin-left:auto;font-size:11px;font-family:ui-monospace,monospace;color:#6b7280;display:inline-flex;align-items:center;gap:8px}',
      '.dark .st-total{color:#9ca3af}',
      '.st-badge{font-size:10px;font-family:ui-monospace,monospace;font-weight:700;padding:2px 7px;border-radius:5px;border:1px solid transparent}',
      '.st-badge.g{color:#0f766e;background:rgba(204,251,241,.5);border-color:rgba(94,234,212,.5)}',
      '.st-badge.b{color:#1d4ed8;background:rgba(219,234,254,.5);border-color:rgba(147,197,253,.5)}',
      '.st-badge.y{color:#b45309;background:rgba(254,243,199,.5);border-color:rgba(251,191,36,.5)}',
      '.st-badge.r{color:#b91c1c;background:rgba(254,226,226,.5);border-color:rgba(252,165,165,.5)}',
      '.dark .st-badge.g{color:#2dd4bf;background:rgba(19,78,74,.2);border-color:rgba(17,94,89,.3)}',
      '.dark .st-badge.b{color:#60a5fa;background:rgba(30,58,138,.2);border-color:rgba(30,64,175,.3)}',
      '.dark .st-badge.y{color:#f59e0b;background:rgba(120,53,15,.2);border-color:rgba(146,64,14,.3)}',
      '.dark .st-badge.r{color:#f87171;background:rgba(127,29,29,.2);border-color:rgba(153,27,27,.3)}',
      /* 单科小胶囊（用站内 .tag 的观感，只把字号调回 11） */
      '.st-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 10px 12px 34px}',
      '.st-chip{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-family:ui-monospace,monospace;padding:3px 8px;border-radius:5px;border:1px solid #e5e7eb;background:#f9fafb;color:#4b5563;transition:transform .16s,box-shadow .16s,border-color .16s}',
      '.dark .st-chip{background:#1f1f1f;border-color:#2a2a2a;color:#9ca3af}',
      '.st-chip:hover{transform:translateY(-1px);box-shadow:0 2px 6px rgba(0,0,0,.08);border-color:#cbd5e1}',
      '.st-chip i{width:6px;height:6px;border-radius:50%;display:inline-block;flex-shrink:0}',
      '.st-chip b{font-weight:700;color:#111827}',
      '.dark .st-chip b{color:#f3f4f6}',
      '.st-chip em{font-style:normal;font-size:10px;color:#9ca3af}',

      /* ---- 明细：grid-template-rows 0fr→1fr（跟 .cb-more / #compose-box 同一手法） ---- */
      '.st-detail{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .34s cubic-bezier(.22,1,.36,1),opacity .26s ease}',
      '.st-exam.open .st-detail{grid-template-rows:1fr;opacity:1}',
      '.st-detailin{min-height:0;overflow:hidden}',
      '.st-dbox{margin:0 10px 12px 34px;padding:10px 12px;border-radius:12px;background:#f9fafb;border:1px solid #f0f0f0}',
      '.dark .st-dbox{background:#161616;border-color:#242424}',
      '.st-drow{display:grid;grid-template-columns:6px 52px 78px 1fr 50px auto;align-items:center;gap:9px;padding:5px 0;font-size:11px;font-family:ui-monospace,monospace;animation:stFade .3s ease both}',
      '.st-drow + .st-drow{border-top:1px dashed rgba(148,163,184,.22)}',
      '.st-dk{width:6px;height:6px;border-radius:50%;display:block}',
      '.st-dsub{font-weight:700;color:#374151}',
      '.dark .st-dsub{color:#d1d5db}',
      '.st-dscore{color:#111827;font-weight:700}',
      '.dark .st-dscore{color:#f3f4f6}',
      '.st-dscore em{font-style:normal;font-weight:400;color:#9ca3af}',
      '.st-dbar{position:relative;height:5px;border-radius:99px;background:rgba(148,163,184,.22);overflow:hidden}',
      '.st-dbar b{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:99px;transition:width .62s cubic-bezier(.22,1,.36,1)}',
      '.st-exam.open .st-dbar b{width:var(--w,0%)}',
      '.st-drate{color:#6b7280}',
      '.dark .st-drate{color:#9ca3af}',
      '.st-drank{color:#9ca3af}',
      '.st-dnote{margin-top:6px;font-size:11px;color:#9ca3af;line-height:1.7}',

      /* ---- 学情分析：每科一行 + 自动结论 ---- */
      '.st-an{padding:6px 12px 12px}',
      '.st-arow{display:grid;grid-template-columns:7px minmax(52px,76px) minmax(60px,1fr) 46px 52px minmax(0,auto);align-items:center;gap:9px;padding:7px 6px;border-radius:10px;font-size:11px;transition:background .16s ease}',
      '.st-arow:hover{background:rgba(59,130,246,.05)}',
      '.st-arow + .st-arow{border-top:1px dashed rgba(148,163,184,.18)}',
      '.st-ak{width:7px;height:7px;border-radius:50%;display:block}',
      '.st-aname{font-family:inherit;font-size:12px;font-weight:700;color:#374151;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dark .st-aname{color:#d1d5db}',
      '.st-abar{position:relative;height:6px;border-radius:99px;background:rgba(148,163,184,.18);overflow:hidden}',
      '.st-abar b{position:absolute;left:0;top:0;bottom:0;border-radius:99px;transition:width .7s cubic-bezier(.22,1,.36,1)}',
      '.st-aval{text-align:right;font-weight:700;color:#111827;font-variant-numeric:tabular-nums;font-family:ui-monospace,monospace}',
      '.dark .st-aval{color:#f3f4f6}',
      '.st-adelta{text-align:right;font-weight:700;font-variant-numeric:tabular-nums;font-family:ui-monospace,monospace}',
      '.st-adelta.up{color:#059669}.dark .st-adelta.up{color:#34d399}',
      '.st-adelta.down{color:#dc2626}.dark .st-adelta.down{color:#f87171}',
      '.st-adelta.flat{color:#9ca3af}',
      '.st-ameta{text-align:right;font-size:10px;color:#9ca3af;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:ui-monospace,monospace}',
      '.dark .st-ameta{color:#6b7280}',
      '.st-notes{margin:9px 6px 0;padding:10px 12px;border-radius:12px;background:#f9fafb;border:1px solid #f0f0f0;display:flex;flex-direction:column;gap:7px}',
      '.dark .st-notes{background:#161616;border-color:#242424}',
      '.st-note{display:flex;align-items:flex-start;gap:7px;font-size:11.5px;line-height:1.75;color:#4b5563}',
      '.dark .st-note{color:#9ca3af}',
      '.st-note i{width:5px;height:5px;border-radius:50%;background:#3b82f6;flex-shrink:0;margin-top:6px}',
      '.st-note i.up{background:#10b981}',
      '.st-note i.down{background:#ef4444}',
      '.st-note i.warn{background:#f59e0b}',
      '.st-note b{color:#111827;font-weight:700}',
      '.dark .st-note b{color:#e5e7eb}',

      /* ---- 空 / 骨架 ---- */
      '.st-sk{position:relative;overflow:hidden;background:#f3f4f6;border-radius:16px;height:86px}',
      '.dark .st-sk{background:#1c1c1c}',
      '.st-sk::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.6),transparent);translate:-100% 0;animation:stShim 1.15s linear infinite}',
      '.dark .st-sk::after{background:linear-gradient(90deg,transparent,rgba(255,255,255,.06),transparent)}',
      '@keyframes stShim{to{translate:100% 0}}',
      '.st-sk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}',
      '.st-sk-tall{height:250px}',
      '.st-empty{text-align:center;padding:44px 16px;border:1px dashed #e5e7eb;border-radius:16px;background:#fcfcfd}',
      '.dark .st-empty{background:#161616;border-color:#2a2a2a}',
      '.st-empty svg{width:34px;height:34px;color:#cbd5e1;margin:0 auto;display:block}',
      '.st-empty b{display:block;font-size:14px;color:#374151;margin-top:10px}',
      '.dark .st-empty b{color:#e5e7eb}',
      '.st-empty p{font-size:12px;color:#9ca3af;margin-top:6px;line-height:1.8}',

      /* ---- 手机 ---- */
      '@media(max-width:640px){',
      '.st-head{padding:12px 13px}',
      '.st-subj{padding:10px 13px 0}',
      '.st-chartwrap{padding:4px 4px 8px}',
      '.st-chips{padding:0 13px 12px 30px}',
      '.st-dbox{margin:0 6px 12px 6px}',
      '.st-drow{grid-template-columns:6px 44px 64px 1fr 44px;gap:7px}',
      '.st-drank{display:none}',
      '.st-an{padding:4px 6px 10px}',
      '.st-arow{grid-template-columns:7px 58px 1fr 42px 46px;gap:7px;padding:7px 4px}',
      '.st-ameta{display:none}',
      '.st-notes{margin:8px 2px 0}',
      '.st-total{margin-left:0;width:100%}',
      '}',

      /* ---- 无障碍：跟 motion.js 那条一起兜底 ---- */
      '@media(prefers-reduced-motion:reduce){',
      '.st-ln,.st-dotin,.st-last,.st-kpi-v,.st-pill.spin,.st-chart .al,.st-drow{animation:none!important}',
      '.st-ln{stroke-dashoffset:0}',
      '.st-detail,.st-dbar b,.st-abar b,#view-post,#view-study{transition:none!important}',
      '.st-sk::after{animation:none!important}',
      '}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ================= 数据整理 ================= */
  /* 当前筛选（类型 / 关键词）之后的原始记录 */
  function rows() {
    var list = (D && D.list) || [];
    var kw = S.kw;
    return list.filter(function (r) {
      if (S.kind && (r.kind || '') !== S.kind) return false;
      if (!kw) return true;
      return [r.subject, r.exam, r.kind, r.term, r.note, r.date].join(' ').toLowerCase().indexOf(kw) >= 0;
    });
  }

  /* 按 (date + exam) 分组：一次考试的汇总（跟后端 buildExams 同一套口径） */
  function sessions(list) {
    var map = {}, order = [];
    list.forEach(function (r) {
      var key = r.date + '|' + (r.exam || '未命名');
      if (!map[key]) {
        map[key] = { key: key, date: r.date, exam: r.exam || '未命名', kind: r.kind || '', term: r.term || '', note: '', subjects: [], score: 0, full: 0 };
        order.push(key);
      }
      var e = map[key];
      e.subjects.push(r);
      if (typeof r.score === 'number') e.score += r.score;
      if (typeof r.full === 'number') e.full += r.full;
      if (!e.note && r.note) e.note = r.note;
    });
    return order.map(function (k) {
      var e = map[k];
      e.score = Math.round(e.score * 10) / 10;
      e.full = Math.round(e.full * 10) / 10;
      e.rate = e.full ? Math.round(e.score / e.full * 1000) / 10 : null;
      /* 场次排名：同一场里每科名次不同，取均值更能反映这一场的整体位置 */
      var rg = [], rc = [];
      e.subjects.forEach(function (r) {
        if (typeof r.rank_g === 'number') rg.push(r.rank_g);
        if (typeof r.rank_c === 'number') rc.push(r.rank_c);
      });
      e.rankG = rg.length ? Math.round(rg.reduce(function (a, b) { return a + b; }, 0) / rg.length) : null;
      e.rankC = rc.length ? Math.round(rc.reduce(function (a, b) { return a + b; }, 0) / rc.length) : null;
      return e;
    }).sort(function (a, b) { return a.date.localeCompare(b.date) || a.exam.localeCompare(b.exam); });
  }

  function subjectList() {
    var all = (D && D.meta && D.meta.subjectList) || [];
    if (all.length) return all.slice();
    var seen = {}, out = [];
    ((D && D.list) || []).forEach(function (r) {
      if (r.subject && !seen[r.subject]) { seen[r.subject] = 1; out.push(r.subject); }
    });
    return out;
  }
  function countOf(sub) {
    var n = 0;
    ((D && D.list) || []).forEach(function (r) { if (r.subject === sub) n++; });
    return n;
  }
  /* 选中的科目：没手动选过就默认取记录最多的 3 科 */
  function picked() {
    var all = subjectList();
    var sel = S.subjects.filter(function (s) { return all.indexOf(s) >= 0; });
    if (!sel.length && !S.manual) {
      sel = all.slice().sort(function (a, b) { return countOf(b) - countOf(a) || a.localeCompare(b); }).slice(0, 3);
    }
    return sel;
  }
  function rateOf(row) {
    return (typeof row.score === 'number' && row.full) ? Math.round(row.score / row.full * 1000) / 10 : null;
  }
  function valOf(row) {
    var v = S.metric === 'rate' ? rateOf(row) : row.score;
    return (v === null || v === undefined) ? null : v;
  }

  /* ================= 骨架 / 空态 / 外壳 ================= */
  function skeleton() {
    var cards = '';
    for (var i = 0; i < 4; i++) cards += '<div class="st-sk" style="animation-delay:' + (i * 40) + 'ms"></div>';
    return '<div class="st-wrap">'
      + '<div class="st-sk-grid">' + cards + '</div>'
      + '<div class="st-sk st-sk-tall"></div>'
      + '<div class="st-sk" style="height:170px"></div>'
      + '</div>';
  }

  function emptyHTML() {
    return '<div class="st-empty mo-in">'
      + '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
      + '<path d="M3 3v18h18"/><path d="M7 15l3.5-4 3 2.5L20 7"/></svg>'
      + '<b>还没有成绩记录</b>'
      + '<p>在后台 →「学习记录」里单条添加，<br>或把历史成绩整段粘贴进来批量导入。</p>'
      + '</div>';
  }

  function shell() {
    el('view-study').innerHTML =
      '<div class="st-wrap">'
      + '<div class="st-grid" id="st-cards"></div>'

      + '<section class="st-card">'
      +   '<div class="st-head">'
      +     '<span class="st-title">成绩趋势<span class="st-sub" id="st-trendsub"></span></span>'
      +     '<div class="st-tools">'
      +       '<div class="st-seg" id="st-metric">'
      +         '<button type="button" data-v="rate">得分率</button>'
      +         '<button type="button" data-v="score">原始分</button>'
      +       '</div>'
      +       '<div class="st-seg" id="st-range">'
      +         '<button type="button" data-v="10">近 10 次</button>'
      +         '<button type="button" data-v="0">全部</button>'
      +       '</div>'
      +       '<button type="button" id="st-refresh" class="' + PILL_BTN + '">刷新</button>'
      +     '</div>'
      +   '</div>'
      +   '<div class="st-subj" id="st-subjects"></div>'
      +   '<div class="st-chartwrap">'
      +     '<div class="st-chart" id="st-chart"></div>'
      +     '<div class="st-tip" id="st-tip"></div>'
      +   '</div>'
      + '</section>'

      + '<section class="st-card">'
      +   '<div class="st-head">'
      +     '<span class="st-title">学情分析<span class="st-sub" id="st-an-sub"></span></span>'
      +     '<div class="st-tools">'
      +       '<div class="st-seg" id="st-an-sort">'
      +         '<button type="button" data-v="rate" class="on">得分率</button>'
      +         '<button type="button" data-v="delta">进步</button>'
      +         '<button type="button" data-v="std">稳定性</button>'
      +       '</div>'
      +     '</div>'
      +   '</div>'
      +   '<div class="st-an" id="st-analysis"></div>'
      + '</section>'

      + '<section class="st-card">'
      +   '<div class="st-head">'
      +     '<span class="st-title">考试记录<span class="st-sub" id="st-count"></span></span>'
      +     '<div class="st-tools">'
      +       '<select class="st-select" id="st-kind"></select>'
      +       '<button type="button" id="st-expand" class="' + PILL_BTN + '">全部展开</button>'
      +     '</div>'
      +   '</div>'
      +   '<div class="st-exams" id="st-exams"></div>'
      + '</section>'
      + '</div>';
  }

  /* ================= 概览卡 ================= */
  function kpiCard(label, num, suffix, dec, sub, extra) {
    extra = extra || {};
    var delay = extra.delay || 0;
    var text = (num === null || num === undefined) ? '—'
      : (dec ? Number(num).toFixed(dec) : Math.round(num)) + (suffix || '');
    return '<div class="st-kpi card-in' + (extra.cls ? ' ' + extra.cls : '') + '" style="animation-delay:' + delay + 'ms">'
      + '<div class="st-kpi-l">' + esc(label) + '</div>'
      + '<div class="st-kpi-v">'
      +   (extra.sign ? '<i class="st-sign" style="font-style:normal">' + extra.sign + '</i>' : '')
      +   '<span class="st-kpi-n" data-to="' + (num === null || num === undefined ? 0 : num) + '"'
      +     ' data-suffix="' + esc(suffix || '') + '" data-dec="' + (dec || 0) + '">' + esc(text) + '</span>'
      + '</div>'
      + '<div class="st-kpi-s">' + (sub || '&nbsp;') + '</div>'
      + '</div>';
  }

  function renderCards() {
    var box = el('st-cards');
    if (!box) return;
    var all = sessions((D && D.list) || []);
    var last = all.length ? all[all.length - 1] : null;
    var prev = all.length > 1 ? all[all.length - 2] : null;
    var rates = all.filter(function (e) { return e.rate !== null; }).map(function (e) { return e.rate; });
    var avg = rates.length ? Math.round(rates.reduce(function (a, b) { return a + b; }, 0) / rates.length * 10) / 10 : null;
    var delta = (last && prev && last.rate !== null && prev.rate !== null)
      ? Math.round((last.rate - prev.rate) * 10) / 10 : null;

    box.innerHTML =
      kpiCard('考试场次', all.length, '', 0, ((D.list || []).length) + ' 条科目记录', { delay: 0 })
      + kpiCard('最近一次', last ? last.rate : null, '%', 1,
        last ? (fmtDate(last.date) + ' · ' + esc(last.exam)) : '暂无', { delay: 45 })
      + kpiCard('平均得分率', avg, '%', 1, rates.length ? ('基于 ' + rates.length + ' 场') : '暂无', { delay: 90 })
      + kpiCard('较上一次', delta === null ? null : Math.abs(delta), '%', 1,
        (prev && last) ? (fmtDate(prev.date) + ' → ' + fmtDate(last.date)) : '暂无可比数据',
        { delay: 135, cls: delta === null ? '' : (delta >= 0 ? 'up' : 'down'), sign: delta === null ? '' : (delta >= 0 ? '+' : '−') });

    /* 数字滚动（禁用动效时直接落终值） */
    var ns = box.querySelectorAll('.st-kpi-n');
    for (var i = 0; i < ns.length; i++) {
      countTo(ns[i], Number(ns[i].getAttribute('data-to')),
        ns[i].getAttribute('data-suffix'), Number(ns[i].getAttribute('data-dec')));
    }
  }

  /* ================= 科目胶囊 ================= */
  function renderSubjects() {
    var box = el('st-subjects');
    if (!box) return;
    var all = subjectList();
    var sel = picked();
    box.innerHTML = all.map(function (s) {
      var on = sel.indexOf(s) >= 0;
      return '<button type="button" class="st-pill' + (on ? ' on' : '') + '" data-subject="' + esc(s) + '">'
        + '<i style="background:' + colorOf(s) + '"></i>' + esc(s)
        + '<em>' + countOf(s) + '</em></button>';
    }).join('');
    var sub = el('st-trendsub');
    if (sub) sub.textContent = all.length ? ('已选 ' + sel.length + ' / ' + all.length + ' 科') : '';
  }

  /* ================= 学情分析（纯前端算：均分率 / 波动 / 排名 / 涨跌） ================= */
  function subjStats() {
    var map = {}, order = [];
    rows().forEach(function (r) {
      if (!r.subject) return;
      if (!map[r.subject]) { map[r.subject] = { subject: r.subject, pts: [] }; order.push(r.subject); }
      map[r.subject].pts.push(r);
    });
    var out = order.map(function (k) {
      var o = map[k];
      o.pts.sort(function (a, b) {
        return String(a.date).localeCompare(String(b.date))
          || String(a.exam || '').localeCompare(String(b.exam || ''));
      });
      var rates = [], rg = [], rc = [];
      o.pts.forEach(function (r) {
        var rt = rateOf(r);
        if (rt !== null) rates.push(rt);
        if (typeof r.rank_g === 'number') rg.push(r.rank_g);
        if (typeof r.rank_c === 'number') rc.push(r.rank_c);
      });
      o.rateN = rates.length;
      o.avgRate = rates.length
        ? Math.round(rates.reduce(function (a, b) { return a + b; }, 0) / rates.length * 10) / 10 : null;
      o.lastRate = rates.length ? rates[rates.length - 1] : null;
      o.prevRate = rates.length > 1 ? rates[rates.length - 2] : null;
      o.delta = (o.lastRate !== null && o.prevRate !== null)
        ? Math.round((o.lastRate - o.prevRate) * 10) / 10 : null;
      o.best = rates.length ? Math.max.apply(null, rates) : null;
      if (o.rateN > 1) {
        var m = rates.reduce(function (a, b) { return a + b; }, 0) / rates.length;
        var v = rates.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / rates.length;
        o.std = Math.round(Math.sqrt(v) * 10) / 10;      /* 总体标准差 ≈ 波动幅度（百分点） */
      } else {
        o.std = null;
      }
      o.rankG = rg.length ? rg[rg.length - 1] : null;
      o.rankGPrev = rg.length > 1 ? rg[rg.length - 2] : null;
      o.rankC = rc.length ? rc[rc.length - 1] : null;
      return o;
    });
    out.sort(function (a, b) {
      if (S.anSort === 'delta') return (b.delta === null ? -9999 : b.delta) - (a.delta === null ? -9999 : a.delta);
      if (S.anSort === 'std') return (a.std === null ? 9999 : a.std) - (b.std === null ? 9999 : b.std);
      return (b.avgRate === null ? -1 : b.avgRate) - (a.avgRate === null ? -1 : a.avgRate);
    });
    return out;
  }

  /* 自动诊断：只用「至少有 2 次记录」的科目下结论，免得被单场失常带偏 */
  function analysisNotes(list) {
    var notes = [];
    var rated = list.filter(function (o) { return o.avgRate !== null && o.rateN >= 2; });
    var ss = sessions(rows());

    /* ① 最近一场总分走向 */
    if (ss.length > 1) {
      var last = ss[ss.length - 1], prev = ss[ss.length - 2];
      if (last.rate !== null && prev.rate !== null) {
        var d = Math.round((last.rate - prev.rate) * 10) / 10;
        notes.push({
          cls: d >= 0 ? 'up' : 'down',
          html: '最近一场 <b>' + esc(last.exam) + '</b> 得分率 <b>' + last.rate + '%</b>，较上一场 '
            + (d >= 0 ? '+' : '−') + Math.abs(d) + '%'
            + (d >= 0 ? '，整体在往上走。' : '，留意是哪几科拖了后腿。')
        });
      }
    }

    /* ② 强项 / 弱项 */
    if (rated.length >= 2) {
      var byRate = rated.slice().sort(function (a, b) { return b.avgRate - a.avgRate; });
      var hi = byRate[0], lo = byRate[byRate.length - 1];
      if (hi.avgRate - lo.avgRate >= 3) {
        notes.push({
          cls: '',
          html: '强项是 <b>' + esc(hi.subject) + '</b>（均 ' + hi.avgRate + '%），最该补的是 <b>'
            + esc(lo.subject) + '</b>（' + lo.avgRate + '%），相差 '
            + (Math.round((hi.avgRate - lo.avgRate) * 10) / 10) + ' 个百分点。'
        });
      }
    }

    /* ③ 最近一次涨跌 */
    var moved = rated.filter(function (o) { return o.delta !== null && o.delta !== 0; })
      .sort(function (a, b) { return b.delta - a.delta; });
    if (moved.length) {
      var mu = moved[0], md = moved[moved.length - 1];
      if (mu.delta > 0) {
        notes.push({ cls: 'up', html: '较上一次进步最大的是 <b>' + esc(mu.subject) + '</b>（+' + mu.delta + '%）。' });
      }
      if (md.delta < 0) {
        notes.push({ cls: 'down', html: '较上一次退步的是 <b>' + esc(md.subject) + '</b>（−' + Math.abs(md.delta) + '%），建议回看这场错题。' });
      }
    }

    /* ④ 稳定性（≥3 次才谈标准差） */
    var steady = rated.filter(function (o) { return o.std !== null && o.rateN >= 3; });
    if (steady.length >= 2) {
      steady.sort(function (a, b) { return a.std - b.std; });
      var s0 = steady[0], s1 = steady[steady.length - 1];
      if (s1.std - s0.std >= 1) {
        notes.push({
          cls: 'warn',
          html: '<b>' + esc(s0.subject) + '</b> 最稳（波动 ±' + s0.std + '），<b>' + esc(s1.subject)
            + '</b> 起伏最大（±' + s1.std + '），后者更适合做专项。'
        });
      }
    }

    /* ⑤ 年级排名（每场各科名次取均值） */
    if (ss.length > 1) {
      var a0 = ss[ss.length - 1], a1 = ss[ss.length - 2];
      if (a0.rankG !== null && a1.rankG !== null && a0.rankG !== a1.rankG) {
        var upRank = a0.rankG < a1.rankG;
        notes.push({
          cls: upRank ? 'up' : 'down',
          html: '年级平均排名 ' + a1.rankG + ' → ' + a0.rankG + '（'
            + (upRank ? '前进 ' : '后退 ') + Math.abs(a1.rankG - a0.rankG) + ' 名）。'
        });
      }
    }

    if (!notes.length) {
      notes.push({ cls: '', html: '记录还少，同一科至少录 2~3 次，才能看出趋势与稳定性。' });
    }
    return notes.slice(0, 5).map(function (n) {
      return '<div class="st-note"><i class="' + n.cls + '"></i><span>' + n.html + '</span></div>';
    }).join('');
  }

  function renderAnalysis() {
    var box = el('st-analysis');
    if (!box) return;
    var list = subjStats();
    var sub = el('st-an-sub');
    if (sub) {
      sub.textContent = list.length
        ? ('共 ' + list.length + ' 科 · 按' + (S.anSort === 'delta' ? '进步' : S.anSort === 'std' ? '稳定性' : '得分率') + '排')
        : '';
    }
    if (!list.length) {
      box.innerHTML = '<div class="st-sub" style="display:block;padding:24px 0;text-align:center">当前筛选下没有可分析的记录</div>';
      return;
    }
    box.innerHTML = list.map(function (o) {
      var w = o.avgRate === null ? 0 : Math.max(2, Math.min(100, o.avgRate));
      var dTxt = o.delta === null ? '—' : (o.delta > 0 ? '+' + o.delta : o.delta < 0 ? '−' + Math.abs(o.delta) : '0');
      var dCls = o.delta === null ? 'flat' : o.delta > 0.05 ? 'up' : o.delta < -0.05 ? 'down' : 'flat';
      var meta = [];
      if (o.best !== null) meta.push('最高 ' + o.best + '%');
      if (o.std !== null) meta.push('±' + o.std);
      if (o.rankG !== null) {
        var rt = '年 ' + o.rankG;
        if (o.rankGPrev !== null && o.rankG !== o.rankGPrev) {
          rt += o.rankG < o.rankGPrev ? ' ↑' + (o.rankGPrev - o.rankG) : ' ↓' + (o.rankG - o.rankGPrev);
        }
        meta.push(rt);
      } else if (o.rankC !== null) {
        meta.push('班 ' + o.rankC);
      }
      return '<div class="st-arow">'
        + '<i class="st-ak" style="background:' + colorOf(o.subject) + '"></i>'
        + '<b class="st-aname" title="' + esc(o.subject) + '">' + esc(o.subject) + '</b>'
        + '<span class="st-abar"><b style="width:' + w + '%;background:' + colorOf(o.subject) + '"></b></span>'
        + '<span class="st-aval">' + (o.avgRate === null ? '—' : o.avgRate + '%') + '</span>'
        + '<span class="st-adelta ' + dCls + '" title="最近一次 vs 上一次">' + dTxt + '</span>'
        + '<span class="st-ameta">' + esc(meta.join(' · ')) + '</span>'
        + '</div>';
    }).join('') + '<div class="st-notes">' + analysisNotes(list) + '</div>';
  }

  /* ================= 折线图（手写 SVG；线「画出来」、点「弹进来」） ================= */
  function tipOff() {
    var t = el('st-tip'), g = el('st-guide');
    if (t) t.classList.remove('on');
    if (g) g.classList.remove('on');
  }
  function tipOn(circle) {
    var t = el('st-tip'), host = el('st-chart'), g = el('st-guide');
    if (!t || !host) return;
    var svg = host.querySelector ? host.querySelector('svg') : null;
    var v = svg ? String(svg.getAttribute('viewBox') || '').split(/\s+/) : [];
    var W = Number(v[2]) || 0, H = Number(v[3]) || 0;
    var cx = Number(circle.getAttribute('cx')) || 0;
    var cy = Number(circle.getAttribute('cy')) || 0;
    if (g) { g.setAttribute('x1', cx); g.setAttribute('x2', cx); g.classList.add('on'); }
    t.textContent = circle.getAttribute('data-tip') || '';
    var left = W ? Math.min(0.94, Math.max(0.06, cx / W)) : 0.5;
    t.style.left = (left * 100).toFixed(2) + '%';
    t.style.top = (H ? (cy / H) * 100 : 50).toFixed(2) + '%';
    t.style.transform = 'translate(' + (left < 0.22 ? '0%' : (left > 0.78 ? '-100%' : '-50%')) + ',calc(-100% - 10px))';
    t.classList.add('on');
    circle.setAttribute('r', 5.4);
  }
  function tipOut(circle) {
    tipOff();
    if (circle) circle.setAttribute('r', 3.4);
  }
  function renderChart() {
    var host = el('st-chart');
    if (!host) return;
    tipOff();
    var sel = picked();
    var all = sessions(rows());
    var list = S.range > 0 ? all.slice(-S.range) : all;
    if (!list.length || !sel.length) {
      host.innerHTML = '<div class="st-sub" style="display:block;padding:32px 0;text-align:center">'
        + (sel.length ? '这一段里没有成绩' : '在上面点一个科目，才有折线') + '</div>';
      return;
    }

    var W = Math.max(320, Math.round(host.clientWidth || 720));
    var H = 240;
    var PAD = { l: 44, r: 14, t: 14, b: 30 };
    var plotW = Math.max(60, W - PAD.l - PAD.r);
    var plotH = H - PAD.t - PAD.b;

    /* 每个科目一条线；某场缺考 = null —— 线必须断开，别硬连（会看错趋势） */
    var series = sel.map(function (sub) {
      return {
        subject: sub,
        color: colorOf(sub),
        pts: list.map(function (e, i) {
          var row = null;
          for (var k = 0; k < e.subjects.length; k++) {
            if (e.subjects[k].subject === sub) row = e.subjects[k];
          }
          return { i: i, sess: e, row: row, v: row ? valOf(row) : null };
        })
      };
    });

    var vals = [];
    series.forEach(function (s) { s.pts.forEach(function (p) { if (p.v !== null) vals.push(p.v); }); });
    if (!vals.length) {
      host.innerHTML = '<div class="st-sub" style="display:block;padding:32px 0;text-align:center">选中的科目在这一段里没有成绩</div>';
      return;
    }

    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    var yMin, yMax;
    if (S.metric === 'rate') {
      yMin = Math.max(0, Math.floor((min - 8) / 10) * 10);   /* 别把 70→90 的差距压成一条平线 */
      yMax = 100;
      if (yMax - yMin < 20) yMin = Math.max(0, yMax - 20);
    } else {
      yMin = 0;
      yMax = Math.max(10, Math.ceil(max / 10) * 10);
      var fMax = 0;                                          /* 满分一起纳入纵轴，看得出离满分多远 */
      list.forEach(function (e) {
        e.subjects.forEach(function (r) { if (typeof r.full === 'number') fMax = Math.max(fMax, r.full); });
      });
      if (fMax > yMax && fMax <= yMax * 1.6) yMax = Math.ceil(fMax / 10) * 10;
    }
    var span = (yMax - yMin) || 1;
    var n = list.length;
    function X(i) { return PAD.l + (n === 1 ? plotW / 2 : i * plotW / (n - 1)); }
    function Y(v) { return PAD.t + plotH * (1 - (v - yMin) / span); }

    /* 网格 + 刻度（淡入） */
    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var gv = yMin + span * g / 4, gy = Y(gv);
      grid += '<line class="gl" x1="' + PAD.l + '" y1="' + gy.toFixed(1) + '" x2="' + (PAD.l + plotW) + '" y2="' + gy.toFixed(1) + '"/>'
        + '<text class="al" x="' + (PAD.l - 8) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" style="animation-delay:' + (g * 45) + 'ms">'
        + (S.metric === 'rate' ? Math.round(gv) + '%' : Math.round(gv)) + '</text>';
    }
    var step = Math.max(1, Math.ceil(n / 7));
    for (var i = 0; i < n; i++) {
      if (i % step !== 0 && i !== n - 1) continue;
      grid += '<text class="al" x="' + X(i).toFixed(1) + '" y="' + (PAD.t + plotH + 17) + '" text-anchor="middle" style="animation-delay:' + (200 + i * 20) + 'ms">'
        + esc(fmtMD(list[i].date)) + '</text>';
    }

    var lines = '', dots = '';
    series.forEach(function (s, si) {
      var seg = [];
      function flush() {
        if (seg.length > 1) {
          lines += '<polyline class="st-ln" pathLength="1" stroke="' + s.color + '"'
            + ' style="animation-delay:' + (80 + si * 120) + 'ms" points="'
            + seg.map(function (p) { return X(p.i).toFixed(1) + ',' + Y(p.v).toFixed(1); }).join(' ') + '"/>';
        }
        seg = [];
      }
      s.pts.forEach(function (p) { if (p.v === null) { flush(); return; } seg.push(p); });
      flush();

      s.pts.forEach(function (p, k) {
        if (p.v === null) return;
        var rt = rateOf(p.row);
        var cx = X(p.i).toFixed(1), cy = Y(p.v).toFixed(1);
        var tip = fmtDate(p.sess.date) + ' ' + p.sess.exam + ' · ' + p.row.subject + ' '
          + (p.row.score === null ? '' : p.row.score) + (p.row.full ? '/' + p.row.full : '')
          + (rt === null ? '' : '（' + rt + '%）');
        dots += '<circle class="st-dot st-dotin" data-tip="' + esc(tip) + '" cx="' + cx + '" cy="' + cy
          + '" r="3.4" fill="' + s.color + '" stroke="#fff" stroke-width="1.2"'
          + ' style="animation-delay:' + (150 + si * 120 + k * 45) + 'ms"></circle>';
        /* 最后一次考试的点挂脉冲光环（科目多就不挂，免得满屏闪） */
        if (p.i === n - 1 && sel.length <= 4) {
          dots += '<circle class="st-last" cx="' + cx + '" cy="' + cy + '" r="4.6" fill="none" stroke="' + s.color
            + '" stroke-width="1.2" style="animation-delay:' + (320 + si * 90) + 'ms"></circle>';
        }
      });
    });

    host.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="成绩趋势折线图">'
      + '<line id="st-guide" class="st-guide" x1="0" y1="' + PAD.t + '" x2="0" y2="' + (PAD.t + plotH) + '"/>'
      + grid + lines + dots + '</svg>';
  }

  /* ================= 场次列表 ================= */
  function renderKind() {
    var k = el('st-kind');
    if (!k) return;
    var kinds = (D && D.meta && D.meta.kindList) || [];
    k.innerHTML = '<option value="">全部类型</option>' + kinds.map(function (t) {
      return '<option value="' + esc(t) + '">' + esc(t) + '</option>';
    }).join('');
    k.value = S.kind;
    k.style.display = kinds.length ? '' : 'none';
  }
  /* 类型小标签：直接借用站内 tagColor()（blog-core.js 里的那套哈希分色） */
  function tagStyle(t) {
    if (typeof tagColor === 'function') {           /* 全局函数，同页可用 */
      try { return tagColor(t); } catch (e) {}
    }
    var arr = ['tag-fest', 'tag-memo', 'tag-perf', 'tag-bday', 'tag-life'];
    var h = 0;
    for (var i = 0; i < String(t).length; i++) h = (h * 31 + String(t).charCodeAt(i)) % 997;
    return arr[h % arr.length];
  }

  function examHTML(e, idx) {
    var open = !!OPEN[e.key];
    var head = '<button type="button" class="st-examhead" aria-expanded="' + (open ? 'true' : 'false') + '">'
      + '<span class="st-caret"></span>'
      + '<span class="st-date">' + esc(fmtDate(e.date)) + '</span>'
      + '<b class="st-name">' + esc(e.exam) + '</b>'
      + (e.kind ? '<span class="tag ' + tagStyle(e.kind) + '">' + esc(e.kind) + '</span>' : '')
      + (e.term ? '<span class="tag tag-fest">' + esc(e.term) + '</span>' : '')
      + '<span class="st-total">总分 ' + e.score + (e.full ? ' / ' + e.full : '')
      + (e.rate === null ? '' : '<b class="st-badge ' + rateCls(e.rate) + '">' + e.rate + '%</b>')
      + '</span></button>';

    var chips = '<div class="st-chips">' + e.subjects.map(function (r) {
      var rt = rateOf(r);
      var tip = r.subject + ' ' + (r.score === null ? '' : r.score) + (r.full ? '/' + r.full : '')
        + (rt === null ? '' : ' · ' + rt + '%')
        + (typeof r.rank_c === 'number' ? ' · 班排 ' + r.rank_c : '')
        + (typeof r.rank_g === 'number' ? ' · 年级 ' + r.rank_g : '');
      return '<span class="st-chip" title="' + esc(tip) + '">'
        + '<i style="background:' + colorOf(r.subject) + '"></i>' + esc(r.subject) + ' '
        + (r.score === null ? '—' : r.score) + (r.full ? '<em>/' + r.full + '</em>' : '')
        + '</span>';
    }).join('') + '</div>';

    /* 明细：每科一行（色点 · 科目 · 得分 · 得分率条 · 率 · 排名） */
    var rows = e.subjects.map(function (r, i) {
      var rt = rateOf(r);
      var w = rt === null ? 0 : Math.max(2, Math.min(100, rt));
      return '<div class="st-drow" style="animation-delay:' + (i * 35) + 'ms">'
        + '<i class="st-dk" style="background:' + colorOf(r.subject) + '"></i>'
        + '<span class="st-dsub">' + esc(r.subject) + '</span>'
        + '<span class="st-dscore">' + (r.score === null ? '—' : r.score)
        +   (r.full ? '<em>/' + r.full + '</em>' : '') + '</span>'
        + '<span class="st-dbar" style="--w:' + w + '%"><b style="background:' + colorOf(r.subject) + '"></b></span>'
        + '<span class="st-drate">' + (rt === null ? '—' : rt + '%') + '</span>'
        + '<span class="st-drank">'
        +   (typeof r.rank_c === 'number' ? '班 ' + r.rank_c + ' · ' : '')
        +   (typeof r.rank_g === 'number' ? '年 ' + r.rank_g : '')
        + '</span></div>';
    }).join('');

    return '<div class="st-exam ba-in' + (open ? ' open' : '') + '" data-key="' + esc(e.key) + '"'
      + ' style="animation-delay:' + (idx * 40) + 'ms">'
      + head + chips
      + '<div class="st-detail"><div class="st-detailin">'
      +   '<div class="st-dbox">' + rows
      +     (e.note ? '<div class="st-dnote">' + esc(e.note) + '</div>' : '')
      +   '</div>'
      + '</div></div>'
      + '</div>';
  }

  function renderExams() {
    var box = el('st-exams');
    if (!box) return;
    var list = sessions(rows());
    var cnt = el('st-count');
    if (cnt) cnt.textContent = list.length ? (list.length + ' 场 · ' + rows().length + ' 条') : '';
    if (!list.length) {
      box.innerHTML = '<div class="st-sub" style="display:block;padding:28px 0;text-align:center">'
        + ((S.kind || S.kw) ? '没有符合筛选条件的记录' : '还没有成绩记录') + '</div>';
      var eb = el('st-expand');
      if (eb) eb.style.display = 'none';
      return;
    }
    /* 新的在上；每行错峰 40ms（跟 #archive 的 .arch-in 同一节奏，最多 320ms） */
    box.innerHTML = list.slice().reverse().map(function (e, i) {
      return examHTML(e, Math.min(i, 8));
    }).join('');

    var btn = el('st-expand');
    if (btn) {
      btn.style.display = '';
      var allOpen = list.every(function (e) { return OPEN[e.key]; });
      btn.textContent = allOpen ? '全部收起' : '全部展开';
    }
  }

  /* ================= 交互 ================= */
  function paintSegs() {
    var m = el('st-metric'), r = el('st-range');
    if (m) Array.prototype.forEach.call(m.querySelectorAll('button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === S.metric);
    });
    if (r) Array.prototype.forEach.call(r.querySelectorAll('button'), function (b) {
      b.classList.toggle('on', Number(b.getAttribute('data-v')) === S.range);
    });
  }
  /* 明细里的行：展开那一下重播一次淡入（缩着的时候动画已经跑完了） */
  function replayRows(box) {
    if (!box) return;
    var rows = box.querySelectorAll('.st-drow');
    for (var i = 0; i < rows.length; i++) {
      rows[i].style.animation = 'none';
      void rows[i].offsetWidth;
      rows[i].style.animation = '';
    }
  }

  function bindOnce() {
    if (BOUND) return;
    var host = el('view-study');
    if (!host) return;
    BOUND = true;

    /* ---- 点击（全在 #view-study 上委托） ---- */
    host.addEventListener('click', function (ev) {
      var t = ev.target;

      /* 指标 / 看几场 */
      var seg = t.closest ? t.closest('#st-metric button, #st-range button') : null;
      if (seg) {
        if (seg.parentNode.id === 'st-metric') S.metric = seg.getAttribute('data-v');
        else S.range = Number(seg.getAttribute('data-v')) || 0;
        paintSegs();
        renderChart();
        return;
      }

      /* 学情分析排序（得分率 / 进步 / 稳定性） */
      var ans = t.closest ? t.closest('#st-an-sort button') : null;
      if (ans) {
        S.anSort = ans.getAttribute('data-v') || 'rate';
        Array.prototype.forEach.call(el('st-an-sort').querySelectorAll('button'), function (b) {
          b.classList.toggle('on', b.getAttribute('data-v') === S.anSort);
        });
        renderAnalysis();
        return;
      }

      /* 刷新（带上时间戳，绕开浏览器缓存） */
      if (t.closest && t.closest('#st-refresh')) { load(true); return; }

      /* 全部展开 / 收起 */
      if (t.closest && t.closest('#st-expand')) {
        var list = sessions(rows());
        var allOpen = list.length && list.every(function (e) { return OPEN[e.key]; });
        list.forEach(function (e) { if (allOpen) delete OPEN[e.key]; else OPEN[e.key] = 1; });
        renderExams();
        return;
      }

      /* 科目胶囊：多选，点一下切换（点谁谁弹一下） */
      var pill = t.closest ? t.closest('button[data-subject]') : null;
      if (pill) {
        var sub = pill.getAttribute('data-subject');
        var cur = picked();
        var idx = cur.indexOf(sub);
        if (idx >= 0) cur.splice(idx, 1); else cur.push(sub);
        S.subjects = cur;
        S.manual = true;
        renderSubjects();
        var again = null;
        Array.prototype.forEach.call(el('st-subjects').querySelectorAll('button[data-subject]'), function (b) {
          if (b.getAttribute('data-subject') === sub) again = b;
        });
        if (again) replay(again, 'spin');
        renderChart();
        return;
      }

      /* 展开某一场：明细用 grid-template-rows 0fr→1fr 推开（跟 .cb-more 同一手法） */
      var head = t.closest ? t.closest('.st-examhead') : null;
      if (head && head.parentNode) {
        var rowEl = head.parentNode;
        var key = rowEl.getAttribute('data-key') || '';
        var willOpen = !rowEl.classList.contains('open');
        if (willOpen) OPEN[key] = 1; else delete OPEN[key];
        rowEl.classList.toggle('open', willOpen);
        head.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) replayRows(rowEl);
        /* 「全部展开」按钮的文案跟着变 */
        var eb = el('st-expand'), all = sessions(rows());
        if (eb && all.length) {
          eb.textContent = all.every(function (e) { return OPEN[e.key]; }) ? '全部收起' : '全部展开';
        }
      }
    });

    /* ---- 折线图悬停：放大点 + 竖直参考线 + 自绘 tooltip ---- */
    host.addEventListener('mouseover', function (ev) {
      var c = ev.target;
      if (c && c.classList && c.classList.contains('st-dot')) tipOn(c);
    });
    host.addEventListener('mouseout', function (ev) {
      var c = ev.target;
      if (c && c.classList && c.classList.contains('st-dot')) tipOut(c);
    });

    /* ---- 类型筛选 ---- */
    host.addEventListener('change', function (ev) {
      if (ev.target && ev.target.id === 'st-kind') {
        S.kind = ev.target.value;
        renderAnalysis();
        renderExams();
        renderChart();
      }
    });

    /* ---- 复用 header 的搜索框（只在学习视图里抢它） ---- */
    var si = el('searchInput');
    if (si) {
      if (PLACE_ORIG === null) PLACE_ORIG = si.getAttribute('placeholder') || '';
      si.addEventListener('input', function () {
        if (S.view !== 'study') return;
        S.kw = this.value.trim().toLowerCase();
        renderAnalysis();
        renderExams();
        renderChart();
      });
    }
  }

  /* ================= 数据加载 / 整体渲染 ================= */
  function renderAll() {
    var box = el('view-study');
    if (!box) return;
    if (!D || !D.ok) {
      box.innerHTML = '<div class="st-empty mo-in"><b>成绩数据读取失败</b><p>点右上角「刷新」重试一次。</p></div>';
      return;
    }
    initColors();
    if (!(D.list || []).length) { box.innerHTML = emptyHTML(); return; }
    if (!el('st-cards')) shell();
    bindOnce();
    paintSegs();
    renderCards();
    renderSubjects();
    renderChart();
    renderAnalysis();
    renderKind();
    renderExams();
  }

  function load(force) {
    var box = el('view-study');
    if (!box || BUSY) return;
    BUSY = true;
    /* 首次进来先铺骨架屏（跟私信页一个做法） */
    if (!el('st-cards')) box.innerHTML = skeleton();
    var btn = el('st-refresh');
    if (btn) { btn.disabled = true; btn.style.opacity = '.6'; btn.textContent = '读取中…'; }
    fetch(API + '?action=all' + (force ? '&_=' + Date.now() : ''))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        BUSY = false;
        D = (d && d.ok) ? d : { ok: false, ready: false, list: [], exams: [], subjects: [], meta: {} };
        renderAll();
      })
      .catch(function () {
        BUSY = false;
        box.innerHTML = '<div class="st-empty mo-in"><b>成绩数据读取失败</b><p>检查网络后点右上角「刷新」重试。</p></div>';
      });
  }

  /* ================= 视图切换 ================= */
  function placeSearch(on) {
    var si = el('searchInput');
    if (!si) return;
    if (PLACE_ORIG === null) PLACE_ORIG = si.getAttribute('placeholder') || '';
    si.setAttribute('placeholder', on ? '検索：科目 / 場次 / 備考…' : PLACE_ORIG);
  }

  /* 入场：跟列表 / 归档切换同一套（.ba-in），跑完摘掉类 */
  function enterView(node) {
    if (!node) return;
    node.classList.remove('hidden');
    replay(node, 'ba-in');
    setTimeout(function () { node.classList.remove('ba-in'); }, 480);
  }

  function switchView(v, push) {
    var next = (v === 'study') ? 'study' : 'post';
    var changed = READY && next !== S.view;
    S.view = next;

    var vp = el('view-post'), vs = el('view-study');
    var tools = el('post-tools'), title = el('blog-view-title');
    if (tools) tools.classList.toggle('hidden', S.view !== 'post');   /* 归档 / 瀑布切换是文章专用的 */
    if (title) title.textContent = (S.view === 'study') ? '学習 / Study' : '投稿 / Journal';
    Array.prototype.forEach.call(document.querySelectorAll('#blog-seg button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-view') === S.view);
    });
    try { localStorage.setItem('blog-seg', S.view); } catch (e) {}
    placeSearch(S.view === 'study');

    if (push && window.history && history.replaceState) {
      var u = new URL(location.href);
      if (S.view === 'study') u.searchParams.set('view', 'study');
      else u.searchParams.delete('view');
      var qs = u.searchParams.toString();
      history.replaceState(null, '', u.pathname + (qs ? '?' + qs : '') + u.hash);
    }

    var outEl = (S.view === 'study') ? vp : vs;
    var inEl = (S.view === 'study') ? vs : vp;

    /* 首次进来（或点的是当前视图）不做过渡，直接摆好，别闪 */
    if (!READY || !changed) {
      if (outEl) { outEl.classList.add('hidden'); outEl.classList.remove('st-view-out'); }
      if (inEl) inEl.classList.remove('hidden');
      if (S.view === 'study') { if (D) renderAll(); else load(); }
      READY = true;
      return;
    }
    READY = true;

    if (outEl) outEl.classList.add('st-view-out');       /* 老的：淡出 + 上移 */
    clearTimeout(SWITCH_T);
    SWITCH_T = setTimeout(function () {
      if (outEl) { outEl.classList.add('hidden'); outEl.classList.remove('st-view-out'); }
      if (S.view === 'study') { if (D) renderAll(); else load(); }
      enterView(inEl);                                   /* 新的：淡入 + 上滑 */
      if (S.view === 'post' && typeof window.refreshRatios === 'function') {
        try { window.refreshRatios(); } catch (e) {}
      }
    }, 190);
  }

  /* ================= 启动 ================= */
  function init() {
    if (!el('view-study') || !el('blog-seg')) return;   /* 不是博客页，安静退出 */
    styles();
    var seg = el('blog-seg');
    seg.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('button[data-view]') : null;
      if (b) switchView(b.getAttribute('data-view'), true);
    });

    /* 「学习」按钮被指向 / 聚焦就先偷偷把数据取回来 —— 点下去基本立刻出内容 */
    var sb = null;
    Array.prototype.forEach.call(seg.querySelectorAll('button[data-view]'), function (b) {
      if (b.getAttribute('data-view') === 'study') sb = b;
    });
    if (sb) {
      ['mouseenter', 'focus', 'touchstart'].forEach(function (evt) {
        sb.addEventListener(evt, function () { if (!D && !BUSY) load(); }, { passive: true });
      });
    }

    var q = '';
    try { q = new URLSearchParams(location.search).get('view') || ''; } catch (e) {}
    var saved = '';
    try { saved = localStorage.getItem('blog-seg') || ''; } catch (e) {}
    var editing = /[?&]edit=/.test(location.search);     /* 从文章页点「编辑」过来时别把学习板块顶上来 */
    var start = (q === 'study' || location.hash === '#study') ? 'study'
              : (q === 'post' || editing) ? 'post'
              : (saved === 'study' ? 'study' : 'post');
    switchView(start, false);

    window.addEventListener('resize', debounce(function () {
      if (S.view === 'study' && D) renderChart();
    }, 180));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
