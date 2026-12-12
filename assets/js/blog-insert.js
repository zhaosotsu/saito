/* ===== blog-insert.js —— 发帖框：工具栏 / 插入面板 / 语法速查 / 预览 / AI ===== */
(function () {
  'use strict';

  var TOOLS = document.querySelector('.cb-tools');
  var BOX   = document.getElementById('compose-box');
  if (!TOOLS || !BOX) return;

  /* =================== 工具 =================== */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escAttr(s) { return esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function ico(p, w, sw) {
    return '<svg viewBox="0 0 24 24" width="' + (w || 15) + '" height="' + (w || 15) + '" fill="none" '
         + 'stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  }
  var I_PLUS   = ico('<path d="M12 5v14M5 12h14"/>', 14, 2.4);
  var I_CARET  = ico('<path d="M6 9l6 6 6-6"/>', 13, 2.4);
  var I_LOCK   = ico('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', 15);
  /* 工具条图标（2026-10-30 加）：一排动作只有文字太像"一堆按钮"，
     各给一枚细线图标，扫一眼就知道点的是哪类东西 */
  var I_IMG    = ico('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17.5l4.6-4.6a1.6 1.6 0 0 1 2.26 0L20 20"/>', 15);
  var I_VIDEO  = ico('<rect x="3" y="5" width="13" height="14" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3z"/>', 15);
  var I_AUDIO  = ico('<circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="15.5" r="2.5"/><path d="M9 17.5V6.6l11-2.1v11"/>', 15);
  var I_DRAW   = ico('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>', 15);
  var I_GALLERY= ico('<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>', 15);
  var I_BILI   = ico('<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M8 3l4 3 4-3"/><path d="M10.5 11l4 2.5-4 2.5z"/>', 15);

  /* =================== 插入到光标 =================== */
  function richtext() {
    var c = document.getElementById('editor-container');
    return !!(c && !c.classList.contains('hidden'));
  }
  function insert(text) {
    /* ★ 百科模式：真源是 #wiki-source，而 #compose-content 这时是隐藏的 ——
       以前图片 / 视频 / 音乐 / 语法快插全写进隐藏框，页面上毫无反应，发布还会丢。 */
    if (window.WikiEditor && window.WikiEditor.isActive && window.WikiEditor.isActive()) {
      return window.WikiEditor.insertAtCursor(text);
    }
    if (richtext()) {
      var box = document.querySelector('#editor-container .w-e-text');
      if (!box) return false;
      box.focus();
      var ok = false;
      try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
      if (!ok) box.appendChild(document.createTextNode(text));
      return true;
    }
    var ta = document.getElementById('compose-content');
    if (!ta) return false;
    var s = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
    var e = ta.selectionEnd == null ? ta.value.length : ta.selectionEnd;
    var before = ta.value.slice(0, s);
    var nl = (before && !/\n$/.test(before)) ? '\n' : '';
    ta.value = before + nl + text + ta.value.slice(e);
    var pos = (before + nl + text).length;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  window.insBlock = insert;
  window.m163Line = m163Line;      /* 写作页的富文本粘贴拦截要复用它（blog-compose.js） */

  /* 富文本模式插一段真 HTML（B站 iframe 不能当纯文本插进去，否则只会存成一串字） */
  function insertHtml(html) {
    if (!richtext()) return false;
    var box = document.querySelector('#editor-container .w-e-text');
    if (!box) return false;
    box.focus();
    var ok = false;
    try { ok = document.execCommand('insertHTML', false, html); } catch (e) { ok = false; }
    if (!ok) { try { box.insertAdjacentHTML('beforeend', html); } catch (e2) { return false; } }
    return true;
  }

  /* =================== 网易云：链接 / ID / 嵌入代码 → 规范写法 =================== */
  /* 认这些输入：官方整段嵌入代码、网页版分享链接、纯数字 ID、song:123 / 歌单:123
     输出统一写成：网易云: 186016 或 网易云: 0:24381616
     文章页由 article-media.js 渲染成播放器条 */
  function m163Line(raw, silent) {
    var s = String(raw || '').replace(/[\r\n\t]+/g, ' ').trim();
    if (!s) return '';
    /* 用户可能连前缀一起粘进来：网易云: 186016 / 网易云音乐: 186016 —— 先剥掉，避免变成「网易云: 网易云:186016」 */
    s = s.replace(/^(?:网易云音乐|网易云|music163|netease)\s*[:：]\s*/i, '').trim();
    var fm = s.match(/<iframe[^>]*\ssrc\s*=\s*["']?([^"'\s>]+)/i);   /* 整段嵌入代码只取里面的 src */
    var u = fm ? fm[1] : s;
    var id = u.match(/[?&]id=(\d+)/);
    if (id && /music\.163\.com/i.test(u)) {
      var t = u.match(/[?&]type=(\d+)/);
      var k = u.match(/(?:[?&#/])(song|album|playlist|djradio|program)/i);
      var MAP = { song: '2', album: '1', playlist: '0', djradio: '3', program: '4' };
      var code = t ? t[1] : (k ? MAP[k[1].toLowerCase()] : '2');
      return '网易云: ' + (code === '2' ? id[1] : code + ':' + id[1]);
    }
    /* 路径式链接：music.163.com/song/186016 */
    var pm2 = u.match(/music\.163\.com\/(?:#\/)?(song|album|playlist|djradio|program)\/(\d{3,})/i);
    if (pm2) {
      var MAP2 = { song: '2', album: '1', playlist: '0', djradio: '3', program: '4' };
      var c2 = MAP2[pm2[1].toLowerCase()];
      return '网易云: ' + (c2 === '2' ? pm2[2] : c2 + ':' + pm2[2]);
    }
    if (/^\d{3,}$/.test(s)) return '网易云: ' + s;
    if (/^[^\s:：]{1,8}[:：]\s*\d{3,}$/.test(s)) return '网易云: ' + s.replace(/：/g, ':');
    if (!silent) window.alert('没认出歌曲 / 歌单 ID。\n请把 music.163.com 的网页地址、数字 ID，或官方整段嵌入代码粘进来。');
    return '';
  }

  /* =================== B站：链接 / 分享文本 / BV / av → 规范行 ===================
     ★ 2026-10-30：以前「B 站」chip 只插一句空白 `bili: `，还得自己找 BV 号、自己加 `#mv`。
       现在粘整段分享文本（带一堆参数）也能认，并且可以直接勾「作为 MV」。 */
  function biliId(raw) {
    var s = String(raw || '').replace(/[\r\n\t]+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/^(?:bilibili|bili)\s*[:：]\s*/i, '').trim();   /* 连前缀一起粘进来也认 */
    var m = s.match(/BV[0-9A-Za-z]{10}/);                        /* BV 号固定 BV + 10 位 */
    if (m) return m[0];
    var a = s.match(/\bav(\d{1,12})\b/i);
    if (a) return 'av' + a[1];
    if (/^\d{6,}$/.test(s)) return 'av' + s;                     /* 纯数字：按 av 号处理 */
    return '';
  }
  var BILI_POP = null;
  function closeBili() {
    if (BILI_POP && BILI_POP.parentNode) BILI_POP.parentNode.removeChild(BILI_POP);
    BILI_POP = null;
  }
  function openBili() {
    closeBili();
    var mask = document.createElement('div');
    mask.className = 'cbi-mask';
    mask.innerHTML =
      '<div class="cbi-dlg" role="dialog" aria-modal="true" aria-label="插入 B 站视频">'
    +   '<div class="cbi-dlg-h">插入 B 站视频</div>'
    +   '<input id="cbi-bili-in" class="cbi-dlg-in" autocomplete="off" spellcheck="false"'
    +     ' placeholder="粘贴视频链接 / 分享文本 / BV号 / av号">'
    +   '<label class="cbi-dlg-chk"><input type="checkbox" id="cbi-bili-mv">'
    +     '<span>作为歌曲全屏的 MV<em>（行尾加 #mv；不勾就只放正文里播）</em></span></label>'
    +   '<p class="cbi-dlg-msg" id="cbi-bili-msg"></p>'
    +   '<div class="cbi-dlg-f">'
    +     '<button type="button" class="cb-pill" data-x="x">取消</button>'
    +     '<button type="button" class="cb-pill cb-pill-main" data-x="ok">插入</button>'
    +   '</div>'
    + '</div>';
    document.body.appendChild(mask);
    BILI_POP = mask;
    var inp = mask.querySelector('#cbi-bili-in');
    var mv  = mask.querySelector('#cbi-bili-mv');
    var msg = mask.querySelector('#cbi-bili-msg');
    setTimeout(function () { inp.focus(); }, 30);
    function ok() {
      var id = biliId(inp.value);
      if (!id) { msg.textContent = '没认出 B站视频：请粘链接（含 BV 号），或直接写 BV / av 号'; return; }
      if (richtext()) {
        /* 富文本：直接插 iframe，跟 blog-md.js 生成的 HTML 保持一致
           （保存时 htmlToMarkdown → iframeLine 会还原成 `bili: BVxxx #mv`） */
        var q = /^BV/i.test(id) ? 'bvid=' + id : 'aid=' + id.replace(/^av/i, '');
        insertHtml('<div' + (mv.checked ? ' data-mv="1"' : '') + ' style="margin:1.5rem 0">'
          + '<iframe src="https://player.bilibili.com/player.html?' + q + '&page=1&high_quality=1&danmaku=0&autoplay=0"'
          + ' scrolling="no" frameborder="no" allowfullscreen="true"'
          + ' style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px;display:block;background:#000"></iframe></div>');
      } else {
        insert('bili: ' + id + (mv.checked ? ' #mv' : ''));
      }
      closeBili();
    }
    mask.addEventListener('click', function (e) {
      if (e.target === mask) { closeBili(); return; }
      var b = e.target.closest('[data-x]');
      if (!b) return;
      if (b.getAttribute('data-x') === 'ok') ok();
      else closeBili();
    });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); ok(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeBili(); }
    });
    inp.addEventListener('input', function () {
      var id = biliId(inp.value);
      if (id) { msg.textContent = '识别到：' + id; msg.style.color = '#16a34a'; }
      else { msg.textContent = ''; msg.style.color = ''; }
    });
  }
  window.openBiliInsert = openBili;

  /* =================== 旧工具条已在 HTML 里删除 ===================
     2026-10-30：blog/index.html 那排 .cb-tool / .cb-hint 已经去掉，动作都并进上面的 .cb-bar。
     这里再清一次，是为了兜住「浏览器还缓存着旧 HTML」的情况（否则会和新工具条叠成两排）。 */
  Array.prototype.forEach.call(TOOLS.querySelectorAll('.cb-tool, .cb-hint'), function (el) {
    el.style.display = 'none';
  });

  /* =================== 样式 =================== */
  if (!document.getElementById('cbi-css')) {
    var cs = document.createElement('style');
    cs.id = 'cbi-css';
    cs.textContent =
      /* ---- 工具条（2026-10-30 重排）----
         一条就够：左边一排动作（图标 + 文字），右边一颗蓝色「插入」。
         窄屏时左边那排自己横向滑动，不换行 —— 换行会把「插入」挤到下一行，又变回两层。 */
      '.cb-bar{display:flex;align-items:center;gap:8px;width:100%}'
    + '.cb-bar-main{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;'
    +   'overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;padding:1px 0}'
    + '.cb-bar-main::-webkit-scrollbar{display:none}'
    + '.cb-pill{flex:0 0 auto;display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;'
    +   'padding:7px 12px;border-radius:10px;border:1px solid #e5e7eb;background:#fff;color:#4b5563;'
    +   'cursor:pointer;font-family:inherit;white-space:nowrap;line-height:1;'
    +   'transition:background .2s cubic-bezier(.22,1,.36,1),border-color .2s cubic-bezier(.22,1,.36,1),'
    +   'color .2s cubic-bezier(.22,1,.36,1),transform .2s cubic-bezier(.34,1.56,.64,1),box-shadow .2s}'
    + '.cb-pill svg{opacity:.72;transition:opacity .2s}'
    + '.cb-pill:hover svg{opacity:1}'
    + '.dark .cb-pill{background:#1e1e1e;border-color:#2a2a2a;color:#cbd5e1}'
    + '.cb-pill:hover{border-color:rgba(59,130,246,.5);color:#2563eb;transform:translateY(-1px)}'
    + '.dark .cb-pill:hover{color:#60a5fa}'
    + '.cb-pill:active{transform:translateY(0) scale(.97)}'
    + '.cb-pill-main{margin-left:auto;background:#3b82f6;border-color:#3b82f6;color:#fff;box-shadow:0 2px 10px rgba(59,130,246,.24)}'
    + '.cb-pill-main:hover{background:#2563eb;border-color:#2563eb;color:#fff;box-shadow:0 5px 16px rgba(59,130,246,.34)}'
    + '.cb-pill-main.open .cb-pill-caret{transform:rotate(180deg)}'
    + '.cb-pill-caret{display:inline-flex;transition:transform .3s cubic-bezier(.22,1,.36,1)}'

    /* 面板 */
    + '.cb-panel{width:100%;display:grid;grid-template-rows:0fr;opacity:0;'
    +   'transition:grid-template-rows .34s cubic-bezier(.22,1,.36,1),opacity .26s ease}'
    + '.cb-panel.open{grid-template-rows:1fr;opacity:1}'
    + '.cb-panel-in{min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:9px;'
    +   'padding:0 15px;border-radius:14px;background:#f9fafb;border:1px solid transparent;'
    +   'transition:padding .34s cubic-bezier(.22,1,.36,1),border-color .22s}'
    + '.cb-panel.open .cb-panel-in{padding:14px 15px;border-color:#e5e7eb}'
    + '.dark .cb-panel-in{background:#161616}'
    + '.dark .cb-panel.open .cb-panel-in{border-color:#262626}'
    + '.cb-grp{display:flex;align-items:center;gap:8px;flex-wrap:wrap}'
    + '.cb-glab{font-size:10px;font-family:ui-monospace,monospace;color:#9ca3af;letter-spacing:.08em;'
    +   'flex:0 0 60px}'
    + '.cb-chips{display:flex;gap:6px;flex-wrap:wrap}'
    + '.cb-chip{font-size:12px;padding:6px 13px;border-radius:999px;border:1px solid #e5e7eb;'
    +   'background:#fff;color:#4b5563;cursor:pointer;font-family:inherit;white-space:nowrap;'
    +   'transition:background .18s cubic-bezier(.22,1,.36,1),border-color .18s cubic-bezier(.22,1,.36,1),'
    +   'color .18s cubic-bezier(.22,1,.36,1),transform .2s cubic-bezier(.34,1.56,.64,1)}'
    + '.dark .cb-chip{background:#222;border-color:#2e2e2e;color:#cbd5e1}'
    + '.cb-chip:hover{border-color:rgba(59,130,246,.5);color:#2563eb;background:rgba(59,130,246,.06)}'
    + '.dark .cb-chip:hover{color:#60a5fa;background:rgba(96,165,250,.1)}'
    + '.cb-chip:active{transform:scale(.95)}'
    + '.cb-chip-ai{color:#7c3aed;border-color:rgba(124,58,237,.32);background:rgba(124,58,237,.06)}'
    + '.cb-chip-ai:hover{color:#6d28d9;border-color:rgba(124,58,237,.6);background:rgba(124,58,237,.13)}'
    + '.dark .cb-chip-ai{color:#a78bfa;border-color:rgba(167,139,250,.32);background:rgba(167,139,250,.09)}'
    + '.dark .cb-chip-ai:hover{color:#c4b5fd;border-color:rgba(167,139,250,.6)}'

    /* 语法速查 */
    + '.syn-wrap{display:flex;flex-direction:column;gap:5px}'
    + '.syn-grp{font-size:10px;font-family:ui-monospace,monospace;color:#9ca3af;'
    +   'letter-spacing:.08em;margin:8px 0 2px}'
    + '.syn-row{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:9px;'
    +   'background:#f9fafb;transition:background .18s cubic-bezier(.22,1,.36,1)}'
    + '.dark .syn-row{background:#181818}'
    + '.syn-row:hover{background:#f1f3f5}.dark .syn-row:hover{background:#202020}'
    + '.syn-code{flex:1;min-width:0;font-size:11.5px;font-family:ui-monospace,Menlo,Consolas,monospace;'
    +   'color:#2563eb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.dark .syn-code{color:#60a5fa}'
    + '.syn-desc{font-size:11px;color:#9ca3af;flex-shrink:0}'
    + '.syn-ins{font-size:11px;padding:4px 11px;border-radius:999px;border:1px solid #e5e7eb;'
    +   'background:#fff;color:#6b7280;cursor:pointer;font-family:inherit;flex-shrink:0;'
    +   'transition:all .16s cubic-bezier(.22,1,.36,1)}'
    + '.syn-ins:hover{color:#2563eb;border-color:rgba(59,130,246,.45);background:rgba(59,130,246,.06)}'
    + '.syn-ins:active{transform:scale(.95)}'
    + '.dark .syn-ins{background:#242424;border-color:#333;color:#9ca3af}'
    + '.dark .syn-ins:hover{color:#60a5fa;border-color:rgba(96,165,250,.45)}'

    /* AI 面板 */
    + '.cb-ai-pop{display:none;width:100%;padding:12px 14px;border-radius:12px;'
    +   'background:#f9fafb;border:1px solid #e5e7eb;animation:cbiIn .3s cubic-bezier(.22,1,.36,1) both}'
    + '.dark .cb-ai-pop{background:#181818;border-color:#2a2a2a}'
    + '@keyframes cbiIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}'
    + '.cb-ai-t{font-size:11px;font-family:ui-monospace,monospace;color:#9ca3af;margin-bottom:7px}'
    + '.cb-ai-ta{display:block;width:100%;box-sizing:border-box;background:#fff;border:1px solid #e5e7eb;'
    +   'border-radius:9px;padding:9px 12px;font-size:13px;color:#111827;outline:0;resize:vertical;'
    +   'min-height:64px;font-family:inherit;transition:border-color .18s}'
    + '.dark .cb-ai-ta{background:#111;border-color:#262626;color:#e5e7eb}'
    + '.cb-ai-ta:focus{border-color:#3b82f6}'
    + '.cb-ai-row{display:flex;align-items:center;gap:8px;margin-top:9px}'
    + '.cb-ai-msg{font-size:11px;color:#9ca3af;font-family:ui-monospace,monospace}'

    /* 预览 */
    + '.cb-pv{width:100%;display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px}'
    + '.cb-pvhint{font-size:10px;font-family:ui-monospace,monospace;color:#b0b5bc}'
    + '.dark .cb-pvhint{color:#4b5563}'
    + '.cb-pvbox{width:100%;margin-top:12px;border:1px dashed #e5e7eb;border-radius:12px;padding:14px 16px;'
    +   'background:#fff;max-height:560px;overflow:auto;'
    +   'animation:cbiIn .3s cubic-bezier(.22,1,.36,1) both}'
    + '.dark .cb-pvbox{border-color:#2a2a2a;background:#151515}'
    + '@media(max-width:640px){.cb-glab{flex:1 1 100%}.cb-pill{font-size:12px;padding:9px 6px;justify-content:center}'
    /* 手机：动作排成 3 列等宽格子（七个动作 = 3 + 3 + 1 行），「插入」单独占一整行更醒目。
       以前是 flex-wrap + 「插入」钉在右上角，第二行右边空一大块，看着像没写完的表格。 */
    +   '.cb-bar{flex-direction:column;align-items:stretch;gap:8px}'
    +   '.cb-bar-main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;overflow:visible}'
    +   '.cb-bar-main>#lp-open{grid-column:1 / -1}'      /* live-inserter 追加的「动态照片」：最后单独一行 */
    +   '.cb-pill-main{margin-left:0;width:100%;justify-content:center;padding:10px 12px}'
    + '}'
    /* ---- B站插入弹窗（2026-10-30）：粘链接 / 分享文本 / BV号 / av号，可选当 MV ---- */
    + '.cbi-mask{position:fixed;inset:0;z-index:1400;display:flex;align-items:center;justify-content:center;'
    +   'padding:20px;background:rgba(0,0,0,.46);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);'
    +   'animation:cbiIn .18s ease both}'
    + '.cbi-dlg{width:min(430px,100%);box-sizing:border-box;padding:18px 18px 16px;border-radius:16px;'
    +   'background:#fff;color:#111;box-shadow:0 24px 70px -20px rgba(0,0,0,.5)}'
    + '.dark .cbi-dlg{background:#1a1a1a;color:#f2f2f7}'
    + '.cbi-dlg-h{font-size:14px;font-weight:700;margin-bottom:12px}'
    + '.cbi-dlg-in{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #e5e7eb;'
    +   'background:#fff;color:inherit;font:inherit;font-size:13px;outline:none;'
    +   'transition:border-color .2s,box-shadow .2s}'
    + '.cbi-dlg-in:focus{border-color:#3b82f6;box-shadow:0 0 0 3px rgba(59,130,246,.16)}'
    + '.dark .cbi-dlg-in{background:#141414;border-color:#2a2a2a}'
    + '.cbi-dlg-chk{display:flex;align-items:flex-start;gap:8px;margin-top:12px;font-size:12.5px;'
    +   'color:#4b5563;cursor:pointer;line-height:1.5}'
    + '.dark .cbi-dlg-chk{color:#9ca3af}'
    + '.cbi-dlg-chk em{font-style:normal;color:#9ca3af}'
    + '.dark .cbi-dlg-chk em{color:#6b7280}'
    + '.cbi-dlg-msg{margin:8px 0 0;font-size:12px;color:#ef4444;min-height:16px}'
    + '.cbi-dlg-f{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}'
    + '.cbi-dlg-f .cb-pill{padding:8px 16px}';
    document.head.appendChild(cs);
  }

  /* =================== 工具栏 =================== */
  var bar = document.createElement('div');
  bar.className = 'cb-bar';
  /* ★ 2026-10-30：这一排就是「唯一的工具条」。
     以前 index.html 里还有一排 .cb-tool（上传图片 / 画板 / 图库 / 上传影片 / 上传音频），
     被这里整排 display:none 藏掉后再另起这一排 —— 重复动作 + 隐藏功能（画板直接没入口）。
     现在把画板 / 音频补进来，HTML 里那排已经删了。 */
  bar.innerHTML =
    '<div class="cb-bar-main">'
  +   '<button type="button" class="cb-pill" id="cbi-up-img">' + I_IMG + '<span>图片</span></button>'
  +   '<button type="button" class="cb-pill" id="cbi-up-video">' + I_VIDEO + '<span>影片</span></button>'
  +   '<button type="button" class="cb-pill" id="cbi-up-audio">' + I_AUDIO + '<span>音频</span></button>'
  +   '<button type="button" class="cb-pill" id="cbi-draw">' + I_DRAW + '<span>画板</span></button>'
  +   '<button type="button" class="cb-pill" id="cbi-gallery">' + I_GALLERY + '<span>图库</span></button>'
  +   '<button type="button" class="cb-pill" id="cbi-bili">' + I_BILI + '<span>B站</span></button>'
  + '</div>'
  + '<button type="button" class="cb-pill cb-pill-main" id="cbi-more">' + I_PLUS + '<span>插入</span><span class="cb-pill-caret">' + I_CARET + '</span></button>';
  TOOLS.appendChild(bar);

  var panel = document.createElement('div');
  panel.className = 'cb-panel';
  panel.innerHTML =
    '<div class="cb-panel-in">'
  +   '<div class="cb-grp"><span class="cb-glab">上传文件</span><span class="cb-chips">'
  +     '<button type="button" class="cb-chip" data-act="up-img">图片</button>'
  +     '<button type="button" class="cb-chip" data-act="up-video">影片</button>'
  +     '<button type="button" class="cb-chip" data-act="up-video-mv">影片当MV</button>'
  +     '<button type="button" class="cb-chip" data-act="up-audio">音频</button>'
  +     '<button type="button" class="cb-chip" data-act="up-file">文档</button>'
  +   '</span></div>'
  +   '<div class="cb-grp"><span class="cb-glab">嵌入</span><span class="cb-chips">'
  +     '<button type="button" class="cb-chip" data-act="iframe">网页</button>'
  +     '<button type="button" class="cb-chip" data-act="pdf">PDF</button>'
  +     '<button type="button" class="cb-chip" data-act="bili">B 站</button>'
  +     '<button type="button" class="cb-chip" data-act="m163">网易云</button>'
  +   '</span></div>'
  +   '<div class="cb-grp"><span class="cb-glab">富文本</span><span class="cb-chips">'
  +     '<button type="button" class="cb-chip" data-act="formula">公式</button>'
  +     '<button type="button" class="cb-chip" data-act="mermaid">流程图</button>'
  +     '<button type="button" class="cb-chip" data-act="table">表格</button>'
  +     '<button type="button" class="cb-chip" data-act="inline">行内公式</button>'
  +   '</span></div>'
  +   '<div class="cb-grp"><span class="cb-glab">让 AI 写</span><span class="cb-chips">'
  +     '<button type="button" class="cb-chip cb-chip-ai" data-act="ai-formula">公式</button>'
  +     '<button type="button" class="cb-chip cb-chip-ai" data-act="ai-flow">流程图</button>'
  +   '</span></div>'
  + '</div>';
  TOOLS.appendChild(panel);

  var moreBtn = bar.querySelector('#cbi-more');
  function togglePanel(open) {
    var want = (open === undefined) ? !panel.classList.contains('open') : open;
    panel.classList.toggle('open', want);
    moreBtn.classList.toggle('open', want);
  }
  moreBtn.addEventListener('click', function (e) { e.stopPropagation(); togglePanel(); });
  document.addEventListener('click', function (e) {
    if (!panel.contains(e.target) && !moreBtn.contains(e.target)) togglePanel(false);
  });

  /* =================== 上传 =================== */
  var FIN = document.createElement('input');
  FIN.type = 'file';
  FIN.accept = '.pdf,.csv,.xlsx,.xls,.ods,.docx,.doc,.pptx,.ppt,.txt,.md,.json';
  FIN.className = 'hidden';
  document.body.appendChild(FIN);

  var UP_BTN = bar.querySelector('#cbi-up-img');
  UP_BTN.addEventListener('click', function () {
    var el = document.getElementById('compose-img-file');
    if (el) el.click();
  });

  bar.querySelector('#cbi-up-video').addEventListener('click', function () {
    window.__cbiVideoMv = false;                       /* 普通上传：别带上一次「当MV」的标志 */
    var el = document.getElementById('compose-video-file');
    if (el) el.click();
  });

  bar.querySelector('#cbi-bili').addEventListener('click', function (e) {
    e.preventDefault();
    openBili();
  });

  bar.querySelector('#cbi-gallery').addEventListener('click', function () {
    if (window.openGallery) window.openGallery('img');
  });

  /* 画板：以前这颗按钮在 HTML 里，被本文件整排藏掉 → 页面上根本没有入口。
     现在它是工具条的一员（画完自动上传并插到光标处，逻辑仍在 blog-compose.js） */
  bar.querySelector('#cbi-draw').addEventListener('click', function () {
    if (window.openComposeDrawPad) window.openComposeDrawPad();
  });

  /* 音频：直接把卡片插进正文（a: URL），文章页会渲染成迷你播放条 */
  bar.querySelector('#cbi-up-audio').addEventListener('click', function () {
    var el = document.getElementById('compose-audio-file');
    if (el) el.click();
  });

  function syntaxFor(url, name) {
    var ext = String(name || url).split('?')[0].split('.').pop().toLowerCase();
    if (ext === 'pdf') return 'pdf: ' + url;
    if (ext === 'csv' || ext === 'tsv') return 'csv: ' + url;
    if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') return 'xlsx: ' + url;
    if (/^(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/.test(ext)) return 'i: ' + url;
    if (/^(mp4|webm|mov|m4v|ogv)$/.test(ext)) return 'v: ' + url;
    if (/^(mp3|wav|m4a|aac|ogg|opus|flac)$/.test(ext)) return 'a: ' + url;
    if (/^(docx?|pptx?)$/.test(ext)) {
      return 'iframe: https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(location.origin + url);
    }
    return url;
  }

  FIN.addEventListener('change', function () {
    var f = FIN.files && FIN.files[0];
    FIN.value = '';
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) { alert('文件太大（上限 25MB）'); return; }

    var old = '文档';
    UP_BTN.textContent = '上传中…';
    UP_BTN.disabled = true;

    var fd = new FormData();
    fd.append('file', f);
    fetch('/api/upload', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        UP_BTN.disabled = false;
        UP_BTN.textContent = old;
        if (!d || !d.ok || !d.url) { alert('上传失败：' + ((d && d.error) || '未知错误')); return; }
        insert(syntaxFor(d.url, f.name));
        togglePanel(false);
      })
      .catch(function (e) {
        UP_BTN.disabled = false; UP_BTN.textContent = old;
        alert('上传失败：' + (e && e.message));
      });
  });

  /* =================== AI =================== */
  var AI_POP = document.createElement('div');
  AI_POP.className = 'cb-ai-pop';
  AI_POP.innerHTML =
    '<div class="cb-ai-t">用一句话描述</div>'
  + '<textarea class="cb-ai-ta" rows="3"></textarea>'
  + '<div class="cb-ai-row">'
  +   '<button type="button" class="cb-chip cb-chip-ai" id="cbi-ai-go">生成并插入</button>'
  +   '<button type="button" class="syn-ins" id="cbi-ai-x">取消</button>'
  +   '<span class="cb-ai-msg" id="cbi-ai-msg"></span>'
  + '</div>';
  TOOLS.appendChild(AI_POP);

  var aiKind = 'formula';
  function setAiMsg(t) { document.getElementById('cbi-ai-msg').textContent = t || ''; }
  AI_POP.querySelector('#cbi-ai-x').addEventListener('click', function () {
    AI_POP.style.display = 'none';
  });

  function aiAsk(kind) {
    aiKind = kind;
    togglePanel(false);
    AI_POP.style.display = 'block';
    var ta = AI_POP.querySelector('.cb-ai-ta');
    ta.value = '';
    ta.placeholder = kind === 'formula'
      ? '例：二次方程求根公式 / 等比数列求和 / 矩阵乘法'
      : '例：用户登录流程 / 订单状态流转 / 部署流程';
    setAiMsg('');
    ta.focus();
  }

  document.getElementById('cbi-ai-go').addEventListener('click', function () {
    var ta = AI_POP.querySelector('.cb-ai-ta');
    var desc = (ta.value || '').trim();
    var go = this;
    if (!desc) { setAiMsg('先写一句描述'); return; }
    setAiMsg('生成中…（可能要几秒）');
    go.disabled = true;

    var SYS = aiKind === 'formula'
      ? '你是 LaTeX 助手。把用户的描述转成 LaTeX 公式。只输出公式本身，不要 $ 或 $$ 包裹，不要任何解释。'
      : '你是 Mermaid 助手。把用户的描述转成 Mermaid flowchart 语法。必须只输出一行，语句之间用分号分隔，不要换行，不要 ``` 包裹，不要任何解释。';

    fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'system', content: SYS }, { role: 'user', content: desc }], stream: false })
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        go.disabled = false;
        if (d && d.needLogin) { setAiMsg('需要先登录'); return; }
        if (!d || !d.ok || !d.text) { setAiMsg('失败：' + ((d && d.error) || '没拿到内容')); return; }
        var out = String(d.text).trim()
          .replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '')
          .replace(/^\$\$?/, '').replace(/\$\$?$/, '')
          .replace(/\s*\n\s*/g, ' ').replace(/;\s*$/, '').trim();
        insert((aiKind === 'formula' ? '公式: ' : 'mermaid: ') + out);
        setAiMsg('已插入 ✓');
        setTimeout(function () { AI_POP.style.display = 'none'; }, 900);
      })
      .catch(function () { go.disabled = false; setAiMsg('网络错误'); });
  });

  /* =================== 面板动作 =================== */
  panel.addEventListener('click', function (e) {
    var b = e.target.closest('.cb-chip');
    if (!b) return;
    var act = b.getAttribute('data-act');
    togglePanel(false);

    if (act === 'up-img')   { var e1 = document.getElementById('compose-img-file');   if (e1) e1.click(); return; }
    if (act === 'up-video') { var e2 = document.getElementById('compose-video-file'); if (e2) { window.__cbiVideoMv = false; e2.click(); } return; }
    if (act === 'up-video-mv') {                       /* 上传的影片直接当 MV（插入时带 #mv） */
      var e2m = document.getElementById('compose-video-file');
      if (e2m) { window.__cbiVideoMv = true; e2m.click(); }
      return;
    }
    if (act === 'up-audio') { var e3 = document.getElementById('compose-audio-file'); if (e3) e3.click(); return; }
    if (act === 'up-file')  { FIN.click(); return; }

    if (act === 'iframe')   return insert('iframe: https://');
    if (act === 'pdf')      return insert('pdf: /assets/');
    if (act === 'bili')     return openBili();          /* 弹窗：粘链接 → 自动认 BV → 可选当 MV */
    if (act === 'm163') {
      var v = window.prompt('粘贴网易云的分享链接 / 数字 ID / 官方嵌入代码：\n（歌单、专辑、电台的链接也能认）', '');
      if (v === null) return;
      var line = m163Line(v);
      if (line) insert(line);
      return;
    }
    if (act === 'formula')  return insert('公式: ');
    if (act === 'inline')   return insert('$ $');
    if (act === 'mermaid')  return insert('mermaid: graph TD; A[开始] --> B{判断}; B -->|是| C[结束]; B -->|否| A');
    if (act === 'table')    { if (window.openGallery) window.openGallery('doc'); return; }

    if (act === 'ai-formula') return aiAsk('formula');
    if (act === 'ai-flow')    return aiAsk('flow');
  });

  /* =================== 语法速查 =================== */
  var SYNTAX = [
    { g: '行内' },
    { c: '$E = mc^2$',                    d: '行内公式',   i: '$E = mc^2$' },
    { c: '**粗体**  *斜体*  `代码`',       d: '文字样式' },
    { c: '[文字](https://…)',             d: '链接' },
    { g: '引用 / 自动标蓝' },
    { c: '[[初音ミク]]',                  d: '站内引用：文章 → 事件 → 用户', i: '[[' },
    { c: '[[文章:初音ミク]] / [[41]]',     d: '指定引用文章（标题或编号）',  i: '[[文章:' },
    { c: '[[事件:立冬]]',                 d: '跳到首页对应纪念日',          i: '[[事件:' },
    { c: '@zhaosotsu',                   d: '用户主页',                   i: '@' },
    { c: 'av10088 / BV1xx411c7mD',       d: 'B 站视频（自动标蓝）' },
    { g: '块级 · 各占一行' },
    { c: '# 标题',      d: '一级标题', i: '# ' },
    { c: '## 标题',     d: '二级标题', i: '## ' },
    { c: '> 引用',      d: '引用块',   i: '> ' },
    { c: '- 列表项',    d: '无序列表', i: '- ' },
    { g: '媒体' },
    { c: 'i: https://…jpg',   d: '图片（旧写法 图:）',      i: 'i: ' },
    { c: 'a: https://…mp3',   d: '音频（旧写法 音乐:）',    i: 'a: ' },
    { c: 'v: https://…mp4',   d: '视频（旧写法 视频:）',    i: 'v: ' },
    { c: 'v: https://…mp4 #mv', d: '视频当歌曲 MV（KTV 背景）', i: 'v: ' },
    { c: 'l: 图片URL | 视频URL', d: '实况照片（旧写法 live:）', i: 'l: 图片URL | 视频URL' },
    { c: 's: 图1 | 图2 | 图3',  d: '堆叠相册（成员可写 图~视频）', i: 's: 图片URL | 图片URL' },
    { c: 'bili: BV1xx411c7mD', d: 'B站播放器（正文独立）', i: 'bili: ' },
    { c: 'bili: BV1xx411c7mD #mv', d: 'B站视频当歌曲 MV', i: 'bili: ' },
    { g: '嵌入' },
    { c: '网易云: 186016',        d: '网易云单曲', i: '网易云: ' },
    { c: '网易云: 歌单:24381616', d: '歌单 / 专辑 / 电台', i: '网易云: 歌单:' },
    { c: 'iframe: https://…',        d: '任意网页',   i: 'iframe: https://' },
    { c: 'iframe: https://… | 4/3',  d: '自定义比例', i: 'iframe: https://' },
    { c: 'pdf: https://…pdf',        d: 'PDF 阅读器', i: 'pdf: ' },
    { g: '富文本' },
    { c: '公式: \\frac{a}{b}',           d: '块公式',      i: '公式: ' },
    { c: 'mermaid: graph TD; A-->B',   d: '流程图',      i: 'mermaid: graph TD; A[开始] --> B[结束]' },
    { c: 'csv: /assets/data/x.csv',    d: 'CSV 表格',    i: 'csv: ' },
    { c: 'xlsx: /assets/data/x.xlsx',  d: 'Excel 表格',  i: 'xlsx: ' }
  ];
  var rows = '';
  SYNTAX.forEach(function (s) {
    if (s.g) { rows += '<div class="syn-grp">' + s.g + '</div>'; return; }
    rows += '<div class="syn-row">'
          + '<code class="syn-code">' + esc(s.c) + '</code>'
          + '<span class="syn-desc">' + esc(s.d) + '</span>'
          + '<button type="button" class="syn-ins" data-ins="' + escAttr(s.i || s.c) + '">插入</button>'
          + '</div>';
  });

  var synBox = document.createElement('div');
  synBox.className = 'cb-more';
  synBox.id = 'cb-syntax';
  synBox.innerHTML =
    '<button type="button" class="cb-morebtn">语法速查 / Syntax</button>'
  + '<div class="cb-morebody"><div class="cb-moreinner syn-wrap">' + rows + '</div></div>';

  /* ★ 2026-11-13：文章信息已经移到写作台右侧，语法速查 / 预览要留在正文这一栏。
     老页面没有 .wr-main 时仍然退回原来的「插在最后一个 .cb-more 后面」。 */
  var synHost = document.querySelector('.wr-main') || BOX;
  var synAnchor = synHost.querySelector('#compose-err');
  if (synAnchor && synAnchor.parentNode === synHost) synHost.insertBefore(synBox, synAnchor);
  else synHost.appendChild(synBox);

  synBox.querySelector('.cb-morebtn').addEventListener('click', function () { synBox.classList.toggle('open'); });
  synBox.addEventListener('click', function (e) {
    var b = e.target.closest('.syn-ins');
    if (b) { insert(b.getAttribute('data-ins')); e.preventDefault(); }
  });

  /* =================== 预览 =================== */
  var pvBar = document.createElement('div');
  pvBar.className = 'cb-pv';
  pvBar.innerHTML = '<button type="button" class="cb-pill" id="cbi-pv">预览</button>'
                  + '<span class="cb-pvhint">用文章页那套渲染跑一遍 · 公式 / 流程图 / 表格 / 嵌入</span>';
  synBox.parentNode.insertBefore(pvBar, synBox.nextSibling);

  var pvBox = null;
  function ensurePvBox() {
    if (!pvBox) {
      pvBox = document.createElement('div');
      pvBox.className = 'cb-pvbox article';
      pvBar.parentNode.insertBefore(pvBox, pvBar.nextSibling);
    }
    pvBox.style.display = 'block';
    return pvBox;
  }

  document.getElementById('cbi-pv').addEventListener('click', function () {
    /* 写作台的全屏预览（文本 / 富文本 / 百科三种模式统一走它） */
    if (typeof window.wrPreview === 'function') { window.wrPreview(); return; }
    /* ★ 百科模式：正文在 #wiki-source（隐藏的 #compose-content 是空的）。
       这里按 wikitext 渲染一遍完整版式，不然点预览只会看到一片空白。 */
    if (window.WikiEditor && window.WikiEditor.isActive && window.WikiEditor.isActive()) {
      var pvb = ensurePvBox();
      pvb.innerHTML = '<div class="wiki-preview-empty">正在渲染百科正文…</div>';
      import('/assets/js/wiki-parser.js').then(function (m) {
        var ta = document.getElementById('wiki-source');
        var d = m.renderWiki(ta ? ta.value : '', { slug: '', title: '' });
        pvb.innerHTML = '<div class="wiki-page">'
          + (d.infobox ? '<div class="wiki-preview-infobox">' + d.infobox + '</div>' : '')
          + '<div class="wiki-body article">' + d.html + '</div></div>';
        pvb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }).catch(function (e) {
        pvb.textContent = '预览出错：' + (e && e.message ? e.message : e);
      });
      return;
    }
    var html = '';
    if (richtext()) {
      var box = document.querySelector('#editor-container .w-e-text');
      html = box ? box.innerHTML : '';
    } else {
      var ta = document.getElementById('compose-content');
      /* ★ 2026-11-13：以前这里只是逐行套 <p>，markdown 语法在预览里全成裸文本。
         改成走发帖同一套 markdownToHtml，标题 / 列表 / 表格 / 图片 / 网易云都和正文一致。 */
      html = (typeof window.markdownToHtml === 'function')
        ? window.markdownToHtml(ta ? ta.value : '')
        : (ta ? ta.value : '').split('\n').map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('');
    }
    ensurePvBox();
    pvBox.innerHTML = html;

    var old = document.getElementById('rich-live');
    if (old) old.remove();
    var s = document.createElement('script');
    s.id = 'rich-live';
    s.src = '/assets/js/article-rich.js?t=' + Date.now();
    document.head.appendChild(s);

    pvBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  var trig = document.getElementById('compose-trigger');
  if (trig) trig.addEventListener('click', function () { if (pvBox) pvBox.style.display = 'none'; });
})();
