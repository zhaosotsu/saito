/* ===== article-stack.js —— 堆叠照片（微信那套「一叠照片」） =====
   语法（独占一行，短写 s: 与「堆叠: / 相册: / 图集:」都认）：
     s: 图1 | 图2 | 图3
   实况照片（Live Photo）成员写成「封面图~视频」：
     s: https://…/a.jpg | https://…/b.jpg~https://…/b.mp4 | https://…/c.jpg

   ★ 和 live 行同一套原则：markdownToHtml 只输出 <p>s: …</p> 纯文本，
     绝不提前造成 <figure>（wangEditor 会把 figure 拆散，见 ARCHITECTURE.md 坑 7·补）。
     真正组装组件的是本文件（文章页）。

   ★ 事件一律**委托**在 document 上：read-mode.js 会重写 innerHTML，
     直接绑在节点上的监听会跟着丢失，委托不会。 */
(function () {
  'use strict';

  /* ---------- 找正文容器（与 article-live.js 同口径） ---------- */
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

  /* ---------- 文章 slug（图片弹幕按它 + 组 hash 存） ---------- */
  var SLUG = (function () {
    var el = document.querySelector('#comments-root[data-slug], #post-nav[data-slug]');
    var s = el ? (el.getAttribute('data-slug') || '') : '';
    if (!s) {
      var seg = location.pathname.replace(/\/+$/, '').split('/');
      s = seg[seg.length - 1] || '';
    }
    return String(s || '').replace(/\/+$/, '');
  })();

  /* ---------- 语法 ---------- */
  var LINE_RE = /^\s*(?:s|stk|stack|堆叠|相册|图集)[:：]\s*(.+)$/i;
  var URL_RE  = /^(?:https?:\/\/|\/)\S+$/i;

  /* 解析一行 → [{img, vid}]，不合法返回 null */
  var VID_RE = /\.(mp4|m4v|mov|webm|ogv|avi|mkv)(\?|#|$)/i;
  function parseLine(text) {
    var m = String(text || '').match(LINE_RE);
    if (!m) return null;
    var parts = m[1].split(/[|｜]/);
    var items = [], bad = 0;
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i].trim();
      if (!seg) continue;
      /* 成员「图~视频」：只有 ~ 两边都像 URL 才拆，避免误伤文件名里带 ~ 的图 */
      var img = seg, vid = '';
      var cut = seg.indexOf('~');
      if (cut > 0) {
        var a = seg.slice(0, cut).trim(), b = seg.slice(cut + 1).trim();
        if (URL_RE.test(a) && URL_RE.test(b)) { img = a; vid = b; }
      }
      /* 成员直接写成视频 URL 时按视频处理（收起态用 <video> 当封面，别当裂图） */
      if (!vid && VID_RE.test(img)) { vid = img; img = ''; }
      if (img ? !URL_RE.test(img) : !URL_RE.test(vid)) { bad++; continue; }
      items.push({ img: img, vid: vid });
    }
    if (!items.length || bad) return null;
    return items;
  }

  function encItems(items) {
    try { return encodeURIComponent(JSON.stringify(items)); } catch (e) { return ''; }
  }
  function decItems(el) {
    try { return JSON.parse(decodeURIComponent(el.getAttribute('data-items') || '')); }
    catch (e) { return []; }
  }
  function esAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ---------- 样式 ---------- */
  if (!document.getElementById('stk-css')) {
    var st = document.createElement('style');
    st.id = 'stk-css';
    st.textContent =
      /* 收起态：一叠卡 */
      '.stk{position:relative;margin:1.9rem 0;width:100%;max-width:540px;'
    + 'font-family:inherit;-webkit-tap-highlight-color:transparent;'
    + 'user-select:none;-webkit-user-select:none}'
    + '.stk-deck{position:relative;width:100%;aspect-ratio:var(--stk-ar,4 / 3);'
    + 'cursor:pointer;outline:none;transition:transform .3s cubic-bezier(.34,1.3,.64,1)}'
    + '.stk-deck:active{transform:scale(.986)}'
    + '.stk-deck:focus-visible{box-shadow:0 0 0 3px rgba(59,130,246,.45);border-radius:18px}'
    /* ★ 卡片定位靠 --i（0 在最上面），层级倒序 */
    + '.stk-card{position:absolute;inset:0;border-radius:16px;overflow:hidden;'
    + 'background:#e9eaec;'
    + 'box-shadow:0 1px 2px rgba(0,0,0,.09),0 10px 26px -12px rgba(0,0,0,.42);'
    + 'transform-origin:50% 8%;'
    + 'transform:translate(calc(var(--i) * 9px),calc(var(--i) * 7px)) '
    +   'rotate(calc(var(--i) * 1.1deg)) scale(calc(1 - var(--i) * .04));'
    + 'transition:transform .44s cubic-bezier(.22,1,.36,1),box-shadow .3s}'
    + '.dark .stk-card{background:#242424;'
    + 'box-shadow:0 1px 2px rgba(0,0,0,.55),0 12px 30px -14px rgba(0,0,0,.9)}'
    + '.stk-card img{display:block;width:100%;height:100%;object-fit:cover;'
    + 'pointer-events:none;-webkit-user-drag:none}'
    + '.stk-deck:hover .stk-card{'
    + 'transform:translate(calc(var(--i) * 12px),calc(var(--i) * 9px)) '
    +   'rotate(calc(var(--i) * 1.45deg)) scale(calc(1 - var(--i) * .048))}'
    /* 右上角数量胶囊 */
    + '.stk-count{position:absolute;right:10px;top:10px;z-index:9;'
    + 'height:26px;min-width:26px;padding:0 9px;border-radius:999px;'
    + 'background:rgba(0,0,0,.42);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);'
    + 'color:#fff;font-size:12px;font-weight:600;line-height:26px;text-align:center;'
    + 'letter-spacing:.01em;font-variant-numeric:tabular-nums;pointer-events:none}'
    /* 实况角标：跟 live 组件同一套视觉 */
    + '.stk-live{position:absolute;left:14px;top:13px;z-index:8;'
    + 'font-size:10.5px;font-weight:600;letter-spacing:.145em;line-height:1;color:#fff;'
    + 'text-shadow:0 0 2px rgba(0,0,0,.3),0 1px 4px rgba(0,0,0,.42);'
    + 'pointer-events:none}'
    + '.stk-cap{display:flex;align-items:center;gap:7px;margin-top:12px;padding-left:2px;'
    + 'font-size:12px;color:#9ca3af;line-height:1.5}'
    + '.stk-cap b{color:#6b7280;font-weight:600}'
    + '.dark .stk-cap{color:#6b7280}'
    + '.dark .stk-cap b{color:#cbd5e1}'
    + '.stk-open{margin-left:auto;font-size:11.5px;color:#9ca3af;transition:color .2s}'
    + '.stk[data-open="1"] .stk-open{color:#8ab4f8}'
    /* ★ 展开态：九宫格（跟微信一样，先铺开，再点单张看大图）
       高度用 grid-template-rows: 0fr → 1fr 过渡，收起时也能有动画 */
    + '.stk-gridwrap{display:grid;grid-template-rows:0fr;transition:grid-template-rows .36s cubic-bezier(.22,1,.36,1)}'
    + '.stk[data-open="1"] .stk-gridwrap{grid-template-rows:1fr}'
    + '.stk-gridclip{overflow:hidden;min-height:0}'
    + '.stk-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:10px 0 0}'
    + '.stk-cell{position:relative;display:block;width:100%;aspect-ratio:1;padding:0;border:0;'
    + 'border-radius:10px;overflow:hidden;background:#e9eaec;cursor:zoom-in;'
    + 'transition:transform .22s cubic-bezier(.22,1,.36,1),box-shadow .22s}'
    + '.dark .stk-cell{background:#242424}'
    + '.stk-cell:hover{transform:scale(1.035);box-shadow:0 6px 18px -8px rgba(0,0,0,.5)}'
    + '.stk-cell:active{transform:scale(.97)}'
    + '.stk-cell:focus-visible{outline:2px solid #60a5fa;outline-offset:2px}'
    + '.stk-cell img,.stk-cell video{display:block;width:100%;height:100%;object-fit:cover;'
    + 'pointer-events:none;-webkit-user-drag:none}'
    + '.stk[data-open="1"] .stk-cell{animation:stkCellIn .34s cubic-bezier(.22,1,.36,1) both;'
    + 'animation-delay:calc(var(--d,0) * 12ms)}'
    + '@keyframes stkCellIn{from{opacity:0;transform:scale(.9)}to{opacity:1;transform:none}}'
    + '.stk-cell-v{position:absolute;left:5px;bottom:5px;z-index:2;height:15px;padding:0 4px;'
    + 'border-radius:4px;background:rgba(0,0,0,.55);color:#fff;font-size:9.5px;line-height:15px;'
    + 'letter-spacing:.04em}'
    + '.stk-collapse{grid-column:1 / -1;justify-self:center;display:block;margin:10px 0 0;'
    + 'height:30px;padding:0 16px;'
    + 'border:1px solid rgba(148,163,184,.35);border-radius:999px;background:transparent;'
    + 'color:#9ca3af;font-family:inherit;font-size:12px;cursor:pointer;'
    + 'transition:color .2s,border-color .2s,background .2s}'
    + '.stk-collapse:hover{color:#cbd5e1;border-color:rgba(148,163,184,.6);background:rgba(148,163,184,.08)}'
    + '.dark .stk-collapse{color:#94a3b8}'
    + '@media(min-width:641px){.stk-grid{grid-template-columns:repeat(6,1fr)}}'
    + '@media(max-width:640px){'
    + '.stk{margin:1.25rem 0}'
    + '.stk-card{border-radius:13px}'
    + '.stk-count{right:8px;top:8px;height:24px;line-height:24px;font-size:11.5px}'
    + '}'
    + '@media(prefers-reduced-motion:reduce){'
    + '.stk-deck,.stk-card,.stk-deck:hover .stk-card{transition:none}'
    + '.stk-gridwrap{transition:none}'
    + '.stk-cell,.stk[data-open="1"] .stk-cell{transition:none;animation:none}'
    + '}';
    document.head.appendChild(st);
  }


  /* ---------- 全屏查看器样式 ---------- */
  if (!document.getElementById('stk-lb-css')) {
    var st2 = document.createElement('style');
    st2.id = 'stk-lb-css';
    st2.textContent =
      '.stk-lb{position:fixed;inset:0;z-index:150;background:#0c0c0d;'
    + 'display:flex;flex-direction:column;opacity:0;visibility:hidden;'
    /* ★ visibility 不要跟着 opacity 一起做 0.26s 过渡：过渡时钟没推进时
         会一直停在 hidden（打开灯箱却「什么都看不见」）。这里打开立即可见、
         关闭延迟 0.26s 再藏，淡入淡出仍由 opacity 负责。 */
    + 'transition:opacity .26s ease,visibility 0s linear .26s}'
    + '.stk-lb.on{opacity:1;visibility:visible;'
    + 'transition:opacity .26s ease,visibility 0s linear 0s}'
    + '.stk-lb-top{flex:0 0 auto;display:flex;align-items:center;gap:8px;z-index:9;'
    + 'padding:calc(10px + env(safe-area-inset-top)) 14px 10px;'
    + 'color:#e5e7eb;font-size:13px;letter-spacing:.02em;'
    + 'background:linear-gradient(to bottom,rgba(0,0,0,.62),transparent)}'
    + '.stk-lb-n{margin-right:auto;font-variant-numeric:tabular-nums;color:#d1d5db}'
    + '.stk-lb-n b{color:#fff;font-weight:600}'
    /* 顶部工具：原图 / 全屏 / 关闭 */
    + '.stk-lb-tool{width:34px;height:34px;padding:0;border:0;border-radius:999px;'
    + 'background:rgba(255,255,255,.12);color:#fff;cursor:pointer;text-decoration:none;'
    + 'font-family:inherit;font-size:12px;display:inline-flex;align-items:center;justify-content:center;'
    + 'transition:background .18s,transform .2s cubic-bezier(.34,1.56,.64,1)}'
    + '.stk-lb-tool:hover{background:rgba(255,255,255,.22)}'
    + '.stk-lb-tool:active{transform:scale(.9)}'
    + '.stk-lb-tool svg{width:16px;height:16px}'
    + '.stk-lb-x{flex:0 0 auto;width:34px;height:34px;border:0;border-radius:999px;'
    + 'background:rgba(255,255,255,.12);color:#fff;cursor:pointer;'
    + 'display:flex;align-items:center;justify-content:center;'
    + 'transition:background .18s,transform .2s cubic-bezier(.34,1.56,.64,1)}'
    + '.stk-lb-x:hover{background:rgba(255,255,255,.22)}'
    + '.stk-lb-x:active{transform:scale(.9)}'
    + '.stk-lb-x svg{width:16px;height:16px}'
    /* ★ 舞台：拖动翻页 / 双指缩放 / 双击放大 全在这一层处理 */
    + '.stk-lb-stage{position:relative;flex:1 1 auto;min-height:0;overflow:hidden;'
    + 'display:flex;align-items:center;justify-content:center;'
    + 'touch-action:none;user-select:none;-webkit-user-select:none}'
    + '.stk-lb-stage.zoomed{cursor:grab}'
    + '.stk-lb-stage.zoomed.dragging{cursor:grabbing}'
    + '.stk-slide{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;'
    + 'padding:6px 10px;will-change:transform,opacity}'
    /* ★ 缩放层：transform 只作用在这里；图片本身保持居中布局，
       这样双指缩放不会把翻页的 slide 位移算混。
       ★ 必须给width/height:100%（2026-10-30 修）：以前盒子高度由图片内容决定，
         图片的 max-height:100% 相对「不定高」的父级会退化成 none ——
         竖图只按宽度缩放，480×853 塞进 653 高的舞台，上下各被裁掉一大块。 */
    + '.stk-zoom{position:relative;display:flex;align-items:center;justify-content:center;'
    + 'width:100%;height:100%;max-width:100%;max-height:100%;will-change:transform;transform-origin:center center}'
    + '.stk-zoom>img{display:block;width:100%;height:100%;object-fit:contain;'
    + 'user-select:none;-webkit-user-drag:none;-webkit-touch-callout:none}'
    + '.stk-zoom>video{display:block;max-width:100%;max-height:100%;background:#000;border-radius:4px}'
    + '.stk-zoom.in{animation:stkIn .3s cubic-bezier(.22,1,.36,1) both}'
    /* ★ 只淡入、不动 transform：动画的 transform 会盖住缩放用的内联 transform */
    + '@keyframes stkIn{from{opacity:0}to{opacity:1}}'
    /* 左右箭头（桌面；手机上去掉，触摸滑动就行） */
    + '.stk-lb-arrow{position:absolute;top:50%;margin-top:-26px;z-index:6;width:46px;height:52px;'
    + 'padding:0;border:0;border-radius:12px;background:rgba(255,255,255,.08);color:#e5e7eb;'
    + 'cursor:pointer;display:flex;align-items:center;justify-content:center;opacity:0;'
    + 'transition:background .2s,opacity .2s,transform .2s}'
    + '.stk-lb:hover .stk-lb-arrow{opacity:1}'
    + '.stk-lb-arrow:hover{background:rgba(255,255,255,.2)}'
    + '.stk-lb-arrow:active{transform:scale(.94)}'
    + '.stk-lb-arrow[disabled]{opacity:0!important;pointer-events:none}'
    + '.stk-lb-arrow.prev{left:12px}.stk-lb-arrow.next{right:12px}'
    + '.stk-lb-arrow svg{width:22px;height:22px}'
    /* 实况卡：点击封面播放
       ★ width/height:100% 同上：封面用 object-fit:contain 撑满舞台，
         否则实况照片（多为竖图）也会被裁 */
    + '.stk-livecard{position:relative;display:flex;align-items:center;justify-content:center;'
    + 'width:100%;height:100%;max-width:100%;max-height:100%}'
    + '.stk-livecard>img{display:block;width:100%;height:100%;object-fit:contain;'
    + 'transition:opacity .26s ease}'
    + '.stk-livecard>video{position:absolute;inset:0;width:100%;height:100%;'
    + 'object-fit:contain;opacity:0;pointer-events:none;transition:opacity .26s ease}'
    + '.stk-livecard.playing>img{opacity:0}'
    + '.stk-livecard.playing>video{opacity:1}'
    + '.stk-livecard .stk-lb-live{position:absolute;left:10px;top:10px;z-index:2;'
    + 'font-size:10.5px;font-weight:600;letter-spacing:.145em;line-height:1;color:#fff;'
    + 'text-shadow:0 0 2px rgba(0,0,0,.35),0 1px 4px rgba(0,0,0,.5);'
    + 'pointer-events:none;transition:opacity .22s}'
    + '.stk-livecard.playing .stk-lb-live{opacity:.55}'
    /* 底部：缩略图条 + 状态行（桌面端靠这套才好用） */
    + '.stk-lb-bottom{flex:0 0 auto;padding:4px 0 calc(4px + env(safe-area-inset-bottom));'
    + 'background:linear-gradient(to top,rgba(0,0,0,.72),rgba(0,0,0,.26),transparent)}'
    + '.stk-lb-thumbs{display:flex;gap:6px;overflow-x:auto;padding:6px 12px;scrollbar-width:none;'
    + 'overscroll-behavior-x:contain}'
    + '.stk-lb-thumbs::-webkit-scrollbar{display:none}'
    + '.stk-thumb{position:relative;flex:0 0 auto;width:44px;height:44px;padding:0;border:0;'
    + 'border-radius:7px;overflow:hidden;background:#1b1b1d;cursor:pointer;opacity:.5;'
    + 'transition:opacity .2s,box-shadow .2s}'
    + '.stk-thumb:hover{opacity:.85}'
    + '.stk-thumb.on{opacity:1;box-shadow:0 0 0 2px #fff}'
    + '.stk-thumb img,.stk-thumb video{display:block;width:100%;height:100%;object-fit:cover;pointer-events:none}'
    + '.stk-thumb-v{position:absolute;right:2px;bottom:1px;font-size:9px;line-height:1;color:#fff;'
    + 'text-shadow:0 1px 3px rgba(0,0,0,.8)}'
    + '.stk-lb-foot{display:flex;align-items:center;gap:8px;padding:2px 12px 4px;'
    + 'color:#8c8c92;font-size:11.5px;letter-spacing:.02em}'
    + '.stk-lb-hint{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.stk-lb-dim{flex:0 0 auto;color:#6b7280;font-variant-numeric:tabular-nums}'
    /* 弹幕开关 / 发弹幕 */
    + '.stk-lb-btn{flex:0 0 auto;height:26px;padding:0 10px;border-radius:999px;'
    + 'border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#c9d1d9;'
    + 'font-family:inherit;font-size:11.5px;line-height:1;cursor:pointer;'
    + 'display:inline-flex;align-items:center;gap:4px;transition:background .18s,color .18s,border-color .18s}'
    + '.stk-lb-btn:hover{background:rgba(255,255,255,.14);color:#fff}'
    + '.stk-lb-btn.on{background:rgba(163,184,202,.22);border-color:rgba(163,184,202,.45);color:#e3edf6}'
    /* ★ 图片弹幕 = 左下角「直播聊天」式悬浮气泡（2026-11-07 换掉横向飞行）
       · 容器钉在舞台左下角，只占左下一块；overflow + mask 把滚出去的老消息从顶部淡掉
       · 新消息从底部弹出，上面几条靠 dmPost() 的 FLIP 平滑上移（不是瞬间跳）
       · 输入条展开时 JS 给容器加 .up，整体抬到输入条上方；--stk-kb 跟着键盘让位 */
    + '.stk-dm-layer{position:absolute;left:12px;bottom:calc(var(--stk-kb,0px) + 12px);z-index:4;'
    + 'width:min(74%,330px);max-height:calc(100% - 96px);display:flex;flex-direction:column;'
    + 'align-items:flex-start;justify-content:flex-end;gap:5px;overflow:hidden;pointer-events:none;'
    + 'transition:opacity .2s,bottom .3s cubic-bezier(.22,1,.36,1);'
    + '-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 16%);'
    + 'mask-image:linear-gradient(to bottom,transparent 0,#000 16%)}'
    + '.stk-dm-layer.up{bottom:calc(var(--stk-kb,0px) + 78px)}'
    /* 设置面板展开时先让气泡列让位（不然整块面板会盖在气泡上） */
    + '.stk-dm-layer.hide{visibility:hidden}'
    + '.stk-dm-msg{max-width:100%;border-radius:11px;padding:5px 10px;'
    + 'background:rgba(18,20,24,.58);border:1px solid rgba(255,255,255,.07);'
    + '-webkit-backdrop-filter:blur(10px) saturate(120%);backdrop-filter:blur(10px) saturate(120%);'
    + 'box-shadow:0 8px 22px -18px rgba(0,0,0,.9);transform-origin:0 100%;will-change:transform}'
    + '.stk-dm-msg.me{background:rgba(163,184,202,.22);border-color:rgba(163,184,202,.32)}'
    /* ★ 进入动画放在**内层**：外层 .stk-dm-msg 留给 FLIP 的 transform，两层互不打架
       （同名 .stk-dm-in 是输入框，别复用这个类名） */
    + '.stk-dm-bubble{display:flex;align-items:baseline;gap:6px;'
    + 'animation:stkDmIn .36s cubic-bezier(.18,1.25,.3,1) both}'
    /* 翻页回到放过的图时静态铺出来的「聊天记录」：不跑进入动画，别一进来就群魔乱舞 */
    + '.stk-dm-msg.quiet .stk-dm-bubble{animation:none}'
    + '.stk-dm-nick{flex:0 0 auto;max-width:6em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    + 'font-size:11.5px;font-weight:500;color:rgba(255,255,255,.45);letter-spacing:.02em}'
    + '.stk-dm-txt{min-width:0;font-size:13px;line-height:1.42;font-weight:500;'
    + 'word-break:break-word;text-shadow:0 1px 2px rgba(0,0,0,.5)}'
    + '@keyframes stkDmIn{0%{opacity:0;transform:translate3d(-10px,12px,0) scale(.9)}'
    + '60%{opacity:1}100%{opacity:1;transform:none}}'
    /* 发送条：浮在舞台底部；键盘弹出时靠 --stk-kb 往上让 */
    + '.stk-dm-input{position:absolute;left:0;right:0;bottom:calc(var(--stk-kb,0px) + 10px);z-index:8;'
    + 'padding:0 12px;opacity:0;visibility:hidden;transform:translateY(12px);'
    + 'transition:opacity .22s cubic-bezier(.22,1,.36,1),'
    + 'transform .26s cubic-bezier(.22,1,.36,1),visibility .26s}'
    + '.stk-dm-input.on{opacity:1;visibility:visible;transform:none}'
    + '.stk-dm-panel{border-radius:12px;border:1px solid rgba(255,255,255,.1);'
    + 'background:rgba(20,21,24,.86);-webkit-backdrop-filter:blur(18px) saturate(108%);'
    + 'backdrop-filter:blur(18px) saturate(108%);box-shadow:0 18px 40px -26px rgba(0,0,0,.85);'
    + 'padding:6px 10px}'
    + '.stk-dm-row{display:flex;align-items:center;gap:6px;min-height:34px}'
    + '.stk-dm-in{flex:1 1 auto;min-width:0;height:32px;border:0;background:transparent;color:#fff;'
    + 'font-family:inherit;font-size:14px;outline:none}'
    + '.stk-dm-in::placeholder{color:rgba(255,255,255,.4)}'
    + '.stk-dm-send{flex:0 0 auto;height:30px;padding:0 12px;border:0;border-radius:8px;'
    + 'background:rgba(163,184,202,.2);color:#dbe7f1;font-family:inherit;font-size:12.5px;'
    + 'cursor:pointer;transition:background .18s,color .18s}'
    + '.stk-dm-send:hover{background:rgba(163,184,202,.3)}'
    + '.stk-dm-send[disabled]{opacity:.4;cursor:default}'
    + '.stk-dm-ico{flex:0 0 auto;width:30px;height:30px;padding:0;border:0;border-radius:8px;'
    + 'background:transparent;color:rgba(255,255,255,.58);cursor:pointer;'
    + 'display:inline-flex;align-items:center;justify-content:center;transition:background .18s,color .18s}'
    + '.stk-dm-ico:hover{background:rgba(255,255,255,.08);color:rgba(255,255,255,.9)}'
    + '.stk-dm-ico.on{background:rgba(163,184,202,.16);color:#c9d7e3}'
    + '.stk-dm-ico svg{width:15px;height:15px;display:block}'
    /* 设置面板：颜色 / 类型 / 速度 / 透明度 —— 偏好与视频弹幕共用同一份 */
    + '.stk-dm-set{display:block;max-height:0;overflow:hidden;opacity:0;visibility:hidden;'
    + 'transition:max-height .3s cubic-bezier(.22,1,.36,1),opacity .22s,transform .26s,visibility .3s}'
    + '.stk-dm-set.on{max-height:300px;opacity:1;visibility:visible;padding-bottom:4px}'
    + '.stk-dm-srow{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:3px 0}'
    + '.stk-dm-srow em{flex:0 0 40px;width:40px;font-style:normal;font-size:11.5px;'
    + 'color:rgba(255,255,255,.42)}'
    + '.stk-dm-dot{width:18px;height:18px;padding:0;border-radius:50%;'
    + 'border:1px solid rgba(255,255,255,.28);cursor:pointer;transition:transform .18s}'
    + '.stk-dm-dot:hover{transform:scale(1.12)}'
    + '.stk-dm-dot.on{box-shadow:0 0 0 2px rgba(20,21,24,.95),0 0 0 3px rgba(255,255,255,.8)}'
    + '.stk-dm-pill{height:26px;padding:0 10px;border-radius:6px;'
    + 'border:1px solid rgba(255,255,255,.12);background:transparent;color:rgba(255,255,255,.62);'
    + 'font-family:inherit;font-size:11.5px;cursor:pointer;'
    + 'transition:background .18s,color .18s,border-color .18s}'
    + '.stk-dm-pill:hover{border-color:rgba(255,255,255,.28);color:rgba(255,255,255,.86)}'
    + '.stk-dm-pill.on{background:rgba(163,184,202,.2);border-color:rgba(163,184,202,.42);color:#d6e2ec}'
    + '.stk-dm-count{margin-left:auto;font-size:11.5px;color:rgba(255,255,255,.4);'
    + 'font-variant-numeric:tabular-nums}'
    /* 提示气泡 */
    + '.stk-dm-tip{position:absolute;left:50%;z-index:9;bottom:calc(var(--stk-kb,0px) + 96px);'
    + 'transform:translate(-50%,6px);padding:6px 13px;border-radius:999px;'
    + 'background:rgba(17,19,22,.92);color:#fff;font-size:12px;white-space:nowrap;'
    + 'opacity:0;pointer-events:none;transition:opacity .2s ease,'
    + 'transform .24s cubic-bezier(.22,1,.36,1)}'
    + '.stk-dm-tip.on{opacity:1;transform:translate(-50%,0)}'
    + '@media(max-width:720px){'
    + '.stk-lb-arrow{display:none}'
    + '.stk-lb-thumbs{padding:4px 10px}.stk-thumb{width:40px;height:40px}'
    + '.stk-lb-foot{font-size:11px;gap:6px}'
    + '.stk-lb-btn{height:24px;padding:0 9px;font-size:11px}'
    + '.stk-dm-in{font-size:16px}'
    + '.stk-dm-layer{left:10px;width:min(82%,300px);gap:4px}'
    + '.stk-dm-msg{padding:4px 9px;border-radius:10px}'
    + '.stk-dm-txt{font-size:12.5px}'
    + '}'
    + 'body.stk-lock{overflow:hidden}';
    document.head.appendChild(st2);
  }


  /* ---------- 收起态：一叠卡 ---------- */
  var COVER_MAX = 4;

  function coverHtml(item, i) {
    item = item || {};
    var url = item.img || item.vid;
    var isVid = !item.img && item.vid;
    var z = '--i:' + i + ';z-index:' + (COVER_MAX - i) + ';';
    if (isVid) {
      return '<div class="stk-card" style="' + z + '">'
        + '<video src="' + esAttr(url) + '#t=0.1" preload="metadata" muted playsinline '
        + 'webkit-playsinline style="width:100%;height:100%;object-fit:cover;pointer-events:none"></video>'
        + '</div>';
    }
    return '<div class="stk-card" style="' + z + '">'
      + '<img src="' + esAttr(url) + '" alt="" '
      + 'loading="' + (i === 0 ? 'eager' : 'lazy') + '" decoding="async" '
      + 'referrerpolicy="no-referrer"></div>';
  }

  /* ---------- 组的标识（灯箱里的弹幕按「组」分开存） ---------- */
  function hashKey(s) {
    var h = 0; s = String(s || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h).toString(36);
  }
  function groupKey(items) {
    var f = items[0] || {};
    return hashKey((f.img || f.vid || '') + '|' + items.length);
  }

  /* ---------- 展开态：九宫格里的单格 ---------- */
  function cellHtml(item, i) {
    item = item || {};
    var url = item.img || item.vid;
    var isVid = !item.img && item.vid;
    var tag = (item.img && item.vid) ? '<span class="stk-cell-v">LIVE</span>'
            : (isVid ? '<span class="stk-cell-v">视频</span>' : '');
    var media = isVid
      ? '<video src="' + esAttr(url) + '#t=0.1" preload="metadata" muted playsinline '
        + 'webkit-playsinline></video>'
      : '<img src="' + esAttr(url) + '" alt="" loading="lazy" decoding="async" '
        + 'referrerpolicy="no-referrer">';
    return '<button type="button" class="stk-cell" data-i="' + i + '" style="--d:' + (i % 12) + '"'
      + ' aria-label="查看第 ' + (i + 1) + ' 张">' + media + tag + '</button>';
  }

  function build(items) {
    var cover = Math.min(items.length, COVER_MAX);
    var wrap  = document.createElement('div');
    wrap.className = 'stk';
    wrap.setAttribute('data-open', '0');
    wrap.setAttribute('data-gid', groupKey(items));

    var deck = document.createElement('div');
    deck.className = 'stk-deck';
    deck.setAttribute('role', 'button');
    deck.setAttribute('tabindex', '0');
    deck.setAttribute('aria-expanded', 'false');
    deck.setAttribute('aria-label', '展开图集，共 ' + items.length + ' 张');
    deck.setAttribute('data-items', encItems(items));

    var html = '';
    /* 反序 append：i=0 最后进 DOM（配合 z-index，最上面那张在最前） */
    for (var i = cover - 1; i >= 0; i--) html += coverHtml(items[i], i);
    var liveN = 0;
    for (var k = 0; k < items.length; k++) if (items[k] && items[k].img && items[k].vid) liveN++;
    if (items[0] && items[0].img && items[0].vid) html += '<span class="stk-live">LIVE</span>';
    html += '<span class="stk-count">' + (items.length > 99 ? '99+' : items.length) + '</span>';
    deck.innerHTML = html;
    wrap.appendChild(deck);

    /* 展开态：九宫格（★ 首次展开时才填，500 张的专题首屏不用建几百个节点） */
    var gw = document.createElement('div');
    gw.className = 'stk-gridwrap';
    var clip = document.createElement('div');
    clip.className = 'stk-gridclip';
    var grid = document.createElement('div');
    grid.className = 'stk-grid';
    clip.appendChild(grid);
    gw.appendChild(clip);
    wrap.appendChild(gw);

    var cap = document.createElement('div');
    cap.className = 'stk-cap';
    cap.innerHTML = '<b>' + items.length + ' 张</b>'
      + (liveN ? '<span>· 实况 ' + liveN + '</span>' : '')
      + '<span class="stk-open">点开展开</span>';
    wrap.appendChild(cap);

    /* 第一张是竖图就把比例换成 3:4，免得上下留白 */
    var im0 = deck.querySelector('.stk-card img');
    if (im0) {
      var fit = function () {
        var w = im0.naturalWidth, h = im0.naturalHeight;
        if (!w || !h) return;
        var r = w / h;
        deck.style.setProperty('--stk-ar', r < 0.95 ? '3 / 4' : (r > 1.6 ? '16 / 9' : '4 / 3'));
      };
      if (im0.complete) fit();
      else im0.addEventListener('load', fit, { once: true });
    }
    return wrap;
  }

  /* ---------- 扫描并替换 ---------- */
  function hasBlockChild(el) {
    for (var i = 0; i < el.children.length; i++) {
      var t = el.children[i].tagName;
      if (t === 'P' || t === 'DIV' || t === 'FIGURE' || t === 'UL' || t === 'OL'
          || t === 'TABLE' || t === 'PRE' || t === 'BLOCKQUOTE' || t === 'IMG'
          || t === 'VIDEO' || t === 'IFRAME') return true;
    }
    return false;
  }

  function run() {
    var els = root.querySelectorAll('p, div');
    var made = 0;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el.parentNode) continue;
      if (el.closest('.stk, .stk-lb, .embed, .lp, .rich-done, .lb, .readable, pre, code')) continue;
      if (hasBlockChild(el)) continue;
      var t = (el.textContent || '').trim();
      if (!t || t.length > 12000) continue;
      var items = parseLine(t);
      if (!items) continue;
      el.replaceWith(build(items));
      made++;
    }
    if (made) console.log('[stack] 渲染了 ' + made + ' 组堆叠照片');
    return made;
  }

  window.__stackRun  = run;
  window.__stackRoot = root;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();

  if (window.MutationObserver) {
    var timer = null;
    new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(run, 160);
    }).observe(root, { childList: true, subtree: true });
  }


  /* ---------- 全屏查看器 ---------- */
  var LB = null, STAGE = null, DMEL = null;
  var CUR = { items: [], idx: 0, gid: '', blankClose: false };
  var Z = { s: 1, tx: 0, ty: 0 };
  var curSlide = null, tempSlide = null, tempDir = 0;
  var ptrs = {}, down = null, pinching = null, dragBase = null;
  var lastTap = 0, lastTapX = 0, lastTapY = 0, suppressClick = 0, lastWheel = 0;
  var EASE = 'cubic-bezier(.22,1,.36,1)', DUR = 380, PAR = 0.34;

  var ST = ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  var X_SVG = '<svg viewBox="0 0 24 24"' + ST + '><path d="M18 6L6 18M6 6l12 12"/></svg>';
  var L_SVG = '<svg viewBox="0 0 24 24"' + ST + '><path d="M15 18l-6-6 6-6"/></svg>';
  var R_SVG = '<svg viewBox="0 0 24 24"' + ST + '><path d="M9 18l6-6-6-6"/></svg>';
  var FS_SVG = '<svg viewBox="0 0 24 24"' + ST + '><path d="M8 3H5a2 2 0 0 0-2 2v3"/>'
            + '<path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/>'
            + '<path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
  var LINK_SVG = '<svg viewBox="0 0 24 24"' + ST + '><path d="M14 3h7v7"/>'
              + '<path d="M21 3l-9 9"/><path d="M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></svg>';
  var GEAR_SVG = '<svg viewBox="0 0 24 24"' + ST + '><circle cx="12" cy="12" r="3.1"/>'
              + '<path d="M12 2.6a1.9 1.9 0 0 1 1.9 1.9v.3a1.4 1.4 0 0 0 2.2 1l.2-.2a1.9 1.9 0 1 1 2.7 2.7l-.2.2a1.4 1.4 0 0 0 1 2.2h.3a1.9 1.9 0 1 1 0 3.8h-.3a1.4 1.4 0 0 0-1 2.2l.2.2a1.9 1.9 0 1 1-2.7 2.7l-.2-.2a1.4 1.4 0 0 0-2.2 1v.3a1.9 1.9 0 1 1-3.8 0v-.3a1.4 1.4 0 0 0-2.2-1l-.2.2a1.9 1.9 0 1 1-2.7-2.7l.2-.2a1.4 1.4 0 0 0-1-2.2h-.3a1.9 1.9 0 1 1 0-3.8h.3a1.4 1.4 0 0 0 1-2.2l-.2-.2a1.9 1.9 0 1 1 2.7-2.7l.2.2a1.4 1.4 0 0 0 2.2-1v-.3A1.9 1.9 0 0 1 12 2.6z"/></svg>';

  function ensureLb() {
    if (LB) return LB;
    var touch = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
    LB = document.createElement('div');
    LB.className = 'stk-lb';
    LB.setAttribute('role', 'dialog');
    LB.setAttribute('aria-modal', 'true');
    LB.setAttribute('aria-label', '图集');
    LB.innerHTML =
      '<div class="stk-lb-top"><span class="stk-lb-n"></span>'
    + '<a class="stk-lb-tool stk-lb-src" target="_blank" rel="noopener" aria-label="原图">' + LINK_SVG + '</a>'
    + '<button type="button" class="stk-lb-tool stk-lb-fs" aria-label="全屏" title="全屏 (F)">' + FS_SVG + '</button>'
    + '<button type="button" class="stk-lb-x" aria-label="关闭" title="关闭 (Esc)">' + X_SVG + '</button></div>'
    + '<div class="stk-lb-stage">'
    +   '<div class="stk-dm-layer"></div>'
    +   '<button type="button" class="stk-lb-arrow prev" aria-label="上一张">' + L_SVG + '</button>'
    +   '<button type="button" class="stk-lb-arrow next" aria-label="下一张">' + R_SVG + '</button>'
    +   '<div class="stk-dm-tip"></div>'
    +   '<div class="stk-dm-input"><div class="stk-dm-panel">'
    +     '<div class="stk-dm-set"></div>'
    +     '<div class="stk-dm-row">'
    +       '<input class="stk-dm-in" type="text" maxlength="50" enterkeyhint="send" '
    +         'aria-label="弹幕内容" placeholder="' + (touch ? '发个弹幕呗～' : '发个弹幕呗～（回车发送）') + '">'
    +       '<button type="button" class="stk-dm-send">发送</button>'
    +       '<button type="button" class="stk-dm-ico stk-dm-gear" aria-label="弹幕设置">' + GEAR_SVG + '</button>'
    +       '<button type="button" class="stk-dm-ico stk-dm-close" aria-label="收起输入">' + X_SVG + '</button>'
    +     '</div></div></div>'
    + '</div>'
    + '<div class="stk-lb-bottom">'
    +   '<div class="stk-lb-thumbs"></div>'
    +   '<div class="stk-lb-foot"><span class="stk-lb-hint"></span><span class="stk-lb-dim"></span>'
    +     '<button type="button" class="stk-lb-btn stk-dm-toggle">弹</button>'
    +     '<button type="button" class="stk-lb-btn stk-dm-write">发弹幕</button>'
    +   '</div>'
    + '</div>';
    document.body.appendChild(LB);

    STAGE = LB.querySelector('.stk-lb-stage');
    DMEL = LB.querySelector('.stk-dm-layer');
    bindLb();
    return LB;
  }

  function padCount(n) { return n < 10 ? '0' + n : String(n); }

  function SW() { return STAGE ? (STAGE.clientWidth || window.innerWidth) : window.innerWidth; }
  function SH() { return STAGE ? (STAGE.clientHeight || window.innerHeight) : window.innerHeight; }

  function setX(el, x, dur, op) {
    if (!el) return;
    el.style.transition = dur ? ('transform ' + dur + 'ms ' + EASE + ',opacity ' + dur + 'ms ' + EASE) : 'none';
    el.style.transform = 'translate3d(' + x + 'px,0,0)';
    if (op != null) el.style.opacity = String(op);
  }

  /* 舞台中央的短提示（缩放比例 / 错误信息共用） */
  function flashHint(t) {
    var el = LB && LB.querySelector('.stk-dm-tip');
    if (!el) return;
    el.textContent = t;
    el.classList.add('on');
    clearTimeout(LB.__tipT);
    LB.__tipT = setTimeout(function () { el.classList.remove('on'); }, 1400);
  }

  function paintCount() {
    var n = LB && LB.querySelector('.stk-lb-n');
    if (n) n.innerHTML = '<b>' + padCount(CUR.idx + 1) + '</b> / ' + CUR.items.length;
    var p = LB && LB.querySelector('.stk-lb-arrow.prev');
    var q = LB && LB.querySelector('.stk-lb-arrow.next');
    if (p) p.disabled = CUR.idx <= 0;
    if (q) q.disabled = CUR.idx >= CUR.items.length - 1;
    var a = LB && LB.querySelector('.stk-lb-src');
    if (a) {
      var it = CUR.items[CUR.idx] || {};
      var u = it.img || it.vid || '';
      if (u) { a.href = u; a.style.display = ''; }
      else { a.removeAttribute('href'); a.style.display = 'none'; }
    }
  }

  function fileName(u) {
    try { return decodeURIComponent(String(u).split('?')[0].split('#')[0].split('/').pop() || '') || '图片'; }
    catch (e) { return '图片'; }
  }
  function paintInfo() {
    var it = CUR.items[CUR.idx] || {};
    var u = it.img || it.vid || '';
    var hint = LB && LB.querySelector('.stk-lb-hint');
    var dim = LB && LB.querySelector('.stk-lb-dim');
    if (hint) hint.textContent = fileName(u);
    if (!dim) return;
    var im = curSlide && curSlide.querySelector('.stk-zoom img');
    var set = function () {
      if (im && im.naturalWidth) dim.textContent = im.naturalWidth + ' × ' + im.naturalHeight;
      else if (!it.img && it.vid) dim.textContent = '视频';
      else dim.textContent = '';
    };
    set();
    if (im && !im.naturalWidth) im.addEventListener('load', set, { once: true });
  }

  /* 底部缩略图条：点哪张跳哪张（桌面端很好用，手机上也能快速定位） */
  function buildThumbs() {
    var box = LB && LB.querySelector('.stk-lb-thumbs');
    if (!box) return;
    var out = '';
    for (var i = 0; i < CUR.items.length; i++) {
      var it = CUR.items[i] || {};
      var media = it.img
        ? '<img src="' + esAttr(it.img) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">'
        : '<video src="' + esAttr(it.vid) + '#t=0.1" preload="metadata" muted playsinline></video>';
      out += '<button type="button" class="stk-thumb" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 张">'
        + media + (it.vid ? '<span class="stk-thumb-v">' + (it.img ? 'LIVE' : '▶') + '</span>' : '')
        + '</button>';
    }
    box.innerHTML = out;
    paintThumbs(true);
  }
  function paintThumbs(center) {
    var box = LB && LB.querySelector('.stk-lb-thumbs');
    if (!box) return;
    var els = box.children;
    for (var i = 0; i < els.length; i++) els[i].classList.toggle('on', i === CUR.idx);
    var on = els[CUR.idx];
    if (on) {
      try {
        if (center) on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
        else on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      } catch (e) {}
    }
  }

  /* 造一张：只加载当前 ±1，几百张的专题也不会一次拉爆流量 */
  function makeSlide(i, startX, animate) {
    var it = CUR.items[i] || {};
    var s = document.createElement('div');
    s.className = 'stk-slide';
    s._i = i;
    s.style.transform = 'translate3d(' + startX + 'px,0,0)';
    var z = document.createElement('div');
    z.className = 'stk-zoom' + (animate ? ' in' : '');
    if (!it.img && it.vid) {
      z.innerHTML = '<video src="' + esAttr(it.vid) + '" controls playsinline webkit-playsinline '
        + 'preload="metadata"></video>';
    } else if (it.vid) {
      z.innerHTML = '<div class="stk-livecard">'
        + '<img src="' + esAttr(it.img) + '" alt="" decoding="async" referrerpolicy="no-referrer">'
        + '<video src="' + esAttr(it.vid) + '" preload="none" playsinline webkit-playsinline></video>'
        + '<span class="stk-lb-live">LIVE</span></div>';
    } else {
      z.innerHTML = '<img src="' + esAttr(it.img) + '" alt="" decoding="async" '
        + 'referrerpolicy="no-referrer">';
    }
    s.appendChild(z);
    s.__zoom = z;
    return s;
  }


  /* ---------- 缩放 / 平移（作用在当前 slide 的 .stk-zoom 上） ----------
     ★ 只动 .stk-zoom 的 transform，slide 自己的位移留给翻页用，
       两套位移不搅在一起，双指缩放时才不会「越缩越偏」 */
  function zEl() { return curSlide ? curSlide.__zoom : null; }
  function applyZ() {
    var z = zEl(); if (!z) return;
    z.style.transform = 'translate(' + Z.tx.toFixed(2) + 'px,' + Z.ty.toFixed(2) + 'px) '
      + 'scale(' + Z.s.toFixed(4) + ')';
    if (STAGE) STAGE.classList.toggle('zoomed', Z.s > 1.02);
  }
  /* 图片 / 视频在 object-fit:contain 之后**真正占的尺寸**（不是那个铺满舞台的盒子）。
     放大后平移到边就停，不会拖出大片空白。 */
  function shownSize(z) {
    var w = z ? (z.offsetWidth || 0) : 0;
    var h = z ? (z.offsetHeight || 0) : 0;
    var m = z ? z.querySelector('img, video') : null;
    if (!m || !w || !h) return { w: w, h: h };
    var nw = m.naturalWidth || m.videoWidth || 0;
    var nh = m.naturalHeight || m.videoHeight || 0;
    if (!nw || !nh) return { w: w, h: h };
    var k = Math.min(w / nw, h / nh);
    return { w: nw * k, h: nh * k };
  }
  function clampZ() {
    var z = zEl(); if (!z) return;
    var s = shownSize(z);
    var mx = Math.max(0, (s.w * Z.s - SW()) / 2);
    var my = Math.max(0, (s.h * Z.s - SH()) / 2);
    Z.tx = Math.min(mx, Math.max(-mx, Z.tx));
    Z.ty = Math.min(my, Math.max(-my, Z.ty));
  }
  function resetZ() { Z.s = 1; Z.tx = 0; Z.ty = 0; applyZ(); }
  function zoomAt(s2, px, py) {
    s2 = Math.max(1, Math.min(6, s2));
    var r = STAGE.getBoundingClientRect();
    var dx = px - (r.left + r.width / 2);
    var dy = py - (r.top + r.height / 2);
    var k = s2 / Z.s;
    Z.tx = dx - k * (dx - Z.tx);
    Z.ty = dy - k * (dy - Z.ty);
    Z.s = s2;
    clampZ(); applyZ();
  }
  function toggleZoom(px, py) {
    if (!zEl()) return;
    if (Z.s > 1.05) { resetZ(); flashHint('适应窗口'); return; }
    var r = STAGE.getBoundingClientRect();
    zoomAt(2.5, px == null ? r.left + r.width / 2 : px, py == null ? r.top + r.height / 2 : py);
    flashHint('250%');
  }


  /* ---------- 开 / 关 / 翻页 ----------
     openItems() 是唯一入口：
       · 堆叠组件自己调 open(deck) → 从 data-items 取图
       · article-media.js（正文里的普通图）调 window.__stkViewer.open(items)
     两套入口共用同一份灯箱 DOM / 手势 / 缩略图 / 键盘 / 弹幕，
     ★ 别再各写一套 —— 以前普通图那边的灯箱没有缩略图、没有弹幕、
       还会把整篇堆叠照片的封面一起拼进相册（1 / 91）。 */
  function openItems(items, start, gid, opts) {
    items = items || [];
    if (!items.length) return;
    ensureLb();
    CUR.items = items;
    CUR.idx = Math.max(0, Math.min(items.length - 1, start || 0));
    CUR.gid = gid || groupKey(items);
    CUR.blankClose = !!(opts && opts.closeOnBlank);

    var old = STAGE.querySelectorAll('.stk-slide');
    for (var i = 0; i < old.length; i++) old[i].remove();
    curSlide = makeSlide(CUR.idx, 0, true);
    curSlide.style.zIndex = '1';
    STAGE.appendChild(curSlide);
    resetZ();

    buildThumbs();
    paintCount(); paintInfo();
    /* 换了一组 → 上一组的弹幕缓存作废（同组再打开就直接用缓存） */
    if (DM.__gid !== CUR.gid) {
      DM.__gid = CUR.gid;
      DM.loading = null;
      DM.list = [];
      DM.buckets = {};
      DM.pos = 0;
      DM.seen = {};                    /* 换了一组 → 每张图的「放过没放过」重新记 */
      DM.ready = true;
    }
    DM.load();               /* 弹幕打开时才去取，不拖慢首屏 */

    /* 相册打开时按住页面上的其它视频 / 音频，免得两层声音叠在一起 */
    try {
      var all = document.querySelectorAll('video, audio');
      for (var k = 0; k < all.length; k++) {
        if (!LB.contains(all[k])) { try { all[k].pause(); } catch (e) {} }
      }
    } catch (e2) {}

    document.body.classList.add('stk-lock');
    LB.classList.add('on');
    /* 可见之后再量尺寸 / 对齐缩略图（display:none 的时候 clientWidth 是 0） */
    requestAnimationFrame(function () {
      paintThumbs(true);
      dmMeasure();
      dmSwitch();
      preload(CUR.idx + 1); preload(CUR.idx - 1);
    });
  }

  function open(deck, start) {
    var items = decItems(deck);
    if (!items.length) return;
    var wrap = deck.closest ? deck.closest('.stk') : null;
    openItems(items, start, (wrap && wrap.getAttribute('data-gid')) || '');
  }

  /* ★ 对外入口（article-media.js 用）：items = [{img, vid}] */
  window.__stkViewer = {
    open: function (items, start, opts) { openItems(items, start, '', opts); },
    isOpen: function () { return !!(LB && LB.classList.contains('on')); },
    close: close
  };


  function close() {
    if (!LB || !LB.classList.contains('on')) return;
    /* 全屏里关闭 → 先退全屏，否则会留下一个「全屏状态但内容没了」的黑屏 */
    try {
      var fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs && (fs === LB || fs.contains(LB))) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      }
    } catch (e) {}

    LB.classList.remove('on');
    document.body.classList.remove('stk-lock');
    var vs = LB.querySelectorAll('video');
    for (var i = 0; i < vs.length; i++) { try { vs[i].pause(); } catch (e) {} }
    dmStop();
    closeInput();

    setTimeout(function () {
      if (LB && !LB.classList.contains('on')) {
        var old = STAGE.querySelectorAll('.stk-slide');
        for (var i = 0; i < old.length; i++) old[i].remove();
        curSlide = null;
        Z.s = 1; Z.tx = 0; Z.ty = 0;
        STAGE.classList.remove('zoomed', 'dragging');
        var box = LB.querySelector('.stk-lb-thumbs');
        if (box) box.innerHTML = '';
      }
    }, 320);
  }

  function go(delta, fromDrag) {
    var i = CUR.idx + delta;
    if (i < 0 || i >= CUR.items.length) {
      if (fromDrag && curSlide) setX(curSlide, 0, 260, 1);
      return;
    }
    jumpTo(i, delta < 0 ? -1 : 1, fromDrag);
  }

  function jumpTo(i, dir, fromDrag) {
    i = Math.max(0, Math.min(CUR.items.length - 1, i));
    if (i === CUR.idx && curSlide && !fromDrag) return;
    var w = SW();
    var d = dir == null ? (i > CUR.idx ? 1 : -1) : dir;
    var ns, old = curSlide;

    if (fromDrag && tempSlide && tempSlide._i === i) { ns = tempSlide; tempSlide = null; }
    else {
      if (tempSlide) { tempSlide.remove(); tempSlide = null; }
      ns = makeSlide(i, d * w, false);
      STAGE.appendChild(ns);
    }
    ns.style.zIndex = '2';
    if (old) old.style.zIndex = '1';
    void ns.offsetWidth;

    setX(ns, 0, DUR, 1);
    if (old) setX(old, -d * w * PAR, DUR, .4);

    CUR.idx = i;
    curSlide = ns;
    resetZ();
    paintCount(); paintInfo(); paintThumbs(false);
    dmSwitch();
    preload(i + 1); preload(i - 1);

    setTimeout(function () {
      if (old && old.parentNode) old.parentNode.removeChild(old);
      if (ns.parentNode) ns.style.zIndex = '1';
    }, DUR + 30);
  }

  function preload(i) {
    var it = CUR.items[i];
    if (!it || !it.img) return;
    var im = new Image();
    im.decoding = 'async';
    im.referrerPolicy = 'no-referrer';
    im.src = it.img;
  }

  /* ================= 弹幕（与视频弹幕共用 /api/danmaku 和偏好） =================
     · 数据按「堆叠组」分开存：slug = 文章 slug + '#stk-<组 hash>'
     · t 记的是**图片序号**（第几张），不是秒
     · 颜色 / 速度 / 透明度读写视频弹幕那份 xv-dm-set —— 在视频里调好，
       看图时就是同一套；总开关单独存 stk-dm，关图片弹幕不会顺带关掉视频的
     · ★ 显示形式 = **左下角「直播聊天」式悬浮气泡**（2026-11-07 换掉横向飞行）：
       新消息从底部弹出、整列平滑上滑，见 dmPost()；CSS 在 .stk-dm-layer / .stk-dm-msg
     · 图片没有时间轴 → 自驱时钟：每 760ms 发一条，**每条在一张图里只出现一次，放完就停**
       （以前放完会循环重播，同一条反复弹，用户说「过于诡异」） */
  var DM = {
    on: true, ready: true, loading: null, list: [],
    buckets: {}, pos: 0, seen: {},
    raf: 0, nextAt: 0, W: 0, H: 0,
    set: { color: '#ffffff', mode: 'scroll', speed: 1, op: 1 }
  };
  var DM_COLORS = ['#ffffff', '#ff5c5c', '#ffa53b', '#ffd21e', '#7ee787', '#4cc9f0', '#8ab4f8', '#c792ea', '#ff9de2'];
  var DM_SPEEDS = [{ v: 0.8, t: '慢' }, { v: 1, t: '中' }, { v: 1.35, t: '快' }];
  var DM_OPS = [{ v: 1, t: '100%' }, { v: 0.78, t: '75%' }, { v: 0.5, t: '50%' }, { v: 0.25, t: '25%' }];

  function lsGet(k, d) {
    try { var s = localStorage.getItem(k); return s === null ? d : s; } catch (e) { return d; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function dmLoadSet() {
    var d = { color: '#ffffff', mode: 'scroll', speed: 1, op: 1 };
    try {
      var s = JSON.parse(lsGet('xv-dm-set', '{}')) || {};
      if (DM_COLORS.indexOf(s.color) >= 0) d.color = s.color;
      if (s.mode === 'scroll' || s.mode === 'top' || s.mode === 'bottom') d.mode = s.mode;
      if (typeof s.speed === 'number' && s.speed > 0) d.speed = s.speed;
      if (typeof s.op === 'number' && s.op >= 0 && s.op <= 1) d.op = s.op;
    } catch (e) {}
    return d;
  }
  function dmSaveSet() { lsSet('xv-dm-set', JSON.stringify(DM.set)); }

  DM.on = lsGet('stk-dm', '1') !== '0';
  DM.set = dmLoadSet();

  function dmSlug() { return SLUG + '#stk-' + CUR.gid; }

  DM.load = function () {
    if (DM.loading) return DM.loading;
    DM.loading = fetch('/api/danmaku?slug=' + encodeURIComponent(dmSlug()))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        DM.ready = !!(d && d.ready !== false);
        var incoming = (d && d.list) || [];
        /* ★ 本地刚发、这次 GET 的响应里还没有的（GET 早于 POST 抢跑）要留着，
           否则「发出去了、过一会儿又没了」 */
        var seen = {}, m;
        for (m = 0; m < incoming.length; m++) seen[incoming[m].id] = 1;
        for (m = 0; m < DM.list.length; m++) {
          var old = DM.list[m];
          if (old && old.__mine && !seen[old.id]) incoming.push(old);
        }
        DM.list = incoming;
        DM.buckets = {};
        for (var i = 0; i < DM.list.length; i++) {
          var it = DM.list[i];
          var k = Math.max(0, Math.round(Number(it.t) || 0));
          (DM.buckets[k] = DM.buckets[k] || []).push(it);
        }
        dmCount();
        /* ★ 数据一到就开播：不用等下一次轮询，更不用等那个「休息 2.6 秒」 */
        if (LB && LB.classList.contains('on') && DM.on) { DM.nextAt = performance.now(); dmStart(); }
        return DM.list;
      })
      .catch(function () { DM.ready = false; DM.list = []; DM.buckets = {}; });
    return DM.loading;
  };

  /* 悬浮气泡的尺寸不跟图片走：容器钉在舞台左下角（宽度 / 字号由 CSS 管），
     这里只同步舞台尺寸和透明度。 */
  function dmMeasure() {
    if (!STAGE || !DMEL) return;
    DM.W = STAGE.clientWidth || SW();
    DM.H = STAGE.clientHeight || SH();
    DMEL.style.opacity = String(DM.set.op);
  }

  function dmCount() {
    var c = LB && LB.querySelector('.stk-dm-count');
    if (c) c.textContent = ((DM.buckets[CUR.idx] || []).length) + ' 条';
  }

  var DM_KEEP = 24;                  /* DOM 里最多留这么多条：多出来的都在可视区外，静默扔掉 */
  var DM_SEED = 8;                   /* 翻页回到「已经放过」的图时，只静态铺最近这么多条 */

  function dmClear() {
    if (DMEL) { while (DMEL.firstChild) DMEL.removeChild(DMEL.firstChild); }
  }

  /* 造一颗气泡（不带位移动画；quiet 用来静态铺「聊天记录」） */
  function dmNode(it, quiet) {
    var el = document.createElement('div');
    el.className = 'stk-dm-msg' + (it.__mine ? ' me' : '') + (quiet ? ' quiet' : '');
    var b = document.createElement('div');
    b.className = 'stk-dm-bubble';
    var nick = String(it.nick == null ? '' : it.nick).trim();
    if (nick && nick !== '匿名') {
      var n = document.createElement('b');
      n.className = 'stk-dm-nick';
      n.textContent = nick;
      /* 昵称按名字取一个稳定的柔和色相（YouTube 直播聊天那种），比一律灰白更有生气 */
      n.style.color = 'hsl(' + (parseInt(hashKey(nick), 36) % 360) + ',68%,76%)';
      b.appendChild(n);
    }
    var t = document.createElement('span');
    t.className = 'stk-dm-txt';
    t.textContent = String(it.text == null ? '' : it.text);
    t.style.color = it.color || '#ffffff';
    b.appendChild(t);
    el.appendChild(b);
    return el;
  }

  /* 一条弹幕 = 左下角一颗气泡。新消息从底部弹出，上面几条用 FLIP 平滑上移。
     ★ 进入动画在内层 .stk-dm-bubble 上，外层的 transform 留给 FLIP —— 别合到一层，
       否则动画的 transform 会把 FLIP 的位移直接盖掉。 */
  function dmPost(it) {
    if (!DM.on || !DMEL || !DM.W) return;
    var el = dmNode(it, false);

    /* ① 先记下旧消息的位置（读取会强制布局，但 0.8 秒才一次，无所谓） */
    var olds = Array.prototype.slice.call(DMEL.children);
    var tops = [];
    for (var i = 0; i < olds.length; i++) tops.push(olds[i].offsetTop);

    /* ② 插到末尾：容器 justify-content:flex-end，所以它出现在底部 */
    DMEL.appendChild(el);

    /* ③ FLIP：旧消息先被「拉回」原来的位置，再过渡回去 → 整列是滑上去的，不是跳上去的 */
    var moved = false;
    for (var j = 0; j < olds.length; j++) {
      var dy = tops[j] - olds[j].offsetTop;
      if (!dy) continue;
      olds[j].style.transition = 'none';
      olds[j].style.transform = 'translateY(' + dy + 'px)';
      moved = true;
    }
    if (moved) {
      void DMEL.offsetHeight;                       /* 强制回流，让上面的初始位移真的生效 */
      for (var k = 0; k < olds.length; k++) {
        var o = olds[k];
        if (!o.style.transform) continue;
        o.style.transition = 'transform .34s cubic-bezier(.22,1,.36,1)';
        o.style.transform = '';
      }
    }

    dmTrim();
  }

  /* 只留最近 DM_KEEP 条 DOM（overflow 之外，删了看不出来） */
  function dmTrim() {
    if (!DMEL) return;
    while (DMEL.children.length > DM_KEEP) DMEL.removeChild(DMEL.firstChild);
  }

  /* 翻页回到「已经放完」的图：把最近几条**静态**铺上去（像聊天记录），不再逐条重播 */
  function dmSeed(idx) {
    if (!DMEL) return;
    var src = DM.buckets[idx] || [];
    var from = Math.max(0, src.length - DM_SEED);
    for (var i = from; i < src.length; i++) {
      if (src[i].__mine) continue;                  /* 自己发的在别的图上已经即时显示过，别把旧话重放 */
      DMEL.appendChild(dmNode(src[i], true));
    }
    dmTrim();
  }

  function dmStart() {
    if (DM.raf || !LB) return;
    DM.raf = requestAnimationFrame(dmLoop);
  }
  function dmStop() {
    if (DM.raf) cancelAnimationFrame(DM.raf);
    DM.raf = 0;
    dmClear();
  }
  function dmSwitch() {
    if (!LB || !LB.classList.contains('on')) return;
    dmClear();
    var idx = CUR.idx;
    if (DM.seen[idx]) {
      /* 这一张之前已经放过 → 只静态铺最近几条（聊天记录），不再逐条重播 */
      dmSeed(idx);
      DM.pos = (DM.buckets[idx] || []).length;
    } else {
      DM.pos = 0;
    }
    DM.nextAt = performance.now();     /* ★ 立刻就能上第一条 */
    dmCount();
    if (DM.on) dmStart();
  }
  /* ★ 每条弹幕在一张图里**只出现一次**：放完就停，rAF 也停掉不空转。
     以前是一轮放完歇 2.6 秒再从头循环 —— 同一条反复弹，用户说「过于诡异」。 */
  function dmLoop() {
    DM.raf = 0;
    if (!LB || !LB.classList.contains('on') || !DM.on) { dmClear(); return; }
    var src = DM.buckets[CUR.idx] || [];
    /* 自己发的那条在发送时就 dmPost 过了，队列里跳过，别重放 */
    while (DM.pos < src.length && src[DM.pos].__mine) DM.pos++;
    if (!src.length || DM.pos >= src.length) {
      if (src.length) DM.seen[CUR.idx] = true;        /* 这张放完了：翻回来只静态回填 */
      return;                                         /* 不再 schedule */
    }
    var now = performance.now();
    if (now >= DM.nextAt) {
      dmPost(src[DM.pos++]);
      if (DM.pos >= src.length) { DM.seen[CUR.idx] = true; return; }
      DM.nextAt = now + 760 / (DM.set.speed || 1);
    }
    DM.raf = requestAnimationFrame(dmLoop);
  }

  /* ---------- 弹幕 UI：设置面板 / 发送条 / 键盘让位 ---------- */
  function dmSetHtml() {
    var out = '<div class="stk-dm-srow"><em>颜色</em>', i;
    for (i = 0; i < DM_COLORS.length; i++) {
      out += '<button type="button" class="stk-dm-dot' + (DM.set.color === DM_COLORS[i] ? ' on' : '') + '"'
        + ' data-c="' + DM_COLORS[i] + '" style="background:' + DM_COLORS[i] + '"'
        + ' aria-label="颜色 ' + DM_COLORS[i] + '"></button>';
    }
    out += '</div><div class="stk-dm-srow"><em>速度</em>';
    for (i = 0; i < DM_SPEEDS.length; i++) {
      out += '<button type="button" class="stk-dm-pill' + (DM.set.speed === DM_SPEEDS[i].v ? ' on' : '') + '"'
        + ' data-s="' + DM_SPEEDS[i].v + '">' + DM_SPEEDS[i].t + '</button>';
    }
    out += '</div><div class="stk-dm-srow"><em>透明度</em>';
    for (i = 0; i < DM_OPS.length; i++) {
      out += '<button type="button" class="stk-dm-pill' + (DM.set.op === DM_OPS[i].v ? ' on' : '') + '"'
        + ' data-o="' + DM_OPS[i].v + '">' + DM_OPS[i].t + '</button>';
    }
    out += '</div><div class="stk-dm-srow"><em>弹幕数</em><span class="stk-dm-count">0 条</span></div>';
    return out;
  }
  /* ★ 只在第一次铺面板；之后只切 .on（重建 DOM 会打断过渡动画，见坑 12） */
  function paintSet() {
    var box = LB && LB.querySelector('.stk-dm-set');
    if (!box) return;
    if (!box.firstChild) box.innerHTML = dmSetHtml();
    var els = box.querySelectorAll('.stk-dm-dot'), i;
    for (i = 0; i < els.length; i++) {
      els[i].classList.toggle('on', els[i].getAttribute('data-c') === DM.set.color);
    }
    els = box.querySelectorAll('.stk-dm-pill');
    for (i = 0; i < els.length; i++) {
      var el = els[i], on;
      if (el.hasAttribute('data-m')) on = el.getAttribute('data-m') === DM.set.mode;
      else if (el.hasAttribute('data-s')) on = parseFloat(el.getAttribute('data-s')) === DM.set.speed;
      else on = parseFloat(el.getAttribute('data-o')) === DM.set.op;
      el.classList.toggle('on', on);
    }
    dmCount();
  }

  function openInput(focus) {
    var wrap = LB && LB.querySelector('.stk-dm-input');
    if (!wrap) return;
    /* 要发弹幕就先把弹幕层打开（视频那边也是这么做的），否则发完什么都看不见 */
    if (!DM.on) dmToggle();
    wrap.classList.add('on');
    if (DMEL) DMEL.classList.add('up');        /* 气泡列整体抬到输入条上方 */
    if (!focus) return;
    var inp = wrap.querySelector('.stk-dm-in');
    try { inp.focus({ preventScroll: true }); } catch (e) { try { inp.focus(); } catch (e2) {} }
    syncKbSoon();
  }
  function closeInput() {
    var wrap = LB && LB.querySelector('.stk-dm-input');
    if (!wrap) return;
    wrap.classList.remove('on');
    if (DMEL) { DMEL.classList.remove('up'); DMEL.classList.remove('hide'); }
    var set = wrap.querySelector('.stk-dm-set');
    if (set) set.classList.remove('on');
    var gear = wrap.querySelector('.stk-dm-gear');
    if (gear) gear.classList.remove('on');
    try {
      var inp = wrap.querySelector('.stk-dm-in');
      if (inp && document.activeElement === inp) inp.blur();
    } catch (e) {}
  }

  /* 手机键盘是浮在画面上的（布局视口不变），用 visualViewport 量出被挡的高度 */
  function syncKb() {
    if (!LB) return;
    var vv = window.visualViewport, kb = 0;
    if (vv) {
      kb = Math.round(window.innerHeight - ((vv.offsetTop || 0) + vv.height));
      if (kb < 40) kb = 0;
    }
    if (LB.__kb === kb) return;
    LB.__kb = kb;
    LB.style.setProperty('--stk-kb', kb + 'px');
  }
  function syncKbSoon() {
    syncKb();
    var at = [120, 300, 560, 900];
    for (var i = 0; i < at.length; i++) setTimeout(syncKb, at[i]);
  }
  window.addEventListener('resize', syncKb);
  /* 窗口 / 横竖屏变了 → 图片显示区域也变了，弹幕层要重新贴合（否则还按旧尺寸飞） */
  function dmRefit() { if (LB && LB.classList.contains('on')) dmMeasure(); }
  window.addEventListener('resize', dmRefit);
  window.addEventListener('orientationchange', function () { setTimeout(dmRefit, 260); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncKb);
    window.visualViewport.addEventListener('scroll', syncKb);
  }

  function dmSend() {
    var ui = LB && LB.querySelector('.stk-dm-input');
    if (!ui) return;
    var inp = ui.querySelector('.stk-dm-in');
    var sendB = ui.querySelector('.stk-dm-send');
    var txt = String(inp.value || '').replace(/[\r\n\t]+/g, ' ').trim();
    if (!txt) { flashHint('先写点啥再发～'); return; }
    if (txt.length > 50) { flashHint('弹幕最多 50 个字'); return; }
    if (!DM.ready) { flashHint('弹幕服务还没准备好，稍后再试'); return; }
    sendB.disabled = true;
    var nick = '';
    try { nick = localStorage.getItem('blog_nick') || ''; } catch (e) {}
    var body = { slug: dmSlug(), t: CUR.idx, text: txt, color: DM.set.color, mode: DM.set.mode };
    if (nick) body.nick = nick;
    fetch('/api/danmaku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (d) { return { ok: r.ok, d: d || {} }; });
    }).then(function (res) {
      sendB.disabled = false;
      if (!res.ok || res.d.ok === false) { flashHint(res.d.error || '发送失败'); return; }
      var it = res.d.item || { t: body.t, text: txt, mode: DM.set.mode, color: DM.set.color };
      if (typeof it.t !== 'number') it.t = body.t;
      it.__mine = true;
      (DM.buckets[CUR.idx] = DM.buckets[CUR.idx] || []).push(it);
      DM.list.push(it);
      dmCount();
      inp.value = '';
      closeInput();
      /* ★ 发完一定看得到：开关关着就自动打开（和视频弹幕发弹幕时的行为一致），
         并且把之前攒的队列让开，自己这条立刻上屏 */
      if (!DM.on) dmToggle();
      DM.nextAt = performance.now() + 900;
      dmStart();
      dmPost(it);                       /* ★ 自己这条立刻出现在左下角（不等队列） */
      flashHint('弹幕已发送');
    }).catch(function () {
      sendB.disabled = false;
      flashHint('网络错误，发送失败');
    });
  }
  function paintDmBtn() {
    var b = LB && LB.querySelector('.stk-dm-toggle');
    if (!b) return;
    b.textContent = DM.on ? '弹幕 开' : '弹幕 关';
    b.classList.toggle('on', DM.on);
    if (DMEL) DMEL.style.display = DM.on ? '' : 'none';
  }
  function dmToggle() {
    DM.on = !DM.on;
    lsSet('stk-dm', DM.on ? '1' : '0');
    paintDmBtn();
    if (DM.on) { dmMeasure(); dmSwitch(); }
    else { dmStop(); }
  }

  function dmOnSetClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var b = t.closest('.stk-dm-dot');
    if (b) { DM.set.color = b.getAttribute('data-c'); dmSaveSet(); paintSet(); return; }
    b = t.closest('.stk-dm-pill');
    if (!b) return;
    if (b.hasAttribute('data-m')) DM.set.mode = b.getAttribute('data-m');
    else if (b.hasAttribute('data-s')) DM.set.speed = parseFloat(b.getAttribute('data-s')) || 1;
    else DM.set.op = parseFloat(b.getAttribute('data-o'));
    if (typeof DM.set.op !== 'number' || isNaN(DM.set.op)) DM.set.op = 1;
    dmSaveSet();
    paintSet();
    dmMeasure();
  }

  function toggleFs() {
    try {
      var fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else if (LB.requestFullscreen) {
        LB.requestFullscreen();
      } else if (LB.webkitRequestFullscreen) {
        LB.webkitRequestFullscreen();
      } else {
        flashHint('这台设备不支持全屏');
      }
    } catch (e) { flashHint('全屏失败'); }
  }
  function onFsChange() {
    setTimeout(function () {
      /* ★ 先复位缩放再量：放大状态量出来的是缩放后的矩形，弹幕层会跟着错位 */
      resetZ();
      dmMeasure();
      if (tempSlide) { tempSlide.remove(); tempSlide = null; }
      paintThumbs(false);
    }, 120);
  }


  /* ================= 手势：拖动翻页 / 双指缩放 / 放大后平移 ================= */
  function onDown(e) {
    if (e.button != null && e.button > 0) return;
    if (!e.target.closest) return;
    if (e.target.closest('.stk-lb-arrow, .stk-dm-input, .stk-dm-tip')) return;
    /* 纯视频自带控制条：别抢它的指针 */
    if (e.target.closest('video') && !e.target.closest('.stk-livecard')) return;

    ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(ptrs);

    if (ids.length === 2) {
      var a = ptrs[ids[0]], b = ptrs[ids[1]];
      var r = STAGE.getBoundingClientRect();
      pinching = {
        d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        s: Z.s,
        dx: (a.x + b.x) / 2 - (r.left + r.width / 2),
        dy: (a.y + b.y) / 2 - (r.top + r.height / 2),
        tx: Z.tx, ty: Z.ty
      };
      down = null; dragBase = null;
      if (tempSlide) { tempSlide.remove(); tempSlide = null; }
      if (curSlide) setX(curSlide, 0, 0, 1);
      try { STAGE.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }
    if (ids.length > 2) return;

    down = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false };
    dragBase = { tx: Z.tx, ty: Z.ty };
    try { STAGE.setPointerCapture(e.pointerId); } catch (err) {}
  }

  function onMove(e) {
    if (ptrs[e.pointerId]) { ptrs[e.pointerId].x = e.clientX; ptrs[e.pointerId].y = e.clientY; }
    var ids = Object.keys(ptrs);

    /* 双指：捏合缩放（1~6 倍），围绕两指中点为原点 */
    if (pinching && ids.length >= 2) {
      var a = ptrs[ids[0]], b = ptrs[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      var s2 = Math.min(6, Math.max(1, pinching.s * (d / pinching.d)));
      var k = s2 / pinching.s;
      Z.tx = pinching.dx - k * (pinching.dx - pinching.tx);
      Z.ty = pinching.dy - k * (pinching.dy - pinching.ty);
      Z.s = s2;
      clampZ(); applyZ();
      return;
    }
    if (!down) return;

    var dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) down.moved = true;

    if (Z.s > 1.02) {
      /* 放大状态：单指拖动平移图片 */
      Z.tx = dragBase.tx + dx;
      Z.ty = dragBase.ty + dy;
      clampZ(); applyZ();
      STAGE.classList.add('dragging');
      return;
    }
    /* 未放大：跟手拖动翻页（鼠标也能拖） */
    dragSwipe(dx);
  }

  function onUp(e) {
    delete ptrs[e.pointerId];
    var ids = Object.keys(ptrs);

    if (pinching) {
      if (ids.length >= 1) return;            /* 还有一根手指按着 */
      pinching = null;
      if (Z.s < 1.06) resetZ();
      return;
    }
    if (!down) return;
    var dx = e.clientX - down.x, dt = Date.now() - down.t;
    var moved = down.moved;
    down = null;
    STAGE.classList.remove('dragging');
    /* ★ 手指/鼠标拖动后浏览器通常还会补一个 click，
       普通图那种「点空白关闭」会因此误关灯箱 —— 拖完先压掉这次 click。 */
    if (moved) suppressClick = Date.now() + 350;

    if (Z.s > 1.02) {
      if (!moved && dt < 280) tapZoom(e);
      return;
    }
    if (!moved) { tapZoom(e); return; }
    endDrag(dx, dt);
  }

  /* 手机双击：320ms 内两次轻点同一个位置 → 放大 / 还原 */
  function tapZoom(e) {
    if (!e.pointerType || e.pointerType === 'mouse') return;   /* 桌面交给 dblclick */
    var now = Date.now();
    if (now - lastTap < 320 && Math.abs(e.clientX - lastTapX) < 40
        && Math.abs(e.clientY - lastTapY) < 40) {
      lastTap = 0;
      suppressClick = now + 350;
      toggleZoom(e.clientX, e.clientY);
    } else {
      lastTap = now; lastTapX = e.clientX; lastTapY = e.clientY;
    }
  }

  /* 跟手拖动：把下一张/上一张预先造在屏幕外，松手时才决定翻不翻 */
  function dragSwipe(dx) {
    var w = SW();
    var dir = dx < 0 ? 1 : -1;
    var can = CUR.items.length > 1 && CUR.idx + dir >= 0 && CUR.idx + dir < CUR.items.length;

    if (!can) { setX(curSlide, dx * 0.3, 0, 1); return; }

    if (!tempSlide || tempDir !== dir) {
      if (tempSlide) tempSlide.remove();
      tempSlide = makeSlide(CUR.idx + dir, dir * w, false);
      tempSlide.style.zIndex = '2';
      STAGE.appendChild(tempSlide);
      tempDir = dir;
      if (curSlide) curSlide.style.zIndex = '1';
    }
    setX(curSlide, dx, 0, 1);
    setX(tempSlide, dir * w + dx, 0, 1);
  }
  function endDrag(dx, dt) {
    var w = SW();
    var v = Math.abs(dx) / Math.max(1, dt);
    var far = Math.abs(dx) > w * 0.22;
    var fast = v > 0.5 && Math.abs(dx) > 30;

    if (tempSlide && (far || fast)) {
      go(dx < 0 ? 1 : -1, true);
    } else {
      if (tempSlide) {
        var ts = tempSlide; tempSlide = null;
        setX(ts, (ts._i > CUR.idx ? 1 : -1) * w, 240, 0);
        setTimeout(function () { if (ts.parentNode) ts.remove(); }, 260);
      }
      setX(curSlide, 0, 280, 1);
    }
  }

  /* 滚轮：直接翻页（电脑上最顺手）；Ctrl/⌘ + 滚轮才缩放 */
  function onWheel(e) {
    if (e.target.closest && e.target.closest('.stk-dm-input')) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      var k = Math.exp(-e.deltaY * 0.0022);
      zoomAt(Z.s * k, e.clientX, e.clientY);
      return;
    }
    if (Z.s > 1.02) return;                 /* 放大状态滚轮不翻页，免得误触 */
    var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(d) < 8) return;
    e.preventDefault();
    var now = Date.now();
    if (now - lastWheel < 480) return;
    lastWheel = now;
    go(d > 0 ? 1 : -1);
  }

  /* ================= 灯箱里的事件绑定（只绑一次） ================= */
  function bindLb() {
    var q = function (s) { return LB.querySelector(s); };

    q('.stk-lb-x').addEventListener('click', close);
    q('.stk-lb-fs').addEventListener('click', toggleFs);
    q('.stk-lb-arrow.prev').addEventListener('click', function () { go(-1); });
    q('.stk-lb-arrow.next').addEventListener('click', function () { go(1); });

    /* 点缩略图跳转 */
    q('.stk-lb-thumbs').addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.stk-thumb') : null;
      if (!b) return;
      jumpTo(parseInt(b.getAttribute('data-i'), 10) || 0);
    });

    /* 弹幕：开关 / 发弹幕 / 设置 / 发送 / 收起 */
    q('.stk-dm-toggle').addEventListener('click', dmToggle);
    q('.stk-dm-write').addEventListener('click', function () { openInput(true); });
    q('.stk-dm-close').addEventListener('click', closeInput);
    q('.stk-dm-send').addEventListener('click', dmSend);
    q('.stk-dm-gear').addEventListener('click', function () {
      var set = q('.stk-dm-set');
      var on = set.classList.toggle('on');
      this.classList.toggle('on', on);
      /* 设置面板展开时气泡列先躲开，别让面板压在上面 */
      if (DMEL) DMEL.classList.toggle('hide', on);
      if (on) paintSet();
    });
    q('.stk-dm-set').addEventListener('click', dmOnSetClick);

    var inp = q('.stk-dm-in');
    inp.addEventListener('keydown', function (e) {
      e.stopPropagation();          /* ★ 别让空格 / 方向键冒泡到查看器的快捷键 */
      if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); dmSend(); }
      else if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); closeInput(); }
    });
    inp.addEventListener('focus', syncKbSoon);
    inp.addEventListener('blur', syncKbSoon);

    /* 点别处收起输入条（点图片 / 箭头不算） */
    STAGE.addEventListener('click', function (e) {
      var wrap = q('.stk-dm-input');
      if (!wrap.classList.contains('on')) return;
      if (!e.target.closest) return;
      if (e.target.closest('.stk-dm-input, .stk-dm-write, .stk-livecard, video, .stk-lb-arrow')) return;
      closeInput();
    });

    /* ★ 普通图片（article-media.js 转进来的）沿用「点空白关闭」的老习惯；
       堆叠相册不开这个口子 —— 看图时手指稍微滑一下就会误关。
       拖动结束时 onUp() 已经压掉随之而来的 click，不会翻完页就把灯箱关了。 */
    STAGE.addEventListener('click', function (e) {
      if (!CUR.blankClose) return;
      if (Date.now() < suppressClick) return;
      if (!e.target || !e.target.closest) return;
      if (e.target.closest('img, video, .stk-livecard, .stk-lb-arrow, .stk-dm-input, .stk-dm-tip')) return;
      close();
    });

    paintDmBtn();

    LB.addEventListener('click', function (e) { if (e.target === LB) close(); });
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);

    /* 桌面双击放大（手机的双击在 pointerup 里判断） */
    STAGE.addEventListener('dblclick', function (e) {
      if (e.target.closest('video, .stk-livecard, .stk-lb-arrow, .stk-dm-input')) return;
      toggleZoom(e.clientX, e.clientY);
    });
    STAGE.addEventListener('wheel', onWheel, { passive: false });

    /* 指针手势：拖动翻页 / 双指缩放 / 放大后平移 */
    STAGE.addEventListener('pointerdown', onDown);
    STAGE.addEventListener('pointermove', onMove);
    STAGE.addEventListener('pointerup', onUp);
    STAGE.addEventListener('pointercancel', onUp);

    /* 实况卡：点封面播放 / 再点停止 */
    STAGE.addEventListener('click', function (e) {
      if (suppressClick && Date.now() < suppressClick) return;
      var card = e.target && e.target.closest ? e.target.closest('.stk-livecard') : null;
      if (!card) return;
      var v = card.querySelector('video');
      if (!v) return;
      if (card.classList.contains('playing')) {
        try { v.pause(); } catch (err) {}
        card.classList.remove('playing');
      } else {
        try { v.currentTime = 0; v.play(); } catch (err) {}
        card.classList.add('playing');
      }
    });
  }

  /* 九宫格按需填充：只有第一次展开才建 DOM */
  function fillGrid(wrap) {
    if (!wrap) return;
    var grid = wrap.querySelector('.stk-grid');
    var deck = wrap.querySelector('.stk-deck');
    if (!grid || !deck || grid.getAttribute('data-built')) return;
    var items = decItems(deck);
    var cells = '';
    for (var j = 0; j < items.length; j++) cells += cellHtml(items[j], j);
    grid.innerHTML = cells
      + '<button type="button" class="stk-collapse" data-act="collapse">收起</button>';
    grid.setAttribute('data-built', '1');
  }

  /* ---------- 展开 / 收起（微信那套：先铺开，再点单张看大图） ---------- */
  function setOpen(wrap, on) {
    if (!wrap) return;
    if (on) fillGrid(wrap);
    wrap.setAttribute('data-open', on ? '1' : '0');
    var deck = wrap.querySelector('.stk-deck');
    if (deck) {
      deck.setAttribute('aria-expanded', on ? 'true' : 'false');
      deck.setAttribute('aria-label', (on ? '收起图集，共 ' : '展开图集，共 ')
        + decItems(deck).length + ' 张');
    }
    var tip = wrap.querySelector('.stk-open');
    if (tip) tip.textContent = on ? '点开单张看大图' : '点开展开';
  }

  function zoomStep(mul) {
    if (!STAGE) return;
    var r = STAGE.getBoundingClientRect();
    zoomAt(Z.s * mul, r.left + r.width / 2, r.top + r.height / 2);
  }

  /* ★ 委托：read-mode 重写 innerHTML 后事件也不会丢 */
  document.addEventListener('click', function (e) {
    if (LB && LB.classList.contains('on')) return;
    var t = e.target;
    if (!t || !t.closest) return;

    /* 收起按钮 */
    var col = t.closest('.stk-collapse');
    if (col) { e.preventDefault(); setOpen(col.closest('.stk'), false); return; }

    /* 九宫格里的单张 → 定位到这张打开 */
    var cell = t.closest('.stk-cell');
    if (cell) {
      e.preventDefault();
      var box = cell.closest('.stk');
      var dk = box && box.querySelector('.stk-deck');
      if (dk) open(dk, parseInt(cell.getAttribute('data-i'), 10) || 0);
      return;
    }

    /* 一叠卡 → 展开 / 收起 */
    var deck = t.closest('.stk-deck');
    if (!deck) return;
    e.preventDefault();
    var wrap = deck.closest('.stk');
    if (!wrap) return;
    if (decItems(deck).length < 2) { open(deck, 0); return; }
    var on = wrap.getAttribute('data-open') === '1';
    setOpen(wrap, !on);
    if (!on) {
      /* 手机上一叠卡在上半屏时，展开后把网格带进视野 */
      setTimeout(function () {
        try { wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (err) {}
      }, 220);
    }
  });

  document.addEventListener('keydown', function (e) {
    var typing = e.target && e.target.closest
      ? e.target.closest('input, textarea, [contenteditable="true"]') : null;
    if (typing) return;                       /* 打字时一个键都不抢 */

    if (LB && LB.classList.contains('on')) {
      var k = e.key;
      if (k === 'Escape') { e.preventDefault(); close(); return; }
      if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); go(-1); return; }
      if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') { e.preventDefault(); go(1); return; }
      if (k === 'Home') { e.preventDefault(); jumpTo(0); return; }
      if (k === 'End') { e.preventDefault(); jumpTo(CUR.items.length - 1); return; }
      if (k === '+' || k === '=') { e.preventDefault(); zoomStep(1.35); return; }
      if (k === '-' || k === '_') { e.preventDefault(); zoomStep(1 / 1.35); return; }
      if (k === '0') { e.preventDefault(); resetZ(); flashHint('适应窗口'); return; }
      if (k === 'f' || k === 'F') { e.preventDefault(); toggleFs(); return; }
      return;
    }

    var deck = e.target && e.target.closest ? e.target.closest('.stk-deck') : null;
    if (deck && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) {
      e.preventDefault();
      var w = deck.closest('.stk');
      if (w && decItems(deck).length > 1) setOpen(w, w.getAttribute('data-open') !== '1');
      else open(deck, 0);
      return;
    }
    if (e.key === 'Escape') {
      var opened = root.querySelector('.stk[data-open="1"]');
      if (opened) setOpen(opened, false);
    }
  });

  window.__stackOpen = function (el) { if (el) open(el); };
})();

