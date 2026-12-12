/* ===== draw-pad.js —— 小画板（发帖区 / 评论区共用） =====
   画笔库：signature_pad v5（MIT，github.com/szimek/signature_pad）
   —— 按需从 jsDelivr 加载 UMD 版（全局名 SignaturePad），和 cropperjs 一个路数，不新增构建步骤。
   用法：
     window.openDrawPad({
       title: '画板',
       // blob：白底图（优先 WebP，浏览器不支持时回退 JPEG / PNG，最长边 1280）
       // ext ：它真实的扩展名 webp / jpg / png —— 上传时文件名必须跟它一致
       //       否则 jsDelivr 按后缀给的 Content-Type 会是错的
       onDone: function (blob, ext) { ... }   // 返回 Promise 则等它跑完再关窗；失败则保留画作
     });
   导出的是一张白底图（优先 WebP，回退 JPEG / PNG，最长边 1280）的 Blob，调用方拿去走 /api/upload 换 URL。 */
(function () {
  'use strict';

  var SP_URL = 'https://cdn.jsdelivr.net/npm/signature_pad@5.1.4/dist/signature_pad.umd.min.js';
  var MAX_W = 720;      /* 画布逻辑宽度上限（px） */
  var RATIO = 0.62;     /* 高 / 宽 */
  var UNDO_MAX = 30;    /* 撤销快照上限 */
  var OUT_MAX = 1280;   /* 导出图最长边（px）：正文显示够用，又能把手机 dpr=3 的巨图压下来 */
  var OUT_TARGET = 900 * 1024;  /* 体积目标：编出来超过它就降一档质量再编 */
  var OUT_QUALITY = [0.9, 0.75, 0.6];  /* 有损格式（webp/jpeg）的降级档位 */
  var COLORS = [
    { c: '#18191c', t: '黑' },
    { c: '#ef4444', t: '红' },
    { c: '#3b82f6', t: '蓝' },
    { c: '#16a34a', t: '绿' }
  ];
  var SIZES = [
    { w: [0.6, 2.2], t: '细' },
    { w: [1, 3.4], t: '中' },
    { w: [1.9, 5.6], t: '粗' }
  ];

  /* ---------- 样式：只注入一次 ---------- */
  function ensureCss() {
    if (document.getElementById('dp-css')) return;
    var st = document.createElement('style');
    st.id = 'dp-css';
    st.textContent =
      /* ★ 进出场：和图库弹窗 #gallery-modal 同一套曲线/时长（遮罩淡入淡出 .22s，面板上浮缩放 .34s） */
      '#dp-mask{position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.62);opacity:0;visibility:hidden;pointer-events:none;transition:opacity .22s ease,visibility 0s linear .22s}' +
      '#dp-mask.dp-open{opacity:1;visibility:visible;pointer-events:auto;transition:opacity .22s ease,visibility 0s}' +
      '#dp-box{width:100%;max-width:' + (MAX_W + 48) + 'px;background:#fff;border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.45);overflow:hidden;font-family:inherit;opacity:0;transform:translateY(14px) scale(.97);transition:transform .34s cubic-bezier(.22,1,.36,1),opacity .26s ease}' +
      '#dp-mask.dp-open #dp-box{opacity:1;transform:translateY(0) scale(1)}' +
      '.dark #dp-box{background:#1a1a1a;color:#e5e7eb}' +
      '.dp-head{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid #f0f0f0}' +
      '.dark .dp-head{border-bottom-color:#262626}' +
      '.dp-head b{font-size:14px}' +
      '.dp-sub{font-size:11px;color:#9ca3af}' +
      '.dp-x{margin-left:auto;border:0;background:none;font-size:20px;line-height:1;color:#9ca3af;cursor:pointer;transition:color .16s,transform .2s cubic-bezier(.22,1.4,.36,1)}' +
      '.dp-x:hover{color:#ef4444}' +
      '.dp-x:active{transform:scale(.88)}' +
      '.dp-canvaswrap{position:relative;display:flex;justify-content:center;background:#fff}' +
      '.dp-canvas{display:block;touch-action:none;cursor:crosshair;background:#fff}' +
      '.dp-load{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:12px;color:#9ca3af;background:#fff}' +
      '.dark .dp-load{background:#141414}' +
      '.dp-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 16px;border-top:1px solid #f0f0f0}' +
      '.dark .dp-bar{border-top-color:#262626}' +
      '.dp-group{display:flex;align-items:center;gap:6px}' +
      '.dp-dot{width:22px;height:22px;border-radius:50%;border:2px solid transparent;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15);cursor:pointer;padding:0;transition:border-color .16s,transform .2s cubic-bezier(.22,1.4,.36,1)}' +
      '.dp-dot.on{border-color:#3b82f6}' +
      '.dp-dot:active{transform:scale(.88)}' +
      '.dp-btn{font-size:12px;line-height:1;padding:7px 12px;border-radius:999px;border:1px solid #e3e5e7;background:transparent;color:#6b7280;cursor:pointer;font-family:inherit;transition:color .16s,border-color .16s,background .18s,transform .2s cubic-bezier(.34,1.56,.64,1)}' +
      '.dp-btn:active{transform:scale(.95)}' +
      '.dark .dp-btn{border-color:#2a2a2a;color:#9ca3af}' +
      '.dp-btn:hover{border-color:#3b82f6;color:#3b82f6}' +
      '.dp-btn.on{background:#3b82f6;border-color:#3b82f6;color:#fff}' +
      '.dp-btn[disabled]{opacity:.45;cursor:not-allowed}' +
      '.dp-foot{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid #f0f0f0}' +
      '.dark .dp-foot{border-top-color:#262626}' +
      '.dp-msg{font-size:12px;color:#9ca3af;margin-right:auto}' +
      '.dp-msg.err{color:#ef4444}' +
      '.dp-ok{background:#3b82f6;border-color:#3b82f6;color:#fff}' +
      '.dp-ok:hover{background:#2563eb;border-color:#2563eb;color:#fff}' +
      '@media (prefers-reduced-motion: reduce){#dp-mask,#dp-mask #dp-box,.dp-btn,.dp-dot{transition:none!important}}';
    document.head.appendChild(st);
  }

  /* ---------- 懒加载 signature_pad（多个调用共用一次加载） ---------- */
  var libState = 0;   /* 0 未开始 / 1 加载中 / 2 已结束 */
  var libWaiters = [];
  function ensureSignaturePad(cb) {
    if (window.SignaturePad || libState === 2) return cb();
    libWaiters.push(cb);
    if (libState === 1) return;
    libState = 1;
    var s = document.createElement('script');
    s.src = SP_URL;
    s.onload = s.onerror = function () {
      libState = 2;
      var ws = libWaiters; libWaiters = [];
      for (var i = 0; i < ws.length; i++) { try { ws[i](); } catch (e) {} }
    };
    document.head.appendChild(s);
  }

  /* ---------- 点组拷贝 ----------
     只复制「容器」不复制点：点对象在库里落笔后就不再改动，共用引用是安全的。
     兼容两种结构：组是 Point[] 数组，或组是带 points 数组的对象。 */
  function cloneGroups(groups) {
    var out = [], i, g, c, k;
    if (!groups || !groups.length) return out;
    for (i = 0; i < groups.length; i++) {
      g = groups[i];
      if (Array.isArray(g)) {
        out.push(g.slice(0));
      } else if (g && Array.isArray(g.points)) {
        c = {};
        for (k in g) if (Object.prototype.hasOwnProperty.call(g, k)) c[k] = g[k];
        c.points = g.points.slice(0);
        out.push(c);
      } else {
        out.push(g);
      }
    }
    return out;
  }

  /* ---------- 画笔当前状态 ---------- */
  var cur = { color: 0, size: 1, eraser: false };

  function openDrawPad(opts) {
    opts = opts || {};
    if (document.getElementById('dp-mask')) return;   /* 已经开着就别再叠一个 */
    ensureCss();

    var st = { pad: null, snaps: [], prevOverflow: '', busy: false };

    /* ---------- 骨架 ---------- */
    var bar = '', i;
    for (i = 0; i < COLORS.length; i++) {
      bar += '<button type="button" class="dp-dot" data-color="' + i + '" title="' + COLORS[i].t + '" style="background:' + COLORS[i].c + '"></button>';
    }
    for (i = 0; i < SIZES.length; i++) {
      bar += '<button type="button" class="dp-btn" data-size="' + i + '">' + SIZES[i].t + '</button>';
    }
    var mask = document.createElement('div');
    mask.id = 'dp-mask';
    var box = document.createElement('div');
    box.id = 'dp-box';
    box.innerHTML =
      '<div class="dp-head"><b>' + (opts.title || '画板') + '</b><span class="dp-sub">鼠标 / 手指 / 触控笔都能画</span>' +
        '<button type="button" class="dp-x" data-act="close" title="关闭">×</button></div>' +
      '<div class="dp-canvaswrap"><canvas class="dp-canvas"></canvas><div class="dp-load">画板加载中…</div></div>' +
      '<div class="dp-bar"><div class="dp-group">' + bar + '</div>' +
        '<button type="button" class="dp-btn" data-act="eraser">橡皮</button>' +
        '<button type="button" class="dp-btn" data-act="undo">撤销</button>' +
        '<button type="button" class="dp-btn" data-act="clear">清空</button></div>' +
      '<div class="dp-foot"><span class="dp-msg">画好后点「插入」，会自动上传</span>' +
        '<button type="button" class="dp-btn" data-act="close">取消</button>' +
        '<button type="button" class="dp-btn dp-ok" data-act="insert">插入</button></div>';
    mask.appendChild(box);
    document.body.appendChild(mask);
    /* 先按「关闭态」刷一次样式，下一帧再加类，过渡才会真的跑（和 showUserCard 一个套路） */
    void mask.offsetHeight;
    requestAnimationFrame(function () { mask.classList.add('dp-open'); });

    var canvas = box.querySelector('.dp-canvas');
    var load = box.querySelector('.dp-load');
    var msg = box.querySelector('.dp-msg');
    var okBtn = box.querySelector('[data-act="insert"]');

    function tip(t, isErr) { msg.textContent = t; msg.className = isErr ? 'dp-msg err' : 'dp-msg'; }

    function paintUI() {
      var els = box.querySelectorAll('.dp-dot'), k;
      for (k = 0; k < els.length; k++) els[k].classList.toggle('on', !cur.eraser && +els[k].getAttribute('data-color') === cur.color);
      els = box.querySelectorAll('[data-size]');
      for (k = 0; k < els.length; k++) els[k].classList.toggle('on', !cur.eraser && +els[k].getAttribute('data-size') === cur.size);
      var er = box.querySelector('[data-act="eraser"]');
      if (er) er.classList.toggle('on', cur.eraser);
      var un = box.querySelector('[data-act="undo"]');
      if (un) un.disabled = !st.snaps.length;
    }

    function applyBrush() {
      if (!st.pad) return;
      /* 橡皮 = 白笔：画布和导出图都是白底，视觉上就是擦掉（不依赖库的私有行为） */
      st.pad.penColor = cur.eraser ? '#ffffff' : COLORS[cur.color].c;
      var w = cur.eraser ? [8, 12] : SIZES[cur.size].w;
      st.pad.minWidth = w[0];
      st.pad.maxWidth = w[1];
    }

    /* 一笔画完（抬笔）后把整幅状态压栈，撤销靠它回退。
       ★ 必须克隆：库的 toData() 交出来的可能是内部数组/浅拷贝，
         不克隆的话后续笔画会把已经入栈的「快照」一起改写，撤销就等于没撤。 */
    function snapAfterStroke() {
      if (!st.pad) return;
      try {
        st.snaps.push(cloneGroups(st.pad.toData()));
        if (st.snaps.length > UNDO_MAX) st.snaps.shift();
      } catch (e) { tip('撤销记录失败：' + ((e && e.message) || '未知错误'), true); }
      paintUI();
    }

    /* 撤销 = 丢掉最后一笔的状态，回到栈顶那一份；栈空就是空白画布 */
    function undo() {
      if (!st.pad || !st.snaps.length) return;
      st.snaps.pop();
      var back = st.snaps.length ? st.snaps[st.snaps.length - 1] : null;
      try {
        st.pad.clear();     /* 先自己清一遍：不指望各版本的 fromData 都负责清画布 */
        if (back && back.length) st.pad.fromData(cloneGroups(back), { clear: false });
      } catch (e) { tip('撤销失败：' + ((e && e.message) || '画布异常'), true); }
      paintUI();
    }

    /* 重排：换一张全新 canvas（老元素连同它的事件一起丢掉，避免反复 resize 叠监听） */
    function layout(keep) {
      var wrap = box.querySelector('.dp-canvaswrap');
      var w = Math.min(MAX_W, Math.max(240, (wrap.clientWidth || MAX_W) - 2));
      var h = Math.round(w * RATIO);
      var data = (keep && st.pad) ? cloneGroups(st.pad.toData()) : null;
      /* 旧实例在 v5 里会把 move/up 绑到 window 上，换 canvas 之前先解绑，免得反复 resize 越叠越多 */
      if (st.pad && st.pad.off) { try { st.pad.off(); } catch (e) {} }
      var fresh = document.createElement('canvas');
      fresh.className = 'dp-canvas';
      fresh.style.width = w + 'px';
      fresh.style.height = h + 'px';
      canvas.parentNode.replaceChild(fresh, canvas);
      canvas = fresh;
      var ratio = Math.max(window.devicePixelRatio || 1, 1);
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      canvas.getContext('2d').scale(ratio, ratio);
      st.pad = new window.SignaturePad(canvas, {
        minWidth: 1, maxWidth: 3.4, throttle: 12, minDistance: 2,
        backgroundColor: 'rgba(0,0,0,0)',
        onEnd: snapAfterStroke    /* ★ 抬笔才拍快照，撤销恢复的是「上一笔画完」的完整画面（官方回调，比自己监听 pointerdown 可靠） */
      });
      if (data) { try { st.pad.fromData(data, { clear: false }); } catch (e) {} }
      applyBrush();
    }

    /* ---------- 导出：合成白底图，并压到 CDN 扛得住的体积 ----------
       ★ 为什么不能再直接导 PNG：
         画布内部像素 = 逻辑宽(最多 720) × devicePixelRatio，手机 dpr 常是 3，
         于是导出图 2160×1338，24 位 PNG 动辄几 MB —— /api/upload 上限 8MB，
         超了直接 413；就算传上去，jsDelivr 那头加载也慢到用不了。
       所以这里：① 限最长边（顺带降采样）；② 优先有损 WebP/JPEG；③ 还超标就降质重编码。 */
    function makeOutCanvas() {
      var scale = Math.min(1, OUT_MAX / Math.max(canvas.width, canvas.height));
      var w = Math.max(1, Math.round(canvas.width * scale));
      var h = Math.max(1, Math.round(canvas.height * scale));
      var out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      var c2 = out.getContext('2d');
      c2.fillStyle = '#ffffff';
      c2.fillRect(0, 0, w, h);
      if ('imageSmoothingQuality' in c2) c2.imageSmoothingQuality = 'high';
      c2.drawImage(canvas, 0, 0, w, h);
      return out;
    }

    /* 编码成指定格式；浏览器不支持时会悄悄回退成 PNG，靠 blob.type 认出来 */
    function encodeBlob(cvs, type, quality, cb) {
      if (!cvs.toBlob) { cb(null); return; }
      cvs.toBlob(function (b) {
        cb(b && b.type === type ? b : null);
      }, type, quality);
    }

    function exportBlob(cb) {
      var out = makeOutCanvas();
      var FMTS = [
        { t: 'image/webp', q: OUT_QUALITY },
        { t: 'image/jpeg', q: OUT_QUALITY },
        { t: 'image/png', q: [0] }        /* PNG 不吃 quality 参数，占位即可 */
      ];
      var fi = 0, qi = 0;
      (function next() {
        if (fi >= FMTS.length) { cb(null); return; }
        var f = FMTS[fi];
        encodeBlob(out, f.t, f.q[qi], function (b) {
          if (!b) { fi++; qi = 0; next(); return; }                 /* 这种格式不支持，换一种 */
          if (b.size > OUT_TARGET && qi + 1 < f.q.length) { qi++; next(); return; }   /* 太大，降一档质量 */
          cb(b);
        });
      })();
    }

    /* 导出图的扩展名（文件名要和真实格式一致，否则 jsDelivr 给的 Content-Type 会错） */
    function blobExt(blob) {
      var t = (blob && blob.type) || '';
      if (/webp/i.test(t)) return 'webp';
      if (/jpe?g/i.test(t)) return 'jpg';
      return 'png';
    }

    function fail(err) {
      st.busy = false;
      okBtn.disabled = false;
      tip((err && err.message) || '上传失败，画作先留着，稍后再试', true);
    }

    var closed = false;
    function close() {
      if (closed) return;                     /* 遮罩/ESC/取消/插入成功 可能同时触发，只收一次 */
      closed = true;
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKey);
      mask.classList.remove('dp-open');        /* 退场：先淡出缩回，动画跑完再摘 DOM */
      document.body.style.overflow = st.prevOverflow || '';
      var gone = false;
      function kill() {
        if (gone) return;
        gone = true;
        if (mask.parentNode) mask.parentNode.removeChild(mask);
      }
      mask.addEventListener('transitionend', function (ev) {
        if (ev.target === mask && ev.propertyName === 'opacity') kill();
      });
      setTimeout(kill, 420);                   /* 兜底：动画被系统关掉/事件没来也能收干净 */
      if (st.pad) { try { if (st.pad.off) st.pad.off(); } catch (e) {} st.pad = null; }
    }

    function submit() {
      if (st.busy || !st.pad) return;
      if (st.pad.isEmpty()) { tip('还没画东西呢，先画两笔吧', true); return; }
      st.busy = true;
      okBtn.disabled = true;
      tip('正在生成图片…');
      exportBlob(function (blob) {
        if (!blob) { st.busy = false; okBtn.disabled = false; tip('导出失败，换个浏览器试试', true); return; }
        tip('上传中…');
        var r = null;
        try { r = opts.onDone ? opts.onDone(blob, blobExt(blob)) : null; }
        catch (e) { fail(e); return; }
        /* onDone 返回 Promise 就等它跑完：成功才关窗，失败保留画作 */
        if (r && typeof r.then === 'function') r.then(close, fail);
        else close();
      });
    }

    /* ---------- 交互 ---------- */
    box.addEventListener('click', function (ev) {
      var el = (ev.target && ev.target.closest) ? ev.target.closest('[data-color],[data-size],[data-act]') : null;
      if (!el) return;
      var v = el.getAttribute('data-color');
      if (v !== null) { cur.color = +v; cur.eraser = false; applyBrush(); paintUI(); return; }
      v = el.getAttribute('data-size');
      if (v !== null) { cur.size = +v; cur.eraser = false; applyBrush(); paintUI(); return; }
      var act = el.getAttribute('data-act');
      if (act === 'eraser') { cur.eraser = !cur.eraser; applyBrush(); paintUI(); return; }
      if (act === 'undo') { undo(); return; }
      if (act === 'clear') { if (st.pad) { st.pad.clear(); st.snaps = []; } tip('已清空'); paintUI(); return; }
      if (act === 'insert') { submit(); return; }
      if (act === 'close') close();
    });

    /* 点遮罩 / 按 ESC 关闭 */
    mask.addEventListener('mousedown', function (ev) { if (ev.target === mask) close(); });
    var onKey = function (ev) { if (ev.key === 'Escape') close(); };
    var onResize = function () { if (st.pad) { layout(true); paintUI(); } };
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);

    st.prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    /* ---------- 库到位后铺画布 ---------- */
    ensureSignaturePad(function () {
      if (closed || !document.getElementById('dp-mask')) return;   /* 等加载的时候窗口已经被关了 */
      if (!window.SignaturePad) { load.textContent = '画板组件加载失败，检查网络后重试'; return; }
      load.style.display = 'none';
      layout(false);
      paintUI();
    });
  }

  window.openDrawPad = openDrawPad;
})();
