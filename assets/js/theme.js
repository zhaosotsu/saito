// 主题切换：从按钮位置圆形揭开 / 收回（支持 View Transition 的浏览器）
(function () {
    var themeToggleBtn = document.getElementById('themeToggle');
    var themeIcon = document.getElementById('themeIcon');
    var html = document.documentElement;

    if (localStorage.theme === 'light' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: light)').matches)) {
        html.classList.remove('dark');
        if (themeIcon) themeIcon.innerText = 'ライト';
    } else {
        html.classList.add('dark');
        if (themeIcon) themeIcon.innerText = 'ダーク';
    }

    function paint(dark) {
        if (dark) {
            html.classList.add('dark');
            localStorage.theme = 'dark';
            if (themeIcon) themeIcon.innerText = 'ダーク';
        } else {
            html.classList.remove('dark');
            localStorage.theme = 'light';
            if (themeIcon) themeIcon.innerText = 'ライト';
        }
    }

    if (!themeToggleBtn) return;

    themeToggleBtn.addEventListener('click', function () {
        var dark = !html.classList.contains('dark');
        var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!document.startViewTransition || reduce) {
            paint(dark);
            return;
        }

        var r = themeToggleBtn.getBoundingClientRect();
        var x = r.left + r.width / 2;
        var y = r.top + r.height / 2;
        var radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
        var vt;
        try {
            vt = document.startViewTransition(function () { paint(dark); });
        } catch (e) {
            paint(dark);
            return;
        }
        vt.ready.then(function () {
            html.animate(
                [{ clipPath: 'circle(0px at ' + x + 'px ' + y + 'px)' },
                 { clipPath: 'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)' }],
                { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' }
            );
        }).catch(function () {});
    });
})();
