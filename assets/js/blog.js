/* ===== 学习板块按需加载 =====
   study.js 有 60KB，但绝大多数人只看文章列表。改成第一次点「学习」/ 悬停按钮时再加载，
   首屏少一个脚本的下载和解析；加载完再补一次点击，行为和原来完全一致。 */
var _studyPromise = null;
function loadStudy() {
  if (window.__studyReady) return Promise.resolve();
  if (_studyPromise) return _studyPromise;
  _studyPromise = new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = '/assets/js/study.js?v=20261114a';
    s.async = true;
    s.onload = function () { window.__studyReady = true; resolve(); };
    s.onerror = function () { _studyPromise = null; reject(new Error('学习板块加载失败')); };
    document.head.appendChild(s);
  });
  return _studyPromise;
}
window.loadStudy = loadStudy;

/* ===== 启动 ===== */
document.addEventListener('DOMContentLoaded', function () {
  loadPosts();
  loadEdit();
  bindSearch();

  var seg = document.getElementById('blog-seg');
  if (seg) {
    var studyBtn = seg.querySelector('button[data-view="study"]');
    var wantsStudy = false;
    try {
      wantsStudy = new URLSearchParams(location.search).get('view') === 'study'
        || location.hash === '#study'
        || localStorage.getItem('blog-seg') === 'study';
    } catch (e) {}
    if (wantsStudy) loadStudy();
    if (studyBtn) {
      ['mouseenter', 'focus', 'touchstart'].forEach(function (evt) {
        studyBtn.addEventListener(evt, loadStudy, { passive: true });
      });
    }
    seg.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-view]') : null;
      if (!b || b.getAttribute('data-view') !== 'study' || window.__studyReady) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      var old = b.textContent;
      b.textContent = '加载中…';
      b.disabled = true;
      loadStudy().then(function () {
        b.disabled = false;
        b.textContent = old;
        b.click();
      }).catch(function () {
        b.disabled = false;
        b.textContent = old;
      });
    }, true);
  }

  var mc = document.getElementById('mascot-container');
  if (mc) mc.addEventListener('click', function (e) {
    if (e.target.closest('#stats-panel, #social-menu, #events-panel, .bubble, .ml-gear, #wr-style-btn')) return;
    if (!e.target.closest('.ml-pet, img.mascot-interactive')) return;
    e.stopPropagation();
    toggleStats();
  });
  document.addEventListener('click', function (e) {
    var sp = document.getElementById('stats-panel');
    var mc = document.getElementById('mascot-container');
    if (sp && !sp.classList.contains('hidden') && mc && !mc.contains(e.target)) toggleStats();
  });
});
