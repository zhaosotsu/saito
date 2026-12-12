import { ikeInitWikiLinks } from './ike-wiki.js';

async function ikeLoadData() {
    try {
        const res = await fetch('/api/ikemen');
        if (!res.ok) throw new Error('API请求失败');

        const responseData = await res.json();
        const container = document.getElementById('ranking-flow');
        if (!container) return;

        const safeData = Array.isArray(responseData.data) ? responseData.data : [];

        window.allIkemenData = safeData;

        document.getElementById('update-time').textContent = new Date().toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

        const ranks = [
            { key: "A+", emoji: "A+", headerClass: "rank-header-gold", badgeClass: "gold", label: "皇贵妃" },
            { key: "A", emoji: "A", headerClass: "rank-header-silver", badgeClass: "silver", label: "贵妃" },
            { key: "B", emoji: "B", headerClass: "rank-header-bronze", badgeClass: "bronze", label: "嫔" },
            { key: "C", emoji: "C", headerClass: "rank-header-normal", badgeClass: "normal", label: "贵人" },
            { key: "E", emoji: "E", headerClass: "rank-header-trash", badgeClass: "trash", label: "废妃" }
        ];

        const stats = {};
        ranks.forEach(r => stats[r.key] = 0);
        safeData.forEach(item => { if (stats[item.type] !== undefined) stats[item.type]++; });
        document.getElementById('total-count').textContent = safeData.length;
        document.getElementById('count-rank-1').textContent = stats["A+"];
        document.getElementById('count-rank-2').textContent = stats["A"];
        document.getElementById('count-rank-3').textContent = stats["B"];
        document.getElementById('count-rank-4').textContent = stats["C"];
        document.getElementById('count-rank-5').textContent = stats["E"];

        container.innerHTML = '';

        ranks.forEach((rank, rankIdx) => {
            const list = safeData.filter(item => item.type === rank.key);
            if (list.length === 0) return;

            let itemsHtml = '';
            list.forEach((item, i) => {
                itemsHtml += `
                    <li class="ikemen-item flex items-center gap-3 p-3 rounded-lg hover:bg-gray-50 dark:hover:bg-[#252525] transition-all group border border-transparent hover:border-gray-200 dark:hover:border-gray-700" data-name="${item.name.toLowerCase()}" data-tag="${(item.tag || '').toLowerCase()}">
                        <span class="rank-badge ${rank.badgeClass}">${String(i + 1).padStart(2, '0')}</span>
                        ${item.media ? `
                            <div class="relative flex-shrink-0">
                                <img src="${item.media}" class="w-10 h-10 object-cover rounded-full border-2 border-white dark:border-gray-700 shadow-sm group-hover:scale-110 transition-transform" alt="${item.name}">
                                <div class="absolute inset-0 rounded-full ring-1 ring-inset ring-black/5 dark:ring-white/10"></div>
                            </div>
                        ` : `
                            <div class="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center text-base flex-shrink-0 border-2 border-white dark:border-gray-700 shadow-sm">
                                ${rank.emoji}
                            </div>
                        `}
                        <div class="flex-1 min-w-0">
                            <div class="flex items-center gap-2">
                                <span class="wiki-link font-bold text-sm text-gray-800 dark:text-gray-100 cursor-pointer underline decoration-dashed decoration-blue-500 underline-offset-4 hover:text-blue-600 dark:hover:text-blue-400 transition-colors" data-k="${item.name}" data-links='${JSON.stringify(item.links || []).replace(/'/g, "&#39;")}'>${item.name}</span>
                                ${item.tag ? `<span class="text-[10px] font-mono bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded-full text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-700">${item.tag}</span>` : ''}
                            </div>
                            <p class="text-xs text-gray-400 dark:text-gray-500 truncate mt-0.5">${item.desc || '—'}</p>
                        </div>
                        <span class="text-[10px] font-mono text-gray-300 dark:text-gray-600 opacity-0 group-hover:opacity-100 transition-opacity">#${rankIdx + 1}-${i + 1}</span>
                    </li>
                `;
            });

            const card = document.createElement('div');
            card.className = `rank-card bg-white dark:bg-[#1e1e1e] rounded-xl border dark:border-gray-800 shadow-sm overflow-hidden`;
            card.style.animationDelay = `${rankIdx * 0.1}s`;
            card.innerHTML = `
                <div class="flex items-center justify-between px-5 py-3 border-b border-gray-100 dark:border-gray-800/50 ${rank.headerClass}">
                    <div class="flex items-center gap-3">
                        <span class="text-xl">${rank.emoji}</span>
                        <div>
                            <h3 class="font-bold text-gray-800 dark:text-gray-100">${rank.label}</h3>
                            <span class="text-[10px] font-mono text-gray-500 dark:text-gray-400">${rank.label} · ${list.length}人</span>
                        </div>
                    </div>
                    <span class="text-[11px] font-mono text-gray-400 dark:text-gray-500 bg-white/50 dark:bg-gray-800/50 px-2.5 py-1 rounded-full">${list.length > 0 ? `${list[0].name} 等` : ''}</span>
                </div>
                <ul class="p-3 space-y-1">${itemsHtml}</ul>
            `;
            container.appendChild(card);
        });

        // 绑定百科链接（必须在渲染后调用）
        ikeInitWikiLinks();

        // 搜索功能
        const searchInput = document.getElementById('rankSearch');
        searchInput.addEventListener('input', () => {
            const q = searchInput.value.toLowerCase().trim();
            document.querySelectorAll('.ikemen-item').forEach(el => {
                const name = el.getAttribute('data-name');
                const tag = el.getAttribute('data-tag');
                if (q === '' || name.includes(q) || tag.includes(q)) {
                    el.style.display = 'flex';
                } else {
                    el.style.display = 'none';
                }
            });
            const visible = document.querySelectorAll('.ikemen-item[style*="display: flex"], .ikemen-item:not([style])').length;
            document.getElementById('no-rank-results').style.display = (visible === 0 && q !== '') ? 'block' : 'none';
        });

        // 随机翻牌
        document.getElementById('randomPick').addEventListener('click', () => {
            const allItems = document.querySelectorAll('.ikemen-item');
            if (allItems.length === 0) return;
            allItems.forEach(el => { el.style.background = ''; el.style.boxShadow = ''; });
            const idx = Math.floor(Math.random() * allItems.length);
            const target = allItems[idx];
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.style.background = 'rgba(251, 191, 36, 0.15)';
            target.style.boxShadow = '0 0 0 2px rgba(251, 191, 36, 0.3)';
            target.style.borderRadius = '8px';
            setTimeout(() => {
                target.style.background = '';
                target.style.boxShadow = '';
            }, 3000);
        });

    } catch (err) {
        console.error("加载出错了:", err);
        document.getElementById('ranking-flow').innerHTML = `<p class="text-red-500 p-4 bg-red-50 dark:bg-red-900/20 rounded text-sm font-mono">错误: ${err.message}</p>`;
    }
}

// 启动加载
ikeLoadData();
