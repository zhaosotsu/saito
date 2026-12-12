/* ===== 阅读字体切换 ===== */
(function () {
  var KEY = 'blog-font';
  var OPTS = [
    { id:'sans', label:'黑体', css:'-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif' },
    { id:'serif', label:'宋体', css:'Georgia,"Songti SC","Noto Serif SC","SimSun",serif' },
    { id:'kai', label:'楷体', css:'KaiTi,"STKaiti","Kaiti SC","SimSun",serif' }
  ];

  var css = document.createElement('style');
  css.textContent =
    '.fs-bar{display:flex;align-items:center;gap:6px;font-size:12px;color:#6b7280;margin:0 0 16px;flex-wrap:wrap}' +
    '.fs-label{font-weight:700;color:#9ca3af;letter-spacing:.3px}' +
    '.fs-btn{font-size:12px;padding:6px 12px;border-radius:999px;border:1px solid rgba(0,0,0,.12);background:transparent;color:#374151;cursor:pointer;transition:background .2s,color .2s,border-color .2s}' +
    '.fs-btn:hover{border-color:rgba(59,130,246,.4);color:#3b82f6}' +
    '.fs-btn.fs-on{background:#3b82f6;border-color:#3b82f6;color:#fff}' +
    '.dark .fs-btn{border-color:rgba(255,255,255,.14);color:#d1d5db}' +
    '.dark .fs-btn:hover{color:#60a5fa}' +
    '.article,.ai-out,#comment-list .text-sm.text-gray-600{font-family:var(--reading-font,"-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif")}';
  document.head.appendChild(css);

  function apply(id){
    var o = OPTS.filter(function(x){ return x.id === id; })[0] || OPTS[0];
    document.documentElement.style.setProperty('--reading-font', o.css);
    try { localStorage.setItem(KEY, id); } catch (e) {}
    var btns = document.querySelectorAll('.fs-btn');
    for (var i=0;i<btns.length;i++) btns[i].classList.toggle('fs-on', btns[i].getAttribute('data-fs') === id);
  }

  function init(){
    var wrap = document.createElement('div');
    wrap.className = 'fs-bar';
    var h = '<span class="fs-label">Aa 字体</span>';
    OPTS.forEach(function(o){ h += '<button class="fs-btn" type="button" data-fs="'+o.id+'">'+o.label+'</button>'; });
    wrap.innerHTML = h;
    var art = document.querySelector('.article');
    if (art) art.parentNode.insertBefore(wrap, art);
    wrap.addEventListener('click', function(e){
      var b = e.target.closest('.fs-btn');
      if (b) apply(b.getAttribute('data-fs'));
    });
    var saved = null; try { saved = localStorage.getItem(KEY); } catch (e) {}
    apply(saved || 'sans');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
