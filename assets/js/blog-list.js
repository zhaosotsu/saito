/* ===== 列表 / 翻页 / 归档 / 标签 / 搜索 ===== */

/* ★ 2026-11-11：百科条目默认不进主列表 —— 它们有自己的专区（/blog?tag=百科 + 首页「百科專區」书架），
   混在文章流里既重复、又因为多数没有封面而难看。切到「百科」标签时照常显示。 */
var HIDE_WIKI_IN_LIST = true;

/* 没封面时的「生成封面」色相：按第一个标签取，实在没有就按 slug 稳定取一个。
   ★ 2026-11-12：以前是「渐变 + 高饱和」，用户说丑；现在只借一点点色味。 */
var GEN_HUES = {
  '二十四节气': 158,
  '节气':    158,
  'Perfume': 282,
  '記念日':  24,
  '生活':    214,
  '学习':    176
};
function genHue(p) {
  var tags = p.tags || [];
  for (var i = 0; i < tags.length; i++) if (GEN_HUES[tags[i]]) return GEN_HUES[tags[i]];
  /* 没有命中标签就按 slug 稳定取一个色相，同一篇每次都一样 */
  var s = String(p.slug || p.title || ''), h = 0;
  for (var k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) % 360;
  return 210 + (h % 40) - 20;
}

/* 列表缩略图：原图动辄 3–7MB（手机直出），但卡片只显示 112px。
   走 wsrv.nl 的按需缩放，一张约 20–60KB；服务失败时 onerror 会回退原图，不会丢图。
   ★ 2026-11-16：不再裁成固定 480×320 —— 瀑布流要靠真实宽高比撑开卡片，
   裁成同一个比例后所有卡片一样高，看起来就像普通三列网格。 */
function thumbSrc(u) {
  var s = String(u || '').trim();
  if (!s || /^(?:data|blob):/i.test(s)) return s;
  if (!/^https?:\/\//i.test(s)) {
    if (s.charAt(0) === '/') s = location.origin + s;
    else return s;
  }
  if (/wsrv\.nl/i.test(s)) return s;
  return 'https://wsrv.nl/?url=' + encodeURIComponent(s) + '&w=480&h=720&fit=inside&output=webp&q=72&we';
}

/* 把图片真实比例写到卡片上；极端长图 / 超宽图做一点限制，避免一张图占满整列。 */
function setCardRatio(thumb, img) {
  if (!thumb || !img || !img.naturalWidth || !img.naturalHeight) return;
  var ar = img.naturalWidth / img.naturalHeight;
  ar = Math.max(0.72, Math.min(1.6, ar));
  thumb.style.setProperty('--ar', ar);
}

function cardHTML(p) {
  var no = String(p.no === null || p.no === undefined ? '--' : p.no).padStart(3, '0');

  /* ---- 置顶 / 精华：实心小方块，单个汉字，无图标 ---- */
  var marks = '';
  if (p.pinned)  marks += '<span class="pc-mk pc-mk-top" title="置顶">顶</span>';
  if (p.starred) marks += '<span class="pc-mk pc-mk-star" title="精华">精</span>';

  /* ---- 封面（只留编号贴右下角）----
     有真图就用真图（服务端会优先拿正文里的第一张图当天封面）；
     实在没有才生成一块低饱和的纸底，不画渐变。 */
  var thumb;
  if (p.cover) {
    thumb = '<div class="pc-thumb">'
          +   '<img src="' + esc(thumbSrc(p.cover)) + '" data-orig="' + esc(p.cover) + '"'
          +     ' alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"'
          +     ' onerror="this.onerror=null;this.src=this.dataset.orig">'
          +   '<span class="pc-no">' + no + '</span>'
          + '</div>';
  } else {
    var ch = String(p.title || '').trim().charAt(0) || '·';
    /* 百科条目没有正文图时，站里本来就有约定好的「アー写」：/assets/img/wiki/<slug>.jpg。
       先铺生成底，把这张图盖上去；图不存在就 onerror 自己摘掉，露出底下的纸底。 */
    var isWiki = (p.tags || []).indexOf('百科') >= 0;
    var probe = isWiki
      ? '<img class="pc-wiki-probe" src="/assets/img/wiki/' + encodeURIComponent(p.slug) + '.jpg"'
        + ' alt="" loading="lazy" onerror="this.remove()">'
      : '';
    thumb = '<div class="pc-thumb pc-thumb-gen" style="--gen-h:' + genHue(p) + '">'
          +   probe
          +   '<span class="pc-gen-ch">' + esc(ch) + '</span>'
          +   '<span class="pc-no">' + no + '</span>'
          + '</div>';
  }

  /* ---- 元信息：4 组，组间由 CSS 自动加淡竖线 ---- */
  var meta = '';
  if (p.location) meta += '<span class="pc-m">发布自 ' + esc(p.location) + '</span>';
  if (p.date)     meta += '<span class="pc-m">' + esc(p.date) + ' · ' + weekdayCN(p.date) + '曜日</span>';
  if (p.author)   meta += '<span class="pc-m">' + esc(p.author) + '</span>';
  meta += '<span class="pc-m">评论 ' + (p.comments || 0) + '</span>';

  /* ---- 右侧：标签 + 分享 ---- */
  var right = (p.tags && p.tags.length ? p.tags.map(tagBtn).join(' ') : '')
            + '<button type="button" class="pc-share" title="分享" '
            + 'onclick="openShare({title:\'' + esc(p.title).replace(/'/g, "\\'") + '\','
            +   'desc:\'' + esc(p.desc || '').replace(/'/g, "\\'") + '\','
            +   'cover:\'' + esc(p.cover || '').replace(/'/g, "\\'") + '\','
            +   'url:\'' + '/blog/' + encodeURIComponent(p.slug) + '\'})">'
            + '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" '
            +   'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
            +   '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>'
            +   '<path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>'
            + '</svg><span>分享</span></button>';

  return (
    '<div class="card-in pc-card">'
    + thumb
    + '<div class="pc-main">'
    +   '<div class="pc-head">'
    +     '<a href="/blog/' + encodeURIComponent(p.slug) + '" class="pc-titlelink">'
    +       '<h3 class="pc-title">' + esc(p.title) + '</h3>'
    +     '</a>'
    +     (marks ? '<span class="pc-mks">' + marks + '</span>' : '')
    +   '</div>'
    +   (p.desc ? '<p class="pc-desc">' + esc(p.desc) + '</p>' : '')
    +   '<div class="pc-foot">'
    +     '<div class="pc-metas">' + meta + '</div>'
    +     '<div class="pc-right">' + right + '</div>'
    +   '</div>'
    + '</div>'
    + '</div>'
  );
}

function getFiltered() {
  return allPosts.filter(function (p) {
    /* 默认列表不显示百科条目；按标签 / 关键词找的时候照常放行 */
    if (HIDE_WIKI_IN_LIST && !activeTag && !activeKw &&
        (p.tags || []).indexOf('百科') !== -1) return false;
    if (activeTag && (p.tags || []).indexOf(activeTag) === -1) return false;
    if (activeKw) {
      var hit = (p.title || '').toLowerCase().indexOf(activeKw) !== -1 ||
                (p.desc || '').toLowerCase().indexOf(activeKw) !== -1 ||
                String(p.no === null || p.no === undefined ? '' : p.no).indexOf(activeKw) !== -1 ||
                (p.tags || []).some(function (t) { return t.toLowerCase().indexOf(activeKw) !== -1; });
      if (!hit) return false;
    }
    return true;
  });
}

function renderPosts() {
  var box = document.getElementById('posts');
  var empty = document.getElementById('empty');
  if (!box) return;
  if (empty) empty.classList.add('hidden');
  var list = getFiltered();
  totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  var start = (currentPage - 1) * PAGE_SIZE;
  var shown = list.slice(start, start + PAGE_SIZE);
  if (!shown.length) {
    box.innerHTML = '';
    if (empty) {
      empty.classList.remove('hidden');
      /* 百科专区 / 普通标签分开说话：空着的时候告诉站长怎么把条目发出来 */
      if (activeTag === '百科') {
        empty.textContent = '百科專區還沒收錄條目 · 發一篇文章並打上「百科」標籤，首頁和這裡都會出現它';
      } else if (activeTag) {
        empty.textContent = '這個標籤下還沒有文章';
      } else {
        empty.textContent = '没有相关动态惹 / No Posts Available';
      }
    }
  } else {
    box.innerHTML = shown.map(cardHTML).join('');
  }
  renderPager(list.length);
}

function renderPager(total) {
  var pg = document.getElementById('pager');
  if (!pg) return;
  if (total <= PAGE_SIZE) { pg.innerHTML = ''; return; }
  var cls = 'px-2.5 py-1 rounded-lg text-xs font-mono border border-gray-200 dark:border-gray-800 text-gray-500 dark:text-gray-400 hover:text-blue-500 hover:border-blue-300 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
  var curCls = 'pg-on px-2.5 py-1 rounded-lg text-xs font-mono border border-blue-500 bg-blue-500 text-white';
  var html = '';
  html += '<button onclick="window.gotoPage(' + (currentPage - 1) + ')" class="' + cls + '"' + (currentPage <= 1 ? ' disabled' : '') + '>‹ 上一页</button>';
  var startP = Math.max(1, currentPage - 2);
  var endP = Math.min(totalPages, currentPage + 2);
  for (var i = startP; i <= endP; i++) {
    html += '<button onclick="window.gotoPage(' + i + ')" class="' + (i === currentPage ? curCls : cls) + '">' + i + '</button>';
  }
  html += '<button onclick="window.gotoPage(' + (currentPage + 1) + ')" class="' + cls + '"' + (currentPage >= totalPages ? ' disabled' : '') + '>下一页 ›</button>';
  html += '<span class="text-[10px] font-mono text-gray-400 dark:text-gray-600">' + currentPage + ' / ' + totalPages + '</span>';
  pg.innerHTML = html;
}

function gotoPage(p) {
  currentPage = Math.max(1, Math.min(p, totalPages));
  renderPosts();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderTagCloud() {
  var box = document.getElementById('tag-cloud');
  if (!box) return;
  if (!allTags.length) { box.innerHTML = ''; return; }
  box.innerHTML = allTags.map(function (t) {
    var cls = 'tag ' + tagColor(t) + (t === activeTag ? ' tag-active' : '');
    return '<button type="button" onclick="window.toggleTag(\'' + esc(t).replace(/'/g, "\\'") + '\')" class="' + cls + '">' + esc(t) + '</button>';
  }).join('');
}

function renderArchive() {
  var box = document.getElementById('archive');
  if (!box) return;
  var sorted = allPosts.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
  var groups = {};
  sorted.forEach(function (p) {
    var ym = (p.date || '').slice(0, 7);
    if (!groups[ym]) groups[ym] = [];
    groups[ym].push(p);
  });
  var html = '';
  Object.keys(groups).sort().reverse().forEach(function (ym) {
    var list = groups[ym];
    html += '<div class="archive-month">' +
      '<h3 class="archive-title">' + ym.replace('-', ' 年 ') + ' 月 <span class="text-gray-400 dark:text-gray-600">(' + list.length + ')</span></h3>' +
      '<div class="space-y-1">';
    list.forEach(function (p) {
      html += '<a href="/blog/' + encodeURIComponent(p.slug) + '" class="archive-item">' +
        '<span class="archive-no">' + String(p.no ?? '--').padStart(3, '0') + '</span>' +
        '<span class="truncate">' + esc(p.title) + '</span>' +
      '</a>';
    });
    html += '</div></div>';
  });
  box.innerHTML = html;
}

function toggleArchive() {
  var ar = document.getElementById('archive');
  var ps = document.getElementById('posts');
  var pg = document.getElementById('pager');
  var btn = document.getElementById('archive-btn');
  if (!ar || !ps || !btn) return;
  if (ar._busy) return;
  ar._busy = true;

  var toArchive = ar.classList.contains('hidden');
  var outEl = toArchive ? ps : ar;
  var inEl  = toArchive ? ar : ps;

  /* 1) 旧的：淡出 + 上移 */
  outEl.classList.add('ba-out');
  if (pg) pg.classList.add('ba-out');

  setTimeout(function () {
    outEl.classList.add('hidden');
    outEl.classList.remove('ba-out');
    if (pg) { pg.classList.add('hidden'); pg.classList.remove('ba-out'); }

    /* 2) 新的：生成内容后淡入 + 上滑 */
    if (toArchive) renderArchive();

    inEl.classList.remove('hidden');
    inEl.classList.remove('arch-in');
    void inEl.offsetWidth;
    inEl.classList.add('ba-in');
    if (toArchive) inEl.classList.add('arch-in');

    btn.textContent = toArchive ? '返回' : '归档';
    btn.classList.toggle('on', toArchive);

    setTimeout(function () {
      inEl.classList.remove('ba-in');
      if (pg && !toArchive) pg.classList.remove('hidden');
      ar._busy = false;
    }, 360);
  }, 180);
}

function loadPosts() {
  var loading = document.getElementById('loading');
  fetch('/api/blog')
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (loading) loading.style.display = 'none';
      allPosts = d.posts || [];
      allTags = d.allTags || [];
      if (window.wrRefreshFormats) window.wrRefreshFormats();
      initQuery();                 /* ★ 先把 ?tag= / ?q= 落进筛选，再渲染 */
      renderTagCloud();
      renderPosts();
    })
    .catch(function () { if (loading) loading.textContent = '加载失败'; });
}

/* ★ 专题深链：/blog?tag=运动会 直接筛出该标签（筛选本来就是本地内存过滤）
   ★ 反过来，点标签 / 清标签也同步回地址栏，方便直接复制成「专题链接」。 */
function initQuery() {
  try {
    var q = new URLSearchParams(location.search);
    var t = q.get('tag');
    if (t) activeTag = t;
    var kw = q.get('q');
    if (kw) {
      activeKw = kw.toLowerCase();
      var input = document.getElementById('searchInput');
      if (input) input.value = kw;
    }
  } catch (e) {}
}
function syncQuery() {
  try {
    var u = new URL(location.href);
    if (activeTag) u.searchParams.set('tag', activeTag);
    else u.searchParams.delete('tag');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  } catch (e) {}
}

function bindSearch() {
  var input = document.getElementById('searchInput');
  if (!input) return;
  input.addEventListener('input', function () {
    activeKw = this.value.trim().toLowerCase();
    currentPage = 1;
    renderPosts();
  });
}

window.gotoPage = gotoPage;
window.toggleArchive = toggleArchive;
window.toggleTag = function (t) { activeTag = (activeTag === t) ? '' : t; currentPage = 1; syncQuery(); renderTagCloud(); renderPosts(); };
window.clearTag = function () { activeTag = ''; currentPage = 1; syncQuery(); renderTagCloud(); renderPosts(); };

/* ===== 视图切换：列表 / 瀑布 ===== */
var VIEW = 'list';
try { VIEW = localStorage.getItem('blog-view') || 'list'; } catch (e) {}

function refreshRatios() {
  var box = document.getElementById('posts');
  if (!box || !box.classList.contains('grid-mode')) return;
  var imgs = box.querySelectorAll('.pc-thumb img');
  for (var i = 0; i < imgs.length; i++) {
    var im = imgs[i];
    if (im.complete) setCardRatio(im.parentNode, im);
  }
}

function applyView(v) {
  VIEW = (v === 'grid') ? 'grid' : 'list';
  try { localStorage.setItem('blog-view', VIEW); } catch (e) {}

  var box = document.getElementById('posts');
  if (box) box.classList.toggle('grid-mode', VIEW === 'grid');

  /* 分段按钮 [列表 | 瀑布]：当前样式高亮 */
  var seg = document.getElementById('view-seg-blog');
  if (seg) {
    seg.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-view') === VIEW);
    });
  }

  renderPosts();
  refreshRatios();
}
window.applyView = applyView;

/* 图片加载完后按真实比例撑开（懒加载的也能捕获） */
document.addEventListener('load', function (e) {
  var img = e.target;
  if (!img || img.tagName !== 'IMG') return;
  var box = img.parentNode;
  if (!box || !box.classList || !box.classList.contains('pc-thumb')) return;
  var posts = document.getElementById('posts');
  if (!posts || !posts.classList.contains('grid-mode')) return;
  setCardRatio(box, img);
}, true);

/* 首次应用 */
applyView(VIEW);
/* ===== 文章卡片 v2 样式 ===== */
(function () {
  if (document.getElementById('pcv2-css')) return;
  var s = document.createElement('style');
  s.id = 'pcv2-css';
  s.textContent = [
    /* ---- 卡片 ---- */
    '.pc-card{display:flex;align-items:center;gap:14px;padding:14px 16px;',
    'border-radius:14px;background:#fff;border:1px solid #e8eaed;',
    'box-shadow:0 1px 2px rgba(16,24,40,.04);',
    'transition:border-color .2s cubic-bezier(.22,1,.36,1),box-shadow .22s cubic-bezier(.22,1,.36,1),transform .22s cubic-bezier(.22,1,.36,1)}',
    '.dark .pc-card{background:#171717;border-color:#262626;box-shadow:0 1px 2px rgba(0,0,0,.3)}',
    '.pc-card:hover{transform:translateY(-1px);border-color:#c7d2fe;box-shadow:0 8px 24px rgba(16,24,40,.08)}',
    '.dark .pc-card:hover{border-color:#3a3a3a;box-shadow:0 8px 24px rgba(0,0,0,.45)}',

    /* ---- 封面 ---- */
    '.pc-thumb{position:relative;flex-shrink:0;width:120px;height:76px;',
    'border-radius:10px;overflow:hidden;background:#f3f4f6;border:1px solid #eceef1}',
    '.dark .pc-thumb{background:#212121;border-color:#2a2a2a}',
    '.pc-thumb img{width:100%;height:100%;object-fit:cover;display:block;',
    'transition:transform .45s cubic-bezier(.22,1,.36,1)}',
    '.pc-card:hover .pc-thumb img{transform:scale(1.05)}',
    '.pc-thumb-empty{background:linear-gradient(135deg,#f6f7f9,#eef0f3)}',
    '.dark .pc-thumb-empty{background:linear-gradient(135deg,#1e1e1e,#242424)}',
    /* ---- 生成封面（没真图时）：低饱和纯色 + 标题首字 ----
       ★ 2026-11-12：以前是「135° 渐变 + 高饱和」，用户直接说丑。
       渐变 + 高饱和是现在的设计雷区；改成一块几乎无彩的纸底，只借用标签色相的
       一点点色味（S 12~22%），首字压到低对比度，编号做成同色系小胶囊。 */
    '.pc-thumb-gen{border-color:hsl(var(--gen-h) 14% 90%);background:hsl(var(--gen-h) 24% 96%)}',
    '.dark .pc-thumb-gen{border-color:hsl(var(--gen-h) 10% 23%);background:hsl(var(--gen-h) 12% 15%)}',
    '.pc-thumb-gen::before{content:"";position:absolute;inset:0;',
    'background:none}',
    '.pc-thumb-gen::after{content:"";position:absolute;left:0;right:0;bottom:0;height:46%;',
    'background:none}',
    '.pc-gen-ch{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;',
    'font-size:26px;font-weight:600;line-height:1;color:hsl(var(--gen-h) 18% 62%);',
    'letter-spacing:.02em;text-shadow:none}',
    '.dark .pc-gen-ch{color:hsl(var(--gen-h) 12% 47%)}',
    '.pc-thumb-gen .pc-no{background:hsl(var(--gen-h) 16% 90%);color:hsl(var(--gen-h) 12% 40%);',
    'backdrop-filter:none;-webkit-backdrop-filter:none}',
    '.dark .pc-thumb-gen .pc-no{background:hsl(var(--gen-h) 10% 24%);color:hsl(var(--gen-h) 12% 62%)}',
    /* 百科条目：把 /assets/img/wiki/<slug>.jpg 盖在生成底上，加载失败会自己摘掉 */
    '.pc-wiki-probe{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}',
    '.pc-thumb-gen:has(.pc-wiki-probe) .pc-gen-ch{display:none}',
    '.pc-thumb-gen:has(.pc-wiki-probe) .pc-no{background:rgba(0,0,0,.55);color:rgba(255,255,255,.92)}',
    '.pc-card:hover .pc-thumb-gen::before{transform:scale(1.06)}',
    '.pc-thumb-gen::before{transition:transform .45s cubic-bezier(.22,1,.36,1)}',

    /* ---- 编号（封面右下角） ---- */
    '.pc-no{position:absolute;right:5px;bottom:5px;',
    'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
    'font-size:9.5px;font-weight:600;letter-spacing:.04em;padding:1px 5px;border-radius:5px;',
    'background:rgba(0,0,0,.55);color:rgba(255,255,255,.92);',
    'backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}',
    '.pc-thumb-empty .pc-no{background:rgba(120,128,140,.14);color:#8b93a1;backdrop-filter:none}',
    '.dark .pc-thumb-empty .pc-no{background:rgba(255,255,255,.08);color:#6b7280}',
        /* ---- 标题行：标题 + 徽章（徽章在标题外面，不会被省略号裁掉） ---- */
    '.pc-head{display:flex;align-items:center;gap:7px;min-width:0}',

    /* ---- 置顶 / 精华：实心小方块，单个汉字 ---- */
    '.pc-mks{display:inline-flex;align-items:center;gap:3px;flex-shrink:0}',
    '.pc-mk{display:inline-flex;align-items:center;justify-content:center;',
    'width:17px;height:17px;border-radius:5px;',
    'font-size:10.5px;font-weight:600;line-height:1;color:#fff;',
    'user-select:none;-webkit-user-select:none;font-family:inherit}',
    '.pc-mk-top{background:#3b82f6}',
    '.pc-mk-star{background:#f59e0b}',


    /* ---- 文字区 ---- */
    '.pc-main{min-width:0;flex:1;display:flex;flex-direction:column;gap:5px}',
    '.pc-titlelink{display:block;min-width:0;flex:1 1 auto}',
    '.pc-title{margin:0;font-size:14.5px;font-weight:700;line-height:1.4;color:#1f2937;',
    'letter-spacing:-.005em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
    'transition:color .18s cubic-bezier(.22,1,.36,1)}',
    '.dark .pc-title{color:#e5e7eb}',
    '.pc-card:hover .pc-title{color:#2563eb}',
    '.dark .pc-card:hover .pc-title{color:#60a5fa}',
    '.pc-desc{margin:0;font-size:12px;line-height:1.55;color:#6b7280;',
    'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.dark .pc-desc{color:#9ca3af}',

    /* ---- 底行 ---- */
    '.pc-foot{display:flex;align-items:center;gap:10px;margin-top:2px;min-width:0}',
    '.pc-metas{display:flex;align-items:center;gap:9px;min-width:0;overflow:hidden}',
    '.pc-metas .pc-m{font-size:10.5px;',
    'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
    'color:#9ca3af;white-space:nowrap}',
    '.dark .pc-metas .pc-m{color:#6b7280}',
    /* 组之间的淡竖线 */
    '.pc-metas .pc-m+.pc-m::before{content:"";display:inline-block;width:1px;height:9px;',
    'margin-right:9px;background:currentColor;opacity:.28;vertical-align:-1px}',

    '.pc-right{margin-left:auto;display:flex;align-items:center;gap:6px;flex-shrink:0}',

    /* ---- 分享 ---- */
    '.pc-share{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;',
    'border:1px solid transparent;background:transparent;font-size:10.5px;font-family:inherit;',
    'color:#9ca3af;cursor:pointer;transition:color .18s,background .18s,border-color .18s}',
    '.pc-share:hover{color:#2563eb;background:rgba(59,130,246,.08);border-color:rgba(59,130,246,.2)}',
    '.dark .pc-share{color:#6b7280}',
    '.dark .pc-share:hover{color:#60a5fa;background:rgba(96,165,250,.1);border-color:rgba(96,165,250,.22)}',

    /* ---- 手机 ---- */
    '@media(max-width:640px){',
    '.pc-card{padding:12px;gap:11px;align-items:flex-start}',
    '.pc-thumb{width:96px;height:62px}',
    '.pc-title{font-size:13.5px}',
    '.pc-desc{font-size:11.5px}',
    '.pc-foot{flex-wrap:wrap;gap:7px}',
    '.pc-metas{flex-wrap:wrap;gap:4px 8px}',
    '.pc-metas .pc-m+.pc-m::before{display:none}',
    '.pc-right{margin-left:0;width:100%;flex-wrap:wrap}',
    '}',      
 
    /* ===== 瀑布流（小红书式） ===== */
    '#posts.grid-mode{display:block!important;column-count:3;column-gap:12px}',
    '@media(max-width:900px){#posts.grid-mode{column-count:2!important}}',
    '#posts.grid-mode>*{break-inside:avoid;-webkit-column-break-inside:avoid;',
    'page-break-inside:avoid;margin:0 0 12px!important;display:block!important}',

    '#posts.grid-mode .pc-card{display:block!important;align-items:stretch!important;',
    'padding:0!important;border-radius:14px!important;overflow:hidden}',

    '#posts.grid-mode .pc-thumb{width:100%!important;height:auto!important;',
    'aspect-ratio:var(--ar,4 / 5);border:0!important;border-radius:0!important;',
    'transition:aspect-ratio .34s cubic-bezier(.22,1,.36,1)}',
    '#posts.grid-mode .pc-thumb img{position:absolute;inset:0;width:100%;height:100%;',
    'object-fit:cover;transition:transform .5s cubic-bezier(.22,1,.36,1)}',
    '#posts.grid-mode .pc-card:hover .pc-thumb img{transform:scale(1.045)}',
    '#posts.grid-mode .pc-thumb-empty{background:linear-gradient(135deg,#f6f7f9,#eef0f3)}',
    '.dark #posts.grid-mode .pc-thumb-empty{background:linear-gradient(135deg,#1e1e1e,#242424)}',
    '#posts.grid-mode .pc-gen-ch{font-size:56px}',

    '#posts.grid-mode .pc-no{right:7px;bottom:7px;font-size:10px;padding:2px 7px;border-radius:6px}',

    '#posts.grid-mode .pc-main{padding:10px 12px 12px;gap:6px}',
    '#posts.grid-mode .pc-title{font-size:13.5px;white-space:normal;',
    'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;',
    'overflow:hidden;line-height:1.45}',
    '#posts.grid-mode .pc-desc{display:none}',
    '#posts.grid-mode .pc-head{align-items:flex-start}',
    '#posts.grid-mode .pc-mks{margin-top:2px}',

    /* ---- 底部：一行装完（元信息 + 标签 + 分享） ---- */
    '#posts.grid-mode .pc-foot{flex-direction:row;align-items:center;gap:8px;',
    'margin-top:1px;min-width:0}',
    '#posts.grid-mode .pc-metas{flex:1 1 auto;min-width:0;gap:7px;',
    'overflow:hidden;white-space:nowrap}',
    '#posts.grid-mode .pc-metas .pc-m{font-size:10px}',
    '#posts.grid-mode .pc-metas .pc-m:nth-child(n+3){display:none}',
    '#posts.grid-mode .pc-right{margin-left:auto;flex-shrink:0;gap:5px}',

    /* 标签：去掉胶囊底，改成 # 前缀的纯文字 */
    '#posts.grid-mode .pc-tg{border:0!important;background:transparent!important;',
    'padding:0!important;height:auto!important;border-radius:0!important;',
    'font-size:10.5px!important;font-weight:500!important;line-height:1.3;',
    'color:#2563eb!important;transition:opacity .16s}',
    '.dark #posts.grid-mode .pc-tg{color:#60a5fa!important}',
    '#posts.grid-mode .pc-tg:hover{opacity:.7;background:transparent!important;',
    'border:0!important;color:#1d4ed8!important}',
    '.dark #posts.grid-mode .pc-tg:hover{color:#93c5fd!important}',
    '#posts.grid-mode .pc-tg::before{content:"#"}',
    '#posts.grid-mode .pc-tg:nth-child(n+3){display:none}',

    /* 分享：只剩图标，靠最右 */
    '#posts.grid-mode .pc-share{margin-left:2px;padding:2px 4px}',
    '#posts.grid-mode .pc-share span{display:none}',

    '@media(max-width:560px){',
    '#posts.grid-mode{column-gap:10px}',
    '#posts.grid-mode>*{margin-bottom:10px!important}',
    '#posts.grid-mode .pc-main{padding:9px 10px 10px}',
    '#posts.grid-mode .pc-title{font-size:12.5px}',
    /* 手机上卡片只有 1/2 宽，元信息只留日期，标签只留 1 个 */
    '#posts.grid-mode .pc-metas .pc-m:nth-child(n+2){display:none}',
    '#posts.grid-mode .pc-tg:nth-child(n+2){display:none}',
    '.pc-mk{width:16px;height:16px;border-radius:4px;font-size:10px}',
    '.pc-mks{gap:2.5px}',
    '}',
  ].join('');
  document.head.appendChild(s);
})();
