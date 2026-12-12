// 所有函数都是全局的，HTML onclick 可以直接调用

const $ = id => document.getElementById(id);
let allSongs = [], curSong = null, furiOn = false, kuroOk = false, idxActive = '';

const KANA_LIST = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん';

function getGroup(c) {
  if (!c) return '其他';
  if (/[a-zA-Z]/.test(c)) return c.toUpperCase();
  if (/[0-9]/.test(c)) return '0-9';
  if (c === '#') return '其他';
  if (KANA_LIST.includes(c) || (c.charCodeAt(0) > 0x3040 && c.charCodeAt(0) < 0x30FF)) return c;
  return c;
}

// Kuroshiro 初始化
async function initKuro() {
  if (kuroOk) return;
  for (let i = 0; i < 10; i++) {
    try {
      if (typeof KuroshiroAnalyzerKuromoji === 'undefined') { await new Promise(r => setTimeout(r, 1000)); continue; }
      window.kr = new Kuroshiro();
      await window.kr.init(new KuroshiroAnalyzerKuromoji());
      kuroOk = true; return;
    } catch(e) { await new Promise(r => setTimeout(r, 1000)); }
  }
}

async function addFuri(text) {
  if (!text || !kuroOk) return text;
  try {
    const r = await window.kr.convert(text, { to:'hiragana', mode:'furigana' });
    return r.replace(/\{([^}]+)\|([^}]+)\}/g, '<ruby>$1<rt>$2</rt></ruby>');
  } catch(e) { return text; }
}

// 加载数据
async function loadData() {
  try {
    const r = await fetch('/api/lyrics');
    if (!r.ok) throw Error();
    const d = await r.json();
    const t = [];
    d.forEach(a => (a.songs||[]).forEach(s => t.push({n:s.name||'',c:s.credits||'',l:s.lyrics||'',a:a.album||''})));
    allSongs = t.sort((a,b) => a.n.localeCompare(b.n,'ja'));
    $('cnt').textContent = allSongs.length;
    buildIndex();
    renderList();
    $('loading').classList.add('hidden');
    $('list').classList.remove('hidden');
  } catch(e) {
    $('loading').textContent = '加载失败';
  }
}

// 构建索引
function buildIndex() {
  const bar = $('idxBar');
  if (!bar) return;
  const set = new Set(allSongs.map(s => getGroup(s.n.charAt(0))));
  let h = '';
  if (set.has('0-9')) h += '<button class="ix" onclick="filterIdx(\'0-9\')">0-9</button>';
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(l => { if (set.has(l)) h += '<button class="ix" onclick="filterIdx(\''+l+'\')">'+l+'</button>'; });
  if ('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').some(l => set.has(l))) h += '<span class="text-gray-400 mx-0.5">|</span>';
  KANA_LIST.split('').forEach(k => { if (set.has(k)) h += '<button class="ix" onclick="filterIdx(\''+k+'\')">'+k+'</button>'; });
  const kj = [...set].filter(c => /[\u4e00-\u9fff]/.test(c)).sort();
  if (kj.length) { h += '<span class="text-gray-400 mx-0.5">|</span>'; kj.forEach(k => h += '<button class="ix" onclick="filterIdx(\''+k+'\')">'+k+'</button>'); }
  if (set.has('其他')) h += '<span class="text-gray-400 mx-0.5">|</span><button class="ix" onclick="filterIdx(\'其他\')">其他</button>';
  bar.innerHTML = h;
}

// 索引筛选
function filterIdx(k) {
  if (idxActive === k) { idxActive = ''; document.querySelectorAll('.ix').forEach(b=>b.classList.remove('on')); document.querySelectorAll('.si').forEach(el=>el.style.display=''); return; }
  idxActive = k;
  document.querySelectorAll('.ix').forEach(b=>b.classList.toggle('on',b.textContent===k));
  document.querySelectorAll('.si').forEach(el => el.style.display = getGroup(el.dataset.n.charAt(0))===k ? '' : 'none');
  const f = document.querySelector('.si:not([style*="none"])');
  if (f) f.scrollIntoView({behavior:'smooth',block:'start'});
}

// 渲染列表
function renderList() {
  const q = ($('s').value||'').trim().toLowerCase();
  let list = q ? allSongs.filter(s => s.n.toLowerCase().includes(q) || s.c.toLowerCase().includes(q)) : allSongs;
  
  if (!list.length) { $('list').classList.add('hidden'); $('none').classList.remove('hidden'); return; }
  $('none').classList.add('hidden'); $('list').classList.remove('hidden');
  
  // 按专辑分组
  const groups = {};
  list.forEach(s => {
    const key = s.a || 'その他';
    if (!groups[key]) groups[key] = [];
    groups[key].push(s);
  });
  
  // 专辑排序（按首次出现顺序）
  const albumOrder = [];
  allSongs.forEach(s => { if (!albumOrder.includes(s.a)) albumOrder.push(s.a); });
  const sortedKeys = Object.keys(groups).sort((a,b) => {
    if (a === 'その他') return 1;
    if (b === 'その他') return -1;
    return albumOrder.indexOf(a) - albumOrder.indexOf(b);
  });
  
  let h = '';
  sortedKeys.forEach(key => {
    const songs = groups[key];
    h += '<div class="mb-6">';
    h += '<h3 class="text-xs font-mono text-gray-400 dark:text-gray-500 mb-2 px-1 tracking-wider">' + key + '</h3>';
    h += '<div class="border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden bg-white dark:bg-[#1a1a1a] divide-y divide-gray-100 dark:divide-gray-800/50">';
    songs.forEach((s, i) => {
      const inst = s.c.includes('インスト')||s.n==='Plasma'||s.n==='システムリブート';
      const sn = s.n.replace(/"/g,'&quot;'), sc = s.c.replace(/"/g,'&quot;'), sl = (s.l||'').replace(/"/g,'&quot;');
      h += '<div class="si '+(inst?'opacity-50':'')+'" data-n="'+sn+'" onclick="'+(inst?'':'clickSong(this)')+'">'
        + '<div class="px-4 py-3 flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-gray-800/30">'
        + '<span class="text-xs text-gray-400 w-6 shrink-0 text-right">'+(i+1)+'</span>'
        + '<div class="flex-1 min-w-0"><div class="text-sm font-medium">'+s.n+(inst?' <span class="text-xs text-gray-400">(Inst)</span>':'')
        + '</div>'+(s.c?'<div class="text-xs text-gray-400 truncate mt-0.5">'+s.c+'</div>':'')+'</div>'
        + (!inst?'<svg class="w-3 h-3 text-gray-400 shrink-0 transition-transform" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>':'')
        + '</div>'
        + (!inst?'<div class="lyr"><div class="px-4 pb-4 border-t border-gray-100 dark:border-gray-800/50 pt-3"><div class="flex justify-between items-center mb-2">'
        + '<span class="text-xs text-gray-400">'+s.c+'</span><div class="flex gap-2">'
        + (s.l?'<span class="text-xs text-gray-400">'+s.l.split('\n').length+'行</span>':'')
        + (s.l?'<button class="text-xs text-blue-500 hover:text-blue-400" onclick="event.stopPropagation();copyText(this)">複製</button>':'')
        + (s.l?'<button class="text-xs px-1 border rounded border-gray-300 dark:border-gray-600 text-gray-400 hover:border-blue-500 hover:text-blue-500" onclick="event.stopPropagation();furiClick(this)">振</button>':'')
        + '</div></div><div class="lyrics-body text-gray-700 dark:text-gray-300">'+(s.l||'（準備中）')+'</div></div></div>':'')
        + '</div>';
    });
    h += '</div></div>';
  });
  
  $('list').innerHTML = h;
}

// 点击歌曲展开/收起
function clickSong(el) {
  const lyr = el.querySelector('.lyr');
  const arr = el.querySelector('svg');
  
  if (el === curSong && lyr && lyr.classList.contains('show')) {
    lyr.classList.remove('show'); el.classList.remove('open');
    if (arr) arr.style.transform = ''; curSong = null; return;
  }
  
  if (curSong) {
    const o = curSong.querySelector('.lyr');
    if(o) o.classList.remove('show');
    curSong.classList.remove('open');
    const a2 = curSong.querySelector('svg');
    if(a2) a2.style.transform = '';
  }
  
  if (lyr) {
    lyr.classList.add('show'); el.classList.add('open');
    if (arr) arr.style.transform = 'rotate(180deg)';
    curSong = el;
    
    // 自动加振假名
    if (furiOn && kuroOk) {
      const b = lyr.querySelector('.lyrics-body');
      if (b && !b.dataset.furi) {
        const o = b.textContent;
        if (o && o !== '（準備中）') addFuri(o).then(r => { b.innerHTML = r; b.dataset.furi = '1'; });
      }
    }
  }
}

// 复制歌词
function copyText(btn) {
  const t = btn.closest('.lyr').querySelector('.lyrics-body').textContent;
  navigator.clipboard.writeText(t).then(() => showToast('已複製'));
}

// 单曲振假名
async function furiClick(btn) {
  const div = btn.closest('.lyr').querySelector('.lyrics-body');
  if (!div) return;
  if (div.dataset.furi === '1') {
    div.dataset.furi = '0'; btn.classList.remove('border-blue-500','text-blue-500');
    btn.classList.add('border-gray-300','dark:border-gray-600','text-gray-400'); return;
  }
  await initKuro();
  if (!kuroOk) { showToast('加载失败'); return; }
  btn.textContent = '...';
  const o = div.textContent;
  if (o === '（準備中）') { btn.textContent = '振'; return; }
  const r = await addFuri(o);
  div.innerHTML = r; div.dataset.furi = '1';
  btn.classList.add('border-blue-500','text-blue-500');
  btn.classList.remove('border-gray-300','dark:border-gray-600','text-gray-400');
  btn.textContent = '振';
}

// 全局振假名切换
async function toggleFuri() {
  const btn = $('fbtn'); furiOn = !furiOn;
  btn.textContent = furiOn ? '振:ON' : '振:OFF';
  btn.classList.toggle('border-blue-500',furiOn); btn.classList.toggle('text-blue-500',furiOn);
  btn.classList.toggle('border-gray-300',!furiOn); btn.classList.toggle('text-gray-400',!furiOn);
  if (!furiOn) return;
  await initKuro();
  if (!kuroOk) { showToast('加载失败'); return; }
  document.querySelectorAll('.lyr.show .lyrics-body').forEach(async d => {
    if (d.dataset.furi) return;
    const o = d.textContent;
    if (o && o !== '（準備中）') { const r = await addFuri(o); d.innerHTML = r; d.dataset.furi = '1'; }
  });
}

// 随机
function randomSong() {
  const items = document.querySelectorAll('.si:not(.opacity-50)');
  if (!items.length) return;
  const t = items[Math.floor(Math.random()*items.length)];
  t.scrollIntoView({behavior:'smooth',block:'center'});
  setTimeout(() => clickSong(t), 500);
}

// Toast
function showToast(m) {
  const t = $('toast'); if (!t) return;
  t.textContent = m; t.classList.add('show');
  clearTimeout(t._timer); t._timer = setTimeout(() => t.classList.remove('show'), 2000);
}

// ====== 主题 ======
(function initTheme() {
  const d = localStorage.getItem('theme')==='dark'||(!localStorage.getItem('theme')&&matchMedia('(prefers-color-scheme:dark)').matches);
  document.documentElement.classList.toggle('dark',d);
  if($('theme')) $('theme').textContent = d ? 'ダーク' : 'ライト';
})();
$('theme').onclick = function() {
  document.documentElement.classList.toggle('dark');
  const d = document.documentElement.classList.contains('dark');
  localStorage.setItem('theme',d?'dark':'light');
  this.textContent = d ? 'ダーク' : 'ライト';
};

// ====== 绑定按钮 ======
$('rnd').onclick = randomSong;
$('fbtn').onclick = toggleFuri;
$('s').addEventListener('input', renderList);
document.addEventListener('keydown', e => {
  if ((e.ctrlKey||e.metaKey)&&e.key==='k') { e.preventDefault(); $('s').focus(); }
  if (e.key==='Escape') $('s').blur();
});

// 启动
loadData();
