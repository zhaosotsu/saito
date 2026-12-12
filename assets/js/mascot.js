// 看板娘交互
let isMenuOpen = false;
let isEventsPanelOpen = false;

const mascotContainer = document.getElementById('mascot-container');
const mascotImg = mascotContainer.querySelector('img');
const bubbleText = mascotContainer.querySelector('.bubble');
const socialMenu = document.getElementById('social-menu');

/* 看板娘现在是动态宠物（照片 / 像素鲸 / 像素柴犬），点击目标不再是 img 本身；
   统一在容器上做事件委托，保留原来的社交菜单和倒计时逻辑。 */
mascotContainer.addEventListener('click', (e) => {
    if (e.target.closest('#social-menu, #events-panel, #stats-panel, .bubble, .ml-gear, #wr-style-btn, #events-toggle-btn')) return;
    if (!e.target.closest('.ml-pet, img.mascot-interactive')) return;
    e.stopPropagation();
    const hit = mascotContainer.querySelector('.ml-pet') || mascotImg;
    if (hit) {
        hit.style.transform = 'scale(0.9)';
        setTimeout(() => { hit.style.transform = ''; }, 150);
    }

    if (isEventsPanelOpen) {
        closeEventsPanel();
        return;
    }

    isMenuOpen = !isMenuOpen;

    if (isMenuOpen) {
        socialMenu.classList.remove('hidden');
        void socialMenu.offsetWidth;
        socialMenu.classList.remove('scale-0', 'opacity-0');
        socialMenu.classList.add('scale-100', 'opacity-100');
        bubbleText.style.display = 'none';
    } else {
        closeSocialMenu();
        bubbleText.style.display = '';
        bubbleText.innerText = QUOTES[Math.floor(Math.random() * QUOTES.length)];
        bubbleText.style.opacity = '1';
        bubbleText.style.transform = 'translateY(0) scale(1)';
        setTimeout(() => {
            bubbleText.style.opacity = '';
            bubbleText.style.transform = '';
        }, 2500);
    }
});

function closeSocialMenu() {
    socialMenu.classList.remove('scale-100', 'opacity-100');
    socialMenu.classList.add('scale-0', 'opacity-0');
    setTimeout(() => {
        if (!isMenuOpen) socialMenu.classList.add('hidden');
    }, 300);
}

document.addEventListener('click', (e) => {
    if (isMenuOpen && !mascotContainer.contains(e.target)) {
        isMenuOpen = false;
        closeSocialMenu();
        bubbleText.style.display = '';
    }
    if (isEventsPanelOpen && mascotContainer && !mascotContainer.contains(e.target)) {
        closeEventsPanel();
    }
});

// ---- Countdown 面板 ----

function getUpcomingEvents(count = 6) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const today = new Date(currentYear, now.getMonth(), now.getDate());
    today.setHours(0, 0, 0, 0);
    const computed = [];

    (window.allEvents || []).forEach(e => {
        const monthRaw = e.Month || e.month;
        const dayRaw = e.Day || e.day;
        if (!monthRaw || !dayRaw) return;

        const month = parseInt(String(monthRaw).replace(/[^\d]/g, ''));
        const day = parseInt(String(dayRaw).replace(/[^\d]/g, ''));
        if (isNaN(month) || isNaN(day) || month < 1 || month > 12 || day < 1 || day > 31) return;

        let eventDate = new Date(currentYear, month - 1, day);
        eventDate.setHours(0, 0, 0, 0);
        if (eventDate < today) {
            eventDate = new Date(currentYear + 1, month - 1, day);
            eventDate.setHours(0, 0, 0, 0);
        }

        const diffTime = eventDate.getTime() - today.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        let tagStr = e.Type || e.Types || e.type || '节日·节气';
        if (Array.isArray(tagStr)) tagStr = tagStr.join(' / ');

        computed.push({
            name: e.Name || 'アンネームド',
            month, day,
            daysRemaining: diffDays,
            dateLabel: `${month}月${day}日`,
            type: tagStr,
            urgency: diffDays <= 3 ? 'urgent' : diffDays <= 14 ? 'soon' : diffDays <= 60 ? 'normal' : 'far'
        });
    });

    computed.sort((a, b) => a.daysRemaining - b.daysRemaining);
    return computed.slice(0, count);
}

function renderEventsPanel() {
    const listEl = document.getElementById('events-list');
    const refreshEl = document.getElementById('events-countdown-refresh');
    if (!listEl) return;

    const now = new Date();
    const events = getUpcomingEvents(6);

    if (refreshEl) {
        const timeStr = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
        refreshEl.textContent = `⏱ ${timeStr}`;
    }

    if (events.length === 0) {
        listEl.innerHTML = `<div class="events-empty-state">欸 近期没有预定事件惹<br>不如好好勉强一下</div>`;
        return;
    }

    function getEventIcon(type) {
        if (type.includes('Perfume')) return 'P³';
        if (type.includes('纪念日') || type.includes('記念日')) return '記';
        if (type.includes('生日') || type.includes('诞生日')) return '誕';
        if (type.includes('学习')) return '学';
        if (type.includes('生活')) return '生';
        if (type.includes('节日') || type.includes('節日')) return '節';
        return 'ネイル';
    }

    let html = '';
    events.forEach((ev, idx) => {
        const dayText = ev.daysRemaining === 0 ? 'きょう' :
                        ev.daysRemaining === 1 ? 'あした' :
                        `あと ${ev.daysRemaining} 日`;
        const icon = getEventIcon(ev.type);

        html += `
            <div class="event-countdown-item locate-event" data-month="${ev.month}" data-day="${ev.day}" style="animation-delay: ${idx * 0.06}s; cursor: pointer;">
                <span class="text-xs font-bold flex-shrink-0" style="width:18px;text-align:center">${icon}</span>
                <span class="countdown-event-name">${ev.name}</span>
                <span class="countdown-date-label">${ev.dateLabel}</span>
                <span class="countdown-badge ${ev.urgency}">${dayText}</span>
            </div>
        `;
    });

    listEl.innerHTML = html;

    listEl.querySelectorAll('.locate-event').forEach(el => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            const month = parseInt(el.getAttribute('data-month'));
            const day = parseInt(el.getAttribute('data-day'));
            if (!isNaN(month) && !isNaN(day)) {
                locateEvent(month, day);
            }
        });
    });
}

function toggleEventsPanel() {
    const panel = document.getElementById('events-panel');
    const socialMenu = document.getElementById('social-menu');
    const bubble = document.querySelector('.bubble');
    if (!panel) return;

    isEventsPanelOpen = !isEventsPanelOpen;

    if (isEventsPanelOpen) {
        socialMenu.classList.remove('scale-100', 'opacity-100');
        socialMenu.classList.add('scale-0', 'opacity-0');
        setTimeout(() => socialMenu.classList.add('hidden'), 300);
        if (bubble) bubble.style.display = 'none';
        renderEventsPanel();
        panel.classList.remove('hidden');
        void panel.offsetWidth;
        panel.classList.remove('scale-0', 'opacity-0');
        panel.classList.add('scale-100', 'opacity-100');
    } else {
        panel.classList.remove('scale-100', 'opacity-100');
        panel.classList.add('scale-0', 'opacity-0');
        setTimeout(() => {
            panel.classList.add('hidden');
            if (bubble) bubble.style.display = '';
        }, 300);
    }
}

function closeEventsPanel() {
    const panel = document.getElementById('events-panel');
    const bubble = document.querySelector('.bubble');
    if (!panel || panel.classList.contains('hidden')) return;
    isEventsPanelOpen = false;
    panel.classList.remove('scale-100', 'opacity-100');
    panel.classList.add('scale-0', 'opacity-0');
    setTimeout(() => {
        panel.classList.add('hidden');
        if (bubble) bubble.style.display = '';
    }, 300);
}

// countdown 点选：闪烁 2.5 秒，不做筛选
function locateEvent(month, day) {
    closeEventsPanel();

    const monthBlock = document.querySelector(`.month-block[data-month="${month}"]`);
    if (!monthBlock) return;

    const headerOffset = 120;
    const elementPosition = monthBlock.getBoundingClientRect().top;
    const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
    window.scrollTo({ top: offsetPosition, behavior: 'smooth' });

    monthBlock.querySelectorAll('.event-item').forEach(item => {
        const dayLabel = item.querySelector('.day-label');
        if (dayLabel && parseInt(dayLabel.textContent) === day) {
            item.style.transition = 'background 0.6s, box-shadow 0.6s';
            item.style.background = 'rgba(59, 130, 246, 0.15)';
            item.style.boxShadow = '0 0 0 2px rgba(59, 130, 246, 0.3)';
            item.style.borderRadius = '8px';
            setTimeout(() => {
                item.style.background = '';
                item.style.boxShadow = '';
            }, 2500);
        }
    });
}

function injectEventsToggleButton() {
    const mascotContainer = document.getElementById('mascot-container');
    if (!mascotContainer || document.getElementById('events-toggle-btn')) return;

    const btn = document.createElement('div');
    btn.id = 'events-toggle-btn';
    btn.className = 'absolute -top-1 -left-1 sm:-top-2 sm:-left-2 w-6 h-6 sm:w-7 sm:h-7 bg-blue-500 hover:bg-blue-600 text-white rounded-full flex items-center justify-center cursor-pointer shadow-lg transition-all duration-200 hover:scale-110 active:scale-95 z-10';
    btn.title = 'カウントダウン';
    btn.innerHTML = '<span class="text-xs sm:text-sm leading-none">⏱</span>';
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggleEventsPanel(); });
    mascotContainer.appendChild(btn);
}

function patchMascotClick() {
    const mascotImg = document.querySelector('#mascot-container img');
    if (mascotImg) {
        mascotImg.addEventListener('click', () => {
            if (isEventsPanelOpen) closeEventsPanel();
        });
    }
}
