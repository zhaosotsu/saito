/* ===== footer.js — Notion 数据驱动的页脚组件 ===== */
(function () {
  'use strict';

  function esc(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  function buildFooter(d) {
    var html = '<div class="max-w-6xl mx-auto px-6 py-10">';

    html += '<div class="grid grid-cols-1 md:grid-cols-4 gap-8 mb-10 border-b border-gray-100 dark:border-gray-800/50 pb-10">';

    (d.sections || []).forEach(function (sec) {
      html += '<div class="col-span-1">';
      html += '<h4 class="text-sm font-bold text-gray-800 dark:text-gray-200 mb-4 flex items-center gap-2"><span class="w-1 h-3 bg-blue-500 rounded"></span> ' + esc(sec.name) + '</h4>';
      html += '<ul class="space-y-2.5 text-xs text-gray-500 dark:text-gray-400">';
      (sec.items || []).forEach(function (it) {
        if (it.url) {
          html += '<li><a href="' + esc(it.url) + '" target="_blank" rel="noopener" class="hover:text-blue-500 transition-colors">' + esc(it.label) + '</a></li>';
        } else {
          html += '<li>' + esc(it.label) + '</li>';
        }
      });
      html += '</ul></div>';
    });

    html += '<div class="col-span-1 border-l-0 md:border-l border-gray-100 dark:border-gray-800 md:pl-8">';
    html += '<h4 class="text-sm font-bold text-gray-800 dark:text-gray-200 mb-4">' + esc(d.intro.title) + '</h4>';
    html += '<p class="text-[11px] text-gray-400 dark:text-gray-500 leading-relaxed">' + esc(d.intro.text) + '</p>';
    html += '</div>';

    html += '</div>';

    html += '<div class="flex flex-col items-center justify-center text-center space-y-3">';
    html += '<div class="flex flex-wrap justify-center gap-4 text-[11px] text-gray-500 dark:text-gray-400">';
    (d.footer || []).forEach(function (it, i) {
      if (i > 0) html += '<span class="hidden md:inline text-gray-300 dark:text-gray-700">|</span>';
      if (it.url) {
        html += '<a href="' + esc(it.url) + '" target="_blank" rel="noopener" class="hover:text-gray-800 dark:hover:text-gray-200 transition-colors">' + esc(it.label) + '</a>';
      } else {
        html += '<span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-red-400 opacity-80"></span> ' + esc(it.label) + '</span>';
      }
    });
    html += '</div>';
    html += '<div class="text-[10px] text-gray-400 dark:text-gray-600 font-mono tracking-wider mt-2">&copy; 2022 - 2026 ZHAOSOTSU. ALL RIGHTS RESERVED.</div>';
    html += '</div>';

    html += '</div>';
    return html;
  }

  function render(container) {
    if (!container) return;
    container.innerHTML = '<div class="text-center py-6 text-xs font-mono text-gray-400 dark:text-gray-600">Loading footer...</div>';
    fetch('/api/footer')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.ok) container.innerHTML = buildFooter(d);
        else container.innerHTML = '<div class="text-center py-6 text-xs font-mono text-gray-400 dark:text-gray-600">' + esc(d.error || 'footer error') + '</div>';
      })
      .catch(function () {
        container.innerHTML = '<div class="text-center py-6 text-xs font-mono text-gray-400 dark:text-gray-600">footer failed</div>';
      });
  }

  window.FOOTER = { render: render };

  document.addEventListener('DOMContentLoaded', function () {
    var c = document.getElementById('site-footer');
    if (c) render(c);
  });
})();
