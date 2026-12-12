/* ===== article-audio.js —— 文章页音频：Apple Music 迷你播放条 =====
   外观：毛玻璃胶囊（底色跟着封面取色）+ 左侧控制组（随机/上一首/播放/下一首/循环）
        + 中间「封面 + 标题/歌手 + 进度条（在文字下方）」+ 右侧「时间 / 歌词」按钮。
   只接管文章页（.article）里还没有自己容器的 <audio>：
   自动包成上面那条，原生 controls 隐藏。
   兼容：
     - 富文本保存的 <audio> / <figure><audio> / <p><audio></p>
     - Notion 回退渲染的 <audio src>
     - read-mode.js 重写 .article.innerHTML 之后（MutationObserver 重新接管）
     - article-history.js 动态插入的历史预览 .article
   不改动存储内容，纯前端增强。

   进度条：点一下直接跳，拖动以手指位置为准（rAF 只在没拖动时接管）。
   歌词：展开在胶囊**下面**（播放键不会移位）；当前行居中平滑滚动（**逐行**切换）。
        ★ 曾经做过「逐字点亮」（增强型 LRC <mm:ss.xx> 的真实字时序 / 普通 LRC 按行时长插值），
          观感不好已去掉：现在只按行高亮 + 居中，别再加回来。
   沉浸式：点封面 → 封面从原位放大撑满全屏（iOS 主屏幕点图标那种），
        全屏里能切歌 / 拖进度 / 看正在唱的那句词；再点封面或按 Esc 收回。
   ★ 卡片可能在 <p> 里，内部一律 <span> + CSS display，别塞 <div>
   ★ 类名 .xa-card 被 article-media.js 的灯箱 EXCLUDE 依赖，不能改 */
(function () {
  'use strict';
  var ARTICLE = document.querySelector('.article');
  if (!ARTICLE) return;
  var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ============ 样式（Apple Music 迷你条：毛玻璃胶囊 + 单色进度条；配色只走黑白灰 + 封面色） ============ */
  var CSS =
    '.xa-card{--xa-tint:200,214,238;--xa-r:20px;'
  +   'position:relative;display:block;box-sizing:border-box;width:100%;margin:1.7rem 0;line-height:1.4;'
  +   'animation:xaIn .5s cubic-bezier(.22,1,.36,1) both;-webkit-tap-highlight-color:transparent}'
  + '@keyframes xaIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}'

    /* ---- 外壳：毛玻璃胶囊 + 封面取色渐变（Apple Music 迷你播放条） ---- */
  + '.xa-shell{position:relative;display:block;overflow:hidden;border-radius:var(--xa-r);'
    /* 亮色：页面底是 gray-50 —— 用「半透明白 + 极淡封面色」，别做成一整块纯白卡片 */
  +   'background:linear-gradient(135deg,rgba(255,255,255,.72),rgba(255,255,255,.4)),'
  +     'linear-gradient(135deg,rgba(var(--xa-tint),.34),rgba(var(--xa-tint),.12));'
  +   'border:1px solid rgba(15,23,42,.07);'
  +   'box-shadow:0 1px 2px rgba(16,24,40,.03);'
  +   'backdrop-filter:blur(24px) saturate(150%);-webkit-backdrop-filter:blur(24px) saturate(150%);'
  +   'transition:border-color .3s cubic-bezier(.22,1,.36,1)}'
    /* ★ 暗色：文章页 body 是 #121212 —— 只用「一点点白 + 一点点封面色」叠上去，
       跟页面融在一起，而不是浮出一块灰卡片（也不要外阴影） */
  + '.dark .xa-shell{background:linear-gradient(135deg,rgba(255,255,255,.05),rgba(255,255,255,.015)),'
  +     'linear-gradient(135deg,rgba(var(--xa-tint),.16),rgba(var(--xa-tint),.04));'
  +   'border-color:rgba(255,255,255,.07);box-shadow:none}'
  + '.xa-card:hover .xa-shell{border-color:rgba(15,23,42,.14)}'
  + '.dark .xa-card:hover .xa-shell{border-color:rgba(255,255,255,.14)}'
  + '.xa-card.dragging .xa-shell{border-color:rgba(15,23,42,.26)}'
  + '.dark .xa-card.dragging .xa-shell{border-color:rgba(255,255,255,.24)}'

    /* ---- 主行 ---- */
  + '.xa-row{display:flex;align-items:center;gap:10px;padding:9px 12px}'

    /* ---- 左侧控制组（随机 / 上一首 / 播放 / 下一首 / 循环） ---- */
  + '.xa-ctrl{display:flex;align-items:center;gap:1px;flex:0 0 auto}'
  + '.xa-ib{position:relative;width:30px;height:30px;padding:0;border:0;border-radius:50%;background:transparent;'
  +   'display:inline-flex;align-items:center;justify-content:center;cursor:pointer;color:#1c1c1e;'
  +   'opacity:.66;transition:opacity .2s,background .2s,transform .2s,color .2s}'
  + '.dark .xa-ib{color:#f2f2f7}'
  + '.xa-ib svg{width:16px;height:16px;display:block}'
  + '.xa-ib:hover{opacity:1;background:rgba(15,23,42,.07)}'
  + '.dark .xa-ib:hover{background:rgba(255,255,255,.1)}'
  + '.xa-ib:active{transform:scale(.9)}'
  + '.xa-ib.on{opacity:1;color:#101013}'
  + '.dark .xa-ib.on{color:#fff}'
  + '.xa-ib.one::after{content:"1";position:absolute;right:3px;bottom:2px;font-size:8px;font-weight:700;line-height:1}'
  + '.xa-card.solo .xa-sfl,.xa-card.solo .xa-prv,.xa-card.solo .xa-nxt,.xa-card.solo .xa-rpt{display:none}'

    /* ---- 播放键（Apple Music 迷你条：无底色，图标本身就是按钮） ---- */
  + '.xa-btn{position:relative;width:38px;height:38px;flex:0 0 38px;padding:0;margin:0 1px;border:0;'
  +   'border-radius:50%;background:transparent;color:#0a0a0a;cursor:pointer;'
  +   'display:inline-flex;align-items:center;justify-content:center;'
  +   'transition:transform .24s cubic-bezier(.34,1.56,.64,1),background .24s}'
  + '.dark .xa-btn{color:#fff}'
  + '.xa-btn:hover{background:rgba(15,23,42,.07)}'
  + '.dark .xa-btn:hover{background:rgba(255,255,255,.1)}'
  + '.xa-btn:active{transform:scale(.92)}'
  + '.xa-btn svg{width:19px;height:19px;display:block}'
  + '.xa-ib:focus-visible,.xa-btn:focus-visible,.xa-lrcbtn:focus-visible,.xa-bar:focus-visible{'
  +   'outline:2px solid rgba(15,23,42,.32);outline-offset:2px}'
  + '.dark .xa-ib:focus-visible,.dark .xa-btn:focus-visible,.dark .xa-lrcbtn:focus-visible,'
  +   '.dark .xa-bar:focus-visible{outline-color:rgba(255,255,255,.4)}'
  + '.xa-ic{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;'
  +   'transition:opacity .2s,transform .3s cubic-bezier(.22,1,.36,1)}'
  + '.xa-ic-pause{opacity:0;transform:scale(.5)}'
  + '.xa-card.playing .xa-ic-play{opacity:0;transform:scale(.5)}'
  + '.xa-card.playing .xa-ic-pause{opacity:1;transform:none}'
    /* ---- 封面 ---- */
  + '.xa-art{grid-area:art;position:relative;width:42px;height:42px;border-radius:9px;overflow:hidden;'
  +   'display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.94);'
  +   'background:linear-gradient(160deg,#c8d2e2,#8d9ab2);'
  +   'box-shadow:0 3px 10px -4px rgba(15,23,42,.5),inset 0 0 0 1px rgba(255,255,255,.16);'
  +   'transition:transform .45s cubic-bezier(.22,1,.36,1)}'
  + '.dark .xa-art{background:linear-gradient(160deg,#41464f,#22252b)}'
  + '.xa-card:hover .xa-art{transform:scale(1.04)}'
    /* 播放中只做静态提亮：不要周期性动画（扫光 / 脉冲环都会「隔几秒闪一下」，很廉价的观感） */
  + '.xa-card.playing .xa-art{box-shadow:0 0 0 1px rgba(15,23,42,.18)}'
  + '.dark .xa-card.playing .xa-art{box-shadow:0 0 0 1px rgba(255,255,255,.26)}'
  + '.xa-note{width:20px;height:20px}'
    /* 封面上不再做任何动画（跳动的声波柱、扫光都被否掉了）：
       播放状态靠「静态描边 + 播放键变暂停」表达就够了 */

    /* ---- 中间：封面 + 标题/歌手 + 进度条（Apple Music 那条在文字下方） ---- */
  + '.xa-main{flex:1 1 auto;min-width:0;display:grid;align-items:center;'
  +   'grid-template-columns:auto minmax(0,1fr);grid-template-areas:"art meta" "art prog";gap:3px 10px}'
  + '.xa-meta{grid-area:meta;min-width:0;display:block}'
  + '.xa-title{display:block;font-size:13.5px;font-weight:600;color:#1c1c1e;letter-spacing:.01em;'
  +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.dark .xa-title{color:#f5f5f7}'
  + '.xa-card.error .xa-title{color:#ff453a}'
  + '.xa-sub{display:block;margin-top:1px;font-size:11.5px;color:#8a8f98;'
  +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.dark .xa-sub{color:#98989f}'
  + '.xa-card.error .xa-art{filter:grayscale(.9);opacity:.6}'

    /* ---- 进度条 ---- */
  + '.xa-prog{grid-area:prog;position:relative;display:block;width:100%;padding:5px 0 3px}'
    /* 进度条：细轨道 + 单色填充（Apple Music 就是「深底白条 / 白底深条」，不做渐变、不发光） */
  + '.xa-bar{position:relative;display:block;width:100%;height:4px;border-radius:999px;'
  +   'background:rgba(15,23,42,.13);cursor:pointer;touch-action:none;'
  +   'transition:height .2s cubic-bezier(.22,1,.36,1),background .2s}'
  + '.dark .xa-bar{background:rgba(255,255,255,.2)}'
  + '.xa-bar:hover,.xa-card.dragging .xa-bar{height:6px}'
  + '.xa-fill{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:999px;background:#1c1c1e}'
  + '.dark .xa-fill{background:#f5f5f7}'
  + '.xa-card.dragging .xa-bar{background:rgba(15,23,42,.2)}'
  + '.dark .xa-card.dragging .xa-bar{background:rgba(255,255,255,.3)}'
  + '.xa-card.dragging .xa-fill{transition:none}'
  + '.xa-card.loading .xa-bar{opacity:.45;pointer-events:none}'
  + '.xa-card.error .xa-bar{opacity:.4;pointer-events:none}'
  + '.xa-thumb{position:absolute;right:-6px;top:50%;width:12px;height:12px;margin-top:-6px;border-radius:50%;'
  +   'background:#fff;box-shadow:0 1px 4px rgba(15,23,42,.42);'
  +   'opacity:0;transform:scale(.4);transition:opacity .18s,transform .26s cubic-bezier(.34,1.56,.64,1)}'
  + '.dark .xa-thumb{background:#f5f5f7;box-shadow:0 1px 4px rgba(0,0,0,.5)}'
  + '.xa-bar:hover .xa-thumb,.xa-bar:focus-visible .xa-thumb,.xa-card.dragging .xa-thumb{opacity:1;transform:scale(1)}'
  + '.xa-card.dragging .xa-thumb{transform:scale(1.25)}'
  + '.xa-tip{position:absolute;bottom:22px;left:0;transform:translateX(-50%) scale(.9);z-index:3;'
  +   'padding:3px 8px;border-radius:8px;background:rgba(17,24,39,.92);color:#fff;font-size:10px;'
  +   'font-variant-numeric:tabular-nums;white-space:nowrap;opacity:0;pointer-events:none;'
  +   'transition:opacity .18s,transform .24s cubic-bezier(.22,1,.36,1)}'
  + '.dark .xa-tip{background:rgba(245,245,247,.94);color:#111827}'
  + '.xa-card.dragging .xa-tip{opacity:1;transform:translateX(-50%) translateY(-2px) scale(1)}'

    /* ---- 右侧：时间 + 歌词胶囊按钮 ---- */
  + '.xa-side{display:inline-flex;align-items:center;gap:8px;flex:0 0 auto}'
  + '.xa-times{font-size:11px;color:#8a8f98;font-variant-numeric:tabular-nums;white-space:nowrap}'
  + '.dark .xa-times{color:#98989f}'
  + '.xa-cur{transition:color .2s}'
  + '.xa-card.playing .xa-cur{color:#1c1c1e}'
  + '.dark .xa-card.playing .xa-cur{color:#f5f5f7}'
  + '.xa-sl{margin:0 3px;opacity:.55}'

    /* ---- 歌词对轴（歌词快了 2~3 秒时自己拧回来） ---- */
  + '.xa-lag{display:inline-flex;align-items:center;gap:1px;margin-left:8px}'
  + '.xa-lag-b{width:22px;height:22px;padding:0;border:0;border-radius:50%;background:transparent;color:#8a8f98;'
  +   'font-family:inherit;font-size:13px;line-height:1;cursor:pointer;'
  +   'display:inline-flex;align-items:center;justify-content:center;'
  +   'transition:background .2s,color .2s,transform .2s}'
  + '.xa-lag-b:hover{background:rgba(15,23,42,.06);color:#1c1c1e}'
  + '.dark .xa-lag-b:hover{background:rgba(255,255,255,.1);color:#f5f5f7}'
  + '.xa-lag-b:active{transform:scale(.9)}'
  + '.xa-lag-v{min-width:38px;text-align:center;font-size:10.5px;font-variant-numeric:tabular-nums;'
  +   'color:#8a8f98;cursor:pointer;border-radius:6px;padding:2px 3px;transition:color .2s,background .2s}'
  + '.xa-lag-v:hover{background:rgba(15,23,42,.06)}'
  + '.dark .xa-lag-v:hover{background:rgba(255,255,255,.1)}'
  + '.xa-lag-v.on{color:#101013;font-weight:600}'
  + '.dark .xa-lag-v.on{color:#fff}'

    /* ---- 真实 <audio> 藏起来，只留播放能力 ---- */
  + '.xa-card .xa-audio{position:absolute!important;left:-9999px!important;top:0!important;'
  +   'width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important}'

    /* ---- 封面图（内嵌 tag / 同名图 / API 兜底） ---- */
  + '.xa-card img{cursor:default}'
  + '.xa-art-img{position:absolute;inset:0;width:100%;height:100%;max-width:none!important;border-radius:0!important;'
  +   'object-fit:cover;display:block;transition:transform .6s cubic-bezier(.22,1,.36,1)}'
  + '.xa-card:hover .xa-art-img{transform:scale(1.05)}'
  + '.xa-card.playing .xa-art-img{transform:scale(1.04)}'
  + '.xa-card.has-art .xa-note{opacity:0;transform:scale(.6)}'
  + '.xa-card.has-art .xa-art{background:#0d0f12}'
    /* ★ 点封面 = 打开沉浸式全屏。cursor 要写 .xa-card 里的（两段选择器），
       否则压不过 article-media.js 的 `.article img{cursor:zoom-in}`（那是给灯箱用的） */
  + '.xa-card .xa-art,.xa-card .xa-art-img{cursor:zoom-in}'
    /* 这首歌有 MV（同名视频 / 正文视频 / B站嵌入）时，封面右下角打个标 —— 只做识别提示，不拦点击 */
  + '.xa-mv-badge{position:absolute;right:3px;bottom:3px;z-index:3;display:none;padding:1px 4px;'
  +   'border-radius:4px;background:rgba(0,0,0,.62);color:#fff;font-size:8.5px;font-weight:800;'
  +   'letter-spacing:.04em;line-height:1.4;pointer-events:none}'
  + '.xa-card.has-mv .xa-mv-badge{display:block}'

    /* ---- 歌词胶囊按钮（Apple Music 迷你条右侧那颗） ---- */
  + '.xa-lrcbtn{display:inline-flex;align-items:center;gap:4px;height:25px;padding:0 10px;border-radius:999px;'
  +   'border:1px solid rgba(15,23,42,.1);background:rgba(15,23,42,.045);color:#1c1c1e;'
  +   'font-family:inherit;font-size:11px;line-height:1;cursor:pointer;white-space:nowrap;'
  +   'transition:background .2s,color .2s,border-color .2s,transform .2s}'
  + '.dark .xa-lrcbtn{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.12);color:#f2f2f7}'
  + '.xa-lrcbtn:hover{background:rgba(15,23,42,.09)}'
  + '.dark .xa-lrcbtn:hover{background:rgba(255,255,255,.15)}'
  + '.dark .xa-lrcbtn:hover{background:rgba(255,255,255,.16)}'
  + '.xa-lrcbtn:active{transform:scale(.94)}'
  + '.xa-card.lrc-open .xa-lrcbtn{background:#1c1c1e;border-color:#1c1c1e;color:#fff}'
  + '.dark .xa-card.lrc-open .xa-lrcbtn{background:rgba(245,245,247,.9);border-color:transparent;color:#111}'
  + '.xa-lrcbtn svg{width:11px;height:11px;display:block}'

    /* ---- 歌词面板：靠高度过渡做展开 / 收起（display 切换是不会有动画的） ---- */
  + '.xa-lyr{display:block;height:0;overflow:hidden;opacity:0;'
  +   'transition:height .34s cubic-bezier(.22,1,.36,1),opacity .26s ease}'
  + '.xa-card.lrc-open .xa-lyr{opacity:1}'
  + '.xa-lyr-inner{display:block;padding:0 12px 12px;transform:translateY(-6px);'
  +   'transition:transform .36s cubic-bezier(.22,1,.36,1)}'
  + '.xa-card.lrc-open .xa-lyr-inner{transform:none}'
  + '.xa-lyr-head{display:flex;align-items:center;gap:8px;padding:9px 2px 6px;'
  +   'border-top:1px solid rgba(15,23,42,.08)}'
  + '.dark .xa-lyr-head{border-top-color:rgba(255,255,255,.1)}'
  + '.xa-lyr-title{font-size:10.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:rgba(28,28,30,.45)}'
  + '.dark .xa-lyr-title{color:rgba(245,245,247,.46)}'
  + '.xa-lyr-by{font-size:10.5px;color:rgba(28,28,30,.4);margin-left:auto}'
  + '.dark .xa-lyr-by{color:rgba(245,245,247,.42)}'
  + '.xa-lyr-body{display:block;max-height:min(44vh,300px);overflow-y:auto;overscroll-behavior:contain;'
  +   'scroll-behavior:smooth;padding:6px 2px 10px;'
  +   '-webkit-mask-image:linear-gradient(transparent,#000 13%,#000 87%,transparent);'
  +   'mask-image:linear-gradient(transparent,#000 13%,#000 87%,transparent)}'
  + '.xa-lyr-body::-webkit-scrollbar{width:6px}'
  + '.xa-lyr-body::-webkit-scrollbar-thumb{background:rgba(15,23,42,.14);border-radius:3px}'
  + '.dark .xa-lyr-body::-webkit-scrollbar-thumb{background:rgba(255,255,255,.16)}'
  + '.xa-lyr-list{display:block}'
    /* ★ 用「颜色深浅」做渐隐，不要用整体 opacity ——
       亮色下 opacity:.3 等于整行看不见（这就是 light 模式歌词看不清的原因） */
  + '.xa-lyr-line{display:block;padding:5px 6px;border-radius:8px;font-size:14.5px;line-height:1.8;'
  +   'font-weight:500;color:rgba(28,28,30,.45);cursor:pointer;white-space:pre-wrap;'
  +   'transform-origin:left center;transform:scale(.985);'
  +   'transition:color .38s cubic-bezier(.22,1,.36,1),transform .42s cubic-bezier(.22,1,.36,1)}'
  + '.dark .xa-lyr-line{color:rgba(245,245,247,.5)}'
  + '.xa-lyr-line.past{color:rgba(28,28,30,.3)}'
  + '.dark .xa-lyr-line.past{color:rgba(245,245,247,.34)}'
  + '.xa-lyr-line.cur{color:#101013;font-weight:600;transform:scale(1)}'
  + '.dark .xa-lyr-line.cur{color:#fff}'
  + '.xa-lyr-line:hover{color:rgba(28,28,30,.72)}'
  + '.dark .xa-lyr-line:hover{color:rgba(245,245,247,.8)}'
  + '.xa-lyr-line.plain{font-weight:500;color:rgba(28,28,30,.6);cursor:default}'
  + '.dark .xa-lyr-line.plain{color:rgba(245,245,247,.62)}'
  + '.xa-lyr-line.plain:hover{color:rgba(28,28,30,.6)}'
  + '.dark .xa-lyr-line.plain:hover{color:rgba(245,245,247,.62)}'
    /* 双语 LRC 的译文行：小一号、更淡、缩进跟原文对齐；不参与逐字高亮，只跟着主行变深浅 */
  + '.xa-lyr-trans{display:block;padding:0 6px 7px 12px;font-size:12px;line-height:1.5;font-weight:500;'
  +   'color:rgba(28,28,30,.36);white-space:pre-wrap}'
  + '.dark .xa-lyr-trans{color:rgba(245,245,247,.38)}'
  + '.xa-lyr-line.cur + .xa-lyr-trans{color:rgba(28,28,30,.58)}'
  + '.dark .xa-lyr-line.cur + .xa-lyr-trans{color:rgba(245,245,247,.62)}'
    /* ★ 不再逐字点亮：.xa-w 只剩两个用处 —— ① 振假名套 <ruby> ② 词内不被拆开换行。
       颜色一律继承所在行（color:inherit），别再给 .xa-w 单独上色
       （以前 `.xa-lyr-line.cur .xa-w.on` 就是在做逐字高亮，2026-10-16 去掉） */
  + '.xa-w{display:inline-block;white-space:pre;color:inherit}'
  + '.xa-lyr-empty{display:block;padding:10px 6px;font-size:12.5px;color:#9ca3af}'
    /* ---- 振假名（复用站内那套 kuromoji：/api/kd/ 代理 + 边缘缓存） ---- */
  + '.xa-furi{display:none;align-items:center;justify-content:center;height:22px;min-width:26px;padding:0 8px;margin-left:8px;'
  +   'border:1px solid rgba(15,23,42,.12);border-radius:999px;background:transparent;color:#8a8f98;'
  +   'font-family:inherit;font-size:11px;line-height:1;cursor:pointer;'
  +   'transition:background .2s,color .2s,border-color .2s,transform .2s}'
  + '.dark .xa-furi{border-color:rgba(255,255,255,.16);color:#98989f}'
  + '.xa-card.has-lrc .xa-furi{display:inline-flex}'
  + '.xa-furi:hover{background:rgba(15,23,42,.06)}'
  + '.dark .xa-furi:hover{background:rgba(255,255,255,.1)}'
  + '.xa-furi:active{transform:scale(.94)}'
  + '.xa-furi.on{background:#1c1c1e;border-color:#1c1c1e;color:#fff}'
  + '.dark .xa-furi.on{background:rgba(245,245,247,.9);border-color:transparent;color:#111}'
  + '.xa-furi[disabled]{opacity:.45;cursor:default}'
  + '.xa-lyr ruby{display:ruby;ruby-position:over;-webkit-ruby-position:over;ruby-align:center}'
  + 'ruby.xa-w{display:ruby;vertical-align:baseline}'
  + '.xa-lyr rt{font-size:.52em;font-weight:500;color:rgba(28,28,30,.46);letter-spacing:0;line-height:1.1;'
  +   'white-space:nowrap;transition:color .2s linear}'
  + '.dark .xa-lyr rt{color:rgba(245,245,247,.46)}'
  + '.xa-lyr-line.furi{line-height:2.15}'
  + '.xa-lyr-line.cur .xa-w rt{color:rgba(28,28,30,.52)}'
  + '.dark .xa-lyr-line.cur .xa-w rt{color:rgba(245,245,247,.56)}'
  + '.xa-lyr-close{display:none;width:28px;height:28px;padding:0;margin-left:6px;border:0;border-radius:50%;'
  +   'background:rgba(15,23,42,.06);color:#6b7280;cursor:pointer;align-items:center;justify-content:center;'
  +   'transition:background .2s,transform .2s}'
  + '.xa-lyr-close:hover{background:rgba(15,23,42,.13);transform:scale(1.06)}'
  + '.dark .xa-lyr-close{background:rgba(255,255,255,.08);color:#9ca3af}'
  + '.xa-lyr-close svg{width:13px;height:13px;display:block}'

    /* ---- 沉浸式全屏（KTV 版：氛围底 + 有尺寸上限的封面卡 + 独立歌词区） ----
       ★ 这一层挂在 <body> 上（不在 .article 里）：
         ① 不吃文章页给 img 的那套样式；② article-media.js 的灯箱只认 .article / #comment-list 里的图，
            不会来抢封面上的点击（EXCLUDE 里另有 .xa-fs 兜底）。
       ★ 开着时由 JS 给 <html> 加 overflow:hidden（跟灯箱同一套写法）。
       ★ 封面分两层（2026-10-30 改）：
         ① `.xa-fs-art` 只当氛围底 —— 封面铺满 + 重模糊 + 压暗，本来就是糊的，糊了反而干净；
         ② `.xa-fs-cover` 才是给人看的那张，尺寸有上限（最多 400px），
            300~600px 的封面接近 1:1，不再被拉到 1080p（以前「越放大越丑」就是这个）。
         ③ FLIP 动画的主角也换成了 `.xa-fs-cover`（iOS 就是封面卡从原位长到中间），
            所以它必须有 transform-origin:top left，且不能挂 CSS 入场动画。 */
  + '.xa-fs{--xa-vh:100vh;position:fixed;inset:0;z-index:1200;display:block;overflow:hidden;background:#070709;'
    /* ★ 全屏层挂在 <body> 上，不吃 .article 的阅读字体 —— 不写这句，用户在站里选了宋体/楷体，
       全屏歌词还是系统黑体。这里必须跟 font-switch.js 的 --reading-font 对齐 */
  +   'font-family:var(--reading-font,-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif);'
  +   'opacity:0;visibility:hidden;pointer-events:none;-webkit-tap-highlight-color:transparent;'
  +   'transition:opacity .3s cubic-bezier(.22,1,.36,1),visibility .3s}'
  + '.xa-fs.show{opacity:1;visibility:visible;pointer-events:auto}'
    /* 手机地址栏收起 / 展开时 100vh 不变，封面会重新压到控制条上 —— 有 dvh 就用 dvh */
  + '@supports (height:100dvh){.xa-fs{--xa-vh:100dvh}}'
    /* 氛围底：铺满 + 模糊（静态 filter，不参与逐帧重绘） */
  + '.xa-fs-art{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;'
  +   'overflow:hidden;background:#0a0a0b;color:rgba(255,255,255,.28)}'
  + '.xa-fs-art .xa-note{width:88px;height:88px;opacity:.6}'
    /* 有封面时把占位音符收起来（它是不定位的 flex 子项，会盖在模糊底图上面，像水印） */
  + '.xa-fs.has-cover .xa-fs-art .xa-note{display:none}'
    /* ---- MV 层（2026-10-30 改）：只要有 MV 且开关打开就显示，**不再绑在 KTV 视图上**。
       三种来源统一由 mvOf() 找：同名视频 / 正文视频（.xv-card）/ B站嵌入（iframe）。
       ★ 视频铺满（object-fit:cover），底部压一层渐变保证字幕看得清；
       ★ B站 iframe 不能 object-fit，按 16:9 居中（上下留黑边总比拉伸变形好）。
       ★ 2026-10-30 第二次改（用户反馈）：「点 MV 还点 KTV 才出画面」= MV 被 KTV 绑住了。
         现在 MV 是**背景层开关**，封面 / 歌词 / KTV 三种视图都能铺；MV 开着时封面卡自动让位
         （不然一张大封面糊在 MV 中间，又像"没反应"）。 */
  + '.xa-fs-mv{position:absolute;inset:0;display:none;overflow:hidden;background:#000;pointer-events:none}'
  + '.xa-fs.mv-on .xa-fs-mv{display:block}'
  + '.xa-fs.mv-on .xa-fs-coverwrap{display:none}'
    /* MV 开着时背景不再是「模糊封面」，封面视图里压暗那层收一收（歌词视图保持原样，字要看得清） */
  + '.xa-fs.mv-on:not(.ktv):not(.lyr) .xa-fs-scrim{background:linear-gradient(to bottom,rgba(0,0,0,.42),'
  +   'rgba(0,0,0,0) 20%,rgba(0,0,0,0) 66%,rgba(0,0,0,.52))}'
  + '.xa-fs-mv::after{content:"";position:absolute;inset:0;pointer-events:none;'
  +   'background:linear-gradient(to bottom,rgba(0,0,0,.32),rgba(0,0,0,0) 26%,'
  +   'rgba(0,0,0,0) 52%,rgba(0,0,0,.78))}'
  + '.xa-fs-mvvid{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;border:0;'
  +   'pointer-events:none}'   /* 视频不需要交互：点它 = 点屏幕（切控制条），别让 video 吃掉点击 */
  + '.xa-fs-mvbili{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);'
  +   'width:100%;height:auto;aspect-ratio:16/9;max-height:100%;border:0;display:none;background:#000;'
  +   'pointer-events:auto}'
    /* ★ B站 MV 现在**必须摸得到**（2026-10-30 晚，用户反馈「完全碰不到 B站控件，暂停 / 播放都点不了」）：
       父层 `.xa-fs-mv` 保持 pointer-events:none（16:9 以外那圈黑边仍然是「点屏幕」= 收起 / 呼出控制条），
       只把 iframe 这一块放开 —— 子元素可以单独 opt-in，父层 none 不会连坐。
       ★ 叠在它上面的压暗顺手减淡（`.xa-fs.mv-on ... .xa-fs-scrim` 与下面这条 ::after）：
         以前底部压到 .78，B站自己的控制条整条糊在黑里，就算能点也看不清。
       ★ `allowfullscreen` 仍然摘掉（buildFs）：B站自己的全屏键会把整页顶掉，退出全屏的安全区就又没了。
         播放 / 暂停 / 拖进度这些常规控件不受影响。 */
  + '.xa-fs-mv.bili .xa-fs-mvvid{display:none}'
  + '.xa-fs-mv.bili .xa-fs-mvbili{display:block}'
  + '.xa-fs-mv.bili::after{background:linear-gradient(to bottom,rgba(0,0,0,.26),rgba(0,0,0,0) 22%,'
  +   'rgba(0,0,0,0) 74%,rgba(0,0,0,.34))}'
    /* 标了 `#mv` 的那一块是「MV 素材」，正文里不显示（B站 iframe 还要额外摘掉 src，见 hideMvBlocks()）。
       用 CSS 先藏，比等 JS 跑完再藏更稳（read-mode 重建 innerHTML 也不会闪出来）。 */
  + '.article [data-mv="1"]{display:none!important}'
  + '.xa-mv-src{display:none!important}'
  + '.xa-fs-bg{position:absolute;inset:-8%;width:116%;height:116%;max-width:none!important;'
  +   'object-fit:cover;border-radius:0;display:block;opacity:0;'
  +   'filter:blur(26px) saturate(1.18) brightness(.62);transform:scale(1.03) translateZ(0);'
  +   'transition:opacity .45s ease}'
  + '.xa-fs-bg.on{opacity:1}'
    /* 封面卡：真正的主角，最大 400px
       ★ 尺寸必须扣掉顶部信息条与底部控制区（顶部条 54 + sheet 94 + 约 80 + 余量）：
         以前是「整屏居中 + 控制条浮在上面」，窗口一矮封面下半截就被控制条盖住，
         现在封面在「顶部条与控制条之间那块」里居中，永远完整。 */
  + '.xa-fs-coverwrap{position:absolute;left:0;right:0;top:calc(env(safe-area-inset-top,0px) + 54px);'
  +   'bottom:calc(200px + env(safe-area-inset-bottom,0px));'
  +   'display:flex;align-items:center;justify-content:center;padding:0 6vw;pointer-events:none}'
  + '.xa-fs-cover{--xa-cover:min(80vw,clamp(120px,calc(var(--xa-vh) - 254px),400px));position:relative;display:flex;'
  +   'align-items:center;justify-content:center;'
  +   'width:var(--xa-cover);height:var(--xa-cover);border-radius:14px;overflow:hidden;'
  +   'background:linear-gradient(160deg,#3a3f49,#17191d);color:rgba(255,255,255,.34);'
  +   'box-shadow:0 28px 70px -26px rgba(0,0,0,.9),inset 0 0 0 1px rgba(255,255,255,.07);'
  +   'transform-origin:top left;will-change:transform;pointer-events:auto;cursor:pointer}'
  + '.xa-fs-cover .xa-note{width:56px;height:56px}'
    /* contain：非方形的封面（老专辑 / 视频原声）也整张看全，不裁边 */
  + '.xa-fs-cover img{position:absolute;inset:0;width:100%;height:100%;max-width:none!important;'
  +   'object-fit:contain;border-radius:0;display:block;opacity:0;transition:opacity .36s ease}'
  + '.xa-fs-cover img.on{opacity:1}'
    /* 歌词 / KTV 两种视图都要封面卡让位，舞台全留给歌词 */
  + '.xa-fs.lyr .xa-fs-coverwrap,.xa-fs.ktv .xa-fs-coverwrap{display:none}'
    /* 上下压一层渐变：顶部给状态栏留位置，底部让控制条和字看得清；
       歌词视图再压暗一档（不用 backdrop-filter —— 整屏模糊叠着滚动歌词，中低端机直接掉帧） */
  + '.xa-fs-scrim{position:absolute;inset:0;pointer-events:none;'
  +   'background:linear-gradient(to bottom,rgba(0,0,0,.46),rgba(0,0,0,.18) 22%,rgba(0,0,0,.34) 58%,rgba(0,0,0,.8))}'
  + '.xa-fs.lyr .xa-fs-scrim,.xa-fs.ktv .xa-fs-scrim{'
  +   'background:linear-gradient(to bottom,rgba(0,0,0,.66),rgba(0,0,0,.5) 40%,rgba(0,0,0,.84))}'
    /* 歌词视图（KTV）：整块从顶部一直铺到控制条上方，永远压不到控制条下面
       ★ 以前是 inset:0 + align-items:center + max-height:calc(100% - 250px)，最后几句正好被控制条盖住 */
  + '.xa-fs-lyrwrap{position:absolute;left:0;right:0;'
  +   'top:calc(env(safe-area-inset-top,0px) + 64px);'
  +   'bottom:calc(200px + env(safe-area-inset-bottom,0px));display:none;overflow:hidden}'
  + '.xa-fs.lyr .xa-fs-lyrwrap{display:block;animation:xaFsFade .32s ease both}'
  + '@keyframes xaFsFade{from{opacity:0}to{opacity:1}}'
  + '.xa-fs-lyrlist{position:relative;width:100%;height:100%;box-sizing:border-box;overflow-y:auto;'
  +   'overscroll-behavior:contain;padding:6px 26px;'
  +   '-webkit-mask-image:linear-gradient(transparent,#000 8%,#000 92%,transparent);'
  +   'mask-image:linear-gradient(transparent,#000 8%,#000 92%,transparent)}'
  + '.xa-fs-lyrlist::-webkit-scrollbar{width:6px}'
  + '.xa-fs-lyrlist::-webkit-scrollbar-thumb{background:rgba(255,255,255,.18);border-radius:3px}'
    /* 开头 / 结尾各留一块占位：第一句不贴最上沿，最后一句也能滚到中间（不然滚到底就贴边） */
  + '.xa-fs-lyrpad{display:block;height:34%}'
  + '.xa-fs-lyrpad.end{height:50%}'
    /* 歌词渐隐同样用「颜色深浅」做，不要整行 opacity（亮底上会直接看不见）；
       KTV 观感：当前行更大更亮，前后行明显退后 */
  + '.xa-fs-lyrline{display:block;padding:8px 0;font-size:20px;font-weight:500;line-height:1.78;text-align:center;'
  +   'color:rgba(255,255,255,.4);white-space:pre-wrap;cursor:pointer;letter-spacing:.01em;'
  +   'transition:color .34s cubic-bezier(.22,1,.36,1),transform .34s cubic-bezier(.22,1,.36,1)}'
  + '.xa-fs-lyrline.past{color:rgba(255,255,255,.24)}'
  + '.xa-fs-lyrline.cur{color:#fff;font-weight:600;transform:scale(1.04);text-shadow:0 4px 26px rgba(0,0,0,.6)}'
  + '.xa-fs-lyrline.furi{line-height:2.05}'
  + '.xa-fs-lyrline rt{font-size:.5em;font-weight:500;color:rgba(255,255,255,.46);line-height:1.1;'
  +   'white-space:nowrap;transition:color .2s linear}'
  + '.xa-fs-lyrline.cur rt{color:rgba(255,255,255,.62)}'
  + '.xa-fs-lyrtrans{display:block;padding:0 0 8px;font-size:14px;font-weight:500;line-height:1.5;'
  +   'text-align:center;color:rgba(255,255,255,.38);white-space:pre-wrap}'
  + '.xa-fs-lyrempty{display:block;padding:24px 10px;text-align:center;font-size:13px;color:rgba(255,255,255,.5)}'
    /* ---- KTV 模式（纯黑底 + 双行字幕）----
       第一行 = 正在唱的这句（蓝字 + 白描边、最大最亮），第二行 = 下一句预告（白字、更小更淡）。
       ★ 2026-10-30 改：以前是「上一句 + 当前句」，用户反馈「下一句不显示、只看到上一句」——
         看歌词时想知道的是接下来唱什么，不是刚唱完什么，所以顺序掉了个头。
       ★ 这里不滚动、不逐字扫光、也不复用列表（列表只在 .lyr 里显示），
         只保留三块 DOM（.xa-fs-kv-cur / -trans / -next），换句时才重写文本。 */
  + '.xa-fs.ktv .xa-fs-art{background:#000}'
  + '.xa-fs.ktv .xa-fs-art .xa-note{display:none}'  /* 黑底上不要留那个占位音符 */
  + '.xa-fs.ktv .xa-fs-bg{display:none}'             /* 纯黑，别留模糊封面当底 */
  + '.xa-fs.ktv .xa-fs-scrim{display:none}'
  + '.xa-fs-kv{position:absolute;left:50%;transform:translateX(-50%);width:min(92vw,1040px);box-sizing:border-box;'
  +   'bottom:calc(88px + env(safe-area-inset-bottom,0px));'
  +   'display:none;padding:0 8px;pointer-events:none;'
  +   'transition:bottom .3s cubic-bezier(.22,1,.36,1)}'
  + '.xa-fs.ktv .xa-fs-kv{display:block}'
  + '.xa-fs-kv-cur,.xa-fs-kv-next{display:block;white-space:pre-wrap;text-align:center}'
  + '.xa-fs-kv-cur{font-size:clamp(21px,5.4vw,34px);font-weight:700;line-height:1.32;'
  +   'color:#49a6ff;'
  +   'text-shadow:-2px 0 0 #fff,2px 0 0 #fff,0 -2px 0 #fff,0 2px 0 #fff,'
  +     '-2px -2px 0 #fff,2px -2px 0 #fff,-2px 2px 0 #fff,2px 2px 0 #fff,'
  +     '0 6px 26px rgba(0,0,0,.85)}'
  + '.xa-fs-kv-next{margin-top:.42em;font-size:clamp(15px,3.9vw,22px);font-weight:500;line-height:1.35;'
  +   'color:rgba(255,255,255,.5);text-shadow:0 2px 12px rgba(0,0,0,.85)}'
  + '.xa-fs-kv-next:empty{display:none}'
  + '.xa-fs-kv-cur:empty{display:none}'
  + '.xa-fs-kv-trans{display:none;margin-top:.28em;font-size:clamp(12px,3.2vw,16px);font-weight:500;'
  +   'line-height:1.45;text-align:center;color:rgba(255,255,255,.56);'
  +   'text-shadow:0 2px 10px rgba(0,0,0,.85);white-space:pre-wrap}'
  + '.xa-fs-kv-trans.on{display:block}'
    /* 注音：别继承那圈白描边（会糊成一团） */
  + '.xa-fs-kv-cur rt,.xa-fs-kv-next rt{font-size:.46em;font-weight:500;line-height:1.1;'
  +   'color:rgba(255,255,255,.85);text-shadow:none;white-space:nowrap}'
  + '.xa-fs-kv-next rt{color:rgba(255,255,255,.55)}'
    /* 控制条 / dock 统一用 .hideui 切换：三种视图同一套手势 —— 点屏幕空白就收起 / 呼出。
       KTV 进来时默认收起（像 MV 那样干净），其它视图默认显示；
       ★ 必须 animation:none —— 入场 keyframes 里的 opacity 会盖掉这里的 0 */
  + '.xa-fs.hideui .xa-fs-sheet,.xa-fs.hideui .xa-fs-dock{animation:none!important;opacity:0;visibility:hidden;'
  +   'pointer-events:none;transition:opacity .22s ease,visibility .22s}'
  + '.xa-fs.ktv:not(.hideui) .xa-fs-kv{bottom:calc(196px + env(safe-area-inset-bottom,0px))}'
    /* ---- 顶部信息条（2026-10-30 重排）：
       左上 = 曲名 / 歌手，右上 = 退出全屏。
       以前曲名挤在控制条里、退出键又混在底部按键中间 —— MV 一铺满整屏，
       第一眼看不出「怎么退出去」。现在按播放器的通行做法分开摆：信息在上、控制在下。
       ★ 整条 pointer-events:none（只有 × 可点）：点标题附近仍然算「点屏幕」，
         照常收起 / 呼出控制条，不会挡掉手势。 */
  + '.xa-fs-top{position:absolute;left:0;right:0;top:0;z-index:3;display:flex;align-items:center;gap:12px;'
  +   'padding:calc(env(safe-area-inset-top,0px) + 12px) 16px 26px;pointer-events:none;'
  +   'background:linear-gradient(to bottom,rgba(0,0,0,.62),rgba(0,0,0,0));'
  +   'transition:opacity .24s ease,visibility .24s}'
  + '.xa-fs.hideui .xa-fs-top{opacity:0;visibility:hidden}'
    /* ★ 开着 MV 时顶部条常驻（2026-10-30）：B站 iframe 现在是可点的，画面上的点击本站收不到 ——
       万一用户先点空白收起了 UI、而视频又铺满整屏（16:9 桌面），就没有地方能把「退出全屏」点回来了。
       顶部条留着 = 永远有一条出口。 */
  + '.xa-fs.mv-on .xa-fs-top{opacity:1;visibility:visible}'
  + '.xa-fs-top .xa-fs-meta{flex:1 1 auto;min-width:0}'
  + '.xa-fs-close{flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:50%;cursor:pointer;'
  +   'display:inline-flex;align-items:center;justify-content:center;pointer-events:auto;'
  +   'color:#fff;background:rgba(22,22,24,.5);border:1px solid rgba(255,255,255,.16);'
  +   '-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);'
  +   'transition:background .2s,transform .2s}'
  + '.xa-fs-close:hover{background:rgba(255,255,255,.22)}'
  + '.xa-fs-close:active{transform:scale(.92)}'
  + '.xa-fs-close:focus-visible{outline:2px solid rgba(255,255,255,.55);outline-offset:2px}'
  + '.xa-fs-close svg{width:15px;height:15px;display:block}'
    /* 底部毛玻璃控制条（iOS 那条）：只留「进度 + 一排控制键」
       —— 曲名 / 歌手搬到顶部条后整条矮一截，MV 和歌词都能多露出来一点 */
  + '.xa-fs-sheet{position:absolute;left:50%;bottom:calc(94px + env(safe-area-inset-bottom,0px));'
  +   'transform:translateX(-50%);width:min(92vw,520px);box-sizing:border-box;padding:10px 15px 8px;border-radius:16px;'
  +   'background:rgba(24,24,26,.62);border:1px solid rgba(255,255,255,.1);'
  +   '-webkit-backdrop-filter:blur(18px) saturate(160%);backdrop-filter:blur(18px) saturate(160%);'
  +   'box-shadow:0 18px 50px -20px rgba(0,0,0,.7)}'
  + '.xa-fs.show .xa-fs-sheet{animation:xaFsUp .5s cubic-bezier(.22,1,.36,1) both}'
  + '@keyframes xaFsUp{from{opacity:0;transform:translateX(-50%) translateY(18px)}'
  +   'to{opacity:1;transform:translateX(-50%)}}'
  + '.xa-fs-meta{display:flex;align-items:baseline;gap:8px;min-width:0;text-shadow:0 1px 8px rgba(0,0,0,.55)}'
  + '.xa-fs-title{flex:0 1 auto;min-width:0;font-size:14px;font-weight:600;color:#fff;'
  +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.xa-fs-sub{flex:1 1 auto;min-width:0;font-size:12px;color:rgba(255,255,255,.62);'
  +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.xa-fs-prog{display:flex;align-items:center;gap:9px;margin-top:0;font-size:10.5px;'
  +   'color:rgba(255,255,255,.66);font-variant-numeric:tabular-nums}'
  + '.xa-fs-bar{position:relative;flex:1 1 auto;height:5px;border-radius:999px;background:rgba(255,255,255,.24);'
  +   'cursor:pointer;touch-action:none;transition:height .2s,background .2s}'
  + '.xa-fs-bar:hover,.xa-fs.fs-drag .xa-fs-bar{height:7px;background:rgba(255,255,255,.32)}'
  + '.xa-fs-fill{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:999px;'
  +   'background:rgba(255,255,255,.94)}'
  + '.xa-fs.fs-drag .xa-fs-fill{transition:none}'
  + '.xa-fs-thumb{position:absolute;right:-5px;top:50%;width:11px;height:11px;margin-top:-5.5px;border-radius:50%;'
  +   'background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.5);opacity:0;transform:scale(.4);'
  +   'transition:opacity .18s,transform .26s cubic-bezier(.34,1.56,.64,1)}'
  + '.xa-fs-bar:hover .xa-fs-thumb,.xa-fs-bar:focus-visible .xa-fs-thumb,'
  +   '.xa-fs.fs-drag .xa-fs-thumb{opacity:1;transform:scale(1)}'
  + '.xa-fs-ctrl{position:relative;display:flex;align-items:center;justify-content:center;gap:6px;'
  +   'margin-top:2px;padding:0}'
    /* 一篇文章只有一首歌时左右那些键都收起来了（跟卡片上 .solo 同一套）→ 播放键居中，别孤零零靠左 */
  + '.xa-fs.solo .xa-fs-ctrl{justify-content:center}'
  + '.xa-fs-ib{position:relative;width:40px;height:40px;padding:0;border:0;border-radius:50%;background:transparent;'
  +   'color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;opacity:.88;'
  +   'transition:opacity .2s,background .2s,transform .2s}'
  + '.xa-fs-ib:hover{opacity:1;background:rgba(255,255,255,.12)}'
  + '.xa-fs-ib:active{transform:scale(.9)}'
  + '.xa-fs-ib:focus-visible{outline:2px solid rgba(255,255,255,.5);outline-offset:2px}'
  + '.xa-fs-ib svg{width:20px;height:20px;display:block}'
    /* 开关型的键（随机/循环）开着时下面点一个小白点，跟卡片上那颗循环键同一套语义 */
  + '.xa-fs-ib.on{opacity:1}'
  + '.xa-fs-ib.on::after{content:"";position:absolute;left:50%;bottom:3px;width:3px;height:3px;'
  +   'margin-left:-1.5px;border-radius:50%;background:#fff}'
  + '.xa-fs-rpt.one::after{content:"1";left:auto;right:5px;bottom:2px;width:auto;height:auto;margin:0;'
  +   'border-radius:0;background:none;font-size:8px;font-weight:700;line-height:1}'
  + '.xa-fs-play{position:relative;width:46px;height:46px;opacity:1;background:rgba(255,255,255,.14);'
  +   'box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}'
  + '.xa-fs-play:hover{background:rgba(255,255,255,.26)}'
  + '.xa-fs-play svg{width:26px;height:26px}'
  + '.xa-fs-play .xa-ic-pause{opacity:0;transform:scale(.5)}'
  + '.xa-fs.playing .xa-fs-play .xa-ic-play{opacity:0;transform:scale(.5)}'
  + '.xa-fs.playing .xa-fs-play .xa-ic-pause{opacity:1;transform:none}'
    /* 底部那排按钮（2026-10-30 重排）：
       左边一组 = 视图模式（歌词 / KTV，互斥单选），右边一组 = 独立开关（MV / 注音）。
       两组之间一条细线分开；模式键激活 = 白底黑字（唯一选中态），开关激活只描边。
       ★ 「退出全屏」已经搬到顶部信息条右上角：MV 铺满整屏时一眼就能找到出口，
         也不用再跟「模式 / 开关」挤在同一排里（以前四颗圆钮长得一样，分不清谁是谁）。
       ★ dock 固定四颗、永不增删（注音以前只在歌词视图出现，dock 会突然变宽变窄）。 */
  + '.xa-fs-dock{position:absolute;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));'
  +   'transform:translateX(-50%);display:flex;align-items:center;justify-content:center;gap:14px;'
  +   'width:max-content;max-width:92vw;box-sizing:border-box}'
  + '.xa-fs.show .xa-fs-dock{animation:xaFsUp .5s cubic-bezier(.22,1,.36,1) .06s both}'
  + '.xa-fs-modes,.xa-fs-acts{display:flex;align-items:center;gap:8px}'
  + '.xa-fs-acts{padding-left:14px;border-left:1px solid rgba(255,255,255,.16)}'
  + '.xa-fs-db{height:44px;min-width:44px;padding:0 13px;border:0;border-radius:999px;background:rgba(255,255,255,.14);'
  +   'color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:7px;'
  +   'font-family:inherit;font-size:12.5px;font-weight:700;letter-spacing:.02em;white-space:nowrap;'
  +   '-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);'
  +   'transition:background .2s,transform .2s,color .2s,box-shadow .2s}'
  + '.xa-fs-db:hover{background:rgba(255,255,255,.24)}'
  + '.xa-fs-db:active{transform:scale(.94)}'
  + '.xa-fs-db:focus-visible{outline:2px solid rgba(255,255,255,.5);outline-offset:2px}'
  + '.xa-fs-db svg{width:16px;height:16px;display:block}'
  + '.xa-fs-dbl{display:inline-block;line-height:1}'
    /* 模式键：只有当前视图那颗是白底黑字（唯一选中态） */
  + '.xa-fs.lyr .xa-fs-lyrbtn,.xa-fs.ktv .xa-fs-ktvbtn{background:#fff;color:#111}'
    /* 注音：独立开关 —— 开着是白描边，关着是普通底色；没有歌词 / 词典加载中禁用 */
  + '.xa-fs-furibtn.on{background:transparent;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.9)}'
  + '.xa-fs-furibtn[disabled]{opacity:.4;cursor:default}'
  + '.xa-fs-furibtn.busy .xa-fs-dbl{opacity:.5}'
    /* MV 开关：只有这首歌有 MV 时才出现（按钮用 hidden 属性藏，别用 display:none 覆盖内联 flex） */
  + '.xa-fs-db[hidden]{display:none!important}'
  + '.xa-fs-mvbtn.on{background:transparent;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.9)}'
    /* 矮窗口（横屏手机）：控制条整体上提一点，歌词区留够 */
  + '@media(max-height:560px){'
  +   '.xa-fs-top{padding:calc(env(safe-area-inset-top,0px) + 8px) 14px 18px}'
  +   '.xa-fs-sheet{bottom:calc(80px + env(safe-area-inset-bottom,0px));padding:8px 13px 6px}'
  +   '.xa-fs-dock{bottom:calc(16px + env(safe-area-inset-bottom,0px))}'
  +   '.xa-fs-lyrwrap{top:calc(env(safe-area-inset-top,0px) + 50px);'
  +     'bottom:calc(168px + env(safe-area-inset-bottom,0px))}'
  +   '.xa-fs-lyrline{font-size:18px}'
  +   '.xa-fs-coverwrap{top:calc(env(safe-area-inset-top,0px) + 46px);'
  +     'bottom:calc(168px + env(safe-area-inset-bottom,0px))}'
  +   '.xa-fs-cover{--xa-cover:min(60vw,clamp(110px,calc(var(--xa-vh) - 214px),300px))}'
  +   '.xa-fs.ktv .xa-fs-kv{bottom:calc(62px + env(safe-area-inset-bottom,0px))}'
  +   '.xa-fs.ktv:not(.hideui) .xa-fs-kv{bottom:calc(160px + env(safe-area-inset-bottom,0px))}'
  +   '.xa-fs-kv-cur{font-size:clamp(19px,4.6vw,28px)}'
  +   '.xa-fs-kv-next{font-size:clamp(14px,3.3vw,18px)}'
  + '}'

    /* ---- 手机 ---- */
  + '@media(max-width:520px){'
  +   '.xa-row{gap:7px;padding:8px 10px}'
  +   '.xa-ib{width:27px;height:27px}.xa-ib svg{width:15px;height:15px}'
  +   '.xa-btn{width:34px;height:34px;flex-basis:34px}.xa-btn svg{width:18px;height:18px}'
  +   '.xa-art{width:38px;height:38px;border-radius:8px}'
  +   '.xa-note{width:18px;height:18px}'
  +   '.xa-times{display:none}'
  +   '.xa-main{gap:2px 8px}'
  +   '.xa-lyr-body{max-height:46vh}'
  +   '.xa-lyr-line{font-size:15px}'
  +   '.xa-lyr-trans{font-size:13px}'
  +   '.xa-lyr-close{display:inline-flex}'
  +   '.xa-fs-sheet{padding:9px 13px 7px}'
  +   '.xa-fs-lyrline{font-size:19px}'
  +   '.xa-fs-lyrtrans{font-size:13px}'
  +   '.xa-fs-cover{--xa-cover:min(82vw,clamp(120px,calc(var(--xa-vh) - 254px),340px))}'
  +   '.xa-fs-db{height:40px;min-width:40px;padding:0 11px;font-size:12px}'
  +   '.xa-fs-dock{gap:12px}'
  +   '.xa-fs-acts{padding-left:12px}'
  + '}'
  + '@media(max-width:390px){.xa-sfl,.xa-rpt{display:none}}'
  + (REDUCED ? '@media(prefers-reduced-motion:reduce){.xa-card,.xa-card *,.xa-fs,.xa-fs *{animation:none!important;transition:none!important}}' : '');

  if (!document.getElementById('xa-css')) {
    var st = document.createElement('style');
    st.id = 'xa-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ============ 图标（Apple Music 迷你条那套） ============ */
  var ICON_PLAY  = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
                 + '<path d="M7.6 4.5a1 1 0 0 1 1.52-.85l10.2 7.5a1 1 0 0 1 0 1.7l-10.2 7.5A1 1 0 0 1 7.6 19.5z"/></svg>';
  var ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
                 + '<path d="M7 4.6h3.4v14.8H7zM13.6 4.6H17v14.8h-3.4z"/></svg>';
  var ICON_PREV  = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
                 + '<path d="M11.7 6.3v11.4a.9.9 0 0 1-1.46.7L3.1 12.7a.9.9 0 0 1 0-1.4l7.14-5.7a.9.9 0 0 1 1.46.7z"/>'
                 + '<path d="M21.7 6.3v11.4a.9.9 0 0 1-1.46.7l-7.14-5.7a.9.9 0 0 1 0-1.4l7.14-5.7a.9.9 0 0 1 1.46.7z"/></svg>';
  var ICON_NEXT  = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
                 + '<path d="M12.3 6.3v11.4a.9.9 0 0 0 1.46.7l7.14-5.7a.9.9 0 0 0 0-1.4l-7.14-5.7a.9.9 0 0 0-1.46.7z"/>'
                 + '<path d="M2.3 6.3v11.4a.9.9 0 0 0 1.46.7l7.14-5.7a.9.9 0 0 0 0-1.4L3.76 5.6a.9.9 0 0 0-1.46.7z"/></svg>';
  var ICON_SHUFFLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
                 + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                 + '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/>'
                 + '<path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>';
  var ICON_REPEAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
                 + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                 + '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/>'
                 + '<path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>';
  var ICON_NOTE  = '<svg class="xa-note" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"'
                 + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                 + '<circle cx="6.8" cy="18" r="2.6"/><circle cx="18" cy="15.7" r="2.6"/><path d="M9.4 18V7.2l11-2.2v10.5"/></svg>';
  var ICON_LRC   = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">'
                 + '<path d="M4 6h16M4 12h11M4 18h7"/></svg>';
  var ICON_X     = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">'
                 + '<path d="M18 6L6 18M6 6l12 12"/></svg>';

  /* ============ 工具 ============ */
  function srcOf(a) {
    var s = a.getAttribute('src');
    if (!s) { var c = a.querySelector('source'); s = c ? c.getAttribute('src') : ''; }
    return s || '';
  }
  function splitSrc(s) {
    var t = String(s || '').split('#')[0].split('?')[0];
    var name = '';
    try { name = decodeURIComponent(t.split('/').pop() || ''); } catch (e) { name = t.split('/').pop() || ''; }
    var ext = (name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || '';
    return { name: name, ext: ext };
  }
  /* URL 文件名 → 标题（去掉扩展名 / 把 - _ 变空格），太丑就回退 */
  function titleOf(src) {
    var p = splitSrc(src);
    var n = p.name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    /* 上传器会给文件名加「时间戳 + 随机串」前缀：显示和匹配都用不上，剥掉。
       ★ 先确认首段确实像上传器时间戳（含数字 + 长度 ≥5），免得把「Take Kiss Me」首词吃掉 */
    var parts = n.split(' ').filter(Boolean);
    if (parts.length > 1 && /^[a-z0-9]{5,}$/.test(parts[0]) && /[0-9]/.test(parts[0])) {
      while (parts.length > 1 && /^[a-z0-9]{1,10}$/.test(parts[0])) parts.shift();
      n = parts.join(' ');
    }
    if (!n || n.length < 2 || /^\d{6,}$/.test(n)) return '音频片段';
    return n.length > 46 ? (n.slice(0, 44) + '…') : n;
  }
  /* 副标题：有歌手/专辑就按 Apple Music 那样显示，否则退回「来源域名 · 格式」 */
  function subOf(src, info) {
    if (info && info.artist) {
      return info.album ? (info.artist + ' · ' + info.album) : info.artist;
    }
    var p = splitSrc(src), host = '';
    try {
      var u = new URL(src, location.href);
      if (u.hostname && u.hostname !== location.hostname) host = u.hostname.replace(/^www\./, '');
    } catch (e) {}
    var parts = [];
    if (host) parts.push(host);
    if (p.ext) parts.push(p.ext.toUpperCase());
    return parts.join(' · ') || '音频';
  }
  /* ============ 行内关键词：歌名 / 歌手直接写在正文那一行，别再靠猜 ============
     支持这些写法（都能覆盖「文件名推断」）：
       音乐: <URL>                                老样子：从文件名推断
       音乐: <URL> 以心電信                        歌名
       音乐: <URL> 以心電信 - ORANGE RANGE         歌名 - 歌手
       音乐: <URL> 以心電信 | ORANGE RANGE | musiQ  歌名 | 歌手 | 专辑
       音乐: <URL> title=以心電信 artist=ORANGE RANGE
       音乐: <URL>#title=以心電信|artist=ORANGE RANGE     （挂在 URL 上也认）
     ★ 为什么用「|」和「 - 」而不是 &：正文可能被富文本 / markdown 转义，
       `&` 会变成 `&amp;`（网易云播放器就栽过这个坑），`#` 与 `|` 都安全。 */
  var AUDIO_LINE_RE = /^(?:a|音乐|audio)[:：]\s*(\S+)(?:\s+([\s\S]+))?$/i;

  /* 解析 title= / artist= / album=（值可以带空格，到下一个 key 或结尾为止） */
  function kwPairs(s) {
    var out = {}, m;
    var re = /(title|artist|album)\s*[=:]\s*([\s\S]*?)(?=[\s|&]+(?:title|artist|album)\s*[=:]|$)/gi;
    while ((m = re.exec(String(s))) !== null) {
      var k = m[1].toLowerCase();
      var v = String(m[2] || '').replace(/[\s|&]+$/, '').trim();
      if (v && !out[k]) out[k] = v;
    }
    return out;
  }
  /* URL 上的参数是编码过的（以心電信 → %E4%BB%A5...），取出来要解码 */
  function urlDec(s) {
    try { return decodeURIComponent(String(s).replace(/\+/g, '%20')); } catch (e) { return String(s); }
  }

  /* 把「URL + 后面的文字」拆成 { src, title, artist, album } */
  function parseKeywords(url, extra) {
    var out = { src: url, title: '', artist: '', album: '' };
    var tail = '', hash = url.indexOf('#'), qm = url.indexOf('?');
    if (hash >= 0) tail += '&' + url.slice(hash + 1);
    if (qm >= 0) tail += '&' + url.slice(qm + 1, (hash > qm) ? hash : url.length);
    if (tail) {
      var p1 = kwPairs(tail);
      out.title = urlDec(p1.title || '');
      out.artist = urlDec(p1.artist || '');
      out.album = urlDec(p1.album || '');
    }
    var t = String(extra || '').trim();
    if (t && !(out.title && out.artist)) {
      var p2 = kwPairs(t);
      if (p2.title || p2.artist || p2.album) {
        out.title = out.title || p2.title || '';
        out.artist = out.artist || p2.artist || '';
        out.album = out.album || p2.album || '';
      } else if (t.indexOf('|') >= 0) {
        var a = t.split('|');
        out.title = out.title || String(a[0] || '').trim();
        out.artist = out.artist || String(a[1] || '').trim();
        out.album = out.album || String(a[2] || '').trim();
      } else {
        var b = t.split(/\s+[-–—－]\s+/);
        out.title = out.title || String(b[0] || '').trim();
        out.artist = out.artist || String(b[1] || '').trim();
        out.album = out.album || String(b[2] || '').trim();
      }
    }
    return out;
  }

  /* 从 <audio> 上读手写关键词：优先 dataset（`音乐:` 那行解析出来的），其次 data-title / title 属性，
     最后再兜一层 —— URL 的 hash / query 上的 `#title=..|artist=..`。
     ★ 为什么必须有最后一层：`音乐: <URL>#title=..|artist=..` 这种写法发帖时就被
       markdownToHtml（text 模式 → HTML）转成了 `<figure><audio src="...#title=..">`，
       关键词从此只活在 src 的 hash 里，属性上一个字都没有。
       wrapTextLines() 那套 parseKeywords() 只认「还是纯文本行」的 `音乐:` 行，
       所以这里必须自己再解析一遍，否则这种写法等于没写：
       卡片只显示文件名推断、/api/audio-meta 拿不到 title 直接 400，封面和歌词全丢。 */
  function givenOf(a) {
    var g = { title: '', artist: '', album: '' };
    if (!a) return g;
    var t = a.getAttribute('data-title') || a.getAttribute('title') || '';
    var ar = a.getAttribute('data-artist') || '';
    var al = a.getAttribute('data-album') || '';
    if (a.dataset) {
      t = a.dataset.xaTitle || t;
      ar = a.dataset.xaArtist || ar;
      al = a.dataset.xaAlbum || al;
    }
    g.title = String(t || '').trim();
    g.artist = String(ar || '').trim();
    g.album = String(al || '').trim();
    if (!g.title || !g.artist || !g.album) {
      var kw = parseKeywords(srcOf(a), '');          /* 属性优先，URL 上的只是兜底 */
      g.title = g.title || kw.title;
      g.artist = g.artist || kw.artist;
      g.album = g.album || kw.album;
    }
    return g;
  }

  function fmtTime(n) {
    if (typeof n !== 'number' || !isFinite(n) || n < 0) return '--:--';
    var s = Math.floor(n), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    function p(v) { return v < 10 ? '0' + v : '' + v; }
    return h ? (h + ':' + p(m) + ':' + p(x)) : (m + ':' + p(x));
  }
  function audioOf(card) { return card.querySelector('audio'); }
  function durOf(a) { return (a && isFinite(a.duration) && a.duration > 0) ? a.duration : 0; }

  /* ============ 元数据（封面 / 歌词）：① 内嵌 tag ② 同名文件 ③ /api/audio-meta 兜底 ============
     ★ ①「内嵌 tag」的解析器已抽到 assets/js/audio-tag.js（window.__xaTag）——
       图库 blog-ui.js 也要用同一份，别再在这里抄一遍。
       那个文件由 _middleware.js 全站注入，排在 article-audio.js 之前。 */
  function tagOf(url) {
    var T = window.__xaTag;
    if (!T) return Promise.resolve({});      /* 脚本没上（极端情况）：直接交给 ② / ③ */
    return T.read(url);
  }

  /* ---- MP4 / FLAC / 内嵌歌词的解析器都在 assets/js/audio-tag.js（本文本不再保留副本） ---- */


  /* ---- LRC 歌词 ----
     ★ 增强型 LRC（行内 <mm:ss.xx> 音节时间）现在只做「剥标签」处理，不再拿来做逐字点亮
       —— 逐字高亮观感不好，2026-10-16 改成逐行。 */
  function lrcTime(a, b) { return parseInt(a, 10) * 60 + parseFloat(String(b).replace(':', '.')); }

  /* ---- 双语 LRC：同一行里写「日文原文 + 中文译文」（很多 .lrc 都这么存） ----
     ★ 不拆的话会同时踩两个坑：
       ① 中译并进原文那一行 → 长行折行后看起来像原文被拦腰截断（「儚く散った… 短暫飄」/「散的淡淡…」）；
       ② 这行含假名，于是「振」把中译也送去 kuromoji，中文词被标上日语读音（「那些」→「にっし」）。
     判据：行尾那段「≥4 个连续汉字、后面再没有假名」的块 —— 日语是汉字与假名交织的，
     连着 4 个以上的纯汉字块贴在译文位置基本就是中译（如「短暂飘散的淡淡单相思之情」）。
     贴着原文（前面没有空格）的块要求更长（≥6）才认，免得把「未来永劫」这类日语词误判成译文。 */
  var KANA_RE = /[\u3040-\u30ff]/;                                /* 平假名 / 片假名 */
  var CJK_RUN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3005]+/g;
  var TRANS_MIN = 4;

  function splitBilingual(text) {
    var s = String(text || '');
    if (!KANA_RE.test(s)) return null;                           /* 没有假名 → 不是日文行，原样保留 */
    var best = null, m;
    CJK_RUN_RE.lastIndex = 0;
    while ((m = CJK_RUN_RE.exec(s)) !== null) {
      var seg = m[0];
      if (seg.length < TRANS_MIN) continue;
      if (KANA_RE.test(s.slice(m.index + seg.length))) continue;  /* 后面还有假名 → 它是原文的一部分 */
      var before = s.charAt(m.index - 1);
      if (before && before !== ' ' && before !== '\u3000' && seg.length < 6) continue;
      if (!best || seg.length > best.seg.length) best = { seg: seg, i: m.index };
    }
    if (!best) return null;
    var main = s.slice(0, best.i).replace(/[\s\u3000]+$/, '');
    if (!main) return null;                                      /* 只剩译文、没有原文 → 不拆 */
    return { text: main, trans: best.seg };
  }

  function parseLrc(text) {
    var lines = String(text || '').replace(/\r/g, '').split('\n');
    var meta = {}, items = [];
    var re = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      var mt = line.match(/^\[(ti|ar|al|by|offset):(.*)\]$/i);
      if (mt) { meta[mt[1].toLowerCase()] = mt[2].trim(); continue; }
      re.lastIndex = 0;
      var times = [], m;
      while ((m = re.exec(line)) !== null) times.push(lrcTime(m[1], m[2]));
      var raw = line.replace(/\[[^\]]*\]/g, '');
      var txt = raw.replace(/<[^>]*>/g, '');
      if (!txt.trim()) continue;
      /* 双语同行（原文 + 译文）在这里拆开：正文只留原文，译文挂到 item.trans 上 */
      var bi = splitBilingual(txt);
      var body = bi ? bi.text : txt;
      if (!body.trim()) continue;
      var trans = bi ? bi.trans : '';
      if (!times.length) { items.push({ t: -1, text: body.trim(), trans: trans }); continue; }
      for (var k = 0; k < times.length; k++) items.push({ t: times[k], text: body.trim(), trans: trans });
    }
    items.sort(function (a, b) { return a.t - b.t; });
    var off = parseFloat(meta.offset || '0');
    if (off) for (var j = 0; j < items.length; j++) { if (items[j].t >= 0) items[j].t -= off / 1000; }
    return { meta: meta, items: items };
  }

  /* 一段「纯文本」里其实藏着 LRC 时间轴（KASHI 库、内嵌 USLT 都可能这样）→ 升级成带轴 */
  function plainToLines(text) {
    var s = String(text || '');
    if (!/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(s)) return null;
    var l = parseLrc(s);
    return l.items.length ? l.items : null;
  }

  /* ---- ② 同名文件：x.mp3 → x.lrc / x.jpg / x.png / x.webp ---- */
  function siblingsOf(url) {
    var base = String(url || '').split('#')[0].split('?')[0];
    var m = base.match(/^(.*)\.[a-z0-9]{2,5}$/i);
    if (!m) return null;
    return { lrc: m[1] + '.lrc', imgs: [m[1] + '.jpg', m[1] + '.png', m[1] + '.webp'],
             mvs: [m[1] + '.mp4', m[1] + '.webm'] };   /* 同名 MV（歌.mp3 + 歌.mp4） */
  }
  function headOk(url) {
    return fetch(url, { method: 'HEAD' }).then(function (r) { return r.ok ? url : ''; }).catch(function () { return ''; });
  }
  function probeSiblings(url) {
    var s = siblingsOf(url);
    if (!s) return Promise.resolve({ lrc: '', cover: '', mv: '' });
    return Promise.all([
      headOk(s.lrc),
      Promise.all(s.imgs.map(headOk)),
      Promise.all(s.mvs.map(headOk))
    ]).then(function (r) {
      var found = '', mv = '', i;
      for (i = 0; i < r[1].length; i++) { if (r[1][i]) { found = r[1][i]; break; } }
      for (i = 0; i < r[2].length; i++) { if (r[2][i]) { mv = r[2][i]; break; } }
      return { lrc: r[0], cover: found, mv: mv };
    }).catch(function () { return { lrc: '', cover: '', mv: '' }; });
  }

  /* ============ 卡片骨架（Apple Music 迷你条：左控制组 / 中封面+信息+进度 / 右时间+歌词） ============ */
  function buildCard() {
    var card = document.createElement('span');
    card.className = 'xa-card solo loading';
    card.setAttribute('data-xa', '1');
    card.innerHTML =
      '<span class="xa-shell">'
    +   '<span class="xa-row">'
    +     '<span class="xa-ctrl">'
    +       '<button type="button" class="xa-ib xa-sfl" aria-label="随机播放">' + ICON_SHUFFLE + '</button>'
    +       '<button type="button" class="xa-ib xa-prv" aria-label="上一首">' + ICON_PREV + '</button>'
    +       '<button type="button" class="xa-btn" aria-label="播放">'
    +         '<span class="xa-ic xa-ic-play">' + ICON_PLAY + '</span>'
    +         '<span class="xa-ic xa-ic-pause">' + ICON_PAUSE + '</span>'
    +       '</button>'
    +       '<button type="button" class="xa-ib xa-nxt" aria-label="下一首">' + ICON_NEXT + '</button>'
    +       '<button type="button" class="xa-ib xa-rpt" aria-label="循环播放">' + ICON_REPEAT + '</button>'
    +     '</span>'
    +     '<span class="xa-main">'
    +       '<span class="xa-art" role="button" tabindex="0" title="沉浸式全屏"'
    +         ' aria-label="沉浸式全屏播放">' + ICON_NOTE
    +         '<span class="xa-mv-badge" aria-hidden="true">MV</span></span>'
    +       '<span class="xa-meta"><span class="xa-title"></span><span class="xa-sub"></span></span>'
    +       '<span class="xa-prog"><span class="xa-tip"></span>'
    +         '<span class="xa-bar" role="slider" tabindex="0" aria-label="播放进度"'
    +           ' aria-valuemin="0" aria-valuemax="0" aria-valuenow="0">'
    +           '<span class="xa-fill"><i class="xa-thumb"></i></span>'
    +         '</span></span>'
    +     '</span>'
    +     '<span class="xa-side">'
    +       '<span class="xa-times"><span class="xa-cur">0:00</span><span class="xa-sl">/</span>'
    +         '<span class="xa-dur">--:--</span></span>'
    +       '<button type="button" class="xa-lrcbtn" aria-expanded="false">' + ICON_LRC + '<span>歌词</span></button>'
    +     '</span>'
    +   '</span>'
    +   '<span class="xa-lyr"><span class="xa-lyr-inner">'
    +     '<span class="xa-lyr-head"><span class="xa-lyr-title">歌词</span><span class="xa-lyr-by"></span>'
    +       '<span class="xa-lag" title="歌词对轴：歌词出现得太早，就点 ＋（显示的那句会往后推）">'
    +         '<button type="button" class="xa-lag-b" data-d="-1" aria-label="歌词提前 0.5 秒">−</button>'
    +         '<span class="xa-lag-v" title="点这里归零">0.0s</span>'
    +         '<button type="button" class="xa-lag-b" data-d="1" aria-label="歌词延迟 0.5 秒">＋</button>'
    +       '</span>'
    +       '<button type="button" class="xa-furi" aria-pressed="false" title="加注音（振假名）">振</button>'
    +       '<button type="button" class="xa-lyr-close" aria-label="收起歌词">' + ICON_X + '</button></span>'
    +     '<span class="xa-lyr-body"><span class="xa-lyr-list"></span></span>'
    +   '</span></span>'
    + '</span>';
    return card;
  }

  /* 只装了这一个 <audio> 的 <figure>/<p> 空壳 → 整个替换；否则把卡片插在 audio 原位置 */
  function hostToReplace(a) {
    var p = a.parentNode;
    if (!p || p.nodeType !== 1) return null;
    if (p.tagName !== 'FIGURE' && p.tagName !== 'P') return null;
    for (var i = 0; i < p.childNodes.length; i++) {
      var n = p.childNodes[i];
      if (n === a) continue;
      if (n.nodeType === 3 && !n.nodeValue.trim()) continue;
      if (n.nodeType === 1 && (n.tagName === 'BR' || n.tagName === 'SOURCE')) continue;
      return null;
    }
    return p;
  }

  function wrapAudio(a) {
    var card = buildCard();
    var host = hostToReplace(a);
    if (host && host.parentNode) host.parentNode.replaceChild(card, host);
    else if (a.parentNode) a.parentNode.insertBefore(card, a);
    else return null;
    card.appendChild(a);          /* 音频搬进卡片里，仍是原来那个元素 */
    initCard(card);
    return card;
  }

  /* ============ 初始化（幂等：read-mode 重写 innerHTML 后会被再次调用） ============ */
  function initCard(card) {
    if (card.__xaInit) return;
    var a = audioOf(card);
    if (!a) return;
    card.__xaInit = true;

    /* 原生控件藏起来，只保留播放能力 */
    a.removeAttribute('controls');
    a.removeAttribute('style');
    if (a.className.indexOf('xa-audio') < 0) a.className = (a.className ? a.className + ' ' : '') + 'xa-audio';
    if (!a.getAttribute('preload')) a.setAttribute('preload', 'metadata');

    var src = srcOf(a);
    var given = givenOf(a);
    card.__xaGiven = given;                     /* 手写的关键词：initCard / resolveMeta 都要用 */
    card.querySelector('.xa-title').textContent = given.title || titleOf(src);
    card.querySelector('.xa-sub').textContent = given.artist ? subOf(src, given) : subOf(src);
    if (card.__xaLag === undefined) { card.__xaLag = lagGet(card); lagPaint(card); }   /* 上次拧过的对轴 */

    bindAudio(card, a);
    bindUI(card, a);
    bindControls(card);
    syncDuration(card, a);
    setRatio(card, 0);
    paintTimes(card, a, 0);
    resolveMeta(card, a);            /* 内嵌 tag → 同名 .lrc / 同名图 → /api/audio-meta */
    setTimeout(function () { markMv(card); }, 0);   /* 整篇文章初始化完再配对 MV 角标 */
  }

  /* ============ 元数据主流程：内嵌 → 同名 → /api/audio-meta ============ */
  function coverSrc(u) { return '/api/img?u=' + encodeURIComponent(u); }

  /* 封面取色（Apple Music 那层跟着封面走的渐变底）：同源图才能读像素，跨域失败就保持默认色 */
  function tintFrom(card, img) {
    try {
      var n = 16, c = document.createElement('canvas');
      c.width = c.height = n;
      var g = c.getContext('2d');
      g.drawImage(img, 0, 0, n, n);
      var d = g.getImageData(0, 0, n, n).data, r = 0, gg = 0, b = 0, m = 0, i;
      for (i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        if (Math.min(d[i], d[i + 1], d[i + 2]) > 235) continue;   /* 近白不算 */
        if (Math.max(d[i], d[i + 1], d[i + 2]) < 26) continue;    /* 近黑不算 */
        r += d[i]; gg += d[i + 1]; b += d[i + 2]; m++;
      }
      if (m < 12) return;
      r = Math.round(r / m); gg = Math.round(gg / m); b = Math.round(b / m);
      var lift = function (v) { return Math.round(v * .62 + 255 * .38); };   /* 提亮，保证浅色/暗色都能看清 */
      card.style.setProperty('--xa-tint', lift(r) + ',' + lift(gg) + ',' + lift(b));
    } catch (e) {}
  }

  function setCover(card, url) {
    var art = card.querySelector('.xa-art');
    var img = art.querySelector('.xa-art-img');
    if (!img) {
      img = document.createElement('img');
      img.className = 'xa-art-img';
      img.alt = '';
      img.setAttribute('loading', 'lazy');
      img.setAttribute('decoding', 'async');
      art.appendChild(img);
    }
    img.onerror = function () {
      card.classList.remove('has-art');
      if (img.parentNode) img.parentNode.removeChild(img);
    };
    img.onload = function () { if (card.isConnected) tintFrom(card, img); };
    img.src = url;
    card.classList.add('has-art');
    if (FS.open && FS.card === card) fsSync(card);   /* 全屏开着时封面才到位 → 立刻补上 */
  }

  function applyMeta(card, a, info) {
    /* 有些来源（KASHI 库、内嵌 USLT、被当纯文本的同名 .lrc）整段其实就是 LRC：
       只要里面带时间轴，就升级成「带轴」处理 —— 否则会变成不滚动、不逐字的静态文本。 */
    if (!info.lines && info.plain) {
      var conv = plainToLines(info.plain);
      if (conv) { info.lines = conv; info.by = info.by || 'lrc'; }
    }
    var src = srcOf(a);
    if (info.cover && card.__xaCover !== info.cover) {
      card.__xaCover = info.cover;
      setCover(card, info.cover);
    }
    if (info.title) card.querySelector('.xa-title').textContent = info.title;
    if (info.title || info.artist) card.querySelector('.xa-sub').textContent = subOf(src, info);
    if (info.lines || info.plain) renderLyrics(card, a, info);
    if (FS.open && FS.card === card) fsSync(card);   /* 全屏开着时曲名 / 歌词才到位 → 立刻补上 */
  }

  function metaQuery(a, info) {
    var q = ['url=' + encodeURIComponent(srcOf(a))];
    if (info.title) q.push('title=' + encodeURIComponent(info.title));
    if (info.artist) q.push('artist=' + encodeURIComponent(info.artist));
    if (info.album) q.push('album=' + encodeURIComponent(info.album));
    var d = durOf(a);
    if (d) q.push('duration=' + Math.round(d));
    if (info.exact) q.push('exact=1');          /* 标题是手写的原话，别被第三方改写 */
    return '/api/audio-meta?' + q.join('&');
  }

  function resolveMeta(card, a) {
    if (card.__xaMeta) return;
    card.__xaMeta = true;
    var src = srcOf(a);
    if (!src) return;

    var info = { title: '', artist: '', album: '', cover: '', plain: '', lines: null, by: '', exact: false };
    var given = card.__xaGiven || givenOf(a);
    info.exact = !!given.title;                 /* 手写了歌名 → 让后端别再用第三方标题改写它 */

    Promise.all([
      tagOf(src),
      probeSiblings(src).catch(function () { return { lrc: '', cover: '', mv: '' }; })
    ]).then(function (r) {
      var tags = r[0] || {}, sib = r[1] || {};
      if (!card.isConnected) return;

      /* ① 文件内嵌 tag */
      if (tags.title) info.title = tags.title;
      if (tags.artist) info.artist = tags.artist;
      if (tags.album) info.album = tags.album;
      if (tags.coverUrl) info.cover = tags.coverUrl;
      if (tags.plainLyrics) info.plain = tags.plainLyrics;

      /* ★ 同名视频 = 这首歌自带的 MV（歌.mp3 旁边放 歌.mp4） */
      if (sib.mv) setMv(card, { kind: 'file', src: sib.mv, from: 'same' });

      /* ★ 手写关键词压过一切：tag / 文件名都不该盖掉用户写的那一行 */
      if (given.title) info.title = given.title;
      if (given.artist) info.artist = given.artist;
      if (given.album) info.album = given.album;

      /* ② 同名文件（歌词文件里的 [ti:] / [ar:] 也能当曲名歌手用） */
      var jobs = [];
      if (sib.cover && !info.cover) info.cover = sib.cover;
      if (sib.lrc) {
        jobs.push(fetch(sib.lrc).then(function (r2) { return r2.ok ? r2.text() : ''; })
          .catch(function () { return ''; })
          .then(function (text) {
            if (!text || !card.isConnected) return;
            var lrc = parseLrc(text);
            if (lrc.meta.ti && !info.title) info.title = lrc.meta.ti;
            if (lrc.meta.ar && !info.artist) info.artist = lrc.meta.ar;
            if (lrc.meta.al && !info.album) info.album = lrc.meta.al;
            if (lrc.items.length) {
              info.lines = lrc.items;
              if (!info.plain) info.plain = lrc.items.map(function (x) { return x.text; }).join('\n');
              info.by = info.by || 'lrc';
            }
          }));
      }
      return Promise.all(jobs);
    }).then(function () {
      if (!card.isConnected) return null;
      applyMeta(card, a, info);                     /* 内嵌 / 同名的先亮出来 */

      /* ③ 还缺封面或歌词 → 问后端（站内 KASHI → LRCLIB → iTunes/Deezer，KV 缓存） */
      var needCover = !info.cover, needLrc = !info.lines && !info.plain;
      if (!needCover && !needLrc) return null;
      var guessTitle = info.title || titleOf(srcOf(a));
      if (!given.title && !info.artist && /^(音频片段|音频|audio)$/i.test(guessTitle)) return null;
      if (guessTitle.length < 2) return null;
      /* ★ 后端两个搜索词都空就会直接 400（它没法搜）；又因为 metaQuery() 只带 info.*，
         以前这里用 guessTitle 判断「值不值得问」，却没把它带进 query ——
         于是「文件名能推断出歌名、但既没有内嵌 tag 也没有同名文件」的歌全部 400，
         封面和歌词一条都拿不到（控制台一屏 400）。
         文件名推断的名字不完美，但后端 titleCandidates() 还会再剥一次上传器前缀、
         unfoldJa() 再补一份正字候选，比空手问强得多。手写的关键词早就进了 info.title，不受影响。 */
      if (!info.title) info.title = guessTitle;

      card.__xaMetaAsked = true;
      if (window.__pubPanel) window.__pubPanel.meta('正在匹配封面 / 歌词…');   /* 借站内浮层报进度 */
      return fetch(metaQuery(a, info))
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })
        .then(function (d) {
          if (!d || !d.ok || !card.isConnected) return;
          if (d.cover && !info.cover) info.cover = coverSrc(d.cover);
          if (!info.lines && !info.plain) {
            if (d.synced) {
              var l = parseLrc(d.synced);
              if (l.items.length) { info.lines = l.items; info.by = info.by || 'lrclib'; }
              else if (d.synced.trim()) { info.plain = d.synced.trim(); info.by = info.by || 'lrclib'; }
            }
            if (!info.lines && !info.plain && d.plain) { info.plain = d.plain; info.by = info.by || 'lrclib'; }
          }
          if (d.title && (!info.title || info.title === titleOf(srcOf(a)))) info.title = d.title;
          if (d.artist && !info.artist) info.artist = d.artist;
          if (d.album && !info.album) info.album = d.album;
          applyMeta(card, a, info);
        });
    }).catch(function () {}).then(function () {
      card.__xaMetaDone = true;                  /* 兜底查完：歌词面板可以给「暂无歌词」了 */
      refreshLrcEmpty(card);
      if (card.__xaMetaAsked && window.__pubPanel) {
        var got = [];
        if (info.cover) got.push('封面');
        if (info.lines || info.plain) got.push('歌词');
        window.__pubPanel.metaDone(got.length
          ? ('已匹配到 ' + got.join(' + '))
          : '这首没找到封面 / 歌词 · 放同名文件最稳');
      }
    });
  }

  /* ============ 歌词渲染 / 跟随 ============ */
  /* 逐字拆分：英文单词/数字整块，其余逐字 —— 中英混排换行才正常 */
  function tokenize(text) {
    var re = /[A-Za-z0-9'\u2019]+|[\s\S]/g, out = [], m;
    while ((m = re.exec(text)) !== null) out.push(m[0]);
    return out;
  }
  /* ============ 振假名（复用站内那套 kuromoji：/api/kd/ 代理 + 边缘缓存） ============
     ★ 和 tts.js 的做法一致：只加载 kuromoji（首次约 9MB，之后走边缘缓存），
       自己 tokenize + reading → <ruby>；token 就当作逐字高亮的单位（日语里按「词」更自然）。
     ★ 只有歌词里出现假名（日文）才会去加载词典 —— 中文歌不会白白下 9MB。 */
  var KURO = null, KURO_P = null;
  var FURI_CK = 'xa-furi';                       /* 偏好记在 localStorage，下次打开歌词面板自动带上 */

  function furiPref() { try { return localStorage.getItem(FURI_CK) === '1'; } catch (e) { return false; } }
  function furiPrefSave(on) { try { localStorage.setItem(FURI_CK, on ? '1' : '0'); } catch (e) {} }

  function ensureKuro() {
    if (KURO) return Promise.resolve(KURO);
    if (KURO_P) return KURO_P;
    KURO_P = new Promise(function (resolve, reject) {
      function build() {
        try {
          window.kuromoji.builder({ dicPath: '/api/kd/' }).build(function (err, tk) {
            if (err || !tk) { KURO_P = null; reject(new Error('词典构建失败')); return; }
            KURO = tk;
            resolve(tk);
          });
        } catch (e) { KURO_P = null; reject(e); }
      }
      if (window.kuromoji) { build(); return; }
      var s = document.createElement('script');
      s.src = '/api/kd/kuromoji.js';
      s.onload = build;
      s.onerror = function () { KURO_P = null; reject(new Error('kuromoji 脚本加载失败')); };
      document.head.appendChild(s);
    });
    return KURO_P;
  }

  function kataToHira(s) {
    var o = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      o += (c >= 0x30a1 && c <= 0x30f6) ? String.fromCharCode(c - 0x60) : s[i];
    }
    return o;
  }
  var KANJI_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3005]/;
  /* ★ KANA_RE 定义在前面「双语 LRC」那一块（splitBilingual 也要用），别在这里重复声明 */

  /* 一行 → [{text, rt}]：只有含汉字的词才挂读音；拼接和原文对不上（空格被吞等）就返回 null 让调用方回退 */
  function rubyTokens(tk, text) {
    var toks = tk.tokenize(String(text || '')), out = [], joined = '', i;
    for (i = 0; i < toks.length; i++) {
      var t = toks[i], sf = t.surface_form || '';
      if (!sf) continue;
      var rd = t.reading || '';
      out.push({ text: sf, rt: (KANJI_RE.test(sf) && rd && rd !== '*') ? kataToHira(rd) : '' });
      joined += sf;
    }
    if (!out.length || joined !== text) return null;
    return out;
  }

  /* 取这一行的 token（只给振假名用）：开了注音 + 词典就绪 + 这行确实有假名，才走 kuromoji；
     否则按普通分词拆成没有读音的片段（逐字高亮已经去掉，拆开只是为了统一挂 ruby 的结构） */
  function tokensFor(card, text) {
    if (card.__xaFuri && KURO && KANA_RE.test(text || '')) {
      var map = card.__xaRuby || (card.__xaRuby = {});
      if (!map[text]) {
        map[text] = rubyTokens(KURO, text)
          || tokenize(text).map(function (t) { return { text: t, rt: '' }; });
      }
      return map[text];
    }
    return tokenize(text).map(function (t) { return { text: t, rt: '' }; });
  }

  /* 这份歌词里有没有日文（没假名就别去下词典了） */
  function hasJaLyric(card) {
    var list = card.querySelector('.xa-lyr-list');
    return !!(list && KANA_RE.test(list.textContent || ''));
  }

  /* 把一行按 token 拆成 .xa-w 片段（只有振假名会用到）；其它时候一行就是一行纯文本 */
  function markLine(el, text, toks) {
    if (!toks) toks = tokenize(text || ' ').map(function (t) { return { text: t, rt: '' }; });
    el.textContent = '';
    var frag = document.createDocumentFragment(), arr = [], i;
    for (i = 0; i < toks.length; i++) {
      var t = toks[i], node;
      if (t.rt) {                                /* 带读音 → ruby（rt 走基线之上，不占行高计算） */
        node = document.createElement('ruby');
        node.className = 'xa-w';
        node.appendChild(document.createTextNode(t.text));
        var rtEl = document.createElement('rt');
        rtEl.textContent = t.rt;
        node.appendChild(rtEl);
      } else {
        node = document.createElement('span');
        node.className = 'xa-w';
        node.textContent = t.text;
      }
      arr.push(node); frag.appendChild(node);
    }
    el.appendChild(frag);
    el.__xaToks = arr;
    el.classList.toggle('furi', arr.some(function (n) { return n.tagName === 'RUBY'; }));
  }
  function unmarkLine(el) {
    if (el && el.__xaToks) { el.textContent = el.__xaText || ''; el.__xaToks = null; }
  }

  /* 开了振假名：整份歌词都挂 ruby —— 只给「当前行」的话，没时间轴的歌词一个注音都看不到 */
  function markAllLines(card) {
    var els = card.querySelectorAll('.xa-lyr-line');
    for (var i = 0; i < els.length; i++) {
      if (els[i].__xaToks) unmarkLine(els[i]);
      markLine(els[i], els[i].__xaText, tokensFor(card, els[i].__xaText));
    }
  }

  /* 给某张卡片套 / 去掉振假名（词典没就绪也不会崩，只是退化成逐字拆分） */
  function applyFuri(card, on) {
    card.__xaFuri = !!on;
    var lyr = card.querySelector('.xa-lyr');
    if (lyr) lyr.classList.toggle('has-furi', !!on);
    var btn = card.querySelector('.xa-furi');
    if (btn) { btn.classList.toggle('on', !!on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); }

    var els = card.querySelectorAll('.xa-lyr-line'), i, el;
    for (i = 0; i < els.length; i++) {
      el = els[i];
      if (on) {
        if (el.__xaToks) unmarkLine(el);        /* 先还原：否则会沿用旧的「逐字」token，注音就看不到 */
        markLine(el, el.__xaText, tokensFor(card, el.__xaText));
      } else {
        if (el.__xaToks) unmarkLine(el);
        el.classList.remove('furi');
      }
    }
    if (card.classList.contains('lrc-open')) syncLrc(card, audioOf(card), true);  /* 行高变了，重新居中 */
    /* 全屏开着：注音状态变了，全屏那份歌词也得重建（结构 / 行高都变了，不重建就还是纯文本） */
    if (FS && FS.open && FS.card === card && FS.r) {
      FS.lyrRef = '\u0000';
      fsBuildLyr(card);
      FS.kvRef = null; FS.kvIdx = -2;
      fsKvPaint(card, true);
    }
  }

  /* 点「振」：第一次要下词典（约 9MB，之后走边缘缓存），所以给按钮一个「词典…」中间态 */
  function toggleFuri(card, btn) {
    if (card.__xaFuri) { furiPrefSave(false); applyFuri(card, false); return; }
    if (!hasJaLyric(card)) { btn.title = '这份歌词里没有假名，跳过注音'; return; }
    if (KURO) { furiPrefSave(true); applyFuri(card, true); return; }
    btn.disabled = true;
    btn.textContent = '词典…';
    ensureKuro().then(function () {
      btn.disabled = false;
      btn.textContent = '振';
      furiPrefSave(true);
      applyFuri(card, true);
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = '振';
      btn.title = '词典加载失败，稍后再试';
    });
  }

  /* 偏好为 on 时，展开歌词面板自动补上（没假名就什么都不做，不浪费流量） */
  function autoFuri(card) {
    if (card.__xaFuri || !hasJaLyric(card)) return;
    if (KURO) { applyFuri(card, true); return; }
    var btn = card.querySelector('.xa-furi');
    if (btn) btn.disabled = true;
    ensureKuro().then(function () {
      if (btn) btn.disabled = false;
      applyFuri(card, true);
    }).catch(function () {
      if (btn) { btn.disabled = false; btn.title = '词典加载失败，稍后再试'; }
    });
  }

  /* ============ 歌词对轴（LRC 整体偏了 2~3 秒时手动拧回来，按曲记住） ============
     正数 = 歌词延后显示（歌词出现得太早时点 ＋）；负数 = 歌词提前。 */
  var LAG_CK = 'xa-lrc-lag';
  function lagMapOf() { try { return JSON.parse(localStorage.getItem(LAG_CK)) || {}; } catch (e) { return {}; } }
  function lagKeyOf(card) {
    var a = audioOf(card);
    var s = a ? String(srcOf(a) || '').split('#')[0].split('?')[0] : '';
    return s.split('/').pop() || '';
  }
  function lagGet(card) {
    var v = lagMapOf()[lagKeyOf(card)];
    return (typeof v === 'number' && isFinite(v)) ? v : 0;
  }
  function lagSave(card, v) {
    var k = lagKeyOf(card);
    if (!k) return;
    try {
      var m = lagMapOf();
      if (v) m[k] = Math.round(v * 10) / 10; else delete m[k];
      var ks = Object.keys(m);
      if (ks.length > 40) ks.slice(0, ks.length - 40).forEach(function (x) { delete m[x]; });  /* 只留最近 40 首 */
      localStorage.setItem(LAG_CK, JSON.stringify(m));
    } catch (e) {}
  }
  function lagPaint(card) {
    var el = card.querySelector('.xa-lag-v');
    if (!el) return;
    var v = card.__xaLag || 0;
    el.textContent = (v > 0 ? '+' : '') + v.toFixed(1) + 's';
    el.classList.toggle('on', !!v);
  }
  function lagSet(card, a, v) {
    card.__xaLag = Math.max(-10, Math.min(10, Math.round(v * 10) / 10));
    lagSave(card, card.__xaLag);
    lagPaint(card);
    syncLrc(card, a, true);                      /* 立刻按新对轴重算当前行 */
  }

  /* 还没有歌词时给个说法：正在找 / 没找到（建议丢同名文件，最省事也最准） */
  function refreshLrcEmpty(card) {
    if (card.__xaLrc) return;                       /* 已经有歌词了，不用提示 */
    var list = card.querySelector('.xa-lyr-list');
    if (!list) return;
    var el = list.querySelector('.xa-lyr-empty');
    if (!el) {
      el = document.createElement('span');
      el.className = 'xa-lyr-empty';
      list.appendChild(el);
    }
    el.textContent = card.__xaMetaDone
      ? '暂无歌词 · 放一个同名 .lrc 在音频同目录就行'
      : '正在找歌词…';
  }

  /* 译文单独一行：不参与逐字高亮、也不注音（它本来就是中文，注了是错的），只是跟着主行变深浅 */
  function appendTrans(list, trans) {
    if (!trans) return;
    var tr = document.createElement('span');
    tr.className = 'xa-lyr-trans';
    tr.textContent = trans;
    list.appendChild(tr);
  }

  function renderLyrics(card, a, info) {
    if (card.__xaLrc) return;
    var list = card.querySelector('.xa-lyr-list');
    var lines = (info.lines && info.lines.length) ? info.lines : null;
    if (!lines && !info.plain) return;
    card.__xaLrc = true;
    var old = list.querySelector('.xa-lyr-empty');
    if (old) list.removeChild(old);

    var i;
    if (lines) {
      for (i = 0; i < lines.length; i++) {
        var el = document.createElement('span');
        el.className = 'xa-lyr-line';
        el.setAttribute('data-i', String(i));
        el.__xaText = lines[i].text || '';
        el.textContent = el.__xaText;
        list.appendChild(el);
        appendTrans(list, lines[i].trans);       /* 双语 LRC：译文排到原文下面（不参与逐字 / 注音） */
      }
      card.__xaLines = lines;
    } else {
      var arr = String(info.plain).replace(/\r/g, '').split('\n');
      for (i = 0; i < arr.length; i++) {
        var e2 = document.createElement('span');
        e2.className = 'xa-lyr-line plain';
        /* 解析不出时间轴、但行首还挂着 [00:12.34] 的，至少别把标签当正文显示 */
        var t2 = arr[i].replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, '').trim();
        var bi2 = splitBilingual(t2);            /* 纯文本里也可能藏着「原文 + 译文」同行 */
        e2.__xaText = (bi2 ? bi2.text : t2) || ' ';
        e2.textContent = e2.__xaText;
        list.appendChild(e2);
        appendTrans(list, bi2 && bi2.trans);
      }
      card.__xaLines = null;                      /* 纯文本歌词：不做逐行跟随 */
    }
    card.querySelector('.xa-lyr-by').textContent = info.by ? ('via ' + info.by) : (lines ? 'LRC' : '');
    card.classList.add('has-lrc');
    if (card.__xaFuri) markAllLines(card);        /* 已经在用注音 → 整份补上（只靠当前行会一个都看不到） */
    syncLrc(card, a, true);
  }

  /* 这句唱到第几行（-2 = 没有带轴歌词）；对轴偏移也在这儿算 */
  function lrcIndexAt(card, t) {
    var lines = card.__xaLines;
    if (!lines || !lines.length) return -2;
    t -= (card.__xaLag || 0);                   /* 歌词对轴：正数 = 那句往后推 */
    var idx = -1, i;
    for (i = 0; i < lines.length; i++) {
      if (lines[i].t < 0) continue;
      if (lines[i].t <= t + 0.15) idx = i; else break;
    }
    return idx;
  }

  function syncLrc(card, a, force, tExtra) {
    var lines = card.__xaLines;
    if (!lines || !lines.length) return;

    var t = (typeof tExtra === 'number') ? tExtra : ((a && a.currentTime) || 0);
    var idx = lrcIndexAt(card, t);
    /* ★ 这一句没变就直接走人：tick 是每帧调的，以前每帧都 querySelectorAll 一遍歌词 DOM */
    if (!force && idx === card.__xaLrcIdx) return;

    var body = card.querySelector('.xa-lyr-body');
    var els = body.querySelectorAll('.xa-lyr-line');
    if (!els.length) return;
    var i;
    card.__xaLrcIdx = idx;
    for (i = 0; i < els.length; i++) {
      els[i].classList.toggle('cur', i === idx);
      els[i].classList.toggle('past', i < idx);
    }
    card.__xaCurEl = (idx >= 0) ? els[idx] : null;
    /* ★ 逐行：这里只换「当前行」的高亮 + 居中，不再把当前行拆成字逐个点亮。
       开着振假名时整份歌词早在 markAllLines 里拆好了（ruby），也不用在这儿重建。 */
    if (card.classList.contains('lrc-open')) scrollLrc(card, body, card.__xaCurEl, force);
  }

  /* 把当前行滚到面板中间；用户手动滚过就先让位 4 秒，别跟他抢 */
  function scrollLrc(card, body, el, force) {
    if (!el) return;
    if (card.__xaClosing) return;               /* 收起动画中不滚 */
    if (!force && card.__xaUserScroll && (Date.now() - card.__xaUserScroll) < 4000) return;
    var h = el.offsetHeight;
    var sib = el.nextElementSibling;
    if (sib && sib.classList && sib.classList.contains('xa-lyr-trans')) h += sib.offsetHeight;
    var target = el.offsetTop - body.clientHeight / 2 + h / 2;
    var max = Math.max(0, body.scrollHeight - body.clientHeight);
    target = Math.max(0, Math.min(max, target));
    if (Math.abs(body.scrollTop - target) < 1) return;
    try { body.scrollTo({ top: target, behavior: REDUCED ? 'auto' : 'smooth' }); }
    catch (e) { body.scrollTop = target; }
  }

  function syncDuration(card, a) {
    var d = durOf(a), bar = card.querySelector('.xa-bar');
    if (!d) { card.classList.add('loading'); bar.setAttribute('aria-valuemax', '0'); return; }
    card.classList.remove('loading');
    card.querySelector('.xa-dur').textContent = fmtTime(d);
    bar.setAttribute('aria-valuemax', String(Math.round(d)));
    if (FS.open && FS.card === card) fsSync(card);
  }
  function setRatio(card, r) {
    var p = Math.max(0, Math.min(1, r || 0));
    card.querySelector('.xa-fill').style.width = (p * 100) + '%';
    card.querySelector('.xa-tip').style.left = (p * 100) + '%';
    card.querySelector('.xa-bar').setAttribute('aria-valuenow', String(Math.round(p * 100)));
  }
  function paintTimes(card, a, curSec) {
    var cur = (typeof curSec === 'number') ? curSec : (a.currentTime || 0);
    var d = durOf(a);
    card.querySelector('.xa-cur').textContent = fmtTime(cur);
    card.querySelector('.xa-bar').setAttribute('aria-valuetext',
      fmtTime(cur) + (d ? (' / ' + fmtTime(d)) : ''));
  }
  function setBtnState(card, playing) {
    var b = card.querySelector('.xa-btn');
    if (b) b.setAttribute('aria-label', playing ? '暂停' : '播放');
  }
  function failCard(card) {
    card.classList.add('error');
    card.classList.remove('playing', 'loading');
    card.querySelector('.xa-sub').textContent = '音频加载失败';
    card.querySelector('.xa-bar').setAttribute('aria-disabled', 'true');
  }
  /* 进度用 rAF 平滑推进（原生 timeupdate 只有 ~4Hz，看着会顿） */
  function tick(card) {
    var a = audioOf(card);
    if (!a || a.paused || !card.isConnected) { card.__xaRaf = 0; return; }
    var fs = FS.open && FS.card === card;
    if (fs) {
      /* 全屏盖住了卡片：卡片自己的进度条 / 歌词不必每帧重绘（看不见还白烧 CPU），
         只把「唱到第几句」算给全屏用；收起时 closeFs() 里 cardSync 一次补齐 */
      if (card.__xaLines && card.__xaLines.length) card.__xaLrcIdx = lrcIndexAt(card, a.currentTime || 0);
      fsSync(card);
    } else {
      /* 拖动中：进度条由手指决定，别在这儿覆盖它（以前的「推不动」就是这里抢的） */
      if (!card.classList.contains('dragging')) {
        var d = durOf(a);
        setRatio(card, d ? (a.currentTime / d) : 0);
        paintTimes(card, a);
      }
      syncLrc(card, a);
    }
    card.__xaRaf = requestAnimationFrame(function () { tick(card); });
  }
  function startTick(card) { if (!card.__xaRaf) card.__xaRaf = requestAnimationFrame(function () { tick(card); }); }
  function stopTick(card) { if (card.__xaRaf) { cancelAnimationFrame(card.__xaRaf); card.__xaRaf = 0; } }

  /* ============ 音频事件 ============ */
  function bindAudio(card, a) {
    if (a.__xaBound) return;
    a.__xaBound = true;

    a.addEventListener('loadedmetadata', function () {
      syncDuration(card, a); setRatio(card, 0); paintTimes(card, a, 0);
    });
    a.addEventListener('durationchange', function () { syncDuration(card, a); });
    a.addEventListener('timeupdate', function () {
      if (FS.open && FS.card === card) {                 /* 全屏开着：卡片不用画，只喂全屏 */
        if (card.__xaLines && card.__xaLines.length) card.__xaLrcIdx = lrcIndexAt(card, a.currentTime || 0);
        fsSync(card);
        return;
      }
      if (card.classList.contains('dragging')) return;
      var d = durOf(a);
      setRatio(card, d ? (a.currentTime / d) : 0);
      paintTimes(card, a);
      syncLrc(card, a);
    });
    a.addEventListener('play', function () {
      card.classList.add('playing');
      setBtnState(card, true);
      useMediaSession(card, a);
      startTick(card);
      if (FS.open && FS.card === card) fsSync(card);
    });
    a.addEventListener('pause', function () {
      card.classList.remove('playing');
      setBtnState(card, false);
      stopTick(card);
      if (FS.open && FS.card === card) fsSync(card);
    });
    a.addEventListener('ended', function () {
      stopTick(card);
      card.classList.remove('playing');
      setBtnState(card, false);
      if (FS.open && FS.card === card) fsSync(card);
      if (REPEAT === 'one') {                  /* 单曲循环 */
        try { a.currentTime = 0; } catch (e) {}
        var rp = a.play();
        if (rp && rp.catch) rp.catch(function () {});
        return;
      }
      setRatio(card, 0);
      paintTimes(card, a, 0);
      syncLrc(card, a, true);
      if (REPEAT === 'all') gotoStep(card, 1);  /* 列表循环：自动下一首 */
    });
    a.addEventListener('error', function () { failCard(card); });
  }

  /* ============ 同页多曲：随机 / 上一首 / 下一首 / 循环 ============ */
  var REPEAT = 'off';                 /* off → all → one，同一页共用一套 */

  /* 同一篇文章里的全部音频卡片，按出现顺序 */
  function cardsOf(card) {
    var box = card.parentNode;
    while (box && box.nodeType === 1 && !box.classList.contains('article')) box = box.parentNode;
    if (!box || box.nodeType !== 1) box = document.body;
    var all = box.querySelectorAll('.xa-card'), out = [], i;
    for (i = 0; i < all.length; i++) if (all[i].__xaInit) out.push(all[i]);
    return out;
  }

  /* 这篇文章的容器（和 cardsOf 同一套兜底：历史预览 / 阅读模式都在 .article 里） */
  function articleBox(card) {
    var box = card.parentNode;
    while (box && box.nodeType === 1 && !box.classList.contains('article')) box = box.parentNode;
    return (box && box.nodeType === 1) ? box : null;
  }

  /* ---- B站外链播放器：URL 参数统一改写 ----
     官方外链播放器认这些 QueryString（boolean 用 0 / 1）：autoplay / muted / danmaku / poster / t …
     ★ MV 背景：autoplay=1 + muted=1 —— 跨域 iframe 没法用 JS 调音量，只能靠 URL 参数；
       手机上也没有别的地方能关掉它的声音（2026-10-30 用户反馈）。
     ★ 正文嵌入：autoplay=0，避免一篇文章几个 B站 视频时打开页面就一起自动播。 */
  function biliUrl(src, opts) {
    if (!src || !/player\.bilibili\.com/i.test(src)) return src;
    opts = opts || {};
    try {
      var u = new URL(src, location.href);
      u.searchParams.set('danmaku', '0');
      u.searchParams.set('autoplay', opts.autoplay ? '1' : '0');
      if (opts.muted) u.searchParams.set('muted', '1');
      else u.searchParams.delete('muted');
      return u.toString();
    } catch (e) {
      /* 老浏览器没有 URL：退回粗暴拼接（别把原地址改坏） */
      var add = 'danmaku=0&autoplay=' + (opts.autoplay ? '1' : '0') + (opts.muted ? '&muted=1' : '');
      return src + (src.indexOf('?') < 0 ? '?' : '&') + add;
    }
  }

  /* ---- 标了 `#mv` 的块 = MV 素材，正文里不显示 ----
     ★ B站 iframe 必须把 src 换成 about:blank：`display:none` 的 iframe **照样会加载、自动播放**，
       一篇文章几个 MV 就会一起响（用户说的「群魔乱舞」）。原地址留在 `data-mv-src`，
       mvOf() 再拿它拼成静音版给全屏用；等到真的进 MV 才加载。
     ★ 幂等：read-mode / 历史预览会重建 innerHTML → markMv() 会再跑一遍。 */
  function hideMvBlocks(root) {
    var box = root || document;
    var blocks = box.querySelectorAll('[data-mv]');
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      b.classList.add('xa-mv-src');
      var fr = b.querySelectorAll('iframe');
      for (var k = 0; k < fr.length; k++) {
        var f = fr[k];
        if (f.getAttribute('data-mv-off') === '1') continue;
        var s = f.getAttribute('src');
        if (!s) continue;
        if (!f.getAttribute('data-mv-src')) f.setAttribute('data-mv-src', s);
        f.setAttribute('data-mv-off', '1');
        f.setAttribute('src', 'about:blank');       /* 卸载播放器 → 立刻止声 */
      }
      var vs = b.querySelectorAll('video');
      for (var j = 0; j < vs.length; j++) { try { vs[j].pause(); } catch (e) {} }
    }
  }

  /* 这首歌的 MV（三种来源，按优先级）：
     ① 同名视频（applyMeta 探测到就写进 card.__xaMv，歌.mp3 + 歌.mp4）
     ② 正文里**标了 `#mv`** 的视频（`<figure data-mv="1">`，视频本身就是 MV）
     ③ 正文里**标了 `#mv`** 的 B站 iframe（`<div data-mv="1">`）
     ★ 没标 `#mv` 的视频 / B站嵌入 = 正文里的独立内容，**绝不会**被拉进全屏当 MV。
       标记由 blog-md.js / admin.js / functions/blog/[slug].js 三处渲染器写进 `data-mv`，
       写文章时只要在那一行末尾加 ` #mv`。
     ★ 多个 MV 时按「这篇文章里第 n 首音频 ↔ 第 n 个标记过的视频 / B站」配对；
       实况照片 / 堆叠相册 / 网易云嵌入里的 video 不算。 */
  function mvOf(card) {
    if (card.__xaMv) return card.__xaMv;
    var box = articleBox(card);
    if (!box) return null;
    var arr = cardsOf(card), i = arr.indexOf(card);
    if (i < 0) return null;
    var vs = box.querySelectorAll('video'), list = [], k;
    for (k = 0; k < vs.length; k++) {
      if (!vs[k].closest('[data-mv]')) continue;      /* 没标 #mv → 正文独立视频，不当 MV */
      if (vs[k].closest('.lp, .stk, .embed, .xa-fs')) continue;
      var s = vs[k].getAttribute('src');
      if (!s) { var so = vs[k].querySelector('source'); s = so ? so.getAttribute('src') : ''; }
      if (s) list.push(s);
    }
    if (list[i]) return { kind: 'file', src: list[i], from: 'article' };
    var fr = box.querySelectorAll('iframe[data-mv-src], iframe[src*="player.bilibili.com"], iframe[src*="bilibili.com"]'), fl = [];
    for (k = 0; k < fr.length; k++) if (fr[k].closest('[data-mv]')) fl.push(fr[k]);
    if (fl[i]) {
      /* 正文里那块 iframe 的 src 已经被 hideMvBlocks() 换成 about:blank，
         真实地址在 data-mv-src；拼成「自动播 + 静音」的地址交给全屏 */
      var bs = fl[i].getAttribute('data-mv-src') || fl[i].getAttribute('src') || '';
      if (bs) return { kind: 'bili', src: biliUrl(bs, { autoplay: 1, muted: true }), from: 'bili' };
    }
    return null;
  }

  /* 标记「这首歌有 MV」：卡片封面右下角徽标 + 全屏里立刻可用 */
  function setMv(card, mv) {
    if (!card || !mv || !mv.src) return;
    card.__xaMv = mv;
    card.classList.add('has-mv');
    if (FS.open && FS.card === card) {
      FS.mv = mv;
      FS.mvOn = true;
      syncMvUI();
      fsMvShow(true);                       /* MV 是背景层，跟当前视图无关 */
    }
  }

  /* 光有 mvOf() 还不够：卡片要在列表里就显示 MV 角标，所以初始化完主动标一次。
     ★ 用 setTimeout(0) 是因为要等整篇文章的音频卡片 / 视频卡片都初始化完，
       否则 cardsOf() 里的序号对不上，会把第 1 首歌配到别人的 MV。
     ★ 顺手把正文里的 MV 素材摘掉（幂等）：video 卡片是 article-video.js 之后才包出来的，
       这里再跑一遍才能把新卡片也盖上。 */
  function markMv(card) {
    if (!card || !card.isConnected) return;
    hideMvBlocks(articleBox(card) || document);
    if (card.__xaMv || mvOf(card)) card.classList.add('has-mv');
  }
  function switchTo(card, target) {
    if (!target || target === card) return;
    var ta = audioOf(target);
    if (!ta) return;
    var cur = audioOf(card);
    if (cur && !cur.paused) { try { cur.pause(); } catch (e) {} }
    try { target.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' }); } catch (e) {}
    var p = ta.play();
    if (p && p.catch) p.catch(function () { failCard(target); });
  }
  function gotoStep(card, dir) {
    var arr = cardsOf(card);
    if (arr.length < 2) return;
    var i = arr.indexOf(card);
    if (i < 0) return;
    switchTo(card, arr[(i + dir + arr.length) % arr.length]);
  }
  function randomCard(card) {
    var arr = cardsOf(card);
    if (arr.length < 2) return;
    var pool = [], i;
    for (i = 0; i < arr.length; i++) if (arr[i] !== card) pool.push(arr[i]);
    switchTo(card, pool[Math.floor(Math.random() * pool.length)]);
  }
  function syncRepeatUI() {
    var btns = document.querySelectorAll('.xa-card .xa-rpt, .xa-fs-rpt');
    for (var i = 0; i < btns.length; i++) {
      var one = REPEAT === 'one';
      btns[i].classList.toggle('on', REPEAT !== 'off');
      btns[i].classList.toggle('one', one);
      btns[i].setAttribute('aria-label', one ? '单曲循环' : (REPEAT === 'all' ? '列表循环' : '循环播放'));
      btns[i].setAttribute('aria-pressed', REPEAT !== 'off' ? 'true' : 'false');
    }
  }
  function bindControls(card) {
    if (card.__xaCtl) return;
    card.__xaCtl = true;
    var c = card.querySelector('.xa-ctrl');
    if (!c) return;
    var sfl = c.querySelector('.xa-sfl'), prv = c.querySelector('.xa-prv'),
        nxt = c.querySelector('.xa-nxt'), rpt = c.querySelector('.xa-rpt');
    sfl.addEventListener('click', function () { randomCard(card); });
    prv.addEventListener('click', function () { gotoStep(card, -1); });
    nxt.addEventListener('click', function () { gotoStep(card, 1); });
    rpt.addEventListener('click', function () {
      REPEAT = REPEAT === 'off' ? 'all' : (REPEAT === 'all' ? 'one' : 'off');
      syncRepeatUI();
    });
  }

  /* 一次只播一个：别的卡片里的音频自动暂停（评论区的语音气泡不受影响）；
     全屏开着时换歌（上一首 / 下一首 / 列表循环自动下一首）→ 只把 FS 重新绑到新卡片上，不关全屏 */
  document.addEventListener('play', function (e) {
    var a = e.target;
    if (!a || a.tagName !== 'AUDIO' || !a.closest || !a.closest('.xa-card')) return;
    var card = a.closest('.xa-card');
    document.querySelectorAll('.xa-card audio').forEach(function (o) {
      if (o !== a && !o.paused) { try { o.pause(); } catch (err) {} }
    });
    if (!FS.open) return;
    if (FS.card !== card) fsBindCard(card);
    fsSync(card);
  }, true);

  /* 系统播放中心（锁屏 / 耳机按键）—— 不支持就静默跳过 */
  function useMediaSession(card, a) {
    if (!('mediaSession' in navigator) || typeof window.MediaMetadata !== 'function') return;
    try {
      var au = document.querySelector('.post-author-row a');
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: card.querySelector('.xa-title').textContent || '音频',
        artist: (au && au.textContent.trim()) || 'zhaosotsu',
        album: 'zhaosotsu.com',
        artwork: [{ src: '/gemini-svg.svg', sizes: '512x512', type: 'image/svg+xml' }]
      });
    } catch (e) {}
    var acts = {
      play: function () { var p = a.play(); if (p && p.catch) p.catch(function () {}); },
      pause: function () { a.pause(); },
      seekbackward: function (d) {
        var s = (d && d.seekOffset) || 10;
        a.currentTime = Math.max(0, (a.currentTime || 0) - s);
      },
      seekforward: function (d) {
        var s = (d && d.seekOffset) || 10;
        a.currentTime = Math.min(durOf(a) || 1e9, (a.currentTime || 0) + s);
      },
      /* 耳机 / 锁屏上的上一首 / 下一首：跟全屏里那两颗键走同一条路径（同页多曲时才有意义） */
      previoustrack: function () { gotoStep(card, -1); },
      nexttrack: function () { gotoStep(card, 1); },
      seekto: function (d) {
        if (!d || typeof d.seekTime !== 'number') return;
        try { a.currentTime = Math.max(0, Math.min(durOf(a) || 1e9, d.seekTime)); } catch (e2) {}
      }
    };
    for (var k in acts) {
      if (!Object.prototype.hasOwnProperty.call(acts, k)) continue;
      try { navigator.mediaSession.setActionHandler(k, acts[k]); } catch (e) {}
    }
  }

  /* ============ 沉浸式全屏：点封面 → 封面从原位放大撑满（iOS 主屏幕那种） ============
     设计要点：
     · 全站只有一份 DOM（挂 <body>，跨卡片复用），FS.card = 当前这张卡片；
     · 打开 / 收起是 FLIP：把大封面先 translate+scale 到卡片里那个小封面的位置，
       下一帧还原成「撑满」—— 所以 .xa-fs-art 必须 transform-origin:top left；
     · 全屏里切歌（上一首 / 下一首 / 自动下一首）**不关全屏**：由 document 上的 play
       捕获句柄把 FS 重新绑到新卡片上，封面淡入淡出，于是可以躺着连着听；
     · 卡片被 read-mode / article-history 重建后 old card 会失联 → fsSync 里检测到就自己收起。 */
  var FS = { el: null, r: null, card: null, open: false, imgSrc: '\u0000', flight: 0,
             title: '\u0000', sub: '\u0000', pct: -1, cur: '\u0000', dur: '\u0000', playing: null,
             dragP: null, dragT: null, dom: null,
             mode: 'cover', lastMode: 'lyr', kvRef: null, kvIdx: -2,
             mv: null, mvOn: false,
             lyrRef: null, lyrEls: null, lyrIdx: -2, lyrUserScroll: 0 };

  function buildFs() {
    var el = document.createElement('div');
    el.className = 'xa-fs';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '沉浸式播放');
    /* ★ 结构（2026-10-30 重排）：
       .xa-fs-art（氛围底：封面铺满 + 模糊；没有封面时中间放音符）
       .xa-fs-scrim（上下渐变，保证字看得清）
       .xa-fs-coverwrap > .xa-fs-cover（给人看的清晰封面卡，也是 FLIP 动画的主角）
       .xa-fs-lyrwrap（歌词视图，整块从顶部铺到控制条上方，默认藏着，点封面/圆钮切换）
       .xa-fs-top（顶部信息条：曲名·歌手 + 右上角退出 ×）
       .xa-fs-sheet（底部毛玻璃控制条：只剩进度 + 一排控制键）
       .xa-fs-dock（最底下一排：歌词 / KTV ｜ MV / 注音）
       ★ 封面卡不能挂 CSS 入场动画：动画里的 transform 优先级高于内联样式，会把 FLIP 量出来的坐标带跑偏。 */
    el.innerHTML =
      '<div class="xa-fs-art">' + ICON_NOTE + '</div>'
    + '<div class="xa-fs-mv">'
    +   '<video class="xa-fs-mvvid" muted playsinline preload="none" aria-hidden="true"></video>'
    +   '<iframe class="xa-fs-mvbili" title="B站 MV" loading="lazy" scrolling="no" frameborder="no" tabindex="-1"></iframe>'
    + '</div>'
    + '<div class="xa-fs-scrim" aria-hidden="true"></div>'
    + '<div class="xa-fs-coverwrap"><div class="xa-fs-cover" role="button" tabindex="0"'
    +   ' aria-label="看歌词">' + ICON_NOTE + '</div></div>'
    + '<div class="xa-fs-lyrwrap"><div class="xa-fs-lyrlist"></div></div>'
    + '<div class="xa-fs-kv">'
    +   '<span class="xa-fs-kv-cur"></span>'
    +   '<span class="xa-fs-kv-trans"></span>'
    +   '<span class="xa-fs-kv-next"></span>'
    + '</div>'
    /* 顶部信息条：曲名·歌手在左，退出在右（MV 铺满整屏时也能一眼找到出口） */
    + '<div class="xa-fs-top">'
    +   '<div class="xa-fs-meta"><span class="xa-fs-title"></span><span class="xa-fs-sub"></span></div>'
    +   '<button type="button" class="xa-fs-close" aria-label="退出全屏" title="退出全屏">' + ICON_X + '</button>'
    + '</div>'
    + '<div class="xa-fs-sheet">'
    +   '<div class="xa-fs-prog"><span class="xa-fs-cur">0:00</span>'
    +     '<span class="xa-fs-bar" role="slider" tabindex="0" aria-label="播放进度"'
    +       ' aria-valuemin="0" aria-valuemax="0" aria-valuenow="0">'
    +       '<span class="xa-fs-fill"><i class="xa-fs-thumb"></i></span>'
    +     '</span>'
    +     '<span class="xa-fs-dur">-0:00</span></div>'
    +   '<div class="xa-fs-ctrl">'
    +     '<button type="button" class="xa-fs-ib xa-fs-sfl" aria-label="随机播放">' + ICON_SHUFFLE + '</button>'
    +     '<button type="button" class="xa-fs-ib xa-fs-prv" aria-label="上一首">' + ICON_PREV + '</button>'
    +     '<button type="button" class="xa-fs-ib xa-fs-play" aria-label="播放">'
    +       '<span class="xa-ic xa-ic-play">' + ICON_PLAY + '</span>'
    +       '<span class="xa-ic xa-ic-pause">' + ICON_PAUSE + '</span></button>'
    +     '<button type="button" class="xa-fs-ib xa-fs-nxt" aria-label="下一首">' + ICON_NEXT + '</button>'
    +     '<button type="button" class="xa-fs-ib xa-fs-rpt" aria-label="循环播放">' + ICON_REPEAT + '</button>'
    +   '</div>'
    + '</div>'
    + '<div class="xa-fs-dock">'
    +   '<div class="xa-fs-modes">'
    +     '<button type="button" class="xa-fs-db xa-fs-lyrbtn" aria-label="歌词"'
    +       ' aria-pressed="false" title="逐行歌词">' + ICON_LRC + '<span class="xa-fs-dbl">歌词</span></button>'
    +     '<button type="button" class="xa-fs-db xa-fs-ktvbtn" aria-label="KTV 模式"'
    +       ' aria-pressed="false" title="KTV 大字双行字幕"><span class="xa-fs-dbl">KTV</span></button>'
    +   '</div>'
    +   '<div class="xa-fs-acts">'
    +     '<button type="button" class="xa-fs-db xa-fs-mvbtn" aria-label="MV 背景"'
    +       ' aria-pressed="false" title="用 MV 当背景" hidden><span class="xa-fs-dbl">MV</span></button>'
    +     '<button type="button" class="xa-fs-db xa-fs-furibtn" aria-label="注音"'
    +       ' aria-pressed="false" title="给歌词加注音（振假名）"><span class="xa-fs-dbl">注音</span></button>'
    +   '</div>'
    + '</div>';
    return el;
  }

  function fsMount() {
    if (FS.el && FS.el.isConnected) return;
    FS.el = buildFs();
    document.body.appendChild(FS.el);
    FS.imgSrc = '\u0000';
    FS.dom = null; FS.playing = null;
    FS.mode = 'cover'; FS.kvRef = null; FS.kvIdx = -2;
    FS.mv = null; FS.mvOn = false;
    FS.lyrRef = '\u0000'; FS.lyrEls = null; FS.lyrIdx = -2;
    FS.r = {
      art: FS.el.querySelector('.xa-fs-art'),
      bg: null,
      cover: FS.el.querySelector('.xa-fs-cover'),
      img: null,
      mv: FS.el.querySelector('.xa-fs-mv'),
      mvVid: FS.el.querySelector('.xa-fs-mvvid'),
      mvFrame: FS.el.querySelector('.xa-fs-mvbili'),
      lyrlist: FS.el.querySelector('.xa-fs-lyrlist'),
      lyractive: FS.el.querySelector('.xa-fs-lyrbtn'),
      ktvbtn: FS.el.querySelector('.xa-fs-ktvbtn'),
      mvbtn: FS.el.querySelector('.xa-fs-mvbtn'),
      furibtn: FS.el.querySelector('.xa-fs-furibtn'),
      kvCur: FS.el.querySelector('.xa-fs-kv-cur'),
      kvNext: FS.el.querySelector('.xa-fs-kv-next'),
      kvTrans: FS.el.querySelector('.xa-fs-kv-trans'),
      title: FS.el.querySelector('.xa-fs-title'),
      sub: FS.el.querySelector('.xa-fs-sub'),
      bar: FS.el.querySelector('.xa-fs-bar'),
      fill: FS.el.querySelector('.xa-fs-fill'),
      cur: FS.el.querySelector('.xa-fs-cur'),
      dur: FS.el.querySelector('.xa-fs-dur'),
      play: FS.el.querySelector('.xa-fs-play'),
      sfl: FS.el.querySelector('.xa-fs-sfl'),
      prv: FS.el.querySelector('.xa-fs-prv'),
      nxt: FS.el.querySelector('.xa-fs-nxt'),
      rpt: FS.el.querySelector('.xa-fs-rpt')
    };
    fsBindEvents();
    syncMvUI();                     /* 新挂载时先把 MV 按钮藏起来（fade 由 fsBindCard 决定） */
  }

  /* 封面换 URL 时做一次淡入（换歌 / 封面迟到加载 / 接口兜底都走这里）。
     ★ 两层一起喂：`.xa-fs-bg` 是模糊氛围底，`.xa-fs-cover` 是给人看的那张清晰封面卡。
       没有封面就只留渐变底 + 音符图标，别把破图挂上去 */
  function fsArt(src) {
    var r = FS.r;
    if (!src) {
      FS.el.classList.remove('has-cover');
      if (r.img) {
        r.img.onload = r.img.onerror = null;
        if (r.img.parentNode) r.img.parentNode.removeChild(r.img);
        r.img = null;
      }
      if (r.bg) {
        r.bg.onload = r.bg.onerror = null;
        if (r.bg.parentNode) r.bg.parentNode.removeChild(r.bg);
        r.bg = null;
      }
      return;
    }
    FS.el.classList.add('has-cover');
    if (!r.img) {
      r.img = document.createElement('img');
      r.img.alt = '';
      r.img.className = 'xa-fs-coverimg';
      r.cover.appendChild(r.img);
    }
    if (!r.bg) {
      r.bg = document.createElement('img');
      r.bg.alt = '';
      r.bg.className = 'xa-fs-bg';
      r.bg.setAttribute('aria-hidden', 'true');
      r.art.insertBefore(r.bg, r.art.firstChild);
    }
    var im = r.img, bg = r.bg;
    if (im.getAttribute('src') !== src) {
      im.classList.remove('on');
      im.onload = function () { im.classList.add('on'); };
      im.onerror = function () { fsArt(''); };         /* 破图：连氛围底一起撤掉 */
      im.setAttribute('src', src);
      if (im.complete && im.naturalWidth) im.classList.add('on');
    }
    if (bg.getAttribute('src') !== src) {
      bg.classList.remove('on');
      bg.onload = function () { bg.classList.add('on'); };
      bg.onerror = function () { bg.classList.remove('on'); };
      bg.setAttribute('src', src);
      if (bg.complete && bg.naturalWidth) bg.classList.add('on');
    }
  }

  /* 换绑到某张卡片（打开时 / 换歌时）：标题、封面、歌词、切歌键的显隐都在这儿置脏 */
  function fsBindCard(card) {
    FS.card = card;
    FS.title = FS.sub = FS.imgSrc = '\u0000';
    FS.pct = -1; FS.cur = FS.dur = '\u0000'; FS.playing = null; FS.kvRef = null; FS.kvIdx = -2;
    /* ★ 每帧都要读的标题 / 副标题 / 封面元素先存好，别在 rAF 里反复 querySelector */
    FS.dom = {
      title: card.querySelector('.xa-title'),
      sub: card.querySelector('.xa-sub'),
      art: card.querySelector('.xa-art-img')
    };
    FS.lyrRef = '\u0000'; FS.lyrEls = null; FS.lyrIdx = -2;  /* 歌词整份重建（哨兵：卡片没有带轴歌词时也要重建一次） */
    var multi = cardsOf(card).length > 1;                    /* 一篇文章只有一首歌 → 收起切歌 / 循环键 */
    var disp = multi ? '' : 'none';
    FS.el.classList.toggle('solo', !multi);                  /* 单曲：播放键居中 */
    FS.r.sfl.style.display = disp;
    FS.r.prv.style.display = disp;
    FS.r.nxt.style.display = disp;
    FS.r.rpt.style.display = disp;
    fsFuriBtn(card);                                      /* 注音键跟着卡片走（偏好是同一份） */
    syncRepeatUI();                                       /* 循环键的 on/one 跟卡片上那排共用一套状态 */
    FS.mv = mvOf(card);                                   /* 换歌：MV 也跟着换（同名视频 / 正文视频 / B站） */
    FS.mvOn = !!FS.mv;
    syncMvUI();
    fsMvShow(true);                                       /* 换歌：MV 源立刻跟着换（与视图无关） */
  }

  /* 每帧刷新（tick / timeupdate / 事件里都会调）：所有写入都先比一遍，
     免得 60fps 下把同一个字符串反复塞进 DOM */
  function fsSync(card) {
    if (!FS.el || !FS.open || FS.card !== card) return;
    if (!card.isConnected) { closeFs(); return; }        /* 卡片被 rebuild 了 → 自己收起 */
    var a = audioOf(card), r = FS.r;
    if (!a) return;
    var dom = FS.dom;
    if (!dom || !dom.title || !dom.title.isConnected) {
      dom = FS.dom = {
        title: card.querySelector('.xa-title'),
        sub: card.querySelector('.xa-sub'),
        art: card.querySelector('.xa-art-img')
      };
    }

    var ti = (dom.title && dom.title.textContent) || '';
    if (ti !== FS.title) { FS.title = ti; r.title.textContent = ti; }
    var sub = (dom.sub && dom.sub.textContent) || '';
    if (sub !== FS.sub) { FS.sub = sub; r.sub.textContent = sub; }

    var im = dom.art;
    if (!im || !im.isConnected) im = dom.art = card.querySelector('.xa-art-img');
    var src = im ? (im.currentSrc || im.getAttribute('src') || '') : '';
    if (src !== FS.imgSrc) {
      FS.imgSrc = src;
      fsArt(src);
    }

    var playing = !a.paused;
    if (playing !== FS.playing) {                        /* aria / class 只在状态真的变了时写 */
      FS.playing = playing;
      r.play.setAttribute('aria-label', playing ? '暂停' : '播放');
      FS.el.classList.toggle('playing', playing);
    }

    var d = durOf(a), t = a.currentTime || 0, drag = (FS.dragP !== null);
    var p = drag ? FS.dragP : (d ? Math.max(0, Math.min(1, t / d)) : 0);
    var pc = Math.round(p * 1000) / 10;
    if (pc !== FS.pct) {
      FS.pct = pc;
      r.fill.style.width = pc + '%';
      r.bar.setAttribute('aria-valuenow', String(Math.round(pc)));
    }
    var tv = fmtTime(drag ? FS.dragT : t);
    if (tv !== FS.cur) { FS.cur = tv; r.cur.textContent = tv; }
    /* 右侧显示「还剩多久」（iOS 就是 -1:18 这种）：拖动时跟着预览走 */
    var dv = d ? ('-' + fmtTime(Math.max(0, d - (drag ? FS.dragT : t)))) : '-0:00';
    if (dv !== FS.dur) {
      FS.dur = dv;
      r.dur.textContent = dv;
      r.bar.setAttribute('aria-valuemax', String(Math.round(d)));
    }

    /* 歌词：整份搬进全屏（换歌 / 歌词迟到都靠这一句重建），只切「当前行」的高亮 + 居中 */
    if (card.__xaLines !== FS.lyrRef) fsBuildLyr(card);
    fsMarkLyr((typeof card.__xaLrcIdx === 'number') ? card.__xaLrcIdx : -1, false);

    /* KTV 视图只有两句字幕：换句时才重写（fsKvPaint 内部按 idx / lines 引用缓存） */
    if (FS.mode === 'ktv') fsKvPaint(card, false);
    /* MV 跟着音频走（静音、漂移才纠正）—— 跟视图无关，开着就要喂进度 */
    if (FS.mvOn) fsMvTick(card, a);
  }

  /* ---- 全屏里的歌词（KTV 逐行）----
     ★ 跟卡片歌词共用 tokensFor() / markLine()：开了振假名就同样挂 <ruby><rt>。
       以前这里直接 el.textContent = ...，所以卡片上有注音、全屏里一个都没有。
     ★ 没开注音时保持纯文本（不为每行拆成几十个 span —— 50 行歌词会多出几千个节点）。 */
  function fsLineText(el, card, text) {
    if (!el) return;
    if (!text) {                       /* 空串（比如上一句不存在）就留空，别塞任何占位字符 */
      el.textContent = '';
      el.__xaToks = null;
      el.classList.remove('furi');
      return;
    }
    if (card && card.__xaFuri) { markLine(el, text, tokensFor(card, text)); return; }
    el.textContent = text;
    el.__xaToks = null;
    el.classList.remove('furi');
  }

  /* ---- KTV 视图：纯黑底 + 双行字幕 ----
     第一行 = 正在唱的这句（蓝字白描边、最大最亮），第二行 = 下一句预告（小一号、更淡）。
     ★ 2026-10-30 改：原来显示的是「上一句 + 当前句」，用户反馈「下一句不显示、只看到上一句」——
       看歌词关心的是接下来唱什么，所以换成「当前句 + 下一句」。
     ★ 不带时间轴 / 间奏的行不显示任何占位字符（用户明确要求：不要音符、也不要「按字数推算间奏」那套）。
     ★ 不复用 .xa-fs-lyrlist：这里只要两行，换句才写 DOM，比滚动整份列表省；
       振假名走同一套 fsLineText（开注音就有 ruby）。 */
  function fsKvPaint(card, force) {
    var r = FS.r;
    if (!r || !r.kvCur) return;
    var lines = card && card.__xaLines;
    var idx = (card && typeof card.__xaLrcIdx === 'number') ? card.__xaLrcIdx : -1;
    if (!force && (lines || null) === FS.kvRef && idx === FS.kvIdx) return;
    FS.kvRef = lines || null;
    FS.kvIdx = idx;

    if (!lines || !lines.length) {
      fsLineText(r.kvCur, card, '');
      fsLineText(r.kvNext, card, card && card.__xaMetaDone ? '暂无歌词' : '正在找歌词…');
      if (r.kvTrans) { r.kvTrans.textContent = ''; r.kvTrans.classList.remove('on'); }
      return;
    }
    /* 前奏还没开唱：先把第一句当当前句亮出来（和原来一样） */
    var ci = idx >= 0 ? idx : 0;
    var cur = lines[ci] || {};
    /* 下一句：跳过 LRC 里的空行（间奏经常就是一行只有时间轴的空文本） */
    var ni = ci + 1;
    while (ni < lines.length && !lines[ni].text) ni++;
    var next = ni < lines.length ? (lines[ni] || {}) : {};
    fsLineText(r.kvCur, card, cur.text || '');
    fsLineText(r.kvNext, card, next.text || '');
    if (r.kvTrans) {
      var tr = cur.trans || '';
      r.kvTrans.textContent = tr;
      r.kvTrans.classList.toggle('on', !!tr);
    }
  }

  /* ============ MV（全屏背景，2026-10-30 新增） ============
     来源见 mvOf()；这里只管「显示 / 隐藏 / 跟音频对齐」：
     · 文件视频：静音 + 跟随音频 currentTime（漂移 > 0.45s 才 seek，避免每帧抖）
     · B站 iframe：跨域拿不到时间，只做展示（不自动播、也不做同步）
     · 只在 KTV 视图里显示；切到封面 / 歌词就隐藏并暂停，省电省流量 */
  function syncMvUI() {
    var b = FS.r && FS.r.mvbtn;
    if (b) {
      b.hidden = !FS.mv;
      b.classList.toggle('on', !!(FS.mv && FS.mvOn));
      b.setAttribute('aria-pressed', (FS.mv && FS.mvOn) ? 'true' : 'false');
      b.title = FS.mv ? (FS.mvOn ? '关掉 MV 背景' : '用 MV 当背景') : '这首歌没有 MV';
    }
    if (FS.el) FS.el.classList.toggle('has-mv', !!FS.mv);
  }
  function fsMvSrc() {
    var r = FS.r, mv = FS.mv;
    if (!r || !r.mv || !r.mvVid || !r.mvFrame) return;
    var v = r.mvVid, f = r.mvFrame, box = r.mv;
    if (!mv) {
      if (!v.paused) v.pause();
      if (v.getAttribute('src')) { v.removeAttribute('src'); try { v.load(); } catch (e) {} }
      if (f.getAttribute('src')) f.removeAttribute('src');
      box.classList.remove('bili');
      return;
    }
    if (mv.kind === 'bili') {
      if (!v.paused) v.pause();
      if (v.getAttribute('src')) { v.removeAttribute('src'); try { v.load(); } catch (e) {} }
      if (f.getAttribute('src') !== mv.src) f.setAttribute('src', mv.src);
      box.classList.add('bili');
      return;
    }
    if (f.getAttribute('src')) f.removeAttribute('src');
    box.classList.remove('bili');
    if (v.getAttribute('src') !== mv.src) {
      v.setAttribute('src', mv.src);
      v.muted = true;
      v.loop = false;
      try { v.load(); } catch (e) {}
    }
  }
  function fsMvShow(on) {
    if (!FS.el) return;
    /* ★ 2026-10-30：不再要求 `FS.mode === 'ktv'` —— MV 是独立背景层，
       封面 / 歌词 / KTV 三种视图都能铺（不然用户点了 MV 还得再点 KTV 才看得见画面）。 */
    var show = !!(on && FS.mv && FS.mvOn);
    FS.el.classList.toggle('mv-on', show);
    if (!show) {
      var v0 = FS.r && FS.r.mvVid;
      if (v0 && !v0.paused) v0.pause();
      /* B站 iframe 在 display:none 里照样会响 → 隐藏时直接把 src 摘掉（视频只暂停，留着下次快） */
      var f0 = FS.r && FS.r.mvFrame;
      if (f0 && f0.getAttribute('src')) f0.removeAttribute('src');
      return;
    }
    fsMvSrc();
    if (!FS.mv || FS.mv.kind !== 'file') return;
    var v = FS.r && FS.r.mvVid, a = FS.card && audioOf(FS.card);
    if (!v || !a) return;
    if (v.readyState >= 1) { try { v.currentTime = a.currentTime || 0; } catch (e) {} }
    if (!a.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
  }
  function fsMvTick(card, a) {
    if (!FS.mv || FS.mv.kind !== 'file' || !FS.mvOn) return;
    var v = FS.r && FS.r.mvVid;
    if (!v || !a || !v.getAttribute('src')) return;
    var t = a.currentTime || 0, d = v.duration || 0;
    if (v.readyState >= 1) {
      /* 视频比音频短（MV 剪过 / 音频带尾巴）：停在末帧，别再 play，否则会从头循环抖 */
      if (d && t >= d - 0.2) {
        if (!v.paused) v.pause();
        return;
      }
      if (Math.abs(v.currentTime - t) > 0.45) { try { v.currentTime = t; } catch (e) {} }
    }
    if (!a.paused && v.paused) {
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
    } else if (a.paused && !v.paused) {
      v.pause();
    }
  }

  function fsBuildLyr(card) {
    var list = FS.r.lyrlist, lines = card.__xaLines;
    FS.lyrRef = lines || null;
    FS.lyrEls = null;
    FS.lyrIdx = -2;
    list.textContent = '';
    FS.r.lyrlist.scrollTop = 0;
    if (!lines || !lines.length) {
      var e = document.createElement('span');
      e.className = 'xa-fs-lyrempty';
      e.textContent = card.__xaMetaDone
        ? '这份歌词没有时间轴 · 展开卡片上的歌词面板看全文'
        : '正在找歌词…';
      list.appendChild(e);
      fsFuriBtn(card);
      return;
    }
    var frag = document.createDocumentFragment(), arr = [], i;
    /* 开头留一截空位：第一句不会贴在最上沿（贴着就被渐隐吃掉了） */
    var topPad = document.createElement('span');
    topPad.className = 'xa-fs-lyrpad';
    topPad.setAttribute('aria-hidden', 'true');
    frag.appendChild(topPad);
    for (i = 0; i < lines.length; i++) {
      var el = document.createElement('span');
      el.className = 'xa-fs-lyrline';
      el.setAttribute('data-i', String(i));
      fsLineText(el, card, lines[i].text || '');
      arr.push(el);
      frag.appendChild(el);
      if (lines[i].trans) {                        /* 双语 LRC 的译文：小一号、更淡，跟主行同一段 */
        var tr = document.createElement('span');
        tr.className = 'xa-fs-lyrtrans';
        tr.textContent = lines[i].trans;
        frag.appendChild(tr);
      }
    }
    /* 结尾留半屏：最后一句也能滚到中间，不会卡在控制条边上 */
    var endPad = document.createElement('span');
    endPad.className = 'xa-fs-lyrpad end';
    endPad.setAttribute('aria-hidden', 'true');
    frag.appendChild(endPad);
    list.appendChild(frag);
    FS.lyrEls = arr;
    fsMarkLyr((typeof card.__xaLrcIdx === 'number') ? card.__xaLrcIdx : -1, true);
    fsFuriBtn(card);
    /* 歌词迟到才到位 / 偏好开着：进全屏自动补注音（token 跟卡片共用缓存，不会重复分词） */
    fsAutoFuri(card);
  }

  /* 切当前行的高亮，并且（歌词视图开着时）把它滚到中间；用户自己滚过就让位 4 秒 */
  function fsMarkLyr(idx, force) {
    var els = FS.lyrEls;
    if (!els || (!force && idx === FS.lyrIdx)) return;
    FS.lyrIdx = idx;
    var i, el;
    for (i = 0; i < els.length; i++) {
      els[i].classList.toggle('cur', i === idx);
      els[i].classList.toggle('past', i < idx);
    }
    el = (idx >= 0 && els[idx]) ? els[idx] : null;
    if (!el || !FS.el.classList.contains('lyr')) return;   /* KTV 不滚列表 */
    if (!force && FS.lyrUserScroll && (Date.now() - FS.lyrUserScroll) < 4000) return;
    var list = FS.r.lyrlist;
    var sib = el.nextElementSibling;
    var h = el.offsetHeight + ((sib && sib.classList.contains('xa-fs-lyrtrans')) ? sib.offsetHeight : 0);
    var max = Math.max(0, list.scrollHeight - list.clientHeight);
    var top = Math.max(0, Math.min(max, el.offsetTop - list.clientHeight / 2 + h / 2));
    if (Math.abs(list.scrollTop - top) < 1) return;
    try { list.scrollTo({ top: top, behavior: REDUCED ? 'auto' : 'smooth' }); }
    catch (e2) { list.scrollTop = top; }
  }

  /* 视图模式：'cover' 封面 | 'lyr' 逐行全文 | 'ktv' 纯黑双行字幕。
     ★ 三种视图的差别只有排版；按钮 / 手势规则是统一的一套（见 fsBindEvents）：
        · dock 上「歌词」「K」是互斥的两个模式键，点亮的那颗再点一次 = 回封面；
        · 任何视图里点屏幕空白 = 收起 / 呼出控制条（.hideui）。 */
  function fsSetMode(mode) {
    if (!FS.el) return;
    if (mode !== 'cover' && !FS.lyrEls) mode = 'cover';   /* 没有带轴歌词：只能留在封面 */
    if (mode !== 'cover') FS.lastMode = mode;             /* 点封面回到「上次看的那种」 */
    FS.mode = mode;
    FS.el.classList.toggle('lyr', mode === 'lyr');
    FS.el.classList.toggle('ktv', mode === 'ktv');
    FS.el.classList.remove('ui');                         /* 旧 class，清掉免得残留 */
    /* KTV 一进来先把控制条收起来（像 MV 那样干净），点屏幕再呼出；其它视图控制条常显 */
    FS.el.classList.toggle('hideui', mode === 'ktv');
    var lb = FS.r && FS.r.lyractive, kb = FS.r && FS.r.ktvbtn;
    if (lb) {
      lb.setAttribute('aria-pressed', mode === 'lyr' ? 'true' : 'false');
      lb.setAttribute('aria-label', mode === 'lyr' ? '收起歌词' : '歌词');
    }
    if (kb) kb.setAttribute('aria-pressed', mode === 'ktv' ? 'true' : 'false');
    if (FS.r && FS.r.cover) FS.r.cover.setAttribute('aria-label', mode === 'cover' ? '看歌词' : '回封面');
    if (mode !== 'cover') {
      if (FS.card) fsAutoFuri(FS.card);          /* 也许刚开全屏时歌词还没到位 */
      if (mode === 'lyr') {
        fsMarkLyr(FS.card && (typeof FS.card.__xaLrcIdx === 'number') ? FS.card.__xaLrcIdx : -1, true);
      } else if (mode === 'ktv') {
        FS.kvRef = null; FS.kvIdx = -2;
        fsKvPaint(FS.card, true);
      }
      if (FS.card) fsSync(FS.card);              /* 进度 / 歌名也顺手对齐一次 */
    }
    fsMvShow(true);                              /* MV 是独立开关：切视图不关它、也不暂停 */
  }
  /* ---- 全屏 dock 上那颗「注音」：跟卡片歌词头那颗 .xa-furi 共用偏好 + token 缓存 ----
     ★ 按钮里是固定结构 `图标/文字 + <span class="xa-fs-dbl">注音</span>`，
       这里只改 class / disabled，绝不能再写 textContent（会把 span 冲掉）。 */
  function fsFuriBtn(card) {
    var b = FS.r && FS.r.furibtn;
    if (!b) return;
    var on = !!(card && card.__xaFuri);
    var can = !!(card && hasJaLyric(card));      /* 没有假名 → 禁用（别让用户点了没反应） */
    b.disabled = !can;
    b.classList.remove('busy');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = !can ? '这份歌词里没有假名，不需要注音'
                   : (on ? '关掉注音（振假名）' : '给歌词加注音（振假名）');
  }
  function fsToggleFuri() {
    var card = FS.card, b = FS.r && FS.r.furibtn;
    if (!card) return;
    if (card.__xaFuri) { furiPrefSave(false); applyFuri(card, false); fsFuriBtn(card); return; }
    if (!hasJaLyric(card)) { if (b) b.title = '这份歌词里没有假名，跳过注音'; return; }
    if (KURO) { furiPrefSave(true); applyFuri(card, true); fsFuriBtn(card); return; }
    if (b) { b.disabled = true; b.classList.add('busy'); }
    ensureKuro().then(function () {
      if (FS.card !== card) { fsFuriBtn(FS.card); return; }
      furiPrefSave(true);
      applyFuri(card, true);
      fsFuriBtn(card);
    }).catch(function () {
      if (FS.card !== card) { fsFuriBtn(FS.card); return; }
      if (b) { b.disabled = false; b.classList.remove('busy'); b.title = '词典加载失败，稍后再试'; }
    });
  }
  /* 偏好开着就自动补上（跟卡片展开歌词时 autoFuri 的行为一致）；没假名 / 没歌词就什么都不做 */
  function fsAutoFuri(card) {
    fsFuriBtn(card);
    if (!card || card.__xaFuri || !furiPref() || !hasJaLyric(card)) return;
    if (KURO) { applyFuri(card, true); fsFuriBtn(card); return; }
    ensureKuro().then(function () {
      if (FS.card !== card || card.__xaFuri) { fsFuriBtn(FS.card); return; }
      applyFuri(card, true);
      fsFuriBtn(card);
    }).catch(function () {});
  }

  function fsToggle(card) {
    var a = card && audioOf(card);
    if (!a) return;
    if (a.paused) { var p = a.play(); if (p && p.catch) p.catch(function () {}); }
    else a.pause();
  }

  /* 暂停状态下手动跳进度（点歌词行 / 拖全屏进度条）之后，卡片那边（进度条 + 当前行）也要刷一遍
     —— 播放中由 tick() 负责，暂停时没有 timeupdate，不出来刷就会「卡片和全屏显示的不是同一句」 */
  function cardSync(card, a) {
    if (!card) return;
    var d = durOf(a);
    if (d) { setRatio(card, (a.currentTime || 0) / d); paintTimes(card, a); }
    syncLrc(card, a, true);
  }

  /* 打开：封面卡从卡片里那个小封面长到屏幕中间（iOS 那种）。重复打开不再播一遍飞行动画 */
  function openFs(card) {
    if (!card || !audioOf(card)) return;
    fsMount();
    if (!FS.open) {
      FS.open = true;
      FS.el.classList.add('show');
      document.documentElement.style.overflow = 'hidden';   /* 跟灯箱同一套：全屏时锁页滚动 */
    }
    var flight = (FS.card !== card);
    fsBindCard(card);
    if (flight) fsSetMode('cover');             /* 刚进来先看封面（iOS 也是封面在前，点一下才看歌词） */

    /* 起点 = 卡片里那个小封面；终点 = 屏幕中间那张封面卡（下面 rAF 里还原） */
    var big = FS.r.cover, small = card.querySelector('.xa-art');
    var to = small ? small.getBoundingClientRect() : null;
    big.style.transition = 'none';
    big.style.transform = 'none';               /* 先清掉上次收起留下的残影 */
    big.style.borderRadius = '14px';
    var token = ++FS.flight;                    /* 收起 / 再打开会把它 ++，用来废掉这次飞行动画 */
    if (flight && to && to.width && !REDUCED) {
      var from = big.getBoundingClientRect();   /* 上面那步已经强制回流，量到的是居中后的最终位置 */
      if (from.width) {
        var k = to.width / from.width;
        big.style.borderRadius = '4px';         /* 从小封面那点尺寸长出来，圆角跟着放回 14px */
        big.style.transform = 'translate(' + (to.left - from.left) + 'px,' +
                              (to.top - from.top) + 'px) scale(' + k + ')';
        void big.offsetWidth;
        requestAnimationFrame(function () {
          if (FS.flight !== token || !FS.open) return;
          big.style.transition = 'transform .52s cubic-bezier(.22,1,.36,1),border-radius .52s ease';
          big.style.transform = 'none';
          big.style.borderRadius = '14px';
        });
      }
    }
    fsSync(card);
    fsAutoFuri(card);                           /* 歌词早就到位的话，进全屏就把注音补上 */
  }

  function closeFs() {
    if (!FS.el || !FS.open) return;
    var card = FS.card, big = FS.r.cover;
    FS.flight++;                                /* 废掉还没跑的那次「放大」rAF */
    FS.open = false;
    fsMvShow(false);                            /* 先暂停 MV（含 B站 iframe 保持不动） */
    FS.card = null;
    FS.mv = null; FS.mvOn = false;
    FS.dragP = FS.dragT = null;
    FS.mode = 'cover'; FS.kvRef = null; FS.kvIdx = -2;
    FS.el.classList.remove('show', 'playing', 'fs-drag', 'lyr', 'ktv', 'ui', 'hideui', 'mv-on');
    FS.lyrUserScroll = 0;
    document.documentElement.style.overflow = '';

    /* 反向：封面卡缩回卡片里那个小封面。卡片已经滚出屏幕就只做淡出，别让它飞出视野 */
    var small = (card && card.isConnected) ? card.querySelector('.xa-art') : null;
    var to = small ? small.getBoundingClientRect() : null;
    var vw = window.innerWidth, vh = window.innerHeight;
    var onScreen = !!(to && to.width && to.bottom > 0 && to.top < vh && to.right > 0 && to.left < vw);
    big.style.transition = 'none';
    big.style.transform = 'none';
    big.style.borderRadius = '14px';
    void big.offsetWidth;                       /* 歌词视图里封面卡本来是 display:none，先让它回来再量 */
    if (onScreen && !REDUCED) {
      var from = big.getBoundingClientRect();   /* 起点：居中时的状态 */
      if (from.width) {
        var k = to.width / from.width;
        big.style.transition = 'transform .34s cubic-bezier(.4,0,.2,1),border-radius .34s ease';
        big.style.transform = 'translate(' + (to.left - from.left) + 'px,' +
                              (to.top - from.top) + 'px) scale(' + k + ')';
        big.style.borderRadius = '4px';
      }
    }
    /* 全屏期间卡片那边不画（见 tick），收起时补一次，别让卡片停在旧的那句 / 旧的进度 */
    if (card && card.isConnected) cardSync(card, audioOf(card));
  }

  /* 事件只绑一次（FS.el 是复用的） */
  function fsBindEvents() {
    var el = FS.el, r = FS.r;

    el.addEventListener('click', function (e) {
      var tg = e.target;
      if (!tg || !tg.closest) return;
      if (tg.closest('.xa-fs-close')) { closeFs(); return; }
      if (tg.closest('.xa-fs-play')) { fsToggle(FS.card); return; }
      if (tg.closest('.xa-fs-prv')) { if (FS.card) gotoStep(FS.card, -1); return; }
      if (tg.closest('.xa-fs-nxt')) { if (FS.card) gotoStep(FS.card, 1); return; }
      if (tg.closest('.xa-fs-sfl')) { if (FS.card) randomCard(FS.card); return; }
      if (tg.closest('.xa-fs-rpt')) {
        REPEAT = REPEAT === 'off' ? 'all' : (REPEAT === 'all' ? 'one' : 'off');
        syncRepeatUI();
        return;
      }
      if (tg.closest('.xa-fs-lyrbtn')) { fsSetMode(FS.mode === 'lyr' ? 'cover' : 'lyr'); return; }
      if (tg.closest('.xa-fs-ktvbtn')) {
        if (!FS.lyrEls) {                        /* 没有带时间轴的歌词：KTV 出不来，给个说法 */
          if (r.ktvbtn) r.ktvbtn.title = '这首歌没有带时间轴的歌词';
          return;
        }
        fsSetMode(FS.mode === 'ktv' ? 'cover' : 'ktv');
        return;
      }
      if (tg.closest('.xa-fs-furibtn')) { fsToggleFuri(); return; }
      if (tg.closest('.xa-fs-mvbtn')) {                /* MV 背景开关（只有这首歌有 MV 才会出现） */
        FS.mvOn = !FS.mvOn;
        syncMvUI();
        fsMvShow(true);                                /* 任何视图都直接铺 MV */
        return;
      }
      var line = tg.closest('.xa-fs-lyrline');
      if (line && FS.card) {                          /* 点某行 → 跳到那一句 */
        var i = parseInt(line.getAttribute('data-i'), 10);
        var lines = FS.card.__xaLines, a = audioOf(FS.card);
        if (lines && lines[i] && lines[i].t >= 0 && a) {
          try { a.currentTime = lines[i].t; } catch (err) {}
          cardSync(FS.card, a);                       /* 卡片那边的高亮也要跟着跳（暂停时没有 tick） */
          fsSync(FS.card);
        }
        return;
      }
      if (tg.closest('.xa-fs-sheet') || tg.closest('.xa-fs-dock')) return;   /* 控制条 / dock 自己的空白：别当「点屏幕」 */
      /* 点大封面卡 = 封面 ↔ 上次的歌词视图（iOS 就是这个操作）。
         ★ 以前这里处理的是「点整屏任意空白」，于是歌词区、KTV 区、背景区的行为各不相同，
           用户反馈「按键逻辑混乱」就是这么来的 —— 现在只有封面卡负责切视图。 */
      if (tg.closest('.xa-fs-cover')) {
        fsSetMode(FS.mode === 'cover' ? (FS.lastMode || 'lyr') : 'cover');
        return;
      }
      /* 其余空白（含歌词区空白、KTV 字幕周围）：统一 = 收起 / 呼出控制条 */
      el.classList.toggle('hideui');
    });

    /* 封面卡是 role=button，键盘也能切视图（Enter / 空格）；stopPropagation 免得再触发下面的播放 / 暂停 */
    r.cover.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      e.preventDefault();
      e.stopPropagation();
      fsSetMode(FS.mode === 'cover' ? (FS.lastMode || 'lyr') : 'cover');
    });

    /* 用户自己滚歌词 → 自动跟随让位 4 秒 */
    r.lyrlist.addEventListener('wheel', function () { FS.lyrUserScroll = Date.now(); }, { passive: true });
    r.lyrlist.addEventListener('touchstart', function () { FS.lyrUserScroll = Date.now(); }, { passive: true });

    /* ---- 进度条：点一下直接跳，拖动以手指位置为准（跟胶囊上那条同一套写法） ---- */
    var dragging = false;
    function ratioAt(x) {
      var b = r.bar.getBoundingClientRect();
      return b.width ? Math.max(0, Math.min(1, (x - b.left) / b.width)) : 0;
    }
    function move(e) {
      var a = audioOf(FS.card);
      if (!a) return;
      FS.dragP = ratioAt(e.clientX);
      FS.dragT = FS.dragP * (durOf(a) || 0);
      fsSync(FS.card);
    }
    function up() {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.classList.remove('fs-drag');
      var card = FS.card, a = card && audioOf(card), p = FS.dragP;
      FS.dragP = FS.dragT = null;
      FS.pct = -1; FS.cur = '\u0000';
      if (!card) return;
      if (!a || p === null) { fsSync(card); return; }
      var d = durOf(a);
      if (d) { try { a.currentTime = Math.max(0, Math.min(d, p * d)); } catch (err) {} }
      cardSync(card, a);
      fsSync(card);
    }
    r.bar.addEventListener('pointerdown', function (e) {
      var a = audioOf(FS.card);
      if (!a || !durOf(a)) return;
      e.preventDefault();
      dragging = true;
      el.classList.add('fs-drag');
      FS.dragP = 0; FS.dragT = 0;
      move(e);
      window.addEventListener('pointermove', move, { passive: true });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    /* ---- 键盘（全屏里一套统一的快捷键，不用先点中进度条）----
       Space 播放 / 暂停 · ← → 5 秒（Shift 30 秒）· Home / End 首尾
       ↑ ↓ 音量 · M 静音 · L 歌词 · V KTV · Esc 直接收起全屏
       ★ 以前只有「进度条聚焦时」左右键才管用，Esc 还要按两三次（先退视图再退全屏），
         用户反馈「按键逻辑乱」；现在 Esc 一律直接关，视图切换只认按钮 / 封面卡。 */
    function fsSeek(abs, rel) {
      var card = FS.card, a = card && audioOf(card), d = a ? durOf(a) : 0;
      if (!a || !d) return false;
      var t = (typeof abs === 'number') ? abs : Math.max(0, Math.min(d, (a.currentTime || 0) + rel));
      try { a.currentTime = Math.max(0, Math.min(d, t)); } catch (err) {}
      FS.pct = -1; FS.cur = '\u0000';
      cardSync(card, a);
      fsSync(card);
      return true;
    }
    document.addEventListener('keydown', function (e) {
      if (!FS.open) return;
      var tg = e.target;
      if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName || ''))) return;
      var k = e.key;
      if (k === 'Escape' || k === 'Esc') { e.preventDefault(); closeFs(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (k === ' ' || k === 'Spacebar') {
        if (tg && tg.tagName === 'BUTTON') return;     /* 焦点在按钮上：空格归按钮，别放两次 */
        e.preventDefault();
        fsToggle(FS.card);
        return;
      }
      if (k === 'ArrowRight' || k === 'ArrowLeft') {
        e.preventDefault();
        fsSeek(null, (k === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 30 : 5));
        return;
      }
      if (k === 'Home' || k === 'End') {
        var a0 = FS.card && audioOf(FS.card), d0 = a0 ? durOf(a0) : 0;
        if (!a0 || !d0) return;
        e.preventDefault();
        fsSeek(k === 'Home' ? 0 : d0);
        return;
      }
      if (k === 'ArrowUp' || k === 'ArrowDown') {
        var a1 = FS.card && audioOf(FS.card);
        if (!a1) return;
        e.preventDefault();
        a1.volume = Math.max(0, Math.min(1, (a1.volume || 0) + (k === 'ArrowUp' ? 0.05 : -0.05)));
        if (a1.volume > 0) a1.muted = false;
        return;
      }
      if (k === 'm' || k === 'M') {
        var a2 = FS.card && audioOf(FS.card);
        if (!a2) return;
        e.preventDefault(); a2.muted = !a2.muted; return;
      }
      if (k === 'l' || k === 'L') {
        e.preventDefault();
        if (FS.lyrEls) fsSetMode(FS.mode === 'lyr' ? 'cover' : 'lyr');
        return;
      }
      if (k === 'v' || k === 'V') {
        e.preventDefault();
        if (FS.lyrEls) fsSetMode(FS.mode === 'ktv' ? 'cover' : 'ktv');
        return;
      }
    });
    window.addEventListener('resize', function () { if (FS.open && FS.card) fsSync(FS.card); });
  }

  /* ============ 交互 ============ */
  function bindUI(card, a) {
    if (card.__xaUI) return;
    card.__xaUI = true;

    var btn = card.querySelector('.xa-btn');
    var bar = card.querySelector('.xa-bar');

    /* ---- 点封面：进沉浸式全屏（封面从原位放大撑满，见 openFs） ---- */
    var art = card.querySelector('.xa-art');
    if (art) {
      art.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        openFs(card);
      });
      art.addEventListener('keydown', function (e) {          /* 键盘也能进（.xa-art 是可聚焦元素） */
        if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
        e.preventDefault();
        openFs(card);
      });
    }

    btn.addEventListener('click', function () {
      if (card.classList.contains('error')) return;
      if (a.paused) {
        var p = a.play();
        if (p && p.catch) p.catch(function () { failCard(card); });
      } else {
        a.pause();
      }
    });

    /* ---- 进度条：点 / 拖（拖动中以 dragRatio 为准，不再被 rAF 抢回去） ---- */
    var dragging = false, dragRatio = 0, dragSec = 0;
    function ratioAt(clientX) {
      var r = bar.getBoundingClientRect();
      return r.width ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0;
    }
    function preview(clientX) {
      var r = ratioAt(clientX), d = durOf(a);
      dragRatio = r; dragSec = r * d;
      card.querySelector('.xa-tip').textContent = fmtTime(dragSec);
      setRatio(card, r);
      paintTimes(card, a, dragSec);
      syncLrc(card, a, false, dragSec);         /* 拖动时歌词也跟着预览到那句 */
    }
    function onDragMove(e) { if (dragging) preview(e.clientX); }
    function endDrag() {
      window.removeEventListener('pointermove', onDragMove);
      window.removeEventListener('pointerup', commit);
      window.removeEventListener('pointercancel', commit);
    }
    function commit() {
      if (!dragging) return;
      dragging = false;
      card.classList.remove('dragging');
      endDrag();
      var d = durOf(a);
      if (!d) return;
      try { a.currentTime = Math.max(0, Math.min(d, dragRatio * d)); } catch (e) {}
      setRatio(card, dragRatio);
      paintTimes(card, a, dragSec);
      syncLrc(card, a, true);
    }
    bar.addEventListener('pointerdown', function (e) {
      if (card.classList.contains('error') || !durOf(a)) return;
      e.preventDefault();
      dragging = true;
      card.classList.add('dragging');          /* 拖的时候卡片会“亮”起来 */
      preview(e.clientX);                      /* 点一下就直接跳过去 */
      window.addEventListener('pointermove', onDragMove, { passive: true });
      window.addEventListener('pointerup', commit);
      window.addEventListener('pointercancel', commit);
    });

    /* ---- 键盘（无障碍） ---- */
    bar.addEventListener('keydown', function (e) {
      var d = durOf(a);
      if (!d) return;
      var step = e.shiftKey ? 30 : 5;          /* Shift + 方向键 = 30 秒 */
      var t = a.currentTime || 0;
      if (e.key === 'ArrowRight') { e.preventDefault(); a.currentTime = Math.min(d, t + step); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); a.currentTime = Math.max(0, t - step); }
      else if (e.key === 'Home') { e.preventDefault(); a.currentTime = 0; }
      else if (e.key === 'End') { e.preventDefault(); a.currentTime = d; }
      else if (e.key === ' ' || e.key === 'Enter' || e.key === 'Spacebar') {
        e.preventDefault();
        if (a.paused) { var p = a.play(); if (p && p.catch) p.catch(function () {}); }
        else a.pause();
      } else return;
      setRatio(card, (a.currentTime || 0) / d);
      paintTimes(card, a);
    });

    /* ---- 歌词面板 ---- */
    var lrcBtn = card.querySelector('.xa-lrcbtn');
    var lrcClose = card.querySelector('.xa-lyr-close');
    var lrcBody = card.querySelector('.xa-lyr-body');
    if (!lrcBtn || !lrcBody) return;

    /* 展开 / 收起：height 0 ↔ 实测高度 → auto（display 切换不会有过渡，必须走高度） */
    function setLrc(open) {
      var lyr = card.querySelector('.xa-lyr');
      if (!lyr) return;
      var was = card.classList.contains('lrc-open');
      if (open === was && !card.__xaAnimT) return;
      clearTimeout(card.__xaAnimT);
      card.__xaAnimT = 0;

      if (open) {
        card.__xaClosing = false;
        card.classList.add('lrc-open');
        lrcBtn.setAttribute('aria-expanded', 'true');
        card.__xaUserScroll = 0;
        refreshLrcEmpty(card);                 /* 还没歌词就先给个「正在找 / 暂无」 */
        if (furiPref()) autoFuri(card);        /* 上次开过振假名 → 自动带回来（没日文就不下载词典） */
        lyr.style.height = '0px';
        var h = lyr.scrollHeight;
        requestAnimationFrame(function () {
          lyr.style.height = h + 'px';
          card.__xaAnimT = setTimeout(function () {
            card.__xaAnimT = 0;
            lyr.style.height = 'auto';
            syncLrc(card, a, true);            /* 动画走完再定位：动画中量到的偏移是错的 */
          }, 360);
        });
        return;
      }

      card.__xaClosing = true;                 /* 收起过程中别自动滚 */
      lrcBtn.setAttribute('aria-expanded', 'false');
      lyr.style.height = lyr.scrollHeight + 'px';
      requestAnimationFrame(function () {
        lyr.style.height = '0px';
        card.__xaAnimT = setTimeout(function () {
          card.__xaAnimT = 0;
          card.__xaClosing = false;
          card.classList.remove('lrc-open');
          lyr.style.height = '';
        }, 350);
      });
    }
    lrcBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      setLrc(!card.classList.contains('lrc-open'));
    });
    lrcClose.addEventListener('click', function () { setLrc(false); });

    /* 歌词对轴：±0.5s，点数值归零（按曲记在 localStorage） */
    var lagWrap = card.querySelector('.xa-lag');
    if (lagWrap) {
      lagWrap.addEventListener('click', function (e) {
        var tg = e.target;
        if (!tg || !tg.closest) return;
        var b = tg.closest('.xa-lag-b');
        if (b) {
          e.stopPropagation();
          var d = parseInt(b.getAttribute('data-d'), 10) || 0;
          lagSet(card, a, (card.__xaLag || 0) + d * 0.5);
          return;
        }
        if (tg.closest('.xa-lag-v')) { e.stopPropagation(); lagSet(card, a, 0); }
      });
    }

    /* 振假名开关（词典懒加载，见 ensureKuro） */
    var furiBtn = card.querySelector('.xa-furi');
    if (furiBtn) {
      furiBtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        toggleFuri(card, furiBtn);
      });
    }

    /* 用户自己滚歌词时先让位 4 秒，别跟他的手指抢 */
    lrcBody.addEventListener('wheel', function () { card.__xaUserScroll = Date.now(); }, { passive: true });
    lrcBody.addEventListener('touchstart', function () { card.__xaUserScroll = Date.now(); }, { passive: true });

    /* 点某行 → 跳到那一句 */
    lrcBody.addEventListener('click', function (e) {
      var line = e.target && e.target.closest ? e.target.closest('.xa-lyr-line') : null;
      if (!line || line.classList.contains('plain')) return;
      var lines = card.__xaLines;
      var i = parseInt(line.getAttribute('data-i'), 10);
      if (!lines || !lines[i] || lines[i].t < 0) return;
      try { a.currentTime = lines[i].t; } catch (err) {}
      var d = durOf(a);
      if (d) { setRatio(card, lines[i].t / d); paintTimes(card, a, lines[i].t); }
      syncLrc(card, a, true);
    });

    document.addEventListener('keydown', function (e) {
      /* 全屏开着时 Esc 归全屏那套管（见 fsBindEvents），别顺手把卡片上的歌词也收了 */
      if (e.key === 'Escape' && !FS.open && card.classList.contains('lrc-open')) setLrc(false);
    });
  }

  /* ============ 扫描 / 接管 ============ */
  /* 文章页的 .article + article-history.js 动态插入的历史预览 .article，都要管 */
  function articles() { return document.querySelectorAll('.article'); }

  /* 兜底：正文里独立成段的 `音乐: <音频URL>` 纯文本（旧数据 / 手写 Markdown）也换成卡片 */
  var AUDIO_EXT = /\.(mp3|m4a|wav|aac|ogg|oga|opus|flac|weba|webm)(\?|#|$)/i;
  function hasBlockChild(el) {
    for (var k = 0; k < el.children.length; k++) {
      if (/^(DIV|P|UL|OL|TABLE|FIGURE|PRE|SECTION|ARTICLE|BLOCKQUOTE|H[1-6])$/.test(el.children[k].tagName)) return true;
    }
    return false;
  }
  function wrapTextLines(box) {
    var els = box.querySelectorAll('p, div');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest('.xa-card, .embed, pre, code, .lb, .readable')) continue;
      if (hasBlockChild(el)) continue;
      var t = (el.textContent || '').trim();
      if (!t || t.length > 600) continue;
      var m = t.match(AUDIO_LINE_RE);
      if (!m) continue;
      var kw = parseKeywords(m[1], m[2]);
      if (!/^(https?:\/\/|\/)/i.test(kw.src) || !AUDIO_EXT.test(kw.src)) continue;
      var a = document.createElement('audio');
      a.setAttribute('src', kw.src);
      a.setAttribute('preload', 'metadata');
      if (kw.title) a.setAttribute('data-title', kw.title);      /* 手写关键词 → 卡片直接用它 */
      if (kw.artist) a.setAttribute('data-artist', kw.artist);
      if (kw.album) a.setAttribute('data-album', kw.album);
      var card = buildCard();
      card.appendChild(a);
      if (el.parentNode) el.parentNode.replaceChild(card, el);
      initCard(card);
    }
  }

  function needsWork() {
    var box = articles(), k, i;
    for (k = 0; k < box.length; k++) {
      var cards = box[k].querySelectorAll('.xa-card');
      for (i = 0; i < cards.length; i++) { if (!cards[i].__xaInit) return true; }
      var auds = box[k].querySelectorAll('audio');
      for (i = 0; i < auds.length; i++) {
        if (!auds[i].closest('.xa-card') && !auds[i].closest('.lb')) return true;
      }
      var ps = box[k].querySelectorAll('p, div');
      for (i = 0; i < ps.length; i++) {
        if (ps[i].closest('.xa-card')) continue;
        var t = (ps[i].textContent || '').trim();
        if (t.length < 8 || t.length > 600) continue;
        var m = t.match(AUDIO_LINE_RE);            /* ★ 与 wrapTextLines 用同一套正则，改一边要改另一边 */
        if (m && AUDIO_EXT.test(parseKeywords(m[1], m[2]).src)) return true;
      }
    }
    return false;
  }
  function scan() {
    var box = articles();
    for (var k = 0; k < box.length; k++) {
      /* ① 已包好的卡片：可能被 read-mode / article-history 重建过 → 重新接管 */
      var cards = box[k].querySelectorAll('.xa-card');
      for (var i = 0; i < cards.length; i++) initCard(cards[i]);
      /* ② 还没包过的 <audio> */
      var auds = box[k].querySelectorAll('audio');
      for (var j = 0; j < auds.length; j++) {
        var a = auds[j];
        if (a.closest('.xa-card') || a.closest('.lb')) continue;
        wrapAudio(a);
      }
      /* ③ `音乐: url` 纯文本行 */
      wrapTextLines(box[k]);
    }
    refreshSolo(box);          /* 一篇文章里只有一首歌 → 左侧那排切歌按钮收起来 */
  }

  /* 只有一张卡片时隐藏 随机 / 上一首 / 下一首 / 循环 */
  function refreshSolo(box) {
    for (var k = 0; k < box.length; k++) {
      var cards = box[k].querySelectorAll('.xa-card'), n = 0, i;
      for (i = 0; i < cards.length; i++) if (cards[i].__xaInit) n++;
      for (i = 0; i < cards.length; i++) cards[i].classList.toggle('solo', n < 2);
    }
  }

  function boot() {
    hideMvBlocks(document);            /* 先把标了 #mv 的素材摘掉（video 卡片这时可能还没包出来，markMv 会补） */
    scan();
    if (!('MutationObserver' in window)) return;
    var mo = new MutationObserver(function () {
      if (mo.__t) return;
      /* read-mode / 历史预览会重建 innerHTML：MV iframe 的 src 被原样还回来 → 再摘一次 */
      if (document.querySelector('[data-mv] iframe[src]:not([data-mv-off])')) hideMvBlocks(document);
      if (!needsWork()) return;          /* 没活儿就不动 DOM，免得自己触发自己 */
      mo.__t = setTimeout(function () {
        mo.__t = 0;
        try { scan(); } catch (e) {}
      }, 150);
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  /* 脚本注入在 `</body>` 之前：这时正文 DOM 已经在了。
     先摘一次 MV 素材 —— 别等 DOMContentLoaded，B站 iframe 会在这段时间里开始自动播放。 */
  try { hideMvBlocks(document); } catch (e) {}

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
