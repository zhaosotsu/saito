import { ikePlatformIcons, ikeAltPlatformMap } from './ike-config.js';

const ikeWikiModal = document.getElementById('wiki-modal');
const ikeWikiModalContent = document.getElementById('wiki-modal-content');
const ikeWikiKwDisplay = document.getElementById('wiki-keyword-display');
const ikeLinkSocials = document.getElementById('link-socials');

// 让 HTML 里的 onclick="ikeCloseWikiModal()" 能正常调用
window.ikeCloseWikiModal = function ikeCloseWikiModal() {
    ikeWikiModal.classList.remove('opacity-100');
    ikeWikiModalContent.classList.remove('scale-100');
    setTimeout(() => {
        ikeWikiModal.style.display = 'none';
    }, 300);
};

export function ikeInitWikiLinks() {
    document.querySelectorAll('.wiki-link').forEach(el => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();

            const kw = el.getAttribute('data-k') || el.innerText;
            const lang = el.getAttribute('data-lang') || 'zh';
            const encodedKw = encodeURIComponent(kw);

            let links = [];
            try {
                links = JSON.parse(el.getAttribute('data-links') || '[]');
            } catch (err) {
                links = [];
            }

            ikeWikiKwDisplay.innerText = el.innerText;
            ikeLinkSocials.innerHTML = '';

            if (links.length > 0) {
                links.forEach(link => {
                    const a = document.createElement('a');
                    a.href = link.url || '#';
                    a.target = '_blank';

                    // 网格方块样式（上图标下文字）
                    a.className = 'flex flex-col items-center justify-center gap-1.5 w-full p-3 bg-gray-50 dark:bg-[#252525] hover:bg-blue-50 dark:hover:bg-blue-900/20 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-700 dark:text-gray-200 text-xs font-semibold transition-all shadow-sm group';

                    let iconName = link.name || '';
                    if (ikeAltPlatformMap[iconName]) iconName = ikeAltPlatformMap[iconName];
                    const iconSvg = ikePlatformIcons[iconName] || '';

                    // 修改内部 HTML：图标在上，文字在下，文字超长自动省略号
                    a.innerHTML = `
                        <div class="group-hover:scale-110 transition-transform">${iconSvg}</div>
                        <span class="truncate w-full text-center text-[10px] opacity-80">${link.name || '主页'}</span>
                    `;

                    a.addEventListener('click', () => window.ikeCloseWikiModal());
                    ikeLinkSocials.appendChild(a);
                });
            } else {
                // 没有链接时的占位提示
                ikeLinkSocials.innerHTML = '<div class="col-span-2 text-center py-4 text-xs text-gray-400">暂无收录链接~</div>';
            }

            // 显示弹窗（带动画）
            ikeWikiModal.style.display = 'flex';
            void ikeWikiModal.offsetWidth;
            ikeWikiModal.classList.add('opacity-100');
            ikeWikiModalContent.classList.add('scale-100');
        });
    });
}
