async function loadPortals() {
  const container = document.getElementById('portals-container');
  if (!container) return;

  try {
    const res = await fetch('/api/teleport');
    if (!res.ok) throw new Error('API request failed');

    const result = await res.json();
    if (!result.success || !Array.isArray(result.data)) return;

    container.innerHTML = ''; // 清空 Loading 提示

    result.data.forEach(item => {
      const isExternal = item.url.startsWith('http');
      const targetAttr = isExternal ? 'target="_blank" rel="noopener"' : '';

      /* 样式统一走 home.css 的 .hm-portal（跟首页新版式一致） */
      container.innerHTML += `
        <a href="${item.url}" ${targetAttr} class="hm-portal">
          ${item.icon ? `<span>${item.icon}</span>` : ''}
          <span>${item.title}</span>
        </a>
      `;
    });

    /* 顶部导航的「额外项」：传送门库里勾了 Nav 的行会追加到切换框（见下面 renderNavExtras） */
    renderNavExtras(result.data);
    if (typeof window.hmEnter === 'function') {
      window.hmEnter('#portals-container > .hm-portal', 25, 12, 60);
    }
  } catch (err) {
    console.error('Portals 加载失败:', err);
    container.innerHTML = `<span class="text-xs text-red-400 font-mono">Failed to load portals</span>`;
  }
}

/* ===== 顶部切换框：基础项（首页 / 博客 / 百科）写死在 index.html，
   以后要加 KASHI 这类页面**不用改代码**：在 Notion「传送门」库里
   新建一行（Title / URL / Order），再把 `Nav` 勾上就行。
   —— 没有 `Nav` 这个属性时所有行都是 false，顶栏保持原样，不会报错。 ===== */
function renderNavExtras(items) {
  const nav = document.getElementById('site-nav');
  if (!nav || !Array.isArray(items)) return;

  const have = {};
  nav.querySelectorAll('a').forEach(a => {
    have[(a.getAttribute('href') || '').replace(/\/+$/, '')] = 1;
  });

  items.forEach(item => {
    if (!item || !item.nav || !item.url || item.url === '#') return;
    const key = String(item.url).replace(/\/+$/, '');
    if (have[key]) return;              /* 已经在基础项里（比如 blog）就不重复加 */
    have[key] = 1;

    const a = document.createElement('a');
    a.href = item.url;
    a.textContent = item.title || 'リンク';
    if (/^https?:/i.test(item.url)) { a.target = '_blank'; a.rel = 'noopener'; }
    nav.appendChild(a);
  });
}
/* 暴露出来方便本地验证 / 以后别的脚本追加导航项 */
window.renderNavExtras = renderNavExtras;

document.addEventListener('DOMContentLoaded', loadPortals);
