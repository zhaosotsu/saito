/* ===== live-inserter.js —— 动态照片插入面板 ===== */
(function () {
  'use strict';

  console.log('[live-inserter] 脚本已加载');

  /* ---------- 找正文输入框 ---------- */
  function findTA() {
    var t = document.getElementById('compose-content')
         || document.getElementById('c-body')
         || document.querySelector('#compose-box textarea');
    if (t) return t;
    var ts = document.querySelectorAll('textarea'), best = null, max = 0;
    for (var i = 0; i < ts.length; i++) {
      var a = (ts[i].offsetWidth || 0) * (ts[i].offsetHeight || 0);
      if (a > max) { max = a; best = ts[i]; }
    }
    return max > 0 ? best : null;
  }
  var TA = findTA();
  if (!TA) { console.warn('[live-inserter] ✗ 找不到正文框，退出'); return; }
  console.log('[live-inserter] ✓ 正文框 =', TA.id || '(无 id)');

  /* ---------- 样式 ---------- */
  if (!document.getElementById('lpins-css')) {
    var st = document.createElement('style');
    st.id = 'lpins-css';
    st.textContent =
      /* 菜单里的按钮 */
      '#lp-open{transition:background .16s,border-color .16s,transform .12s}'
    + '#lp-open:active{transform:scale(.96)}'

      /* 遮罩：淡入淡出 */
    + '#lp-mask{position:fixed;inset:0;z-index:400;display:none;align-items:center;'
    + 'justify-content:center;padding:16px;background:rgba(0,0,0,.5);'
    + 'backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);'
    + 'opacity:0;transition:opacity .2s ease}'
    + '#lp-mask.show{opacity:1}'

      /* 面板：上浮 + 缩放 */
    + '#lp-box{width:100%;max-width:480px;background:#fff;border-radius:16px;'
    + 'box-shadow:0 24px 60px rgba(0,0,0,.32);'
    + 'max-height:calc(100vh - 32px);overflow-y:auto;'
    + 'font-size:13px;color:#111827;'
    + 'transform:translateY(10px) scale(.97);opacity:0;'
    + 'transition:transform .24s cubic-bezier(.34,1.3,.64,1),opacity .2s ease}'
    + '#lp-mask.show #lp-box{transform:none;opacity:1}'
    + '.dark #lp-box{background:#1c1c1c;color:#e5e7eb}'

    + '#lp-box h3{margin:0;padding:15px 20px;font-size:14px;font-weight:600;'
    + 'border-bottom:1px solid #f3f4f6;display:flex;align-items:center;gap:8px}'
    + '.dark #lp-box h3{border-color:#2a2a2a}'
    + '#lp-box h3 em{font-style:normal;font-size:11px;color:#9ca3af;font-weight:400}'

    + '#lp-body{padding:16px 20px;display:flex;flex-direction:column;gap:16px}'
    + '.lp-field label{display:block;font-size:11px;color:#6b7280;margin-bottom:6px;'
    + 'letter-spacing:.02em}'
    + '.lp-row{display:flex;gap:8px}'
    + '.lp-row input{flex:1;min-width:0;height:36px;padding:0 11px;border-radius:9px;'
    + 'border:1px solid #e5e7eb;background:#fff;color:#111827;font-size:12px;'
    + 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;outline:none;'
    + 'transition:border-color .16s,box-shadow .16s}'
    + '.lp-row input:focus{border-color:#3b82f6;box-shadow:0 0 0 3px rgba(59,130,246,.16)}'
    + '.dark .lp-row input{background:#141414;border-color:#2a2a2a;color:#e5e7eb}'
    + '.lp-pick{flex-shrink:0;height:36px;padding:0 13px;border-radius:9px;font-size:12px;'
    + 'border:1px solid #e5e7eb;background:#fff;color:#374151;cursor:pointer;'
    + 'transition:background .16s,border-color .16s,transform .12s;white-space:nowrap}'
    + '.lp-pick:hover{background:#f9fafb;border-color:#d1d5db}'
    + '.lp-pick:active{transform:scale(.96)}'
    + '.dark .lp-pick{background:#1c1c1c;border-color:#2a2a2a;color:#d1d5db}'
    + '.dark .lp-pick:hover{background:#242424}'

    + '#lp-prev{margin-top:10px;display:none}'
    + '#lp-prev img{width:100%;max-height:180px;object-fit:contain;border-radius:10px;'
    + 'display:block;background:#f3f4f6}'
    + '.dark #lp-prev img{background:#242424}'

    + '#lp-err{font-size:11.5px;color:#ef4444;min-height:16px}'
    + '#lp-tip{font-size:11px;color:#9ca3af;line-height:1.65}'
    + '#lp-tip b{color:#6b7280;font-family:ui-monospace,monospace;font-size:10.5px}'

    + '#lp-foot{padding:13px 20px;border-top:1px solid #f3f4f6;display:flex;'
    + 'align-items:center;gap:8px}'
    + '.dark #lp-foot{border-color:#2a2a2a}'
    + '#lp-foot button{height:33px;padding:0 15px;border-radius:9px;font-size:12.5px;'
    + 'border:1px solid #e5e7eb;background:#fff;color:#374151;cursor:pointer;'
    + 'transition:background .16s,border-color .16s,transform .12s}'
    + '#lp-foot button:active{transform:scale(.96)}'
    + '.dark #lp-foot button{background:#1c1c1c;border-color:#2a2a2a;color:#d1d5db}'
    + '#lp-ok{border-color:#3b82f6!important;background:#3b82f6!important;color:#fff!important}'
    + '#lp-ok:hover{background:#2563eb!important;border-color:#2563eb!important}'
    + '#lp-spacer{flex:1}'

      /* 手机动态照片 / 实况照片上传 */
    + '#lp-up{flex:1}'
    + '#lp-up-img,#lp-up-vid{padding:0 11px}'          /* 单栏上传按钮，窄屏也不挤 */
    + '.lp-row input{min-width:56px}'
    + '#lp-up-note{margin-top:8px;font-size:11px;color:#9ca3af;line-height:1.7}'
    + '#lp-up-note b{color:#6b7280;font-weight:600}'
    + '#lp-up-sep{height:1px;background:#f3f4f6;margin:2px 0}'
    + '.dark #lp-up-sep{background:#2a2a2a}';
    document.head.appendChild(st);
  }

  /* ---------- 挂菜单项 ---------- */
  function mount() {
    if (document.getElementById('lp-open')) return true;
    /* ★ 2026-10-30：发帖工具条重排后「B站」按钮里多了图标（有子节点），
       按纯文本找会落到里面的 span 上 —— 先按 id 找 blog-insert.js 渲染的 #cbi-bili，
       找不到再退回原来的文本匹配（兼容旧版页面）。 */
    var anchor = document.getElementById('cbi-bili');
    if (!anchor) {
      var all = document.querySelectorAll('button, a, span, div');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.children.length) continue;
        var t = (el.textContent || '').replace(/\s+/g, '');
        if (t === 'B站' || t === 'B 站') { anchor = el; break; }
      }
    }
    if (!anchor) return false;

    var b = document.createElement(anchor.tagName === 'BUTTON' ? 'button' : 'div');
    b.id = 'lp-open';
    b.className = anchor.className;
    b.textContent = '动态照片';
    b.style.marginLeft = '6px';
    b.style.cursor = 'pointer';
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      /* 收起「+ 插入」面板（老代码找的 insert-menu 不存在，这里补上新版类名） */
      var menu = document.getElementById('insert-menu');
      if (menu) menu.classList.add('hidden');
      var cbp = document.querySelector('.cb-panel');
      if (cbp) cbp.classList.remove('open');
      var more = document.getElementById('cbi-more');
      if (more) more.classList.remove('open');
      open();
    });
    anchor.parentNode.appendChild(b);
    console.log('[live-inserter] 「动态照片」已加入「嵌入」行');
    return true;
  }

  /* ---------- 面板 ---------- */
  var MASK = null, IMG = null, VID = null, ERR = null, PREV = null, ICON = null;

  function build() {
    if (MASK) return;
    MASK = document.createElement('div');
    MASK.id = 'lp-mask';
    MASK.innerHTML =
      '<div id="lp-box">'
    +   '<h3>动态照片 <em>Live Photo</em></h3>'
    +   '<div id="lp-body">'
    +     '<div class="lp-field">'
    +       '<label>手机动态照片 / 实况照片</label>'
    +       '<div class="lp-row">'
    +         '<button type="button" class="lp-pick" id="lp-up">选文件 → 自动拆分并上传</button>'
    +       '</div>'
    +       '<div id="lp-up-note">'
    +         '<b>小米 / 谷歌 / 三星动态照片</b>：选那一张 JPEG，自动切出图片和内嵌视频。<br>'
    +         '<b>iPhone 实况照片</b>：一次选中 <b>.JPG + .MOV</b>（或 .HEIC + .MOV）两个文件，按文件名配对。<br>'
    +         '<b>HEIC 单文件</b>浏览器显示不了，请先在相册里导出成 JPEG。<br>'
    +         '<b>图 + 视频分开传</b>：直接点下面「图片」「视频」栏的<b>上传</b>，各选一个文件即可，不用先传到图库。'
    +       '</div>'
    +     '</div>'
    +     '<div id="lp-up-sep"></div>'
    +     '<div class="lp-field">'
    +       '<label>图片</label>'
    +       '<div class="lp-row">'
    +         '<input id="lp-img" type="text" placeholder="上传 / 图库选，或粘贴 URL">'
    +         '<button type="button" class="lp-pick" id="lp-up-img">上传</button>'
    +         '<button type="button" class="lp-pick" id="lp-pick-img">从图库选</button>'
    +       '</div>'
    +       '<div id="lp-prev"><img id="lp-prev-img" alt=""></div>'
    +     '</div>'
    +     '<div class="lp-field">'
    +       '<label>视频</label>'
    +       '<div class="lp-row">'
    +         '<input id="lp-vid" type="text" placeholder="上传 / 图库选，或粘贴 URL">'
    +         '<button type="button" class="lp-pick" id="lp-up-vid">上传</button>'
    +         '<button type="button" class="lp-pick" id="lp-pick-vid">从图库选</button>'
    +       '</div>'
    +     '</div>'
    +     '<div id="lp-err"></div>'
    +     '<div id="lp-tip">插入后会写成一行：<br><b>l: 图片URL | 视频URL</b>（旧写法 live: 也认）</div>'
    +   '</div>'
    +   '<div id="lp-foot">'
    +     '<button type="button" id="lp-scan">重新扫描</button>'
    +     '<div id="lp-spacer"></div>'
    +     '<button type="button" id="lp-cancel">取消</button>'
    +     '<button type="button" id="lp-ok">插入</button>'
    +   '</div>'
    + '</div>';
    document.body.appendChild(MASK);

    IMG  = MASK.querySelector('#lp-img');
    VID  = MASK.querySelector('#lp-vid');
    ERR  = MASK.querySelector('#lp-err');
    PREV = MASK.querySelector('#lp-prev');

    MASK.querySelector('#lp-up').addEventListener('click', function () { setErr(''); upInput().click(); });
    MASK.querySelector('#lp-up-img').addEventListener('click', function () { setErr(''); singleInput('img').click(); });
    MASK.querySelector('#lp-up-vid').addEventListener('click', function () { setErr(''); singleInput('vid').click(); });
    MASK.querySelector('#lp-pick-img').addEventListener('click', function () { pick('img'); });
    MASK.querySelector('#lp-pick-vid').addEventListener('click', function () { pick('vid'); });
    MASK.querySelector('#lp-cancel').addEventListener('click', close);
    MASK.querySelector('#lp-ok').addEventListener('click', doInsert);
    MASK.querySelector('#lp-scan').addEventListener('click', function () {
      var r = scan();
      setErr(r.img || r.vid ? '' : '编辑器里没找到 URL');
    });
    MASK.addEventListener('click', function (e) { if (e.target === MASK) close(); });

    IMG.addEventListener('input', preview);
    IMG.addEventListener('change', preview);
    IMG.addEventListener('blur', preview);
  }

  document.addEventListener('keydown', function (e) {
    if (MASK && MASK.classList.contains('show') && e.key === 'Escape') close();
  });

  function preview() {
    var u = IMG.value.trim();
    if (/^https?:\/\//i.test(u)) {
      PREV.querySelector('img').src = u;
      PREV.style.display = 'block';
    } else PREV.style.display = 'none';
  }

  function setErr(t, ok) { ERR.textContent = t || ''; ERR.style.color = ok ? '#16a34a' : ''; }

  function open() {
    build();
    setErr('');
    var r = scan();
    if (!r.img && !r.vid) setErr('可以从图库选，或手动粘贴 URL');
    MASK.style.display = 'flex';
    requestAnimationFrame(function () { MASK.classList.add('show'); });
    setTimeout(function () { (r.img ? VID : IMG).focus(); }, 260);
  }

  function close() {
    if (!MASK) return;
    MASK.classList.remove('show');
    setTimeout(function () { MASK.style.display = 'none'; }, 220);
  }

  /* ---------- 从格子里取 URL（三层兜底） ---------- */
  var LP_CDN = 'https://cdn.jsdelivr.net/gh/OWNER/MEDIA_REPO@main/';  /* ← 换成你自己的媒体仓库 */

  function lpCdnBase() {
    /* 先看页面上任何一张成功加载的图，取它的目录 */
    var im = document.querySelector('#gallery-grid .gm-item img');
    if (im) {
      var s = im.getAttribute('src') || '';
      var i = s.lastIndexOf('/');
      if (i > 0) return s.slice(0, i + 1);
    }
    return LP_CDN;
  }

  function urlFromTile(tile) {
    /* ① data-url 属性（如果图库写了） */
    var u = tile.getAttribute('data-url') || (tile.dataset && tile.dataset.url) || '';
    if (u) return u;

    /* ② img / video 的 src */
    var el = tile.querySelector('img, video');
    if (el) {
      var s = el.getAttribute('src') || el.currentSrc || '';
      if (s) return s.split('#')[0];
    }

    /* ③ 用文件名拼 —— 别名元素的 title 里存着原始文件名 */
    var al = tile.querySelector('.gm-alias');
    if (!al) return '';
    var name = (al.getAttribute('title') || '')
      .replace(/\s*（双击改名）\s*$/, '')
      .trim();
    if (!name || name === '双击改名') name = (al.textContent || '').trim();
    if (!name || name === '双击改名') return '';
    return lpCdnBase() + name;
  }
  
  /* ---------- 从图库挑 ---------- */
  function pick(kind) {
    window.__lpPick = kind;
    close();                                     /* 面板淡出，让图库可见 */
    setTimeout(function () {
      if (typeof window.openGallery === 'function') window.openGallery('all');
      /* 图库打开后切到对应标签 */
      setTimeout(function () {
        var b = document.querySelector('.gm-tabs .gm-tab[data-type="' +
                (kind === 'img' ? 'image' : 'video') + '"]');
        if (b) b.click();
      }, 120);
    }, 200);
  }

  /* 抢在图库自己的点击逻辑之前，把选中项截下来 */
  document.addEventListener('click', function (e) {
    if (!window.__lpPick) return;
    var tile = e.target && e.target.closest && e.target.closest('#gallery-grid .gm-item');
    if (!tile) return;

    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();

    var url = urlFromTile(tile);
    if (!url) { console.log('[live-inserter] 这个格子读不到 URL', tile); return; }
    console.log('[live-inserter] 取到 URL:', url);

    var kind = window.__lpPick;
    window.__lpPick = null;

    if (kind === 'img') { IMG.value = url; preview(); }
    else                { VID.value = url; }

    if (typeof window.closeGallery === 'function') window.closeGallery();
    setTimeout(function () {
      MASK.style.display = 'flex';
      requestAnimationFrame(function () { MASK.classList.add('show'); });
      setErr('');
    }, 180);
  }, true);

  /* ================= 手机动态照片 / 实况照片：拆分 + 上传 ================= */

  var UP_MAX = 8 * 1024 * 1024;                       /* 与 /api/upload 的上限一致 */
  var IMG_EXT = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp', 'heic', 'heif'];
  var VID_EXT = ['mp4', 'mov', 'm4v', 'webm'];
  var UPINPUT = null;

  function upInput() {
    if (UPINPUT) return UPINPUT;
    UPINPUT = document.createElement('input');
    UPINPUT.type = 'file';
    UPINPUT.accept = 'image/*,video/*';
    UPINPUT.multiple = true;
    UPINPUT.style.display = 'none';
    UPINPUT.addEventListener('change', function () {
      var fs = Array.prototype.slice.call(UPINPUT.files || []);
      UPINPUT.value = '';
      if (fs.length) handleFiles(fs);
    });
    document.body.appendChild(UPINPUT);
    return UPINPUT;
  }

  /* ===== 单栏上传：只传「图片」或「视频」里的一个文件，填进对应输入框 =====
     和上面的 handleFiles 不同 —— 这里不拆分、不配对、也不自动插入正文，
     用户传完自己点「插入」。这样就不用先把文件预传到图库再回来选。 */
  var SINGLE = {};

  function singleInput(kind) {
    if (SINGLE[kind]) return SINGLE[kind];

    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = kind === 'img'
      ? 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp'
      : 'video/mp4,video/quicktime,video/webm';
    inp.style.display = 'none';
    inp.addEventListener('change', function () {
      var f = (inp.files || [])[0];
      inp.value = '';                       /* 允许重复选同一个文件 */
      if (!f) return;
      singleUpload(kind, f);
    });
    document.body.appendChild(inp);
    SINGLE[kind] = inp;
    return inp;
  }

  function singleUpload(kind, file) {
    var label = kind === 'img' ? '图片' : '视频';
    var ext = extOf(file.name);

    if (kind === 'img') {
      if (IMG_EXT.indexOf(ext) < 0) return setErr('不是图片文件：.' + (ext || '?'));
      if (/^hei[cf]$/.test(ext)) return setErr('HEIC 浏览器显示不了，请先在相册里导出成 JPEG');
    } else {
      if (VID_EXT.indexOf(ext) < 0) return setErr('不是视频文件：.' + (ext || '?'));
    }

    if (file.size > UP_MAX) {
      return setErr(label + ' ' + mbOf(file.size) + '，超过 8MB 上限，请先压缩' +
                    (kind === 'vid' ? '（相册里的「压成小视频」）' : ''));
    }

    setErr(label + '上传中… ' + mbOf(file.size));
    var btn = document.getElementById(kind === 'img' ? 'lp-up-img' : 'lp-up-vid');
    if (btn) btn.disabled = true;                 /* 传到一半别重复点，免得白占上传次数 */
    uploadOne(file, file.name)
      .then(function (u) {
        if (kind === 'img') { IMG.value = u; preview(); }
        else                { VID.value = u; }
        setErr(label + '已上传，点「插入」写进正文', true);
      })
      .catch(function (e) {
        setErr(label + '上传失败：' + ((e && e.message) || '请稍后再试'));
      })
      .then(function () { if (btn) btn.disabled = false; });
  }

  function extOf(n)  { return (String(n || '').split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function baseOf(n) { return String(n || '').replace(/\.[^.]*$/, '').trim().toLowerCase(); }
  function mbOf(n)   { return (n / 1048576).toFixed(1) + 'MB'; }

  function readBuf(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result); };
      fr.onerror = function () { rej(new Error('读文件失败')); };
      fr.readAsArrayBuffer(file);
    });
  }

  /* 按 latin1 把字节拼成字符串（不能用 TextDecoder，二进制段会破坏索引） */
  function latin1(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return s;
  }

  /* 从一段文本里抠出 XMP */
  function xmpOf(s) {
    var i = s.lastIndexOf('http://ns.adobe.com/xap/1.0/');
    if (i < 0) i = s.lastIndexOf('<x:xmpmeta');
    if (i < 0) return '';
    var j = s.indexOf('</x:xmpmeta>', i);
    return j > i ? s.slice(i, j + 12) : s.slice(i, i + 65536);
  }

  function attrOf(tag, name) {
    var m = tag.match(new RegExp(name + '\\s*=\\s*"([^"]*)"', 'i'))
         || tag.match(new RegExp(name + "\\s*=\\s*'([^']*)'", 'i'));
    return m ? m[1] : '';
  }

  /* 是不是动态照片：XMP 里有 MotionPhoto / MicroVideo / Container:Directory 标记 */
  function isMotionXmp(xmp) {
    return /(?:[\w-]+:)?MotionPhoto\s*=\s*["']?1/i.test(xmp)
        || /(?:[\w-]+:)?MicroVideo\s*=\s*["']?1/i.test(xmp)
        || /Container:Directory/i.test(xmp);
  }

  /* 视频在文件里的位置：先按 MP4 的 ftyp box 定位（最准），XMP 里的 offset 兜底 */
  function embeddedVideoRange(bytes, size) {
    var zones = [bytes.subarray(0, Math.min(size, 262144))];
    if (size > 262144) zones.push(bytes.subarray(size - Math.min(size, 262144)));

    var xmps = [];
    for (var z = 0; z < zones.length; z++) {
      var x = xmpOf(latin1(zones[z]));
      if (x) xmps.push(x);
    }
    var motion = false;
    for (var k = 0; k < xmps.length; k++) {
      if (isMotionXmp(xmps[k])) { motion = true; break; }
    }
    if (!motion) return null;                  /* 普通照片，别乱切 */

    var byFtyp = rangeByFtyp(bytes, size);
    if (byFtyp) return byFtyp;
    for (var k2 = 0; k2 < xmps.length; k2++) {
      var r = rangeFromXmp(xmps[k2], size);
      if (r) return r;
    }
    return null;
  }

  function rangeFromXmp(xmp, size) {
    /* ① 新版：Container:Directory 逐项列出（小米 / 谷歌 / 三星都用这套） */
    var items = xmp.match(/<Container:Item\b[^>]*>/gi) || [];
    if (items.length) {
      var off = 0, vLen = -1, vPad = 0, vOff = -1;
      for (var i = 0; i < items.length; i++) {
        var mime = attrOf(items[i], 'Item:Mime');
        var len  = parseInt(attrOf(items[i], 'Item:Length'), 10) || 0;
        var pad  = parseInt(attrOf(items[i], 'Item:Padding'), 10) || 0;
        var sem  = attrOf(items[i], 'Item:Semantic');
        if (/^video\//i.test(mime) || /MotionPhoto/i.test(sem)) {
          if (vLen < 0) { vLen = len; vPad = pad; vOff = off; }
        }
        off += len + pad;
      }
      if (vLen > 0) {
        if (vOff > 0 && vOff + vLen <= size + 8) return { start: vOff, length: vLen };
        var at = size - vLen - vPad;      /* 视频总在文件尾部，末尾对齐兜底 */
        if (at > 0 && at + vLen <= size + 8) return { start: at, length: vLen };
      }
    }
    /* ② 旧版：MicroVideoOffset 本身就是视频长度 */
    var mm = xmp.match(/(?:[\w-]+:)?MicroVideoOffset\s*=\s*["']?(\d+)/i);
    if (mm) {
      var len2 = parseInt(mm[1], 10);
      if (len2 > 0 && size - len2 > 0) return { start: size - len2, length: len2 };
    }
    return null;
  }

  /* MP4 的 ftyp box 位置：动态照片里最可靠的切点（绕开各家的 padding 差异） */
  function rangeByFtyp(bytes, size) {
    for (var i = size - 8; i >= 4; i--) {
      if (bytes[i] === 0x66 && bytes[i + 1] === 0x74 && bytes[i + 2] === 0x79 && bytes[i + 3] === 0x70) {
        var st = i - 4;
        if (st <= 1024) return null;      /* 文件开头那个 ftyp 是图片自己的 */
        var bl = bytes[st] * 16777216 + bytes[st + 1] * 65536 + bytes[st + 2] * 256 + bytes[st + 3];
        if (bl >= 8 && bl <= size - st) return { start: st, length: size - st };
      }
    }
    return null;
  }

  /* ===== 上传 / 入口 ===== */

  function uploadOne(blob, name) {
    var fd = new FormData();
    fd.append('file', blob, name || 'live.bin');
    return fetch('/api/upload', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) throw new Error((d && d.error) || '上传失败');
        return d.url;
      });
  }

  function uploadPair(imgBlob, imgName, vidBlob, vidName, note) {
    if (imgBlob.size > UP_MAX) return setErr('图片部分 ' + mbOf(imgBlob.size) + '，超过 8MB 上限，请先压缩');
    if (vidBlob.size > UP_MAX) return setErr('视频部分 ' + mbOf(vidBlob.size) + '，超过 8MB 上限，请先用相册的「压成小视频」');
    setErr('上传中… 图 ' + mbOf(imgBlob.size) + ' + 视频 ' + mbOf(vidBlob.size));
    uploadOne(imgBlob, imgName)
      .then(function (u1) {
        return uploadOne(vidBlob, vidName).then(function (u2) { return [u1, u2]; });
      })
      .then(function (u) {
        IMG.value = u[0];
        VID.value = u[1];
        preview();
        setErr('已上传并填好了，点「插入」写进正文' + (note || ''), true);
      })
      .catch(function (e) { setErr('上传失败：' + ((e && e.message) || '请稍后再试')); });
  }

  /* 一次选了多组：全部传完，再把 l: 行一次写进正文 */
  function uploadMany(pairs) {
    var lines = [], fail = 0;
    setErr('上传中… 共 ' + pairs.length + ' 组');
    (function next(i) {
      if (i >= pairs.length) {
        if (!lines.length) return setErr('全部上传失败，稍后再试');
        lines.forEach(function (t, n) {
          if (window.insBlock) window.insBlock(n ? ('\n' + t) : t);
          else TA.value += (TA.value.trim() ? '\n\n' : '') + t;
        });
        return setErr('已上传并写进正文 ' + lines.length + ' 组' + (fail ? ('，失败 ' + fail + ' 组') : ''), true);
      }
      var p = pairs[i];
      if (p.img.size > UP_MAX || p.vid.size > UP_MAX) {
        fail++;
        setErr('第 ' + (i + 1) + ' 组超过 8MB 上限，已跳过');
        return next(i + 1);
      }
      uploadOne(p.img, p.iname)
        .then(function (u1) {
          return uploadOne(p.vid, p.vname).then(function (u2) { return [u1, u2]; });
        })
        .then(function (u) {
          lines.push('l: ' + u[0] + ' | ' + u[1]);
          setErr('上传中… ' + (i + 1) + '/' + pairs.length + ' 组');
          next(i + 1);
        })
        .catch(function (e) {
          fail++;
          setErr('第 ' + (i + 1) + ' 组失败：' + ((e && e.message) || '已跳过'));
          next(i + 1);
        });
    })(0);
  }

  /* 调试用：控制台里可用 window.__lpMotion.split(file) 单独验证解析 */
  window.__lpMotion = { range: embeddedVideoRange, split: splitMotion };

  function handleFiles(files) {
    var imgs = [], vids = [];
    files.forEach(function (f) {
      var e = extOf(f.name);
      if (VID_EXT.indexOf(e) >= 0) vids.push(f);
      else if (IMG_EXT.indexOf(e) >= 0) imgs.push(f);
    });

    if (!imgs.length && !vids.length) return setErr('没认出文件类型，支持 jpg / png / heic + mov / mp4');
    if (imgs.length === 1 && !vids.length) return onlyImage(imgs[0]);
    if (imgs.length > 1 && !vids.length) return splitMany(imgs);   /* 多张：可能是各自内嵌视频 */

    /* ① 按文件名配对：IMG_1234.JPG ↔ IMG_1234.MOV */
    var pairs = [], usedI = {}, usedV = {};
    imgs.forEach(function (im, i) {
      var b = baseOf(im.name);
      for (var j = 0; j < vids.length; j++) {
        if (usedV[j]) continue;
        if (b && baseOf(vids[j].name) === b) {
          usedI[i] = 1; usedV[j] = 1;
          pairs.push({ img: im, vid: vids[j], iname: im.name, vname: vids[j].name });
          break;
        }
      }
    });

    /* ② 剩下的正好一图一视频，直接配上 */
    var ri = imgs.filter(function (_, i) { return !usedI[i]; });
    var rv = vids.filter(function (_, j) { return !usedV[j]; });
    if (!pairs.length && ri.length === 1 && rv.length === 1) {
      pairs.push({ img: ri[0], vid: rv[0], iname: ri[0].name, vname: rv[0].name });
      ri = []; rv = [];
    }

    if (!pairs.length) return setErr('请一次选中同一张实况照片的「图片 + 视频」两个文件');

    for (var pi = 0; pi < pairs.length; pi++) {
      if (/^hei[cf]$/.test(extOf(pairs[pi].img.name))) {
        return setErr('有 HEIC 图片，浏览器显示不了：请在相册里导出成 JPEG 再上传');
      }
    }

    /* 多组：全部传完再一次写进正文 */
    if (pairs.length > 1) return uploadMany(pairs);

    var rest = ri.length + rv.length;
    uploadPair(pairs[0].img, pairs[0].iname, pairs[0].vid, pairs[0].vname,
               rest > 0 ? '（另有 ' + rest + ' 个文件没配对上，已忽略）' : '');
  }

  /* 试着把一张内嵌视频的动态照片切成「干净的图 + 视频」 */
  function splitMotion(file) {
    return readBuf(file).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var cut = embeddedVideoRange(bytes, bytes.length);
      if (!cut) return null;
      var base = baseOf(file.name) || 'live';
      return {
        img: file.slice(0, cut.start, 'image/jpeg'),
        vid: file.slice(cut.start, cut.start + cut.length, 'video/mp4'),
        imgName: base + '.jpg',
        vidName: base + '.mp4'
      };
    });
  }

  /* 多张纯图片：逐张找内嵌视频（小米 / 谷歌那种单文件动态照片） */
  function splitMany(imgs) {
    var ok = [], i = 0;
    setErr('正在检查内嵌视频… 0/' + imgs.length);
    (function next() {
      if (i >= imgs.length) {
        if (!ok.length) return setErr('这些图里都没找到内嵌视频，请把对应的视频一起选上');
        if (ok.length === 1) {
          return uploadPair(ok[0].img, ok[0].iname, ok[0].vid, ok[0].vname, '（已从原图里切出内嵌视频）');
        }
        return uploadMany(ok);
      }
      var f = imgs[i++];
      if (/^hei[cf]$/.test(extOf(f.name))) return next();
      splitMotion(f).then(function (r) {
        if (r) ok.push({ img: r.img, vid: r.vid, iname: r.imgName, vname: r.vidName });
        setErr('正在检查内嵌视频… ' + i + '/' + imgs.length);
        next();
      });
    })();
  }

  /* 只选了一整张动态照片（JPEG 里内嵌 MP4） */
  function onlyImage(file) {
    var e = extOf(file.name);
    if (/^hei[cf]$/.test(e)) return setErr('HEIC 浏览器显示不了内嵌视频：请在相册里导出成 JPEG 再上传');
    if (!/^jpe?g$/.test(e)) {     /* png / webp 之类不可能内嵌视频，直接当静态图 */
      return uploadOne(file, file.name).then(function (u) {
        IMG.value = u;
        preview();
        setErr('已填到「图片」栏，请再选对应的视频');
      }).catch(function (err) {
        setErr('上传失败：' + ((err && err.message) || '再试一次'));
      });
    }

    setErr('正在检查有没有内嵌视频…');
    splitMotion(file).then(function (r) {
      if (!r) {
        return uploadOne(file, file.name).then(function (u) {
          IMG.value = u;
          preview();
          setErr('这张图里没有内嵌视频：已填到「图片」栏，请再选对应的视频');
        });
      }
      uploadPair(r.img, r.imgName, r.vid, r.vidName, '（已从原图里切出内嵌视频）');
    }).catch(function (err) {
      setErr('读取失败：' + ((err && err.message) || '再试一次'));
    });
  }

  /* ---------- 扫描编辑器 ---------- */
  function scan() {
    var v = TA.value || '';
    var urls = v.match(/https?:\/\/[^\s|"'<>]+?\.(png|jpe?g|gif|webp|avif|bmp|mp4|mov|m4v|webm)/gi) || [];
    var img = '', vid = '';
    urls.forEach(function (u) {
      var e = (u.split('?')[0].split('#')[0].split('.').pop() || '').toLowerCase();
      if (!img && /^(png|jpe?g|gif|webp|avif|bmp)$/.test(e)) img = u;
      if (!vid && /^(mp4|mov|m4v|webm)$/.test(e))            vid = u;
    });
    if (img) IMG.value = img;
    if (vid) VID.value = vid;
    preview();
    return { img: img, vid: vid };
  }

  /* ---------- 插入 ---------- */
  function doInsert() {
    var img = IMG.value.trim();
    var vid = VID.value.trim();

    if (!/^https?:\/\//i.test(img)) return setErr('图片：请先选一张图或粘贴图片 URL');
    if (!/^https?:\/\//i.test(vid)) return setErr('视频：请先选一段视频或粘贴视频 URL');
    if (!/\.(png|jpe?g|gif|webp|avif|bmp)(\?|#|$)/i.test(img)) return setErr('图片 URL 看起来不是图片');
    if (!/\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(vid))            return setErr('视频 URL 看起来不是视频');

    /* 删掉编辑器里这两行旧文本 */
    var lines = TA.value.split('\n').filter(function (l) {
      return l.indexOf(img) < 0 && l.indexOf(vid) < 0;
    });
    TA.value = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

    var text = 'l: ' + img + ' | ' + vid;
    if (window.insBlock) window.insBlock(text);
    else TA.value += (TA.value.trim() ? '\n\n' : '') + text;

    console.log('[live-inserter] 已插入:', text);
    close();
  }

  /* ---------- 启动 ---------- */
  mount();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  window.addEventListener('load', mount);
  if (window.MutationObserver) {
    new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
  }
  setInterval(mount, 800);
})();
