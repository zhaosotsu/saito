/* ===== assets/js/moderation.js —— 敏感词「三思而行」提醒浮层（全站注入） =====
   谁在用：assets/js/comments.js（评论）、blog-compose.js（发帖）、messages.js（私信）。
   约定（配合 src/moderation.js）：
     后端返回 { ok:false, needAck:true, hits:[{word,cat}] } 时调
       window.modWarn(hits, { kind:'comment' }) → Promise<boolean>
     点「返回修改」→ false（调用方不要发）；点「仍要发布」→ true（带 ack=1 重发）。
   ★ 样式风格跟 profile.js 的「我的资料」弹窗保持一致（同样的圆角 / 阴影 / 过渡），
     遮罩 z-index 比资料弹窗（130）高一级，避免叠住。 */
(function () {
  'use strict';
  if (window.__modWarnLoaded) return;
  window.__modWarnLoaded = true;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var KIND_TXT = { comment: '评论', post: '文章', message: '私信' };

  function addStyle() {
    if (document.getElementById('mod-style')) return;
    var ps = document.createElement('style');
    ps.id = 'mod-style';
    ps.textContent =
      '#mod-mask{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:200;display:flex;align-items:center;justify-content:center;padding:24px;opacity:0;visibility:hidden;transition:opacity .28s ease,visibility .28s;font-family:"Segoe UI",Roboto,"Helvetica Neue",Arial,"PingFang SC","Microsoft YaHei",sans-serif}'
      + '#mod-mask.show{opacity:1;visibility:visible}'
      + '#mod-box{background:#fff;color:#374151;width:100%;max-width:420px;border-radius:18px;box-shadow:0 28px 70px rgba(0,0,0,.35);overflow:hidden;display:flex;flex-direction:column;transform:translateY(24px) scale(.96);opacity:0;transition:transform .42s cubic-bezier(.22,1,.36,1),opacity .32s ease}'
      + '#mod-mask.show #mod-box{transform:none;opacity:1}'
      + '.dark #mod-box{background:#1a1a1a;color:#cbd5e1}'
      + '#mod-head{display:flex;align-items:center;gap:9px;padding:15px 18px;border-bottom:1px solid #e5e7eb}'
      + '.dark #mod-head{border-bottom-color:#262626}'
      + '#mod-head .mod-ico{width:26px;height:26px;border-radius:9px;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:rgba(245,158,11,.14);color:#f59e0b}'
      + '#mod-head b{font-size:14px}'
      + '#mod-body{padding:16px 18px 6px;font-size:13px;line-height:1.7}'
      + '#mod-body p{margin:0 0 10px}'
      + '#mod-tags{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 12px}'
      + '#mod-tags span{font-size:11px;padding:3px 9px;border-radius:999px;background:rgba(245,158,11,.13);color:#b45309;border:1px solid rgba(245,158,11,.28)}'
      + '.dark #mod-tags span{color:#fbbf24;background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.3)}'
      + '#mod-tip{font-size:11px;color:#9ca3af;margin:0 0 14px}'
      + '#mod-foot{display:flex;gap:8px;padding:4px 18px 18px}'
      + '#mod-foot button{flex:1;padding:10px;border:0;border-radius:11px;font-size:13px;cursor:pointer;font-family:inherit;transition:transform .22s cubic-bezier(.34,1.56,.64,1),background .2s}'
      + '#mod-foot button:hover{transform:translateY(-1px)}'
      + '#mod-foot button:active{transform:scale(.97)}'
      + '#mod-cancel{background:rgba(0,0,0,.06);color:inherit}'
      + '.dark #mod-cancel{background:rgba(255,255,255,.1)}'
      + '#mod-ok{background:#f59e0b;color:#fff}'
      + '#mod-ok:hover{background:#d97706}'
      + '@media (prefers-reduced-motion: reduce){#mod-mask,#mod-box,#mod-foot button{transition:none!important}}';
    document.head.appendChild(ps);
  }

  var pending = null;   /* 当前等待回答的 resolve */

  function onKey(e) {
    if (e.key === 'Escape' && pending) close(false);
  }

  function close(answer) {
    document.removeEventListener('keydown', onKey);
    var mask = document.getElementById('mod-mask');
    if (mask) {
      mask.classList.remove('show');
      setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }, 300);
    }
    var fn = pending;
    pending = null;
    if (fn) fn(!!answer);
  }

  function warn(hits, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      /* 同一时刻只弹一个：上一个直接当「返回修改」处理 */
      if (pending) close(false);
      addStyle();

      var list = (hits || []).filter(function (h) { return h && h.word; });
      var kindTxt = KIND_TXT[opts.kind] || '';
      var tags = list.map(function (h) {
        return '<span>' + esc(h.word) + (h.cat ? ' · ' + esc(h.cat) : '') + '</span>';
      }).join('');

      var mask = document.createElement('div');
      mask.id = 'mod-mask';
      mask.innerHTML =
        '<div id="mod-box" role="dialog" aria-modal="true" aria-labelledby="mod-title">' +
          '<div id="mod-head">' +
            '<span class="mod-ico"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>' +
            '<b id="mod-title">发布前请三思</b>' +
          '</div>' +
          '<div id="mod-body">' +
            '<p>这段' + (kindTxt || '内容') + '里出现了下面这些词，可能不太合适：</p>' +
            '<div id="mod-tags">' + (tags || '<span>（无法列出具体词）</span>') + '</div>' +
            '<p id="mod-tip">点「仍要发布」会原样发出，同时会知会站长。</p>' +
          '</div>' +
          '<div id="mod-foot">' +
            '<button type="button" id="mod-cancel">返回修改</button>' +
            '<button type="button" id="mod-ok">仍要发布</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(mask);
      pending = resolve;

      document.getElementById('mod-cancel').onclick = function () { close(false); };
      document.getElementById('mod-ok').onclick = function () { close(true); };
      mask.addEventListener('click', function (e) { if (e.target === mask) close(false); });
      document.addEventListener('keydown', onKey);
      requestAnimationFrame(function () { mask.classList.add('show'); });
      try { document.getElementById('mod-cancel').focus(); } catch (e) {}
    });
  }

  window.modWarn = warn;
})();
