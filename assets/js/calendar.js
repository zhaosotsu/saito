// 日历核心逻辑
let activeTag = null;
window.allEvents = [];

// 安全兜底
if (typeof window.activeDaySelection === 'undefined') {
    window.activeDaySelection = {};
}
if (typeof window.runFilters !== 'function') {
    window.runFilters = function() {};
}

function getTagClass(tagStr) {
    if (!tagStr) return 'tag-fest';
    if (tagStr.includes('Perfume')) return 'tag-perf';
    if (tagStr.includes('記念日') || tagStr.includes('纪念日')) return 'tag-memo';
    if (tagStr.includes('学习') || tagStr.includes('生活')) return 'tag-life';
    if (tagStr.includes('誕生日') || tagStr.includes('诞生日') || tagStr.includes('生日')) return 'tag-bday';
    return 'tag-fest';
}

async function initCloudCalendar() {
    try {
        const response = await fetch(NOTION_API);
        const data = await response.json();
        window.allEvents = data;

        if (!data || data.length === 0) {
            console.error("API 返回的数据是空的！");
        }

        const loading = document.getElementById('notion-loading');
        if (loading) loading.style.display = 'none';

        /* 传送门（Notion 里 Type=传送门 / 只有 URL 没有 Month 的行）
           ★ teleport.js 还会用 /api/teleport 再填一次；先渲染这一份，接口挂了也有内容。 */
        const portals = data.filter(item => {
            const t = item.Type || item.Types || item.type || '';
            return t === '传送门' || (item.URL && !item.Month);
        });

        if (portals && portals.length > 0) {
            const portalContainer = document.getElementById('portals-container');
            if (portalContainer) {
                portalContainer.innerHTML = '';
                portals.forEach(p => {
                    const a = document.createElement('a');
                    a.href = p.URL || '#';
                    a.target = '_blank';
                    a.rel = 'noopener';
                    a.className = 'hm-portal';
                    a.innerText = p.Name || '链接';
                    portalContainer.appendChild(a);
                });
            }
        }

        /* ★ 2026-11-11：这里以前先手搓 12 个月块，紧跟着 initViews() 又整块重渲染一遍，
           等于同一份 DOM 造了两次。现在只交给 calendar-views.js（它负责月序、四种视图、
           日选择器、百科导链），日历只有一套渲染口径。 */
        if (typeof window.initViews === 'function') {
            window.initViews();
        }

        injectEventsToggleButton();
        patchMascotClick();
        if (window.allEvents && window.allEvents.length > 0) {
            renderEventsPanel();
        }

        /* 百科索引回来之后，给有站内条目的事件名加个标记（wiki.js 提供，失败就算了） */
        if (typeof window.decorateWikiLinks === 'function') window.decorateWikiLinks();
    } catch (err) {
        console.error("加载云端数据发生异常:", err);
        const loading = document.getElementById('notion-loading');
        if (loading) loading.innerHTML = `<span class="text-red-500">调查 Notion 失败惹，还是不知道为好。</span>`;
    }
}

function initDayPickers() {
    document.querySelectorAll('.month-block').forEach(block => {
        const m = parseInt(block.getAttribute('data-month'));
        const container = block.querySelector('.day-picker-container');
        if (!container) return;
        container.innerHTML = '';

        const existingDays = Array.from(block.querySelectorAll('.event-item .day-label'))
            .map(span => parseInt(span.innerText))
            .filter(n => !isNaN(n));

        for (let i = 1; i <= daysInMonth[m]; i++) {
            const btn = document.createElement('div');
            btn.className = 'day-btn';
            btn.innerText = i;
            if (existingDays.includes(i)) btn.classList.add('has-event');

            btn.addEventListener('click', () => {
                // 按钮闪一下
                btn.classList.add('active');
                setTimeout(() => btn.classList.remove('active'), 600);

                // 事件行闪一下
                block.querySelectorAll('.event-item').forEach(item => {
                    const dayLabel = item.querySelector('.day-label');
                    if (dayLabel && parseInt(dayLabel.textContent) === i) {
                        item.style.transition = 'background 0.6s, box-shadow 0.6s';
                        item.style.background = 'rgba(59, 130, 246, 0.15)';
                        item.style.boxShadow = '0 0 0 2px rgba(59, 130, 246, 0.3)';
                        item.style.borderRadius = '8px';
                        setTimeout(() => {
                            item.style.background = '';
                            item.style.boxShadow = '';
                        }, 600);
                    }
                });
            });
            container.appendChild(btn);
        }
    });
}
