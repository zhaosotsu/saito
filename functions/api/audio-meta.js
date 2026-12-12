/* ===== functions/api/audio-meta.js —— 音频封面 / 歌词兜底（公开 GET）
   用法：/api/audio-meta?url=<音频URL>&title=&artist=&album=&duration=
        额外支持 &refresh=1 —— 跳过 KV 缓存强制重查（补了歌词 / 封面后想立刻生效时用）；
        “没查到”的结果只缓存 6 小时，而且响应本身不设浏览器缓存，避免改完刷新还是老结果。
   数据来源与顺序：
     歌词：带时间轴的优先（KASHI 库里若存的是 LRC 直接用它 → LRCLIB 的 syncedLyrics）
           → 再退到纯文本（KASHI plain / LRCLIB plain）
           ★ 有轴的优先：纯文本没有时间戳，前端就无法滚动 / 逐字
     封面：iTunes Search → Deezer
   匹配：KASHI 走「曲名索引 + 相似比对」（Notion 的 title 过滤做不了双向包含，
        而前端传来的 title 常是「随机前缀 + 文件名」），索引缓存在 KV 24 小时。
   结果进 KV 缓存（命中 30 天 / 未命中 3 天），同一首歌只打第三方一次。
   前端只调这个接口，跨域和限速都在这里解决。 */

const TTL_HIT  = 60 * 60 * 24 * 30;
const TTL_MISS = 60 * 60 * 6;                /* 没查到的结果只留 6 小时：补了歌词/封面不用干等 3 天 */
const KASHI_IDX_KEY = 'kashi:idx:v1';        /* KASHI 曲名索引（KV），改完 Notion 想立刻生效就删掉它 */
const KASHI_IDX_TTL = 60 * 60 * 24;
const UA = 'zhaosotsu.com audio-meta (+https://zhaosotsu.com)';

function json(data, status, cache) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      /* 默认 no-store：以前一律 max-age=3600，于是「没查到」也会被浏览器缓存一小时 ——
         补了歌词 / 封面之后刷新还是老结果，非常难查。只有真查到东西才让浏览器缓存。 */
      'Cache-Control': cache || 'no-store',
      'Access-Control-Allow-Origin': '*'
    }
  });
}

async function shortHash(s) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('').slice(0, 32);
}

/* 宽松比对：忽略大小写 / 标点 / 全角，取包含关系，避免第三方的乱匹配 */
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u2019\u2018'"\u201c\u201d`]/g, '')
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, '');
}

/* 常见「日文汉字 / 繁体 → 简体」折叠：norm 之后仍对不上的一对，多半就是字形差异
   （電/电、聲/声、樂/乐……）。★ 别只给 KASHI 用：iTunes / Deezer / LRCLIB 的校验
   也要过这一层 —— 否则「以心电信」永远匹配不到库里的「以心電信」。 */
const FOLD_PAIRS = '電电聲声實实體体驗验變变戀恋顏颜願愿讓让說说語语讀读課课買买賣卖費费貴贵賽赛進进運运遠远邊边達达過过還还這这連连週周錯错鎖锁長长門门閉闭開开間间關关陽阳際际隨随難难雲云樂乐學学國国会会銀银鐵铁與与為为對对樣样總总經经續续絲丝結结給给紅红級级約约純纯紙纸緊紧線线練练縮缩織织綠绿緣缘網网維维緒绪編编緩缓縱纵';
let FOLD_MAP = null;
function ensureFoldMap() {
  if (!FOLD_MAP) {
    FOLD_MAP = {};
    for (let i = 0; i + 1 < FOLD_PAIRS.length; i += 2) FOLD_MAP[FOLD_PAIRS[i]] = FOLD_PAIRS[i + 1];
  }
}
function foldJa(s) {
  ensureFoldMap();
  let out = '';
  for (let i = 0; i < s.length; i++) { const c = s[i]; out += (FOLD_MAP[c] || c); }
  return out;
}

/* 反向（简体 → 日文/繁体常见形）：用来补一个搜索词候选。
   ★ 为什么需要它：第三方库里的标题多半是正字（以心電信），我们手上常是简体（以心电信），
     搜索词对不上就连一条结果都拿不到 —— 校验那关有 similar() 兜底，但搜索得先能搜到。 */
let UNFOLD_MAP = null;
function unfoldJa(s) {
  if (!UNFOLD_MAP) {
    UNFOLD_MAP = {};
    ensureFoldMap();
    for (const k in FOLD_MAP) { const v = FOLD_MAP[k]; if (!UNFOLD_MAP[v]) UNFOLD_MAP[v] = k; }
  }
  let out = '';
  for (let i = 0; i < s.length; i++) { const c = s[i]; out += (UNFOLD_MAP[c] || c); }
  return out;
}

function like(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 4 && b.length >= 4 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0);
}
function similar(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return false;
  return like(a, b) || like(foldJa(a), foldJa(b));      /* 第二道：字形折叠（繁简 / 日文汉字） */
}

/* 前端传来的 title 往往是「上传器的 时间戳+随机串 前缀 + 文件名」，
   整串拿去搜 iTunes / Deezer / LRCLIB 基本搜不到 → 切成几个候选依次试。
   ★ 只有首段确实像上传器时间戳（含数字、长度 ≥5）时才剥前缀，
     免得把「Take Kiss Me」这种正常英文歌名的首词剥掉。 */
function titleCandidates(title) {
  const t = String(title || '').trim();
  const out = [];
  function push(x) {
    x = String(x || '').trim();
    if (x.length >= 2 && out.indexOf(x) < 0) out.push(x);
  }
  push(t);
  const parts = t.split(/[\s_\-–—|/·,，.、]+/).filter(Boolean);
  if (parts.length > 1) {
    if (/^[a-z0-9]{5,}$/.test(parts[0]) && /[0-9]/.test(parts[0])) {
      const rest = parts.slice();
      while (rest.length > 1 && /^[a-z0-9]{1,10}$/.test(rest[0])) rest.shift();
      push(rest.join(' '));
    }
    const cjk = parts.filter(function (p) { return /[\u3040-\u30ff\u4e00-\u9fff]/.test(p); });
    if (cjk.length) {
      push(cjk.join(' '));
      push(cjk.join(''));                     /* 空格可能是被替换出来的，再试无空格版 */
      if (cjk.length > 1) push(cjk[cjk.length - 1]);
      /* 再补一份「日文/繁体正字」写法：第三方库里的标题通常是正字（以心電信） */
      push(unfoldJa(cjk.join(' ')));
      push(unfoldJa(cjk.join('')));
    }
  }
  return out.slice(0, 6);
}

/* ---------- ① 站内 KASHI 歌词库（Notion，自建数据）
   ★ 为什么不再用 Notion 的 title 过滤：它只能 equals / contains（单向包含），
     而前端传来的 title 往往是文件名（随机前缀 + 「歌手 - 歌名」），两个方向都对不上。
     现在的做法：把全库曲名拉成索引丢进 KV（24h），本地用 similar() / 字形折叠比对，
     命中后再按曲名精确取那一条的歌词。 */
async function kashiIndex(env) {
  if (env.BLOG_KV) {
    try { const c = await env.BLOG_KV.get(KASHI_IDX_KEY); if (c) return JSON.parse(c); } catch (e) {}
  }
  const TOKEN = env.NOTION_TOKEN, DB = env.KASHI_DB_ID;
  if (!TOKEN || !DB) return null;
  const names = [];
  let cursor = null, page = 0;
  while (page++ < 5) {                        /* 最多 5 页（500 首），KASHI 库远用不完 */
    const body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    let d = null;
    try {
      const r = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify(body)
      });
      if (!r.ok) break;
      d = await r.json();
    } catch (e) { break; }
    if (!d || !Array.isArray(d.results)) break;
    d.results.forEach(function (pg) {
      const t = pg && pg.properties && pg.properties['曲名'] && pg.properties['曲名'].title;
      const name = (t || []).map(function (x) { return x.plain_text || ''; }).join('');
      if (name) names.push(name);
    });
    if (!d.has_more || !d.next_cursor) break;
    cursor = d.next_cursor;
  }
  if (!names.length) return null;
  if (env.BLOG_KV) {
    try { await env.BLOG_KV.put(KASHI_IDX_KEY, JSON.stringify(names), { expirationTtl: KASHI_IDX_TTL }); } catch (e) {}
  }
  return names;
}

/* 命中曲名后再取这一条的歌词（rich_text 每段上限 2000 字，要拼全） */
async function kashiLyrics(env, name) {
  const TOKEN = env.NOTION_TOKEN, DB = env.KASHI_DB_ID;
  if (!TOKEN || !DB || !name) return null;
  try {
    const r = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
      body: JSON.stringify({ page_size: 1, filter: { property: '曲名', title: { equals: name } } })
    });
    if (!r.ok) return null;
    const d = await r.json();
    const p = d && d.results && d.results[0] && d.results[0].properties;
    if (!p) return null;
    const lyrics = ((p['歌词'] && p['歌词'].rich_text) || []).map(function (t) { return t.plain_text || ''; }).join('');
    return lyrics.trim() || null;
  } catch (e) { return null; }
}

/* foldJa() 已上移到 norm / similar 附近 —— iTunes / Deezer / LRCLIB 的校验也要用它 */

async function fromKashi(env, title) {
  if (!title) return null;
  const names = await kashiIndex(env).catch(function () { return null; });
  if (!names || !names.length) return null;

  let hit = '';
  const exact = [];                            /* 优先用文本完全一样的 */
  for (let i = 0; i < names.length; i++) {
    if (names[i] === title) { hit = names[i]; break; }
    exact.push(norm(names[i]));
  }
  if (!hit) {                                  /* 再放宽：标点/前后缀差异（互相包含） */
    for (let i = 0; i < names.length; i++) { if (similar(names[i], title)) { hit = names[i]; break; } }
  }
  if (!hit) {                                  /* 最后兜底：日文汉字/繁体字形差异 */
    const ft = foldJa(norm(title));
    for (let i = 0; i < names.length; i++) {
      const fn = foldJa(exact[i]);
      if (fn === ft || (fn.length >= 4 && ft.length >= 4 && (fn.indexOf(ft) >= 0 || ft.indexOf(fn) >= 0))) {
        hit = names[i]; break;
      }
    }
  }
  if (!hit) return null;

  const lyrics = await kashiLyrics(env, hit).catch(function () { return null; });
  if (!lyrics) return null;
  /* ★ 库里存的往往就是整段 LRC（带 [mm:ss.xx]）：那就按「带轴」处理，前端才能滚动 + 逐字。
     KASHI 库是 Perfume 专用的，所以这里能直接补上歌手。 */
  const isLrc = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(lyrics);
  return { lyrics: lyrics, title: hit, artist: 'Perfume', lrc: isLrc };
}

/* ---------- ② 封面：iTunes → Deezer ---------- */
async function fromItunes(title, artist) {
  const cands = titleCandidates(title);
  if (!cands.length) return null;
  for (let c = 0; c < cands.length; c++) {
    const cand = cands[c];
    const term = (artist ? (artist + ' ') : '') + cand;
    const u = 'https://itunes.apple.com/search?media=music&entity=song&limit=5&country=JP'
            + '&term=' + encodeURIComponent(term);
    const r = await fetch(u, { headers: { 'User-Agent': UA } }).catch(function () { return null; });
    if (!r || !r.ok) continue;
    const d = await r.json().catch(function () { return null; });
    const list = (d && d.results) || [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || !it.artworkUrl100) continue;
      if (!similar(it.trackName, cand)) continue;
      if (artist && it.artistName && !similar(it.artistName, artist)) continue;
      return {
        cover: String(it.artworkUrl100).replace(/\/\d+x\d+bb\.(jpg|png)$/i, '/600x600bb.$1'),
        title: it.trackName || '',
        artist: it.artistName || '',
        album: it.collectionName || ''
      };
    }
  }
  return null;
}

async function fromDeezer(title, artist) {
  const cands = titleCandidates(title);
  if (!cands.length) return null;
  for (let c = 0; c < cands.length; c++) {
    const cand = cands[c];
    const q = artist ? ('artist:"' + artist + '" track:"' + cand + '"') : ('track:"' + cand + '"');
    const r = await fetch('https://api.deezer.com/search?limit=5&q=' + encodeURIComponent(q),
      { headers: { 'User-Agent': UA } }).catch(function () { return null; });
    if (!r || !r.ok) continue;
    const d = await r.json().catch(function () { return null; });
    const list = (d && d.data) || [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it) continue;
      if (!similar(it.title, cand)) continue;
      if (artist && it.artist && it.artist.name && !similar(it.artist.name, artist)) continue;
      const cover = (it.album && (it.album.cover_xl || it.album.cover_big)) || '';
      if (!cover) continue;
      return {
        cover: cover,
        title: it.title || '',
        artist: (it.artist && it.artist.name) || '',
        album: (it.album && it.album.title) || ''
      };
    }
  }
  return null;
}

async function coverFor(title, artist) {
  const it = await fromItunes(title, artist).catch(function () { return null; });
  if (it) return it;
  return await fromDeezer(title, artist).catch(function () { return null; });
}

/* ---------- ③ 歌词：LRCLIB（免费、免 key、带时间轴） ---------- */
async function fromLrclib(title, artist, album, duration) {
  const cands = titleCandidates(title);
  if (!cands.length) return null;
  const headers = { 'User-Agent': UA, 'Lrclib-Client': 'zhaosotsu.com v1' };

  for (let c = 0; c < cands.length; c++) {
    const cand = cands[c];

    /* ① 精确接口：带 duration 命中率最高，但差 2 秒就会 404，所以失败退到搜索 */
    try {
      const q = new URLSearchParams({ track_name: cand });
      if (artist) q.set('artist_name', artist);
      if (album) q.set('album_name', album);
      if (duration > 0) q.set('duration', String(Math.round(duration)));
      const r = await fetch('https://lrclib.net/api/get?' + q.toString(), { headers: headers });
      if (r.ok) {
        const d = await r.json().catch(function () { return null; });
        if (d && similar(d.trackName, cand) && (d.syncedLyrics || d.plainLyrics)) {
          return { synced: d.syncedLyrics || '', plain: d.plainLyrics || '' };
        }
      }
    } catch (e) { /* 往下走 */ }

    /* ② 搜索接口：同一批结果里优先挑「带时间轴」的那条 */
    try {
      const q2 = new URLSearchParams({ track_name: cand });
      if (artist) q2.set('artist_name', artist);
      const r2 = await fetch('https://lrclib.net/api/search?' + q2.toString(), { headers: headers });
      if (r2.ok) {
        const arr = await r2.json().catch(function () { return null; });
        if (Array.isArray(arr)) {
          let hit = null;
          for (let i = 0; i < arr.length; i++) {
            const x = arr[i];
            if (!x || !similar(x.trackName, cand)) continue;
            if (artist && x.artistName && !similar(x.artistName, artist)) continue;
            if (x.syncedLyrics) { hit = x; break; }
            if (!hit && x.plainLyrics) hit = x;
          }
          if (hit) return { synced: hit.syncedLyrics || '', plain: hit.plainLyrics || '' };
        }
      }
    } catch (e) { /* 换下一个候选 */ }
  }
  return null;
}

/* ============ 入口 ============ */
export async function onRequest(context) {
  const { env, request } = context;
  const q = new URL(request.url).searchParams;

  const audio    = (q.get('url') || '').trim().slice(0, 400);
  const title    = (q.get('title') || '').trim().slice(0, 120);
  const artist   = (q.get('artist') || '').trim().slice(0, 120);
  const album    = (q.get('album') || '').trim().slice(0, 120);
  const duration = Math.max(0, Math.min(36000, parseFloat(q.get('duration') || '0') || 0));
  const exact    = q.get('exact') === '1';    /* 前端在正文里手写了歌名 / 歌手：别再用第三方标题改写它 */

  if (!title && !artist) return json({ ok: false, error: '缺少 title / artist' }, 400);

  /* ★ key 里带 v2：改了匹配逻辑（候选标题 / 字形折叠 / 缓存时长）之后，
     旧命名空间下的记录一律作废，省得用户干等旧缓存过期。 */
  const key = 'audmeta:v2:' + await shortHash([audio, title, artist, album, Math.round(duration)].join('|'));
  const refresh = q.get('refresh') === '1';
  if (env.BLOG_KV && !refresh) {
    try {
      const c = await env.BLOG_KV.get(key);
      if (c) {
        const hit = JSON.parse(c);
        return json(hit, 200, (hit && hit.ok) ? 'public, max-age=3600' : 'no-store');
      }
    } catch (e) {}
  }

  /* 限流：单 IP 每分钟 40 次，别被当成第三方接口的刷子 */
  if (env.BLOG_KV) {
    try {
      const ip = request.headers.get('CF-Connecting-IP') || 'x';
      const rk = 'amrl:' + ip;
      const n = parseInt((await env.BLOG_KV.get(rk)) || '0', 10) || 0;
      if (n >= 40) return json({ ok: false, error: '请求过于频繁' }, 429);
      await env.BLOG_KV.put(rk, String(n + 1), { expirationTtl: 60 });
    } catch (e) { /* 限流坏了不影响主流程 */ }
  }

  /* 三路并行：自建歌词库 / 外部歌词 / 封面 */
  const [kashi, lrc, cover] = await Promise.all([
    fromKashi(env, title).catch(function () { return null; }),
    fromLrclib(title, artist, album, duration).catch(function () { return null; }),
    coverFor(title, artist).catch(function () { return null; })
  ]);

  const out = { ok: false, cover: '', synced: '', plain: '', title: title, artist: artist, album: album, by: '' };
  const inputTitle = title;

  if (kashi) {
    /* 曲名以库里为准（能把「随机前缀 + 文件名」纠正回正字）；手写了就尊重手写的 */
    if (kashi.title && !exact) out.title = kashi.title;
    if (kashi.artist && !out.artist) out.artist = kashi.artist;
  }
  if (cover) {
    out.cover = cover.cover || '';
    /* 第三方匹配到的标题更权威（「以心电信」→ 正字「以心電信」）；
       但 KASHI 已经纠正过就不动它 */
    if (cover.title && !exact && out.title === inputTitle) out.title = cover.title;
    out.artist = out.artist || cover.artist;
    out.album = out.album || cover.album;
    out.by = out.by ? (out.by + '+cover') : 'cover';
  }
  /* ★ 歌词合成：只要有「带时间轴」的一律优先（前端才能滚动 + 逐字）。
     自建 KASHI 库若存的就是 LRC，它比第三方更贴，所以排第一。 */
  const kashiSync = (kashi && kashi.lrc) ? kashi.lyrics : '';
  const kashiPlain = (kashi && kashi.lyrics && !kashi.lrc) ? kashi.lyrics : '';
  if (kashiSync) {
    out.synced = kashiSync;
    out.plain = (lrc && lrc.plain) ? lrc.plain : '';
    out.by = (lrc && lrc.plain) ? 'kashi(lrc)+lrclib' : 'kashi(lrc)';
  } else if (lrc && lrc.synced) {
    out.synced = lrc.synced;
    out.plain = kashiPlain || lrc.plain || '';
    out.by = kashiPlain ? 'lrclib+kashi' : 'lrclib';
  } else if (kashiPlain) {
    out.plain = kashiPlain;
    out.by = out.by ? (out.by + '+kashi') : 'kashi';
  } else if (lrc) {
    out.plain = lrc.plain || '';
    out.by = out.by ? (out.by + '+lrclib') : 'lrclib';
  }
  out.ok = !!(out.cover || out.plain || out.synced);

  if (env.BLOG_KV) {
    try {
      await env.BLOG_KV.put(key, JSON.stringify(out), { expirationTtl: out.ok ? TTL_HIT : TTL_MISS });
    } catch (e) {}
  }
  return json(out, 200, out.ok ? 'public, max-age=3600' : 'no-store');
}
