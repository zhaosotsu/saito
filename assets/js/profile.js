/* ===== profile.js — 全站"我的资料"弹窗（与编辑历史弹窗同款风格） ===== */
(function () {
  'use strict';
  function esc(s) { var d = document.createElement('div'); d.textContent = (s == null ? '' : s); return d.innerHTML; }
  function deviceUid() {
    var uid = '';
    try { uid = localStorage.getItem('blog_uid') || ''; } catch (e) {}
    if (!uid) {
      uid = 'd' + (crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2)));
      try { localStorage.setItem('blog_uid', uid); } catch (e) {}
    }
    return uid;
  }
  var _uid = '';
  function myUid() { return _uid || deviceUid(); }

  function addStyle() {
    if (document.getElementById('pf-style')) return;
    var ps = document.createElement('style');
    ps.id = 'pf-style';
    ps.textContent =
      '#prof-mask{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:130;display:flex;align-items:center;justify-content:center;padding:24px;opacity:0;visibility:hidden;transition:opacity .3s ease,visibility .3s;font-family:"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}'
      + '#prof-mask.show{opacity:1;visibility:visible}'
      + '#prof-box{background:#fff;color:#374151;width:100%;max-width:380px;border-radius:18px;box-shadow:0 28px 70px rgba(0,0,0,.35);overflow:hidden;display:flex;flex-direction:column;transform:translateY(24px) scale(.96);opacity:0;transition:transform .42s cubic-bezier(.22,1,.36,1),opacity .32s ease}'
      + '#prof-mask.show #prof-box{transform:none;opacity:1}'
      + '.dark #prof-box{background:#1a1a1a;color:#cbd5e1}'
      + '#prof-head{display:flex;align-items:center;padding:15px 18px;border-bottom:1px solid #e5e7eb;gap:10px}'
      + '.dark #prof-head{border-bottom-color:#1f2937}'
      + '#prof-head b{font-size:14px}'
      + '#prof-x{margin-left:auto;background:transparent;border:0;font-size:18px;color:#9ca3af;cursor:pointer;transition:transform .2s,color .2s;border-radius:6px;width:24px;height:24px;line-height:1}'
      + '#prof-x:hover{color:#fff;background:rgba(0,0,0,.1);transform:rotate(90deg)}'
      + '#prof-body{padding:18px}'
      + '#prof-body .pf-in{width:100%;margin-top:10px;padding:9px 12px;border:1px solid #e5e7eb;border-radius:10px;font-size:13px;background:#fff;color:inherit;box-sizing:border-box;outline:none;transition:border-color .2s}'
      + '#prof-body .pf-in:focus{border-color:#3b82f6}'
      + '.dark #prof-body .pf-in{background:#1f1f1f;border-color:#2a2a2a}'
      + '#prof-body .pf-btn{flex:1;padding:9px;border:0;border-radius:10px;font-size:13px;cursor:pointer;transition:transform .22s cubic-bezier(.34,1.56,.64,1),background .2s}'
      + '#prof-body .pf-btn:hover{transform:translateY(-1px)}'
      + '#prof-body .pf-btn:active{transform:scale(.96)}'
      + '#prof-cancel{background:rgba(0,0,0,.06)}'
      + '.dark #prof-cancel{background:rgba(255,255,255,.1)}'
      + '#prof-save{background:#3b82f6;color:#fff}'
      + '#prof-save:hover{background:#2563eb}'
      + '#prof-ava-btn{flex:none!important;padding:7px 14px;border:1px solid #e5e7eb;background:transparent;color:inherit;border-radius:10px}'
      + '.dark #prof-ava-btn{border-color:#2a2a2a}'
      + '#pf-bg-pv{width:100%;height:64px;border-radius:12px;border:1px solid #e5e7eb;margin-top:8px;background:linear-gradient(90deg,rgba(59,130,246,.18),rgba(59,130,246,.03));background-size:cover;background-position:center}'
      + '.dark #pf-bg-pv{border-color:#2a2a2a}'
      + '#prof-body .pf-row{display:flex;gap:8px;margin-top:8px}'
      + '#prof-body .pf-btn:disabled{opacity:.6;cursor:default;transform:none}'
      + '@media (prefers-reduced-motion: reduce){#prof-mask,#prof-box{transition:none!important}}';
    document.head.appendChild(ps);
  }

  function openProfile() {
    addStyle();
    showModal();
    fetch('/api/auth?action=me').then(function (r) { return r.json(); }).then(function (d) {
      if (d.loggedIn && d.uid && d.uid !== _uid) { _uid = d.uid; loadProfile(); }
    }).catch(function () {});
  }

  function showModal() {
    var mask = document.getElementById('prof-mask');
    if (mask) { mask.classList.add('show'); loadProfile(); return; }
    mask = document.createElement('div');
    mask.id = 'prof-mask';
    mask.innerHTML =
      '<div id="prof-box">' +
        '<div id="prof-head"><b>我的资料</b><button id="prof-x">×</button></div>' +
        '<div id="prof-body">' +
          '<div style="display:flex;align-items:center;gap:12px">' +
            '<img id="prof-ava-pv" style="width:52px;height:52px;border-radius:50%;object-fit:cover;background:rgba(0,0,0,.05);border:1px solid rgba(0,0,0,.1)" alt="">' +
            '<button type="button" id="prof-ava-btn" class="pf-btn">上传头像</button>' +
            '<input type="file" id="pf-ava-file" accept="image/*" style="display:none">' +
          '</div>' +
          '<input id="prof-nick" class="pf-in" placeholder="昵称（唯一）">' +
          '<textarea id="prof-bio" class="pf-in" rows="2" placeholder="一句话介绍自己"></textarea>' +
          '<div style="margin-top:14px">' +
            '<div style="font-size:12px;font-weight:600;color:#6b7280">主页背景</div>' +
            '<div id="pf-bg-pv" title="主页顶部横幅预览"></div>' +
            '<div class="pf-row">' +
              '<button type="button" id="pf-bg-btn" class="pf-btn">上传背景图</button>' +
              '<button type="button" id="pf-bg-clear" class="pf-btn">清除</button>' +
              '<input type="file" id="pf-bg-file" accept="image/*" style="display:none">' +
            '</div>' +
          '</div>' +
          '<p id="prof-msg" style="font-size:11px;color:#ef4444;margin:8px 0 0;min-height:14px"></p>' +
          '<div style="display:flex;gap:8px;margin-top:12px">' +
            '<button id="prof-cancel" class="pf-btn">取消</button>' +
            '<button id="prof-save" class="pf-btn">保存</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    document.getElementById('prof-x').onclick = closeProf;
    document.getElementById('prof-cancel').onclick = closeProf;
    document.getElementById('prof-save').onclick = saveProfile;
    mask.addEventListener('click', function (e) { if (e.target === mask) closeProf(); });
    document.getElementById('prof-ava-btn').onclick = function () { document.getElementById('pf-ava-file').click(); };
    document.getElementById('pf-ava-file').onchange = function () {
      if (!this.files || !this.files[0]) return;
      var fd = new FormData();
      fd.append('file', this.files[0]);
      var inp = this;
      fetch('/api/upload', { method: 'POST', body: fd }).then(function (r) { return r.json(); }).then(function (d) {
        if (d.ok) {
          window._profAva = d.url;
          var pv = document.getElementById('prof-ava-pv');
          if (pv) pv.src = d.url;
        }
      });
      inp.value = '';
    };
    /* ★ 主页背景图：上传 / 清除（保存时才写库，跟头像同一个套路） */
    document.getElementById('pf-bg-btn').onclick = function () { document.getElementById('pf-bg-file').click(); };
    document.getElementById('pf-bg-clear').onclick = function () { window._profBg = ''; paintBg(''); };
    document.getElementById('pf-bg-file').onchange = function () {
      if (!this.files || !this.files[0]) return;
      var inp = this;
      var btn = document.getElementById('pf-bg-btn');
      var fd = new FormData();
      fd.append('file', this.files[0]);
      if (btn) { btn.disabled = true; btn.textContent = '上传中…'; }
      fetch('/api/upload', { method: 'POST', body: fd }).then(function (r) { return r.json(); }).then(function (d) {
        if (btn) { btn.disabled = false; btn.textContent = '上传背景图'; }
        if (d && d.ok) { window._profBg = d.url; paintBg(d.url); }
        else {
          var m = document.getElementById('prof-msg');
          if (m) { m.textContent = (d && d.error) || '背景图上传失败'; m.style.color = '#ef4444'; }
        }
      }).catch(function () {
        if (btn) { btn.disabled = false; btn.textContent = '上传背景图'; }
      });
      inp.value = '';
    };
    mask.classList.add('show');
    loadProfile();
  }

  /* 画背景图预览：传空串就回到默认渐变（默认底写在 CSS 里） */
  function paintBg(url) {
    var pv = document.getElementById('pf-bg-pv');
    if (!pv) return;
    pv.style.backgroundImage = url ? ('url("' + String(url).replace(/"/g, '%22') + '")') : '';
  }

  function loadProfile() {
    fetch('/api/auth?action=profile&uid=' + encodeURIComponent(myUid())).then(function (r) { return r.json(); }).then(function (d) {
      if (d.ok && d.profile) {
        document.getElementById('prof-nick').value = d.profile.nick || '';
        document.getElementById('prof-bio').value = d.profile.bio || '';
        window._profAva = d.profile.avatar || '';
        if (d.profile.avatar) document.getElementById('prof-ava-pv').src = d.profile.avatar;
        window._profBg = d.profile.bg || '';
        paintBg(window._profBg);
      }
    }).catch(function () {});
  }

  function saveProfile() {
    var msg = document.getElementById('prof-msg');
    if (msg) msg.textContent = '';
    fetch('/api/auth?action=profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: myUid(), nick: document.getElementById('prof-nick').value, bio: document.getElementById('prof-bio').value, avatar: window._profAva || '', bg: window._profBg || '' })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d.ok) { if (msg) { msg.textContent = '已保存 ✓'; msg.style.color = '#16a34a'; } setTimeout(function () { closeProf(); }, 500); }
      else { if (msg) { msg.textContent = d.error || '保存失败'; msg.style.color = '#ef4444'; } }
    });
  }

  function closeProf() {
    var mask = document.getElementById('prof-mask');
    if (mask) mask.classList.remove('show');
  }

  window.openProfile = openProfile;
})();
