(function () {
  function esc(s){ var d=document.createElement('div'); d.textContent=(s==null?'':s); return d.innerHTML; }
  function fmtAbs(ts){ var d=new Date(ts); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2)+' '+('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2); }
  function fmtRel(ts){
    var diff = Date.now() - ts;
    if (diff < 60000) return '刚刚';
    var m = Math.floor(diff/60000);
    if (m < 60) return m + ' 分钟前';
    var h = Math.floor(m/60);
    if (h < 24) return h + ' 小时前';
    var d = Math.floor(h/24);
    if (d < 30) return d + ' 天前';
    var dt = new Date(ts);
    return dt.getFullYear()+'-'+('0'+(dt.getMonth()+1)).slice(-2)+'-'+('0'+dt.getDate()).slice(-2);
  }

  var css = document.createElement('style');
  css.textContent =
    '#hist-btn{padding:2px 8px;border:1px solid rgba(156,163,175,.4);border-radius:9999px;font-size:11px;font-family:ui-monospace,monospace;color:#6b7280;background:transparent;cursor:pointer;transition:all .22s cubic-bezier(.34,1.56,.64,1)}' +
    '#hist-btn:hover{border-color:rgba(59,130,246,.5);color:#2563eb;transform:translateY(-1px)}' +
    '#hist-btn:active{transform:scale(.94)}' +
    '.dark #hist-btn{color:#9ca3af;border-color:rgba(75,85,99,.4)}.dark #hist-btn:hover{color:#60a5fa}' +
    '#hist-mask{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:130;display:flex;align-items:center;justify-content:center;padding:24px;opacity:0;visibility:hidden;transition:opacity .3s ease,visibility .3s}' +
    '#hist-mask.show{opacity:1;visibility:visible}' +
    '#hist-box{background:#fff;color:#374151;width:100%;max-width:760px;border-radius:18px;box-shadow:0 28px 70px rgba(0,0,0,.35);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;transform:translateY(24px) scale(.96);opacity:0;transition:transform .42s cubic-bezier(.22,1,.36,1),opacity .32s ease}' +
    '#hist-mask.show #hist-box{transform:none;opacity:1}' +
    '.dark #hist-box{background:#1a1a1a;color:#cbd5e1}' +
    '#hist-head{display:flex;align-items:center;padding:15px 18px;border-bottom:1px solid #e5e7eb;gap:10px}' +
    '.dark #hist-head{border-bottom-color:#1f2937}#hist-head b{font-size:14px}' +
    '#hist-x{margin-left:auto;background:transparent;border:0;font-size:18px;color:#9ca3af;cursor:pointer;transition:transform .2s,color .2s;border-radius:6px;width:24px;height:24px;line-height:1}' +
    '#hist-x:hover{color:#fff;background:rgba(0,0,0,.1);transform:rotate(90deg)}' +
    '#hist-list{flex:1;overflow:auto;padding:14px 18px}' +
    '.hist-item{border:1px solid #e5e7eb;border-radius:12px;padding:10px 13px;margin-bottom:8px;cursor:pointer;animation:histIn .4s cubic-bezier(.22,1,.36,1) both;transition:transform .22s cubic-bezier(.34,1.56,.64,1),border-color .22s,box-shadow .22s}' +
    '@keyframes histIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}' +
    '.dark .hist-item{border-color:rgba(255,255,255,.1)}.hist-item:hover{border-color:rgba(59,130,246,.45);box-shadow:0 4px 14px rgba(0,0,0,.06);transform:translateY(-1px)}' +
    '.hist-item .t{font-size:12px;color:#9ca3af;font-family:ui-monospace,monospace;display:flex;align-items:center;gap:8px}' +
    '.hist-item .rel{color:#2563eb;font-weight:600}.dark .hist-item .rel{color:#60a5fa}' +
    '.hist-item .ti{font-size:13px;color:#111827;margin-top:3px}.dark .hist-item .ti{color:#f3f4f6}' +
    '#hist-view{flex:1;overflow:auto;padding:18px;border-top:1px solid #e5e7eb;font-size:14px;line-height:2}' +
    '.dark #hist-view{border-top-color:#1f2937}' +
    '#hist-back{margin-left:auto;font-size:12px;color:#2563eb;cursor:pointer;background:none;border:0;padding:3px 8px;border-radius:6px;transition:background .2s}' +
    '#hist-back:hover{background:rgba(59,130,246,.08)}' +
    '#hist-empty{padding:16px 0;color:#9ca3af;font-size:13px}';
  document.head.appendChild(css);

  var slug = '';
  var cr = document.querySelector('#comments-root'); if (cr && cr.dataset.slug) slug = cr.dataset.slug;
  var nav = document.querySelector('#post-nav'); if (!slug && nav && nav.dataset.slug) slug = nav.dataset.slug;
  if (!slug) slug = location.pathname.split('/').pop();
  if (!slug) return;

  var btn = document.createElement('button'); btn.id = 'hist-btn'; btn.textContent = '编辑历史';
  var shareBtn = null;
  document.querySelectorAll('button').forEach(function (el) { if (!shareBtn && el.textContent.indexOf('分享') > -1) shareBtn = el; });
  if (shareBtn && shareBtn.parentNode) shareBtn.parentNode.insertBefore(btn, shareBtn.nextSibling);
  else { var h1 = document.querySelector('article h1'); (h1 && h1.parentNode ? h1.parentNode : document.body).appendChild(btn); }

  var mask = document.createElement('div'); mask.id = 'hist-mask';
  mask.innerHTML = '<div id="hist-box"><div id="hist-head"><b>编辑历史</b><button id="hist-x">×</button></div><div id="hist-list"><div id="hist-empty" style="padding:16px 0;color:#9ca3af;font-size:13px">加载中…</div></div><div id="hist-view" style="display:none"></div></div>';
  document.body.appendChild(mask);

  var lastLoaded = [];
  function show(){ mask.classList.add('show'); loadList(); }
  function hide(){ mask.classList.remove('show'); }
  btn.addEventListener('click', function (e) { e.stopPropagation(); show(); });
  mask.addEventListener('click', function (e) { if (e.target === mask) hide(); });
  document.getElementById('hist-x').addEventListener('click', hide);

  function loadList() {
    var list = document.getElementById('hist-list');
    list.innerHTML = '<div id="hist-empty">加载中…</div>';
    fetch('/api/blog?action=history&slug=' + encodeURIComponent(slug)).then(function (r) { return r.json(); }).then(function (d) {
      var arr = d.history || []; lastLoaded = arr;
      if (!arr.length) { list.innerHTML = '<div id="hist-empty">暂无历史版本</div>'; return; }
      list.innerHTML = arr.map(function (h, i) {
        return '<div class="hist-item" data-i="' + i + '" style="animation-delay:' + (i * 45) + 'ms">' +
          '<div class="t"><span class="rel">' + esc(fmtRel(h.t)) + '</span><span>' + esc(fmtAbs(h.t)) + '</span><span style="margin-left:auto;color:#9ca3af">v' + esc(h.r || '-') + '</span></div>' +
          '<div class="ti">' + esc(h.title || '（无标题）') + '</div>' +
        '</div>';
      }).join('');
      list.querySelectorAll('.hist-item').forEach(function (it) {
        it.addEventListener('click', function () { view(lastLoaded[parseInt(it.getAttribute('data-i'), 10)]); });
      });
    }).catch(function () { list.innerHTML = '<div id="hist-empty" style="color:#ef4444">加载失败</div>'; });
  }
function view(h) {
  var ml = document.getElementById('hist-list'), mv = document.getElementById('hist-view');
  ml.style.flex = '0 0 auto'; ml.style.maxHeight = '160px';
  mv.style.display = 'block';
  mv.style.opacity = '0';
  mv.style.transition = 'none';
  mv.innerHTML = '<div style="display:flex;align-items:center"><span style="font-size:12px;color:#9ca3af;font-family:ui-monospace,monospace">v' + esc(h.r || '-') + ' · ' + esc(fmtAbs(h.t)) + '</span><button id="hist-back">返回列表</button></div><div class="article" style="margin-top:10px">' + (h.content || '') + '</div>';
  void mv.offsetHeight;
  mv.style.transition = 'opacity .28s ease';
  mv.style.opacity = '1';
  document.getElementById('hist-back').addEventListener('click', function () {
    mv.style.transition = 'opacity .18s ease';
    mv.style.opacity = '0';
    setTimeout(function () {
      mv.style.display = 'none';
      mv.innerHTML = '';
      ml.style.flex = '';
      ml.style.maxHeight = '';
      ml.style.opacity = '0';
      void ml.offsetHeight;
      ml.style.transition = 'opacity .3s ease';
      ml.style.opacity = '1';
    }, 180);
  });
}
})();
