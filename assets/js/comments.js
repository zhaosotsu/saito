/* ===== comments.js — 评论区组件（zhaosotsu）：固定坐标 + 多级回复 + 楼主 + 文章点赞 ===== */
(function () {
  'use strict';

  /* 微信风格语音气泡样式 */
  var __voiceStyle = document.createElement('style');
  __voiceStyle.textContent = ''
    + '.voice-bubble{display:inline-flex;align-items:center;gap:7px;'
    + 'background:transparent;border:0;box-shadow:none;'
    + 'color:inherit;padding:3px 0;cursor:pointer;user-select:none;'
    + 'font-family:ui-monospace,monospace;}'
    + '.voice-bubble:hover{opacity:.75}'
    + '.v-play{width:12px;height:12px;display:flex;align-items:center;justify-content:center;color:#3b82f6}'
    + '.v-play svg{width:11px;height:11px;fill:currentColor}'
    + '.v-play .ic-pause{display:none}'
    + '.voice-bubble.playing .ic-play{display:none}'
    + '.voice-bubble.playing .ic-pause{display:block}'
    + '.dark .v-play{color:#60a5fa}'
    + '.voice-ico{display:flex;align-items:flex-end;gap:2.5px;height:14px}'
    + '.voice-ico i{display:block;width:2.5px;border-radius:2px;background:#9ca3af}'
    + '.voice-ico i:nth-child(1){height:6px}'
    + '.voice-ico i:nth-child(2){height:11px}'
    + '.voice-ico i:nth-child(3){height:8px}'
    + '.voice-ico i:nth-child(4){height:13px}'
    + '.voice-ico i:nth-child(5){height:7px}'
    + '.voice-bubble.playing .voice-ico i{background:#3b82f6;animation:voiceWave .9s ease-in-out infinite}'
    + '.voice-bubble.playing .voice-ico i:nth-child(1){animation-delay:0s}'
    + '.voice-bubble.playing .voice-ico i:nth-child(2){animation-delay:.12s}'
    + '.voice-bubble.playing .voice-ico i:nth-child(3){animation-delay:.24s}'
    + '.voice-bubble.playing .voice-ico i:nth-child(4){animation-delay:.36s}'
    + '.voice-bubble.playing .voice-ico i:nth-child(5){animation-delay:.48s}'
    + '.dark .voice-bubble.playing .voice-ico i{background:#60a5fa}'
    + '@keyframes voiceWave{0%,100%{height:4px}50%{height:13px}}'
    + '.voice-sec{font-size:11px;font-weight:600;color:#6b7280}'
    + '.dark .voice-sec{color:#9ca3af}';
  document.head.appendChild(__voiceStyle);

  var __serif = document.createElement('style');
  __serif.textContent =
  /* ★ 正文的衬线字体：font-switch.js / read-mode.js / tts.js 的阅读字体开关也挂在这条选择器上，别删 */
  '#comment-list .text-sm.text-gray-600{font-family:Georgia,"Noto Serif SC","Songti SC","SimSun",serif}' +

    /* ---- 调色板：与站内卡片同一套灰阶 ---- */
  '#comments-root{--cm-ln:#eceef1;--cm-dim:#6b7280}' +
  '.dark #comments-root{--cm-ln:#2a2a2a;--cm-dim:#9ca3af}' +

    /* ---- 排序 / 筛选：恢复原来的分段滑块（不要改成胶囊，暗色下会太跳） ---- */
  '.cf-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 14px}' +
  '.cf-sort{display:inline-flex;border:1px solid rgba(0,0,0,.12);border-radius:8px;overflow:hidden}' +
  '.dark .cf-sort{border-color:rgba(255,255,255,.14)}' +
  '.cf-so{background:transparent;border:0;padding:5px 12px;font-size:12px;color:#374151;cursor:pointer;transition:all .2s}.dark .cf-so{color:#cbd5e1}' +
  '.cf-so.on{background:#3b82f6;color:#fff}' +
  '.cf-t{padding:5px 12px;font-size:12px;border-radius:8px;border:1px solid rgba(0,0,0,.1);background:transparent;color:#374151;cursor:pointer;transition:all .2s}.dark .cf-t{color:#cbd5e1;border-color:rgba(255,255,255,.12)}' +
  '.cf-t.on{background:#3b82f6;border-color:#3b82f6;color:#fff}' +
  '.cf-t:hover{border-color:rgba(59,130,246,.4);color:#3b82f6}' +
  '.cf-top{margin-top:6px}' +

    /* ---- 入场 / 展开动画 ---- */
  '.c-anim{animation:cIn .35s cubic-bezier(.22,1,.36,1) both}' +
  '@keyframes cIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}' +
  '@keyframes subIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}' +
    /* ---- 头像：左置大圆头像，hover 轻抬（间距交给 flex gap） ---- */
  '.c-ava-wrap{position:relative;display:inline-flex;flex-shrink:0;cursor:pointer;transition:transform .22s cubic-bezier(.34,1.56,.64,1)}' +
  '.c-ava-wrap:hover{transform:translateY(-2px) scale(1.04)}' +
  '.c-ava{width:40px;height:40px;border-radius:50%;flex-shrink:0;background:#e5e7eb;border:1px solid rgba(0,0,0,.06);object-fit:cover;display:block}' +
  '.dark .c-ava{background:#2a2a2a;border-color:rgba(255,255,255,.1)}' +
  '.c-lev{height:14px;flex-shrink:0;border-radius:3px}' +
  '.c-ava-btn{width:26px;height:26px;border-radius:8px;background:transparent;border:1px solid rgba(0,0,0,.12);color:#6b7280;cursor:pointer;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;transition:all .2s}' +
  '.dark .c-ava-btn{border-color:rgba(255,255,255,.14);color:#9ca3af}' +
  '.c-ava-btn:hover{border-color:rgba(59,130,246,.4);color:#3b82f6}' +
  '.c-ava-prv{width:26px;height:26px;border-radius:50%;flex-shrink:0;border:1px solid rgba(0,0,0,.1);object-fit:cover}' +
    /* ---- 昵称行 ---- */
  '.c-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 3px;min-height:20px}' +
  '.c-nick{font-weight:600;font-size:13px;color:#18191c;line-height:1.45}' +
  '.dark .c-nick{color:#e5e7eb}' +
  '.c-head-r{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:#9ca3af;font-size:11px;font-family:ui-monospace,monospace}' +
  '.c-meta{white-space:nowrap}' +
  '.c-op{font-size:10px;font-weight:700;color:#fff;padding:1px 6px;border-radius:4px;line-height:1.6}.c-op-au{background:#ef4444}.c-op-pin{background:#f59e0b}' +

    /* ---- 顶层评论卡片：站内卡片规格（和列表页 .pc-card 一模一样）+ B 站两栏排版 ---- */
  '#comment-list .cmt{display:flex;align-items:flex-start;gap:12px;padding:14px 16px;border-radius:14px;background:#fff;border:1px solid #e8eaed;box-shadow:0 1px 2px rgba(16,24,40,.04);transition:border-color .2s cubic-bezier(.22,1,.36,1),box-shadow .22s cubic-bezier(.22,1,.36,1),transform .22s cubic-bezier(.22,1,.36,1)}' +
  '.dark #comment-list .cmt{background:#171717;border-color:#262626;box-shadow:0 1px 2px rgba(0,0,0,.3)}' +
  '#comment-list .cmt:hover{transform:translateY(-1px);border-color:#c7d2fe;box-shadow:0 8px 24px rgba(16,24,40,.08)}' +
  '.dark #comment-list .cmt:hover{border-color:#3a3a3a;box-shadow:0 8px 24px rgba(0,0,0,.45)}' +
  '#comment-list .cmt-main{flex:1;min-width:0}' +
  '#comment-list .cmt-body{font-size:14px;line-height:1.78;color:#374151;word-break:break-word;overflow-wrap:anywhere}' +
  '.dark #comment-list .cmt-body{color:#cbd5e1}' +

    /* ---- 操作栏：图标 + 数字（覆盖页面里旧的药丸 .vote-btn） ---- */
  '.cmt-ops{display:flex;align-items:center;gap:18px;margin-top:10px}' +
  '#comment-list .vote-btn{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-family:inherit;line-height:1;padding:2px 0;border:0;border-radius:0;background:transparent;color:var(--cm-dim);cursor:pointer;transition:color .16s}' +
  '#comment-list .vote-btn svg{width:15px;height:15px;flex-shrink:0;display:block}' +
  '#comment-list .vote-btn:hover{color:var(--cc-a);background:transparent;border-color:transparent}' +
  '#comment-list .vote-btn.vote-on{color:var(--cc-a);font-weight:600;background:transparent;border-color:transparent}' +

    /* ---- 楼中楼：卡片内的浅色内嵌块（同站内浅底块）+ 平铺子回复 ---- */
  '.cmt-subs{margin-top:12px;padding:0 12px;border-radius:10px;background:#f6f7f9;border:1px solid #eceef1}' +
  '.dark .cmt-subs{background:#1e1e1e;border-color:#2a2a2a}' +
  '.cmt-sub{display:flex;align-items:flex-start;gap:10px;padding:10px 0;border-top:1px solid var(--cm-ln)}' +
  '.cmt-sub:first-child{border-top:0}' +
  '.cmt-sub .c-ava{width:24px;height:24px}' +
  '.cmt-sub-head .c-lev{height:12px}' +
  '.cmt-sub-main{flex:1;min-width:0}' +
  '.cmt-sub-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 2px}' +
  '.cmt-sub-head .c-nick{font-size:12px;font-weight:600;color:#6b7280}' +
  '.dark .cmt-sub-head .c-nick{color:#9ca3af}' +
  '.cmt-at{font-size:12px;color:#6b7280}.dark .cmt-at{color:#9ca3af}' +
  '.cmt-at b{color:var(--cc-a);font-weight:600}' +
  '.cmt-sub-head .c-meta{color:var(--cm-dim);font-size:11px;font-family:ui-monospace,monospace}' +
  '#comment-list .cmt-sub-body{font-size:13.5px;line-height:1.72;color:#374151;word-break:break-word;overflow-wrap:anywhere}' +
  '.dark #comment-list .cmt-sub-body{color:#cbd5e1}' +
  '.cmt-sub .cmt-ops{gap:16px;margin-top:4px;opacity:0;transition:opacity .18s}' +
  '.cmt-sub:hover .cmt-ops,.cmt-sub:focus-within .cmt-ops{opacity:1}' +
  '@media (hover:none){.cmt-sub .cmt-ops{opacity:1}}' +
  '.cmt-subs.collapsed .cmt-sub-x{display:none}' +
  '.cmt-subs:not(.collapsed) .cmt-sub-x{animation:subIn .28s cubic-bezier(.22,1,.36,1) both}' +
  '.cmt-more{display:flex;align-items:center;gap:4px;width:100%;background:none;border:0;border-top:1px solid var(--cm-ln);padding:9px 0 11px;font-size:12px;color:var(--cc-a);cursor:pointer;font-family:inherit;text-align:left;transition:opacity .16s}' +
  '.cmt-more:hover{opacity:.72}' +
  '.cmt-more svg{width:12px;height:12px;flex-shrink:0}' +
  '.cmt-empty{display:flex;flex-direction:column;align-items:center;padding:38px 16px 42px;text-align:center;border-radius:14px;background:#fff;border:1px dashed #e8eaed;animation:cIn .45s cubic-bezier(.22,1,.36,1) both}' +
  '.dark .cmt-empty{background:#171717;border-color:#2b2b2b}' +
  '.cmt-empty-ico{width:46px;height:46px;margin-bottom:12px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(59,130,246,.09);color:#3b82f6;animation:emptyPop .5s cubic-bezier(.34,1.56,.64,1) both}' +
  '.dark .cmt-empty-ico{background:rgba(59,130,246,.16);color:#60a5fa}' +
  '.cmt-empty-ico svg{width:22px;height:22px;display:block}' +
  '@keyframes emptyPop{from{opacity:0;transform:scale(.55)}to{opacity:1;transform:none}}' +
  '.cmt-empty-t{margin:0;font-size:13.5px;font-weight:600;color:#374151;letter-spacing:.01em}' +
  '.dark .cmt-empty-t{color:#cbd5e1}' +
  '.cmt-empty-s{margin:5px 0 0;font-size:11.5px;color:#9ca3af}' +
  '.dark .cmt-empty-s{color:#6b7280}';
  document.head.appendChild(__serif);
  var __badgeStyle = document.createElement('style');
  __badgeStyle.textContent =
    '.c-ava-wrap{position:relative;display:inline-flex;flex-shrink:0}'
    + '.c-ava-wrap .c-ava{margin-right:0}'
    + '.c-badge{position:absolute;right:-3px;bottom:-3px;width:15px;height:15px;display:flex;filter:drop-shadow(0 1px 2px rgba(0,0,0,.25))}'
    + '.c-badge svg{width:100%;height:100%}'
    + '.cmt-sub .c-badge{width:12px;height:12px;right:-4px;bottom:-4px}';
  document.head.appendChild(__badgeStyle);

    var __replyStyle = document.createElement('style');
    __replyStyle.textContent =
      '.c-reply{margin:10px 0 0;padding:8px 12px;border-radius:0 8px 8px 0;'
      + 'background:rgba(59,130,246,.06);border-left:3px solid #3b82f6;'
      + 'font-size:12.5px;line-height:1.72;color:#6b7280;word-break:break-word}'
      + '.dark .c-reply{background:rgba(59,130,246,.1);color:#9ca3af}'
      + '.c-reply b{display:inline-block;font-size:10px;font-weight:700;color:#fff;background:#3b82f6;'
      + 'border-radius:4px;padding:1px 6px;margin-right:6px;vertical-align:1px}';
    document.head.appendChild(__replyStyle);

  var __ccStyle = document.createElement('style');
  __ccStyle.textContent =
    '#comments-root{--cc-a:#3b82f6;--cc-in:#f1f2f3;--cc-ln:#e3e5e7;--cc-dim:#9499a0;--cc-tx:#18191c}'
  + '.cc-head{display:flex;align-items:baseline;gap:8px;margin:0 0 14px}'
  + '.cc-title{font-size:16px;font-weight:700;color:var(--cc-tx);margin:0;letter-spacing:.02em}'
  + '.dark .cc-title{color:#f3f4f6}'
  + '.cc-count{font-size:12px;color:var(--cc-dim);font-family:ui-monospace,monospace}'
  + '.cc-form{margin:0 0 20px;animation:ccIn .42s cubic-bezier(.22,1,.36,1) both}'
  + '@keyframes ccIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}'
  + '.cc-row{display:flex;gap:12px;align-items:flex-start}'
  + '.cc-side{flex:0 0 58px;width:58px;display:flex;flex-direction:column;align-items:center;gap:6px}'
  + '.cc-ava{width:44px;height:44px;border-radius:50%;object-fit:cover;background:var(--cc-in);border:1px solid var(--cc-ln);opacity:0;transition:opacity .32s ease}'
  + '.dark .cc-ava{background:#222;border-color:#2a2a2a}'
  + '.cc-avawrap{position:relative;width:44px;height:44px;border-radius:50%;padding:0;border:0;background:none;cursor:pointer;display:block;transition:transform .22s cubic-bezier(.22,1,.36,1)}'
  + '.cc-avawrap:hover{transform:scale(1.06)}'
  + '.cc-avawrap::after{content:"更换";position:absolute;inset:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;color:#fff;background:rgba(0,0,0,.55);opacity:0;transition:opacity .22s ease;pointer-events:none}'
  + '.cc-avawrap:hover::after{opacity:1}'
  + '.cc-main{flex:1;min-width:0}'
  + '.cc-ident{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 8px;min-height:20px}'
  + '.cc-auth{font-size:12px;color:var(--cc-dim)}'
  + '.cc-auth b{color:var(--cc-a);font-weight:600}'
  + '.cc-nick{background:transparent;border:0;border-bottom:1px solid var(--cc-ln);padding:2px 0;font-size:13px;color:var(--cc-tx);width:150px;outline:0;font-family:inherit}'
  + '.cc-nick:focus{border-bottom-color:var(--cc-a)}'
  + '.dark .cc-nick{color:#e5e7eb;border-bottom-color:#333}'
  + '.cc-inputwrap{background:var(--cc-in);border:1px solid var(--cc-ln);border-radius:10px;transition:border-color .18s,background .18s,box-shadow .28s}'
  + '.dark .cc-inputwrap{background:#1e1e1e;border-color:#2a2a2a}'
  + '.cc-inputwrap:focus-within{border-color:var(--cc-a);box-shadow:0 0 0 3px rgba(59,130,246,.1)}'
  + '.dark .cc-inputwrap:focus-within{border-color:rgba(96,165,250,.7);box-shadow:0 0 0 3px rgba(96,165,250,.12)}'
  + '.cc-input{display:block;width:100%;box-sizing:border-box;background:transparent;border:0;outline:0;resize:vertical;min-height:86px;padding:10px 12px;font-size:14px;line-height:1.75;color:var(--cc-tx);font-family:inherit}'
  + '.dark .cc-input{color:#e5e7eb}'
  + '.cc-input::placeholder{color:var(--cc-dim)}'
  + '.cc-hint{display:flex;align-items:center;margin:0 0 8px;padding:7px 12px;border-radius:8px;background:rgba(59,130,246,.08);font-size:12px;line-height:1.5;color:var(--cc-a);animation:hintIn .26s cubic-bezier(.22,1,.36,1) both}'
  + '.dark .cc-hint{background:rgba(59,130,246,.14);color:#60a5fa}'
  + '.cc-hint b{font-weight:600}'
  + '.cc-hint-x{margin-left:10px;color:inherit;text-decoration:underline;text-underline-offset:2px;opacity:.9}'
  + '.cc-hint-x:hover{opacity:.6}'
  + '.cc-hint.hidden{display:none}'
  + '@keyframes hintIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}'
  + '.cc-tools{display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap}'
  + '.cc-tool{font-size:12px;line-height:1;padding:7px 12px;border-radius:8px;border:1px solid var(--cc-ln);background:transparent;color:var(--cc-dim);cursor:pointer;transition:color .16s,border-color .16s;font-family:inherit}'
  + '.dark .cc-tool{border-color:#2a2a2a}'
  + '.cc-tool:hover{color:var(--cc-a);border-color:var(--cc-a)}'
  + '.cc-ai.on{background:var(--cc-a);border-color:var(--cc-a);color:#fff}'
  + '.cc-ai-out{margin-top:10px!important;border:1px solid var(--cc-ln);border-radius:10px;padding:12px 14px}'
  + '.dark .cc-ai-out{border-color:#2a2a2a}'
  + '.cc-num{margin-left:auto;font-size:11px;color:var(--cc-dim);font-family:ui-monospace,monospace}'
  + '.cc-submit{font-size:13px;font-weight:600;padding:8px 22px;border-radius:8px;border:0;background:var(--cc-a);color:#fff;cursor:pointer;font-family:inherit;transition:opacity .16s,transform .16s}'
  + '.cc-submit:hover{opacity:.88;transform:translateY(-1px)}'
  + '.cc-note{font-size:11px;color:var(--cc-dim);margin:8px 0 0;font-family:ui-monospace,monospace}'
  + '.cc-note a{color:var(--cc-a);text-decoration:underline;text-underline-offset:2px}'
  + '.cc-msg{font-size:12px;margin:6px 0 0;min-height:15px}'
  + '@media (max-width:520px){.cc-side{flex:0 0 46px;width:46px}.cc-ava{width:38px;height:38px}}';
  document.head.appendChild(__ccStyle);
    /* ===== 评论区精致化（追加在 __ccStyle 之后，同优先级下覆盖） ===== */
  var __ccPolish = document.createElement('style');
  __ccPolish.textContent =
    /* 工具按钮：药丸 + 抬起/回缩反馈 */
    '.cc-tool{border-radius:999px;padding:7px 14px;letter-spacing:.01em;'
  +   'transition:color .18s cubic-bezier(.22,1,.36,1),border-color .18s cubic-bezier(.22,1,.36,1),'
  +   'background .18s cubic-bezier(.22,1,.36,1),transform .2s cubic-bezier(.34,1.56,.64,1)}'
  + '.cc-tool:hover{background:rgba(59,130,246,.07);transform:translateY(-1px)}'
  + '.cc-tool:active{transform:translateY(0) scale(.96)}'
  + '.dark .cc-tool:hover{background:rgba(96,165,250,.1)}'
  + '.cc-ai.on{box-shadow:0 3px 12px rgba(59,130,246,.3)}'
  + '.cc-ai.on:hover{background:var(--cc-a);transform:translateY(-1px)}'

    /* 工具菜单：图片 / 画板 / 录音 收进「插入」 */
  + '.cc-att{position:relative;display:inline-flex}'
  + '.cc-att-btn{display:inline-flex;align-items:center;gap:6px;font-weight:500}'
  + '.cc-att-caret{width:11px;height:11px;flex-shrink:0;opacity:.7;transition:transform .24s cubic-bezier(.22,1,.36,1)}'
  + '.cc-att-btn.on .cc-att-caret{transform:rotate(180deg)}'
  + '.cc-menu{position:absolute;left:0;bottom:calc(100% + 8px);z-index:40;min-width:126px;padding:6px;'
  +   'display:flex;flex-direction:column;gap:2px;background:#fff;border:1px solid var(--cc-ln);border-radius:12px;'
  +   'box-shadow:0 14px 38px rgba(0,0,0,.14);animation:ccMenuIn .22s cubic-bezier(.22,1.4,.36,1) both;transform-origin:bottom left}'
  + '.dark .cc-menu{background:#1f1f1f;border-color:#2f2f2f;box-shadow:0 14px 38px rgba(0,0,0,.55)}'
  + '.cc-menu.hidden{display:none}'
  + '.cc-menu.closing{animation:ccMenuOut .15s cubic-bezier(.4,0,1,1) both;pointer-events:none}'
  + '.cc-mi{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;text-align:left;'
  +   'background:transparent;border:0;border-radius:9px;padding:9px 11px;font-size:12.5px;line-height:1;'
  +   'color:var(--cc-tx);cursor:pointer;font-family:inherit;transition:background .16s,color .16s}'
  + '.cc-mi:hover{background:rgba(59,130,246,.1);color:var(--cc-a)}'
  + '.dark .cc-mi{color:#e5e7eb}'
  + '@keyframes ccMenuIn{from{opacity:0;transform:translateY(6px) scale(.97)}to{opacity:1;transform:none}}'
  + '@keyframes ccMenuOut{from{opacity:1;transform:none}to{opacity:0;transform:translateY(5px) scale(.97)}}'

    /* 发表按钮 */
  + '.cc-submit{border-radius:999px;padding:8px 24px;letter-spacing:.02em;'
  +   'box-shadow:0 2px 10px rgba(59,130,246,.22);'
  +   'transition:opacity .18s cubic-bezier(.22,1,.36,1),'
  +   'transform .2s cubic-bezier(.34,1.56,.64,1),'
  +   'box-shadow .22s cubic-bezier(.22,1,.36,1)}'
  + '.cc-submit:hover{opacity:1;transform:translateY(-1.5px);box-shadow:0 6px 18px rgba(59,130,246,.34)}'
  + '.cc-submit:active{transform:translateY(0) scale(.97);box-shadow:0 1px 6px rgba(59,130,246,.26)}'
  + '.cc-submit[disabled]{opacity:.5;transform:none;box-shadow:none;cursor:default}'

    /* 字数计数 */
  + '.cc-num{font-variant-numeric:tabular-nums;transition:color .2s}'
  + '.cc-num.warn{color:#f59e0b}'
  + '.cc-num.over{color:#ef4444}'

    /* 输入框聚焦 */
  + '.cc-inputwrap{transition:border-color .2s cubic-bezier(.22,1,.36,1),'
  +   'background .2s cubic-bezier(.22,1,.36,1),box-shadow .28s cubic-bezier(.22,1,.36,1)}'

    /* 头像按钮 */
  + '.cc-avawrap{transition:transform .28s cubic-bezier(.34,1.56,.64,1)}'

    /* 守则小字 */
  + '.cc-note{font-size:10.5px;letter-spacing:.01em;opacity:.82;margin-top:9px}'

    /* 排序 / 筛选 */
  + '.cf-so,.cf-t{transition:background .18s cubic-bezier(.22,1,.36,1),'
  +   'color .18s cubic-bezier(.22,1,.36,1),border-color .18s cubic-bezier(.22,1,.36,1),'
  +   'transform .18s cubic-bezier(.34,1.56,.64,1)}'
  + '.cf-so:active,.cf-t:active{transform:scale(.95)}'

    /* 评论卡片本身的样式在 __serif 的 #comment-list .cmt 里，这里不要再覆盖 .c-anim>div */

    /* 点赞 / 踩 / 回复 */
  + '.vote-btn{transition:background .18s cubic-bezier(.22,1,.36,1),'
  +   'color .18s cubic-bezier(.22,1,.36,1),border-color .18s cubic-bezier(.22,1,.36,1),'
  +   'transform .2s cubic-bezier(.34,1.56,.64,1)}'
  + '.vote-btn:active{transform:scale(.94)}'

    /* 空状态 */
  + '#comment-list > p{opacity:.75;letter-spacing:.02em}'

    /* 窄屏：三个按钮 + 字数挤在一行也能放下 */
  + '@media(max-width:430px){.cc-tools{gap:6px}.cc-tool{padding:7px 11px}.cc-submit{padding:8px 16px}.cc-num{font-size:10px;letter-spacing:-.02em}}';
  document.head.appendChild(__ccPolish);
  
    var __welStyle = document.createElement('style');
  __welStyle.textContent =
    '.c-welcome{position:fixed;top:72px;left:50%;z-index:999;transform:translateX(-50%);'
    + 'display:flex;align-items:center;gap:9px;padding:11px 24px;border-radius:999px;font-size:13px;'
    + 'font-family:"Segoe UI",Roboto,"Hiragino Sans","Noto Sans SC",sans-serif;'
    + 'background:#fff;'
    + 'border:1px solid #e5e7eb;box-shadow:0 16px 48px rgba(0,0,0,.18);'
    + 'color:#111;pointer-events:none;opacity:0;animation:welIn .8s cubic-bezier(.22,1.4,.36,1) both}'
    + '.dark .c-welcome{background:#1f1f1f;border-color:#2a2a2a;color:#fff}'
    + '.c-welcome b{color:#2563eb}.dark .c-welcome b{color:#60a5fa}'
    + '.c-welcome::before{content:"";width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 4px rgba(34,197,94,.18)}'
    + '.c-welcome.hide{transition:opacity .5s ease,transform .5s ease;opacity:0;transform:translate(-50%,-14px) scale(.9)}'
    + '@keyframes welIn{'
    + '0%{opacity:0;transform:translate(-50%,-30px) scale(.7)}'
    + '45%{opacity:1;transform:translate(-50%,4px) scale(1.05)}'
    + '70%{transform:translate(-50%,-2px) scale(.98)}'
    + '100%{opacity:1;transform:translate(-50%,0) scale(1)}}'
    + '@media (prefers-reduced-motion: reduce){.c-welcome{animation:none!important;transition:none!important}}';
  document.head.appendChild(__welStyle);

  /* ===== 低饱和 / 去光效（2026-10-17） =====
     目标：只保留过渡与位移动画；彩色发光（box-shadow 光晕 / 彩色 drop-shadow）一律去掉。
     强调色只用于「文字 / 描边 / 实心按钮」，hover 一律走中性灰。
     ★ 这一层必须排在 __welStyle 之后，靠源码顺序覆盖前面几套样式；
       以后想加「发光」先看这里，别再往按钮 / 输入框上叠彩色投影。 */
  var __ccTone = document.createElement('style');
  __ccTone.textContent =
    '#comments-root{'
  +   '--cc-a:#4f7593;'            /* 低饱和钢蓝：链接 / 图标 / 选中文字 */
  +   '--cc-fill:#4c708d;'         /* 实心主按钮 / 选中的筛选块 */
  +   '--cc-fill-hover:#43647f;'
  +   '--cc-line-strong:#c9ced4;'
  +   '--cc-in:#f4f5f6;--cc-ln:#e4e6e9;--cc-dim:#8b9198;--cc-tx:#1c1f23;'
  + '}'
  + '.dark #comments-root{'
  +   '--cc-a:#9aafc1;'
  +   '--cc-fill:#456a87;'
  +   '--cc-fill-hover:#527a9a;'
  +   '--cc-line-strong:#3a3f45;'
  +   '--cc-in:#1c1c1c;--cc-ln:#2b2b2b;--cc-dim:#9499a0;--cc-tx:#e3e5e7;'
  + '}'

    /* 输入框：聚焦只换 1px 描边，不再罩一圈蓝色光晕 */
  + '#comments-root .cc-inputwrap:focus-within{border-color:var(--cc-a);box-shadow:none}'
  + '.dark #comments-root .cc-inputwrap:focus-within{border-color:var(--cc-a);box-shadow:none}'

    /* 工具按钮 / 下拉菜单：hover 只给中性底，不染蓝、不发光 */
  + '#comments-root .cc-tool:hover:not(.rec-on){background:rgba(127,127,127,.08);border-color:var(--cc-line-strong);color:var(--cc-tx)}'
  + '.dark #comments-root .cc-tool:hover:not(.rec-on){background:rgba(255,255,255,.06)}'
  + '#comments-root .cc-mi:hover:not(.rec-on){background:rgba(127,127,127,.08);color:var(--cc-tx)}'
  + '.dark #comments-root .cc-mi:hover:not(.rec-on){background:rgba(255,255,255,.06);color:var(--cc-tx)}'

    /* 排序 / 筛选：选中态用低饱和实心块，去掉阴影 */
  + '#comments-root .cf-so.on,#comments-root .cf-t.on{background:var(--cc-fill);border-color:var(--cc-fill);color:#fff;box-shadow:none}'
  + '#comments-root .cf-t:hover:not(.on){border-color:var(--cc-line-strong);color:var(--cc-tx)}'
  + '.dark #comments-root .cf-t:hover:not(.on){border-color:var(--cc-line-strong);color:var(--cc-tx)}'

    /* 发表：保留上浮 / 按下的位移，只删掉蓝色投影 */
  + '#comments-root .cc-submit{background:var(--cc-fill);box-shadow:none}'
  + '#comments-root .cc-submit:hover{background:var(--cc-fill-hover);box-shadow:none}'
  + '#comments-root .cc-submit:active{box-shadow:none}'

    /* 问 AI 开启态：实心块即可，不要外发光 */
  + '#comments-root .cc-ai.on{background:var(--cc-fill);border-color:var(--cc-fill);box-shadow:none}'
  + '#comments-root .cc-ai.on:hover{background:var(--cc-fill-hover);border-color:var(--cc-fill);color:#fff}'

    /* 回复提示 / 空状态：中性灰底，不抢评论内容的注意力 */
  + '#comments-root .cc-hint{background:rgba(127,127,127,.08);color:var(--cc-dim)}'
  + '.dark #comments-root .cc-hint{background:rgba(255,255,255,.06);color:var(--cc-dim)}'
  + '#comments-root .cmt-empty-ico{background:rgba(127,127,127,.08);color:var(--cc-dim)}'
  + '.dark #comments-root .cmt-empty-ico{background:rgba(255,255,255,.06);color:var(--cc-dim)}'

    /* 卡片 hover：只保留上浮与描边过渡，不再叠彩色阴影 */
  + '#comment-list .cmt:hover{border-color:var(--cc-line-strong);box-shadow:0 1px 2px rgba(16,24,40,.04)}'
  + '.dark #comment-list .cmt:hover{border-color:#333;box-shadow:0 1px 2px rgba(0,0,0,.3)}'

    /* 身份 / 地点标签：原来的红 / 橙 / 青全部压成灰阶 */
  + '#comments-root .c-op{background:#7f8893}'
  + '#comments-root .c-op-pin{background:#8b8376}'
  + '#comments-root .tag-life{color:#63717d;background:rgba(99,113,125,.07);border-color:rgba(99,113,125,.2)}'
  + '.dark #comments-root .tag-life{color:#9aa7b2;background:rgba(154,167,178,.08);border-color:rgba(154,167,178,.18)}'

    /* 站长回复：去掉蓝色左边条和蓝底 */
  + '#comments-root .c-reply{background:rgba(127,127,127,.06);border-left-color:#bcc3ca;color:var(--cc-dim)}'
  + '.dark #comments-root .c-reply{background:rgba(255,255,255,.04);border-left-color:#3d434a;color:#9ca3af}'
  + '#comments-root .c-reply b{background:#7f8b98}'

    /* 徽章阴影去掉；语音高亮保留动画，底色换成同一个低饱和蓝 */
  + '#comments-root .c-badge{filter:none}'
  + '#comments-root .v-play{color:var(--cc-a)}'
  + '#comments-root .voice-bubble.playing .voice-ico i{background:var(--cc-a)}'

    /* 字数计数：警示色也降饱和，仍然能区分 warn / over */
  + '#comments-root .cc-num.warn{color:#a08455}'
  + '#comments-root .cc-num.over{color:#b06d6d}'
  + '.dark #comments-root .cc-num.warn{color:#b59a6f}'
  + '.dark #comments-root .cc-num.over{color:#c68c8c}'

    /* 键盘焦点：按钮 / 链接用 2px 描边替代 box-shadow 光晕；
       输入框不画自己的焦点环（否则会和 .cc-inputwrap 形成「双框」），只让外层亮 1px 描边 */
  + '#comments-root :where(a,button,[tabindex]):focus-visible{outline:2px solid var(--cc-a);outline-offset:2px;box-shadow:none}'
  + '#comments-root .cc-input:focus-visible,#comments-root .cc-nick:focus-visible{outline:none}'

    /* 登录 / 登出提示：去掉绿色光点光晕，强调色同步压灰 */
  + '.c-welcome b{color:#4c708d}'
  + '.dark .c-welcome b{color:#9aafc1}'
  + '.c-welcome::before{background:#7e9b8a;box-shadow:none}'

    /* ★ 2026-11-07：从用户主页点「#cid-xxx」跳过来时，把目标评论闪一下。
       用 animation 而不是常驻 class，2.4s 后自动复原，不用 JS 清理。 */
  + '#comments-root .cmt.cc-hit,#comments-root .cmt-sub.cc-hit{animation:ccHit 2.4s ease-out 1}'
  + '@keyframes ccHit{0%,28%{box-shadow:0 0 0 2px var(--cc-a),0 6px 20px rgba(0,0,0,.08)}100%{box-shadow:none}}';
  document.head.appendChild(__ccTone);

  var root = document.getElementById('comments-root');
  if (!root) return;
  var SLUG = root.getAttribute('data-slug') || '';
  var AUTHOR = root.getAttribute('data-author') || 'zhaosotsu';
  var LOAD_TIME = Date.now();
  var MY_UID = '';
  var replyTo = null;
  var LIKED = {};
  var POST_LIKES = parseInt(root.getAttribute('data-post-likes') || '0', 10) || 0;
  var POST_DISLIKES = parseInt(root.getAttribute('data-post-dislikes') || '0', 10) || 0;
  var POST_VOTED = {};
  var allComments = [];
  var filter = { sort: 'desc', type: 'all' };
  var map2 = {};
  try { LIKED = JSON.parse(localStorage.getItem('blog_votes') || '{}'); } catch (e) {}
  try { POST_VOTED = JSON.parse(localStorage.getItem('post_vote') || '{}'); } catch (e) {}

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function deviceUid() {
    var uid = '';
    try { uid = localStorage.getItem('blog_uid') || ''; } catch (e) {}
    if (!uid) {
      uid = 'd' + (crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2)));
      try { localStorage.setItem('blog_uid', uid); } catch (e) {}
    }
    return uid;
  }  
  
  function avaUrl(nick) {
    var seed = (nick && String(nick).trim()) ? String(nick).trim() : 'anonymous';
    return 'https://api.dicebear.com/9.x/notionists/svg?seed=' + encodeURIComponent(seed);
  }

  function setComposerAva(url) {
    var pv = document.getElementById('c-ava-preview');
    if (!pv) return;
    pv.style.opacity = '0';
    pv.onload = function () { pv.style.opacity = '1'; };
    pv.src = url;
    if (pv.complete) pv.style.opacity = '1';
  }
  function syncComposerAva() {
    var nick = window._ccNick || '';
    var nickEl = document.getElementById('c-nick');
    if (!nick && nickEl && nickEl.value) nick = nickEl.value.trim();
    var url = window._ccAva || '';
    if (!url && nick) {
      for (var i = 0; i < allComments.length; i++) {
        if (allComments[i].nickname === nick && allComments[i].avatar) { url = allComments[i].avatar; break; }
      }
    }
    if (!url && MY_UID) {
      for (var j = 0; j < allComments.length; j++) {
        if (allComments[j]._uid === MY_UID && allComments[j].avatar) { url = allComments[j].avatar; break; }
      }
    }
    setComposerAva(url || avaUrl(nick || 'anonymous'));
  }
  
  function fmtDate(iso) {
    var bj = new Date(new Date(iso).getTime() + 8 * 3600000);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return bj.getUTCFullYear() + '-' + p(bj.getUTCMonth() + 1) + '-' + p(bj.getUTCDate()) + ' ' + p(bj.getUTCHours()) + ':' + p(bj.getUTCMinutes());
  }

  function build() {
    root.innerHTML =
      '<div class="cc-head">' +
        '<h3 class="cc-title">评论</h3>' +
        '<span class="cc-count" id="cc-count"></span>' +
      '</div>' +
      '<form id="comment-form" class="cc-form">' +
        '<input type="text" id="c-hp" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;top:-9999px;opacity:0;height:0;width:0;">' +
        '<input type="file" id="c-avatar" accept="image/*" class="hidden">' +
        '<input type="file" id="c-img" accept="image/*" class="hidden" onchange="window.uploadCommentImg()">' +
        '<div class="cc-row">' +
          '<div class="cc-side">' +
            '<button type="button" id="c-ava-btn" class="cc-avawrap" onclick="window.uploadAvatar()" title="更换头像">' +
              '<img id="c-ava-preview" class="cc-ava" src="' + avaUrl('anonymous') + '" alt="">' +
            '</button>' +
          '</div>' +
          '<div class="cc-main">' +
            '<div class="cc-ident">' +
              '<div id="c-auth" class="cc-auth"></div>' +
              '<input type="text" id="c-nick" maxlength="20" placeholder="昵称（可选）" class="cc-nick">' +
            '</div>' +
            /* ★ 回复提示必须放在 .cc-inputwrap【外面】：
               放里面会被输入框的聚焦蓝框一起圈住，看着就是「框里套框」的怪样子 */
            '<div id="c-reply-hint" class="cc-hint hidden"></div>' +
            '<div class="cc-inputwrap">' +
              '<textarea id="c-content" rows="3" placeholder="写下你的评论..." class="cc-input"></textarea>' +
            '</div>' +
            '<div id="cc-ai-out" class="cc-ai-out ai-out"></div>' +
            '<div class="cc-tools">' +
              '<div class="cc-att" id="cc-att">' +
                '<button type="button" id="cc-att-btn" class="cc-tool cc-att-btn" aria-haspopup="true" aria-expanded="false" title="插入图片 / 画板 / 录音" onclick="window.ccToggleAtt(event)">' +
                  '<span id="cc-att-txt">插入</span>' +
                  '<svg class="cc-att-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>' +
                '</button>' +
                '<div id="cc-att-menu" class="cc-menu hidden" role="menu">' +
                  '<button type="button" class="cc-mi" role="menuitem" onclick="window.ccAttPick(\'img\')">图片</button>' +
                  '<button type="button" class="cc-mi" role="menuitem" onclick="window.ccAttPick(\'pad\')">画板</button>' +
                  '<button type="button" id="c-record" class="cc-mi" role="menuitem" onclick="window.ccAttPick(\'rec\')">录音</button>' +
                '</div>' +
              '</div>' +
              '<button type="button" id="cc-ai" class="cc-tool cc-ai" onclick="window.ccToggleAI()" title="开启后，发表的内容将由 MiMo 作答">问 AI</button>' +
              '<span id="cc-count-num" class="cc-num">0 字</span>' +
              '<button type="submit" class="cc-submit">发表</button>' +
            '</div>' +
            '<p class="cc-note">发布评论即代表同意 <a href="/rules.html" target="_blank" rel="noopener">《用户守则》</a></p>' +
            '<p id="c-msg" class="cc-msg"></p>' +
          '</div>' +
        '</div>' +
      '</form>' +
      '<div id="comment-filter" class="cf-top"></div>' +
      '<div id="comment-list" class="space-y-4 mb-6"></div>';
    try {
      var saved = localStorage.getItem('blog_nick');
      if (saved) document.getElementById('c-nick').value = saved;
    } catch (e) {}
    var ta = document.getElementById('c-content');
    var num = document.getElementById('cc-count-num');
    if (ta && num) {
      var upd = function () {
        var n = ta.value.length;
        num.textContent = n + ' 字';
        num.classList.toggle('warn', n >= 400 && n < 500);
        num.classList.toggle('over', n >= 500);
      };
      ta.addEventListener('input', upd); upd();
    }
    try { if (localStorage.getItem('blog_askai') === '1') { var ab = document.getElementById('cc-ai'); if (ab) ab.classList.add('on'); } } catch (e) {}
    setTaPlaceholder();
  }
    var ni = document.getElementById('c-nick');
    if (ni) ni.addEventListener('change', function () { if (!window._ccAva) syncComposerAva(); });
  function mdInline(s) {
    var t = esc(s);
    t = t.replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,.1);padding:1px 5px;border-radius:4px">$1</code>');
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return t;
  }
  function cellsOf(line) {
    var cs = line.split('|').map(function (c) { return c.trim(); });
    if (cs[0] === '') cs.shift();
    if (cs[cs.length - 1] === '') cs.pop();
    return cs;
  }
  function isSepRow(line) { return /^[\s:|-]+$/.test(line.trim()) && /-{2,}/.test(line); }
  function renderContent(text) {
    if (!window.__cReasonStyle) {
      window.__cReasonStyle = true;
      var st = document.createElement('style');
      st.textContent = '.c-reason{font-size:12px;color:#6b7280;background:rgba(0,0,0,.04);border-radius:10px;padding:0 12px;margin:8px 0;border:1px solid rgba(0,0,0,.04)}' +
        '.c-reason-hd{display:flex;align-items:center;gap:6px;width:100%;background:none;border:0;padding:10px 0;cursor:pointer;color:#9ca3af;font-weight:600;font-size:12px;text-align:left}' +
        '.c-reason-caret{width:13px;height:13px;margin-left:auto;transition:transform .3s ease}' +
        '.c-reason.open .c-reason-caret{transform:rotate(180deg)}' +
        '.c-reason-body{max-height:0;overflow:hidden;opacity:0;transition:max-height .4s ease,opacity .3s ease,margin .3s ease;line-height:1.7;white-space:pre-wrap;color:#6b7280;font-size:12px}' +
        '.c-reason.open .c-reason-body{max-height:240px;opacity:1;margin:0 0 10px;overflow:auto}' +
        '.dark .c-reason{background:rgba(255,255,255,.03);border-color:rgba(255,255,255,.06)} .dark .c-reason-body{color:#9ca3af}';
      document.head.appendChild(st);
    }
    function mdI(s) {
      var t = String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      t = t.replace(/\*\*\*([\s\S]+?)\*\*\*/g, '<strong><em>$1</em></strong>');
      t = t.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
      t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
      t = t.replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,.1);padding:1px 5px;border-radius:4px">$1</code>');
      t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (m0, m1, m2) {
        var u = String(m2).trim();
        /* ★ 2026-10-30 安全修复：黑名单 → 白名单。
           以前只挡 `^\s*javascript:`，但浏览器解析 URL 时会剥掉地址里的 tab / 换行，
           所以 `java\tscript:alert(1)` 照样能执行（本地实测：现有过滤返回 false、
           new URL(...).protocol 仍是 javascript:）。现在只放行
           http(s) / 站内绝对路径 / 锚点 / mailto，其余一律换成 '#'。 */
        if (!/^(?:https?:\/\/|\/(?!\/)|#|mailto:)/i.test(u)) u = '#';
        return '<a href="' + u.replace(/"/g, '%22') + '" target="_blank" rel="noopener noreferrer">' + m1 + '</a>';
      });
      t = t.replace(/\*\*/g, '');
      return t;
    }
    function cells(l) {
      var c = l.split('|').map(function (x) { return x.trim(); });
      if (c[0] === '') c.shift();
      if (c[c.length - 1] === '') c.pop();
      return c;
    }
    function isSep(l) { return /^[\s:|-]+$/.test(l.trim()) && /-{2,}/.test(l); }
    /* 列数必须和分隔行一致，免得「a | b」+「----」被误判成表格 */
    function isTableRow(l, next) {
      return String(l).indexOf('|') >= 0 && isSep(next) && cells(l).length === cells(next).length;
    }

    var think = '', answerPart = text || '';
    var mi = String(text || '').match(/【思考】([\s\S]*?)【回答】/);
    if (mi) { think = mi[1]; answerPart = String(text).replace(mi[0], ''); }

    var html = '';
    if (think.trim()) {
      html += '<div class="c-reason"><button class="c-reason-hd" type="button">思考过程<svg class="c-reason-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button><div class="c-reason-body">' + mdI(think) + '</div></div>';
    }

    var lines = String(answerPart || '').split('\n'), i = 0;
    while (i < lines.length) {
      var line = lines[i], t = line.trim();
      /* 媒体行：短写 i: / v: / a: 与旧写法「图: / 视频: / 音频:」都认，冒号后必须是 URL 或 / 开头的地址 */
      /* ★ 2026-10-30：图片行只认「http(s):// 后面直接跟域名」或「站内单斜杠路径」，
         排掉 `//evil.com/x.png` 这种协议相对写法（容易看成站内地址）。
         另外加 referrerpolicy="no-referrer"：图仍然能显示，但不会把访客从哪个页面点进来的
         （Referer）泄露给第三方图床 —— 评论里的外链图是个现成的追踪像素位。 */
      var im = line.match(/^(?:i|图)[:：]\s*((?:https?:\/\/[^\/\s]|\/(?!\/))\S*)$/), am = line.match(/^(?:a|音频)[:：]\s*((?:https?:\/\/|\/)\S.*)$/i), vm = line.match(/^(?:v|视频)[:：]\s*((?:https?:\/\/|\/)\S.*)$/);
      if (im) { html += '<img src="' + esc(im[1].trim()) + '" referrerpolicy="no-referrer" loading="lazy" style="max-width:100%;border-radius:8px;margin:6px 0;">'; i++; continue; }
      if (am) { html += '<span class="voice-bubble" data-src="' + esc(am[1].trim()) + '" onclick="window.playVoice(this)"><span class="v-play"><svg class="ic-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg><svg class="ic-pause" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg></span><span class="voice-ico"><i></i><i></i><i></i><i></i><i></i></span><span class="voice-sec">…″</span></span>'; i++; continue; }
      if (vm) { html += '<video controls playsinline style="max-width:100%;border-radius:8px;margin:6px 0;"><source src="' + esc(vm[1].trim()) + '"></video>'; i++; continue; }
      if (i + 1 < lines.length && isTableRow(line, lines[i + 1])) {
        var tbl = [line]; i++;
        while (i < lines.length && lines[i].indexOf('|') >= 0) { tbl.push(lines[i]); i++; }
        var head = cells(tbl[0]);
        var h = '<table style="border-collapse:collapse;margin:10px 0;width:100%;font-size:12px"><thead><tr>';
        h += head.map(function (x) { return '<th style="border:1px solid currentColor;padding:5px 9px;background:rgba(127,127,127,.08);text-align:left">' + mdI(x) + '</th>'; }).join('');
        h += '</tr></thead><tbody>';
        for (var k = 2; k < tbl.length; k++) { h += '<tr>' + cells(tbl[k]).map(function (x) { return '<td style="border:1px solid currentColor;padding:5px 9px">' + mdI(x) + '</td>'; }).join('') + '</tr>'; }
        h += '</tbody></table>';
        html += h; continue;
      }
      /* 围栏代码块 ```lang ... ``` */
      var fmc = t.match(/^```+\s*[\w+#.-]*$/);
      if (fmc) {
        var cbuf = []; i++;
        while (i < lines.length && !/^\s*```+\s*$/.test(lines[i])) { cbuf.push(lines[i]); i++; }
        html += '<pre style="background:rgba(127,127,127,.12);border-radius:8px;padding:9px 11px;margin:8px 0;overflow-x:auto;font-size:12px;line-height:1.65"><code>' + esc(cbuf.join('\n').replace(/\r/g, '')) + '</code></pre>';
        i++;
        continue;
      }
      var hm = t.match(/^(#{1,6})\s+(.*)$/);
      if (hm) { html += '<div style="font-weight:700;margin:8px 0 4px">' + mdI(hm[2]) + '</div>'; i++; continue; }
      var qm = t.match(/^>\s?(.*)$/);
      if (qm) { html += '<blockquote style="border-left:3px solid rgba(127,127,127,.35);padding-left:10px;margin:8px 0">' + mdI(qm[1]) + '</blockquote>'; i++; continue; }
      var um = t.match(/^[-*]\s+(.*)$/);
      if (um) { html += '<div style="margin:3px 0 3px 12px">• ' + mdI(um[1]) + '</div>'; i++; continue; }
      var om = t.match(/^\d+[.、]\s+(.*)$/);
      if (om) { html += '<div style="margin:3px 0 3px 12px">' + t + '</div>'; i++; continue; }
      if (/^[-*_]{3,}$/.test(t)) { html += '<hr style="border:none;border-top:1px solid currentColor;margin:10px 0">'; i++; continue; }
      html += mdI(line) + '<br>';
      i++;
    }
    return html;
  }

  /* 头像块（资料卡绑定 + 认证徽章）：顶层评论和楼中楼共用 */
  function avaBlock(c) {
    var ava = c.avatar
      ? '<img class="c-ava" src="' + esc(c.avatar) + '" alt="">'
      : '<img class="c-ava" src="' + avaUrl(c.nickname) + '" alt="" loading="lazy">';
    var badge = c.author
      ? '<span class="c-badge"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81C14.67 2.63 13.43 1.75 12 1.75s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" fill="#7b98ae"/><path d="M10.09 15.73l-3.6-3.6 1.06-1.06 2.54 2.54 6.34-6.34 1.06 1.06z" fill="#fff"/></svg></span>'
      : '';
    var _cu = c._user || {};
    /* ★ 用户数据不能直接拼进 onclick —— 昵称/简介里只要出现换行、引号、反斜杠，
         onclick 就会变成非法 JS，点上去直接 SyntaxError，卡片永远出不来。
         改成：数据打包进 data-uc，onclick 里是写死的代码，不含任何动态内容。 */
    var _ucPack = '';
    try {
      _ucPack = encodeURIComponent(JSON.stringify({
        uid:  c._uid || '',
        nick: c.nickname || '',
        bio:  _cu.bio || '',
        lev:  c.level || 0,
        au:   c.author ? 1 : 0,
        av:   c.avatar || '',
        fl:   _cu.firstLogin || 0,
        xp:   c.exp || 0
      })).replace(/'/g, '%27');
    } catch (e) { _ucPack = ''; }
    return '<span class="c-ava-wrap" title="查看资料" style="cursor:pointer"'
        + (_ucPack ? ' data-uc="' + _ucPack + '" onclick="window.showUserCard(event, JSON.parse(decodeURIComponent(this.dataset.uc)))"' : '')
        + '>' + ava + badge + '</span>';
  }
  /* 图标（B 站风线性图标） */
  var ICO_LIKE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>';
  var ICO_DISLIKE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3z"/><path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"/></svg>';
  var ICO_CARET_D = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  var ICO_CARET_U = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>';

  /* 操作栏（点赞 / 踩 / 回复）：顶层评论和楼中楼共用 */
  function voteOps(c) {
    var voted = LIKED[c.id] || '';
    var lc = voted === 'like' ? 'vote-btn vote-on' : 'vote-btn';
    var dc = voted === 'dislike' ? 'vote-btn vote-on' : 'vote-btn';
    return '<div class="cmt-ops">' +
      '<button type="button" class="' + lc + '" data-vote="like" data-id="' + esc(c.id) + '" title="点赞">' +
        ICO_LIKE + '<span>' + (c.likes || '点赞') + '</span></button>' +
      '<button type="button" class="' + dc + '" data-vote="dislike" data-id="' + esc(c.id) + '" title="踩">' +
        ICO_DISLIKE + '<span>' + (c.dislikes || '踩') + '</span></button>' +
      '<button type="button" class="vote-btn" data-reply-id="' + esc(c.id) + '" data-reply-nick="' + esc(c.nickname) + '">回复</button>' +
    '</div>';
  }

  /* 顶层评论卡片：B 站两栏（左头像 + 右昵称/正文/操作栏/楼中楼）
     kids = 该楼下的全部子孙回复（已按时间正序） */
  function commentCard(c, coord, kids) {
    var lev = '<img class="c-lev" src="/assets/level/lv' + (c.level || 0) + '.svg" alt="">';
    var right = '';
    var isAuthor = !!(AUTHOR && c.nickname === AUTHOR);
    if (isAuthor) right += '<span class="c-op c-op-au">本文投稿者</span>';
    if (c.pinned) right += '<span class="c-op c-op-pin">置顶</span>';
    if (c.location) right += '<span class="tag tag-life">来自 ' + esc(c.location) + '</span>';
    right += '<span class="c-meta">#' + esc(coord) + ' · ' + fmtDate(c.date) + '</span>';
    var replyHtml = c.reply
      ? '<div class="c-reply"><b>站长回复</b>' + esc(c.reply) + '</div>'
      : '';
    return '<div class="cmt" id="cid-' + esc(c.id) + '" data-cid="' + esc(c.id) + '">' +
      avaBlock(c) +
      '<div class="cmt-main">' +
        '<div class="c-head">' +
          '<span class="c-nick">' + esc(c.nickname) + '</span>' +
          lev +
          '<div class="c-head-r">' + right + '</div>' +
        '</div>' +
        '<div class="cmt-body text-sm text-gray-600 dark:text-gray-300">' + renderContent(c.content) + '</div>' +
        replyHtml +
        voteOps(c) +
        subsBlock(kids) +
      '</div>' +
    '</div>';
  }

  /* 楼中楼单条：小头像 + 昵称 + 「回复 @某人」+ 正文 + 操作栏 */
  function subReplyRow(c) {
    var p = (c.parentId && map2[c.parentId]) ? map2[c.parentId] : null;
    var at = p ? '<span class="cmt-at">回复 <b>@' + esc(p.nickname || '') + '</b></span>' : '';
    var lev = '<img class="c-lev" src="/assets/level/lv' + (c.level || 0) + '.svg" alt="">';
    var meta = (c.floor ? '#' + esc(c.floor) + ' · ' : '') + fmtDate(c.date);
    var replyHtml = c.reply
      ? '<div class="c-reply"><b>站长回复</b>' + esc(c.reply) + '</div>'
      : '';
    return avaBlock(c) +
      '<div class="cmt-sub-main">' +
        '<div class="cmt-sub-head">' +
          '<span class="c-nick">' + esc(c.nickname) + '</span>' +
          lev + at +
          '<span class="c-meta">' + meta + '</span>' +
        '</div>' +
        '<div class="cmt-sub-body text-sm text-gray-600 dark:text-gray-300">' + renderContent(c.content) + '</div>' +
        replyHtml +
        voteOps(c) +
      '</div>';
  }

  /* 楼中楼容器：浅灰圆角盒；超过 3 条先折叠，点「展开」看全部 */
  function subsBlock(kids) {
    if (!kids || !kids.length) return '';
    var LIMIT = 3;
    var over = kids.length > LIMIT ? kids.length - LIMIT : 0;
    var rows = kids.map(function (k, i) {
      /* ★ 2026-11-07：楼中楼单条也要有 id —— 用户主页「跳回原文楼层」可能指向某条回复，
         不是只有顶层评论。 */
      return '<div class="cmt-sub' + (over && i >= LIMIT ? ' cmt-sub-x' : '') + '" id="cid-' + esc(k.id) + '">' + subReplyRow(k) + '</div>';
    }).join('');
    var more = over
      ? '<button type="button" class="cmt-more" data-expand="1">展开 ' + over + ' 条回复 ' + ICO_CARET_D + '</button>'
      : '';
    return '<div class="cmt-subs' + (over ? ' collapsed' : '') + '" data-more="' + over + '">' + rows + more + '</div>';
  }

  /* 楼中楼「展开 / 收起」 */
  function toggleSubs(btn) {
    var box = btn.closest('.cmt-subs');
    if (!box) return;
    var collapsed = box.classList.toggle('collapsed');
    var n = box.getAttribute('data-more') || '';
    btn.innerHTML = collapsed ? ('展开 ' + n + ' 条回复 ' + ICO_CARET_D) : ('收起 ' + ICO_CARET_U);
  }
  function isAI(c) {
    var nick = (c.nickname || '');
    if (/mi\s?mo|mimo|人工智能/i.test(nick)) return true;
    if (/【思考】/.test(c.content || '')) return true;
    return false;
  }
  function isMatch(c, type) {
    if (type === 'all') return true;
    if (type === 'ai') return isAI(c);
    if (type === 'user') return !isAI(c);
    if (type === 'media') return /(^|\n)(图|音频|视频):/.test(c.content || '');
    return true;
  }
  function updateFilterUI() {
    var all = document.querySelectorAll('#comment-filter .cf-so, #comment-filter .cf-t');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var on = (el.getAttribute('data-sort') && el.getAttribute('data-sort') === filter.sort) ||
               (el.getAttribute('data-type') && el.getAttribute('data-type') === filter.type);
      el.classList.toggle('on', !!on);
    }
  }
  /* 空状态：圆底图标 + 主副文案（带入场动画），别再用裸文字行 */
  function emptyBox(title, sub) {
    return '<div class="cmt-empty">' +
      '<span class="cmt-empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z"/></svg></span>' +
      '<p class="cmt-empty-t">' + esc(title) + '</p>' +
      (sub ? '<p class="cmt-empty-s">' + esc(sub) + '</p>' : '') +
    '</div>';
  }

  /* 渲染：顶层评论成卡片（按排序），子孙回复全部平铺进该楼的楼中楼（时间正序） */
  function renderFiltered() {
    var list = document.getElementById('comment-list');
    if (!list) return;
    var incl = allComments.filter(function (c) { return isMatch(c, filter.type); });
    var pool = {};
    incl.forEach(function (c) { pool[c.id] = c; });

    /* 顶层：自己没父级，或父级被筛选掉了 */
    var roots = incl.filter(function (c) { return !c.parentId || !pool[c.parentId]; });
    roots.sort(function (a, b) {
      /* ★ 站长置顶的评论永远排最前（后台「评论置顶」写的是 comments.pinned） */
      var pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      var t = (a.date || '').localeCompare(b.date || '');
      return filter.sort === 'asc' ? t : -t;
    });
    if (!roots.length) { list.innerHTML = emptyBox('没有符合条件的评论', '换个筛选条件试试'); return; }

    /* 每条回复沿 parentId 上溯到所属顶层，归进同一个楼中楼 */
    var kidsOf = {};
    incl.forEach(function (c) {
      if (!c.parentId || !pool[c.parentId]) return;
      var top = c, guard = 0;
      while (top.parentId && pool[top.parentId] && guard++ < 50) top = pool[top.parentId];
      if (!kidsOf[top.id]) kidsOf[top.id] = [];
      kidsOf[top.id].push(c);
    });
    Object.keys(kidsOf).forEach(function (k) {
      kidsOf[k].sort(function (a, b) { return (a.date || '').localeCompare(b.date || ''); });
    });

    list.innerHTML = roots.map(function (c, i) {
      var card = commentCard(c, c.floor || String(i + 1), kidsOf[c.id] || []);
      return '<div class="c-anim" style="animation-delay:' + Math.min(i * 40, 400) + 'ms">' + card + '</div>';
    }).join('');
    prefillVoiceDurations();
  }
function buildFilterBar() {
  var fb = document.getElementById('comment-filter');
  if (!fb) return;
  fb.innerHTML =
    '<div class="cf-bar">' +
      '<div class="cf-sort">' +
        '<button class="cf-so" data-sort="desc">最新</button>' +
        '<button class="cf-so" data-sort="asc">最早</button>' +
      '</div>' +
      '<div class="cf-sort">' +
        '<button class="cf-so" data-type="all">全部</button>' +
        '<button class="cf-so" data-type="ai">AI生成</button>' +
        '<button class="cf-so" data-type="user">用户</button>' +
        '<button class="cf-so" data-type="media">含媒体</button>' +
      '</div>' +
    '</div>';
  fb.addEventListener('click', function (e) {
    var s = e.target.closest('[data-sort]');
    if (s) { filter.sort = s.getAttribute('data-sort'); updateFilterUI(); renderFiltered(); return; }
    var t = e.target.closest('[data-type]');
    if (t) { filter.type = t.getAttribute('data-type'); updateFilterUI(); renderFiltered(); }
  });
  updateFilterUI();
}

  function joinDate(t) {
    /* ★ 2026-11-11：0 / 无效值一律「未知」。
       以前 firstLogin 是字符串 "0.0" 时 Number() 得 0，new Date(0) 会渲染成 1970-01-01。 */
    var n = Number(t);
    if (!n || isNaN(n)) return '未知';
    var d = new Date(n);
    if (isNaN(d.getTime())) return '未知';
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  
  var _ucKey = '', _ucEl = null;

  var _TICK = '<svg viewBox="0 0 24 24" style="width:15px;height:15px;flex-shrink:0"><path d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81C14.67 2.63 13.43 1.75 12 1.75s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" fill="#7b98ae"/><path d="M10.09 15.73l-3.6-3.6 1.06-1.06 2.54 2.54 6.34-6.34 1.06 1.06z" fill="#fff"/></svg>';

  /* 卡片内容：p 是真资料（可能有），u 是评论里的快照（兜底） */
  function cardBody(u, p) {
    var nick = (p && p.nick) || u.nick || '匿名';
    var ava  = (p && p.avatar) || u.av || ('https://api.dicebear.com/9.x/notionists/svg?seed=' + encodeURIComponent(nick));
    var bio  = p ? (p.bio || '') : (u.bio || '');
    var lev  = p ? (p.level || 0) : (u.lev || 0);
    var xp   = p ? (p.exp || 0)   : (u.xp  || 0);
    var fl   = p ? (p.firstLogin || 0) : (u.fl || 0);
    var au   = p ? !!p.verified : !!u.au;
    var isDark = document.documentElement.classList.contains('dark');
    /* ★ 2026-11-09：主页链接同时带 uid 和 nick。
       以前是「有 uid 就只带 uid」—— 一旦这个 uid 在 D1 里查不到
       （早期设备身份 d...、账号被硬删、评论 uid 与账号对不上），
       /api/user 直接 404，页面上就显示「这个用户还没有主页」，
       明明刚留过评论也打不开。后端本来就有「uid 查不到再按昵称聚合」的兜底
       （functions/api/user.js 里 nickQ 那段），只要参数里带上 nick 就能命中。 */
    var qs;
    if (p && p.uid) {
      qs = 'uid=' + encodeURIComponent(p.uid) + (nick ? ('&nick=' + encodeURIComponent(nick)) : '');
    } else if (u.uid) {
      qs = 'uid=' + encodeURIComponent(u.uid) + (nick ? ('&nick=' + encodeURIComponent(nick)) : '');
    } else {
      qs = 'nick=' + encodeURIComponent(nick);
    }

    var dim = isDark ? '#9ca3af' : '#6b7280';
    var dim2 = isDark ? '#6b7280' : '#9ca3af';
    var acc = isDark ? '#9aafc1' : '#4c708d';

    return ''
      + '<div style="display:flex;align-items:center;gap:12px">'
      +   '<img src="' + esc(ava) + '" style="width:44px;height:44px;border-radius:50%;object-fit:cover;background:#e5e7eb;flex-shrink:0" alt="">'
      +   '<div style="min-width:0;flex:1">'
      +     '<div style="font-weight:700;font-size:14px;display:flex;align-items:center;gap:5px">' + esc(nick) + (au ? _TICK : '') + '</div>'
      +     '<div style="font-size:11px;color:' + dim + ';margin-top:2px">' + (au ? '已认证' : '访客') + ' · Lv.' + lev + '</div>'
      +     '<div style="font-size:10px;color:' + dim2 + ';margin-top:3px;font-family:ui-monospace,monospace">加入于 ' + joinDate(fl) + ' · 经验 ' + xp + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="margin-top:10px;font-size:12px;color:' + (isDark ? '#cbd5e1' : '#4b5563') + ';line-height:1.6">'
      +   (bio ? esc(bio) : '<span style="color:#9ca3af">这个人很懒，什么都没写</span>')
      + '</div>'
      + '<div style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px">'
      +   '<a href="/user?' + qs + '" style="font-size:11px;color:' + acc + ';text-decoration:none;font-weight:600">查看主页 ›</a>'
      +   '<span style="font-size:10px;color:#9ca3af">点击任意处关闭</span>'
      + '</div>';
  }

  function showUserCard(e, u) {
    e.stopPropagation();

    var key = String(u.uid || ('n:' + (u.nick || '')));
    var old = document.getElementById('user-card');

    /* 再点同一个人 → 收起（现在 uid 和昵称都能命中） */
    if (old && _ucKey && key === _ucKey) { closeCard(); return; }
    /* 换人 → 旧的先淡出 */
    if (old) closeCard();

    var isDark = document.documentElement.classList.contains('dark');
    var card = document.createElement('div');
    card.id = 'user-card';
    card.setAttribute('data-uid', u.uid || '');

    var anchor = e.currentTarget.closest('.c-ava-wrap') || e.currentTarget;
    var rect = anchor.getBoundingClientRect();
    var pad = 10, cw = 264, ch = 190;
    var left = rect.right + pad;
    if (left + cw > window.innerWidth - 8) left = rect.left - cw - pad;
    if (left < 8) left = 8;
    var top = rect.top;
    if (top + ch > window.innerHeight - 8) top = window.innerHeight - ch - 8;
    if (top < 8) top = 8;

    card.style.cssText = 'position:fixed;left:' + left + 'px;top:' + top + 'px;z-index:400;width:' + cw + 'px;'
      + 'background:' + (isDark ? '#1f1f1f' : '#fff') + ';'
      + 'border:1px solid ' + (isDark ? '#2a2a2a' : '#e5e7eb') + ';border-radius:16px;padding:14px;'
      + 'box-shadow:0 20px 50px rgba(0,0,0,.2);'
      + 'color:' + (isDark ? '#f3f4f6' : '#111') + ';opacity:0;transform:scale(.82);transform-origin:left center;'
      + 'transition:opacity .2s,transform .28s cubic-bezier(.22,1.4,.36,1);'
      + 'font-family:"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';

    /* 先用评论里的快照立刻显示，不等待 */
    card.innerHTML = cardBody(u, null);
    document.body.appendChild(card);
    requestAnimationFrame(function () { card.style.opacity = '1'; card.style.transform = 'scale(1)'; });

    _ucKey = key; _ucEl = card;

    /* 再拉真实资料，拿到了就替换（接入 /api/user） */
    var q = u.uid ? ('uid=' + encodeURIComponent(u.uid)) : ('nick=' + encodeURIComponent(u.nick || ''));
    fetch('/api/user?' + q)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok || _ucEl !== card) return;
        card.innerHTML = cardBody(u, d.profile);
      })
      .catch(function () {});

    /* ★ 点外面关闭：只关自己这张卡，不要碰全局的 _ucEl（否则会把刚打开的新卡关掉） */
    setTimeout(function () {
      var h = function (ev) {
        if (!card || !card.parentNode) { document.removeEventListener('click', h); return; }
        if (!card.contains(ev.target)) {
          closeCard(card);
          document.removeEventListener('click', h);
        }
      };
      document.addEventListener('click', h);
    }, 50);
  }

  function closeCard(target) {
    var c = target || _ucEl;
    if (!c) { _ucKey = ''; return; }
    c.style.opacity = '0';
    c.style.transform = 'scale(.85)';
    /* ★ 立刻摘掉 id，避免 document.getElementById('user-card') 拿到正在淡出的旧卡 */
    c.removeAttribute('id');
    setTimeout(function () { if (c.parentNode) c.parentNode.removeChild(c); }, 220);
    if (_ucEl === c) { _ucEl = null; _ucKey = ''; }
  }

  window.showUserCard = showUserCard;

  function saveExp(btn) {
    var inp = document.getElementById('uc-exp-in');
    if (!inp) return;
    var card = document.getElementById('user-card');
    var uid = card ? card.getAttribute('data-uid') : '';
    var val = parseInt(inp.value, 10) || 0;
    fetch('/api/comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'setexp', uid: uid, exp: val })
    }).then(function (r) { return r.json(); }).then(function (d) {
      var wrap = document.getElementById('uc-exp-edit');
      if (!wrap) return;
      var span = document.createElement('span');
      span.setAttribute('data-uid', uid);
      span.setAttribute('data-xp', String(val));
      span.style.cssText = 'cursor:pointer;text-decoration:underline dotted';
      span.onclick = function () { editExp(span); };
      span.textContent = '经验 ' + val;
      wrap.parentNode.replaceChild(span, wrap);
      if (d.ok) { try { load(); } catch (e) {} } else { alert('保存失败：' + (d.error || '')); }
    });
  }
  window.saveExp = saveExp;
  
  function welcome() {
    var qs = new URLSearchParams(location.search);
    var text = '';
    if (qs.get('authok')) { text = 'ようこそ、<b>' + esc(qs.get('name') || '') + '</b>'; }
    else if (qs.get('authout')) { text = 'またね！'; }
    else { return; }   // 只登录/登出回跳显示，去掉 localStorage 触发
    var el = document.createElement('div');
    el.className = 'c-welcome';
    el.innerHTML = text;
    document.body.appendChild(el);
    setTimeout(function () {
      el.style.animation = 'none';   // 解除 welIn 锁，hide 过渡才生效
      el.classList.add('hide');
      setTimeout(function () { el.remove(); }, 600);
    }, 2600);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
  }
 
  function loadAuth() {
    var box = document.getElementById('c-auth');
    if (!box) return;
    fetch('/api/auth?action=me').then(function (r) { return r.json(); }).then(function (d) {
      if (d.loggedIn) {
        MY_UID = d.uid || '';
        var nickIn = document.getElementById('c-nick');
        if (nickIn) nickIn.style.display = 'none';
        window._ccNick = d.nick || d.name || d.login || '';
        window._ccAva = d.avatar || d.ava || d.head || '';
        box.innerHTML = '<span>' + esc(window._ccNick) + (d.verified ? ' <b>已认证</b>' : '') + '</span>';
        syncComposerAva();
      } else {
        box.innerHTML = '';
      }
    }).catch(function () {});
  }

  
  /* ★ 文章级「开放评论区」开关（后台编辑器 → D1 articles.meta.comments）：
     以前这个开关没有任何消费者，现在前端据此收起输入框并给一句提示。 */
  function applyCommentSwitch(allow) {
    var form = document.getElementById('comment-form');
    if (!form) return;
    var off = (allow === false);
    form.style.display = off ? 'none' : '';
    var box = document.getElementById('cc-off');
    if (off && !box) {
      box = document.createElement('div');
      box.id = 'cc-off';
      box.className = 'cc-hint';
      box.innerHTML = '<b>本文已关闭评论区</b>';
      var head = document.querySelector('.cc-head');
      if (head && head.parentNode) head.parentNode.insertBefore(box, head.nextSibling);
    } else if (!off && box && box.parentNode) {
      box.parentNode.removeChild(box);
    }
  }

  /* ★ 2026-11-07：从用户主页的评论列表点过来（/blog/<slug>#cid-<id>）时，
     定位到那条评论并闪一下。
     ★ 评论是异步拉的，所以由 load() 在 renderFiltered() 之后调用；找不到就安静返回
       （评论被删 / 被筛选掉了都算正常情况）。
     ★ 楼中楼超过 3 条会折叠（.cmt-sub-x 是 display:none），目标在里面时要先展开，
       否则 scrollIntoView 的落点会偏。 */
  var _hashDone = '';
  function gotoHashComment() {
    var m = String(location.hash || '').match(/^#cid-(.+)$/);
    if (!m) return;
    var id = m[1];
    try { id = decodeURIComponent(id); } catch (e) {}
    if (_hashDone === id) return;
    var el = document.getElementById('cid-' + id);
    if (!el) return;
    _hashDone = id;
    var subs = el.closest ? el.closest('.cmt-subs.collapsed') : null;
    if (subs) {
      var btn = subs.querySelector('[data-expand]');
      if (btn) toggleSubs(btn);
    }
    requestAnimationFrame(function () {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('cc-hit');
      setTimeout(function () { el.classList.remove('cc-hit'); }, 2600);
    });
  }

  function load() {
    var list = document.getElementById('comment-list');
    fetch('/api/comment?slug=' + encodeURIComponent(SLUG))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var cs = d.comments || [];
        allComments = cs;
        applyCommentSwitch(d.allowComments);
        var _cnt = document.getElementById('cc-count');
        if (_cnt) _cnt.textContent = cs.length ? ('· ' + cs.length + ' 条') : '';
        if (!cs.length) {
          list.innerHTML = emptyBox('还没有评论，来抢沙发吧', '有什么想说的，写在上面就好');
          syncComposerAva();
          return;
        }
        map2 = {};
        cs.forEach(function (c) { map2[c.id] = c; });
        buildFilterBar();
        renderFiltered();
        syncComposerAva();
        /* hash 里带 #cid-xxx 就定位过去（用户主页的「原文楼层」链接） */
        setTimeout(gotoHashComment, 80);
      });
  }

  function onVote(e) {
    var btn = e.target.closest('[data-vote]');
    if (!btn) return;
    var id = btn.getAttribute('data-id');
    var type = btn.getAttribute('data-vote');
    var prev = LIKED[id] || '';
    var next = prev === type ? '' : type;
    var cc = map2[id] || {};
    fetch('/api/comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'vote', commentId: id, type: next, prevType: prev, slug: cc.slug || '', floor: cc.floor || '' })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d.ok) {
        if (next) { LIKED[id] = next; } else { delete LIKED[id]; }
        try { localStorage.setItem('blog_votes', JSON.stringify(LIKED)); } catch (err) {}
        load();
      }
    });
  }

  function onReply(e) {
    var btn = e.target.closest('[data-reply-id]');
    if (!btn) return;
    replyTo = { id: btn.getAttribute('data-reply-id'), nick: btn.getAttribute('data-reply-nick') };
    var hint = document.getElementById('c-reply-hint');
    if (hint) {
      hint.classList.remove('hidden');
      hint.innerHTML = '<span>正在回复 <b>@' + esc(replyTo.nick) + '</b></span>'
        + '<a href="javascript:void(0)" onclick="window.cancelReply()" class="cc-hint-x">取消</a>';
    }
    setTaPlaceholder();
    var ta = document.getElementById('c-content');
    if (ta) ta.focus();
  }

  function cancelReply() {
    replyTo = null;
    var hint = document.getElementById('c-reply-hint');
    if (hint) hint.classList.add('hidden');
    setTaPlaceholder();
  }

  function setTaPlaceholder() {
    var ta = document.getElementById('c-content');
    if (!ta) return;
    if (replyTo) { ta.placeholder = '回复 @' + replyTo.nick + '...'; return; }
    var b = document.getElementById('cc-ai');
    ta.placeholder = (b && b.classList.contains('on')) ? '想问 MiMo 什么？发表后由它作答' : '写下你的评论...';
  }
  function ccToggleAI() {
    var b = document.getElementById('cc-ai');
    if (!b) return;
    var on = b.classList.toggle('on');
    try { localStorage.setItem('blog_askai', on ? '1' : '0'); } catch (e) {}
    var out = document.getElementById('cc-ai-out');
    if (!on && out) { out.style.display = 'none'; out.innerHTML = ''; }
    setTaPlaceholder();
  }
  window.ccToggleAI = ccToggleAI;
  
  function onSubmit(e) {
    e.preventDefault();
    var hp = document.getElementById('c-hp').value;
    if (hp) return;
    if (Date.now() - LOAD_TIME < 2000) {
      var m0 = document.getElementById('c-msg');
      m0.textContent = '请稍候再提交'; m0.style.color = '#b06d6d';
      return;
    }
    var nick = document.getElementById('c-nick').value.trim();
    var content = document.getElementById('c-content').value.trim();
    var msg = document.getElementById('c-msg');
    if (!content) { msg.textContent = '请输入内容'; msg.style.color = '#b06d6d'; return; }
    var aiBtn = document.getElementById('cc-ai');
    if (aiBtn && aiBtn.classList.contains('on') && window.MiMoAsk) {
      var aiOut = document.getElementById('cc-ai-out');
      var sb = document.querySelector('#comment-form .cc-submit');
      msg.textContent = '';
      if (sb) { sb.disabled = true; sb.style.opacity = '.6'; sb.textContent = 'MiMo 作答中'; }
      var started = window.MiMoAsk(content, aiOut, function (ok, err) {
        if (sb) { sb.disabled = false; sb.style.opacity = ''; sb.textContent = '发表'; }
        if (!ok) { msg.textContent = err || 'AI 作答失败'; msg.style.color = '#b06d6d'; }
      });
      if (started) return;
      if (sb) { sb.disabled = false; sb.style.opacity = ''; sb.textContent = '发表'; }
    }
    var payload = { slug: SLUG, nickname: nick, content: content, hp: hp, loadTime: LOAD_TIME, uid: MY_UID || deviceUid() };
    if (replyTo) payload.parentId = replyTo.id;

    function done(d) {
      if (d && d.ok) {
        msg.textContent = '发表成功'; msg.style.color = '#16a34a';
        document.getElementById('c-content').value = '';
        cancelReply();
        try { localStorage.setItem('blog_nick', nick); } catch (err) {}
        setTimeout(function () { location.reload(); }, 600);
      } else {
        msg.textContent = (d && d.error) || '发表失败'; msg.style.color = '#b06d6d';
      }
    }

    /* ★ 命中敏感词时后端会回 needAck：先弹「三思而行」，确认后才带 ack=1 重发
       （ack 只在第二次带上，这样用户取消不会留下通报记录） */
    function post(acked) {
      if (acked) payload.ack = '1';
      fetch('/api/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.needAck) {
          var ask = window.modWarn ? window.modWarn(d.hits, { kind: 'comment' }) : Promise.resolve(false);
          ask.then(function (ok) {
            if (ok) post(true);
            else { msg.textContent = '已取消，改完再发表'; msg.style.color = '#a08455'; }
          });
          return;
        }
        done(d);
      }).catch(function () {
        msg.textContent = '网络不太顺，再试一次'; msg.style.color = '#b06d6d';
      });
    }
    post(false);
  }

  function view() {
    try {
      fetch('/api/blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'view', slug: SLUG })
      });
    } catch (err) {}
  }

  function initPostVote() {
    var likeBtn = document.getElementById('post-like');
    var disBtn = document.getElementById('post-dislike');
    if (!likeBtn || !disBtn) return;
    var likeN = document.getElementById('post-like-n');
    var disN = document.getElementById('post-dislike-n');
    function apply() {
      var v = POST_VOTED[SLUG] || '';
      likeBtn.classList.toggle('vote-on', v === 'like');
      disBtn.classList.toggle('vote-on', v === 'dislike');
      if (likeN) likeN.textContent = POST_LIKES;
      if (disN) disN.textContent = POST_DISLIKES;
    }
    function doVote(type) {
      var prev = POST_VOTED[SLUG] || '';
      var next = prev === type ? '' : type;
      fetch('/api/blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'postvote', slug: SLUG, type: next, prevType: prev })
      }).then(function (r) { return r.json(); }).then(function (d) {
        if (d.ok) {
          if (prev === 'like') POST_LIKES -= 1;
          if (prev === 'dislike') POST_DISLIKES -= 1;
          if (next === 'like') POST_LIKES += 1;
          if (next === 'dislike') POST_DISLIKES += 1;
          if (next) { POST_VOTED[SLUG] = next; } else { delete POST_VOTED[SLUG]; }
          try { localStorage.setItem('post_vote', JSON.stringify(POST_VOTED)); } catch (err) {}
          apply();
        }
      });
    }
    likeBtn.addEventListener('click', function () { doVote('like'); });
    disBtn.addEventListener('click', function () { doVote('dislike'); });
    apply();
  }

  function init() {
    build();
    load();
    loadAuth();
    welcome();
    view();
    initPostVote();
    document.getElementById('comment-form').addEventListener('submit', onSubmit);
    /* 点空白处 / 按 Esc 收起「插入」菜单 */
    document.addEventListener('click', function (e) {
      var box = document.getElementById('cc-att');
      if (box && !box.contains(e.target)) ccCloseAtt();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.keyCode === 27) ccCloseAtt();
    });
    document.getElementById('comment-list').addEventListener('click', function (e) {
      if (e.target.closest('.c-reason-hd')) { var r = e.target.closest('.c-reason'); if (r) r.classList.toggle('open'); return; }
      if (e.target.closest('[data-expand]')) { toggleSubs(e.target.closest('[data-expand]')); return; }
      if (e.target.closest('[data-vote]')) { onVote(e); return; }
      if (e.target.closest('[data-reply-id]')) { onReply(e); return; }
    });
  }

  function uploadCommentImg() {
    var inp = document.getElementById('c-img');
    var ta = document.getElementById('c-content');
    if (!inp || !ta || !inp.files || !inp.files[0]) return;

    var f = inp.files[0];
    if (f.size > 8 * 1024 * 1024) {
      setMsg('图片太大（上限 8MB），请先压缩');
      inp.value = '';
      return;
    }
    setMsg('图片上传中…');

    var fd = new FormData();
    fd.append('file', f);
    fetch('/api/upload', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        inp.value = '';
        if (d && d.ok) {
          ta.value = ta.value ? ta.value + '\ni:' + d.url : 'i:' + d.url;
          setMsg('图片已插入');
        } else {
          setMsg('上传失败：' + ((d && d.error) || '未知错误'));
        }
      })
      .catch(function () { inp.value = ''; setMsg('上传失败：网络错误'); });
  }
  window.uploadCommentImg = uploadCommentImg;

  /* ===== 画板：导出 PNG → 上传 → 插入「i:URL」（和「图片」按钮同一条通路） ===== */
  function uploadCommentBlob(blob, ext) {
    var ta = document.getElementById('c-content');
    if (!ta) return Promise.reject(new Error('找不到评论框'));
    var fd = new FormData();
    fd.append('file', blob, 'doodle.' + (ext || 'png'));   /* 扩展名跟着画板导出的真实格式走 */
    setMsg('画板图片上传中…');
    return fetch('/api/upload', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) throw new Error((d && d.error) || '上传失败');
        ta.value = ta.value ? ta.value + '\ni:' + d.url : 'i:' + d.url;
        try { ta.dispatchEvent(new Event('input')); } catch (e) {}   /* 让字数统计跟上 */
        setMsg('画板图片已插入');
      });
  }
  window.ccOpenDrawPad = function () {
    if (!window.openDrawPad) { setMsg('画板脚本没加载上，刷新页面再试'); return; }
    window.openDrawPad({
      title: '画板',
      onDone: function (blob, ext) { return uploadCommentBlob(blob, ext); }
    });
  };

  /* ===== 工具菜单：「图片 / 画板 / 录音」收进「插入」一个按钮 ===== */
  function ccAttBtn() { return document.getElementById('cc-att-btn'); }
  function ccAttMenu() { return document.getElementById('cc-att-menu'); }

  /* 收起动画时长，必须和 .cc-menu.closing 的 animation 时长一致 */
  var CC_MENU_OUT = 150;

  function ccCloseAtt() {
    var m = ccAttMenu(), b = ccAttBtn();
    if (b) { b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); }
    if (!m) return;
    if (m.classList.contains('hidden') || m.classList.contains('closing')) return;
    /* 先播收起动画，动画结束再真正 display:none（否则会「啪」地消失，很生硬） */
    m.classList.add('closing');
    clearTimeout(m._closeT);
    m._closeT = setTimeout(function () {
      m.classList.add('hidden');
      m.classList.remove('closing');
    }, CC_MENU_OUT);
  }
  window.ccCloseAtt = ccCloseAtt;

  /* 录音时「插入」按钮直接变成「停止」，状态不丢 */
  function setAttLabel(txt, on) {
    var b = ccAttBtn(), t = document.getElementById('cc-att-txt');
    if (t) t.textContent = txt;
    if (b) { if (on) { b.classList.add('rec-on'); } else { b.classList.remove('rec-on'); } }
  }

  window.ccToggleAtt = function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (recording || recPending) { toggleRecord(); return; }   /* 录音中：这个按钮就是「停止」 */
    var m = ccAttMenu();
    if (!m) return;
    var b = ccAttBtn();

    /* 正在收起（还没 hidden）：直接收完，别停在半路 */
    if (m.classList.contains('closing')) {
      clearTimeout(m._closeT);
      m.classList.remove('closing');
      m.classList.add('hidden');
      return;
    }

    if (m.classList.contains('hidden')) {
      clearTimeout(m._closeT);
      m.classList.remove('closing');
      m.classList.remove('hidden');   /* 重新进入渲染树，ccMenuIn 会重新播放 */
      if (b) { b.classList.add('on'); b.setAttribute('aria-expanded', 'true'); }
    } else {
      ccCloseAtt();
    }
  };

  window.ccAttPick = function (kind) {
    ccCloseAtt();
    if (kind === 'img') { var f = document.getElementById('c-img'); if (f) f.click(); return; }
    if (kind === 'pad') { window.ccOpenDrawPad(); return; }
    if (kind === 'rec') { toggleRecord(); }
  };

  window.cancelReply = cancelReply;

  /* ===== 头像裁剪弹窗（Cropper.js） ===== */
  var __cropCss = document.createElement('style');
  __cropCss.textContent =
    '#crop-mask{position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:200;display:none;align-items:center;justify-content:center;padding:24px}' +
    '#crop-mask.show{display:flex}' +
    '#crop-box{background:#fff;border-radius:16px;overflow:hidden;width:100%;max-width:560px;box-shadow:0 24px 60px rgba(0,0,0,.5)}' +
    '.crop-head{display:flex;align-items:center;padding:14px 16px;border-bottom:1px solid #eee}' +
    '.crop-head b{font-size:14px}' +
    '#crop-x{margin-left:auto;border:0;background:none;font-size:18px;color:#9ca3af;cursor:pointer}' +
    '#crop-wrap{max-height:70vh;background:#000}' +
    '#crop-img{display:block;max-width:100%}' +
    '.crop-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px}' +
    '.crop-foot button{border:0;border-radius:8px;padding:7px 16px;cursor:pointer;font-size:13px}' +
    '#crop-cancel{background:#eee;color:#374151}' +
    '#crop-ok{background:#4c708d;color:#fff}';
  document.head.appendChild(__cropCss);

  var cropper = null;
  function ensureCropper(cb) {
    if (window.Cropper) return cb();
    if (!document.getElementById('cropper-css')) {
      var lk = document.createElement('link'); lk.id = 'cropper-css'; lk.rel = 'stylesheet';
      lk.href = 'https://cdn.jsdelivr.net/npm/cropperjs@1.6.2/dist/cropper.min.css';
      document.head.appendChild(lk);
    }
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/cropperjs@1.6.2/dist/cropper.min.js';
    s.onload = cb;
    document.head.appendChild(s);
  }
  function closeCrop() {
    var mask = document.getElementById('crop-mask');
    if (mask) mask.classList.remove('show');
    if (cropper) { try { cropper.destroy(); } catch (e) {} cropper = null; }
    var img = document.getElementById('crop-img');
    if (img) img.src = '';
  }
  function openCrop(file, cb) {
    ensureCropper(function () {
      if (!document.getElementById('crop-mask')) {
        var mask = document.createElement('div');
        mask.id = 'crop-mask';
        mask.innerHTML = '<div id="crop-box"><div class="crop-head"><b>调整头像</b><button id="crop-x">×</button></div><div id="crop-wrap"><img id="crop-img" alt=""></div><div class="crop-foot"><button id="crop-cancel">取消</button><button id="crop-ok">确定</button></div></div>';
        document.body.appendChild(mask);
      }
      var mask = document.getElementById('crop-mask');
      mask.classList.add('show');
      var img = document.getElementById('crop-img');
      img.src = URL.createObjectURL(file);
      if (cropper) cropper.destroy();
      cropper = new Cropper(img, { aspectRatio: 1, viewMode: 1, autoCropArea: 1, dragMode: 'move' });
      document.getElementById('crop-x').onclick = closeCrop;
      document.getElementById('crop-cancel').onclick = closeCrop;
      document.getElementById('crop-ok').onclick = function () {
        var canvas = cropper.getCroppedCanvas({ width: 512, height: 512, imageSmoothingQuality: 'high' });
        canvas.toBlob(function (b) { closeCrop(); cb(b); }, 'image/jpeg', 0.9);
      };
    });
  }

  function uploadAvatar() {
    var nickEl = document.getElementById('c-nick');
    var nick = nickEl ? nickEl.value.trim() : '';
    if (!nick) nick = window._ccNick || '';
    if (!nick) { var m0 = document.getElementById('c-msg'); m0.textContent = '请先填写昵称再上传头像'; return; }
    var inp = document.getElementById('c-avatar');
    inp.onchange = function () {
      if (!inp.files || !inp.files[0]) return;
      var file = inp.files[0];
      inp.value = '';
      openCrop(file, function (blob) {
        var fd = new FormData();
        fd.append('file', blob, 'avatar.jpg');
        fetch('/api/upload', { method: 'POST', body: fd }).then(function (r) { return r.json(); }).then(function (d) {
          if (!d || !d.ok) {
            setMsg('头像上传失败：' + ((d && d.error) || '未知错误'));
            return;
          }
          var pv = document.getElementById('c-ava-preview');
          if (pv) { pv.src = d.url; pv.style.display = 'inline-block'; }
          fetch('/api/comment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'bindavatar', nickname: nick, url: d.url, uid: MY_UID || deviceUid() }) })
            .then(function (r) { return r.json(); }).then(function (x) {
              var m = document.getElementById('c-msg');
              if (m) { m.textContent = x.ok ? '头像已更新' : (x.needLogin ? '请先登录后再保存头像' : '绑定失败'); m.style.color = x.ok ? '#5f8f74' : '#b06d6d'; }
            });
        });
      });
    };
    inp.click();
  }
  window.uploadAvatar = uploadAvatar;

  /* ===== 语音播放（原生，稳定出声） ===== */
  var voiceAudio = null, curEl = null;
  function playVoice(el) {
    var src = el.getAttribute('data-src');
    if (!voiceAudio) { voiceAudio = new Audio(); voiceAudio.preload = 'metadata'; }
    if (voiceAudio.dataset.src === src && !voiceAudio.paused) {
      voiceAudio.pause(); el.classList.remove('playing'); return;
    }
    if (curEl) { curEl.classList.remove('playing'); }
    voiceAudio.src = src; voiceAudio.dataset.src = src;
    voiceAudio.onended = function () { el.classList.remove('playing'); };
    var pr = voiceAudio.play(); if (pr && pr.catch) pr.catch(function () {});
    el.classList.add('playing');
    curEl = el;
  }
  function prefillVoiceDurations() {
    var bubbles = root.querySelectorAll('.voice-bubble');
    for (var i = 0; i < bubbles.length; i++) {
      (function (el) {
        var a = new Audio(); a.preload = 'metadata'; a.src = el.getAttribute('data-src');
        a.onloadedmetadata = function () {
          var d = Math.round(a.duration || 0);
          var s = el.querySelector('.voice-sec'); if (s) s.textContent = d + '″';
        };
      })(bubbles[i]);
    }
  }
  window.playVoice = playVoice;

  /* ===== 评论语音录音 ===== */
  var mediaRecorder = null, audioChunks = [], recording = false, recTimer = null, recSeconds = 0;
  var recPending = false;
  var REC_MAX = 60;

  function setMsg(t) {
    var m = document.getElementById('c-msg');
    if (m) { m.textContent = t; }
  }

  /* ---------- 录音提示胶囊 ---------- */
  var _recCap = null, _recCapCss = false;

  function recCss() {
    if (_recCapCss) return;
    _recCapCss = true;
    var st = document.createElement('style');
    st.textContent =
      '#rec-cap{position:fixed;top:72px;left:50%;z-index:998;'
    + 'transform:translate(-50%,-24px) scale(.92);'
    + 'width:min(320px,calc(100vw - 32px));box-sizing:border-box;'
    + 'padding:12px 16px 13px;border-radius:16px;pointer-events:none;'
    + 'background:#fff;border:1px solid #e5e7eb;box-shadow:0 18px 50px rgba(0,0,0,.2);'
    + 'font-family:"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;'
    + 'opacity:0;transition:opacity .26s cubic-bezier(.22,1,.36,1),transform .34s cubic-bezier(.22,1,.36,1)}'
    + '.dark #rec-cap{background:#1f1f1f;border-color:#2a2a2a;box-shadow:0 18px 50px rgba(0,0,0,.55)}'
    + '#rec-cap.show{opacity:1;transform:translate(-50%,0) scale(1)}'

    + '.rc-top{display:flex;align-items:center;gap:8px}'
    + '.rc-dot{width:9px;height:9px;border-radius:50%;background:#c07b7b;flex-shrink:0}'
    + '#rec-cap.live .rc-dot{animation:recPulse 1.15s cubic-bezier(.22,1,.36,1) infinite}'
    /* ★ 只做缩放 + 淡出，不再用 box-shadow 扩散光圈（用户明确不要光效） */
    + '@keyframes recPulse{0%,100%{transform:scale(1);opacity:1}'
    + '50%{transform:scale(.82);opacity:.72}}'

    + '.rc-label{font-size:12.5px;font-weight:700;color:#111827;letter-spacing:.01em}'
    + '.dark .rc-label{color:#e5e7eb}'
    + '.rc-time{margin-left:auto;font-size:12.5px;font-weight:700;'
    + 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;'
    + 'color:#c07b7b;font-variant-numeric:tabular-nums;letter-spacing:.02em}'
    + '#rec-cap.warn .rc-dot{background:#bf9a63}'
    + '#rec-cap.warn .rc-time{color:#bf9a63}'
    + '#rec-cap.over .rc-time{color:#c07b7b;animation:recBlink .8s steps(2,end) infinite}'
    + '@keyframes recBlink{50%{opacity:.3}}'
    + '#rec-cap.err .rc-dot{background:#9ca3af;animation:none}'
    + '#rec-cap.err .rc-time{color:#9ca3af;animation:none}'

    + '.rc-bar{height:4px;border-radius:2px;margin-top:10px;overflow:hidden;background:rgba(156,163,175,.24)}'
    + '.rc-bar i{display:block;height:100%;width:0;border-radius:2px;'
    + 'background:#c78e8e;'
    + 'transition:width .35s linear,background .3s}'
    + '#rec-cap.warn .rc-bar i{background:#c2a270}'
    + '#rec-cap.err .rc-bar{display:none}'

    + '.rc-hint{font-size:10.5px;color:#9ca3af;margin-top:8px;line-height:1.5}'
    + '.dark .rc-hint{color:#6b7280}'

    /* 录音时按钮变红 */
    + '.cc-tool.rec-on,.cc-mi.rec-on{background:rgba(192,123,123,.1);border-color:rgba(192,123,123,.42);color:#b06b6b}'
    + '.cc-tool.rec-on:hover{background:rgba(192,123,123,.16);border-color:#b06b6b;color:#b06b6b}'
    + '.dark .cc-tool.rec-on{background:rgba(192,123,123,.16);border-color:rgba(214,150,150,.45);color:#d69a9a}'
    + '.dark .cc-tool.rec-on:hover{background:rgba(192,123,123,.24);border-color:#d69a9a;color:#d69a9a}'

    + '@media(max-width:640px){#rec-cap{top:auto;bottom:92px}}'
    + '@media(prefers-reduced-motion:reduce){'
    + '#rec-cap.live .rc-dot,#rec-cap.over .rc-time{animation:none!important}}';
    document.head.appendChild(st);
  }

  function recCapShow(mode, label) {
    recCss();
    if (!_recCap) {
      _recCap = document.createElement('div');
      _recCap.id = 'rec-cap';
      _recCap.innerHTML =
        '<div class="rc-top">'
      +   '<span class="rc-dot"></span>'
      +   '<span class="rc-label"></span>'
      +   '<span class="rc-time"></span>'
      + '</div>'
      + '<div class="rc-bar"><i></i></div>'
      + '<div class="rc-hint"></div>';
      document.body.appendChild(_recCap);
    }
    var labelEl = _recCap.querySelector('.rc-label');
    var timeEl  = _recCap.querySelector('.rc-time');
    var hintEl  = _recCap.querySelector('.rc-hint');

    _recCap.className = '';
    if (mode === 'wait') {
      labelEl.textContent = '请求麦克风权限…';
      timeEl.textContent = '';
      hintEl.textContent = '请在浏览器弹出的提示里点「允许」';
    } else if (mode === 'live') {
      _recCap.classList.add('live');
      labelEl.textContent = '录音中';
      timeEl.textContent = '00:00';
      hintEl.textContent = '点击「停止」结束 · 最长 ' + REC_MAX + ' 秒';
      _recCap.querySelector('.rc-bar i').style.width = '0%';
    } else if (mode === 'err') {
      _recCap.classList.add('err');
      labelEl.textContent = label || '无法录音';
      timeEl.textContent = '';
      hintEl.textContent = '';
    }
    requestAnimationFrame(function () { if (_recCap) _recCap.classList.add('show'); });
    clearTimeout(_recCap._hideT);
  }

  function recCapTick(sec) {
    if (!_recCap) return;
    var pct = Math.min(100, (sec / REC_MAX) * 100);
    var m = Math.floor(sec / 60), s = sec % 60;
    function p(n) { return (n < 10 ? '0' : '') + n; }
    _recCap.querySelector('.rc-time').textContent = p(m) + ':' + p(s);
    _recCap.querySelector('.rc-bar i').style.width = pct + '%';
    _recCap.classList.toggle('warn', sec >= REC_MAX - 15 && sec < REC_MAX - 5);
    _recCap.classList.toggle('over', sec >= REC_MAX - 5);
  }

  function recCapHide(delay) {
    if (!_recCap) return;
    clearTimeout(_recCap._hideT);
    _recCap._hideT = setTimeout(function () {
      if (_recCap) _recCap.classList.remove('show');
    }, delay || 0);
  }

  /* ---------- 开关 ---------- */
  function toggleRecord() {
    if (recPending) return;              /* 权限请求中，忽略重复点击 */
    recording ? stopRec() : startRec();
  }
  window.toggleRecord = toggleRecord;

  /* ---------- 开始 ---------- */
  function startRec() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMsg('当前浏览器不支持录音');
      recCapShow('err', '当前浏览器不支持录音');
      recCapHide(2600);
      return;
    }

    recPending = true;
    setAttLabel('等待授权…', false);
    setMsg('');
    recCapShow('wait');

    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(function (stream) {
        recPending = false;

        var opts = {};
        if (window.MediaRecorder && MediaRecorder.isTypeSupported &&
            MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
          opts = { mimeType: 'audio/webm;codecs=opus' };
        }
        mediaRecorder = new MediaRecorder(stream, opts);
        audioChunks = [];
        mediaRecorder.ondataavailable = function (e) { audioChunks.push(e.data); };
        mediaRecorder.onstop = onRecStop;
        mediaRecorder.start();

        recording = true;
        recSeconds = 0;

        var b = document.getElementById('c-record');
        if (b) { b.textContent = '停止 (0s)'; b.classList.add('rec-on'); }
        setAttLabel('停止 (0s)', true);

        recCapShow('live');
        recCapTick(0);

        recTimer = setInterval(function () {
          recSeconds++;
          var b2 = document.getElementById('c-record');
          if (b2) b2.textContent = '停止 (' + recSeconds + 's)';
          setAttLabel('停止 (' + recSeconds + 's)', true);
          recCapTick(recSeconds);
          if (recSeconds >= REC_MAX) stopRec();
        }, 1000);
      })
      .catch(function (e) {
        recPending = false;
        var name = (e && (e.name || '')) || '';
        var msg = /NotAllowed|Permission/i.test(name)
          ? '麦克风权限被拒绝'
          : ('无法访问麦克风：' + ((e && e.message) || e));
        setMsg(msg);
        recCapShow('err', msg);
        recCapHide(3000);
        setAttLabel('插入', false);
      });
  }

  /* ---------- 停止 ---------- */
  function stopRec() {
    if (!mediaRecorder || mediaRecorder.state !== 'recording') return;
    clearInterval(recTimer);
    recording = false;
    recPending = false;
    mediaRecorder.stop();
    if (mediaRecorder.stream) {
      mediaRecorder.stream.getTracks().forEach(function (t) { t.stop(); });
    }
    var b = document.getElementById('c-record');
    if (b) { b.textContent = '录音'; b.classList.remove('rec-on'); }
    setAttLabel('插入', false);
    recCapHide(150);      /* 立刻收起，让位给右下角的进度面板 */
  }

  function convertToWav(blob, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      ctx.decodeAudioData(reader.result, function (buffer) {
        cb(encodeWav(buffer));
      }, function () {
        cb(blob);
      });
    };
    reader.readAsArrayBuffer(blob);
  }
  function encodeWav(buffer) {
    var numCh = buffer.numberOfChannels, sr = buffer.sampleRate, len = buffer.length;
    var bytesPerSample = 2, blockAlign = numCh * bytesPerSample, dataSize = len * blockAlign;
    var ab = new ArrayBuffer(44 + dataSize);
    var dv = new DataView(ab), off = 0;
    function ws(s){ for (var i=0;i<s.length;i++) dv.setUint8(off++, s.charCodeAt(i)); }
    function u32(v){ dv.setUint32(off, v, true); off += 4; }
    function u16(v){ dv.setUint16(off, v, true); off += 2; }
    ws('RIFF'); u32(36 + dataSize); ws('WAVE');
    ws('fmt '); u32(16); u16(1); u16(numCh); u32(sr); u32(sr * blockAlign); u16(blockAlign); u16(16);
    ws('data'); u32(dataSize);
    var chans = [];
    for (var c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));
    for (var i = 0; i < len; i++) {
      for (var c = 0; c < numCh; c++) {
        var s = Math.max(-1, Math.min(1, chans[c][i]));
        dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  function onRecStop() {
    var blob = new Blob(audioChunks, { type: 'audio/webm' });
    var fd = new FormData();
    fd.append('file', blob, 'voice.webm');
    setMsg('① 语音上传中…');
    fetch('/api/upload', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) { setMsg('上传失败：' + (d.error || '')); return; }
        setMsg('② 语音转写中…（最长 20 秒）');
        convertToWav(blob, function (wavBlob) {
          var fr = new FileReader();
          fr.onload = function () {
            fetch('/api/ai', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'asr', audio: fr.result })
            }).then(function (r) { return r.json(); })
              .then(function (a) {
                var ta = document.getElementById('c-content');
                var base = (ta.value ? ta.value + '\n' : '') + '音频:' + d.url;
                var note = '语音已插入';
                if (a.ok && a.text) { base += '\n' + a.text; note = '语音+文字已插入，可发表'; }
                else { note = '语音已插入（文字识别失败）'; }
                ta.value = base;
                setMsg(note);
              })
              .catch(function () {
                var ta = document.getElementById('c-content');
                ta.value = (ta.value ? ta.value + '\n' : '') + '音频:' + d.url;
                setMsg('语音已插入（文字识别失败）');
              });
          };
          fr.readAsDataURL(wavBlob);
        });
      })
      .catch(function () { setMsg('上传失败'); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
