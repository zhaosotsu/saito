/* ===== assets/js/messages.js —— 私信页（/messages） =====
   后端 functions/api/message.js。样式在本文件里注入（跟 comments.js / profile.js 一个做法）。
   要点：
     · 必须登录才能用（接口 401 → 页面直接给「去登录」卡片）；
     · 会话列表 + 聊天区两栏；窄屏是**整屏推入**（iMessage 式）：打开会话给 body 挂 .msg-chatmode，
       返回列表走 popstate —— 所以手机返回键 / 侧滑手势也能用，不会把人踹出这个页面；
     · 视觉 / 动画照 iMessage：
         - 气泡尾巴（只有连发消息的**最后一条**长尾巴，同色方块 + 背景色“切刀”拼出月牙）；
         - 连发分组（同一个人 5 分钟内算一组：组内间距 2px、头像只在末条显示）；
         - 居中时间分隔条（今天 / 昨天 / 周几 / 月日）；
         - 新消息从下方弹出（translateY + scale 弹簧缓动）；
         - 发送按钮有字才从输入框右侧“长”出来（宽度 + 缩放一起跑）；
       ★ 首屏**不整屏一起弹**：第一次进某个会话时只有最后 8 条错开淡入，更早的直接出现；
         用户点会话切到看过的会话 → 整块右移淡入；轮询 / 自己发送 → 只给新消息播弹簧弹出；
     · 发送命中敏感词 → 调 window.modWarn()（assets/js/moderation.js）→
       用户点「仍要发布」才带 ack=1 重发；
     · 每 12 秒刷新一次会话列表（顺带把当前会话的新消息拉回来）；
       用户正往上翻时**不打断**，只在列表右下角浮出一个「回到最新」按钮。
   ★ 2026-11-09：
     · 输入区补齐微信式功能 —— 语音（MediaRecorder）、图片、文件、位置、分组表情，
       「更多」里还有导出本会话 / 导出全部会话；
     · 撤回只允许**自己发的、2 分钟内**的消息（后端同样校验），撤回后双方看到
       「撤回了一条消息」占位，不再物理删除；
     · 会话头部的「清空」只从**自己这边**隐藏（后端 from_hidden / to_hidden），
       对方仍保留自己的记录 —— 跟微信「清空聊天记录」一致；
     · 消息类型约定（content 字符串）：i: 图片 / f: 文件 / v: 语音 / l: 位置，
       解析集中在 contentHtml() / previewOf()，别再各写一套正则。
   ★ 移动端：面板高度跟着 visualViewport 走（JS 写 --msg-vh），键盘弹起时列表跟着缩、输入框贴着键盘；
     输入框字号固定 16px（iOS 聚焦时不会把整页放大）；Enter 发送会避开中文输入法选词的回车
     （e.isComposing / keyCode 229）。 */
(function () {
  'use strict';

  var root = document.getElementById('msg-root');
  if (!root) return;

  var qs = new URLSearchParams(location.search);
  var PEER = qs.get('with') || '';
  var THREADS = [];
  var TIMER = null;
  var SENDING = false;
  var REC = null;       /* ★ 2026-11-09：正在录音的状态（MediaRecorder / stream / chunks / timer） */
  var AUDIO_CACHE = {}; /* ★ 2026-11-09：语音按 URL 缓存 Audio，轮询重渲染后还能继续播 */
  var PLAYING_URL = ''; /* 当前正在播放的语音 URL（渲染后据此恢复 .on 状态） */
  var LIST = [];        /* 当前会话的消息（发送成功后 push 进去再整体重渲染，分组逻辑只有一处） */
  var PENDING = {};     /* 本地刚发出、还没在服务器那份列表里出现的消息（见 mergePending） */
  var PEER_OBJ = null;  /* 当前会话的对方资料（渲染气泡头像要用） */
  var THREAD_SIG = '';  /* 会话列表的内容指纹：一模一样就不重建 DOM（免得打断点击 / 滚动 / 重播角标动画） */
  var UNSEEN = {};      /* 上次看到的每个会话的未读数（只有变了才让角标弹一下） */
  var UNREAD_TOTAL = -1; /* 上一轮的未读总数：只有变了才去同步 header 红点（免得每 12 秒都打一次接口） */
  var THREAD_ANIMATED = false; /* 会话列表是否已经播过“错开淡入”（只在第一次铺列表时播） */
  var SWAP_NEXT = false;       /* 下一次消息列表渲染要不要播“切会话”的右移淡入（点会话时置位） */
  var SWAP_T = null;           /* 上面那个 class 的摘除定时器 */
  var SEEN = {};        /* 消息 id → 已渲染过；只有不在里面的（新到的）才播入场动画 */
  var BOOTED = {};      /* 会话 id → 是否已经铺过首屏（首屏不播动画，否则满屏一起弹） */
  var AT_BOTTOM = true; /* 用户是不是贴着列表底部（决定新消息要不要自动滚） */
  var LAST_VH = 0;      /* 上一次的视口高度（移动端键盘 / 地址栏会让它变） */
  var ERR_T = null;     /* 错误提示自动退场的定时器 */
  var SEARCH = '';      /* 会话搜索词（只过滤本地 THREADS，不打接口） */
  var SEARCH_T = null;  /* 搜索输入防抖 */
  var DRAFT_T = null;   /* 草稿保存防抖 */

  /* ★ 2026-11-09：撤回时限 —— 跟后端 RECALL_MS 保持一致（2 分钟）。
     超过之后后端会拒绝，前端也不再显示「撤回」按钮。 */
  var RECALL_MS = 2 * 60 * 1000;

  /* ★ 2026-11-09：表情分组（微信式面板：常用 / 手势 / 符号） */
  var EMOJI_GROUPS = [
    { name: '常用', list: ['😀','😄','😂','🤣','😊','😍','🥰','😘','😎','🤔','😅','😭',
                          '😡','👍','👎','🙏','👏','🎉','❤️','🔥','🌹','☕','🍜','🐱',
                          '🐶','🌙','⭐','💤','🙈','🤝','✌️','🤞'] },
    { name: '手势', list: ['👋','🤚','✋','🖖','👌','🤌','🫰','🤏','🫵','👆','👇','👈',
                          '👉','☝️','🫡','🫶','🙌','🤲','💪','🦾','🙇','🙋','🤦','🤷'] },
    { name: '符号', list: ['✅','❌','❗','❓','⚠️','💯','🔥','✨','🎵','🎶','📌','📎',
                          '💡','💬','📢','🔔','⏰','🎁','🏆','⚡','🌈','☀️','🌧️','❄️'] }
  ];
  var EMOJI_CUR = 0;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function avaOf(p) {
    return (p && p.avatar) || ('https://api.dicebear.com/9.x/notionists/svg?seed=' + encodeURIComponent((p && p.nick) || 'x'));
  }

  /* ★ 2026-11-09：消息类型约定（后端原样存字符串，不区分类型）——
       i:<URL>                 图片
       f:<URL>|<名字>|<字节>   文件
       v:<URL>|<秒数>          语音
       l:<纬度>,<经度>|<名字>  位置
     只放行 http(s):// 和站内单斜杠路径，挡掉 `//evil.com/x.png` 这种协议相对写法。 */
  function safeUrl(u) {
    u = String(u || '');
    return /^(?:https?:\/\/|\/(?!\/))/i.test(u) ? u : '';
  }
  function isImgMsg(c) { return /^i:\s*\S+\s*$/.test(String(c || '')); }
  function imgUrlOf(c) {
    var mm = String(c || '').match(/^i:\s*(\S+)\s*$/);
    if (!mm) return '';
    return safeUrl(mm[1]);
  }
  function decodeName(s) {
    try { return decodeURIComponent(String(s || '')); } catch (e) { return String(s || ''); }
  }
  function parseFileMsg(c) {
    var mm = String(c || '').match(/^f:\s*(\S+?)(?:\|([^|]*))?(?:\|(\d+))?\s*$/);
    if (!mm) return null;
    var u = safeUrl(mm[1]);
    if (!u) return null;
    return { url: u, name: decodeName(mm[2] || '').slice(0, 80) || '文件', size: Number(mm[3] || 0) || 0 };
  }
  function parseVoiceMsg(c) {
    var mm = String(c || '').match(/^v:\s*(\S+?)(?:\|(\d+))?\s*$/);
    if (!mm) return null;
    var u = safeUrl(mm[1]);
    if (!u) return null;
    return { url: u, dur: Math.max(1, Math.min(600, Number(mm[2] || 1) || 1)) };
  }
  function parseLocMsg(c) {
    var mm = String(c || '').match(/^l:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\|([^|]*))?\s*$/);
    if (!mm) return null;
    var lat = Number(mm[1]), lng = Number(mm[2]);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat: lat, lng: lng, label: decodeName(mm[3] || '').slice(0, 60) || '我的位置' };
  }
  function msgKind(c) {
    if (isImgMsg(c)) return 'img';
    if (parseFileMsg(c)) return 'file';
    if (parseVoiceMsg(c)) return 'voice';
    if (parseLocMsg(c)) return 'loc';
    return 'text';
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (!n) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  /* 会话列表 / 通知里的短预览 */
  function previewOf(content, recalled) {
    if (recalled) return '撤回了一条消息';
    var c = String(content == null ? '' : content);
    if (isImgMsg(c)) return '[图片]';
    var f = parseFileMsg(c);
    if (f) return '[文件] ' + f.name;
    var v = parseVoiceMsg(c);
    if (v) return '[语音] ' + v.dur + '″';
    var l = parseLocMsg(c);
    if (l) return '[位置] ' + l.label;
    return c;
  }
  function contentHtml(m) {
    var c = String(m.content == null ? '' : m.content);
    if (isImgMsg(c)) {
      var u = imgUrlOf(c);
      if (u) return '<img class="msg-img" src="' + esc(u) + '" alt="" loading="lazy">';
      /* 格式对但地址不合法（比如协议相对 //evil.com/x.png）→ 不要把原文糊出来 */
      return '<span class="msg-img-bad">[图片无法显示]</span>';
    }
    var f = parseFileMsg(c);
    if (f) {
      return '<a class="msg-file" href="' + esc(f.url) + '" target="_blank" rel="noopener" download="' + esc(f.name) + '">' +
        '<span class="msg-file-ico">📄</span>' +
        '<span class="msg-file-body"><b>' + esc(f.name) + '</b><i>' + esc(fmtSize(f.size) || '文件') + '</i></span>' +
        '</a>';
    }
    var v = parseVoiceMsg(c);
    if (v) {
      return '<div class="msg-voice" data-play="' + esc(v.url) + '" role="button" tabindex="0" aria-label="播放语音">' +
        '<span class="msg-voice-ico">▶</span>' +
        '<span class="msg-voice-wave"><i></i><i></i><i></i><i></i></span>' +
        '<span class="msg-voice-dur">' + v.dur + '″</span>' +
        '</div>';
    }
    var l = parseLocMsg(c);
    if (l) {
      var href = 'https://www.openstreetmap.org/?mlat=' + l.lat + '&mlon=' + l.lng +
        '#map=16/' + l.lat + '/' + l.lng;
      return '<a class="msg-loc" href="' + esc(href) + '" target="_blank" rel="noopener">' +
        '<span class="msg-loc-ico">📍</span>' +
        '<span class="msg-loc-body"><b>' + esc(l.label) + '</b>' +
        '<i>' + l.lat.toFixed(5) + ', ' + l.lng.toFixed(5) + '</i></span>' +
        '</a>';
    }
    return esc(c);
  }

  /* ★ 2026-11-07：草稿（按会话存 localStorage）。切会话时保存旧的、恢复新的，
     刷新页面 / 切走再回来都不会把没发出去的字弄丢。 */
  function draftKey(uid) { return 'msgdraft:' + uid; }
  function saveDraft(uid) {
    if (!uid) return;
    try {
      var ta = document.getElementById('msg-input');
      var v = ta ? String(ta.value || '') : '';
      if (v.trim()) localStorage.setItem(draftKey(uid), v);
      else localStorage.removeItem(draftKey(uid));
    } catch (e) {}
  }
  function restoreDraft(uid) {
    var ta = document.getElementById('msg-input');
    if (!ta) return;
    var v = '';
    if (uid) { try { v = localStorage.getItem(draftKey(uid)) || ''; } catch (e) {} }
    ta.value = v;
    autoGrow(ta);
    syncSendBtn();
  }
  function clearDraft(uid) {
    if (!uid) return;
    try { localStorage.removeItem(draftKey(uid)); } catch (e) {}
  }

  /* 把文本插到输入框光标处（表情用） */
  function insertText(t) {
    var ta = document.getElementById('msg-input');
    if (!ta || ta.disabled) return;
    var v = String(ta.value || '');
    var s = (typeof ta.selectionStart === 'number') ? ta.selectionStart : v.length;
    var e = (typeof ta.selectionEnd === 'number') ? ta.selectionEnd : v.length;
    ta.value = v.slice(0, s) + t + v.slice(e);
    var pos = s + t.length;
    try { ta.focus(); ta.setSelectionRange(pos, pos); } catch (er) {}
    autoGrow(ta);
    syncSendBtn();
    saveDraft(PEER);
  }

  /* ★ 2026-11-09：表情 / 更多两个浮层互斥，点外面同时收起 */
  function hidePanels(except) {
    if (except !== 'emoji') {
      var eb = document.getElementById('msg-emoji');
      var ebtn = document.getElementById('msg-emoji-btn');
      if (eb) eb.hidden = true;
      if (ebtn) ebtn.classList.remove('on');
    }
    if (except !== 'more') {
      var mb = document.getElementById('msg-more');
      var mbtn = document.getElementById('msg-more-btn');
      if (mb) mb.hidden = true;
      if (mbtn) mbtn.classList.remove('on');
    }
  }
  function toggleEmoji(force) {
    var box = document.getElementById('msg-emoji');
    var btn = document.getElementById('msg-emoji-btn');
    if (!box) return;
    var show = (force === undefined) ? !!box.hidden : !!force;
    if (show) hidePanels('emoji');
    box.hidden = !show;
    if (btn) btn.classList.toggle('on', show);
  }
  function toggleMore(force) {
    var box = document.getElementById('msg-more');
    var btn = document.getElementById('msg-more-btn');
    if (!box) return;
    var show = (force === undefined) ? !!box.hidden : !!force;
    if (show) hidePanels('more');
    box.hidden = !show;
    if (btn) btn.classList.toggle('on', show);
  }
  function toDate(t) {
    var d = new Date(String(t || '').replace(' ', 'T'));
    if (isNaN(d.getTime())) d = new Date(Number(t) || 0);
    return d;
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  function hm(d) { return p2(d.getHours()) + ':' + p2(d.getMinutes()); }

  /* 会话列表右上的时间：今天只给 时:分，今年给 月/日，跨年给 年/月/日 */
  function fmtTime(t) {
    var d = toDate(t);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    if (dayKey(d) === dayKey(now)) return hm(d);
    if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + '/' + d.getDate();
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
  }
  function api(url, opt) {
    return fetch(url, opt).then(function (r) { return r.json().catch(function () { return {}; }); });
  }

  /* ---------- 时间条 / 分组 ---------- */
  /* iMessage 式的居中时间条：今天 / 昨天 / 前天 / 周几 / 月日 / 年月日 + 时:分 */
  function sepHtml(d) {
    if (isNaN(d.getTime())) return '<div class="msg-sep"></div>';
    var now = new Date();
    var head;
    if (dayKey(d) === dayKey(now)) head = '今天';
    else if (dayKey(d) === dayKey(new Date(now.getTime() - 86400000))) head = '昨天';
    else if (dayKey(d) === dayKey(new Date(now.getTime() - 86400000 * 2))) head = '前天';
    else if ((now - d) < 7 * 86400000) head = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    else if (d.getFullYear() === now.getFullYear()) head = (d.getMonth() + 1) + '月' + d.getDate() + '日';
    else head = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    return '<div class="msg-sep"><b>' + head + '</b> ' + hm(d) + '</div>';
  }
  /* 同一个人、间隔 < 5 分钟 → 算“连发”：中间的几条不长尾巴、间距压到 2px */
  function sameGroup(a, b) {
    if (!a || !b || a.mine !== b.mine) return false;
    /* 撤回消息单独占一行，不参与连发分组（否则尾巴 / 间距会套到一个灰色提示上） */
    if (a.recalled || b.recalled) return false;
    var ta = toDate(a.date).getTime(), tb = toDate(b.date).getTime();
    if (isNaN(ta) || isNaN(tb)) return true;
    return Math.abs(tb - ta) < 5 * 60 * 1000;
  }
  /* 要不要插时间条：跨天，或者隔了 15 分钟以上 */
  function needSep(prev, cur) {
    if (!prev) return true;
    var a = toDate(prev.date), b = toDate(cur.date);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return false;
    if (dayKey(a) !== dayKey(b)) return true;
    return (b - a) > 15 * 60 * 1000;
  }
  /* 把「本地刚发出、服务器那份列表还没带上」的消息补回去。
     慢网下 /api/message?action=list 的响应可能是发消息之前发出的 ——
     不补的话，自己刚发出去的那条会被权威列表覆盖掉（要等 12 秒轮询才回来）。
     ★ 服务器那份一旦带上了这个 id，就从 PENDING 里摘掉，交还给服务器。 */
  function mergePending(srv, pending) {
    var ids = {};
    for (var i = 0; i < srv.length; i++) ids[srv[i].id] = 1;
    Object.keys(pending).forEach(function (k) {
      if (ids[k]) delete pending[k];
      else srv.push(pending[k]);
    });
    return srv;
  }

  /* ---------- 滚动 ---------- */
  function listBox() { return document.getElementById('msg-list'); }
  function atBottom(box) { return box.scrollHeight - box.scrollTop - box.clientHeight < 60; }
  function showJump(on) {
    var j = document.getElementById('msg-jump');
    if (j) j.classList.toggle('on', !!on);
  }
  function hideJump() { showJump(false); }
  function scrollBottom(smooth) {
    var box = listBox();
    if (!box) return;
    AT_BOTTOM = true;
    hideJump();
    if (smooth && box.scrollTo) {
      try { box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }); return; } catch (e) {}
    }
    box.scrollTop = box.scrollHeight;
  }

  /* ---------- 视口（移动端键盘 / 地址栏） ----------
     面板高度 = --msg-vh（visualViewport 的高度）：键盘弹起它会变小 → 输入框自动贴到键盘上方。
     --msg-headh 是站点 header 的实测高度（窄屏整屏布局要减掉它）。 */
  function fitViewport(force) {
    var vv = window.visualViewport;
    var h = Math.round(vv ? vv.height : window.innerHeight);
    if (!force && Math.abs(h - LAST_VH) < 2) return;
    LAST_VH = h;
    var de = document.documentElement;
    de.style.setProperty('--msg-vh', h + 'px');
    var head = document.getElementById('msg-head');
    /* ★ 聊天模式下 header 是 display:none（offsetHeight = 0）——
       这时千万别把 --msg-headh 覆盖成 0，不然退出聊天模式后列表会被 header 压住 */
    if (head && head.offsetHeight) de.style.setProperty('--msg-headh', head.offsetHeight + 'px');
    /* 键盘弹起 / 地址栏收起后，原来贴着底部的会话继续贴底 */
    if (document.body.classList.contains('msg-chatmode') && AT_BOTTOM) {
      var box = listBox();
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  /* ---------- 样式（一次注入） ----------
     ★ --msg-bg 必须跟聊天区的实际背景一致：气泡尾巴的第二块伪元素拿它当“切刀”，
       背景对不上就会在尾巴旁边露出一小块色斑。
     ★ 这几个 CSS_ 常量必须在 addStyle() 之前赋值 —— IIFE 从上往下跑，addStyle() 在文件末尾才调用。 */
  var CSS_BASE =
    /* 配色（浅色；深色在下面覆盖。--msg-bg = 聊天区底色，尾巴的“切刀”也用它，
       ★ 所以它必须等于 #msg-list 的实际背景，且别让别的元素跑到气泡外侧 20px 内） */
    ':root{--msg-me:#0a84ff;--msg-me-fg:#fff;--msg-you:#e9e9eb;--msg-you-fg:#0b0b0b;'
    + '--msg-bg:#f7f8fa;--msg-pane:#fff;--msg-glass:rgba(255,255,255,.82);'
    + '--msg-line:rgba(60,60,67,.14);--msg-line2:rgba(60,60,67,.075);'
    + '--msg-dim:#8a8a8e;--msg-hover:#eeeef2;--msg-thumb:rgba(60,60,67,.3);'
    + '--msg-shadow:0 22px 56px -30px rgba(0,0,0,.36),0 2px 10px rgba(0,0,0,.035);'
    + '--msg-vh:100dvh;--msg-headh:104px}'
    + '@supports not (height:100dvh){:root{--msg-vh:100vh}}'
    /* ★ 2026-11-07：聊天区底色从纯黑/纯白各挪一格（#0f1012 / #f7f8fa）——
       纯黑配 #2c2c2e 的气泡太闷，纯白又和窗口边框糊在一起。
       ★ 必须是**纯色**：气泡尾巴的「切刀」伪元素用 var(--msg-bg) 盖出来的，
         换成渐变会在尾巴旁边露出一块色斑（见 CSS_CHAT 开头的注释）。 */
    + '.dark{--msg-you:#2c2c2e;--msg-you-fg:#f2f2f7;--msg-bg:#0f1012;--msg-pane:#1c1c1e;'
    + '--msg-glass:rgba(28,28,30,.76);--msg-line:rgba(255,255,255,.1);--msg-line2:rgba(255,255,255,.055);'
    + '--msg-hover:#2b2b2e;--msg-thumb:rgba(255,255,255,.2);--msg-shadow:none}'
    /* 外框：整块高度跟着 --msg-vh 走，两个面板各自内部滚动（页面本身不滚） */
    + '#msg-root{padding-top:104px;padding-bottom:28px}'
    + '.msg-wrap{display:grid;grid-template-columns:270px 1fr;gap:0;align-items:stretch;border-radius:18px;'
    + 'box-shadow:var(--msg-shadow);'
    + 'height:calc(var(--msg-vh) - 140px);min-height:460px;max-height:900px;transition:height .18s ease-out}'
    + '.msg-wrap.enter{animation:msgPanelIn .52s cubic-bezier(.22,1,.36,1) both}'
    + '.msg-wrap.enter .msg-side{animation:msgPanelIn .52s .06s cubic-bezier(.22,1,.36,1) both}'
    + '.msg-wrap.enter .msg-main{animation:msgPanelIn .52s .12s cubic-bezier(.22,1,.36,1) both}'
    + '@keyframes msgPanelIn{from{opacity:0;transform:translateY(16px) scale(.994)}'
    + 'to{opacity:1;transform:none}}'
    + '.msg-pane{display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--msg-pane);'
    + 'border:1px solid var(--msg-line);overflow:hidden}'
    /* 左右两块拼成“一个窗口”：左边列表、右边聊天，中缝只有一条竖线（像 iMessage 的窗口） */
    + '.msg-side{border-radius:18px 0 0 18px;border-right:0}'
    + '.msg-main{border-radius:0 18px 18px 0}'
    /* 骨架屏：列表 / 消息还在路上时先用它顶着，别只写一行“加载中…” */
    + '.msg-skel{display:flex;gap:11px;align-items:center;padding:11px 14px}'
    + '.msg-skel .sk-ava{width:46px;height:46px;border-radius:50%;flex-shrink:0;background:var(--msg-hover)}'
    + '.msg-skel .sk-lines{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}'
    + '.msg-skel i{display:block;height:9px;border-radius:5px;background:var(--msg-hover)}'
    + '.msg-skel i.sk-1{width:38%}.msg-skel i.sk-2{width:74%}'
    + '.msg-skel .sk-ava,.msg-skel i{animation:msgSkel 1.25s ease-in-out infinite}'
    + '.msg-skel i.sk-2{animation-delay:.16s}'
    + '@keyframes msgSkel{0%,100%{opacity:1}50%{opacity:.4}}'
    + '.msg-scroll{overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;'
    + 'scrollbar-width:thin;scrollbar-color:var(--msg-thumb) transparent}'
    + '.msg-scroll::-webkit-scrollbar{width:6px;height:6px}'
    + '.msg-scroll::-webkit-scrollbar-track{background:transparent}'
    + '.msg-scroll::-webkit-scrollbar-thumb{background:transparent;border-radius:99px;transition:background .2s}'
    + '.msg-scroll:hover::-webkit-scrollbar-thumb{background:var(--msg-thumb)}';

  var CSS_SIDE =
    /* 会话列表（iMessage 的行：头像 | 昵称 + 时间 / 预览 + 角标） */
    '.msg-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0;'
    + 'padding:13px 15px 11px;font-size:13px;font-weight:700;border-bottom:1px solid var(--msg-line2)}'
    + '.msg-side-sub{margin-left:auto;font-size:11px;font-weight:700;color:var(--msg-me)}'
    /* 「全部已读」：不挑会话的一键清红点（后端 readall）。始终显示 —— 红点时有时无
       取决于全表计数（孤儿行 / 超 800 条的老会话在列表里看不到），靠 total 判断会点不着。 */
    + '.msg-readall{flex-shrink:0;border:0;background:transparent;cursor:pointer;font-family:inherit;'
    + 'font-size:11px;font-weight:700;color:var(--msg-me);padding:3px 8px;border-radius:8px;'
    + '-webkit-tap-highlight-color:transparent;transition:background .16s,opacity .16s}'
    + '.msg-readall:hover{background:var(--msg-hover)}'
    + '.msg-readall:disabled{opacity:.45;cursor:default}'
    + '#msg-threads{flex:1;min-height:0}'
    + '.msg-th{position:relative;display:flex;gap:11px;align-items:center;width:100%;text-align:left;'
    + 'padding:10px 14px;border:0;background:transparent;cursor:pointer;font-family:inherit;color:inherit;'
    + 'transform-origin:14px 50%;-webkit-tap-highlight-color:transparent;'
    + 'transition:background .16s,transform .22s cubic-bezier(.22,1.4,.36,1)}'
    + '.msg-th:active{background:var(--msg-hover);transform:scale(.985)}'
    /* 列表载入：每一项错开淡入（延迟由 JS 写在 style 上） */
    + '.msg-th.in{animation:msgRowIn .44s cubic-bezier(.22,1,.36,1) both}'
    + '@keyframes msgRowIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}'
    + '.msg-th::after{content:"";position:absolute;left:69px;right:0;bottom:0;height:1px;background:var(--msg-line2)}'
    + '.msg-th:last-child::after{display:none}'
    + '.msg-th.on{background:rgba(11,132,255,.10)}'
    + '.dark .msg-th.on{background:rgba(11,132,255,.16)}'
    /* 选中会话左侧的蓝色竖条（B 站 / 微信那种「当前在聊」的标记） */
    + '.msg-th.on::before{content:"";position:absolute;left:0;top:7px;bottom:7px;width:3px;'
    + 'border-radius:0 3px 3px 0;background:var(--msg-me)}'
    /* 会话搜索 */
    + '.msg-search{padding:8px 12px;flex-shrink:0;border-bottom:1px solid var(--msg-line2)}'
    + '.msg-search input{width:100%;box-sizing:border-box;border:1px solid var(--msg-line);border-radius:10px;'
    + 'background:var(--msg-hover);color:inherit;font-family:inherit;font-size:13px;padding:6px 10px;outline:none;'
    + 'transition:border-color .16s,background .16s}'
    + '.msg-search input:focus{border-color:var(--msg-me);background:var(--msg-pane)}'
    + '.msg-search input::placeholder{color:var(--msg-dim)}'
    + '.msg-th > img{width:44px;height:44px;border-radius:50%;object-fit:cover;flex-shrink:0;'
    + 'background:var(--msg-hover);border:1px solid var(--msg-line2)}'
    + '.msg-th-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}'
    + '.msg-th-top,.msg-th-bot{display:flex;align-items:center;gap:8px;min-width:0}'
    + '.msg-th-nick{flex:1;min-width:0;font-size:15px;font-weight:600;letter-spacing:-.01em;overflow:hidden;'
    + 'text-overflow:ellipsis;white-space:nowrap}'
    + '.msg-th-time{flex-shrink:0;font-size:11px;color:var(--msg-dim)}'
    + '.msg-th-last{flex:1;min-width:0;font-size:13px;color:var(--msg-dim);overflow:hidden;'
    + 'white-space:nowrap;text-overflow:ellipsis}'
    + '.msg-th-un{flex-shrink:0;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:#ff3b30;'
    + 'color:#fff;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}'
    /* 角标只在未读数变了（或首次出现）时弹一下 —— 每 12 秒重建一次列表，不加这个会一直弹 */
    + '.msg-th-un.anim{animation:msgBadge .36s cubic-bezier(.22,1.6,.36,1) both}'
    + '@keyframes msgBadge{from{transform:scale(.3);opacity:0}to{transform:scale(1);opacity:1}}'
    /* 会话头部 */
    + '.msg-main{position:relative}'
    + '.msg-peer{display:flex;align-items:center;gap:9px;min-height:56px;padding:9px 14px;flex-shrink:0;'
    + 'border-bottom:1px solid var(--msg-line2);background:var(--msg-glass);z-index:2;'
    + '-webkit-backdrop-filter:saturate(180%) blur(20px);backdrop-filter:saturate(180%) blur(20px)}'
    + '.msg-peer.swap{animation:msgHeadIn .36s cubic-bezier(.22,1,.36,1) both}'
    + '@keyframes msgHeadIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}'
    + '.msg-peer > img{box-shadow:0 0 0 1px var(--msg-line2)}'
    + '.msg-peer > img{width:30px;height:30px;border-radius:50%;object-fit:cover;flex-shrink:0;background:var(--msg-hover)}'
    + '.msg-peer-nick{font-size:15px;font-weight:600;letter-spacing:-.01em;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.msg-peer-idle{font-size:13px;font-weight:600;color:var(--msg-dim)}'
    + '.msg-peer-link{margin-left:auto;flex-shrink:0;font-size:11px;color:var(--msg-me);text-decoration:none;'
    + 'padding:5px 8px;border-radius:9px}'
    + '.msg-back{display:none;align-items:center;flex-shrink:0;border:0;background:transparent;color:var(--msg-me);'
    + 'font-size:15px;font-weight:500;font-family:inherit;cursor:pointer;padding:2px 8px 2px 0;margin-left:-2px;'
    + '-webkit-tap-highlight-color:transparent}'
    + '.msg-back:active{opacity:.45}'
    + '.msg-body{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}'
    + '.msg-empty{padding:44px 20px;margin:auto;text-align:center;font-size:12.5px;line-height:1.9;'
    + 'color:var(--msg-dim);animation:msgFade .4s both}'
    + '.msg-err{margin:0;padding:0 14px 6px;font-size:12px;color:#ff3b30;flex-shrink:0;'
    + 'animation:msgFade .24s both}';

  var CSS_CHAT =
    /* 消息区（--msg-bg 就是尾巴“切刀”的颜色，改这里要连变量一起改） */
    '#msg-list{flex:1;min-height:0;padding:14px 16px 10px;display:flex;flex-direction:column;background:var(--msg-bg)}'
    /* ★ 1v1 不显示气泡旁头像 —— iMessage 也是这样（对方头像在顶部导航栏）。
       何况头像离气泡只有 8px，尾巴的“切刀”方块要伸到 20px，压上去就是一块色斑。 */
    + '.msg-row{display:flex;align-items:flex-end;margin-top:12px}'
    + '.msg-row:first-child{margin-top:0}'
    + '.msg-row.g-cont{margin-top:3px}'
    + '.msg-row.me{flex-direction:row-reverse}'
    + '.msg-b{position:relative;max-width:min(72%,460px);padding:9px 14px;border-radius:18px;font-size:15px;'
    + 'line-height:1.44;white-space:pre-wrap;word-break:break-word;background:var(--msg-you);'
    + 'color:var(--msg-you-fg);transform-origin:0 100%;-webkit-user-select:text;user-select:text}'
    + '.msg-row.me .msg-b{background:var(--msg-me);color:var(--msg-me-fg);transform-origin:100% 100%}'
    /* 切换会话时消息区的气泡骨架（点完立刻有反应，不是干等） */
    + '.msg-bsk{height:32px;border-radius:19px;background:var(--msg-hover);margin-top:10px;'
    + 'animation:msgSkel 1.25s ease-in-out infinite}'
    + '.msg-bsk.you{align-self:flex-start;width:56%}'
    + '.msg-bsk.me{align-self:flex-end;width:44%;animation-delay:.14s}'
    /* 首屏：最后几条错开淡入（延迟写在 style 上），比“满屏一起弹”克制 */
    + '.msg-b.in{animation:msgIn .42s cubic-bezier(.22,1,.36,1) both}'
    + '@keyframes msgIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}'
    /* 点会话切换：整块内容右移淡入（桌面也看得见） */
    + '#msg-list.swap > *{animation:msgSwap .3s cubic-bezier(.22,1,.36,1) both}'
    + '@keyframes msgSwap{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:none}}'
    /* 尾巴：只有连发的最后一条长（iMessage 就是这样）。::before 是同色方块，
       ::after 是背景色“切刀”，两块叠出月牙 */
    + '.msg-row.g-last.you .msg-b{border-bottom-left-radius:5px}'
    + '.msg-row.g-last.me .msg-b{border-bottom-right-radius:5px}'
    + '.msg-row.g-last.you .msg-b::before,.msg-row.g-last.you .msg-b::after,'
    + '.msg-row.g-last.me .msg-b::before,.msg-row.g-last.me .msg-b::after{content:"";position:absolute;'
    + 'bottom:0;width:20px;height:20px}'
    + '.msg-row.g-last.you .msg-b::before{left:-7px;background:var(--msg-you);border-bottom-right-radius:15px}'
    + '.msg-row.g-last.you .msg-b::after{left:-20px;background:var(--msg-bg);border-bottom-right-radius:10px}'
    + '.msg-row.g-last.me .msg-b::before{right:-7px;background:var(--msg-me);border-bottom-left-radius:15px}'
    + '.msg-row.g-last.me .msg-b::after{right:-20px;background:var(--msg-bg);border-bottom-left-radius:10px}'
    /* 入场：从下方弹出（原点在尾巴那一侧），末尾带一点过冲 */
    + '@keyframes msgPop{0%{opacity:0;transform:translateY(16px) scale(.6)}'
    + '55%{opacity:1;transform:translateY(-1px) scale(1.02)}100%{opacity:1;transform:translateY(0) scale(1)}}'
    + '.msg-b.anim{animation:msgPop .44s cubic-bezier(.22,1.15,.36,1) both}'
    + '@keyframes msgFade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}'
    + '.msg-sep{align-self:center;text-align:center;font-size:11px;color:var(--msg-dim);margin:16px 0 4px;'
    + 'padding:3px 10px;border-radius:999px;background:var(--msg-hover);animation:msgFade .3s both}'
    + '.msg-sep b{font-weight:600}'
    /* 输入区：胶囊输入框 + 有字才从右侧“长”出来的圆形发送键 */
    + '.msg-form{display:flex;align-items:flex-end;padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px));'
    + 'border-top:1px solid var(--msg-line2);background:var(--msg-pane);flex-shrink:0}'
    + '#msg-input{flex:1;min-width:0;resize:none;border:1px solid transparent;border-radius:19px;'
    + 'padding:8px 13px;font-size:16px;line-height:1.4;font-family:inherit;color:inherit;background:var(--msg-hover);'
    + 'outline:none;max-height:132px;overflow-y:auto;scrollbar-width:none;'
    + 'transition:border-color .2s,background .2s}'
    + '#msg-input::-webkit-scrollbar{display:none}'
    + '#msg-input::placeholder{color:var(--msg-dim)}'
    + '#msg-input:focus{border-color:var(--msg-me);background:var(--msg-pane)}'
    + '#msg-input:disabled{opacity:.55}'
    /* ★ 2026-11-07：发送键改成**常驻**（以前 width:0 + opacity:0，空输入时整颗按钮消失，
       截图里看起来像「没有发送按钮」）。空输入是灰底灰箭头，有字变蓝。 */
    + '#msg-send{flex:0 0 auto;width:34px;height:34px;margin-left:8px;padding:0;border:0;border-radius:50%;'
    + 'background:var(--msg-hover);color:var(--msg-dim);display:flex;align-items:center;justify-content:center;cursor:pointer;'
    + 'overflow:hidden;opacity:.9;transform:scale(.94);'
    + 'transition:opacity .2s,transform .24s cubic-bezier(.22,1.4,.36,1),background .2s,color .2s}'
    + '.msg-form.has-text #msg-send{background:var(--msg-me);color:#fff;opacity:1;transform:scale(1)}'
    + '#msg-send:active{background:#0a6fd8;color:#fff}'
    + '#msg-send:disabled{opacity:.4;cursor:default}'
    + '#msg-send svg{width:18px;height:18px;flex-shrink:0}'
    + '.msg-form.sending #msg-send svg{animation:msgPulse .9s ease-in-out infinite}'
    + '@keyframes msgPulse{0%,100%{opacity:1}50%{opacity:.35}}'

    /* ★ 2026-11-07：输入区工具（图片 / 表情） */
    + '.msg-form{position:relative}'
    + '.msg-tool{flex:0 0 auto;width:32px;height:32px;margin-right:6px;padding:0;border:0;border-radius:50%;'
    + 'background:transparent;color:var(--msg-dim);cursor:pointer;display:flex;align-items:center;justify-content:center;'
    + '-webkit-tap-highlight-color:transparent;transition:background .16s,color .16s}'
    + '.msg-tool:hover,.msg-tool.on{background:var(--msg-hover);color:var(--msg-me)}'
    + '.msg-tool:disabled{opacity:.35;cursor:default;background:transparent;color:var(--msg-dim)}'
    + '.msg-tool svg{width:19px;height:19px}'
    + '.msg-emoji{position:absolute;left:10px;right:10px;bottom:calc(100% + 8px);z-index:7;'
    + 'display:flex;flex-direction:column;padding:8px;background:var(--msg-pane);border:1px solid var(--msg-line);'
    + 'border-radius:14px;box-shadow:0 14px 36px rgba(0,0,0,.22);animation:msgFade .18s both}'
    + '.msg-emoji[hidden],.msg-more[hidden],.msg-rec[hidden]{display:none}'
    + '.msg-emoji-tabs{display:flex;gap:4px;padding:0 0 6px;border-bottom:1px solid var(--msg-line2);flex-shrink:0}'
    + '.msg-emoji-tabs button{flex:1;border:0;background:transparent;font-family:inherit;font-size:12px;'
    + 'color:var(--msg-dim);padding:5px 0;border-radius:8px;cursor:pointer;transition:background .16s,color .16s}'
    + '.msg-emoji-tabs button.on{background:var(--msg-hover);color:var(--msg-me);font-weight:700}'
    + '.msg-emoji-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:2px;max-height:180px;'
    + 'overflow-y:auto;margin-top:6px;scrollbar-width:thin;scrollbar-color:var(--msg-thumb) transparent}'
    + '.msg-emoji-grid button{border:0;background:transparent;font-size:20px;line-height:1;padding:6px 0;'
    + 'border-radius:8px;cursor:pointer;font-family:inherit}'
    + '.msg-emoji-grid button:hover{background:var(--msg-hover)}'
    /* ★ 2026-11-09：「更多」面板（图片 / 文件 / 位置 / 导出），微信式九宫格 */
    + '.msg-more{position:absolute;right:10px;bottom:calc(100% + 8px);z-index:7;'
    + 'display:grid;grid-template-columns:repeat(5,1fr);gap:7px;width:min(340px,calc(100% - 20px));'
    + 'padding:12px;background:var(--msg-pane);border:1px solid var(--msg-line);border-radius:14px;'
    + 'box-shadow:0 14px 36px rgba(0,0,0,.22);animation:msgFade .18s both}'
    + '.msg-more-item{display:flex;flex-direction:column;align-items:center;gap:6px;border:0;background:transparent;'
    + 'font-family:inherit;font-size:11px;color:var(--msg-dim);cursor:pointer;padding:0;border-radius:10px;'
    + '-webkit-tap-highlight-color:transparent}'
    + '.msg-more-item .ico{width:42px;height:42px;border-radius:12px;background:var(--msg-hover);'
    + 'display:flex;align-items:center;justify-content:center;font-size:20px;transition:background .16s,transform .16s}'
    + '.msg-more-item:hover .ico{background:var(--msg-line2);transform:translateY(-1px)}'
    + '.msg-more-item:active .ico{transform:scale(.94)}'
    + '.msg-tool.right{margin-right:0;margin-left:4px}'
    /* ★ 2026-11-09：录音浮层（语音消息） */
    + '.msg-rec{position:absolute;left:10px;right:10px;bottom:calc(100% + 8px);z-index:8;display:flex;'
    + 'align-items:center;gap:9px;padding:10px 12px;background:var(--msg-pane);border:1px solid var(--msg-line);'
    + 'border-radius:14px;box-shadow:0 14px 36px rgba(0,0,0,.22);animation:msgFade .18s both}'
    + '.msg-rec-dot{width:9px;height:9px;border-radius:50%;background:#ff3b30;flex-shrink:0;'
    + 'animation:msgRecDot 1s ease-in-out infinite}'
    + '@keyframes msgRecDot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.75)}}'
    + '.msg-rec b{font-variant-numeric:tabular-nums;font-size:13px;min-width:34px}'
    + '.msg-rec-tip{flex:1;min-width:0;font-size:11px;color:var(--msg-dim)}'
    + '.msg-rec button{border:0;border-radius:8px;font-family:inherit;font-size:12px;font-weight:700;'
    + 'padding:6px 10px;cursor:pointer;flex-shrink:0}'
    + '.msg-rec #msg-rec-cancel{background:var(--msg-hover);color:var(--msg-dim)}'
    + '.msg-rec #msg-rec-send{background:var(--msg-me);color:#fff}'

    /* ★ 2026-11-09：图片 / 文件 / 语音 / 位置消息 */
    + '.msg-b.img,.msg-b.file,.msg-b.loc{padding:4px;background:transparent;max-width:min(76%,300px)}'
    /* ★ 覆盖 `.msg-row.me .msg-b` 的蓝底（那个选择器权重更高，不写这条会在图片/卡片外圈留一圈蓝边） */
    + '.msg-row .msg-b.img,.msg-row .msg-b.file,.msg-row .msg-b.loc{background:transparent}'
    + '.msg-b.img::before,.msg-b.img::after,.msg-b.file::before,.msg-b.file::after,'
    + '.msg-b.loc::before,.msg-b.loc::after{display:none}'
    /* 这几种消息不受「连发最后一条切角」影响，保持整圈圆角 */
    + '.msg-row.g-last.you .msg-b.img,.msg-row.g-last.me .msg-b.img,'
    + '.msg-row.g-last.you .msg-b.file,.msg-row.g-last.me .msg-b.file,'
    + '.msg-row.g-last.you .msg-b.loc,.msg-row.g-last.me .msg-b.loc{'
    + 'border-bottom-left-radius:15px;border-bottom-right-radius:15px}'
    + '.msg-img{display:block;max-width:100%;max-height:320px;border-radius:15px;cursor:zoom-in;'
    + 'background:var(--msg-hover)}'
    + '.msg-img-bad{font-size:13px;color:var(--msg-dim)}'
    /* 文件卡片 */
    + '.msg-file{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;'
    + 'background:var(--msg-pane);border:1px solid var(--msg-line);color:var(--msg-you-fg);text-decoration:none;'
    + 'min-width:180px;max-width:280px;transition:border-color .16s,transform .16s}'
    + '.msg-file:hover{border-color:var(--msg-me);transform:translateY(-1px)}'
    + '.msg-file-ico{width:36px;height:36px;border-radius:10px;background:var(--msg-hover);'
    + 'display:flex;align-items:center;justify-content:center;font-size:19px;flex-shrink:0}'
    + '.msg-file-body{min-width:0;display:flex;flex-direction:column;gap:2px}'
    + '.msg-file-body b{font-size:13px;font-weight:600;line-height:1.35;word-break:break-all;'
    + 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    + '.msg-file-body i{font-size:11px;font-style:normal;color:var(--msg-dim)}'
    /* 语音气泡 */
    + '.msg-b.voice{padding:9px 13px;max-width:min(62%,240px)}'
    + '.msg-voice{display:flex;align-items:center;gap:9px;cursor:pointer;min-width:92px;'
    + '-webkit-tap-highlight-color:transparent;user-select:none}'
    + '.msg-voice-ico{font-size:11px;transform:scaleX(-1);flex-shrink:0;opacity:.85}'
    + '.msg-voice.on .msg-voice-ico{opacity:1}'
    + '.msg-voice-wave{display:flex;align-items:center;gap:2px;height:14px;flex:1}'
    + '.msg-voice-wave i{display:block;width:2px;border-radius:2px;background:currentColor;opacity:.55;'
    + 'height:6px}'
    + '.msg-voice-wave i:nth-child(2){height:11px}'
    + '.msg-voice-wave i:nth-child(3){height:8px}'
    + '.msg-voice-wave i:nth-child(4){height:13px}'
    + '.msg-voice.on .msg-voice-wave i{animation:msgVoice .72s ease-in-out infinite;opacity:.9}'
    + '.msg-voice.on .msg-voice-wave i:nth-child(2){animation-delay:.12s}'
    + '.msg-voice.on .msg-voice-wave i:nth-child(3){animation-delay:.24s}'
    + '.msg-voice.on .msg-voice-wave i:nth-child(4){animation-delay:.36s}'
    + '@keyframes msgVoice{0%,100%{transform:scaleY(.6)}50%{transform:scaleY(1.15)}}'
    + '.msg-voice-dur{font-size:11px;font-variant-numeric:tabular-nums;opacity:.75;flex-shrink:0}'
    /* 位置卡片 */
    + '.msg-loc{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;'
    + 'background:var(--msg-pane);border:1px solid var(--msg-line);color:var(--msg-you-fg);text-decoration:none;'
    + 'min-width:190px;max-width:280px;transition:border-color .16s,transform .16s}'
    + '.msg-loc:hover{border-color:var(--msg-me);transform:translateY(-1px)}'
    + '.msg-loc-ico{width:36px;height:36px;border-radius:10px;background:rgba(10,132,255,.14);'
    + 'display:flex;align-items:center;justify-content:center;font-size:19px;flex-shrink:0}'
    + '.msg-loc-body{min-width:0;display:flex;flex-direction:column;gap:2px}'
    + '.msg-loc-body b{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.msg-loc-body i{font-size:11px;font-style:normal;color:var(--msg-dim);font-variant-numeric:tabular-nums}'

    /* ★ 2026-11-09：消息操作（复制 / 撤回）—— 撤回只在自己发的、2 分钟内出现 */
    + '.msg-acts{flex:0 0 auto;align-self:center;display:flex;gap:2px;margin:0 5px;opacity:0;'
    + 'transition:opacity .16s;white-space:nowrap}'
    + '.msg-row:hover .msg-acts,.msg-acts:focus-within{opacity:1}'
    + '@media (hover:none){.msg-acts{opacity:.55}}'
    + '.msg-act{border:0;background:transparent;color:var(--msg-dim);font-size:11px;font-weight:600;'
    + 'font-family:inherit;padding:4px 6px;border-radius:7px;cursor:pointer;'
    + '-webkit-tap-highlight-color:transparent;transition:background .16s,color .16s}'
    + '.msg-act:hover{background:var(--msg-hover);color:var(--msg-me)}'
    + '.msg-act.warn:hover{background:rgba(255,59,48,.1);color:#ff3b30}'
    /* 撤回占位：居中灰色小字，不参与气泡分组 */
    + '.msg-row.recall{justify-content:center;margin-top:10px}'
    + '.msg-recall{font-size:11.5px;color:var(--msg-dim);padding:3px 10px;border-radius:999px;'
    + 'background:var(--msg-hover);animation:msgFade .3s both;text-align:center}'

    /* 会话头部「清空」 */
    + '.msg-clear{border:0;background:transparent;font-size:11px;font-weight:600;color:var(--msg-dim);'
    + 'cursor:pointer;font-family:inherit;padding:5px 8px;border-radius:8px;flex-shrink:0;'
    + 'transition:background .16s,color .16s}'
    + '.msg-clear:hover{background:var(--msg-hover);color:#ff3b30}'
    /* 「回到最新」浮标 */
    + '.msg-jump{position:absolute;left:50%;bottom:14px;width:34px;height:34px;border-radius:50%;'
    + 'border:1px solid var(--msg-line);background:var(--msg-pane);color:var(--msg-me);cursor:pointer;'
    + 'display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,.16);'
    + 'opacity:0;pointer-events:none;transform:translate(-50%,10px) scale(.8);'
    + 'transition:transform .34s cubic-bezier(.22,1.5,.36,1),opacity .2s}'
    + '.msg-jump.on{opacity:1;pointer-events:auto;transform:translate(-50%,0) scale(1)}'
    + '.msg-jump:active{transform:translate(-50%,0) scale(.9)}'
    + '.msg-jump svg{width:17px;height:17px}';

  var CSS_MOBILE =
    /* hover 只给真能悬停的设备（手机点一下会粘住） */
    '@media (hover:hover){.msg-th:hover{background:var(--msg-hover)}.msg-peer-link:hover{background:var(--msg-hover)}}'
    /* 窄屏：整屏两页，用 transform 推入 / 推出（iMessage 的转场） */
    + '@media (max-width:767px){'
    + '#msg-root{padding:calc(var(--msg-headh) + 10px) 0 0}'
    + '.msg-wrap{grid-template-columns:1fr;gap:0;max-height:none;min-height:0;'
    + 'height:calc(var(--msg-vh) - var(--msg-headh) - 10px);overflow:hidden;position:relative}'
    + '.msg-pane{border-radius:0;border-left:0;border-right:0;border-bottom:0}'
    + '.msg-side,.msg-main{grid-area:1/1;width:100%;height:100%;min-height:0}'
    + '.msg-side{transition:transform .38s cubic-bezier(.32,.72,0,1),opacity .28s}'
    + '.msg-main{transform:translateX(100%);pointer-events:none;transition:transform .38s cubic-bezier(.32,.72,0,1)}'
    + '.msg-wrap.open .msg-side{transform:translateX(-26%);opacity:0;pointer-events:none}'
    + '.msg-wrap.open .msg-main{transform:none;pointer-events:auto}'
    + '.msg-back{display:inline-flex}'
    + '.msg-b{max-width:min(80%,470px);font-size:16px}'
    + '.msg-th > img{width:48px;height:48px}'
    + '.msg-th::after{left:73px}'
    + '.msg-scroll::-webkit-scrollbar{width:0;height:0}'
    /* 会话打开时：站点 header 让位，聊天面板顶到最上面 */
    + 'body.msg-chatmode #msg-head{display:none}'
    + 'body.msg-chatmode #msg-root{padding:0}'
    + 'body.msg-chatmode .msg-wrap{height:var(--msg-vh)}'
    + '}'
    + '@media (prefers-reduced-motion: reduce){'
    /* 尊重系统偏好：保留极短的淡入（全关掉界面会显得死板），去掉大幅位移与 delay */
    + '.msg-b.anim,.msg-b.in,.msg-th.in,.msg-peer.swap,.msg-wrap.enter,.msg-wrap.enter .msg-side,'
    + '.msg-wrap.enter .msg-main,#msg-list.swap > *{animation:msgFade .26s both!important;animation-delay:0s!important}'
    + '.msg-sep,.msg-th-un.anim,.msg-form.sending #msg-send svg{animation:none!important}'
    + '.msg-th,.msg-wrap,.msg-b,.msg-jump,.msg-side,.msg-main,#msg-send{transition:none!important}}';

  function addStyle() {
    if (document.getElementById('msg-style')) return;
    var s = document.createElement('style');
    s.id = 'msg-style';
    s.textContent = CSS_BASE + CSS_SIDE + CSS_CHAT + CSS_MOBILE;
    document.head.appendChild(s);
  }

  /* ---------- 骨架 ---------- */
  /* 会话列表 / 消息区的占位骨架（比一行“加载中…”体面得多，加载时也有东西在动） */
  function skeletons(n) {
    var out = '';
    for (var i = 0; i < n; i++) {
      out += '<div class="msg-skel"><span class="sk-ava"></span>' +
        '<span class="sk-lines"><i class="sk-1"></i><i class="sk-2"></i></span></div>';
    }
    return out;
  }

  function render() {
    root.innerHTML =
      '<div class="msg-wrap enter' + (PEER ? ' open' : '') + '" id="msg-wrap">' +
        '<aside class="msg-pane msg-side">' +
          '<div class="msg-side-head"><span>私信</span><span class="msg-side-sub" id="msg-side-sub"></span>' +
            '<button type="button" class="msg-readall" id="msg-readall" title="把收到的私信全部标为已读">全部已读</button></div>' +
          '<div class="msg-search"><input id="msg-search" type="search" placeholder="搜索联系人" autocomplete="off" aria-label="搜索联系人"></div>' +
          '<div id="msg-threads" class="msg-scroll">' + skeletons(5) + '</div>' +
        '</aside>' +
        '<section class="msg-pane msg-main">' +
          '<header class="msg-peer" id="msg-peer"></header>' +
          '<div class="msg-body">' +
            '<div id="msg-list" class="msg-scroll"></div>' +
            '<button type="button" class="msg-jump" id="msg-jump" aria-label="回到最新">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
              'stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5.5 12.5 12 19l6.5-6.5"/></svg>' +
            '</button>' +
          '</div>' +
          '<p id="msg-err" class="msg-err" style="display:none"></p>' +
          '<form class="msg-form" id="msg-form" autocomplete="off">' +
            '<input type="file" id="msg-img-file" accept="image/*" hidden>' +
            '<input type="file" id="msg-file-input" hidden>' +
            '<button type="button" class="msg-tool" id="msg-voice-btn" aria-label="发送语音" title="发送语音">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
              'stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="11" rx="3"/>' +
              '<path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M8.5 21h7"/></svg>' +
            '</button>' +
            '<textarea id="msg-input" rows="1" enterkeyhint="send" placeholder="想说点什么…"></textarea>' +
            '<button type="button" class="msg-tool right" id="msg-emoji-btn" aria-label="表情" title="表情">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
              '<circle cx="12" cy="12" r="9"/><path d="M8 14.5s1.5 2 4 2 4-2 4-2"/>' +
              '<path d="M9 9.5h.01M15 9.5h.01"/></svg>' +
            '</button>' +
            '<button type="button" class="msg-tool right" id="msg-more-btn" aria-label="更多" title="更多">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
              '<circle cx="12" cy="12" r="9"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>' +
            '</button>' +
            '<button type="submit" id="msg-send" aria-label="发送">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
              'stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5"/><path d="M5.5 11.5 12 5l6.5 6.5"/></svg>' +
            '</button>' +
            '<div class="msg-emoji" id="msg-emoji" hidden>' +
              '<div class="msg-emoji-tabs" id="msg-emoji-tabs"></div>' +
              '<div class="msg-emoji-grid" id="msg-emoji-grid"></div>' +
            '</div>' +
            '<div class="msg-more" id="msg-more" hidden>' +
              '<button type="button" class="msg-more-item" data-more="image"><span class="ico">🖼️</span>图片</button>' +
              '<button type="button" class="msg-more-item" data-more="file"><span class="ico">📁</span>文件</button>' +
              '<button type="button" class="msg-more-item" data-more="loc"><span class="ico">📍</span>位置</button>' +
              '<button type="button" class="msg-more-item" data-more="export" title="导出本会话聊天记录"><span class="ico">📤</span>导出</button>' +
              '<button type="button" class="msg-more-item" data-more="exportall" title="导出全部会话聊天记录"><span class="ico">🗂️</span>全部</button>' +
            '</div>' +
            '<div class="msg-rec" id="msg-rec" hidden>' +
              '<span class="msg-rec-dot"></span>' +
              '<b id="msg-rec-time">0″</b>' +
              '<span class="msg-rec-tip">正在录音，最长 60 秒</span>' +
              '<button type="button" id="msg-rec-cancel">取消</button>' +
              '<button type="button" id="msg-rec-send">发送</button>' +
            '</div>' +
          '</form>' +
        '</section>' +
      '</div>';

    document.getElementById('msg-threads').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.msg-th') : null;
      if (b) openThread(b.getAttribute('data-uid'));
    });

    /* ★ 2026-11-07：会话搜索（只过滤本地 THREADS，不打接口） */
    var si = document.getElementById('msg-search');
    if (si) si.addEventListener('input', function () {
      SEARCH = String(this.value || '').trim().toLowerCase();
      if (SEARCH_T) clearTimeout(SEARCH_T);
      SEARCH_T = setTimeout(paintThreads, 120);
    });

    /* ★ 2026-11-09：图片 / 文件上传（都走 /api/upload） */
    var imgFile = document.getElementById('msg-img-file');
    var fileInput = document.getElementById('msg-file-input');
    if (imgFile) imgFile.addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (!f) return;
      if (!/^image\//.test(f.type)) { showErr('只能发送图片'); return; }
      uploadAndSend(f, 'image');
    });
    if (fileInput) fileInput.addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (!f) return;
      uploadAndSend(f, 'file');
    });

    /* ★ 2026-11-09：表情面板（分组切换） */
    var emojiBox = document.getElementById('msg-emoji');
    var emojiBtn = document.getElementById('msg-emoji-btn');
    var emojiTabs = document.getElementById('msg-emoji-tabs');
    var emojiGrid = document.getElementById('msg-emoji-grid');
    function paintEmoji(i) {
      EMOJI_CUR = i || 0;
      if (emojiTabs) {
        emojiTabs.querySelectorAll('button').forEach(function (b, k) {
          b.classList.toggle('on', k === EMOJI_CUR);
        });
      }
      if (emojiGrid) {
        emojiGrid.innerHTML = (EMOJI_GROUPS[EMOJI_CUR].list || []).map(function (em) {
          return '<button type="button" data-emo="' + esc(em) + '">' + esc(em) + '</button>';
        }).join('');
      }
    }
    if (emojiBox) {
      if (emojiTabs) {
        emojiTabs.innerHTML = EMOJI_GROUPS.map(function (g, i) {
          return '<button type="button" data-tab="' + i + '"' + (i === 0 ? ' class="on"' : '') + '>' +
            esc(g.name) + '</button>';
        }).join('');
        emojiTabs.addEventListener('click', function (ev) {
          var b = ev.target.closest ? ev.target.closest('[data-tab]') : null;
          if (b) paintEmoji(Number(b.getAttribute('data-tab')) || 0);
        });
      }
      if (emojiGrid) emojiGrid.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-emo]') : null;
        if (b) insertText(b.getAttribute('data-emo'));
      });
      paintEmoji(0);
    }
    if (emojiBtn) emojiBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      toggleEmoji();
    });

    /* ★ 2026-11-09：更多面板（图片 / 文件 / 位置 / 导出） */
    var moreBox = document.getElementById('msg-more');
    var moreBtn = document.getElementById('msg-more-btn');
    if (moreBtn) moreBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      toggleMore();
    });
    if (moreBox) moreBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-more]') : null;
      if (!b) return;
      var what = b.getAttribute('data-more');
      toggleMore(false);
      if (!PEER) { showErr('先选一个会话'); return; }
      if (what === 'image') { if (imgFile) imgFile.click(); return; }
      if (what === 'file') { if (fileInput) fileInput.click(); return; }
      if (what === 'loc') { sendLocation(); return; }
      if (what === 'export') { exportChat(); return; }
      if (what === 'exportall') { exportChat(true); return; }
    });

    /* ★ 2026-11-09：语音（点麦克风开始 / 面板里发送或取消） */
    var voiceBtn = document.getElementById('msg-voice-btn');
    if (voiceBtn) voiceBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (REC) { stopRec(false); return; }
      startRec();
    });
    var recCancel = document.getElementById('msg-rec-cancel');
    if (recCancel) recCancel.addEventListener('click', function () { stopRec(true); });
    var recSend = document.getElementById('msg-rec-send');
    if (recSend) recSend.addEventListener('click', function () { stopRec(false); });

    document.addEventListener('click', function (ev) {
      if (emojiBox && !emojiBox.hidden && !emojiBox.contains(ev.target)
        && !(emojiBtn && emojiBtn.contains(ev.target))) toggleEmoji(false);
      if (moreBox && !moreBox.hidden && !moreBox.contains(ev.target)
        && !(moreBtn && moreBtn.contains(ev.target))) toggleMore(false);
    });

    /* ★ 消息列表里的「撤回 / 复制 / 语音播放 / 点图放大」——
       列表会整体重渲染，所以事件委托挂在容器上（容器本身不重建）。 */
    var lb = listBox();
    if (lb) lb.addEventListener('click', function (ev) {
      var rb = ev.target.closest ? ev.target.closest('[data-recall]') : null;
      if (rb) { recallMessage(rb.getAttribute('data-recall')); return; }
      var cb = ev.target.closest ? ev.target.closest('[data-copy]') : null;
      if (cb) { copyMessage(cb.getAttribute('data-copy')); return; }
      var vb = ev.target.closest ? ev.target.closest('.msg-voice') : null;
      if (vb) { playVoice(vb); return; }
      var im = ev.target.closest ? ev.target.closest('.msg-img') : null;
      if (im) window.open(im.getAttribute('src'), '_blank', 'noopener');
    });

    /* ★ 「全部已读」：给「红点亮着、会话列表里却点不到对应会话」兜底
       （后端 readall 按 to_uid 一把标掉，不挑 from_uid）。 */
    var ra = document.getElementById('msg-readall');
    if (ra) ra.addEventListener('click', function () {
      if (ra.disabled) return;
      ra.disabled = true;
      api('/api/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'readall' })
      }).then(function (d) {
        ra.disabled = false;
        if (!d || !d.ok) { showErr((d && d.error) || '操作失败'); return; }
        UNREAD_TOTAL = -1;   /* 强制下一轮重新同步 header 红点 */
        loadThreads();
        if (window.accSyncUnread) window.accSyncUnread();
      }).catch(function () { ra.disabled = false; showErr('网络好像不太好'); });
    });

    var ta = document.getElementById('msg-input');
    ta.addEventListener('input', function () {
      autoGrow(ta);
      syncSendBtn();
      /* 草稿防抖保存（每按一下都写 localStorage 没必要） */
      if (DRAFT_T) clearTimeout(DRAFT_T);
      DRAFT_T = setTimeout(function () { saveDraft(PEER); }, 300);
    });
    /* 手机上聚焦后把输入框顶出来（键盘弹起是异步的，等一下再量） */
    ta.addEventListener('focus', function () {
      setTimeout(function () { if (AT_BOTTOM) scrollBottom(false); }, 260);
    });
    ta.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.shiftKey) return;
      /* ★ 中文输入法选词的那一下回车也会报 Enter：正在组合（isComposing / 229）就放过 */
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      send();
    });
    document.getElementById('msg-form').addEventListener('submit', function (e) {
      e.preventDefault(); send();
    });

    var box = listBox();
    box.addEventListener('scroll', function () {
      AT_BOTTOM = atBottom(box);
      if (AT_BOTTOM) hideJump();
    }, { passive: true });
    document.getElementById('msg-jump').addEventListener('click', function () { scrollBottom(true); });

    /* ★ enter 是页面入场动画，播完必须摘掉：它带 animation-fill-mode:both，
       留在 .msg-main 上会用最终帧的 transform 覆盖移动端推入转场所用的 transform
       （结果是两个面板叠着一起显示）。 */
    var wrap = document.getElementById('msg-wrap');
    if (wrap) setTimeout(function () { wrap.classList.remove('enter'); }, 700);
  }

  /* 输入框长高 + 发送键的“有字才出现” */
  function autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.min(132, ta.scrollHeight) + 'px';
  }
  function syncSendBtn() {
    var ta = document.getElementById('msg-input');
    var form = document.getElementById('msg-form');
    if (!ta || !form) return;
    form.classList.toggle('has-text', !!String(ta.value || '').trim());
  }

  function showErr(msg) {
    var el = document.getElementById('msg-err');
    if (!el) return;
    if (ERR_T) { clearTimeout(ERR_T); ERR_T = null; }
    el.textContent = msg || '';
    el.style.display = msg ? '' : 'none';
    el.style.color = '';   /* 上一次可能是 showNote 留下的灰字，这里恢复成红色错误色 */
    /* 报错别一直杵在输入框上方，6 秒后自己退场 */
    if (msg) {
      ERR_T = setTimeout(function () {
        el.textContent = '';
        el.style.display = 'none';
      }, 6000);
    }
  }

  /* ★ 2026-11-07：灰色提示（「已清空」这类），跟红色错误分开 */
  function showNote(msg) {
    var el = document.getElementById('msg-err');
    if (!el) return;
    if (ERR_T) { clearTimeout(ERR_T); ERR_T = null; }
    el.textContent = msg || '';
    el.style.display = msg ? '' : 'none';
    el.style.color = msg ? 'var(--msg-dim)' : '';
    if (msg) {
      ERR_T = setTimeout(function () {
        el.textContent = '';
        el.style.display = 'none';
        el.style.color = '';
      }, 2600);
    }
  }

  function needLogin() {
    root.innerHTML =
      '<div class="rounded-2xl bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-800 shadow-sm py-20 text-center">' +
        '<p class="text-sm text-gray-500 dark:text-gray-400 mb-6 mt-0">私信需要先登录</p>' +
        '<a href="/login.html?back=' + encodeURIComponent('/messages') + '" class="inline-block px-6 py-2.5 rounded-xl bg-blue-500 text-white text-sm font-semibold no-underline hover:bg-blue-600 transition-colors">去登录</a>' +
      '</div>';
  }

  /* ---------- 会话列表 ---------- */
  function loadThreads() {
    return api('/api/message?action=threads').then(function (d) {
      if (!d || d.login === false) { needLogin(); return; }
      if (!d.ok) { showErr(d.error || '会话列表加载失败'); return; }
      THREADS = d.threads || [];
      paintThreads();
    }).catch(function () { showErr('网络好像不太好'); });
  }

  /* ★ 2026-11-07：把「拉数据」和「画列表」拆开 —— 搜索框只过滤本地 THREADS，
     不该为了打几个字就重新请求一次 /api/message（还会顺带把未读数刷一遍）。 */
  function paintThreads() {
    var sub = document.getElementById('msg-side-sub');
    var total = 0;
    THREADS.forEach(function (t) { total += (t.unread || 0); });
    if (sub) sub.textContent = total ? (total > 99 ? '99+' : total) + ' 条未读' : '';
    /* ★ 未读总数变了就通知 header 上的账户胶囊（account.js 的 window.accSyncUnread）：
       在这里点开会话 → 后端把 read_at 标上 → 红点立刻跟着熄，不用等下次整页加载。
       （首轮 -1 → 0 也会对一次，顺手把 bfcache 残留的旧红点纠正过来） */
    if (total !== UNREAD_TOTAL) {
      UNREAD_TOTAL = total;
      if (window.accSyncUnread) window.accSyncUnread();
    }
    var box = document.getElementById('msg-threads');
    if (!box) return;

    var arr = SEARCH ? THREADS.filter(function (t) {
      return String((t.nick || '') + ' ' + (t.uid || '')).toLowerCase().indexOf(SEARCH) >= 0;
    }) : THREADS;

    /* 内容指纹没变就别重建 DOM：轮询 12 秒一次，白重建会打断点击、把侧栏滚回顶部、让角标反复弹 */
    var sig = PEER + '|' + SEARCH + '|' + arr.map(function (t) {
      return [t.uid, t.nick || '', t.avatar || '', t.lastDate || '', t.last || '', t.unread || 0, t.mine ? 1 : 0].join('\u0001');
    }).join('\u0002');
    if (sig === THREAD_SIG) return;
    THREAD_SIG = sig;

    var keepTop = box.scrollTop;
    var stagger = !THREAD_ANIMATED;   /* 只在第一次铺列表时错开淡入（之后重建不播，否则每 12 秒闪一下） */
    box.innerHTML = arr.map(function (t, i) {
      var un = t.unread || 0;
      var pop = un && UNSEEN[t.uid] !== un;   /* 未读数变了 / 第一次看到 → 弹一下 */
      UNSEEN[t.uid] = un;
      var rowAnim = (stagger && i < 9) ? ' in' : '';
      var rowSty = (stagger && i < 9) ? ' style="animation-delay:' + (i * 26) + 'ms"' : '';
      /* ★ 2026-11-09：会话列表预览支持图片 / 文件 / 语音 / 位置 / 撤回 */
      var last = previewOf(t.last, t.lastRecalled);
      return '<button type="button" class="msg-th' + (t.uid === PEER ? ' on' : '') + rowAnim + '" data-uid="' + esc(t.uid) + '"' + rowSty + '>' +
          '<img src="' + esc(avaOf(t)) + '" alt="">' +
          '<span class="msg-th-body">' +
            '<span class="msg-th-top">' +
              '<span class="msg-th-nick">' + esc(t.nick || t.uid) + '</span>' +
              '<span class="msg-th-time">' + esc(fmtTime(t.lastDate)) + '</span>' +
            '</span>' +
            '<span class="msg-th-bot">' +
              '<span class="msg-th-last">' + (t.mine ? '我：' : '') + esc(last) + '</span>' +
              (un ? '<span class="msg-th-un' + (pop ? ' anim' : '') + '">' + (un > 99 ? '99+' : un) + '</span>' : '') +
            '</span>' +
          '</span>' +
        '</button>';
    }).join('') || (SEARCH
      ? '<div class="msg-empty">没有匹配「' + esc(SEARCH) + '」的会话</div>'
      : '<div class="msg-empty">还没有私信<br>去别人的主页点「发消息」开始吧</div>');
    box.scrollTop = keepTop;
    /* 入场动画播完要摘掉 .in：动画的 fill:both 会一直压着 :active 的缩放，点起来就没反馈了 */
    if (stagger) {
      THREAD_ANIMATED = true;
      setTimeout(function () {
        box.querySelectorAll('.msg-th.in').forEach(function (b) { b.classList.remove('in'); });
      }, 720);
    }
  }

  /* ---------- 打开 / 关闭会话 ---------- */
  function openThread(uid, push) {
    if (!uid || uid === PEER) return;
    if (REC) stopRec(true);     /* ★ 录音期间切会话 → 取消，别把语音发错人 */
    stopVoice();                /* ★ 切会话时停掉上一条语音 */
    if (PEER) saveDraft(PEER);   /* ★ 2026-11-07：切走前先把当前输入存成草稿 */
    PEER = uid;
    LIST = [];
    PENDING = {};
    SWAP_NEXT = true;   /* 让第一次渲染播“切会话”的右移淡入（点列表点得动） */
    AT_BOTTOM = true;
    hideJump();
    var wrap = document.getElementById('msg-wrap');
    if (wrap) wrap.classList.add('open');
    document.body.classList.add('msg-chatmode');
    document.querySelectorAll('.msg-th').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-uid') === uid);
    });
    /* 手机返回键 / 侧滑要能回到列表 → 把会话记进 history；
       已经是会话状态就 replace（否则连开几个会话要按好几次返回才出得去） */
    if (push !== false) {
      try {
        var u = '/messages?with=' + encodeURIComponent(uid);
        if (history.state && history.state.msg) history.replaceState({ msg: 1 }, '', u);
        else history.pushState({ msg: 1 }, '', u);
      } catch (e) {}
    }
    var pe = document.getElementById('msg-peer');
    if (pe) { pe.removeAttribute('data-loaded'); pe.innerHTML = '<span class="msg-peer-idle">载入中…</span>'; }
    /* 没看过的会话先摆三条气泡骨架：点下去立刻有反应，而不是干等接口 */
    var mbox = listBox();
    if (mbox && !BOOTED[uid]) {
      mbox.innerHTML = '<div class="msg-bsk you"></div><div class="msg-bsk me"></div><div class="msg-bsk you" style="width:38%"></div>';
    }
    setComposer(true);
    restoreDraft(uid);
    fitViewport(true);
    loadMessages();
  }

  function closeThread(push) {
    if (REC) stopRec(true);     /* ★ 2026-11-09：回列表时把录音一起取消 */
    stopVoice();                /* ★ 回列表时停掉语音 */
    if (PEER) saveDraft(PEER);   /* ★ 回列表前也存一下草稿 */
    PEER = '';
    LIST = [];
    PENDING = {};
    hideJump();
    var wrap = document.getElementById('msg-wrap');
    if (wrap) wrap.classList.remove('open');
    document.body.classList.remove('msg-chatmode');
    document.querySelectorAll('.msg-th').forEach(function (b) { b.classList.remove('on'); });
    if (push !== false) { try { history.replaceState(null, '', '/messages'); } catch (e) {} }
    fitViewport(true);
  }

  /* 会话头部的「返回」：从「列表 → 会话」进来的就走浏览器返回
     （安卓返回键 / iOS 侧滑同一条路，不会把人踹出这个页面） */
  function backToList() {
    if (history.state && history.state.msg) history.back();
    else closeThread(true);
  }

  function renderPeer(peer) {
    var el = document.getElementById('msg-peer');
    if (!el) return;
    if (!peer || !peer.uid) {
      el.removeAttribute('data-uid');
      el.removeAttribute('data-loaded');
      el.innerHTML = '<span class="msg-peer-idle">选一个会话开始聊</span>';
      setComposer(false);
      return;
    }
    /* 同一个会话、上一轮已经拿全资料 → 不重建（轮询 12 秒一次，重建会有肉眼可见的闪） */
    if (el.getAttribute('data-uid') === peer.uid && el.getAttribute('data-loaded') === '1') {
      setComposer(true);
      return;
    }
    el.setAttribute('data-uid', peer.uid);
    el.setAttribute('data-loaded', '1');
    el.classList.remove('swap');
    void el.offsetWidth;   /* 强制重排 → 同一个动画能重播（每次切会话头部都滑进来） */
    el.classList.add('swap');
    setTimeout(function () { el.classList.remove('swap'); }, 440);
    el.innerHTML =
      '<button type="button" class="msg-back" id="msg-back">‹ 返回</button>' +
      '<img src="' + esc(avaOf(peer)) + '" alt="">' +
      '<span class="msg-peer-nick">' + esc(peer.nick || peer.uid) + '</span>' +
      '<button type="button" class="msg-clear" id="msg-clear" title="清空和 TA 的聊天记录">清空</button>' +
      '<a class="msg-peer-link" href="/user?uid=' + encodeURIComponent(peer.uid) + '">主页 ›</a>';
    var bk = document.getElementById('msg-back');
    if (bk) bk.addEventListener('click', backToList);
    var cl = document.getElementById('msg-clear');
    if (cl) cl.addEventListener('click', clearThread);
    setComposer(true);
  }

  /* 没选会话时输入框与发送键一起禁用 */
  function setComposer(on) {
    var ta = document.getElementById('msg-input');
    var btn = document.getElementById('msg-send');
    var vb = document.getElementById('msg-voice-btn');
    var eb = document.getElementById('msg-emoji-btn');
    var mb = document.getElementById('msg-more-btn');
    if (ta) ta.disabled = !on;
    if (btn) btn.disabled = !on;
    if (vb) vb.disabled = !on;
    if (eb) eb.disabled = !on;
    if (mb) mb.disabled = !on;
    if (!on) {
      syncSendBtn();
      hidePanels();
      if (REC) stopRec(true);
    }
  }

  /* ---------- 消息列表 ----------
     整体重渲染（分组 / 时间条只有这一处逻辑）→ 渲染前记下滚动状态、渲染后还原：
     原来贴底的保持贴底，正在上翻的保持原位不乱跳。
     mode 只有三种：
       'first'  = 第一次进这个会话：最后 8 条错开淡入（更早的直接出现，不吵）
       'swap'   = 用户点列表切到看过的会话：整块内容右移淡入
       'update' = 轮询 / 自己发送：只给新 id 播弹簧弹出                      */
  /* ★ 2026-11-09：撤回窗口 —— 跟后端一致，只允许撤回自己发的、2 分钟内的 */
  function canRecall(m) {
    if (!m || !m.mine || m.recalled) return false;
    var t = Number(m.ts) || toDate(m.date).getTime();
    return !!t && (Date.now() - t <= RECALL_MS);
  }

  function rowHtml(m, cont, isLast, animCls, delay) {
    var cls = 'msg-row ' + (m.mine ? 'me' : 'you');
    /* 撤回消息：居中灰字，不画气泡、不参与连发分组 */
    if (m.recalled) {
      return '<div class="' + cls + ' recall" data-id="' + esc(m.id) + '">' +
        '<div class="msg-recall">' + (m.mine ? '你' : '对方') + '撤回了一条消息</div>' +
      '</div>';
    }
    if (cont) cls += ' g-cont';     /* 紧跟上一条（同一个人、中间没插时间条）→ 间距 3px */
    if (isLast) cls += ' g-last';   /* 这一组的最后一条 → 长尾巴 */
    var sty = (animCls && delay) ? ' style="animation-delay:' + delay + 'ms"' : '';
    var kind = msgKind(m.content);
    var acts = '';
    if (kind === 'text') {
      acts += '<button type="button" class="msg-act" data-copy="' + esc(m.id) + '" title="复制文字">复制</button>';
    }
    if (canRecall(m)) {
      acts += '<button type="button" class="msg-act warn" data-recall="' + esc(m.id) + '" title="撤回（发送后 2 分钟内）">撤回</button>';
    }
    return '<div class="' + cls + '" data-id="' + esc(m.id) + '">' +
      '<div class="msg-b' + (kind !== 'text' ? ' ' + kind : '') + (animCls ? ' ' + animCls : '') + '"' + sty + '>' +
        contentHtml(m) +
      '</div>' +
      (acts ? '<div class="msg-acts">' + acts + '</div>' : '') +
    '</div>';
  }

  function swapIn(box) {
    if (!box) return;
    box.classList.remove('swap');
    void box.offsetWidth;   /* 强制重排 → 同一个动画能重播 */
    box.classList.add('swap');
    if (SWAP_T) clearTimeout(SWAP_T);
    SWAP_T = setTimeout(function () { box.classList.remove('swap'); }, 420);
  }

  function renderMessages(list, mode) {
    var box = listBox();
    if (!box) return;
    var keep = box.scrollTop;
    var stick = AT_BOTTOM || atBottom(box);
    var from = Math.max(0, list.length - 8);   /* 首屏只让最后 8 条错开出场 */
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var prev = i > 0 ? list[i - 1] : null;
      var next = i < list.length - 1 ? list[i + 1] : null;
      var sep = needSep(prev, m);
      if (sep) html += sepHtml(toDate(m.date));
      var animCls = '';
      if (!SEEN[m.id]) {
        if (mode === 'update') animCls = 'anim';
        else if (mode === 'first' && i >= from) animCls = 'in';
      }
      html += rowHtml(m, !sep && sameGroup(prev, m),
        !next || needSep(m, next) || !sameGroup(m, next), animCls, animCls === 'in' ? (i - from) * 45 : 0);
      SEEN[m.id] = 1;
    }
    box.innerHTML = html || '<div class="msg-empty">还没有消息，打个招呼吧</div>';
    markVoice();   /* ★ 轮询重渲染后恢复「正在播放」的语音按钮状态 */
    if (mode === 'swap') swapIn(box);
    if (stick) {
      box.scrollTop = box.scrollHeight;
      AT_BOTTOM = true;
      hideJump();
    } else {
      box.scrollTop = keep;
    }
  }

  function loadMessages() {
    if (!PEER) return Promise.resolve();
    var uid = PEER;
    return api('/api/message?action=list&with=' + encodeURIComponent(uid)).then(function (d) {
      if (uid !== PEER) return;   /* 这中间用户又切了会话 → 这份结果丢掉 */
      if (!d || d.login === false) { needLogin(); return; }
      if (!d.ok) { showErr(d.error || '读取失败'); return; }
      var peer = d.peer || { uid: uid };
      PEER_OBJ = peer;
      /* 服务器那份 + 本地刚发出还没带上的 → 合成当前列表 */
      LIST = mergePending((d.list || []).slice(), PENDING);
      renderPeer(peer);
      var wasBottom = AT_BOTTOM;
      /* ★ 三种入场：第一次进这个会话 → 最后几条错开淡入；用户刚点了另一个会话 → 整块右移淡入；
         轮询 / 自己发送 → 只给新消息播弹簧弹出（否则每 12 秒整块都动一下，非常吵） */
      var mode = !BOOTED[uid] ? 'first' : (SWAP_NEXT ? 'swap' : 'update');
      BOOTED[uid] = 1;
      SWAP_NEXT = false;
      renderMessages(LIST, mode);
      if (mode === 'update' && !wasBottom) showJump(true);
    }).catch(function () { showErr('网络好像不太好'); });
  }

  /* ---------- 发送（含敏感词门禁） ---------- */
  function setSending(on) {
    SENDING = on;
    var form = document.getElementById('msg-form');
    var b = document.getElementById('msg-send');
    if (form) form.classList.toggle('sending', on);
    if (b) b.disabled = on;
  }

  /* ★ 2026-11-07：正文和图片走同一条发送链路（sendContent）。
     原来 send() 从 textarea 现取内容，敏感词确认后「重发」读到的是用户后来又改过的字；
     现在把 content 关进闭包里，确认后发的还是那一条。 */
  function sendContent(content, acked, onSent) {
    if (!PEER || SENDING) return;
    content = String(content == null ? '' : content).trim();
    if (!content) { showErr('写点什么再发吧'); return; }
    var uid = PEER;
    showErr('');
    setSending(true);

    var payload = { to: uid, content: content };
    if (acked) payload.ack = '1';

    api('/api/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (d) {
      /* ★ 命中敏感词：让用户「三思而行」，确认后才带 ack=1 重发 */
      if (d && d.needAck) {
        setSending(false);
        var ask = window.modWarn ? window.modWarn(d.hits, { kind: 'message' }) : Promise.resolve(false);
        ask.then(function (ok) {
          if (ok) sendContent(content, true, onSent);
          else showErr('已取消发送，改完再发');
        });
        return;
      }
      setSending(false);
      if (!d || !d.ok) { showErr((d && d.error) || '发送失败'); return; }
      if (uid !== PEER) return;   /* 等待期间切了会话 → 别把消息塞进别人的列表 */
      if (onSent) onSent();
      /* ★ 注意：草稿只在「发的是输入框里那段文字」时清（onSent 里），
         发图片不能把用户正在打的字一起清掉。 */
      /* 自己发的一定滚到底，不然看不见刚出去的那条 */
      var item = {
        id: d.item.id, content: d.item.content, date: d.item.date, mine: true,
        recalled: false, ts: Number(d.item.ts) || Date.now()
      };
      PENDING[item.id] = item;
      LIST.push(item);
      AT_BOTTOM = true;
      renderMessages(LIST, 'update');
      loadThreads();
    }).catch(function () {
      setSending(false);
      showErr('网络好像不太好，再试一次');
    });
  }

  function send() {
    var ta = document.getElementById('msg-input');
    if (!ta) return;
    var content = String(ta.value || '').trim();
    if (!content) { showErr('写点什么再发吧'); return; }
    sendContent(content, false, function () {
      ta.value = '';
      autoGrow(ta);
      syncSendBtn();
      clearDraft(PEER);
    });
  }

  /* ---------- 图片 / 文件上传（★ 2026-11-09） ---------- */
  function uploadAndSend(f, kind) {
    if (!f) return;
    if (!PEER) { showErr('先选一个会话'); return; }
    var label = kind === 'image' ? '图片' : '文件';
    if (f.size > 8 * 1024 * 1024) { showErr(label + '太大（上限 8MB）'); return; }
    var uid = PEER;
    var fd = new FormData();
    fd.append('file', f);
    showErr('');
    showNote(label + '上传中…');
    setSending(true);
    api('/api/upload', { method: 'POST', body: fd }).then(function (d) {
      setSending(false);
      if (!d || !d.ok || !d.url) { showErr((d && d.error) || (label + '上传失败')); return; }
      if (uid !== PEER) return;   /* 上传期间切了会话，别塞给别人 */
      if (kind === 'image') {
        sendContent('i:' + d.url);
      } else {
        var name = String(f.name || '文件').replace(/[\r\n|]+/g, ' ').trim().slice(0, 40) || '文件';
        sendContent('f:' + d.url + '|' + encodeURIComponent(name) + '|' + (f.size || 0));
      }
    }).catch(function () {
      setSending(false);
      showErr(label + '上传失败，检查一下网络');
    });
  }

  /* ---------- 语音录制（★ 2026-11-09） ---------- */
  function recSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  }
  function recTick() {
    if (!REC) return;
    var sec = Math.min(60, (Date.now() - REC.started) / 1000);
    var t = document.getElementById('msg-rec-time');
    if (t) t.textContent = Math.floor(sec) + '″';
    if (sec >= 60) stopRec(false);
  }
  function startRec() {
    if (!PEER) { showErr('先选一个会话'); return; }
    if (SENDING) return;
    if (!recSupported()) { showErr('这个浏览器不支持录音，换个浏览器试试'); return; }
    showErr('');
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var mime = '';
      var cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      for (var i = 0; i < cands.length; i++) {
        try {
          if (window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(cands[i])) {
            mime = cands[i]; break;
          }
        } catch (e) {}
      }
      var mr;
      try { mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); }
      catch (e) { try { mr = new MediaRecorder(stream); } catch (e2) { showErr('录音启动失败'); return; } }
      REC = {
        mr: mr, stream: stream, chunks: [], started: Date.now(),
        mime: mr.mimeType || mime || 'audio/webm', uid: PEER, timer: null, cancel: false
      };
      mr.ondataavailable = function (e) { if (e.data && e.data.size && REC) REC.chunks.push(e.data); };
      mr.onstop = function () { finishRec(); };
      try { mr.start(); } catch (e) { showErr('录音启动失败'); stopRec(true); return; }
      var p = document.getElementById('msg-rec');
      if (p) p.hidden = false;
      var b = document.getElementById('msg-voice-btn');
      if (b) b.classList.add('on');
      recTick();
      REC.timer = setInterval(recTick, 250);
    }).catch(function () {
      showErr('拿不到麦克风权限，检查一下浏览器设置');
    });
  }
  function stopRec(cancel) {
    if (!REC) return;
    REC.cancel = !!cancel;
    try {
      if (REC.mr.state !== 'inactive') REC.mr.stop();
      else finishRec();
    } catch (e) { finishRec(); }
  }
  function finishRec() {
    var r = REC;
    if (!r) return;
    REC = null;
    if (r.timer) clearInterval(r.timer);
    try { r.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    var p = document.getElementById('msg-rec');
    if (p) p.hidden = true;
    var b = document.getElementById('msg-voice-btn');
    if (b) b.classList.remove('on');
    if (r.cancel) return;
    if (r.uid !== PEER) { showNote('会话已切换，语音已取消'); return; }
    var chunks = r.chunks || [];
    var blob = new Blob(chunks, { type: r.mime || 'audio/webm' });
    if (!blob.size) { showErr('没有录到声音'); return; }
    if (blob.size > 8 * 1024 * 1024) { showErr('语音太大（上限 8MB）'); return; }
    var sec = Math.max(1, Math.min(60, Math.round((Date.now() - r.started) / 1000)));
    var ext = /mp4|m4a|aac/i.test(r.mime) ? 'm4a' : 'webm';
    var fd = new FormData();
    fd.append('file', blob, 'voice-' + Date.now() + '.' + ext);
    showNote('语音上传中…');
    setSending(true);
    api('/api/upload', { method: 'POST', body: fd }).then(function (d) {
      setSending(false);
      if (!d || !d.ok || !d.url) { showErr((d && d.error) || '语音上传失败'); return; }
      if (r.uid !== PEER) return;
      sendContent('v:' + d.url + '|' + sec, false, function () { showNote('语音已发送'); });
    }).catch(function () {
      setSending(false);
      showErr('语音上传失败，检查一下网络');
    });
  }

  /* ---------- 位置（★ 2026-11-09） ---------- */
  function sendLocation() {
    if (!PEER) { showErr('先选一个会话'); return; }
    if (!navigator.geolocation) { showErr('这个浏览器不支持定位'); return; }
    showNote('正在定位…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = Number(pos.coords.latitude).toFixed(6);
      var lng = Number(pos.coords.longitude).toFixed(6);
      sendContent('l:' + lat + ',' + lng + '|' + encodeURIComponent('我的位置'), false,
        function () { showNote('位置已发送'); });
    }, function () {
      showErr('定位失败：请允许本站获取位置，或稍后再试');
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
  }

  /* ---------- 语音播放（★ 2026-11-09） ---------- */
  function markVoice() {
    var all = document.querySelectorAll('.msg-voice');
    for (var i = 0; i < all.length; i++) {
      var u = all[i].getAttribute('data-play');
      all[i].classList.toggle('on', !!PLAYING_URL && u === PLAYING_URL);
    }
  }
  function voiceAudio(url) {
    var au = AUDIO_CACHE[url];
    if (au) return au;
    au = new Audio(url);
    AUDIO_CACHE[url] = au;
    au.addEventListener('play', function () {
      PLAYING_URL = url;
      markVoice();
    });
    au.addEventListener('pause', function () {
      if (PLAYING_URL === url) { PLAYING_URL = ''; markVoice(); }
    });
    au.addEventListener('ended', function () {
      if (PLAYING_URL === url) { PLAYING_URL = ''; markVoice(); }
    });
    au.addEventListener('error', function () {
      if (PLAYING_URL === url) { PLAYING_URL = ''; markVoice(); }
      showErr('语音加载失败');
    });
    return au;
  }
  function stopVoice() {
    if (PLAYING_URL && AUDIO_CACHE[PLAYING_URL]) {
      try { AUDIO_CACHE[PLAYING_URL].pause(); } catch (e) {}
    }
    PLAYING_URL = '';
    markVoice();
  }
  function playVoice(el) {
    var url = el.getAttribute('data-play');
    if (!url) return;
    if (PLAYING_URL && PLAYING_URL !== url && AUDIO_CACHE[PLAYING_URL]) {
      try { AUDIO_CACHE[PLAYING_URL].pause(); } catch (e) {}
    }
    var au = voiceAudio(url);
    if (!au.paused) { au.pause(); return; }
    showErr('');
    var pr = au.play();
    if (pr && pr.catch) pr.catch(function () { showErr('播放失败，检查一下网络'); });
  }

  /* ---------- 复制 / 撤回（★ 2026-11-09） ---------- */
  function findMessage(id) {
    for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i];
    return null;
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) showNote('已复制');
      else showErr('复制失败，请长按选择文字');
    } catch (e) { showErr('复制失败，请长按选择文字'); }
  }
  function copyMessage(id) {
    var m = findMessage(id);
    if (!m || msgKind(m.content) !== 'text') return;
    var text = String(m.content || '');
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { showNote('已复制'); })
        .catch(function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }
  function recallMessage(id) {
    var m = findMessage(id);
    if (!m) return;
    if (!canRecall(m)) {
      showErr('超过 2 分钟，不能再撤回');
      renderMessages(LIST, 'update');
      return;
    }
    if (!window.confirm('撤回这条消息？双方都会看到「撤回了一条消息」。')) return;
    api('/api/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'recall', id: id })
    }).then(function (d) {
      if (!d || !d.ok) {
        showErr((d && d.error) || '撤回失败');
        /* 后端说超时了 → 拉一次最新列表，把按钮收掉 */
        loadMessages();
        return;
      }
      var x = findMessage(id);
      if (x) { x.recalled = true; x.content = ''; }
      delete PENDING[id];
      renderMessages(LIST, 'update');
      loadThreads();
      showNote('已撤回');
    }).catch(function () { showErr('网络好像不太好'); });
  }

  /* ---------- 导出聊天记录（★ 2026-11-09） ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fullTime(d) {
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function exportBody(content) {
    var c = String(content || '');
    var u = imgUrlOf(c);
    if (u) return '[图片] ' + u;
    var f = parseFileMsg(c);
    if (f) return '[文件] ' + f.name + (f.size ? ' (' + fmtSize(f.size) + ')' : '') + ' ' + f.url;
    var v = parseVoiceMsg(c);
    if (v) return '[语音] ' + v.dur + '″ ' + v.url;
    var l = parseLocMsg(c);
    if (l) return '[位置] ' + l.label + ' https://www.openstreetmap.org/?mlat=' + l.lat +
      '&mlon=' + l.lng + '#map=16/' + l.lat + '/' + l.lng;
    return c;
  }
  function downloadText(name, text) {
    try {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    } catch (e) { showErr('导出失败，浏览器不支持下载'); }
  }
  function exportChat(all) {
    if (!all && !PEER) { showErr('先选一个会话'); return; }
    var uid = PEER;
    var url = '/api/message?action=export' + (all ? '' : '&with=' + encodeURIComponent(uid));
    showNote('正在整理聊天记录…');
    api(url).then(function (d) {
      if (!d || !d.ok) { showErr((d && d.error) || '导出失败'); return; }
      var items = d.items || [];
      var peerNick = all ? '全部会话' : ((d.peer && d.peer.nick) || (PEER_OBJ && PEER_OBJ.nick) || uid);
      var out = [];
      out.push('zhaosotsu.com 私信聊天记录');
      out.push('会话：' + peerNick);
      out.push('导出时间：' + fullTime(new Date()));
      if (d.truncated) out.push('（记录超过 5000 条，只导出最近的 5000 条）');
      out.push('========================================');
      items.forEach(function (m) {
        var when = fullTime(toDate(m.date));
        var who = all
          ? (m.mine ? '我 → ' + (m.toNick || '对方') : (m.fromNick || '对方') + ' → 我')
          : (m.mine ? '我' : (m.fromNick || peerNick || '对方'));
        if (m.recalled) { out.push('[' + when + '] ' + who + ' 撤回了一条消息'); return; }
        out.push('[' + when + '] ' + who + '：' + exportBody(m.content));
      });
      out.push('');
      out.push('—— 共 ' + items.length + ' 条记录 ——');
      var now = new Date();
      var stamp = now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate());
      var safe = String(peerNick).replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || '聊天';
      /* \ufeff = UTF-8 BOM：Windows 记事本不加它会把中文认成 GBK */
      downloadText('私信-' + safe + '-' + stamp + '.txt', '\ufeff' + out.join('\r\n'));
      showNote('已导出 ' + items.length + ' 条');
    }).catch(function () { showErr('网络好像不太好'); });
  }

  function clearThread() {
    if (!PEER) return;
    if (REC) stopRec(true);
    stopVoice();
    if (!window.confirm('清空和 TA 的聊天记录？只会从你这边清空，对方仍保留自己的记录。')) return;
    var uid = PEER;
    api('/api/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear', with: uid })
    }).then(function (d) {
      if (!d || !d.ok) { showErr((d && d.error) || '清空失败'); return; }
      if (uid !== PEER) return;
      LIST = [];
      PENDING = {};
      SEEN = {};
      renderMessages(LIST, 'update');
      loadThreads();
      showNote('已清空');
    }).catch(function () { showErr('网络好像不太好'); });
  }

  /* ---------- 启动 ---------- */
  addStyle();
  render();
  fitViewport(true);
  window.addEventListener('resize', function () { fitViewport(); });
  window.addEventListener('orientationchange', function () { fitViewport(true); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', function () { fitViewport(); });
  }
  /* header 高度不是一成不变的：account.js 是异步往 header 里塞登录胶囊的（手机上是两行）。
     用 ResizeObserver 跟着它 —— header 是 fixed，不会因为 main 的 padding 变化而变，不会互相触发。 */
  if (window.ResizeObserver) {
    var headEl = document.getElementById('msg-head');
    if (headEl) new ResizeObserver(function () { fitViewport(true); }).observe(headEl);
  }

  /* 安卓返回键 / iOS 侧滑：地址栏的 with 变了就跟着切（自己切的时候传 push=false，不重复压栈） */
  window.addEventListener('popstate', function () {
    var u = '';
    try { u = new URL(location.href).searchParams.get('with') || ''; } catch (e) {}
    if (u && u !== PEER) openThread(u, false);
    else if (!u && PEER) closeThread(false);
  });

  if (!PEER) {
    renderPeer(null);
    var mb = listBox();
    if (mb) mb.innerHTML = '<div class="msg-empty">选一个会话开始聊</div>';
    loadThreads();
  } else {
    /* ?with=<uid> 直接进来的：直接进聊天模式（窄屏把站点 header 让出来，整屏聊天） */
    document.body.classList.add('msg-chatmode');
    setComposer(true);
    loadThreads().then(function () { loadMessages(); });
  }

  /* 每 12 秒刷新：会话列表（未读）+ 当前会话的新消息 */
  TIMER = setInterval(function () {
    if (document.hidden) return;
    loadThreads();
    if (PEER) loadMessages();
  }, 12000);
  window.addEventListener('beforeunload', function () { if (TIMER) clearInterval(TIMER); });
})();
