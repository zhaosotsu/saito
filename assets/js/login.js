/* /assets/js/login.js —— 登录 / 注册 */
(function () {
  'use strict';

  var back = '/';
  try { back = new URLSearchParams(location.search).get('back') || '/'; } catch (e) {}

  var form     = document.getElementById('lg-form');
  var userEl   = document.getElementById('lg-user');
  var passEl   = document.getElementById('lg-pass');
  var nickEl   = document.getElementById('lg-nick');
  var nickWrap = document.getElementById('lg-nick-wrap');
  var msgEl    = document.getElementById('lg-msg');
  var btnEl    = document.getElementById('lg-submit');
  var btnTxt   = btnEl ? btnEl.querySelector('.lg-submit-txt') : null;
  var ghEl     = document.getElementById('lg-github');
  var tabsEl   = document.querySelector('.lg-tabs');
  var titleEl  = document.getElementById('lg-title');
  var eyeEl    = document.getElementById('lg-eye');
  var mode     = 'signin';

  /* ===== 忘记密码 / 恢复码展示 相关元素 ===== */
  var orEl     = document.querySelector('.lg-or');
  var forgotEl = document.getElementById('lg-forgot');
  var resetEl  = document.getElementById('lg-reset');
  var rUserEl  = document.getElementById('lg-ruser');
  var rCodeEl  = document.getElementById('lg-rcode');
  var rPassEl  = document.getElementById('lg-rpass');
  var rEyeEl   = document.getElementById('lg-rpass-eye');
  var rMsgEl   = document.getElementById('lg-rmsg');
  var rBtnEl   = document.getElementById('lg-rsubmit');
  var backEl   = document.getElementById('lg-back');
  var doneEl   = document.getElementById('lg-done');
  var donePEl  = document.getElementById('lg-done-p');
  var codeEl   = document.getElementById('lg-code');
  var copyEl   = document.getElementById('lg-copy');
  var doneGoEl = document.getElementById('lg-done-go');

  if (ghEl) ghEl.href = '/api/auth?action=login&back=' + encodeURIComponent(back);

  function say(t, ok) {
    if (!msgEl) return;
    msgEl.textContent = t || '';
    msgEl.style.color = ok ? '#10b981' : '#ef4444';
  }
  function sayR(t, ok) {
    if (!rMsgEl) return;
    rMsgEl.textContent = t || '';
    rMsgEl.style.color = ok ? '#10b981' : '#ef4444';
  }

  function fieldOf(el) { return el ? (el.closest('.lg-field') || el) : null; }

  function shake(el) {
    var f = fieldOf(el);
    if (!f) return;
    f.classList.remove('lg-shake');
    void f.offsetWidth;
    f.classList.add('lg-shake');
    setTimeout(function () { f.classList.remove('lg-shake'); }, 470);
  }

  /* ===== 面板切换：form（登录/注册）| reset（重置密码）| done（恢复码）===== */
  function setTitle(t) {
    if (!titleEl) return;
    titleEl.textContent = t;
    titleEl.classList.remove('lg-swap');
    void titleEl.offsetWidth;
    titleEl.classList.add('lg-swap');
  }
  function showPanel(name) {
    var on = function (el, show) { if (el) el.classList.toggle('hidden', !show); };
    on(tabsEl, name === 'form');
    on(form, name === 'form');
    on(forgotEl, name === 'form' && mode === 'signin');   /* 只有登录模式才出「忘记密码」 */
    on(orEl, name === 'form');
    on(ghEl, name === 'form');
    on(resetEl, name === 'reset');
    on(doneEl, name === 'done');
    var box = (name === 'reset') ? resetEl : (name === 'done' ? doneEl : form);
    if (box) {
      box.classList.remove('lg-swap');
      void box.offsetWidth;
      box.classList.add('lg-swap');
    }
  }

  /* ★ 统一的 POST：先取文本再自己解析 —— 万一 500 返回的不是 JSON（Pages 的错误页），
     也能把原文显示出来，而不是被 r.json() 抛错吞成「网络不好」。 */
  function postAuth(action, body) {
    return fetch('/api/auth?action=' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = {};
        try { d = JSON.parse(t); } catch (e) { d = { error: String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) }; }
        return { ok: r.ok, d: d };
      });
    });
  }
  function setBusy(btn, on) {
    if (!btn) return;
    btn.disabled = !!on;
    btn.classList.toggle('loading', !!on);
  }

  function setMode(m) {
    mode = m;
    document.querySelectorAll('.lg-tab').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-m') === m);
    });
    if (tabsEl) tabsEl.setAttribute('data-m', m);
    if (nickWrap) nickWrap.classList.toggle('hidden', m !== 'signup');
    if (btnTxt) btnTxt.textContent = (m === 'signup') ? '注册' : '登录';
    setTitle((m === 'signup') ? '注册' : '登录');
    if (passEl) {
      passEl.setAttribute('autocomplete', m === 'signup' ? 'new-password' : 'current-password');
      passEl.placeholder = (m === 'signup') ? '密码（至少 6 位）' : '密码';
    }
    say('');
    showPanel('form');
  }

  document.querySelectorAll('.lg-tab').forEach(function (b) {
    b.addEventListener('click', function () { setMode(b.getAttribute('data-m')); });
  });

  /* 密码显示 / 隐藏（登录 / 注册 / 重置密码三处共用同一套 .lg-eye 样式） */
  function bindEye(btn, input) {
    if (!btn || !input) return;
    btn.addEventListener('click', function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.classList.toggle('on', show);
      input.focus();
    });
  }
  bindEye(eyeEl, passEl);
  bindEye(rEyeEl, rPassEl);

  function setLoading(on) { setBusy(btnEl, on); }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var username = (userEl && userEl.value || '').trim();
      var password = (passEl && passEl.value || '');
      var nick     = (nickEl && nickEl.value || '').trim();

      if (mode === 'signup') {
        if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/.test(username)) {
          say('用户名 3-20 位，仅限字母 / 数字 / 下划线 / 中文');
          shake(userEl); return;
        }
        if (password.length < 6) { say('密码至少 6 位'); shake(passEl); return; }
      } else {
        if (!username) { say('请填写用户名'); shake(userEl); return; }
        if (!password) { say('请填写密码'); shake(passEl); return; }
      }

      say(mode === 'signup' ? '注册中…' : '登录中…', true);
      setLoading(true);

      var isSignup = (mode === 'signup');
      postAuth(isSignup ? 'signup' : 'signin', { username: username, password: password, nick: nick })
        .then(function (res) {
          setLoading(false);
          if (res.ok && res.d && res.d.ok) {
            /* ★ 注册成功先别急着跳：把恢复码给用户看一眼 —— 它是忘记密码时唯一的找回方式 */
            if (isSignup && res.d.recovery) {
              showRecovery('注册成功',
                '这串恢复码是忘记密码时唯一的找回方式，请立刻存到安全的地方（密码管理器 / 备忘录）。',
                res.d.recovery, back, '我已保存，进入');
            } else {
              say(isSignup ? '注册成功，正在进入…' : '登录成功，正在进入…', true);
              setTimeout(function () { location.href = back; }, 420);
            }
          } else {
            var err = (res.d && res.d.error) || '操作失败';
            say(err);
            shake(/用户名/.test(err) ? userEl : passEl);
          }
        })
        .catch(function () {
          setLoading(false);
          say('网络好像不太好，刷新一下试试？');
        });
    });
  }

  /* ===== 恢复码展示（注册成功 / 重置成功共用）===== */
  function showRecovery(title, tip, code, goTarget, goText) {
    setTitle(title);
    if (donePEl) donePEl.textContent = tip || '';
    if (codeEl) codeEl.textContent = code || '';
    if (copyEl) { copyEl.textContent = '复制恢复码'; copyEl.classList.remove('ok'); }
    if (doneGoEl) {
      doneGoEl.setAttribute('data-go', goTarget || '');
      var t = doneGoEl.querySelector('.lg-submit-txt');
      if (t) t.textContent = goText || '我已保存，进入';
    }
    showPanel('done');
  }

  if (copyEl) {
    copyEl.addEventListener('click', function () {
      var code = codeEl ? codeEl.textContent.trim() : '';
      if (!code) return;
      var done = function (ok) {
        copyEl.textContent = ok ? '已复制 ✓' : '复制失败：请手动选中上面那串字符';
        copyEl.classList.toggle('ok', !!ok);
        setTimeout(function () {
          copyEl.textContent = '复制恢复码';
          copyEl.classList.remove('ok');
        }, 2000);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(false); });
        return;
      }
      /* 老浏览器 / 非安全上下文：退回 textarea + execCommand */
      try {
        var ta = document.createElement('textarea');
        ta.value = code;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        done(ok);
      } catch (e) { done(false); }
    });
  }

  if (doneGoEl) {
    doneGoEl.addEventListener('click', function () {
      var go = doneGoEl.getAttribute('data-go') || '';
      if (go) { location.href = go; return; }
      /* 重置流程：回登录面板，把账号带过去，让用户用新密码登录 */
      if (rPassEl) rPassEl.value = '';
      if (rCodeEl) rCodeEl.value = '';
      if (userEl && rUserEl) userEl.value = (rUserEl.value || '').trim();
      setMode('signin');
      if (userEl && !userEl.value) userEl.focus();
      else if (passEl) passEl.focus();
    });
  }

  /* ===== 忘记密码：用恢复码重置 ===== */
  function openReset() {
    if (rUserEl && userEl) rUserEl.value = (userEl.value || '').trim();
    if (rCodeEl) rCodeEl.value = '';
    if (rPassEl) { rPassEl.value = ''; rPassEl.type = 'password'; }
    if (rEyeEl) rEyeEl.classList.remove('on');
    sayR('');
    setTitle('重置密码');
    showPanel('reset');
    if (rCodeEl) rCodeEl.focus();
  }
  if (forgotEl) forgotEl.addEventListener('click', openReset);
  if (backEl) backEl.addEventListener('click', function () { setMode('signin'); });

  if (resetEl) {
    resetEl.addEventListener('submit', function (e) {
      e.preventDefault();

      var id   = (rUserEl && rUserEl.value || '').trim();
      var code = (rCodeEl && rCodeEl.value || '').trim();
      var np   = (rPassEl && rPassEl.value || '');

      if (!id) { sayR('请填写用户名或邮箱'); shake(rUserEl); return; }
      if (!code) { sayR('请填写恢复码'); shake(rCodeEl); return; }
      if (np.length < 6) { sayR('新密码至少 6 位'); shake(rPassEl); return; }

      sayR('重置中…', true);
      setBusy(rBtnEl, true);
      postAuth('resetpass', { id: id, code: code, newPassword: np })
        .then(function (res) {
          setBusy(rBtnEl, false);
          if (res.ok && res.d && res.d.ok) {
            /* 后端换密码的同时会换一把新恢复码（旧的作废）—— 一并展示出来 */
            showRecovery('重置成功',
              '密码已换新，请用新密码登录。恢复码也换成了新的一串（旧的已作废），请一并保存。',
              res.d.recovery, '', '用新密码登录');
          } else {
            var err = (res.d && res.d.error) || '重置失败';
            sayR(err);
            shake(/恢复码/.test(err) ? rCodeEl : (/密码/.test(err) ? rPassEl : rUserEl));
          }
        })
        .catch(function () {
          setBusy(rBtnEl, false);
          sayR('网络好像不太好，刷新一下试试？');
        });
    });
  }

  setMode('signin');
})();
