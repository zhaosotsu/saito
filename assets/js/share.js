(function () {
  'use strict';
  /* 分享面板：不再预加载 Font Awesome（100KB+ CSS + 字体），图标改用文字 / 内联 SVG；
     二维码库也改成第一次打开面板时才加载。博客列表首屏因此少两个第三方请求。 */
  var QR_SRC = '/assets/vendor/qrcode.min.js?v=20261114a';
  var qrPromise = null;

  function ensureQr() {
    if (window.qrcode) return Promise.resolve();
    if (qrPromise) return qrPromise;
    qrPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = QR_SRC;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { qrPromise = null; reject(new Error('二维码库加载失败')); };
      document.head.appendChild(s);
    });
    return qrPromise;
  }

  function full(u) { try { return new URL(u || location.href, location.origin).href; } catch (e) { return location.href; } }
  function qrURL(t) { var q = window.qrcode(0, 'M'); q.addData(t); q.make(); return q.createDataURL(4, 4); }
  var P = null;

  function panel() {
    if (P && document.body.contains(P)) return P;
    var d = document.createElement('div');
    d.innerHTML =
      '<style>' +
      '#share-pop{position:fixed;right:16px;bottom:120px;z-index:150;width:290px;background:#1a1a1a;border:1px solid #333;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.55);padding:16px;transform:scale(.95);opacity:0;visibility:hidden;transition:opacity .2s cubic-bezier(.22,1,.36,1),transform .4s cubic-bezier(.22,1.18,.36,1),visibility .2s}' +
      '#share-pop.show{transform:none;opacity:1;visibility:visible}' +
      '#share-pop.closing{transform:scale(.95);opacity:0;visibility:visible}' +
      '@media(max-width:640px){#share-pop{left:12px;right:12px;width:auto;bottom:calc(84px + env(safe-area-inset-bottom))}.share-soc{width:52px!important;height:52px!important}}' +
      '.share-soc{width:46px;height:46px;border-radius:50%;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:16px;font-weight:700;cursor:pointer;transition:transform .2s;border:0}' +
      '.share-soc:hover{transform:translateY(-2px) scale(1.06)}' +
      '.share-x{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border:0;border-radius:7px;background:transparent;color:#9ca3af;font-size:18px;line-height:1;cursor:pointer}' +
      '.share-x:hover{background:#2a2a2a;color:#e5e7eb}' +
      '</style>' +
      '<div id="share-pop" onclick="event.stopPropagation()">' +
        '<div class="flex justify-between items-center mb-2">' +
          '<span class="text-sm font-bold text-gray-100">分享</span>' +
          '<button onclick="closeShare()" class="share-x" aria-label="关闭">×</button>' +
        '</div>' +
        '<div id="share-url" class="text-[11px] text-gray-400 font-mono mb-2 truncate"></div>' +
        '<button onclick="copyShare()" class="w-full py-2.5 rounded-xl text-white text-sm font-medium mb-3" style="background:#2563eb">复制链接</button>' +
        '<div class="flex justify-center gap-3 mb-3">' +
          '<button onclick="shareTo(\'weibo\')" class="share-soc" style="background:linear-gradient(135deg,#e6162d,#fb5a5a)" title="微博">微</button>' +
          '<button onclick="shareTo(\'qq\')" class="share-soc" style="background:linear-gradient(135deg,#12b7f5,#4d9fe0)" title="QQ">Q</button>' +
          '<button onclick="shareTo(\'qzone\')" class="share-soc" style="background:linear-gradient(135deg,#f5a623,#fdd835)" title="QQ空间">☆</button>' +
        '</div>' +
        '<p class="text-[10px] text-gray-500 text-center font-mono mb-1">微信扫码</p>' +
        '<img id="share-wxqr" class="w-24 h-24 mx-auto rounded-lg" alt="二维码">' +
      '</div>';
    document.body.appendChild(d);
    P = d.querySelector('#share-pop');
    /* 延后一拍再挂「点外面关闭」：panel() 是在这次点击的 onclick 里创建的，
       立刻挂 document 监听会被同一个点击事件当场触发，面板刚开就关。 */
    setTimeout(function () {
      document.addEventListener('click', function (e) {
        if (P && P.classList.contains('show') && !P.contains(e.target)) closeShare();
      });
    }, 0);
    return P;
  }

  window.openShare = function (d) {
    var url = full(d.url), title = d.title || document.title;
    if (navigator.share) { navigator.share({ title: title, url: url }).catch(function () {}); return; }
    var p = panel();
    p.querySelector('#share-url').textContent = url;
    var img = p.querySelector('#share-wxqr');
    img.removeAttribute('src');
    p.classList.remove('closing');
    p.classList.add('show');
    ensureQr().then(function () {
      try { img.src = qrURL(url); } catch (e) {}
    }).catch(function () {
      img.alt = '二维码加载失败';
    });
  };
  window.closeShare = function () {
    if (!P || !P.classList.contains('show')) return;
    P.classList.remove('show');
    P.classList.add('closing');
    setTimeout(function () { if (P) P.classList.remove('closing'); }, 420);
  };
  window.copyShare = function () { var u = P.querySelector('#share-url').textContent; navigator.clipboard.writeText(u).then(function () { alert('已复制'); }); };
  window.shareTo = function (p) {
    var e = encodeURIComponent, u = e(P.querySelector('#share-url').textContent), t = '';
    var map = {
      weibo: 'https://service.weibo.com/share/share.php?url=' + u + '&title=' + t,
      qq: 'https://connect.qq.com/widget/shareqq/index.html?url=' + u + '&title=' + t,
      qzone: 'https://sns.qzone.qq.com/cgi-bin/qzshare/cgi_qzshare_onekey?url=' + u + '&title=' + t
    };
    window.open(map[p], '_blank', 'noopener');
  };
})();
