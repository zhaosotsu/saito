/* ===== 全局状态 ===== */
var allPosts = [];
var EDIT_SLUG = new URLSearchParams(window.location.search).get('edit') || '';
var allTags = [];
var activeTag = '';
var activeKw = '';
var LOAD_TIME = Date.now();
var PAGE_SIZE = 10;
var currentPage = 1;
var totalPages = 1;

/* ===== 小工具 ===== */
function esc(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

function weekdayCN(ymd) {
  var d = new Date(ymd + 'T00:00:00Z');
  var w = ['日', '月', '火', '水', '木', '金', '土'];
  return w[d.getUTCDay()];
}

var TAG_COLORS = ['tag-fest', 'tag-memo', 'tag-perf', 'tag-bday', 'tag-life'];
function tagColor(t) {
  var h = 0;
  for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 997;
  return TAG_COLORS[h % TAG_COLORS.length];
}

function tagBtn(t) {
  var cls = 'tag ' + tagColor(t) + (t === activeTag ? ' tag-active' : '');
  return '<button type="button" class="' + cls + '" onclick="window.toggleTag(\'' + esc(t).replace(/'/g, "\\'") + '\')">' + esc(t) + '</button>';
}
