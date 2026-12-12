// ike-mascot.js - 看板娘交互 + 生日倒计时面板（照搬首页逻辑）

(function() {
    const mascotContainer = document.getElementById('mascot-container');
    const mascotImg = mascotContainer.querySelector('img');
    const bubbleText = mascotContainer.querySelector('.bubble');
    const socialMenu = document.getElementById('social-menu');
    const eventsPanel = document.getElementById('events-panel');
    const eventsList = document.getElementById('events-list');
    const refreshEl = document.getElementById('events-countdown-refresh');
    const eventsToggleBtn = document.getElementById('events-toggle-btn');

    let isMenuOpen = false;
    let isEventsPanelOpen = false;

    // 语录（保留原来的）
    const QUOTES = [
        "今日もイケメンを調査中...",
        "このランキング、なかなか厳しいですね",
        "皇贵妃クラスは別格だわ〜",
        "廃妃リスト、伸びてまいりました🙏",
        "全員まとめて御曹司コレクション",
        "推しはいますか？ワタシは全員推し💅"
    ];

    // ---------- 工具函数 ----------

    function closeSocialMenu() {
        socialMenu.classList.remove('scale-100', 'opacity-100');
        socialMenu.classList.add('scale-0', 'opacity-0');
        setTimeout(() => {
            if (!isMenuOpen) socialMenu.classList.add('hidden');
        }, 300);
    }

    function closeEventsPanel() {
        if (eventsPanel.classList.contains('hidden')) return;
        isEventsPanelOpen = false;
        eventsPanel.classList.remove('scale-100', 'opacity-100');
        eventsPanel.classList.add('scale-0', 'opacity-0');
        setTimeout(() => {
            eventsPanel.classList.add('hidden');
            if (bubbleText) bubbleText.style.display = '';
        }, 300);
    }

    function getUpcomingBirthdays(count = 6) {
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        today.setHours(0, 0, 0, 0);

        const data = window.allIkemenData || [];
        const events = [];

        data.forEach(person => {
            const bd = person.birthday;
            if (!bd) return;
            const birth = new Date(bd);
            if (isNaN(birth.getTime())) return;

            const month = birth.getMonth() + 1;
            const day = birth.getDate();

            let target = new Date(now.getFullYear(), birth.getMonth(), birth.getDate());
            target.setHours(0, 0, 0, 0);
            if (target < today) {
                target = new Date(now.getFullYear() + 1, birth.getMonth(), birth.getDate());
                target.setHours(0, 0, 0, 0);
            }

            const diffTime = target.getTime() - today.getTime();
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            events.push({
                name: person.name || '???',
                nameKey: (person.name || '').toLowerCase(),
                month, day,
                daysRemaining: diffDays,
                dateLabel: `${month}月${day}日`,
                type: person.type || '角色',
                urgency: diffDays <= 3 ? 'urgent' : diffDays <= 14 ? 'soon' : diffDays <= 60 ? 'normal' : 'far'
            });
        });

        events.sort((a, b) => a.daysRemaining - b.daysRemaining);
        return events.slice(0, count);
    }

    function getEventIcon(type) {
        if (type.includes('A+') || type.includes('皇贵妃')) return 'A+';
        if (type.includes('A') || type.includes('贵妃')) return 'A';
        if (type.includes('B') || type.includes('嫔')) return 'B';
        if (type.includes('C') || type.includes('贵人')) return 'C';
        if (type.includes('E') || type.includes('废妃')) return 'E';
        return '誕';
    }

    function renderEventsPanel() {
        const now = new Date();
        if (refreshEl) {
            refreshEl.textContent = `⏱ ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        }

        const events = getUpcomingBirthdays(6);

        if (events.length === 0) {
            eventsList.innerHTML = '<div class="events-empty-state">暂无生日数据</div>';
            return;
        }

        let html = '';
        events.forEach((ev, idx) => {
            const dayText = ev.daysRemaining === 0 ? '今日' :
                            ev.daysRemaining === 1 ? '明日' :
                            `あと ${ev.daysRemaining}日`;
            const icon = getEventIcon(ev.type);

            html += `
                <div class="event-countdown-item locate-birthday" data-name="${ev.nameKey}" style="animation-delay: ${idx * 0.06}s">
                    <span class="text-xs font-bold flex-shrink-0" style="width:20px;text-align:center">${icon}</span>
                    <span class="countdown-event-name">${ev.name}</span>
                    <span class="countdown-date-label">${ev.dateLabel}</span>
                    <span class="countdown-badge ${ev.urgency}">${dayText}</span>
                </div>
            `;
        });

        eventsList.innerHTML = html;

        eventsList.querySelectorAll('.locate-birthday').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const nameKey = el.getAttribute('data-name');
                closeEventsPanel();

                const targetItem = document.querySelector(`.ikemen-item[data-name="${nameKey}"]`);
                if (targetItem) {
                    targetItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    targetItem.style.background = 'rgba(251, 191, 36, 0.15)';
                    targetItem.style.boxShadow = '0 0 0 2px rgba(251, 191, 36, 0.3)';
                    setTimeout(() => {
                        targetItem.style.background = '';
                        targetItem.style.boxShadow = '';
                    }, 2500);
                } else {
                    // 找不到时，尝试用搜索框
                    const searchInput = document.getElementById('rankSearch');
                    if (searchInput) {
                        searchInput.value = el.querySelector('.countdown-event-name').textContent;
                        searchInput.dispatchEvent(new Event('input'));
                    }
                }
            });
        });
    }

    function toggleEventsPanel() {
        if (!eventsPanel) return;

        isEventsPanelOpen = !isEventsPanelOpen;

        if (isEventsPanelOpen) {
            // 强制关闭社交菜单
            if (isMenuOpen) {
                isMenuOpen = false;
                closeSocialMenu();
            }
            if (bubbleText) bubbleText.style.display = 'none';

            renderEventsPanel();

            eventsPanel.classList.remove('hidden');
            void eventsPanel.offsetWidth;
            eventsPanel.classList.remove('scale-0', 'opacity-0');
            eventsPanel.classList.add('scale-100', 'opacity-100');
        } else {
            eventsPanel.classList.remove('scale-100', 'opacity-100');
            eventsPanel.classList.add('scale-0', 'opacity-0');
            setTimeout(() => {
                eventsPanel.classList.add('hidden');
                if (bubbleText) bubbleText.style.display = '';
            }, 300);
        }
    }

    // ---------- 初始化事件 ----------

    // 点击头像 → 社交菜单
    mascotImg.addEventListener('click', (e) => {
        e.stopPropagation();
        mascotImg.style.transform = 'scale(0.9)';
        setTimeout(() => { mascotImg.style.transform = ''; }, 150);

        // 如果事件面板开着，先关掉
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
            if (bubbleText) bubbleText.style.display = 'none';
        } else {
            closeSocialMenu();
            if (bubbleText) {
                bubbleText.style.display = '';
                bubbleText.innerText = QUOTES[Math.floor(Math.random() * QUOTES.length)];
                bubbleText.style.opacity = '1';
                bubbleText.style.transform = 'translateY(0) scale(1)';
                setTimeout(() => {
                    bubbleText.style.opacity = '';
                    bubbleText.style.transform = '';
                }, 2500);
            }
        }
    });

    // 点击倒计时按钮 → 面板
    if (eventsToggleBtn) {
        eventsToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleEventsPanel();
        });
    }

    // 点击页面其它区域关闭所有浮层
    document.addEventListener('click', (e) => {
        if (!mascotContainer.contains(e.target)) {
            if (isMenuOpen) {
                isMenuOpen = false;
                closeSocialMenu();
                if (bubbleText) bubbleText.style.display = '';
            }
            if (isEventsPanelOpen) {
                closeEventsPanel();
            }
        }
    });

})();
