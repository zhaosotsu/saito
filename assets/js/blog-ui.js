/* ===== 图库 ===== */
(function () {
  'use strict';

  var ALL = [];            /* 全部 url */
  var FILTERED = [];       /* 过滤后 */
  var SELECTED = {};       /* 已选 url 集合 */
  var AUD = {};            /* 音频：url -> {title,artist,album,coverUrl}（文件内嵌 tag，解析过就缓存） */
  var curType = 'all';
  var curQuery = '';

  var IMG = ['jpg','jpeg','png','gif','webp','svg','avif','bmp'];
  var VID = ['mp4','webm','mov','m4v','ogv'];
  var AUD = ['mp3','wav','ogg','m4a','flac','aac'];

  function esc(u) {
    return String(u == null ? '' : u)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function fileName(u) {
    try {
      var s = String(u).split('?')[0].split('#')[0];
      var n = s.substring(s.lastIndexOf('/') + 1);
      return decodeURIComponent(n) || String(u);
    } catch (e) { return String(u); }
  }

  function extOf(u) {
    var n = fileName(u);
    var i = n.lastIndexOf('.');
    return i < 0 ? '' : n.slice(i + 1).toLowerCase();
  }

  function kindOf(u) {
    var e = extOf(u);
    if (IMG.indexOf(e) >= 0) return 'image';
    if (VID.indexOf(e) >= 0) return 'video';
    if (AUD.indexOf(e) >= 0) return 'audio';
    return 'other';
  }

  var SVG_VIDEO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z"/></svg>';
  var SVG_AUDIO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M9 9l10.5-3m0 6.553v3.75a2.25 2.25 0 01-1.632 2.163l-1.32.377a1.803 1.803 0 11-.99-3.467l2.31-.66a2.25 2.25 0 001.632-2.163zm0 0V2.25L9 5.25v10.303m0 0v3.75a2.25 2.25 0 01-1.632 2.163l-1.32.377a1.803 1.803 0 01-.99-3.467l2.31-.66A2.25 2.25 0 009 15.553z"/></svg>';
  var SVG_FILE  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"/></svg>';

  /* 按扩展名决定插入时的前缀 */
  function lineFor(u) {
    var e = extOf(u), k = kindOf(u);
    if (k === 'image') return 'i: ' + u;
    if (k === 'video') return 'v: ' + u;
    if (k === 'audio') return 'a: ' + u;
    if (e === 'pdf')                                return 'pdf: ' + u;
    if (e === 'xlsx' || e === 'xls' || e === 'ods') return 'xlsx: ' + u;
    if (e === 'csv'  || e === 'tsv')                return 'csv: ' + u;
    return u;
  }

  /* 视频首帧 + 图标兜底需要的样式 */
  if (!document.getElementById('gm-vid-css')) {
    var vc = document.createElement('style');
    vc.id = 'gm-vid-css';
    vc.textContent =
      '#gallery-grid .gm-item{position:relative}'
    + '#gallery-grid .gm-item>video{position:absolute;inset:0;width:100%;height:100%;'
    +   'object-fit:cover;z-index:1;background:#000;opacity:0;transition:opacity .25s ease}'
    + '#gallery-grid .gm-item>video.ready{opacity:1}'
    + '#gallery-grid .gm-item>.gm-fallback{position:absolute;inset:0;z-index:0}';
    document.head.appendChild(vc);
  }

  /* 音频格子：内嵌封面 + 标题 / 歌手（元数据来自 audio-tag.js 解析的文件 tag） */
  if (!document.getElementById('gm-aud-css')) {
    var ac = document.createElement('style');
    ac.id = 'gm-aud-css';
    ac.textContent =
      '#gallery-grid .gm-item>.gm-art{position:absolute;inset:0;width:100%;height:100%;'
    +   'object-fit:cover;display:block;z-index:1}'
    + '#gallery-grid .gm-item>.gm-info{position:absolute;left:0;right:0;bottom:0;z-index:2;'
    +   'display:flex;flex-direction:column;gap:1px;padding:16px 8px 7px;pointer-events:none;'
    +   'text-align:left;color:#fff;'
    +   'background:linear-gradient(to top,rgba(0,0,0,.8),rgba(0,0,0,.32) 58%,rgba(0,0,0,0))}'
    + '#gallery-grid .gm-item>.gm-info .gm-t{font-size:10.5px;font-weight:600;line-height:1.35;'
    +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '#gallery-grid .gm-item>.gm-info .gm-s{font-size:9.5px;opacity:.8;line-height:1.3;'
    +   'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
    document.head.appendChild(ac);
  }
  
  function applyFilter() {
    var q = curQuery.toLowerCase();
    FILTERED = ALL.filter(function (u) {
      if (curType !== 'all' && kindOf(u) !== curType) return false;
      if (q && hayOf(u).indexOf(q) === -1) return false;
      return true;
    });
  }

  /* 搜索命中范围：文件名 + 已解析出来的内嵌 tag（歌名 / 歌手 / 专辑） */
  function hayOf(u) {
    var s = fileName(u);
    var m = AUD[u];
    if (m) s += ' ' + (m.title || '') + ' ' + (m.artist || '') + ' ' + (m.album || '');
    return s.toLowerCase();
  }

  function updateCount() {
    var el = document.getElementById('gallery-count');
    var n = Object.keys(SELECTED).length;
    if (el) el.textContent = '已选 ' + n + ' 项';
    var ins = document.getElementById('gallery-insert');
    if (ins) ins.disabled = (n === 0);
  }

  function render() {
    var grid = document.getElementById('gallery-grid');
    var msg = document.getElementById('gallery-msg');
    if (!grid) return;

    applyFilter();

    if (!FILTERED.length) {
      grid.innerHTML = '';
      if (msg) msg.textContent = ALL.length ? '没有匹配的文件' : '图库还是空的';
      updateCount();
      return;
    }

    if (msg) msg.textContent = '';

    grid.innerHTML = FILTERED.map(function (u, i) {
      var k = kindOf(u);
      var on = SELECTED[u] ? ' on' : '';
      var thumb;

      if (k === 'image') {
        thumb = '<img src="' + esc(u) + '" alt="" loading="lazy">';
      } else if (k === 'video') {
        /* 图标打底，<video> 盖在上面；首帧画出来再淡入 */
        thumb = '<video src="' + esc(u) + '#t=0.3" preload="metadata" muted playsinline webkit-playsinline></video>'
              + '<span class="gm-fileicon gm-fallback">' + SVG_VIDEO
              +   '<span>' + esc(extOf(u).toUpperCase() || 'VIDEO') + '</span></span>';
      } else {
        thumb = '<span class="gm-fileicon">' +
                  (k === 'audio' ? SVG_AUDIO : SVG_FILE) +
                  '<span>' + esc(extOf(u).toUpperCase() || 'FILE') + '</span>' +
                '</span>';
      }

      var kindAttr = '';
      var ovTail = '<span class="gm-ov"><span class="gm-meta">' + esc(fileName(u)) + '</span></span>';

      /* 音频：内嵌 tag 解析出来的封面 + 标题 / 歌手。
         已解析过的（AUD 里有）直接画；还没解析的等 audWatch() 进视口后再补。 */
      if (k === 'audio') {
        kindAttr = ' data-kind="audio" title="' + esc(fileName(u)) + '"';
        var m = AUD[u];
        if (m) {
          if (m.coverUrl) thumb += '<img class="gm-art" src="' + esc(m.coverUrl) + '" alt="" loading="lazy">';
          if (m.title || m.artist) {
            thumb += '<span class="gm-info">'
                   + (m.title  ? '<span class="gm-t">' + esc(m.title)  + '</span>' : '')
                   + (m.artist ? '<span class="gm-s">' + esc(m.artist) + '</span>' : '')
                   + '</span>';
            ovTail = '';          /* 有信息条时不再叠 hover 文件名（两层黑遮罩会糊成一团） */
          }
        }
      }

      return '<div class="gm-item' + on + '" data-i="' + i + '" data-url="' + esc(u) + '"' + kindAttr + '>' +
          thumb +
          '<span class="gm-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" style="width:11px;height:11px"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5"/></svg></span>' +
          ovTail +
        '</div>';
    }).join('');

    /* 视频：取首帧；取不到就把 <video> 删了，露出底下的图标 */
    grid.querySelectorAll('.gm-item > video').forEach(function (v) {
      v.addEventListener('loadedmetadata', function () {
        try { v.currentTime = 0.3; } catch (e) {}
      }, { once: true });
      v.addEventListener('seeked', function () {
        v.classList.add('ready');
      }, { once: true });
      v.addEventListener('error', function () {
        v.remove();                                  /* 图标自然露出来 */
      }, { once: true });
    });

    updateCount();
    audWatch();                  /* 音频：进入视口的才去解析内嵌封面 / 标题（懒加载） */
  }

  /* ===== 音频内嵌 tag：懒解析 =====
     规则：格子进入视口才去拉文件头（IntersectionObserver，rootMargin 200px 提前量），同时最多 3 个；
     结果进 AUD 缓存 —— 搜索 / 切标签会重建整个 grid，没缓存就会把同样的文件反复拉一遍。
     ★ 只对可能带 tag 的扩展名发请求：webm / ogg / opus 是评论语音，解析器也读不出东西，
       而且 audio-tag.js 内部还会先用 16 字节探针把「没有 tag」的文件筛掉。 */
  var AUD_EXT = { mp3: 1, m4a: 1, flac: 1, wav: 1, aac: 1 };
  var AUD_Q = [], AUD_RUN = 0, AUD_MAX = 3, AUD_IO = null;

  function audProbe(tile) {
    var url = tile.getAttribute('data-url') || '';
    if (!url) return;
    if (AUD[url]) { audApply(tile, url); return; }
    if (!AUD_EXT[extOf(url)] || !window.__xaTag) return;   /* 语音 / 脚本没上：维持图标样子 */
    AUD_RUN++;
    window.__xaTag.read(url).then(function (t) {           /* read() 内部兜底，不会 reject */
      AUD[url] = { title: t.title || '', artist: t.artist || '', album: t.album || '', coverUrl: t.coverUrl || '' };
      AUD_RUN--;
      if (tile.isConnected) audApply(tile, url);
      audPump();
    });
  }

  function audPump() {
    while (AUD_RUN < AUD_MAX && AUD_Q.length) audProbe(AUD_Q.shift());
  }

  function audApply(tile, url) {
    var m = AUD[url];
    if (!m || !tile.isConnected) return;
    if (!m.coverUrl && !m.title && !m.artist) return;      /* 没解析出东西 → 保持原来的图标样子 */
    if (m.coverUrl && !tile.querySelector('.gm-art')) {
      var im = document.createElement('img');
      im.className = 'gm-art';
      im.alt = '';
      im.loading = 'lazy';
      im.src = m.coverUrl;
      tile.insertBefore(im, tile.querySelector('.gm-check') || null);
    }
    if ((m.title || m.artist) && !tile.querySelector('.gm-info')) {
      var box = document.createElement('span');
      box.className = 'gm-info';
      if (m.title)  { var a = document.createElement('span'); a.className = 'gm-t'; a.textContent = m.title;  box.appendChild(a); }
      if (m.artist) { var b = document.createElement('span'); b.className = 'gm-s'; b.textContent = m.artist; box.appendChild(b); }
      tile.appendChild(box);
      var ov = tile.querySelector('.gm-ov');
      if (ov) ov.remove();                                 /* 有信息条就不再叠 hover 文件名 */
    }
  }

  function audWatch() {
    AUD_Q.length = 0;                                      /* 上一轮 grid 的格子已经不在 DOM 里 */
    var tiles = document.querySelectorAll('#gallery-grid .gm-item[data-kind="audio"]');
    if (!AUD_IO) {                                         /* 没有 IntersectionObserver：只解析前 12 个 */
      for (var i = 0; i < tiles.length && i < 12; i++) AUD_Q.push(tiles[i]);
      audPump();
      return;
    }
    for (var j = 0; j < tiles.length; j++) {
      var u = tiles[j].getAttribute('data-url') || '';
      if (AUD[u]) audApply(tiles[j], u);                   /* 缓冲里的直接补上，不再请求 */
      else AUD_IO.observe(tiles[j]);
    }
    audPump();
  }

  if (window.IntersectionObserver) {
    AUD_IO = new IntersectionObserver(function (ents) {
      for (var i = 0; i < ents.length; i++) {
        if (!ents[i].isIntersecting) continue;
        AUD_IO.unobserve(ents[i].target);
        AUD_Q.push(ents[i].target);
      }
      audPump();
    }, { rootMargin: '200px' });
  }

  window.__gToggle = function (el) {
    var i = parseInt(el.getAttribute('data-i'), 10);
    var u = FILTERED[i];
    if (!u) return;
    if (SELECTED[u]) { delete SELECTED[u]; el.classList.remove('on'); }
    else { SELECTED[u] = 1; el.classList.add('on'); }
    updateCount();
  };

  window.__gTab = function (t) {
    curType = t || 'all';
    document.querySelectorAll('#gallery-modal .gm-tab').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-type') === curType);
    });
    render();
  };

  window.__gSearch = function (v) {
    curQuery = String(v || '').trim();
    render();
  };

  window.__gInsert = function () {
    var urls = Object.keys(SELECTED);
    if (!urls.length) return;

    var richBox = document.getElementById('editor-container');
    var isRich = richBox && !richBox.classList.contains('hidden');
    var ed = window.editor || window.wangEditor || null;

    if (isRich && ed && typeof ed.cmd === 'function') {
      urls.forEach(function (u) {
        var k = kindOf(u);
        try {
          if (k === 'image') {
            ed.cmd.do('insertHTML', '<p><img src="' + esc(u) + '" style="max-width:100%;border-radius:8px"></p>');
          } else {
            ed.cmd.do('insertHTML', '<p>' + esc(lineFor(u)) + '</p>');
          }
        } catch (e) {}
      });
    } else if (window.WikiEditor && window.WikiEditor.isActive && window.WikiEditor.isActive()) {
      /* ★ 百科模式：写进 wikitext 源码（隐藏的 #compose-content 不可见） */
      urls.forEach(function (u) { window.WikiEditor.insertAtCursor(lineFor(u)); });
    } else {
      var ta = document.getElementById('compose-content');
      if (ta) {
        var lines = urls.map(lineFor).join('\n');
        ta.value = ta.value ? ta.value.replace(/\s*$/, '') + '\n' + lines : lines;
      }
    }

    SELECTED = {};
    window.closeGallery();
  };
  window.openGallery = function (type) {
    var m = document.getElementById('gallery-modal');
    var grid = document.getElementById('gallery-grid');
    var msg = document.getElementById('gallery-msg');
    if (!m || !grid) return;

    m.classList.add('open');
    SELECTED = {};
    curQuery = '';
    var s = document.getElementById('gallery-search');
    if (s) s.value = '';

    grid.innerHTML = '';
    if (msg) msg.textContent = '正在加载…';
    updateCount();

    var t = (type === 'img' || type === 'image') ? 'image'
          : (type === 'video') ? 'video'
          : (type === 'audio') ? 'audio' : 'all';
    window.__gTab(t);

    fetch('/api/media').then(function (r) {
      if (r.status === 401) { throw new Error('401'); }
      return r.json();
    }).then(function (d) {
      if (d && d.ok && d.files && d.files.length) {
        ALL = d.files.slice();
        render();
      } else {
        ALL = [];
        if (msg) msg.textContent = '图库还是空的';
        grid.innerHTML = '';
      }
    }).catch(function (e) {
      if (msg) msg.textContent = (e && e.message === '401') ? '请先登录后再使用图库' : '加载失败，刷新试试';
      grid.innerHTML = '';
    });
  };

  window.closeGallery = function () {
    var m = document.getElementById('gallery-modal');
    if (m) m.classList.remove('open');
  };

  /* 兼容旧调用 */
  window.pickGallery = function (u) {
    var ta = document.getElementById('compose-content');
    if (ta) ta.value = ta.value ? ta.value + '\ni:' + u : 'i:' + u;
    window.closeGallery();
  };

  /* 事件绑定 */
  document.addEventListener('DOMContentLoaded', function () {
    var modal = document.getElementById('gallery-modal');
    if (!modal) return;

    modal.addEventListener('click', function (e) {
      var item = e.target.closest('.gm-item');
      if (item) { window.__gToggle(item); return; }
      var tab = e.target.closest('.gm-tab');
      if (tab) { window.__gTab(tab.getAttribute('data-type')); }
    });

    var s = document.getElementById('gallery-search');
    if (s) s.addEventListener('input', function () { window.__gSearch(this.value); });

    var ins = document.getElementById('gallery-insert');
    if (ins) ins.addEventListener('click', function () { window.__gInsert(); });
  });
})();

/* ===== 统计面板 ===== */
function toggleStats() {
  var p = document.getElementById('stats-panel');
  if (!p) return;
  var mp = document.getElementById('music-panel');
  if (mp && !mp.classList.contains('hidden')) {
    mp.classList.remove('scale-100', 'opacity-100');
    mp.classList.add('scale-0', 'opacity-0');
    setTimeout(function () { mp.classList.add('hidden'); }, 300);
  }
  if (p.classList.contains('hidden')) {
    p.classList.remove('hidden');
    void p.offsetWidth;
    p.classList.remove('scale-0', 'opacity-0');
    p.classList.add('scale-100', 'opacity-100');
    loadStats();
    loadSocial();
  } else {
    p.classList.remove('scale-100', 'opacity-100');
    p.classList.add('scale-0', 'opacity-0');
    setTimeout(function () { p.classList.add('hidden'); }, 300);
  }
}

function loadStats() {
  fetch('/api/stats').then(function (r) { return r.json(); }).then(function (d) {
    if (d.ok) {
      document.getElementById('st-posts').textContent = d.posts;
      document.getElementById('st-comments').textContent = d.comments;
      document.getElementById('st-views').textContent = d.views;
      document.getElementById('st-days').textContent = d.days;
    }
  });
}

function loadSocial() {
  var box = document.getElementById('stats-social');
  if (!box) return;
  try {
    if (window.COMPONENTS && typeof window.COMPONENTS.renderSocialMenu === 'function') {
      box.innerHTML = window.COMPONENTS.renderSocialMenu();
    }
  } catch (e) {}
}

window.toggleStats = toggleStats;

/* ===== Telegram 纸飞机发布按钮动画 ===== */
(function () {
  var tg = document.getElementById('tg-send');
  if (!tg) return;
  tg.addEventListener('click', function () {
    tg.classList.remove('sending');
    void tg.offsetWidth;
    tg.classList.add('sending');
  });
  tg.addEventListener('animationend', function () { tg.classList.remove('sending'); });
})();

/* ===== ESC 关闭图库 ===== */
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    var m = document.getElementById('gallery-modal');
    if (m && m.classList.contains('open')) window.closeGallery();
  }
});
