// 保险柜解锁
/* ★ 2026-11-11 安全整改（按审计建议 P0-1）：
   这里以前还留着一整段 base64 密文、一个前端解密函数，外加**硬编码的盐**
   （PBKDF2 10 万轮 + AES-GCM）—— 那是改服务端校验之前的老方案，早就没人调用了。
   死代码被打包进前端，等于把「离线爆破场」公开：任何人拿走密文就能在自己机器上
   跑字典，完全不用碰服务器。已整段删除（连函数名和盐一起，本文件里不再出现）。
   ★ 别再加回来；如果当年那个密码在别处复用过，请视为已泄露。
   ★ 真正该管的是服务端：失败计数 + 限频（见 functions/api/secret.js）。 */

/* ★ 2026-11-11（P0-2）：解锁结果只放**内存**（`window.__vaultItems`，刷新即回锁）。
   以前把明文日历写进 sessionStorage，「刷新保持解锁」的代价是：
   任何一处 XSS、或别人用你这台电脑，都能直接把私密内容读走。这个便利不值得。 */

function vaultMsg(text, color) {
  var box = document.getElementById('vault-msg');
  if (!box) {
    var sec = document.getElementById('authSection');
    if (!sec) return;
    box = document.createElement('div');
    box.id = 'vault-msg';
    box.className = 'text-[11px] font-mono mt-2 w-full text-center';
    sec.appendChild(box);
  }
  box.textContent = text || '';
  box.style.color = color || '#6b7280';
}

function applyVault(secretVault) {
  secretVault = secretVault || [];

  /* 1) 存成"私密事件"，交给 calendar-views.js 一起渲染 */
  window.__vaultItems = secretVault.map(function (it) {
    return {
      _vid: 'v_' + it.m + '_' + it.d + '_' + it.n,
      _vaultTag: it.t,
      id: it.id,
      Month: it.m,
      Day: it.d,
      Name: it.n,
      Type: it.tn,
      Wiki: ''
    };
  });

  /* 解锁成功：验证卡片淡出收起，不留任何文案 */
  var sec = document.getElementById('authSection');
  if (sec) {
    var next = sec.nextElementSibling;
    var gap = next ? (parseFloat(getComputedStyle(next).marginTop) || 0) : 0;
    sec.style.overflow = 'hidden';
    sec.style.transition = 'opacity .24s ease, height .38s cubic-bezier(.22,1,.36,1), margin .38s cubic-bezier(.22,1,.36,1), padding .38s ease, border-width .38s ease';
    sec.style.height = sec.offsetHeight + 'px';
    void sec.offsetHeight;
    sec.style.opacity = '0';
    sec.style.height = '0px';
    sec.style.marginTop = (-gap) + 'px';
    sec.style.paddingTop = '0px';
    sec.style.paddingBottom = '0px';
    sec.style.borderWidth = '0px';
    setTimeout(function () { if (sec.parentNode) sec.parentNode.removeChild(sec); }, 440);
  }

  /* 3) 重渲染当前视图 */
  if (typeof window.renderCurrentView === 'function') {
    window.renderCurrentView();
  } else {
    if (typeof initDayPickers === 'function') initDayPickers();
    if (typeof initWikiLinks === 'function') initWikiLinks();
    if (typeof runFilters === 'function') runFilters();
  }
  if (typeof renderEventsPanel === 'function') renderEventsPanel();
}

window.unlockVault = async function () {
  var inputEl = document.getElementById('authInput');
  /* ★ 2026-11-11：新版卡片把「验证」按钮单独给了 id。
     以前写的是 `#authSection button`，卡片里一旦多一颗按钮（比如以后加折叠）就会抓错。 */
  var btn = document.getElementById('vault-btn') || document.querySelector('#authSection button');
  var input = inputEl ? inputEl.value.trim() : '';
  if (!input) { vaultMsg('请先输入PASSWORD', '#ef4444'); return; }

  vaultMsg('验证中…', '#6b7280');
  if (btn) { btn.disabled = true; btn.style.opacity = '.6'; btn.textContent = '验证中'; }

  try {
    var res = await fetch('/api/secret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: input })
    });
    var data = await res.json();

    if (!res.ok) {
      vaultMsg(data.error || '通行密钥不正确', '#ef4444');
      if (inputEl) {
        inputEl.classList.add('shake');
        setTimeout(function () { inputEl.classList.remove('shake'); }, 420);
      }
      return;
    }

    applyVault(data);
  } catch (e) {
    vaultMsg('网络异常，请稍后重试', '#ef4444');
    console.error(e);
  } finally {
    if (btn) { btn.disabled = false; btn.style.opacity = ''; btn.textContent = '验证'; }
  }
};

/* 回车提交。
   ★ 故意不做「刷新后保持解锁」：明文只活在内存里（见文件顶部 P0-2）。
   ★ 顺手把历史遗留的 vault_cache 清掉 —— 老访客的 sessionStorage 里可能还留着一份明文。 */
document.addEventListener('DOMContentLoaded', function () {
  var input = document.getElementById('authInput');
  if (input) {
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); window.unlockVault(); }
    });
  }
  try { sessionStorage.removeItem('vault_cache'); } catch (e) {}
});
