import './ike-config.js';
import './ike-wiki.js';
import './ike-ranking.js';

// 主题切换逻辑
(function() {
    const themeToggleBtn = document.getElementById('themeToggle');
    const themeIcon = document.getElementById('themeIcon');
    const html = document.documentElement;

    if (localStorage.theme === 'light' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: light)').matches)) {
        html.classList.remove('dark');
        themeIcon.innerText = 'ライト';
    } else {
        html.classList.add('dark');
        themeIcon.innerText = 'ダーク';
    }

    themeToggleBtn.addEventListener('click', () => {
        if (html.classList.contains('dark')) {
            html.classList.remove('dark');
            localStorage.theme = 'light';
            themeIcon.innerText = 'ライト';
        } else {
            html.classList.add('dark');
            localStorage.theme = 'dark';
            themeIcon.innerText = 'ダーク';
        }
    });
})();
