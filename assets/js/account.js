(function () {
  'use strict';
  if (window.__accInit) return;
  window.__accInit = true;
  function esc(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  var box = document.createElement('div');
  box.id = 'acc-box';
  box.style.cssText = 'position:relative;display:inline-block;font-family:"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';
  var _hd = document.querySelector('body > header') || document.querySelector('header');
  var navs = _hd ? _hd.querySelectorAll('.flex.items-center') : [];
  var host = navs.length ? navs[navs.length - 1] : null;
  if (!host) { host = document.body; box.style.cssText = 'position:fixed;top:14px;right:14px;z-index:999;display:inline-block;font-family:"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif'; }
  host.appendChild(box);

  var style = document.createElement('style');
  style.textContent =
    /* ★ 手机（2026-10-30）：header 里那颗胶囊会被搜索框挤窄 —— 名字「赵帅」以前会竖着折成两行，
       看起来像一个方形的色块。这里统一改成「永不换行 + 超长省略」，盒子本身也不许被压缩。 */
    '#acc-box{flex:0 0 auto;max-width:48vw}'
    + '#acc-box .acc-pill{display:inline-flex;align-items:center;gap:7px;padding:6px 13px;border-radius:999px;font-size:12px;font-weight:600;'
    + 'white-space:nowrap;background:#f3f4f6;color:#374151;border:1px solid transparent;'
    + 'transition:transform .25s cubic-bezier(.22,1.4,.36,1),background .2s,opacity .3s}'
    + '#acc-box .acc-pill>span:not(.acc-dot){display:inline-block;max-width:84px;overflow:hidden;'
    + 'text-overflow:ellipsis;white-space:nowrap;vertical-align:middle}'
    + '.dark #acc-box .acc-pill{background:#1e1e1e;color:#d1d5db}'
    + '#acc-box .acc-pill:hover{background:#e5e7eb}'
    + '.dark #acc-box .acc-pill:hover{background:#2a2a2a}'
    + '#acc-box .acc-pill:active{transform:scale(.96)}'
    + '#acc-box a.acc-pill{text-decoration:none}'
    + '#acc-box .acc-dot{width:6px;height:6px;border-radius:50%;background:#ef4444;display:none;flex-shrink:0}'
    + '#acc-box .acc-dot.on{display:inline-block}'
    + '#acc-menu .acc-un{margin-left:auto;font-size:10px;font-weight:700;color:#fff;background:#ef4444;border-radius:9px;padding:1px 6px}'
    + '#acc-menu{opacity:0;transform-origin:top right;transform:scale(.92) translateY(-6px);transition:opacity .25s ease,transform .38s cubic-bezier(.22,1.4,.36,1);'
    + 'background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:6px;min-width:180px;z-index:1000;color:#111;box-shadow:0 28px 70px rgba(0,0,0,.2)}'
    + '.dark #acc-menu{background:#1f1f1f;border-color:#2a2a2a;color:#f3f4f6}'
    + '#acc-menu.open{opacity:1;transform:none}'
    + '#acc-menu.closing{opacity:0;transform:scale(.92) translateY(-6px)}'
    + '#acc-menu .acc-item{display:flex;align-items:center;gap:8px;width:100%;text-align:left;padding:9px 12px;border:0;background:none;font-size:12px;cursor:pointer;border-radius:10px;color:inherit;text-decoration:none;transition:background .2s}'
    + '#acc-menu .acc-item:hover{background:rgba(0,0,0,.06)}'
    + '.dark #acc-menu .acc-item:hover{background:rgba(255,255,255,.08)}'
    + '#acc-menu .acc-item svg{width:14px;height:14px;flex-shrink:0}'
    + '@media (prefers-reduced-motion: reduce){#acc-box .acc-pill,#acc-menu{animation:none!important;transition:none!important}}';
  document.head.appendChild(style);
  /* ---------- 未读私信红点 ----------
     ★ 只认「数字 > 0」，而且两个方向都要写：有未读 → 点亮 + 菜单角标；
       没未读 → **明确熄掉**。以前是 `if (!m || !m.ok || !m.count) return;`：
       接口只要给的不是数字 0（字符串 '0' 之类）就被当成有未读，而且点亮之后
       **没有任何清除路径** —— 于是「读完私信、回到帖子页，胶囊上的红点一直挂着」。
     ★ window.accSyncUnread()：私信页（messages.js）读完 / 未读总数变了会调它。 */
  function applyUnread(n) {
    window._accUn = n > 0 ? n : 0;
    var dot = document.querySelector('#acc-box .acc-dot');
    if (dot) dot.classList.toggle('on', n > 0);
    var un = document.getElementById('acc-un') || document.querySelector('#acc-menu .acc-un');
    if (un) { un.textContent = n > 99 ? '99+' : n; un.style.display = n > 0 ? 'inline' : 'none'; }
  }
  function syncUnread() {
    fetch('/api/message?action=unread').then(function (r) { return r.json(); }).then(function (m) {
      applyUnread((m && m.ok) ? (Number(m.count) || 0) : 0);
    }).catch(function () {});
  }
  window.accSyncUnread = syncUnread;

  /* 立即渲染默认"登录"，不等接口 */
  function pillHTML(d) {
    var back = encodeURIComponent(location.pathname + location.search);
    if (d && d.loggedIn) {
      var name = d.nick || d.name || d.login || '?';
      return '<button class="acc-pill" onclick="window.accToggle(event)"><span>' + esc(name) + '</span>' +
        (d.verified ? '<svg viewBox="0 0 24 24" style="width:15px;height:15px"><path d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81C14.67 2.63 13.43 1.75 12 1.75s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" fill="#1DA1F2"/><path d="M10.09 15.73l-3.6-3.6 1.06-1.06 2.54 2.54 6.34-6.34 1.06 1.06z" fill="#fff"/></svg>' : '') +
        '<span class="acc-dot' + (window._accUn ? ' on' : '') + '" title="有未读私信"></span>' +
        '</button>';
    }
    return '<button class="acc-pill" onclick="window.accToggle(event)" title="登录 / 外观">'
      + '<svg viewBox="0 0 24 24" style="width:14px;height:14px" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
      + '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'
      + '登录</button>';
  }

  box.innerHTML = pillHTML(null); // 立刻显示

  /* 接口回来只更新内容，不重建节点 → 无闪跳 */
  fetch('/api/auth?action=me').then(function (r) { return r.json(); }).then(function (d) {
    window._accName = d.nick || d.name || d.login || '';
    window._accVer = !!d.verified;
    /* ★ 未读私信：登录了才查（未登录调 /api/message 只会拿到 401） */
    if (d && d.loggedIn && d.uid) {
      syncUnread();
      /* ★ 从 /messages 点「返回」多半命中 bfcache：脚本不会重跑，红点会残留 ——
         页面被重新显示时再对一次（没未读就熄掉） */
      window.addEventListener('pageshow', function (e) { if (e && e.persisted) syncUnread(); });
    }
    var pill = box.querySelector('.acc-pill');
    pill.style.opacity = '0';
    setTimeout(function () {
      pill.outerHTML = pillHTML(d);
      var p2 = box.querySelector('.acc-pill');
      p2.style.opacity = '0';
      p2.style.transition = 'opacity .3s';
      requestAnimationFrame(function () { p2.style.opacity = '1'; });
    }, 180);
  }).catch(function () {});

  function closeMenu() {
    var m = document.getElementById('acc-menu');
    if (!m) return;
    m.classList.remove('open');
    m.classList.add('closing');
    setTimeout(function () { m.remove(); }, 260);
  }

  window.accAppearance = function (e) {
    if (e) e.stopPropagation();
    closeMenu();
    if (window.WR_APPEARANCE && window.WR_APPEARANCE.open) window.WR_APPEARANCE.open();
  };

  window.accToggle = function (e) {
    e.stopPropagation();
    var m = document.getElementById('acc-menu');
    if (m) { closeMenu(); return; }
    m = document.createElement('div');
    m.id = 'acc-menu';
    m.style.cssText = 'position:absolute;top:calc(100% + 8px);right:0';
    var back = encodeURIComponent(location.pathname + location.search);
    var logged = !!window._accName;
    var themeItem = window.WR_APPEARANCE
      ? '<button class="acc-item" onclick="window.accAppearance(event)">'
        + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h5a2 2 0 0 0 2-2 7 7 0 0 0-7-7z"/></svg>'
        + '<span>外观 / 墙纸</span></button>'
      : '';
    var head = logged
      ? '<div style="padding:9px 12px;font-size:12px;border-bottom:1px solid rgba(0,0,0,.07);margin-bottom:4px;display:flex;align-items:center;gap:8px">'
        + '<svg viewBox="0 0 24 24" style="width:16px;height:16px" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'
        + '<div><div style="font-weight:700">' + esc(window._accName || '') + '</div>'
        + (window._accVer ? '<div style="color:#1DA1F2;font-size:11px">已认证</div>' : '') + '</div>'
        + '</div>'
      : '<div style="padding:9px 12px;font-size:12px;border-bottom:1px solid rgba(0,0,0,.07);margin-bottom:4px">'
        + '<div style="font-weight:700">访客</div><div style="color:#9ca3af;font-size:11px">登录后可同步资料</div></div>';

    m.innerHTML = head
      + (logged
        ? '<button class="acc-item" onclick="location.href=\'/user\'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>我的主页</button>'
          + '<button class="acc-item" onclick="location.href=\'/messages\'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/></svg><span>我的私信</span>' + (window._accUn ? ('<span class="acc-un">' + (window._accUn > 99 ? '99+' : window._accUn) + '</span>') : '') + '</button>'
          + '<button class="acc-item" onclick="if(window.openProfile){window.openProfile();}else{alert(\'请到评论区设置资料\');}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>我的资料</button>'
        : '<a class="acc-item" href="/login.html?back=' + back + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg><span>登录 / 注册</span></a>')
      + themeItem
      + (logged
        ? '<button class="acc-item" onclick="window.accLogout()" style="color:#ef4444"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>登出</button>'
        : '');
    box.appendChild(m);
    requestAnimationFrame(function () { requestAnimationFrame(function () { m.classList.add('open'); }); });
  };

  /* ★ 2026-11-11（P1-4）：登出改走 POST（GET 会被任意页面 CSRF 掉）。
     为什么不用 <a href>：服务端已经不接受 GET 登出了；这里 POST 完再自己跳，
     并补上 authout=1 —— comments.js 靠它弹「またね！」。 */
  window.accLogout = function () {
    var back = location.pathname + location.search;
    fetch('/api/auth?action=logout&back=' + encodeURIComponent(back), {
      method: 'POST',
      credentials: 'same-origin'
    }).catch(function () {}).then(function () {
      location.href = back + (back.indexOf('?') > -1 ? '&' : '?') + 'authout=1';
    });
  };

  document.addEventListener('click', closeMenu);
})();
