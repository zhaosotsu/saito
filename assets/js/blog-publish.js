/* ===== blog-publish.js —— 上传 / 发布 / 评论 / AI 的进度指示（全站生效） =====
   ★ 由 _middleware.js 全站注入；blog/index.html 里也单独引了一次，
     所以开头必须先做「只跑一次」判断，否则会挂出两个浮层、
     并且 window.fetch 会被包两层（进度会重复计数）。 */
(function () {
  'use strict';

  if (window.__pubPanelLoaded) return;
  window.__pubPanelLoaded = true;

  /* ★ 只要能往 body 上挂浮层就跑：发帖页 / 文章页 / 后台 / 用户主页 全都算。
     浮层默认 opacity:0 + pointer-events:none，没任务时看不见也不挡点击。 */
  var isCompose = !!document.getElementById('compose-box');
  if (!document.body) return;

  /* ---------- 四种任务的文案 ---------- */
  var KIND = {
    upload:  { doing: '正在上传…',      done: '上传完成',     fail: '上传失败',     ms: 1600, indet: true  },
    publish: { doing: '正在发布…',      done: '发布成功',     fail: '发布失败',     ms: 2400, indet: false },
    comment: { doing: '正在提交评论…',  done: '评论已发出',   fail: '评论失败',     ms: 1400, indet: false },
    ai:      { doing: 'AI 正在思考…',   done: '回答已生成',   fail: 'AI 请求失败',  ms: 1200, indet: false },
    audio:   { doing: '正在匹配封面 / 歌词…', done: '已匹配到音频信息', fail: '没匹配到封面 / 歌词', ms: 1800, indet: true }
  };

  /* ---------- 状态 ---------- */
  var active = false, kindNow = '';
  var inflight = 0, steps = 0, upCount = 0;
  var t0 = 0, lastOk = true, lastErr = '';
  var idleTimer = null, tickTimer = null;
  var lastName = '', lastSize = 0;

  /* ---------- 面板 ---------- */
  var box = document.createElement('div');
  box.id = 'pub-box';
  box.innerHTML =
    '<div class="pub-in">'
  +   '<div class="pub-head">'
  +     '<span class="pub-spin"></span>'
  +     '<span class="pub-title">处理中…</span>'
  +     '<button type="button" class="pub-x" title="隐藏" aria-label="隐藏">×</button>'
  +   '</div>'
  +   '<div class="pub-step"></div>'
  +   '<div class="pub-bar"><i></i></div>'
  +   '<div class="pub-note"></div>'
  + '</div>';
  document.body.appendChild(box);

  var spin    = box.querySelector('.pub-spin');
  var titleEl = box.querySelector('.pub-title');
  var stepEl  = box.querySelector('.pub-step');
  var barEl   = box.querySelector('.pub-bar i');
  var noteEl  = box.querySelector('.pub-note');

  box.querySelector('.pub-x').addEventListener('click', function () {
    box.classList.remove('show');
    active = false;
  });

  /* ---------- 上次的发布失败信息（常驻出口） ----------
     ★ 和 blog-compose.js 共用同一个 localStorage 键：它写，这里读。
       这样即使发帖框是收起的，刷新之后也能看到；而且两处说的永远是同一句话。 */
  var PUB_ERR_KEY = 'blog-pub-err';
  var PUB_ERR_TTL = 7 * 24 * 60 * 60 * 1000;   /* 只认 7 天以内的记录 */

  /* 读失败记录；过期 / 格式坏掉的顺手删掉，发帖框那边也就不会再回显它 */
  function readPubErr() {
    var raw = null;
    try { raw = localStorage.getItem(PUB_ERR_KEY); } catch (e) { return null; }
    if (!raw) return null;
    var o = null;
    try { o = JSON.parse(raw); } catch (e) {}
    if (!o || !o.msg || !o.ts || (Date.now() - o.ts) > PUB_ERR_TTL) {
      try { localStorage.removeItem(PUB_ERR_KEY); } catch (e) {}
      return null;
    }
    return o;
  }

  /* 把失败信息画进浮层：常驻显示，不自动收起（点 × 或「知道了」才关） */
  function showPubErrCard(msg, when) {
    var K = KIND.publish;
    active = false;
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    inflight = 0;
    box.classList.add('show');
    spin.classList.add('err');
    titleEl.textContent = K.fail;
    stepEl.textContent = '';
    barEl.classList.remove('indet');
    barEl.style.background = '#ef4444';
    barEl.style.width = '100%';
    noteEl.innerHTML = '';
    var t = document.createElement('div');
    t.textContent = msg;
    noteEl.appendChild(t);
    if (when) {
      var w = document.createElement('div');
      w.textContent = '记录于 ' + when;
      noteEl.appendChild(w);
    }
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pub-hide';
    b.textContent = '知道了';
    b.addEventListener('click', function () { box.classList.remove('show'); });
    noteEl.appendChild(b);
  }

  /* 刷新后把上次的发布失败信息摆出来（只认发帖页，文章页不摆） */
  if (isCompose) {
    var pend = readPubErr();
    if (pend) {
      var pendWhen = '';
      try { pendWhen = new Date(pend.ts).toLocaleString(); } catch (e) {}
      showPubErrCard(pend.msg, pendWhen);
    }
  }

  /* ---------- 锁定发布按钮（只有发帖页有） ---------- */
  function lockSend(lock) {
    var b = document.getElementById('tg-send');
    if (!b) return;
    b.style.pointerEvents = lock ? 'none' : '';
    b.style.opacity = lock ? '.45' : '';
  }

  /* ---------- 工具 ---------- */
  function fmtSize(n) {
    if (!n) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function shortName(s) {
    s = String(s || '');
    return s.length > 24 ? (s.slice(0, 12) + '…' + s.slice(-8)) : s;
  }
  function publishLabel(body) {
    if (!body) return '提交中';
    switch (body.action) {
      case 'clearblocks':  return '清理旧内容';
      case 'appendblocks': return '写入正文';
      case 'edit':         return '更新文章';
      case 'save':         return '保存正文';
      case 'new':          return '创建文章';
      default:             return '提交中';
    }
  }
  function commentLabel(body) {
    if (!body) return '提交评论';
    switch (body.action) {
      case 'updateProfile': return '保存资料';
      case 'bindavatar':    return '绑定头像';
      case 'setexp':        return '设置经验';
      default:              return '提交评论';
    }
  }

  /* ---------- 显示 ---------- */
  function show(kind) {
    if (active) {
      /* 已经在跑：同种任务继续累计；不同种就切换面板 */
      if (kindNow === kind) return;
      var K2 = KIND[kind] || KIND.publish;
      kindNow = kind;
      barEl.style.background = '';
      barEl.classList.remove('indet');
      barEl.style.width = '0%';
      spin.classList.remove('ok', 'err');
      titleEl.textContent = K2.doing;
      stepEl.textContent = '';
      noteEl.textContent = '';
      t0 = Date.now();
      lastOk = true;
      lastErr = '';
      return;
    }
    active = true;
    kindNow = kind;
    steps = 0;
    upCount = 0;
    t0 = Date.now();
    lastOk = true;
    lastErr = '';
    lastName = '';
    lastSize = 0;

    var K = KIND[kind] || KIND.publish;
    barEl.style.background = '';
    barEl.classList.remove('indet');
    barEl.style.width = '0%';
    spin.classList.remove('ok', 'err');
    titleEl.textContent = K.doing;
    stepEl.textContent = '';
    noteEl.textContent = '';
    box.classList.add('show');
    if (kind === 'publish') lockSend(true);
    tickTimer = setInterval(tick, 500);
  }

  function tick() {
    if (!active) return;
    var s = Math.round((Date.now() - t0) / 1000);
    var K = KIND[kindNow] || KIND.publish;

    if (inflight > 0) {
      if (K.indet) {
        barEl.classList.add('indet');
        noteEl.textContent = (kindNow === 'audio')
          ? ('正在问曲库（iTunes / Deezer / LRCLIB）· 已用 ' + s + ' 秒')
          : ('已用 ' + s + ' 秒 · 请不要关闭页面');
      } else {
        barEl.classList.remove('indet');
        barEl.style.width = Math.min(92, 12 + s * 2.2) + '%';
        if (kindNow === 'ai') {
          if (s < 15)      noteEl.textContent = '已用 ' + s + ' 秒 · 请不要关闭页面';
          else if (s < 90) noteEl.textContent = '已用 ' + s + ' 秒 · 推理模型较慢，请继续等待';
          else             noteEl.textContent = '已用 ' + s + ' 秒 · 有点久了，但可能还在生成';
        } else {
          if (s < 15)      noteEl.textContent = '已用 ' + s + ' 秒 · 请不要关闭页面';
          else if (s < 90) noteEl.textContent = '已用 ' + s + ' 秒 · 内容较多，还在处理，请继续等待';
          else             noteEl.textContent = '已用 ' + s + ' 秒 · 有点久了，但可能还在写，请别关页面';
        }
      }
    } else {
      barEl.classList.remove('indet');
      barEl.style.width = '100%';
    }
  }

  /* ---------- 结束 ---------- */
  function finish(ok, msg, doneMsg) {
    if (!active) return;
    clearInterval(tickTimer); tickTimer = null;
    inflight = 0;
    barEl.classList.remove('indet');
    barEl.style.width = '100%';
    spin.classList.add(ok ? 'ok' : 'err');
    lockSend(false);

    var s = Math.round((Date.now() - t0) / 1000);
    var K = KIND[kindNow] || KIND.publish;

    if (ok) {
      /* 发布 / 保存成功：上次留下的失败记录一起清掉（发帖框那边也会清，这里兜底） */
      if (kindNow === 'publish') { try { localStorage.removeItem(PUB_ERR_KEY); } catch (e) {} }
      titleEl.textContent = doneMsg || K.done;   /* 调用方可以给更具体的说法（如「已匹配到 封面 + 歌词」） */
      stepEl.textContent = '';
      if (kindNow === 'upload') {
        noteEl.textContent = (upCount > 1 ? upCount + ' 个文件 · ' : '') + '用时 ' + s + ' 秒';
      } else {
        noteEl.textContent = '用时 ' + s + ' 秒';
      }
      setTimeout(function () {
        box.classList.remove('show');
        active = false;
        if (kindNow === 'publish') {
          try { if (typeof loadPosts === 'function') loadPosts(); } catch (e) {}
        }
      }, K.ms);
      return;
    }

    titleEl.textContent = K.fail;
    stepEl.textContent = '';
    barEl.style.background = '#ef4444';
    noteEl.innerHTML = '';
    var t = document.createElement('div');
    t.textContent = msg || '未知错误';
    noteEl.appendChild(t);
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pub-hide';
    b.textContent = '知道了';
    b.addEventListener('click', function () { box.classList.remove('show'); active = false; });
    noteEl.appendChild(b);
  }

  /* ---------- 劫持 fetch ---------- */
  var origFetch = window.fetch;

  window.fetch = function (input, init) {
    var args = arguments;
    var url = (typeof input === 'string') ? input : ((input && input.url) || '');
    var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();

    if (method !== 'POST') return origFetch.apply(this, args);

    var isUpload  = /\/api\/upload(\?|$)/.test(url);
    var isBlog    = /\/api\/blog(\?|$)/.test(url);
    var isComment = /\/api\/comment(\?|$)/.test(url);
    var isAi      = /\/api\/ai(\?|$)/.test(url);
    var isAdmin   = /\/api\/admin(\?|$)/.test(url);

    if (!isUpload && !isBlog && !isComment && !isAi && !isAdmin) return origFetch.apply(this, args);

    /* 解析 body：upload 是 FormData，其余是 JSON */
    var body = null, fname = '', fsize = 0;
    try {
      var bd = init && init.body;
      if (bd && typeof bd.get === 'function') {
        var f = bd.get('file');
        if (f && typeof f === 'object') { fname = f.name || ''; fsize = f.size || 0; }
      } else if (typeof bd === 'string') {
        body = JSON.parse(bd);
      }
    } catch (e) {}

    /* 排除秒回的轻量操作 */
    if (body && (body.action === 'view' || body.action === 'postvote' || body.action === 'vote')) {
      return origFetch.apply(this, args);
    }

    /* 后台（/api/admin）：只有「新建 / 保存文章」这类发布动作才出面。
       登录、删评论、封禁、置顶开关这些点一下就完的琐碎操作不出浮层。 */
    if (isAdmin) {
      var urlAct = (url.match(/[?&]action=([^&]+)/) || ['', ''])[1];
      if (urlAct !== 'save' && urlAct !== 'new') return origFetch.apply(this, args);
      /* 后台的 action 写在 URL 上，补进 body 好让下面的文案函数认得 */
      if (body && !body.action) body.action = urlAct;
    }

    /* 决定类型 */
    var kind = isUpload ? 'upload'
             : (isBlog || isAdmin) ? 'publish'
             : isAi ? 'ai'
             : 'comment';

    show(kind);
    var tReq = Date.now();   /* 这次请求的发起时刻：用来分辨 localStorage 里的失败记录是不是这次的 */
    inflight++;
    upCount++;
    steps++;

    /* 步骤名 */
    var lbl;
    if (kind === 'upload') {
      if (fname) { lastName = fname; lastSize = fsize; }
      lbl = '(' + upCount + ') ' + shortName(lastName) + (lastSize ? ' · ' + fmtSize(lastSize) : '');
    } else if (kind === 'publish') {
      lbl = publishLabel(body) + (steps > 1 ? (' · 第 ' + steps + ' 步') : '');
    } else if (kind === 'ai') {
      lbl = (body && body.action === 'asr') ? '识别语音…' : '推理中…';
    } else {
      lbl = commentLabel(body);
    }
    stepEl.textContent = lbl;
    clearTimeout(idleTimer);

    return origFetch.apply(this, args).then(function (r) {
      inflight--;

      if (!r.ok) { lastOk = false; if (!lastErr) lastErr = 'HTTP ' + r.status + ' ' + r.statusText; }

      /* ★ 流式响应（AI 边生成边返回）：等流真正读完才算完成 */
      var ctype = r.headers.get('content-type') || '';
      if (ctype.indexOf('text/event-stream') > -1 && r.body) {
        var reader = r.clone().body.getReader();
        (function pump() {
          reader.read().then(function (res) {
            if (!res.done) return pump();
            clearTimeout(idleTimer);
            idleTimer = setTimeout(function () {
              if (inflight > 0 || !active) return;
              finish(lastOk, lastErr);
            }, 250);
          }).catch(function () {
            clearTimeout(idleTimer);
            setTimeout(function () { if (active && inflight <= 0) finish(true, ''); }, 250);
          });
        })();
        return r;
      }

      var peek = Promise.resolve();
      try {
        peek = r.clone().json().then(function (d) {
          if (!d) return;
          if (d.error) { lastOk = false; lastErr = String(d.error); }
          else if (d.ok === false) { lastOk = false; lastErr = '后端返回 ok=false，但没说原因'; }
          if (d.report) {
            var bad = Object.keys(d.report).filter(function (k) {
              return String(d.report[k]).indexOf('FAIL') === 0;
            });
            if (bad.length) {
              lastOk = false;
              lastErr = '部分存储写入失败 · ' + bad.map(function (k) {
                return k + ': ' + d.report[k];
              }).join(' | ');
            }
          }
        }).catch(function () {});
      } catch (e) {}

      peek.then(function () {
        clearTimeout(idleTimer);

        /* ★ 发帖框那边如果已经判失败并落了盘（同一个键、时间对得上），立刻照它的原文画出来，
             不等 1000ms —— 页面可能在这 1000ms 中间被 reload 掉 */
        var now = readPubErr();
        if (now && now.ts >= tReq && now.msg && inflight <= 0 && active) {
          finish(false, now.msg);
          return;
        }

        /* 到点再查一次：失败一律以 localStorage 里那条的原文为准（和发帖框说同一句话）；
           success 就照旧 —— 成功时发帖框会把记录删掉，这里查出来就是空的 */
        idleTimer = setTimeout(function () {
          if (inflight > 0 || !active) return;
          var rec = readPubErr();
          if (rec && rec.ts >= tReq && rec.msg) { finish(false, rec.msg); return; }
          finish(lastOk, lastErr);
        }, kind === 'upload' ? 900 : 1000);
      });

      return r;

    }).catch(function (err) {
      inflight--;
      clearTimeout(idleTimer);
      var m = (err && err.message) || '网络错误';
      setTimeout(function () {
        /* 断网这类失败，发帖框那边会把整句写进 localStorage（同一个键）；
           这里等它一步，优先用它的原文，保证两处说同一句话 */
        var rec = readPubErr();
        if (rec && rec.ts >= tReq && rec.msg) { finish(false, rec.msg); return; }
        finish(false, m);
      }, 60);
      throw err;
    });
  };

  /* ---------- 给别的脚本用的极简入口 ----------
     ★ 文章页音频在后台问 /api/audio-meta（GET）要封面 / 歌词时，借这块浮层报进度。
       只在没有别的任务在跑的时候出面，绝不跟上传统（上传 / 发布 / 评论 / AI）抢面板。 */
  window.__pubPanel = {
    meta: function (txt) {
      if (active && kindNow !== 'audio') return false;   /* 别人在跑，安静 */
      if (!active) show('audio');
      inflight = 1;                                      /* 让 tick 走「不确定进度」那条 */
      if (txt) stepEl.textContent = txt;
      return true;
    },
    metaDone: function (txt) {
      if (kindNow !== 'audio') return;
      finish(true, '', txt || '');                       /* 查得到 / 查不到都算「跑完」，1.8 秒后自动收起 */
    }
  };

  /* ---------- 任务进行中关页面时提醒 ---------- */
  window.addEventListener('beforeunload', function (e) {
    if (!active || inflight <= 0) return;
    if (kindNow === 'audio') return;      /* 只是查个封面 / 歌词，不值得拦着关页面 */
    e.preventDefault();
    e.returnValue = '';
  });

  /* ---------- 样式 ---------- */
  if (document.getElementById('pub-css')) return;
  var s = document.createElement('style');
  s.id = 'pub-css';
  s.textContent = [
    '#pub-box{position:fixed;right:20px;bottom:20px;z-index:9000;width:300px;pointer-events:none;',
    'opacity:0;translate:0 14px;',
    'transition:opacity .28s cubic-bezier(.22,1,.36,1),translate .34s cubic-bezier(.22,1,.36,1)}',
    '#pub-box.show{opacity:1;translate:0 0;pointer-events:auto}',

    '.pub-in{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:13px 15px 14px;',
    'box-shadow:0 12px 40px rgba(16,24,40,.14)}',
    '.dark .pub-in{background:#1c1c1c;border-color:#2a2a2a;box-shadow:0 12px 40px rgba(0,0,0,.5)}',

    '.pub-head{display:flex;align-items:center;gap:8px}',
    '.pub-spin{width:13px;height:13px;border-radius:50%;flex-shrink:0;',
    'border:2px solid rgba(59,130,246,.25);border-top-color:#3b82f6;',
    'animation:pubSpin .7s linear infinite}',
    '.pub-spin.ok{border-color:#22c55e;animation:none}',
    '.pub-spin.err{border-color:#ef4444;animation:none}',
    '@keyframes pubSpin{to{transform:rotate(360deg)}}',

    '.pub-title{font-size:12.5px;font-weight:600;color:#111827;flex:1;',
    'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.dark .pub-title{color:#e5e7eb}',

    '.pub-x{width:20px;height:20px;border:0;border-radius:6px;background:transparent;',
    'color:#9ca3af;cursor:pointer;font-size:14px;line-height:1;flex-shrink:0;',
    'display:flex;align-items:center;justify-content:center;transition:background .16s,color .16s}',
    '.pub-x:hover{background:#f3f4f6;color:#374151}',
    '.dark .pub-x:hover{background:#2a2a2a;color:#e5e7eb}',

    '.pub-step{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
    'color:#6b7280;margin-top:7px;min-height:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.dark .pub-step{color:#9ca3af}',

    '.pub-bar{height:3px;border-radius:2px;margin-top:9px;overflow:hidden;',
    'background:rgba(156,163,175,.22)}',
    '.pub-bar i{display:block;height:100%;width:0;border-radius:2px;',
    'background:linear-gradient(90deg,#3b82f6,#60a5fa);',
    'transition:width .5s cubic-bezier(.22,1,.36,1),background .3s}',

    '.pub-bar i.indet{width:38%!important;transition:none;',
    'animation:pubIndet 1.15s cubic-bezier(.45,.05,.55,.95) infinite}',
    '@keyframes pubIndet{0%{transform:translateX(-100%)}100%{transform:translateX(280%)}}',

    '.pub-note{font-size:10.5px;color:#9ca3af;margin-top:8px;line-height:1.55}',
    '.dark .pub-note{color:#6b7280}',
    '.pub-hide{display:block;margin-top:7px;font-size:11px;padding:4px 12px;',
    'border:1px solid #e5e7eb;border-radius:999px;background:#fff;color:#4b5563;',
    'cursor:pointer;font-family:inherit}',
    '.pub-hide:hover{border-color:#d1d5db}',
    '.dark .pub-hide{background:#242424;border-color:#333;color:#cbd5e1}',

    '@media(max-width:640px){#pub-box{right:10px;left:10px;bottom:10px;width:auto}}',
    '@media(prefers-reduced-motion:reduce){.pub-bar i.indet{animation:none;width:100%!important}}'
  ].join('');
  document.head.appendChild(s);
})();
