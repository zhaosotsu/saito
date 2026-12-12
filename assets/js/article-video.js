/* ===== article-video.js —— 文章页视频：与音频卡片同款容器 + 自研播放器 =====
   外观：跟 article-audio.js 那套「毛玻璃圆角壳」同一视觉语言 ——
        壳底色跟着**首帧封面的取色**走；顶部一条信息（标题 / 时长 · 分辨率 · 体积）；
        中间视频舞台（首帧封面 + 居中大播放键）；底部自研控制条
        （播放 / 进度 / 时间 / 音量 / 倍速 / 画中画 / 全屏）。原生 controls 会被摘掉。
   接管范围：.article 里所有还没容器的 <video>（`视频: <URL>` 经 blog-md.js / admin.js /
        functions/blog/[slug].js 转出来的 <figure><video>），以及独立成段的
        `视频: <URL> [标题]` 纯文本行。
   ★ 不要碰实况照片：article-live.js 造的 <figure class="lp"> 里那个 <video class="lp-vid">
     是动态照片的马达，不是普通视频（见 isLive()）。
   ★ 性能：进视口之前 **一个字节都不拉**（preload=none + IntersectionObserver）；
     进视口才取元数据 + 用一只带 CORS 的「探针 video」画首帧当封面（顺便取色）。
   ★ 容器内部一律 <span> + CSS display（视频可能在 <figure> 里，也可能在 <p> 里）；
     被 read-mode.js / article-history.js 整块重写 innerHTML 之后，靠
     MutationObserver + data-xv 标记重新接管。不改动存储内容，纯前端增强。 */
(function () {
  'use strict';
  var ARTICLE = document.querySelector('.article');
  if (!ARTICLE) return;
  var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  /* 触屏设备不自动收控制条（手指没有 hover，收起来就没法再唤出） */
  var TOUCH = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);

  /* ============ 样式（壳跟音频卡片同一套；进度条只走黑白灰单色） ============ */
  var CSS =
    '.xv-card{--xv-tint:186,199,222;--xv-r:20px;'
  +   'position:relative;display:block;box-sizing:border-box;width:100%;margin:1.7rem 0;line-height:1.5;'
  +   'animation:xvIn .5s cubic-bezier(.22,1,.36,1) both;-webkit-tap-highlight-color:transparent}'
  + '@keyframes xvIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}'

    /* ---- 壳：毛玻璃 + 首帧取色（亮色半透明白，暗色只在 #121212 上叠一点点白）
       ★ 低饱和：tint 只给一点点、不叠内高光、backdrop-filter 也别再放大饱和度 ---- */
  + '.xv-shell{position:relative;display:block;overflow:hidden;border-radius:var(--xv-r);'
  +   'background:linear-gradient(135deg,rgba(255,255,255,.62),rgba(255,255,255,.32)),'
  +     'linear-gradient(135deg,rgba(var(--xv-tint),.2),rgba(var(--xv-tint),.06));'
  +   'border:1px solid rgba(15,23,42,.06);box-shadow:none;'
  +   'backdrop-filter:blur(24px) saturate(108%);-webkit-backdrop-filter:blur(24px) saturate(108%);'
  +   'transition:border-color .3s cubic-bezier(.22,1,.36,1)}'
  + '.dark .xv-shell{background:linear-gradient(135deg,rgba(255,255,255,.04),rgba(255,255,255,.012)),'
  +     'linear-gradient(135deg,rgba(var(--xv-tint),.09),rgba(var(--xv-tint),.025));'
  +   'border-color:rgba(255,255,255,.06);box-shadow:none}'
  + '.xv-card:hover .xv-shell{border-color:rgba(15,23,42,.14)}'
  + '.dark .xv-card:hover .xv-shell{border-color:rgba(255,255,255,.14)}'
  + '.xv-card.dragging .xv-shell{border-color:rgba(15,23,42,.26)}'
  + '.dark .xv-card.dragging .xv-shell{border-color:rgba(255,255,255,.24)}'

    /* ---- 顶部信息条：小图标 + 标题 / 时长 · 分辨率 · 体积 ----
       ★ 图标是**平的**（无渐变、无内高光）—— 之前那种「渐变胶囊 + inset 亮边」是拟物风，明确不要 */
  + '.xv-head{display:flex;align-items:center;gap:9px;padding:10px 13px 9px}'
  + '.xv-badge{flex:0 0 auto;width:26px;height:26px;border-radius:7px;display:inline-flex;'
  +   'align-items:center;justify-content:center;color:#8a8f98;background:rgba(15,23,42,.035);'
  +   'border:1px solid rgba(15,23,42,.05)}'
  + '.dark .xv-badge{color:#8e8e93;background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.06)}'
  + '.xv-badge svg{width:14px;height:14px;display:block;opacity:.9}'
  + '.xv-meta{min-width:0;flex:1 1 auto;display:block}'
  + '.xv-title{display:block;font-size:13px;font-weight:600;color:#3a3a3f;letter-spacing:.005em;'
  +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.dark .xv-title{color:rgba(245,245,247,.9)}'
  + '.xv-sub{display:block;margin-top:1px;font-size:11.5px;color:#9a9ca3;'
  +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.dark .xv-sub{color:rgba(152,152,159,.9)}'
  + '.xv-card.error .xv-title{color:#e0605c}'

    /* ---- 舞台：视频本体（z1）→ 首帧封面（z2）→ 大播放键（z3）→ 加载环（z4）→ 提示（z5） ---- */
  + '.xv-stage{position:relative;display:block;width:100%;aspect-ratio:var(--xv-ar,16/9);max-height:74vh;'
  +   'background:#0b0d10;overflow:hidden;cursor:pointer;touch-action:manipulation;'
  +   'border-top:1px solid rgba(15,23,42,.06);border-bottom:1px solid rgba(15,23,42,.06)}'
  + '.dark .xv-stage{border-top-color:rgba(255,255,255,.07);border-bottom-color:rgba(255,255,255,.07)}'
  + '.xv-video{position:absolute;inset:0;z-index:1;display:block;width:100%;height:100%;'
  +   'max-width:none!important;border-radius:0!important;object-fit:contain;background:#000}'
  + '.xv-poster{position:absolute;inset:0;z-index:2;display:block;background-color:#0b0d10;'
  +   'background-position:center;background-size:cover;background-repeat:no-repeat;'
  +   'opacity:0;pointer-events:none;transition:opacity .45s ease}'
  + '.xv-card.has-poster .xv-poster{opacity:1}'
    /* 起播过（或已经播过一帧）之后封面就永久让位，别再盖住画面 */
  + '.xv-card.playing .xv-poster,.xv-card.started .xv-poster{opacity:0}'
  + '.xv-center{position:absolute;inset:0;z-index:4;display:flex;align-items:center;justify-content:center;'
  +   'pointer-events:none}'
  + '.xv-big{pointer-events:auto;width:64px;height:64px;padding:0;border:0;border-radius:50%;cursor:pointer;'
  +   'display:inline-flex;align-items:center;justify-content:center;color:#0b0d10;'
  +   'background:rgba(255,255,255,.9);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);'
  +   'box-shadow:0 12px 34px -14px rgba(0,0,0,.75);'
  +   'transition:opacity .26s ease,transform .26s cubic-bezier(.34,1.56,.64,1)}'
  + '.xv-big:hover{transform:scale(1.06)}'
  + '.xv-big:active{transform:scale(.94)}'
  + '.xv-big svg{width:26px;height:26px;display:block}'
  + '.xv-card.playing .xv-big{opacity:0;transform:scale(.86);pointer-events:none}'
  + '.xv-card.error .xv-big{display:none}'
    /* 加载环：只在缓冲 / 起播阶段转（不是常驻动画） */
  + '.xv-spin{position:absolute;left:50%;top:50%;z-index:5;width:34px;height:34px;margin:-17px 0 0 -17px;'
  +   'border-radius:50%;border:2.5px solid rgba(255,255,255,.22);border-top-color:rgba(255,255,255,.9);'
  +   'opacity:0;pointer-events:none;transition:opacity .2s ease}'
  + '.xv-card.loading .xv-spin{opacity:1;animation:xvSpin .8s linear infinite}'
  + '@keyframes xvSpin{to{transform:rotate(360deg)}}'
    /* 双击快进 / 快退的中央提示 */
  + '.xv-flash{position:absolute;top:50%;z-index:6;display:block;padding:8px 14px;border-radius:999px;'
  +   'background:rgba(17,24,39,.62);color:#fff;font-size:12px;font-weight:600;white-space:nowrap;'
  +   'opacity:0;pointer-events:none;transform:translateY(-50%) scale(.94);'
  +   'transition:opacity .2s ease,transform .24s cubic-bezier(.22,1,.36,1)}'
  + '.xv-flash.l{left:9%}.xv-flash.r{right:9%}'
  + '.xv-flash.on{opacity:1;transform:translateY(-50%) scale(1)}'

    /* ---- 底部控制条 ---- */
  + '.xv-bar{display:flex;align-items:center;gap:4px;padding:9px 12px;'
  +   'transition:opacity .28s ease,transform .28s ease}'
    /* 只给手机用的「强制换行」占位块：桌面端隐藏，手机端让控制条变成两排 */
  + '.xv-brk{display:none}'
  + '.xv-btn{position:relative;width:30px;height:30px;flex:0 0 auto;padding:0;border:0;border-radius:50%;'
  +   'background:transparent;color:#1c1c1e;opacity:.66;cursor:pointer;'
  +   'display:inline-flex;align-items:center;justify-content:center;'
  +   'transition:opacity .2s,background .2s,transform .2s,color .2s}'
  + '.dark .xv-btn{color:#f2f2f7}'
  + '.xv-btn svg{width:16px;height:16px;display:block}'
  + '.xv-btn:hover{opacity:1;background:rgba(15,23,42,.07)}'
  + '.dark .xv-btn:hover{background:rgba(255,255,255,.1)}'
  + '.xv-btn:active{transform:scale(.9)}'
  + '.xv-btn.on{opacity:1;font-weight:700}'
  + '.xv-btn[disabled]{opacity:.28;cursor:default;pointer-events:none}'
  + '.xv-play svg{width:18px;height:18px}'
  + '.xv-btn:focus-visible,.xv-prog:focus-visible,.xv-volbar:focus-visible{'
  +   'outline:2px solid rgba(15,23,42,.32);outline-offset:2px}'
  + '.dark .xv-btn:focus-visible,.dark .xv-prog:focus-visible,.dark .xv-volbar:focus-visible{'
  +   'outline-color:rgba(255,255,255,.4)}'
    /* 一颗按钮里叠几个图标，用状态类切换（跟音频卡片的播放键同一手法） */
  + '.xv-ic{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;'
  +   'opacity:0;transform:scale(.5);transition:opacity .2s,transform .3s cubic-bezier(.22,1,.36,1)}'
  + '.xv-card:not(.playing):not(.ended) .xv-ic-play{opacity:1;transform:none}'
  + '.xv-card.playing .xv-ic-pause{opacity:1;transform:none}'
  + '.xv-card.ended .xv-ic-rep{opacity:1;transform:none}'
  + '.xv-ic-vol{opacity:1;transform:none}'
  + '.xv-card.muted .xv-ic-vol{opacity:0;transform:scale(.5)}'
  + '.xv-card.muted .xv-ic-mute{opacity:1;transform:none}'
  + '.xv-ic-fs{opacity:1;transform:none}'
  + '.xv-card.fs .xv-ic-fs{opacity:0;transform:scale(.5)}'
  + '.xv-card.fs .xv-ic-fsx{opacity:1;transform:none}'
  + '.xv-times{flex:0 0 auto;font-size:11px;color:#8a8f98;font-variant-numeric:tabular-nums;white-space:nowrap}'
  + '.dark .xv-times{color:#98989f}'
  + '.xv-cur{transition:color .2s}'
  + '.xv-card.playing .xv-cur{color:#1c1c1e}'
  + '.dark .xv-card.playing .xv-cur{color:#f5f5f7}'
  + '.xv-sl{margin:0 3px;opacity:.55}'

    /* ---- 进度条：细轨道 + 单色填充（不做渐变、不发光），拖动时卡片会「亮」起来 ---- */
  + '.xv-prog{position:relative;flex:1 1 auto;min-width:0;display:block;padding:7px 0;'
  +   'cursor:pointer;touch-action:none}'
  + '.xv-track{position:relative;display:block;width:100%;height:4px;border-radius:999px;'
  +   'background:rgba(15,23,42,.13);transition:height .2s cubic-bezier(.22,1,.36,1),background .2s}'
  + '.dark .xv-track{background:rgba(255,255,255,.2)}'
  + '.xv-prog:hover .xv-track,.xv-card.dragging .xv-track{height:6px}'
  + '.xv-buf{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:999px;background:rgba(15,23,42,.16)}'
  + '.dark .xv-buf{background:rgba(255,255,255,.24)}'
  + '.xv-fill{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:999px;background:#1c1c1e}'
  + '.dark .xv-fill{background:#f5f5f7}'
  + '.xv-card.dragging .xv-track{background:rgba(15,23,42,.2)}'
  + '.dark .xv-card.dragging .xv-track{background:rgba(255,255,255,.3)}'
  + '.xv-card.dragging .xv-fill{transition:none}'
  + '.xv-card.loading .xv-prog{opacity:.45;pointer-events:none}'
  + '.xv-card.error .xv-prog{opacity:.4;pointer-events:none}'
  + '.xv-thumb{position:absolute;right:-6px;top:50%;width:12px;height:12px;margin-top:-6px;border-radius:50%;'
  +   'background:#fff;box-shadow:0 1px 4px rgba(15,23,42,.42);opacity:0;transform:scale(.4);'
  +   'transition:opacity .18s,transform .26s cubic-bezier(.34,1.56,.64,1)}'
  + '.dark .xv-thumb{background:#f5f5f7;box-shadow:0 1px 4px rgba(0,0,0,.5)}'
  + '.xv-prog:hover .xv-thumb,.xv-prog:focus-visible .xv-thumb,.xv-card.dragging .xv-thumb{opacity:1;transform:scale(1)}'
  + '.xv-card.dragging .xv-thumb{transform:scale(1.25)}'
  + '.xv-tip{position:absolute;bottom:22px;left:0;transform:translateX(-50%) scale(.9);z-index:3;padding:3px 8px;'
  +   'border-radius:8px;background:rgba(17,24,39,.92);color:#fff;font-size:10px;font-variant-numeric:tabular-nums;'
  +   'white-space:nowrap;opacity:0;pointer-events:none;'
  +   'transition:opacity .18s,transform .24s cubic-bezier(.22,1,.36,1)}'
  + '.dark .xv-tip{background:rgba(245,245,247,.94);color:#111827}'
  + '.xv-card.dragging .xv-tip{opacity:1;transform:translateX(-50%) translateY(-2px) scale(1)}'
  + '.xv-card.dragging{cursor:grabbing}'

    /* ---- 音量：按钮（点一下静音）+ 悬停才展开的小滑条 ---- */
  + '.xv-vol{position:relative;display:inline-flex;align-items:center;flex:0 0 auto}'
  + '.xv-volbar{position:relative;width:0;height:4px;margin-left:0;border-radius:999px;opacity:0;'
  +   'background:rgba(15,23,42,.13);cursor:pointer;touch-action:none;'
  +   'transition:width .22s cubic-bezier(.22,1,.36,1),opacity .22s,margin .22s}'
  + '.dark .xv-volbar{background:rgba(255,255,255,.2)}'
  + '.xv-vol:hover .xv-volbar,.xv-vol:focus-within .xv-volbar{width:54px;margin-left:7px;opacity:1}'
  + '.xv-vol.on-drag .xv-volbar{width:54px;margin-left:7px;opacity:1}'
  + '.xv-volfill{position:absolute;left:0;top:0;bottom:0;width:100%;border-radius:999px;background:#1c1c1e}'
  + '.dark .xv-volfill{background:#f5f5f7}'

    /* ---- 倍速菜单：靠 visibility + opacity 过渡，关的时候也有动画
            ★ 不能用 display:none —— 那是瞬间消失，没有任何过渡 ---- */
  + '.xv-rate{position:relative;flex:0 0 auto}'
  + '.xv-rate .xv-btn{font-family:inherit;font-size:11.5px;font-weight:600;letter-spacing:.02em}'
  + '.xv-menu{position:absolute;right:0;bottom:calc(100% + 8px);z-index:6;min-width:96px;padding:6px;'
  +   'border-radius:12px;background:rgba(255,255,255,.96);border:1px solid rgba(15,23,42,.08);'
  +   'box-shadow:0 12px 32px -14px rgba(16,24,40,.45);'
  +   '-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);'
  +   'opacity:0;visibility:hidden;transform:translateY(8px) scale(.94);transform-origin:100% 100%;'
  +   'transition:opacity .18s cubic-bezier(.22,1,.36,1),transform .22s cubic-bezier(.22,1,.36,1),visibility .22s}'
  + '.dark .xv-menu{background:rgba(26,26,28,.96);border-color:rgba(255,255,255,.1);'
  +   'box-shadow:0 12px 32px -14px rgba(0,0,0,.6)}'
  + '.xv-rate.open .xv-menu{opacity:1;visibility:visible;transform:none}'
  + '.xv-mi{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:6px 9px;'
  +   'border:0;border-radius:8px;background:transparent;font-family:inherit;font-size:12px;color:#1c1c1e;'
  +   'cursor:pointer;text-align:left;transition:background .16s}'
  + '.dark .xv-mi{color:#f5f5f7}'
  + '.xv-mi:hover{background:rgba(15,23,42,.07)}'
  + '.dark .xv-mi:hover{background:rgba(255,255,255,.1)}'
  + '.xv-mi.on{font-weight:700}'
  + '.xv-mi i{width:14px;font-style:normal;font-size:11px;opacity:0}'
  + '.xv-mi.on i{opacity:1}'

    /* ---- 播放中自动收控制条：**只在全屏**（非全屏时控制条在视频下面，收起来会留一条空白，
            B 站也是非全屏常驻、全屏才自动隐藏）—— 规则写在上面的 :fullscreen 块里 ---- */

    /* ---- 全屏（B 站那套）：顶部标题栏 + 底部控制条，两者都是「鼠标不动就一起收起」
           ★ Safari 只认 :-webkit-full-screen，所以两块分开写，不要并成一个选择器列表 ---- */
  + '.xv-fsbar{display:none;position:absolute;left:0;right:0;top:0;z-index:4;align-items:center;gap:10px;'
  +   'padding:14px 18px 28px;background:linear-gradient(to bottom,rgba(0,0,0,.72),transparent);color:#fff;'
  +   'opacity:1;transform:none;transition:opacity .28s ease,transform .28s ease}'
  + '.xv-fsbar-t{flex:1 1 auto;min-width:0;font-size:13.5px;font-weight:600;letter-spacing:.01em;'
  +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.xv-fsbar-x{flex:0 0 auto;width:32px;height:32px;padding:0;border:0;border-radius:50%;'
  +   'background:rgba(255,255,255,.14);color:#fff;cursor:pointer;display:inline-flex;align-items:center;'
  +   'justify-content:center;transition:background .2s,transform .2s}'
  + '.xv-fsbar-x:hover{background:rgba(255,255,255,.28)}'
  + '.xv-fsbar-x:active{transform:scale(.9)}'
  + '.xv-fsbar-x svg{width:15px;height:15px;display:block}'
    /* 进全屏时顶部栏淡入（不加 fill 模式，否则会盖住 .hide-ui 的 opacity:0） */
  + '@keyframes xvFsIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}'

  + '.xv-card:fullscreen{display:flex;flex-direction:column;width:100%;height:100%;margin:0;'
  +   'border-radius:0;background:#000;animation:none}'
  + '.xv-card:fullscreen .xv-shell{display:flex;flex-direction:column;flex:1 1 auto;border:0;'
  +   'border-radius:0;background:#000;box-shadow:none}'
  + '.xv-card:fullscreen .xv-head{display:none}'
  + '.xv-card:fullscreen .xv-fsbar{display:flex;animation:xvFsIn .32s cubic-bezier(.22,1,.36,1)}'
  + '.xv-card:fullscreen .xv-stage{flex:1 1 auto;aspect-ratio:auto;max-height:none;border:0}'
  + '.xv-card:fullscreen .xv-bar{position:absolute;left:0;right:0;bottom:0;z-index:5;gap:6px;'
  +   'background:linear-gradient(to top,rgba(0,0,0,.78) 30%,transparent);padding:34px 18px 14px}'
  + '.xv-card:fullscreen .xv-btn{width:38px;height:38px;color:#fff;opacity:.92}'
  + '.xv-card:fullscreen .xv-btn svg{width:20px;height:20px}'
  + '.xv-card:fullscreen .xv-play svg{width:22px;height:22px}'
  + '.xv-card:fullscreen .xv-btn:hover{background:rgba(255,255,255,.18);opacity:1}'
  + '.xv-card:fullscreen .xv-times{font-size:12.5px;color:rgba(255,255,255,.72)}'
  + '.xv-card:fullscreen .xv-cur{color:#fff}'
  + '.xv-card:fullscreen .xv-prog{padding:9px 0}'
  + '.xv-card:fullscreen .xv-track,.xv-card:fullscreen .xv-volbar{height:5px;background:rgba(255,255,255,.24)}'
  + '.xv-card:fullscreen .xv-prog:hover .xv-track,.xv-card:fullscreen.dragging .xv-track{height:7px}'
  + '.xv-card:fullscreen .xv-fill,.xv-card:fullscreen .xv-volfill{background:#fff}'
  + '.xv-card:fullscreen .xv-buf{background:rgba(255,255,255,.3)}'
  + '.xv-card:fullscreen .xv-menu{border-color:rgba(255,255,255,.12)}'
  + '.xv-card:fullscreen.playing.hide-ui .xv-bar{opacity:0;transform:translateY(10px);pointer-events:none}'
  + '.xv-card:fullscreen.playing.hide-ui .xv-fsbar{opacity:0;transform:translateY(-10px)}'
  + '.xv-card:fullscreen.playing.hide-ui .xv-stage{cursor:none}'
  + '.xv-card:-webkit-full-screen{display:flex;flex-direction:column;width:100%;height:100%;margin:0;'
  +   'border-radius:0;background:#000;animation:none}'
  + '.xv-card:-webkit-full-screen .xv-shell{display:flex;flex-direction:column;flex:1 1 auto;border:0;'
  +   'border-radius:0;background:#000;box-shadow:none}'
  + '.xv-card:-webkit-full-screen .xv-head{display:none}'
  + '.xv-card:-webkit-full-screen .xv-fsbar{display:flex;animation:xvFsIn .32s cubic-bezier(.22,1,.36,1)}'
  + '.xv-card:-webkit-full-screen .xv-stage{flex:1 1 auto;aspect-ratio:auto;max-height:none;border:0}'
  + '.xv-card:-webkit-full-screen .xv-bar{position:absolute;left:0;right:0;bottom:0;z-index:5;gap:6px;'
  +   'background:linear-gradient(to top,rgba(0,0,0,.78) 30%,transparent);padding:34px 18px 14px}'
  + '.xv-card:-webkit-full-screen .xv-btn{width:38px;height:38px;color:#fff;opacity:.92}'
  + '.xv-card:-webkit-full-screen .xv-btn svg{width:20px;height:20px}'
  + '.xv-card:-webkit-full-screen .xv-play svg{width:22px;height:22px}'
  + '.xv-card:-webkit-full-screen .xv-btn:hover{background:rgba(255,255,255,.18);opacity:1}'
  + '.xv-card:-webkit-full-screen .xv-times{font-size:12.5px;color:rgba(255,255,255,.72)}'
  + '.xv-card:-webkit-full-screen .xv-cur{color:#fff}'
  + '.xv-card:-webkit-full-screen .xv-prog{padding:9px 0}'
  + '.xv-card:-webkit-full-screen .xv-track,.xv-card:-webkit-full-screen .xv-volbar{height:5px;background:rgba(255,255,255,.24)}'
  + '.xv-card:-webkit-full-screen .xv-prog:hover .xv-track,.xv-card:-webkit-full-screen.dragging .xv-track{height:7px}'
  + '.xv-card:-webkit-full-screen .xv-fill,.xv-card:-webkit-full-screen .xv-volfill{background:#fff}'
  + '.xv-card:-webkit-full-screen .xv-buf{background:rgba(255,255,255,.3)}'
  + '.xv-card:-webkit-full-screen.playing.hide-ui .xv-bar{opacity:0;transform:translateY(10px);pointer-events:none}'
  + '.xv-card:-webkit-full-screen.playing.hide-ui .xv-fsbar{opacity:0;transform:translateY(-10px)}'
  + '.xv-card:-webkit-full-screen.playing.hide-ui .xv-stage{cursor:none}'

    /* ---- 手机：控制条分两排（上排时间 + 进度条，下排按钮）—— 一排挤不下，B 站手机版也是两排 ---- */
  + '@media(max-width:520px){'
  +   '.xv-head{gap:8px;padding:9px 11px 8px}'
  +   '.xv-bar{flex-wrap:wrap;gap:7px 5px;padding:8px 10px 9px}'
  +   '.xv-times{order:1;font-size:10.5px}'
  +   '.xv-prog{order:2;padding:8px 0}'
  +   '.xv-brk{display:block;order:3;flex:0 0 100%;height:0}'   /* 满宽占位 → 强制换行，桌面端是 display:none */
  +   '.xv-play{order:4}'
  +   '.xv-vol{order:5}'
  +   '.xv-rate{order:6}'
      /* ★ 第二排两端对齐：左「播放 / 音量 / 倍速」靠左，「发弹幕」撑满中间，右「弹 / 全屏」贴右 */
  +   '.xd-write{order:7;flex:1 1 auto;min-width:0;justify-content:center}'
  +   '.xd-btn{order:8}'
  +   '.xv-pip{order:9;display:none}'           /* 手机上基本用不到画中画，让位给别的按钮 */
  +   '.xv-fs{order:10;margin-left:auto}'       /* 万一没有弹幕按钮（页面没 slug），全屏也顶到右边 */
  +   '.xv-btn{width:28px;height:28px}.xv-btn svg{width:15px;height:15px}'
  +   '.xv-play svg{width:17px;height:17px}'
  +   '.xv-big{width:56px;height:56px}.xv-big svg{width:23px;height:23px}'
  +   '.xv-volbar{display:none}'          /* 手机上音量交给系统按键 */
  +   '.xv-stage{max-height:62vh}'
  +   '.xv-flash.l{left:5%}.xv-flash.r{right:5%}'
  + '}'
  + (REDUCED ? '@media(prefers-reduced-motion:reduce){.xv-card,.xv-card *{animation:none!important;transition:none!important}}' : '');

  if (!document.getElementById('xv-css')) {
    var st = document.createElement('style');
    st.id = 'xv-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ============ 图标（线条是站内那套：stroke-width 2 + 圆头；播放 / 暂停用实心） ============ */
  var ST = ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  var ICON_PLAY  = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
                 + '<path d="M7.6 4.5a1 1 0 0 1 1.52-.85l10.2 7.5a1 1 0 0 1 0 1.7l-10.2 7.5A1 1 0 0 1 7.6 19.5z"/></svg>';
  var ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
                 + '<path d="M7 4.6h3.4v14.8H7zM13.6 4.6H17v14.8h-3.4z"/></svg>';
  var ICON_REP   = '<svg viewBox="0 0 24 24"' + ST + '><path d="M1.5 4.5v5.6h5.6"/>'
                 + '<path d="M3.6 15.6a8.6 8.6 0 1 0 2-9L1.5 10.1"/></svg>';
  var ICON_VOL   = '<svg viewBox="0 0 24 24"' + ST + '><path d="M11 4.8 6.4 8.8H2.6v6.4h3.8l4.6 4z"/>'
                 + '<path d="M15.4 9.2a4.2 4.2 0 0 1 0 5.6"/><path d="M18.6 6a8.4 8.4 0 0 1 0 12"/></svg>';
  var ICON_MUTE  = '<svg viewBox="0 0 24 24"' + ST + '><path d="M11 4.8 6.4 8.8H2.6v6.4h3.8l4.6 4z"/>'
                 + '<path d="M22 9.4l-6.4 5.2"/><path d="M15.6 9.4 22 14.6"/></svg>';
  var ICON_PIP   = '<svg viewBox="0 0 24 24"' + ST + '><rect x="2.6" y="4.2" width="18.8" height="15.6" rx="2.6"/>'
                 + '<rect x="12.2" y="11.2" width="7.4" height="6" rx="1.6" fill="currentColor" stroke="none"/></svg>';
  var ICON_FS    = '<svg viewBox="0 0 24 24"' + ST + '><path d="M8.4 3.4H3.4v5"/><path d="M15.6 3.4h5v5"/>'
                 + '<path d="M15.6 20.6h5v-5"/><path d="M8.4 20.6h-5v-5"/></svg>';
  var ICON_FSX   = '<svg viewBox="0 0 24 24"' + ST + '><path d="M3.4 8.4h5v-5"/><path d="M20.6 8.4h-5v-5"/>'
                 + '<path d="M20.6 15.6h-5v5"/><path d="M3.4 15.6h5v5"/></svg>';
  var ICON_FILM  = '<svg viewBox="0 0 24 24"' + ST + '><rect x="2.6" y="4.6" width="18.8" height="14.8" rx="2.6"/>'
                 + '<path d="M2.6 9.4h18.8M2.6 14.6h18.8M7.6 4.6v14.8M16.4 4.6v14.8"/></svg>';

  /* ============ 小工具 ============ */
  function videoOf(card) { return card.querySelector('video'); }
  function durOf(v) { return (v && isFinite(v.duration) && v.duration > 0) ? v.duration : 0; }
  function srcOf(v) {
    var s = v.getAttribute('src');
    if (!s) { var c = v.querySelector('source'); s = c ? c.getAttribute('src') : ''; }
    return s || '';
  }
  function splitSrc(s) {
    var t = String(s || '').split('#')[0].split('?')[0];
    var name = '';
    try { name = decodeURIComponent(t.split('/').pop() || ''); } catch (e) { name = t.split('/').pop() || ''; }
    var ext = (name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || '';
    return { name: name, ext: ext };
  }
  /* URL 文件名 → 标题：去扩展名、- _ 变空格、剥掉上传器的「时间戳 + 随机串」前缀。
     ★ 只在首段确实像上传器前缀（长度 ≥5 且含数字）时才剥，免得把「Take Kiss Me」首词吃掉。 */
  function titleOf(src) {
    var p = splitSrc(src);
    var n = p.name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    var parts = n.split(' ').filter(Boolean);
    if (parts.length > 1 && /^[a-z0-9]{5,}$/.test(parts[0]) && /[0-9]/.test(parts[0])) {
      while (parts.length > 1 && /^[a-z0-9]{1,10}$/.test(parts[0])) parts.shift();
      n = parts.join(' ');
    }
    if (!n || n.length < 2 || /^\d{6,}$/.test(n)) return '视频片段';
    return n.length > 46 ? (n.slice(0, 44) + '…') : n;
  }
  /* 还没拿到元数据时的副标题：「格式 · 来源域名」（有元数据后会被时长 / 分辨率 / 体积顶掉） */
  function subOf(src) {
    var p = splitSrc(src), host = '';
    try {
      var u = new URL(src, location.href);
      if (u.hostname && u.hostname !== location.hostname) host = u.hostname.replace(/^www\./, '');
    } catch (e) {}
    var parts = [];
    if (p.ext) parts.push(p.ext.toUpperCase());
    if (host) parts.push(host);
    return parts.join(' · ') || '视频';
  }
  function fmtTime(n) {
    if (typeof n !== 'number' || !isFinite(n) || n < 0) return '--:--';
    var s = Math.floor(n), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    function p(v) { return v < 10 ? '0' + v : '' + v; }
    return h ? (h + ':' + p(m) + ':' + p(x)) : (m + ':' + p(x));
  }
  function fmtSize(n) {
    if (!n) return '';
    if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB';
    return Math.max(1, Math.round(n / 1024)) + ' KB';
  }
  /* URL 上的关键词也认一份（`视频: <URL>#title=..` 这种写法发帖时只留在 src 里） */
  function urlDec(s) { try { return decodeURIComponent(String(s).replace(/\+/g, '%20')); } catch (e) { return String(s); } }
  function kwPairs(s) {
    var out = {}, m;
    var re = /(title|sub)\s*[=:]\s*([\s\S]*?)(?=[\s|&]+(?:title|sub)\s*[=:]|$)/gi;
    while ((m = re.exec(String(s))) !== null) {
      var k = m[1].toLowerCase();
      var v = String(m[2] || '').replace(/[\s|&]+$/, '').trim();
      if (v && !out[k]) out[k] = v;
    }
    return out;
  }
  /* 手写信息：优先 data-* 属性，其次 URL 的 hash / query（属性优先，跟音频卡片同一套规矩） */
  function givenOf(v) {
    var g = { title: '', sub: '' };
    var t = v.getAttribute('data-title') || v.getAttribute('title') || '';
    var s = v.getAttribute('data-sub') || '';
    if (v.dataset) { t = v.dataset.xvTitle || t; s = v.dataset.xvSub || s; }
    g.title = String(t || '').trim();
    g.sub = String(s || '').trim();
    if (!g.title || !g.sub) {
      var src = srcOf(v), tail = '', hash = src.indexOf('#'), qm = src.indexOf('?');
      if (hash >= 0) tail += '&' + src.slice(hash + 1);
      if (qm >= 0) tail += '&' + src.slice(qm + 1, (hash > qm) ? hash : src.length);
      if (tail) {
        var p = kwPairs(tail);
        g.title = g.title || urlDec(p.title || '');
        g.sub = g.sub || urlDec(p.sub || '');
      }
    }
    return g;
  }
  function hasBlockChild(el) {
    for (var k = 0; k < el.children.length; k++) {
      if (/^(DIV|P|UL|OL|TABLE|FIGURE|PRE|SECTION|ARTICLE|BLOCKQUOTE|H[1-6])$/.test(el.children[k].tagName)) return true;
    }
    return false;
  }
  /* 只装了这一个 <video> 的 <figure>/<p> 空壳 → 整个替换；否则把卡片插在 video 原位置
     （figure 里还有 figcaption 之类就留给它，卡片插在 video 前面） */
  function hostToReplace(v) {
    var p = v.parentNode;
    if (!p || p.nodeType !== 1) return null;
    if (p.tagName !== 'FIGURE' && p.tagName !== 'P') return null;
    for (var i = 0; i < p.childNodes.length; i++) {
      var n = p.childNodes[i];
      if (n === v) continue;
      if (n.nodeType === 3 && !n.nodeValue.trim()) continue;
      if (n.nodeType === 1 && (n.tagName === 'BR' || n.tagName === 'SOURCE' || n.tagName === 'TRACK')) continue;
      return null;
    }
    return p;
  }
  /* 实况照片的马达（article-live.js 造的）不是普通视频，别去接管 */
  function isLive(v) {
    return !!(v.closest && (v.closest('.lp') || v.classList.contains('lp-vid')));
  }
  /* 文章页的 .article + article-history.js 动态插入的历史预览 .article，都要管 */
  function articles() { return document.querySelectorAll('.article'); }

  /* ============ 卡片骨架（跟音频卡片同一套外壳语言） ============ */
  function rateMenu() {
    var list = [0.5, 0.75, 1, 1.25, 1.5, 2], out = '', i;
    for (i = 0; i < list.length; i++) {
      out += '<button type="button" class="xv-mi' + (list[i] === 1 ? ' on' : '') + '" data-r="' + list[i] + '">'
          +    '<span>' + (list[i] === 1 ? '正常' : list[i] + '×') + '</span><i>✓</i></button>';
    }
    return out;
  }
  function buildCard() {
    var card = document.createElement('span');
    card.className = 'xv-card';
    card.setAttribute('data-xv', '1');
    card.innerHTML =
      '<span class="xv-shell">'
    +   '<span class="xv-head">'
    +     '<span class="xv-badge">' + ICON_FILM + '</span>'
    +     '<span class="xv-meta"><span class="xv-title"></span><span class="xv-sub"></span></span>'
    +   '</span>'
    +   '<span class="xv-stage">'
    +     '<span class="xv-poster"></span>'
    +     '<span class="xv-center"><button type="button" class="xv-big" aria-label="播放">' + ICON_PLAY + '</button></span>'
    +     '<span class="xv-spin"></span>'
    +     '<span class="xv-flash l"></span>'
    +   '</span>'
    +   '<span class="xv-fsbar"><span class="xv-fsbar-t"></span>'
    +     '<button type="button" class="xv-fsbar-x" aria-label="退出全屏">' + ICON_FSX + '</button></span>'
    +   '<span class="xv-bar">'
    +     '<button type="button" class="xv-btn xv-play" aria-label="播放">'
    +       '<span class="xv-ic xv-ic-play">' + ICON_PLAY + '</span>'
    +       '<span class="xv-ic xv-ic-pause">' + ICON_PAUSE + '</span>'
    +       '<span class="xv-ic xv-ic-rep">' + ICON_REP + '</span>'
    +     '</button>'
    +     '<span class="xv-times"><span class="xv-cur">0:00</span>'
    +       '<span class="xv-sl">/</span><span class="xv-dur">--:--</span></span>'
    +     '<span class="xv-prog" role="slider" tabindex="0" aria-label="播放进度"'
    +       ' aria-valuemin="0" aria-valuemax="1000" aria-valuenow="0">'
    +       '<span class="xv-track"><span class="xv-buf"></span>'
    +         '<span class="xv-fill"><i class="xv-thumb"></i></span></span>'
    +       '<span class="xv-tip">0:00</span>'
    +     '</span>'
    +     '<span class="xv-brk"></span>'
    +     '<span class="xv-vol">'
    +       '<button type="button" class="xv-btn xv-volbtn" aria-label="静音">'
    +         '<span class="xv-ic xv-ic-vol">' + ICON_VOL + '</span>'
    +         '<span class="xv-ic xv-ic-mute">' + ICON_MUTE + '</span></button>'
    +       '<span class="xv-volbar" role="slider" tabindex="0" aria-label="音量"'
    +         ' aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">'
    +         '<span class="xv-volfill"></span></span>'
    +     '</span>'
    +     '<span class="xv-rate">'
    +       '<button type="button" class="xv-btn xv-ratebtn" aria-label="播放速度" aria-haspopup="true">1×</button>'
    +       '<span class="xv-menu">' + rateMenu() + '</span>'
    +     '</span>'
    +     '<button type="button" class="xv-btn xv-pip" aria-label="画中画">' + ICON_PIP + '</button>'
    +     '<button type="button" class="xv-btn xv-fs" aria-label="全屏">'
    +       '<span class="xv-ic xv-ic-fs">' + ICON_FS + '</span>'
    +       '<span class="xv-ic xv-ic-fsx">' + ICON_FSX + '</span></button>'
    +   '</span>'
    + '</span>';
    return card;
  }

  /* ============ 状态 / 绘制 ============ */
  function setRatio(card, r) {
    var f = card.querySelector('.xv-fill'), p = card.querySelector('.xv-prog');
    if (!isFinite(r) || r < 0) r = 0; else if (r > 1) r = 1;
    if (f) f.style.width = (r * 100).toFixed(3) + '%';
    if (p) p.setAttribute('aria-valuenow', Math.round(r * 1000));
  }
  function paintTimes(card, v, force) {
    var t = (typeof force === 'number') ? force : (v.currentTime || 0);
    card.querySelector('.xv-cur').textContent = fmtTime(t);
    var d = durOf(v);
    card.querySelector('.xv-dur').textContent = d ? fmtTime(d) : '--:--';
  }
  function paintBuf(card, v) {
    var d = durOf(v); if (!d) return;
    var b = v.buffered, end = 0;
    for (var i = 0; i < b.length; i++) if (b.end(i) > end) end = b.end(i);
    card.querySelector('.xv-buf').style.width = Math.min(100, end / d * 100).toFixed(3) + '%';
  }
  function subPaint(card, v) {
    var g = card.__xvGiven || {}, parts = [];
    if (g.sub) parts.push(g.sub);
    var d = durOf(v);
    if (d) parts.push(fmtTime(d));
    if (v.videoWidth && v.videoHeight) parts.push(v.videoWidth + '×' + v.videoHeight);
    if (card.__xvLen) parts.push(fmtSize(card.__xvLen));
    if (!parts.length) parts.push(subOf(card.__xvSrc || ''));
    card.querySelector('.xv-sub').textContent = parts.join(' · ');
  }
  function draw(card, v) {
    var d = durOf(v);
    if (d && !card.classList.contains('dragging')) {
      setRatio(card, (v.currentTime || 0) / d);
      paintTimes(card, v);
    }
    paintBuf(card, v);
  }
  /* rAF 只在「正在播 / 拖动」时跑，暂停就自己停掉（进度条才不会一格一格跳） */
  function pump(card, v) {
    if (card.__xvRaf || !card.parentNode) return;
    card.__xvRaf = requestAnimationFrame(function () {
      card.__xvRaf = 0;
      if (!card.parentNode) return;
      draw(card, v);
      if (!v.paused && !v.ended) pump(card, v);
    });
  }
  /* 控制条显隐（B 站那套）：
     · 非全屏 → 常驻，不自动收（控制条在视频下面，收掉只会留一条空白）
     · 全屏 → 鼠标不动 2.6 秒，控制条 + 顶部标题栏 + 鼠标指针一起收走；动一下就回来
     · 暂停 / 拖动进度 / 菜单展开 / 正在发弹幕 / 触屏 / 键盘操作中 → 一律不收
     ★ 别在这里看 `card.__xvFocus`：点过「全屏」按钮后焦点会一直留在那个按钮上，
       一旦把它当成「不该收」的条件，全屏里控制条就**永远**收不掉了（老 bug）。 */
  function uiShow(card, autoHide) {
    card.classList.remove('hide-ui');
    clearTimeout(card.__xvUiT);
    if (!autoHide || TOUCH || !card.classList.contains('playing') || !fsOn(card)) return;
    if (card.classList.contains('dragging') || card.__xvKb) return;
    if (card.querySelector('.xv-rate.open, .xd-input.on')) return;
    card.__xvUiT = setTimeout(function () { card.classList.add('hide-ui'); }, 2600);
  }
  function flash(card, txt, side) {
    var f = card.querySelector('.xv-flash');
    if (!f) return;
    f.textContent = txt;
    f.className = 'xv-flash ' + (side === 'r' ? 'r' : 'l');
    void f.offsetWidth;
    f.classList.add('on');
    clearTimeout(card.__xvFlashT);
    card.__xvFlashT = setTimeout(function () { f.classList.remove('on'); }, 620);
  }
  function failCard(card, msg) {
    card.classList.add('error');
    card.classList.remove('loading', 'playing');
    var s = card.querySelector('.xv-sub');
    if (s) s.textContent = msg || '这个视频现在打不开';
  }
  function togglePlay(card, v) {
    if (card.classList.contains('error')) {          /* 出错之后再点一下 = 重试 */
      card.classList.remove('error');
      card.classList.add('loading');
      try {
        v.load();
        var p0 = v.play();
        if (p0 && p0.catch) p0.catch(function () {});
      } catch (e) {}
      return;
    }
    onVisible(card);                                 /* 万一还没进过视口（极端情况）先把它拉起来 */
    if (v.ended) { try { v.currentTime = 0; } catch (e) {} }
    if (v.paused) {
      var p = v.play();
      if (p && p.catch) p.catch(function () { failCard(card, '浏览器没能播放这个视频（链接失效或格式不支持）'); });
    } else {
      v.pause();
    }
    uiShow(card, true);
  }
  function seekBy(card, v, sec) {
    var d = durOf(v); if (!d) return;
    try { v.currentTime = Math.max(0, Math.min(d, (v.currentTime || 0) + sec)); } catch (e) {}
    flash(card, sec < 0 ? ('« ' + Math.abs(sec) + ' 秒') : (Math.abs(sec) + ' 秒 »'), sec < 0 ? 'l' : 'r');
    draw(card, v);
  }
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  /* 这张卡片现在是不是全屏（全屏的是卡片本身，控制条才留得住） */
  function fsOn(card) {
    var el = fsEl();
    return !!(el && (el === card || (el.contains && el.contains(card))));
  }
  /* 控制条实测高度 → 卡片上的 `--xv-barh`
     ★ 全屏时控制条是**浮在画面上**的，弹幕发送条 / 提示气泡得贴着它往上让。
       手机端控制条还是**两排**（`.xv-brk` 强制换行那个），比一排高一大截 ——
       以前在 article-danmaku.js 里写死 `bottom:74px`，手机上发送条就压住了「时间 / 进度」那一排。
       所以这里统一实测：全屏记真实高度，非全屏记 0（那时控制条在视频下面，不占画面）。 */
  function measureBar(card) {
    var b = card.querySelector('.xv-bar');
    if (!b) return;
    var h = fsOn(card) ? Math.round(b.offsetHeight || 0) : 0;
    if (card.__xvBarh === h) return;
    card.__xvBarh = h;
    card.style.setProperty('--xv-barh', h + 'px');
  }
  function fullscreen(card) {
    var el = fsEl();
    if (el) {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }
    if (card.requestFullscreen) { var p = card.requestFullscreen(); if (p && p.catch) p.catch(function () {}); }
    else if (card.webkitRequestFullscreen) card.webkitRequestFullscreen();
    else {                                           /* iOS Safari：只能整块视频全屏 */
      var v = videoOf(card);
      if (v && v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    }
    uiShow(card, false);
  }
  function syncFs(card) {
    if (!card.parentNode) return;
    var on = fsOn(card);
    card.classList.toggle('fs', on);
    /* 进全屏 → 立刻开始「鼠标不动就收起」的计时；退出全屏 → 控制条常驻 */
    uiShow(card, on);
    /* 控制条高度跟着全屏一起变（手机上全屏那排按钮更大 / 两排）→ 重新量给弹幕发送条让位 */
    measureBar(card);
    requestAnimationFrame(function () { measureBar(card); });   /* 等一帧：全屏样式刚落地，高度这时才准 */
  }

  /* ============ 音量 / 倍速（按人记在 localStorage，跟音频卡片一个思路） ============ */
  var VOL_KEY = 'xv-vol', RATE_KEY = 'xv-rate';
  function volLoad() {
    try { var s = parseFloat(localStorage.getItem(VOL_KEY)); return (isFinite(s) && s >= 0 && s <= 1) ? s : 1; }
    catch (e) { return 1; }
  }
  function volPaint(card, v) {
    var muted = !!(v.muted || !v.volume);
    card.classList.toggle('muted', muted);
    var bar = card.querySelector('.xv-volbar'), btn = card.querySelector('.xv-volbtn');
    if (bar) bar.setAttribute('aria-valuenow', Math.round((muted ? 0 : v.volume) * 100));
    card.querySelector('.xv-volfill').style.width = ((muted ? 0 : v.volume) * 100).toFixed(1) + '%';
    if (btn) {
      btn.setAttribute('aria-label', muted ? '取消静音' : '静音');
      btn.classList.toggle('on', muted);
    }
  }
  function muteToggle(card, v) {
    var muted = !(v.muted || !v.volume);
    try {
      v.muted = muted;
      if (!muted && !v.volume) v.volume = volLoad() || 0.6;
    } catch (e) {}
    try { localStorage.setItem(VOL_KEY, String(v.volume)); } catch (e) {}
    volPaint(card, v);
    flash(card, muted ? '静音' : (Math.round(v.volume * 100) + '%'), muted ? 'l' : 'r');
  }
  function volBy(card, v, delta) {
    var nv = Math.max(0, Math.min(1, (v.muted ? 0 : v.volume) + delta));
    try { v.muted = false; v.volume = nv; } catch (e) {}
    try { localStorage.setItem(VOL_KEY, String(nv)); } catch (e) {}
    volPaint(card, v);
    flash(card, Math.round(nv * 100) + '%', nv > 0 ? 'r' : 'l');
  }
  function rateLoad() {
    try { var s = parseFloat(localStorage.getItem(RATE_KEY)); return (s > 0 && s <= 4) ? s : 1; }
    catch (e) { return 1; }
  }
  function ratePaint(card, r) {
    var btn = card.querySelector('.xv-ratebtn');
    if (btn) {
      btn.textContent = (r === 1 ? '1×' : r + '×');
      btn.classList.toggle('on', r !== 1);
    }
    var items = card.querySelectorAll('.xv-mi');
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('on', parseFloat(items[i].getAttribute('data-r')) === r);
  }
  function rateSet(card, v, r) {
    try { v.playbackRate = r; } catch (e) {}
    try { localStorage.setItem(RATE_KEY, String(r)); } catch (e) {}
    ratePaint(card, r);
  }

  /* ============ 事件绑定 ============ */
  function stateSync(card, v) {
    card.classList.toggle('playing', !v.paused && !v.ended);
    card.classList.toggle('ended', !!v.ended);
    card.classList.toggle('started', (v.currentTime || 0) > 0.05);
  }
  function bindState(card, v) {
    if (card.__xvS) return;
    card.__xvS = true;

    v.addEventListener('play', function () {
      card.classList.remove('ended');
      card.classList.add('playing');
      pump(card, v);
      uiShow(card, true);
    });
    v.addEventListener('playing', function () {
      card.classList.remove('loading');
      card.classList.add('playing');
      pump(card, v);
    });
    v.addEventListener('pause', function () {
      card.classList.remove('playing');   /* ★ 不摘掉的话：暂停了还显示暂停图标、大播放键也不回来 */
      uiShow(card, false);                /* 暂停时控制条一律留在画面上 */
      pump(card, v);
    });
    v.addEventListener('ended', function () {
      card.classList.remove('playing');
      card.classList.add('ended');
      uiShow(card, false);
    });
    /* 缓冲 / 找帧才转加载环（转完就摘掉，别变成常驻动画） */
    v.addEventListener('waiting', function () { card.classList.add('loading'); });
    v.addEventListener('stalled', function () { card.classList.add('loading'); });
    v.addEventListener('canplay', function () { card.classList.remove('loading'); });
    v.addEventListener('seeked', function () { card.classList.remove('loading'); draw(card, v); });
    v.addEventListener('timeupdate', function () {
      if (v.currentTime > 0.05) card.classList.add('started');
      draw(card, v);                  /* 后台标签页里 rAF 会被限流，靠它兜底 */
    });
    v.addEventListener('progress', function () { paintBuf(card, v); });
    v.addEventListener('durationchange', function () { paintTimes(card, v); subPaint(card, v); });
    v.addEventListener('loadedmetadata', function () {
      card.classList.remove('loading');
      var w = v.videoWidth, h = v.videoHeight;
      if (w && h) card.style.setProperty('--xv-ar', w + ' / ' + h);   /* 竖屏视频别硬压成 16/9 */
      if (v.currentTime > 0.05) card.classList.add('started');
      paintTimes(card, v);
      subPaint(card, v);
    });
    v.addEventListener('volumechange', function () { volPaint(card, v); });
    v.addEventListener('ratechange', function () { ratePaint(card, v.playbackRate); });
    v.addEventListener('error', function () { failCard(card, '这个视频加载失败了（链接失效或格式不支持）'); });

    card.addEventListener('focusin', function () { card.__xvFocus = true; uiShow(card, false); });
    card.addEventListener('focusout', function () { card.__xvFocus = false; uiShow(card, true); });
    card.addEventListener('pointermove', function () { uiShow(card, true); });
    card.addEventListener('pointerleave', function () { uiShow(card, true); });
    document.addEventListener('fullscreenchange', function () { syncFs(card); });
    document.addEventListener('webkitfullscreenchange', function () { syncFs(card); });
    /* 窗口尺寸变了 → 控制条可能在「一排 / 两排」之间切换（520px 断点），高度要重新量 */
    window.addEventListener('resize', function () { measureBar(card); });
    measureBar(card);
  }

  /* ---- 舞台：单击播放 / 暂停（等 200~280ms，跟双击区分开）、双击 = 全屏（手机上是 ±10 秒） ---- */
  function bindStage(card, v) {
    if (card.__xvSt) return;
    card.__xvSt = true;
    var stage = card.querySelector('.xv-stage');
    var lastTap = 0, lastX = 0, tapT = 0, touchMode = false;

    stage.addEventListener('pointerdown', function (e) { touchMode = (e.pointerType === 'touch'); }, { passive: true });
    stage.addEventListener('click', function (e) {
      var t = e.target;
      /* 按钮、弹幕输入条、输入框里的点击都不算「点舞台」*/
      if (t && t.closest && t.closest('button, input, textarea, .xd-input')) return;
      var now = Date.now(), rect = stage.getBoundingClientRect();
      var zone = rect.width ? (e.clientX - rect.left) / rect.width : 0.5;
      if (now - lastTap < 320 && Math.abs(e.clientX - lastX) < 80) {
        clearTimeout(tapT); tapT = 0; lastTap = 0;
        if (touchMode) seekBy(card, v, zone < 0.4 ? -10 : 10);      /* 手机：双击左右 = ±10 秒 */
        else if (fsOn(card)) togglePlay(card, v);                   /* 全屏里双击 = 播放/暂停（B 站行为） */
        else fullscreen(card);                                      /* 非全屏双击 = 进全屏 */
        return;
      }
      lastTap = now; lastX = e.clientX;
      tapT = setTimeout(function () { tapT = 0; togglePlay(card, v); }, touchMode ? 280 : 210);
    });
  }

  function bindBar(card, v) {
    if (card.__xvB) return;
    card.__xvB = true;
    var prog = card.querySelector('.xv-prog'), tip = card.querySelector('.xv-tip');

    /* 播放 / 暂停：底栏那颗 + 舞台上那颗 */
    card.querySelector('.xv-play').addEventListener('click', function () { togglePlay(card, v); });
    card.querySelector('.xv-big').addEventListener('click', function (e) {
      e.stopPropagation();
      togglePlay(card, v);
    });

    /* ---- 进度条：点一下直接跳，拖动以手指位置为准（跟音频卡片同一套写法） ---- */
    var dragging = false, dragRatio = 0, dragSec = 0;
    function ratioAt(clientX) {
      var r = prog.getBoundingClientRect();
      return r.width ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0;
    }
    function preview(clientX) {
      var r = ratioAt(clientX), d = durOf(v);
      dragRatio = r; dragSec = r * d;
      tip.textContent = fmtTime(dragSec);
      tip.style.left = (r * 100).toFixed(2) + '%';
      setRatio(card, r);
      paintTimes(card, v, dragSec);
    }
    function onMove(e) { if (dragging) preview(e.clientX); }
    function endDrag() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', commit);
      window.removeEventListener('pointercancel', commit);
    }
    function commit() {
      if (!dragging) return;
      dragging = false;
      card.classList.remove('dragging');
      endDrag();
      var d = durOf(v);
      if (d) {
        /* ★ 抬手时以 dragRatio 提交，不要回头去读 style.width（读到的可能是被 rAF 覆盖过的旧值） */
        try { v.currentTime = Math.max(0, Math.min(d, dragRatio * d)); } catch (e) {}
        setRatio(card, dragRatio);
        paintTimes(card, v, dragSec);
      }
      draw(card, v);
      uiShow(card, true);
    }
    prog.addEventListener('pointerdown', function (e) {
      if (card.classList.contains('error') || !durOf(v)) return;
      e.preventDefault();
      dragging = true;
      card.classList.add('dragging');
      uiShow(card, false);
      preview(e.clientX);
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerup', commit);
      window.addEventListener('pointercancel', commit);
    });
    prog.addEventListener('keydown', function (e) {
      var d = durOf(v);
      if (!d) return;
      var step = e.shiftKey ? 30 : 5;
      var t = v.currentTime || 0;
      if (e.key === 'ArrowRight') { e.preventDefault(); v.currentTime = Math.min(d, t + step); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); v.currentTime = Math.max(0, t - step); }
      else if (e.key === 'Home') { e.preventDefault(); v.currentTime = 0; }
      else if (e.key === 'End') { e.preventDefault(); v.currentTime = d; }
      else if (e.key === ' ' || e.key === 'Enter' || e.key === 'Spacebar') { e.preventDefault(); togglePlay(card, v); }
      else return;
      draw(card, v);
    });

    /* ---- 音量：点按钮 = 静音开关；悬停展开的滑条可以拖 ---- */
    var vbar = card.querySelector('.xv-volbar');
    var volWrap = card.querySelector('.xv-vol');
    card.querySelector('.xv-volbtn').addEventListener('click', function () { muteToggle(card, v); });
    function volAt(clientX) {
      var r = vbar.getBoundingClientRect();
      return r.width ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0;
    }
    var vDrag = false;
    function vMove(e) {
      if (!vDrag) return;
      var x = volAt(e.clientX);
      try { v.muted = false; v.volume = x; } catch (err) {}
      try { localStorage.setItem(VOL_KEY, String(x)); } catch (err) {}
      volPaint(card, v);
    }
    function vEnd() {
      vDrag = false;
      volWrap.classList.remove('on-drag');       /* 拖动中滑条固定展开，别因为指针偏了就塌回去 */
      window.removeEventListener('pointermove', vMove);
      window.removeEventListener('pointerup', vEnd);
      window.removeEventListener('pointercancel', vEnd);
    }
    vbar.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      vDrag = true;
      volWrap.classList.add('on-drag');
      vMove(e);
      window.addEventListener('pointermove', vMove, { passive: true });
      window.addEventListener('pointerup', vEnd);
      window.addEventListener('pointercancel', vEnd);
    });
    vbar.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); volBy(card, v, .1); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); volBy(card, v, -.1); }
      else if (e.key === 'Home') { e.preventDefault(); volBy(card, v, -1); }
      else if (e.key === 'End') { e.preventDefault(); volBy(card, v, 1); }
    });

    /* ---- 倍速菜单 ---- */
    var rateWrap = card.querySelector('.xv-rate');
    var rateBtn = card.querySelector('.xv-ratebtn');
    rateBtn.addEventListener('click', function (e) {
      e.stopPropagation();                                  /* 别让下面那个全局关闭立刻把它关掉 */
      var open = rateWrap.classList.toggle('open');
      rateBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) uiShow(card, false);
    });
    rateWrap.querySelector('.xv-menu').addEventListener('click', function (e) {
      e.stopPropagation();
      var mi = e.target && e.target.closest ? e.target.closest('.xv-mi') : null;
      if (!mi) return;
      var r = parseFloat(mi.getAttribute('data-r')) || 1;
      rateSet(card, v, r);
      rateWrap.classList.remove('open');
      rateBtn.setAttribute('aria-expanded', 'false');
      flash(card, r === 1 ? '原速' : (r + '×'), 'r');
      uiShow(card, true);
    });
    document.addEventListener('click', function () {
      if (!rateWrap.classList.contains('open')) return;
      rateWrap.classList.remove('open');
      rateBtn.setAttribute('aria-expanded', 'false');
    });

    /* ---- 画中画（不支持就把按钮灰掉） ---- */
    var pip = card.querySelector('.xv-pip');
    if (!document.pictureInPictureEnabled || typeof v.requestPictureInPicture !== 'function') pip.disabled = true;
    pip.addEventListener('click', function () {
      try {
        if (document.pictureInPictureElement) { document.exitPictureInPicture(); return; }
        var p = v.requestPictureInPicture();
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    });

    /* ---- 全屏（整张卡片全屏，控制条才不会丢） ---- */
    card.querySelector('.xv-fs').addEventListener('click', function () { fullscreen(card); });
    card.querySelector('.xv-fsbar-x').addEventListener('click', function () { fullscreen(card); });  /* 全屏顶部那颗「退出」 */
  }

  /* ---- 卡片自己收键盘：空格 / k 播放暂停，← → 5 秒（Shift 30 秒），↑ ↓ 音量，m 静音，f 全屏 ---- */
  function bindKeys(card, v) {
    if (card.__xvK) return;
    card.__xvK = true;
    card.setAttribute('tabindex', '-1');       /* 点一下就能聚焦，键位只在「焦点在卡片里」时生效 */
    card.addEventListener('pointerdown', function () {
      card.__xvKb = false;                     /* 用鼠标了 → 全屏时该收就收 */
      try { card.focus({ preventScroll: true }); } catch (e) { try { card.focus(); } catch (e2) {} }
    });
    card.addEventListener('keydown', function (e) {
      var t = e.target;
      /* 输入框（弹幕输入 / 其它）里敲键不算播放器快捷键 */
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      /* 进度条 / 音量条 / 倍速菜单 / 弹幕相关控件有自己的键位，别重复处理 */
      if (t && t !== card && t.closest && t.closest('.xv-prog, .xv-volbar, .xv-menu, .xd-input, .xd-set')) return;
      card.__xvKb = true;                      /* 键盘操作中 → 全屏也不自动收控制条 */
      var k = e.key, d = durOf(v);
      if (k === ' ' || k === 'Spacebar' || k === 'k' || k === 'K') { e.preventDefault(); togglePlay(card, v); }
      else if ((k === 'ArrowRight' || k === 'ArrowLeft') && d) {
        e.preventDefault();
        var step = (e.shiftKey ? 30 : 5) * (k === 'ArrowRight' ? 1 : -1);
        seekBy(card, v, step);
      } else if (k === 'ArrowUp') { e.preventDefault(); volBy(card, v, .1); }
      else if (k === 'ArrowDown') { e.preventDefault(); volBy(card, v, -.1); }
      else if (k === 'm' || k === 'M') { e.preventDefault(); muteToggle(card, v); }
      else if (k === 'f' || k === 'F') { e.preventDefault(); fullscreen(card); }
    });
  }

  /* ============ 初始化（幂等：read-mode 重写 innerHTML 之后会被再次调用） ============ */
  function initCard(card) {
    if (card.__xvInit) return;
    var v = videoOf(card);
    if (!v) return;
    card.__xvInit = true;

    /* 原生控件一律摘掉，换成下面这套自研控制条 */
    v.removeAttribute('controls');
    v.removeAttribute('style');
    v.removeAttribute('width');
    v.removeAttribute('height');
    if (v.className.indexOf('xv-video') < 0) v.className = (v.className ? v.className + ' ' : '') + 'xv-video';
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    if (!v.getAttribute('preload')) v.setAttribute('preload', 'none');   /* 进视口才换成 metadata */

    var src = srcOf(v);
    card.__xvSrc = src;
    card.__xvGiven = givenOf(v);
    var title = card.__xvGiven.title || titleOf(src);
    card.querySelector('.xv-title').textContent = title;
    card.querySelector('.xv-fsbar-t').textContent = title;   /* 全屏顶部那一条标题 */
    subPaint(card, v);

    if (!v.__xvVolSet) {                            /* 上次调过的音量跟着人走 */
      v.__xvVolSet = 1;
      try { v.volume = volLoad(); } catch (e) {}
    }
    if (!v.__xvRateSet) {
      v.__xvRateSet = 1;
      try { v.playbackRate = rateLoad(); } catch (e) {}
    }
    ratePaint(card, (isFinite(v.playbackRate) && v.playbackRate > 0) ? v.playbackRate : 1);
    volPaint(card, v);

    bindStage(card, v);
    bindBar(card, v);
    bindKeys(card, v);
    bindState(card, v);
    stateSync(card, v);
    paintTimes(card, v);
    watchSee(card);          /* 进视口才拉元数据 / 首帧封面 / 体积 */
  }

  function wrapVideo(v) {
    var card = buildCard();
    var host = hostToReplace(v);
    /* ★ MV 标记要跟着走：`<figure data-mv="1">` 会被这层替换掉，
       不把它搬到新卡片上，article-audio.js 的 closest('[data-mv]') 就找不到这首歌的 MV 了 */
    var mv = (host && host.getAttribute && host.getAttribute('data-mv')) || v.getAttribute('data-mv');
    if (mv) card.setAttribute('data-mv', mv);
    if (host && host.parentNode) host.parentNode.replaceChild(card, host);
    else if (v.parentNode) v.parentNode.insertBefore(card, v);
    else return null;
    card.querySelector('.xv-stage').appendChild(v);   /* video 搬进舞台（z-index 排在封面下面） */
    initCard(card);
    return card;
  }

  /* ============ 首帧封面 + 取色（进视口才算；探针 video 带 CORS） ============
     ★ 跨域视频没带 CORS 头时，探针会直接加载失败 → 退回「让 <video> 自己显示首帧」，不取色。 */
  var POSTER = {}, WAIT = {}, LENS = {};
  function probeFrame(url, cb) {
    var tv = document.createElement('video');
    tv.preload = 'metadata';
    tv.muted = true;
    tv.crossOrigin = 'anonymous';
    tv.setAttribute('playsinline', '');
    var done = false;
    var timer = setTimeout(function () { stop(); cb(null); }, 15000);

    function stop() { try { tv.removeAttribute('src'); tv.load(); } catch (e) {} }
    function grab() {
      if (done) return;
      done = true; clearTimeout(timer);
      var out = null;
      try {
        var w = tv.videoWidth, h = tv.videoHeight;
        if (w > 0 && h > 0) {
          var scale = Math.min(1, 720 / w);
          var c = document.createElement('canvas');
          c.width = Math.max(2, Math.round(w * scale));
          c.height = Math.max(2, Math.round(h * scale));
          c.getContext('2d').drawImage(tv, 0, 0, c.width, c.height);
          out = { data: c.toDataURL('image/jpeg', .74), tint: tintOf(c) };   /* 没 CORS 头 → 这里抛 */
        }
      } catch (e) { out = null; }
      stop();
      cb(out);
    }
    tv.addEventListener('loadedmetadata', function () {
      var d = tv.duration;
      try { tv.currentTime = (isFinite(d) && d > 1) ? Math.min(0.35, d / 2) : 0; } catch (e) {}
      setTimeout(grab, 1200);          /* 兜底：万一 seek 不触发事件，也别一直干等 */
    });
    tv.addEventListener('loadeddata', grab);
    tv.addEventListener('seeked', grab);
    tv.addEventListener('error', function () {
      if (done) return;
      done = true; clearTimeout(timer); stop(); cb(null);
    });
    tv.src = url;
  }
  function tintOf(canvas) {
    try {
      var n = 16, c = document.createElement('canvas');
      c.width = c.height = n;
      var g = c.getContext('2d');
      g.drawImage(canvas, 0, 0, n, n);
      var d = g.getImageData(0, 0, n, n).data, r = 0, gg = 0, b = 0, m = 0, i;
      for (i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        if (Math.min(d[i], d[i + 1], d[i + 2]) > 235) continue;   /* 近白不算 */
        if (Math.max(d[i], d[i + 1], d[i + 2]) < 26) continue;    /* 近黑不算 */
        r += d[i]; gg += d[i + 1]; b += d[i + 2]; m++;
      }
      if (m < 12) return '';
      r = Math.round(r / m); gg = Math.round(gg / m); b = Math.round(b / m);
      /* ★ 低饱和：先往「灰度（亮度）」拉 45% 再提亮 —— 直接用封面色会太艳、塑料感重 */
      var lum = r * .299 + gg * .587 + b * .114, mix = .45;
      var des = function (x) { return Math.round(x * (1 - mix) + lum * mix); };
      var lift = function (x) { return Math.round(x * .62 + 255 * .38); };  /* 提亮，浅色 / 暗色都看得清 */
      return lift(des(r)) + ',' + lift(des(gg)) + ',' + lift(des(b));
    } catch (e) { return ''; }
  }
  function showPoster(card, url, tint) {
    if (!card.parentNode) return;
    card.querySelector('.xv-poster').style.backgroundImage = 'url("' + String(url).replace(/"/g, '%22') + '")';
    card.classList.add('has-poster');
    if (tint) card.style.setProperty('--xv-tint', tint);
  }
  function posterFor(card, v, src) {
    if (card.__xvPoster) return;
    card.__xvPoster = true;
    var own = v.getAttribute('poster');
    if (own) { showPoster(card, own, ''); return; }
    var hit = POSTER[src];
    if (hit === 'fail') return;
    if (hit) { showPoster(card, hit.data, hit.tint); return; }
    if (WAIT[src]) { WAIT[src].push(card); return; }      /* 同一支视频被重建过：只探一次 */
    WAIT[src] = [card];
    probeFrame(src, function (res) {
      POSTER[src] = res || 'fail';
      var list = WAIT[src] || [];
      delete WAIT[src];
      if (!res) return;
      for (var i = 0; i < list.length; i++) showPoster(list[i], res.data, res.tint);
    });
  }
  /* 体积：HEAD 一次拿 Content-Length，失败就静默（顶多副标题少一段） */
  function lenOf(src) {
    if (LENS[src] !== undefined) return Promise.resolve(LENS[src]);
    return fetch(src, { method: 'HEAD' }).then(function (r) {
      var n = parseInt(r.headers.get('content-length') || '0', 10) || 0;
      LENS[src] = n; return n;
    }).catch(function () { LENS[src] = 0; return 0; });
  }
  /* 进视口才真去拉：preload=metadata + 首帧封面 + 体积；在这之前一个字节都不花 */
  function onVisible(card) {
    var v = videoOf(card);
    if (!v || !card.__xvInit || card.__xvSeen) return;
    card.__xvSeen = true;
    card.classList.add('loading');                 /* 只有真的开始拉了才转加载环 */
    var src = srcOf(v);
    try { v.setAttribute('preload', 'metadata'); if (!v.readyState) v.load(); } catch (e) {}
    posterFor(card, v, src);
    lenOf(src).then(function (n) {
      if (!n || !card.parentNode) return;
      card.__xvLen = n;
      subPaint(card, v);
    });
  }
  var SEE = ('IntersectionObserver' in window)
    ? new IntersectionObserver(function (ents) {
        for (var i = 0; i < ents.length; i++) {
          if (!ents[i].isIntersecting) continue;
          SEE.unobserve(ents[i].target);
          onVisible(ents[i].target);
        }
      }, { rootMargin: '400px 0px' })
    : null;
  function watchSee(card) {
    if (SEE) { try { SEE.observe(card); return; } catch (e) {} }
    onVisible(card);
  }
  /* ============ 扫描 / 接管 ============ */
  var VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i;
  var VIDEO_LINE_RE = /^(?:v|视频|影片|video)[:：]\s*(\S+)(?:\s+([\s\S]+))?$/i;
  /* `视频: <URL> 标题`（也认 `标题 - 说明` / `标题 | 说明` / `title=.. sub=..`） */
  function tailInfo(t) {
    var out = { title: '', sub: '' };
    var s = String(t || '').trim();
    if (!s) return out;
    var p = kwPairs(s);
    if (p.title || p.sub) { out.title = p.title || ''; out.sub = p.sub || ''; return out; }
    if (s.indexOf('|') >= 0) {
      var a = s.split('|');
      out.title = String(a[0] || '').trim();
      out.sub = String(a[1] || '').trim();
      return out;
    }
    var b = s.split(/\s+[-–—－]\s+/);
    out.title = String(b[0] || '').trim();
    out.sub = String(b[1] || '').trim();
    return out;
  }
  /* 兜底：正文里独立成段的 `视频: <URL>` 纯文本（旧数据 / 还没被 markdown 转过的稿子）也换成卡片 */
  function wrapTextLines(box) {
    var els = box.querySelectorAll('p, div');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest('.xv-card, .xa-card, .lp, .embed, pre, code, .lb, .readable')) continue;
      if (hasBlockChild(el)) continue;
      var t = (el.textContent || '').trim();
      if (!t || t.length > 600) continue;
      var m = t.match(VIDEO_LINE_RE);
      if (!m) continue;
      var url = m[1];
      if (!/^(https?:\/\/|\/)/i.test(url) || !VIDEO_EXT.test(url)) continue;
      var v = document.createElement('video');
      v.setAttribute('src', url);
      v.setAttribute('preload', 'none');
      v.setAttribute('playsinline', '');
      var kw = tailInfo(m[2]);
      if (kw.title) v.setAttribute('data-title', kw.title);
      if (kw.sub) v.setAttribute('data-sub', kw.sub);
      var card = buildCard();
      card.querySelector('.xv-stage').appendChild(v);
      if (el.parentNode) el.parentNode.replaceChild(card, el);
      initCard(card);
    }
  }

  function needsWork() {
    var box = articles(), k, i;
    for (k = 0; k < box.length; k++) {
      var cards = box[k].querySelectorAll('.xv-card');
      for (i = 0; i < cards.length; i++) if (!cards[i].__xvInit) return true;
      var vs = box[k].querySelectorAll('video');
      for (i = 0; i < vs.length; i++) {
        if (vs[i].closest('.xv-card') || vs[i].closest('.lb') || isLive(vs[i])) continue;
        return true;
      }
      var ps = box[k].querySelectorAll('p, div');
      for (i = 0; i < ps.length; i++) {
        if (ps[i].closest('.xv-card, .xa-card, .lp')) continue;
        var t = (ps[i].textContent || '').trim();
        if (t.length < 8 || t.length > 600) continue;
        var m = t.match(VIDEO_LINE_RE);          /* ★ 与 wrapTextLines 用同一套正则，改一边要改另一边 */
        if (m && VIDEO_EXT.test(m[1])) return true;
      }
    }
    return false;
  }
  function scan() {
    var box = articles();
    for (var k = 0; k < box.length; k++) {
      /* ① 已包好的卡片：可能被 read-mode / article-history 重建过 → 重新接管 */
      var cards = box[k].querySelectorAll('.xv-card');
      for (var i = 0; i < cards.length; i++) initCard(cards[i]);
      /* ② 还没包过的 <video>（实况照片那个马达除外） */
      var vs = box[k].querySelectorAll('video');
      for (var j = 0; j < vs.length; j++) {
        var v = vs[j];
        if (v.closest('.xv-card') || v.closest('.lb') || isLive(v)) continue;
        wrapVideo(v);
      }
      /* ③ `视频: <URL>` 纯文本行 */
      wrapTextLines(box[k]);
    }
  }

  /* 一次只播一个：视频起播时把别的视频和音频卡片的音频都按住（评论区语音气泡不受影响） */
  document.addEventListener('play', function (e) {
    var v = e.target;
    if (!v || v.tagName !== 'VIDEO' || !v.closest || !v.closest('.xv-card')) return;
    document.querySelectorAll('.xv-card video, .xa-card audio').forEach(function (o) {
      if (o !== v && !o.paused) { try { o.pause(); } catch (err) {} }
    });
  }, true);

  function boot() {
    scan();
    if (!('MutationObserver' in window)) return;
    var mo = new MutationObserver(function () {
      if (mo.__t) return;
      if (!needsWork()) return;              /* 没活儿就不动 DOM，免得自己触发自己 */
      mo.__t = setTimeout(function () {
        mo.__t = 0;
        try { scan(); } catch (e) {}
      }, 160);
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();
