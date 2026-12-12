(function () {
  var KEY = 'blog-read';
  var FONTS = [
    { id:'sans',   label:'黑体' },
    { id:'song',   label:'宋体' },
    { id:'kai',    label:'楷体' },
    { id:'erjian', label:'二简' }
  ];
  var FONT_CSS = {
    sans:'-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
    song:'Georgia,"Songti SC","Noto Serif SC","SimSun",serif',
    kai:'KaiTi,"STKaiti","Kaiti SC","SimSun",serif',
    /* 开源版未收录原「二简字」字体文件（授权不明），这个选项回落到系统宋体 */
    erjian:'"Songti SC","Noto Serif SC","SimSun",serif'
  };
  var LANG = [
    { id:'zh', label:'简体中文' }, { id:'tw', label:'繁體中文' },
    { id:'en', label:'English' }, { id:'ja', label:'日本語' }
  ];

  var css = document.createElement('style');
  css.textContent =
    '.article,.ai-out,#comment-list .text-sm.text-gray-600{font-family:var(--reading-font,"-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif")}' +
    '.read-wrap{position:relative}' +
    '.read-btn{padding:6px 12px;border-radius:999px;background:rgba(240,240,240,.8);border:1px solid rgba(0,0,0,.1);color:#374151;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all .2s}' +
    '.dark .read-btn{background:#1e1e1e;border-color:rgba(255,255,255,.12);color:#d1d5db}' +
    '.read-btn:hover{border-color:rgba(59,130,246,.4);color:#3b82f6}' +
    '.read-panel{position:absolute;top:100%;right:0;margin-top:8px;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.12);padding:14px;min-width:235px;z-index:60;opacity:0;visibility:hidden;transform:translateY(6px);transition:all .25s cubic-bezier(.22,1,.36,1)}' +
    '.dark .read-panel{background:#1a1a1a;border-color:rgba(255,255,255,.1);box-shadow:0 12px 32px rgba(0,0,0,.5)}' +
    '.read-panel.show{opacity:1;visibility:visible;transform:none}' +
    '.read-sec{font-size:10px;letter-spacing:.5px;color:#9ca3af;text-transform:uppercase;margin:0 0 7px;font-family:ui-monospace,monospace}' +
    '.read-opts{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:12px}' +
    '.read-opt{font-size:12px;padding:5px 11px;border-radius:999px;border:1px solid rgba(0,0,0,.12);background:transparent;color:#374151;cursor:pointer;transition:all .2s}' +
    '.dark .read-opt{border-color:rgba(255,255,255,.14);color:#d1d5db}' +
    '.read-opt:hover{border-color:rgba(59,130,246,.4);color:#3b82f6}' +
    '.read-opt.on{background:#3b82f6;border-color:#3b82f6;color:#fff}' +
    '.read-load{font-size:11px;color:#9ca3af;padding:2px 0}';
  document.head.appendChild(css);

  var state = { font:'sans', lang:'zh' };
  function save(){ try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){} }
  function load(){ try{ var s=JSON.parse(localStorage.getItem(KEY)); if(s){ state.font=s.font||'sans'; state.lang=s.lang||'zh'; } }catch(e){} }

  var origHTML = null, opencc = null;
  function ensureOpencc(cb){
    if (typeof OpenCC !== 'undefined' && OpenCC.Converter){ cb(); return; }
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/opencc-js@1.0.5/dist/umd/full.js';
    s.onload = cb;
    document.head.appendChild(s);
  }
  function saveOrig(){ var a=document.querySelector('.article'); if(origHTML===null && a) origHTML=a.innerHTML; }
  function restoreOrig(){ var a=document.querySelector('.article'); if(a && origHTML!==null) a.innerHTML=origHTML; }

  function walkText(node, fn){
    if(node.nodeType===3){ node.nodeValue=fn(node.nodeValue); return; }
    if(node.nodeType!==1) return;
    var t=node.tagName;
    if(t==='SCRIPT'||t==='STYLE'||t==='PRE'||t==='CODE'||t==='IMG'||t==='IFRAME'||t==='VIDEO'||t==='AUDIO') return;
    for(var i=0;i<node.childNodes.length;i++) walkText(node.childNodes[i], fn);
  }
  function toTW(){
    ensureOpencc(function(){
      if(!opencc) opencc=OpenCC.Converter({from:'cn',to:'tw'});
      var a=document.querySelector('.article');
      if(a) walkText(a, function(x){ return opencc(x); });
      updateLangUI('tw');
    });
  }

  function collectBlocks(){
    var a=document.querySelector('.article'); if(!a) return [[],[]];
    var sel='h1,h2,h3,h4,h5,h6,p,li,blockquote,td,th,figcaption';
    var els=[],texts=[];
    a.querySelectorAll(sel).forEach(function(el){
      if(el.closest('pre,code')) return;
      var t=(el.innerText||'').trim();
      if(!t) return;
      els.push(el); texts.push(t);
    });
    return [els,texts];
  }
  function doTranslate(target){
    var pair=collectBlocks(), els=pair[0], texts=pair[1];
    var a=document.querySelector('.article'); if(a) a.setAttribute('data-busy','1');
    var load=document.getElementById('readLoad'); if(load) load.style.display='block';
    /* ★ 2026-11-11：按 40 段 / 1.5 万字分批（接口单次上限 50 段 / 2 万字），
       以前只按 50 段切，长段落一多就整批 413。 */
    var batches=[], cur=[], len=0;
    texts.forEach(function(t){
      var s=String(t||'');
      if(cur.length && (cur.length>=40 || len+s.length>15000)){ batches.push(cur); cur=[]; len=0; }
      cur.push(s); len+=s.length;
    });
    if(cur.length) batches.push(cur);
    Promise.all(batches.map(function(arr){
      return fetch('/api/translate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({texts:arr,target:target})})
        .then(function(r){ if(!r.ok) throw new Error(); return r.json(); })
        .then(function(d){ return d.translations||arr; })
        .catch(function(){ return arr; });
    })).then(function(res){
      var results=[]; res.forEach(function(r){ results=results.concat(r); });
      for(var i=0;i<els.length;i++){ if(results[i]!=null) els[i].textContent=results[i]; }
      if(a) a.removeAttribute('data-busy');
      if(load) load.style.display='none';
      updateLangUI(target);
    });
  }

  function applyFont(f){ document.documentElement.style.setProperty('--reading-font', FONT_CSS[f]); }
  function updateFontUI(){
    document.querySelectorAll('.read-font .read-opt').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-f')===state.font); });
  }
  function updateLangUI(lang){
    document.querySelectorAll('.read-lang .read-opt').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-l')===lang); });
  }

  function setFont(f){ state.font=f; save(); applyFont(f); updateFontUI(); }
  function setLang(l){
    if(l==='zh'){ state.lang='zh'; save(); restoreOrig(); updateLangUI('zh'); }
    else if(l==='tw'){ state.lang='tw'; save(); saveOrig(); toTW(); }
    else { state.lang=l; save(); saveOrig(); doTranslate(l); }
  }

  function init(){
    var tt=document.getElementById('themeToggle');
    var wrap=document.createElement('div');
    wrap.className='read-wrap';
    wrap.innerHTML =
      '<button id="readBtn" class="read-btn"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v14"/><path d="M8 8h8M8 12h5"/></svg>阅读</button>' +
      '<div id="readPanel" class="read-panel">' +
        '<div class="read-sec">字体</div>' +
        '<div class="read-opts read-font">' + FONTS.map(function(f){ return '<button class="read-opt" data-f="'+f.id+'">'+f.label+'</button>'; }).join('') + '</div>' +
        '<div class="read-sec">文字形态</div>' +
        '<div class="read-opts read-lang">' + LANG.map(function(l){ return '<button class="read-opt" data-l="'+l.id+'">'+l.label+'</button>'; }).join('') + '</div>' +
        '<div id="readLoad" class="read-load" style="display:none">正在翻译整篇…</div>' +
      '</div>';
    if(tt && tt.parentNode) tt.parentNode.insertBefore(wrap, tt);

    var btn=document.getElementById('readBtn');
    var panel=document.getElementById('readPanel');
    if(btn) btn.addEventListener('click', function(e){ e.stopPropagation(); panel.classList.toggle('show'); });
    document.addEventListener('click', function(){ panel.classList.remove('show'); });
    panel.addEventListener('click', function(e){
      e.stopPropagation();
      var f=e.target.closest('.read-font .read-opt'); if(f){ setFont(f.getAttribute('data-f')); return; }
      var l=e.target.closest('.read-lang .read-opt'); if(l){ setLang(l.getAttribute('data-l')); }
    });
    load();
    applyFont(state.font); updateFontUI(); updateLangUI(state.lang);
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
