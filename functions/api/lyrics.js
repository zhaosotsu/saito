/* ===== /api/lyrics — KASHI 歌词库（Notion：KASHI_DB_ID） =====
   2026-11-12：Notion 里的列名没变、但类型被改过（select→rich_text、number→text 之类），
   旧代码写死 `p['収録作品'].select.name` / `p['作品序号'].number`，一改类型就全读成空，
   整库塌成一个「作品 0」。现在改成「按类型读值 + 列名候选」，类型怎么变都能读出来。
   另外：歌词是 rich_text，单段上限 2000 字，旧代码只取 [0] 会把长歌词截断，这里全段拼接。
   调试：GET /api/lyrics?debug=1 返回属性名/类型和三条样例，用来核对列名。 */

const NAME_CANDIDATES = {
  title: ['曲名', '歌名', 'タイトル', 'Title', 'Name', '曲'],
  album: ['収録作品', '收录作品', '收錄作品', '作品', 'アルバム', 'Album', 'Release', '所属作品'],
  albumId: ['作品序号', '作品番号', '序号', '番号', 'No', 'No.', 'Order', '並び順'],
  year: ['发行年份', '發行年份', '発売年', '發賣年', '年份', '年', 'Year', '発売日', 'Release Date'],
  credits: ['词曲作者信息', '詞曲作者信息', '作詞作曲', '作词作曲', '作詞・作曲', 'クレジット', 'Credits', 'Author'],
  lyrics: ['歌词', '歌詞', 'Lyrics'],
  track: ['曲序', '曲順', '曲顺', 'Track', 'トラック', 'No. in album']
};

function textOf(p) {
  if (!p) return '';
  const t = p.type;
  try {
    if (t === 'title') return (p.title || []).map(x => x.plain_text || '').join('');
    if (t === 'rich_text') return (p.rich_text || []).map(x => x.plain_text || '').join('');
    if (t === 'select') return p.select ? (p.select.name || '') : '';
    if (t === 'multi_select') return (p.multi_select || []).map(x => x.name || '').join(' / ');
    if (t === 'number') return p.number == null ? '' : String(p.number);
    if (t === 'status') return p.status ? (p.status.name || '') : '';
    if (t === 'date') return p.date ? (p.date.start || '') : '';
    if (t === 'url') return p.url || '';
    if (t === 'email') return p.email || '';
    if (t === 'phone_number') return p.phone_number || '';
    if (t === 'unique_id') return p.unique_id ? String(p.unique_id.number == null ? '' : p.unique_id.number) : '';
    if (t === 'formula') {
      const f = p.formula || {};
      if (f.type === 'string') return f.string || '';
      if (f.type === 'number') return f.number == null ? '' : String(f.number);
      if (f.type === 'date') return f.date ? (f.date.start || '') : '';
      if (f.type === 'boolean') return String(!!f.boolean);
      return '';
    }
    if (t === 'rollup') {
      const r = p.rollup || {};
      if (r.type === 'number') return r.number == null ? '' : String(r.number);
      if (r.type === 'date') return r.date ? (r.date.start || '') : '';
      if (r.type === 'array') return (r.array || []).map(textOf).join('');
      return '';
    }
    if (t === 'people') return (p.people || []).map(x => x.name || '').join(', ');
    if (t === 'files') return (p.files || []).map(x => x.name || '').join(', ');
  } catch (e) { /* 单个属性读挂不影响整条 */ }
  return '';
}

function pick(props, key) {
  const list = NAME_CANDIDATES[key] || [];
  for (const n of list) {
    if (props[n]) return props[n];
  }
  return null;
}

/* 列名被改过时的兜底：按列名里的关键词找，避开已用于其他字段的列 */
function fuzzyKey(pageProps, key) {
  const names = Object.keys(pageProps);
  const words = {
    album: ['収録', '收录', '收錄', 'アルバム', 'album'],
    year: ['年份', '発売', '发售', 'year', 'date', '日付'],
    track: ['曲序', '曲順', 'track', 'トラック'],
    albumId: ['序号', '番号', 'order'],
    credits: ['作詞', '作词', '词曲', '詞曲', 'credit'],
    lyrics: ['歌詞', '歌词', 'lyric']
  }[key] || [];
  const skip = {
    album: /序号|番号|no\.?$/i,
    albumId: /曲名|歌詞|歌词/i
  }[key] || null;
  for (const n of names) {
    const low = n.toLowerCase();
    if (skip && skip.test(n)) continue;
    if (words.some(w => low.includes(w.toLowerCase()))) {
      const p = pageProps[n];
      /* title 列是曲名，别抢 */
      if (key !== 'title' && p && p.type === 'title') continue;
      return p;
    }
  }
  return null;
}

function readPage(page) {
  const props = (page && page.properties) || {};
  let titleProp = pick(props, 'title');
  if (!titleProp) {
    /* 任何库都只有一个 title 列 */
    for (const k of Object.keys(props)) if (props[k] && props[k].type === 'title') { titleProp = props[k]; break; }
  }
  const get = (key) => {
    const p = pick(props, key) || fuzzyKey(props, key);
    return textOf(p);
  };
  return {
    name: textOf(titleProp).trim(),
    album: get('album').trim(),
    albumId: parseInt(get('albumId'), 10),
    year: get('year').trim(),
    credits: get('credits').trim(),
    lyrics: get('lyrics'),
    track: parseInt(get('track'), 10)
  };
}

function num(v) { return Number.isFinite(v) ? v : 0; }

export async function onRequest(context) {
  const NOTION_TOKEN = context.env.NOTION_TOKEN;
  const DATABASE_ID = context.env.KASHI_DB_ID;
  const url = new URL(context.request.url);
  const debug = url.searchParams.get('debug') === '1';

  if (context.request.method === 'OPTIONS') {
    return new Response(null, {
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' }
    });
  }

  if (!NOTION_TOKEN || !DATABASE_ID) {
    return new Response(JSON.stringify({ error: '配置缺失' }), {
      status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  try {
    let allResults = [];
    let cursor = null;
    let hasMore = true;

    while (hasMore) {
      const body = cursor ? { start_cursor: cursor, page_size: 100 } : { page_size: 100 };
      const res = await fetch(`https://api.notion.com/v1/databases/${DATABASE_ID}/query`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${NOTION_TOKEN}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!data || !Array.isArray(data.results)) {
        return new Response(JSON.stringify({ error: (data && data.message) || 'Notion 返回异常' }), {
          status: 502, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      allResults = allResults.concat(data.results);
      hasMore = !!data.has_more;
      cursor = data.next_cursor;
    }

    const rows = allResults.map(readPage).filter(r => r.name);

    if (debug) {
      const first = allResults[0];
      return new Response(JSON.stringify({
        count: allResults.length,
        columns: first ? Object.keys(first.properties || {}).map(k => ({ name: k, type: first.properties[k].type })) : [],
        samples: rows.slice(0, 3).map(r => Object.assign({}, r, { lyrics: (r.lyrics || '').slice(0, 40) }))
      }, null, 1), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }
      });
    }

    /* 分组：优先「作品名」，其次作品序号；都没有就并成一组（前端会降级成平铺列表） */
    const groups = new Map();
    const order = [];
    rows.forEach(r => {
      const key = r.album || (r.albumId ? '#' + r.albumId : '');
      if (!groups.has(key)) {
        groups.set(key, { album: r.album, albumId: r.albumId || 0, year: r.year || '', songs: [] });
        order.push(key);
      }
      const g = groups.get(key);
      if (!g.year && r.year) g.year = r.year;
      if (!g.albumId && r.albumId) g.albumId = r.albumId;
      if (!g.album && r.album) g.album = r.album;
      g.songs.push({ name: r.name, credits: r.credits, lyrics: r.lyrics, track: num(r.track) });
    });

    const result = order.map((key, i) => {
      const g = groups.get(key);
      if (!g.albumId) g.albumId = i + 1;          /* 没序号时按出现顺序给个稳定序号 */
      g.songs.sort((a, b) => (a.track - b.track) || a.name.localeCompare(b.name, 'ja'));
      return g;
    }).sort((a, b) => a.albumId - b.albumId);

    return new Response(JSON.stringify(result), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
}
