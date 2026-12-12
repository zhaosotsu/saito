// Search and Filter logic
window.activeTag = window.activeTag || null;
window.activeDaySelection = window.activeDaySelection || {};

const searchInput = document.getElementById('searchInput');
const filterState = document.getElementById('filterState');
const activeTagLabel = document.getElementById('activeTagLabel');
const noResults = document.getElementById('no-results');

function clearAllFilters() {
    window.activeTag = null;
    window.activeDaySelection = {};
    if (searchInput) searchInput.value = '';
    if (filterState) {
        filterState.style.maxHeight = '0';
        filterState.style.opacity = '0';
    }
    document.querySelectorAll('.day-btn.active').forEach(btn => btn.classList.remove('active'));
    runFilters();
}

window.setTagFilter = function(tagName) {
    window.activeTag = tagName;
    if (filterState) {
        filterState.style.maxHeight = '50px';
        filterState.style.opacity = '1';
    }
    if (activeTagLabel) activeTagLabel.innerText = tagName;
    runFilters();
    window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.clearTagFilter = clearAllFilters;

window.runFilters = function runFilters() {
    const query = searchInput ? searchInput.value.toLowerCase().trim() : '';
    let hasVisibleItemGlobal = false;
    const monthBlocks = document.querySelectorAll('.month-block');

    monthBlocks.forEach(block => {
        const items = block.querySelectorAll('.event-item');
        const emptyHint = block.querySelector('.empty-hint');
        let hasVisibleItemInMonth = false;

        items.forEach(item => {
            const textContent = item.innerText.toLowerCase();

            const matchQuery = query === '' || textContent.includes(query);
            const matchTag = window.activeTag === null || textContent.includes(window.activeTag.toLowerCase());

            if (matchQuery && matchTag) {
                item.style.setProperty('display', 'flex', 'important');
                hasVisibleItemInMonth = true;
                hasVisibleItemGlobal = true;
            } else {
                item.style.setProperty('display', 'none', 'important');
            }
        });

        if (hasVisibleItemInMonth) {
            if (emptyHint) emptyHint.style.setProperty('display', 'none', 'important');
        } else {
            if (query !== '' || window.activeTag !== null) {
                if (emptyHint) emptyHint.style.setProperty('display', 'block', 'important');
            } else {
                if (emptyHint) emptyHint.style.setProperty('display', 'none', 'important');
            }
        }
    });

    if (noResults) {
        noResults.style.display = (!hasVisibleItemGlobal && (query !== '' || window.activeTag !== null)) ? 'block' : 'none';
    }
};

if (searchInput) {
    /* ★ 2026-11-11：这里以前直接把 `window.runFilters` 的函数引用交给 addEventListener，
       而 calendar-views.js 之后才用同一名字换成「整块重渲染」的实现 —— 绑定的是旧引用，
       于是每敲一个字都会先用旧逻辑把行改成 display:flex（新版事件行是 grid），闪一下再重渲染。
       现在：新版渲染器在（`renderCurrentView`）就**完全交给它**（自带 120ms 防抖 + 过渡动画），
       只有没加载日历模块时才退回旧的逐行显示 / 隐藏逻辑。 */
    searchInput.addEventListener('input', function () {
        if (typeof window.renderCurrentView === 'function') return;
        if (typeof window.runFilters === 'function') window.runFilters();
    });
}
