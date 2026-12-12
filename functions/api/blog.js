/* ===== zhaosotsu 博客 API（functions/api/blog.js）===== */
/* ★ 敏感词检测 / 站长通报：见 src/moderation.js（发帖 / 编辑正文用）。
   ★ 共享模块放在 functions/ 之外（官方支持的写法），不会被当成路由入口。 */
import { scan as modScan, report as modReport, NEED_ACK_MSG as MOD_ACK_MSG } from '../../src/moderation.js';
/* ★ 2026-11-09：文章归属按 uid 记录 / 解析（昵称重名不串号），见 src/articleowner.js */
import { ensureAuthorUidCol, pickAuthorUid } from '../../src/articleowner.js';
/* ★ 2026-11-11：限流计数改走 D1（KV 免费版一天只有 1000 次写） */
import { bumpRate } from '../../src/rl.js';

/* 公开列表的边缘缓存键（见 GET 里的说明）。发布 / 编辑后主动删掉。 */
const LIST_CACHE_KEY = 'https://zhaosotsu.com/__blog-list-cache-v2';
function purgeListCache(context) {
  try {
    if (typeof caches !== 'undefined' && caches.default) {
      context.waitUntil(caches.default.delete(LIST_CACHE_KEY));
    }
  } catch (e) { console.error('list-cache-purge:', e); }
}

var COUNTRY = {
  'CN':'中国','HK':'中国香港','MO':'中国澳门','TW':'中国台湾',
  'JP':'日本','US':'美国','GB':'英国','KR':'韩国','FR':'法国','DE':'德国',
  'CA':'加拿大','AU':'澳大利亚','SG':'新加坡','MY':'马来西亚','TH':'泰国',
  'VN':'越南','ID':'印度尼西亚','PH':'菲律宾','RU':'俄罗斯','IN':'印度',
  'IT':'意大利','ES':'西班牙','NL':'荷兰','SE':'瑞典','NZ':'新西兰',
  'AE':'阿联酋','SA':'沙特阿拉伯','BR':'巴西','AR':'阿根廷','MX':'墨西哥',
  'ZA':'南非','EG':'埃及','UA':'乌克兰','PL':'波兰','CH':'瑞士','AT':'奥地利',
  'BE':'比利时','PT':'葡萄牙','TR':'土耳其','IR':'伊朗','PK':'巴基斯坦',
  'BD':'孟加拉国','LK':'斯里兰卡','MM':'缅甸','KH':'柬埔寨','KZ':'哈萨克斯坦',
  'IE':'爱尔兰','DK':'丹麦','NO':'挪威','FI':'芬兰','CZ':'捷克','HU':'匈牙利'
};

async function cnRegion(env, ip) {
  try {
    const url = 'https://apis.map.qq.com/ws/location/v1/ip?ip=' + ip + '&key=' + env.TENCENT_LBS_KEY;
    const r = await fetch(url);
    if (r.ok) {
      const d = await r.json();
      if (d.status === 0 && d.result && d.result.ad_info) {
        var prov = d.result.ad_info.province || '';
        prov = prov.replace(/(壮族|回族|维吾尔)自治区$/, '').replace(/自治区$/, '').replace(/(省|市)$/, '');
        return prov;
      }
    }
  } catch (e) {}
  return '';
}

function autoTitle(text) {
  var lines = String(text).split('\n');
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i]
      .replace(/<[^>]*>/g, ' ')      /* ★ 去掉 HTML 标签 */
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();
    if (!l) continue;
    var t = l.replace(/^#{1,3}\s*/, '').slice(0, 60).trim();
    if (t) return t;
  }
  return '无题';
}

function firstSentence(text) {
  var clean = String(text).replace(/^[#>\-\s]+/gm, '').trim();
  var m = clean.match(/^[^。！？!?\n]+[。！？!?]?/);
  var s = m ? m[0].trim() : clean;
  return s.slice(0, 120);
}

/* 摘要兜底：去 HTML 标签 + 合并空白 */
function cleanDesc(text) {
  return firstSentence(text)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* 百科源码镜像（KV wt:<slug>）：原位编辑保存时由前端转换生成，只给源码视图用 */
async function wikiMirror(env, slug) {
  if (!env.BLOG_KV || !slug) return '';
  try { return (await env.BLOG_KV.get('wt:' + slug)) || ''; } catch (e) { return ''; }
}

/* 从正文开头里找一张能当封面的图（渲染后的 HTML / wikitext 两种都认）。
   ★ 2026-11-12：列表卡片以前没图就画「渐变 + 首字」，正文明明有图却不用。 */
function pickCover(head) {
  const s = String(head || '');
  if (!s) return '';
  const ok = function (u) {
    u = String(u || '').trim();
    if (!u || /^data:/i.test(u)) return '';
    return u;
  };
  let m = /<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(s);
  if (m && ok(m[1])) return ok(m[1]);
  m = /\|\s*(?:图片|image|照片)\s*=\s*([^\n|}]+)/i.exec(s);
  if (m && ok(m[1])) return ok(m[1]);
  m = /(?:^|\n)[ \t]*(?:i|img|图片|图)\s*:\s*(\S+)/.exec(s);
  if (m && ok(m[1])) return ok(m[1]);
  return '';
}

/* 手动封面：只收站内路径 / http(s)，空串表示没填 */
function cleanCoverUrl(text) {
  const s = String(text || '').trim();
  if (!s || s.length > 500) return '';
  if (!/^(?:https?:\/\/|\/)/i.test(s)) return '';
  if (/^data:/i.test(s)) return '';
  return s;
}

async function articleContent(env, slug, blocks) {
  if (env.DB) {
    try { const a = await env.DB.prepare('SELECT content FROM articles WHERE slug=?').bind(slug).first(); if (a && a.content) return a.content; } catch (e) {}
  }
  if (env.BLOG_KV) { try { const c = await env.BLOG_KV.get(slug); if (c) return c; } catch (e) {} }
  return blocksToText(blocks);
}

function json(data, status) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
/* ---------- 正文 blocks 互转 ---------- */
function inlineToRichText(text) {
  var segs = [];
  var re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|~~[^~]+~~|\[[^\]]+\]\([^)]+\))/g;
  var last = 0, m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) segs.push({ t: text.slice(last, m.index), a: {} });
    var tok = m[0];
    var a = {};
    var c = tok;
    if (/^\*\*[^*]+\*\*$/.test(tok)) { a.bold = true; c = tok.slice(2, -2); }
    else if (/^\*[^*]+\*$/.test(tok)) { a.italic = true; c = tok.slice(1, -1); }
    else if (/^`[^`]+`$/.test(tok)) { a.code = true; c = tok.slice(1, -1); }
    else if (/^~~[^~]+~~$/.test(tok)) { a.strike = true; c = tok.slice(2, -2); }
    else if (/^\[[^\]]+\]\([^)]+\)$/.test(tok)) { var mm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/); c = mm[1]; a.link = mm[2]; }
    segs.push({ t: c, a: a });
    last = re.lastIndex;
  }
  if (last < text.length) segs.push({ t: text.slice(last), a: {} });
  if (!segs.length) segs.push({ t: text, a: {} });
  return segs.map(function (s) {
    var rt = { type: 'text', text: { content: s.t } };
    if (s.a.bold || s.a.italic || s.a.code || s.a.strike || s.a.link) rt.annotations = {};
    if (s.a.bold) rt.annotations.bold = true;
    if (s.a.italic) rt.annotations.italic = true;
    if (s.a.code) rt.annotations.code = true;
    if (s.a.strike) rt.annotations.strikethrough = true;
    if (s.a.link) rt.href = s.a.link;
    return rt;
  });
}

function contentToBlocks(text) {
  const lines = String(text).split('\n');
  const blocks = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    /* 媒体行：短写法 i: / v: / a: 与旧写法「图: / 视频: / 音乐:」都认
       （冒号后必须是 http(s):// 或以 / 开头的地址，免得误伤普通英文句子） */
    const img = line.match(/^(?:i|图)[:：]\s*((?:https?:\/\/|\/)\S.*)$/);
    if (img) { blocks.push({ object: 'block', type: 'image', image: { type: 'external', external: { url: img[1].trim() } } }); continue; }
    const vid = line.match(/^(?:v|视频|影片|video)[:：]\s*((?:https?:\/\/|\/)\S.*)$/i);
    if (vid) { blocks.push({ object: 'block', type: 'video', video: { type: 'external', external: { url: vid[1].trim() } } }); continue; }
    const aud = line.match(/^(?:a|音乐|audio)[:：]\s*((?:https?:\/\/|\/)\S.*)$/i);
    if (aud) { blocks.push({ object: 'block', type: 'audio', audio: { type: 'external', external: { url: aud[1].trim() } } }); continue; }
    const h = line.match(/^(#{1,3})\s+(.*)/);
    if (h) { const lv = h[1].length; blocks.push({ object: 'block', type: 'heading_' + lv, ['heading_' + lv]: { rich_text: inlineToRichText(h[2]) } }); continue; }
    const li = line.match(/^-\s+(.*)/);
    if (li) { blocks.push({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: inlineToRichText(li[1]) } }); continue; }
    const qt = line.match(/^>\s+(.*)/);
    if (qt) { blocks.push({ object: 'block', type: 'quote', quote: { rich_text: inlineToRichText(qt[1]) } }); continue; }
    blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: inlineToRichText(line) } });
  }
  return blocks;
}

function rtToMd(rt) {
  return (rt || []).map(function (t) {
    var s = t.plain_text;
    if (t.annotations && t.annotations.bold) s = '**' + s + '**';
    if (t.annotations && t.annotations.italic) s = '*' + s + '*';
    if (t.annotations && t.annotations.code) s = '`' + s + '`';
    if (t.annotations && t.annotations.strikethrough) s = '~~' + s + '~~';
    if (t.href) s = '[' + s + '](' + t.href + ')';
    return s;
  }).join('');
}

function blocksToText(blocks) {
  var lines = [];
  (blocks || []).forEach(function (b) {
    var type = b.type;
    var rt = (b[type] && b[type].rich_text) ? b[type].rich_text : [];
    var text = rtToMd(rt);
    switch (type) {
      case 'paragraph': lines.push(text); break;
      case 'heading_1': lines.push('# ' + text); break;
      case 'heading_2': lines.push('## ' + text); break;
      case 'heading_3': lines.push('### ' + text); break;
      case 'bulleted_list_item': lines.push('- ' + text); break;
      case 'quote': lines.push('> ' + text); break;
      case 'divider': lines.push(''); break;
      case 'image': { var u = b.image && b.image.type === 'external' ? b.image.external.url : (b.image && b.image.file ? b.image.file.url : ''); if (u) lines.push('i:' + u); break; }
      case 'video': { var v = b.video && b.video.type === 'external' ? b.video.external.url : (b.video && b.video.file ? b.video.file.url : ''); if (v) lines.push('v:' + v); break; }
      case 'audio': { var au = b.audio && b.audio.type === 'external' ? b.audio.external.url : (b.audio && b.audio.file ? b.audio.file.url : ''); if (au) lines.push('a:' + au); break; }
      default: if (text) lines.push(text); break;
    }
  });
  return lines.join('\n');
}

export async function onRequest(context) {
  const { env, request } = context;
  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const DB = env.BLOG_DATABASE_ID;
  if (!TOKEN || !DB) return json({ error: '配置缺失' }, 500);
  const url = new URL(request.url);

  /* ===== GET ===== */
  if (request.method === 'GET') {
    const histAction = url.searchParams.get('action');
    if (histAction === 'history') {
      const hslug = url.searchParams.get('slug');
      if (!hslug) return json({ error: 'no slug' }, 400);
      let arr = [], rev = '1';
      if (env.BLOG_KV) {
        try { const h = await env.BLOG_KV.get('hist:'+hslug); arr = h ? JSON.parse(h) : []; } catch (e) {}
        try { rev = await env.BLOG_KV.get('rev:'+hslug) || '1'; } catch (e) {}
      }
      return json({ ok: true, rev: rev, history: arr });
    }
    const querySlug = url.searchParams.get('slug');
    if (querySlug) {
      /* ★ 下架保护：pub=0 的文章只有已登录用户（写作页编辑）读得到，其余一律 404 */
      if (env.DB) {
        try {
          const pr = await env.DB.prepare('SELECT COALESCE(pub,1) AS pub FROM articles WHERE slug=?').bind(String(querySlug)).first();
          if (pr && Number(pr.pub) === 0) {
            let logged = false;
            try {
              const tk = cookieOf(request, 'blog_auth');
              if (tk && env.BLOG_KV) { const s = await env.BLOG_KV.get('session:' + tk); if (s) { const sess = JSON.parse(s); logged = !!(sess && sess.uid && sess.verified); } }
            } catch (e2) {}
            if (!logged) return json({ ok: false, error: 'not found' }, 404);
          }
        } catch (e) { console.error('pub-detail-guard:', e); }
      }
      const q = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify({ page_size: 1, filter: { property: 'Slug', rich_text: { equals: String(querySlug) } } })
      });
      const qd = await q.json();
      const page = qd.results && qd.results[0];
      if (!page) return json({ ok: false, error: 'not found' }, 404);
      const p = page.properties || {};
      let blocks = [], cursor;
      do {
        const bl = await fetch('https://api.notion.com/v1/blocks/' + page.id + '/children' + (cursor ? '?start_cursor=' + cursor : ''), {
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Notion-Version': '2022-06-28' }
        });
        const bd = await bl.json();
        blocks = blocks.concat(bd.results || []);
        cursor = bd.has_more ? bd.next_cursor : null;
      } while (cursor);
      return json({
        ok: true,
        post: {
          title: p.Title && p.Title.title && p.Title.title[0] ? p.Title.title[0].plain_text : '',
          author: p.Author && p.Author.rich_text && p.Author.rich_text[0] ? p.Author.rich_text[0].plain_text : '',
          desc: p.Desc && p.Desc.rich_text && p.Desc.rich_text[0] ? p.Desc.rich_text[0].plain_text : '',
          tags: (p.Tags && p.Tags.multi_select || []).map(function (t) { return t.name; }),
          cover: p.Cover && p.Cover.rich_text && p.Cover.rich_text[0] ? p.Cover.rich_text[0].plain_text : '',
          content: await articleContent(env, String(querySlug), blocks),
          /* 原位编辑保存过的百科条目：正文在 D1 里是 HTML，源码镜像在 KV 里 */
          wikitext: await wikiMirror(env, String(querySlug)),
          location: p.Location && p.Location.rich_text && p.Location.rich_text[0] ? p.Location.rich_text[0].plain_text : ''
        }
      });
    }

    /* ★ 2026-11-14：列表加 60 秒边缘缓存。
       公开列表每次都要翻 Notion 全库 + 评论库，冷启动实测 4 秒左右；
       同一份结果在 Cloudflare 边缘复用，重复打开基本是毫秒级。
       发布 / 编辑 / 原位保存后主动 purge，不会让新文章等一分钟。 */
    let listCache = null;
    try { if (typeof caches !== 'undefined' && caches.default) listCache = caches.default; } catch (e) {}
    if (listCache) {
      try {
        const hit = await listCache.match(LIST_CACHE_KEY);
        if (hit) {
          const r = new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers: hit.headers });
          r.headers.set('X-List-Cache', 'HIT');
          return r;
        }
      } catch (e) { console.error('list-cache-read:', e); }
    }

    /* 评论计数和下架名单跟文章列表互不依赖，先发出去并行跑，
       别让「文章 → 评论 → 下架」三个串行请求把首屏拖到 4 秒。 */
    const countsPromise = (async function () {
      let counts = {};
      if (!env.COMMENT_DATABASE_ID) return counts;
      let cc;
      do {
        const qb = { page_size: 100 };
        if (cc) qb.start_cursor = cc;
        const cr = await fetch('https://api.notion.com/v1/databases/' + env.COMMENT_DATABASE_ID + '/query', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
          body: JSON.stringify(qb)
        });
        const cd = await cr.json();
        (cd.results || []).forEach(function (it) {
          const sl = it.properties && it.properties.PostSlug && it.properties.PostSlug.rich_text && it.properties.PostSlug.rich_text[0] ? it.properties.PostSlug.rich_text[0].plain_text : '';
          if (sl) counts[sl] = (counts[sl] || 0) + 1;
        });
        cc = cd.has_more ? cd.next_cursor : null;
      } while (cc);
      return counts;
    })().catch(function (e) { console.error('comment-count:', e); return {}; });

    const hiddenPromise = (async function () {
      var hidden = {};
      if (!env.DB) return hidden;
      try {
        const hr = await env.DB.prepare('SELECT slug FROM articles WHERE COALESCE(pub,1)=0').all();
        (hr.results || []).forEach(function (r) { if (r.slug) hidden[r.slug] = 1; });
      } catch (e) { console.error('pub-list-filter:', e); }
      return hidden;
    })();

    /* ★ 翻页拉全：Notion 单次查询最多返回 100 条（page_size 上限）。
       以前只查一次，第 101 篇之后的文章根本不会出现在列表里
       （详情页是按 slug 精确查的，所以「打不开」不会发生，只是列表里没有）。 */
    let results = [];
    let cursor;
    do {
      const qb = {
        page_size: 100,
        sorts: [
          { property: 'Pin', direction: 'descending' },
          { property: 'No', direction: 'descending' }
        ]
      };
      if (cursor) qb.start_cursor = cursor;
      const resp = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify(qb)
      });
      if (!resp.ok) return json({ error: 'Notion 请求失败: ' + (await resp.text()).slice(0, 200) }, resp.status);
      const page = await resp.json();
      results = results.concat(page.results || []);
      cursor = page.has_more ? page.next_cursor : null;
    } while (cursor);

    /* ★ 下架过滤：D1 里 pub=0 的文章不出现在公开列表（D1 里没有行 = 从没下架过，照常显示） */
    const counts = await countsPromise;
    const hiddenSlugs = await hiddenPromise;

    const posts = results.map(function (item) {
      const p = item.properties || {};
      const slug = p.Slug && p.Slug.rich_text && p.Slug.rich_text[0] ? p.Slug.rich_text[0].plain_text : item.id;
      const noVal = p.No && typeof p.No.number === 'number' ? p.No.number : (p.No && p.No.rich_text && p.No.rich_text[0] ? p.No.rich_text[0].plain_text : null);
      return {
        no: noVal,
        slug: slug,
        title: p.Title && p.Title.title && p.Title.title[0] ? p.Title.title[0].plain_text : '未命名',
        desc: p.Desc && p.Desc.rich_text && p.Desc.rich_text[0] ? p.Desc.rich_text[0].plain_text : '',
        tags: (p.Tags && p.Tags.multi_select || []).map(function (t) { return t.name; }),
        date: (p.Date && p.Date.date && p.Date.date.start || item.created_time).slice(0, 10),
        location: p.Location && p.Location.rich_text && p.Location.rich_text[0] ? p.Location.rich_text[0].plain_text : '',
        author: p.Author && p.Author.rich_text && p.Author.rich_text[0] ? p.Author.rich_text[0].plain_text : 'zhaosotsu',
        pinned: !!(p.Pin && p.Pin.checkbox),
        starred: !!(p.Star && p.Star.checkbox),
        views: p.Views && p.Views.number ? p.Views.number : 0,
        cover: p.Cover && p.Cover.rich_text && p.Cover.rich_text[0] ? p.Cover.rich_text[0].plain_text : '',
        likes: p.Likes && p.Likes.number ? p.Likes.number : 0,
        dislikes: p.Dislikes && p.Dislikes.number ? p.Dislikes.number : 0,
        comments: counts[slug] || 0
      };
    }).filter(function (p) { return !hiddenSlugs[p.slug]; });

    /* ★ 2026-11-12：没填 Cover 的文章，优先拿正文里的第一张图当封面。
       只看正文前 6KB（图几乎都在信息栏或开头），一次 IN 查询批量补齐，不逐条查。 */
    if (env.DB) {
      try {
        const need = posts.filter(function (p) { return !p.cover; }).map(function (p) { return p.slug; });
        const coverMap = {};
        for (let i = 0; i < need.length; i += 200) {
          const chunk = need.slice(i, i + 200);
          const ph = chunk.map(function () { return '?'; }).join(',');
          const stmt = env.DB.prepare(
            'SELECT slug, substr(content, 1, 6000) AS head FROM articles WHERE slug IN (' + ph + ')'
          );
          const rs = await stmt.bind.apply(stmt, chunk).all();
          (rs.results || []).forEach(function (r) {
            const c = pickCover(r.head);
            if (c) coverMap[r.slug] = c;
          });
        }
        posts.forEach(function (p) { if (!p.cover && coverMap[p.slug]) p.cover = coverMap[p.slug]; });
      } catch (e) { console.error('cover-from-content:', e); }
    }

    var allTags = [];
    var seen = {};
    posts.forEach(function (p) {
      (p.tags || []).forEach(function (t) { if (!seen[t]) { seen[t] = 1; allTags.push(t); } });
    });
    const out = json({ success: true, posts: posts, allTags: allTags });
    /* 浏览器不缓存（max-age=0），只让 Cloudflare 边缘缓存 60 秒；
       这样刚发完文章刷新列表也不会被本机旧响应挡住。 */
    out.headers.set('Cache-Control', 'public, max-age=0, s-maxage=60');
    out.headers.set('X-List-Cache', 'MISS');
    if (listCache) {
      try { context.waitUntil(listCache.put(LIST_CACHE_KEY, out.clone())); } catch (e) { console.error('list-cache-write:', e); }
    }
    return out;
  }

  /* ===== POST ===== */
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }

    /* ★★★ 除浏览量和点赞外，其余动作必须登录且已认证 */
    var sess = null;
    try {
      const tk = cookieOf(request, 'blog_auth');
      if (tk) { const s = await env.BLOG_KV.get('session:' + tk); if (s) sess = JSON.parse(s); }
    } catch (e) {}
    const isAuthed = !!(sess && sess.uid && sess.verified);
    const PUBLIC_ACTIONS = ['view', 'postvote'];
    if (PUBLIC_ACTIONS.indexOf(body.action) < 0 && !isAuthed) {
      return json({ error: '未授权' }, 401);
    }

    /* ★ 2026-11-09：封禁账号不能借着旧 session 继续发文 / 编辑。
       以前这里只看 sess.verified，users.banned 只在评论 / 私信 / 弹幕里查过 ——
       一个已认证的账号被后台封禁后，手里的 cookie 还能继续发文章。 */
    if (isAuthed && PUBLIC_ACTIONS.indexOf(body.action) < 0 && env.DB) {
      try {
        const bn = await env.DB.prepare('SELECT banned FROM users WHERE uid=?').bind(String(sess.uid)).first();
        if (!bn) return json({ error: '账号不存在或已注销，请重新登录' }, 403);
        if (Number(bn.banned) === 1) return json({ error: '账号已被封禁，无法进行此操作' }, 403);
      } catch (e) { /* D1 出错时放行，别把正常发文打挂 */ }
    }

    /* ===== 原位编辑（2026-11-12）=====
       文章页把正文变成可编辑区，保存时只替换 articles.content，不动标题 / 日期 / 归属。
       登录与「已认证」在上面的统一校验里已经挡过；这里再校一次归属：
       作者本人（author_uid 一致），或者老文章没登记归属时的「昵称一致」兜底。 */
    if (body.action === 'inplace') {
      const ipslug = String(body.slug || '').trim();
      const ipcontent = String(body.content || '');
      if (!ipslug || !ipcontent.trim()) return json({ error: '正文为空' }, 400);
      if (ipcontent.length > 400000) return json({ error: '正文过长（上限 400KB）' }, 413);
      if (!env.DB) return json({ error: '数据库不可用' }, 500);
      try {
        const hasOwnerCol = await ensureAuthorUidCol(env.DB);
        const row = await env.DB.prepare(
          'SELECT ' + (hasOwnerCol ? 'author_uid, ' : '') + 'author FROM articles WHERE slug=?'
        ).bind(ipslug).first();
        if (!row) return json({ error: '找不到这篇文章（可能还没落到 D1，请先用编辑器保存一次）' }, 404);

        let mine = false;
        if (hasOwnerCol && row.author_uid && String(row.author_uid) === String(sess.uid)) mine = true;
        if (!mine) {
          let myNick = String(sess.name || '');
          try {
            const u = await env.DB.prepare('SELECT nick FROM users WHERE uid=?').bind(String(sess.uid || '')).first();
            if (u && u.nick) myNick = String(u.nick);
          } catch (e2) {}
          if (myNick && row.author && String(row.author) === myNick) mine = true;
        }
        if (!mine) return json({ error: '只能原位编辑自己的条目' }, 403);

        await env.DB.prepare('UPDATE articles SET content=?, updated_at=? WHERE slug=?')
          .bind(ipcontent, Date.now(), ipslug).run();

        /* ★ 2026-11-12：HTML 是真相，wikitext 只是镜像。
           content 存渲染后的 HTML（原位编辑直接可写），同时把转换器生成的 wikitext
           存进 KV wt:<slug>，给「编辑本页 / 源码视图」用。
           镜像写失败不影响正文（正文已经落库），只是源码视图会退回 HTML。 */
        let mirrored = false;
        const ipwt = String(body.wikitext || '');
        if (ipwt.trim() && env.BLOG_KV) {
          if (ipwt.length > 400000) {
            purgeListCache(context);
            return json({ ok: true, slug: ipslug, length: ipcontent.length, mirrored: false, warn: '镜像过长，已跳过' });
          }
          try {
            await env.BLOG_KV.put('wt:' + ipslug, ipwt);
            mirrored = true;
          } catch (e3) { console.error('wt-mirror:', e3); }
        }
        purgeListCache(context);
        return json({ ok: true, slug: ipslug, length: ipcontent.length, mirrored: mirrored });
      } catch (e) {
        return json({ error: '保存失败: ' + (e && e.message ? e.message : String(e)) }, 500);
      }
    }
    /* ★ 2026-10-30 安全修复：给两个公开动作加节流。
       以前 view / postvote 完全不限流，而它们每次都要「先 query 再 PATCH Notion」，
       Notion 官方限 3 req/s —— 并发送这个接口能把全站的文章列表一起拖慢（等于免费 DoS），
       顺便还能刷出任意浏览量 / 点赞数。
       按 IP + 分钟分桶：view 每分钟 20 次、postvote 每分钟 10 次；
       超了返回 {ok:true, throttled:true}，前端不会弹错。
       ★ 2026-11-11：计数从 KV 搬去 D1（src/rl.js）—— 以前每看一篇文章就写一次 KV，
         一天几百次阅读就把 1000 次写额度吃穿，连带登录 / 发文一起 429。
       阈值和窗口都没变，只是计数换了地方。 */
    if (PUBLIC_ACTIONS.indexOf(body.action) >= 0) {
      try {
        const ip0 = request.headers.get('CF-Connecting-IP') || 'x';
        const lim = body.action === 'view' ? 20 : 10;
        const rk0 = 'pv:' + body.action + ':' + ip0 + ':' + Math.floor(Date.now() / 60000);
        if (await bumpRate(env, rk0, lim, 180)) return json({ ok: true, throttled: true });
      } catch (e) { /* 限流本身失败时放行，不影响正常阅读 */ }
    }

    /* 浏览量 +1（无需密码） */
    if (body && body.action === 'view' && body.slug) {
      try {
        const vq = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
          body: JSON.stringify({ page_size: 1, filter: { property: 'Slug', rich_text: { equals: String(body.slug) } } })
        });
        const vd = await vq.json();
        const vpage = vd.results && vd.results[0];
        if (vpage) {
          const cur = vpage.properties && vpage.properties.Views && vpage.properties.Views.number ? vpage.properties.Views.number : 0;
          await fetch('https://api.notion.com/v1/pages/' + vpage.id, {
            method: 'PATCH',
            headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
            body: JSON.stringify({ properties: { 'Views': { number: cur + 1 } } })
          });
          return json({ ok: true });
        }
      } catch (e) {}
      return json({ ok: false }, 500);
    }

    /* 文章点赞/点踩（无需密码） */
    if (body && body.action === 'postvote' && body.slug) {
      try {
        const pv = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
          body: JSON.stringify({ page_size: 1, filter: { property: 'Slug', rich_text: { equals: String(body.slug) } } })
        });
        const pvd = await pv.json();
        const pp = pvd.results && pvd.results[0];
        if (pp) {
          const props = pp.properties || {};
          const curL = props.Likes && props.Likes.number ? props.Likes.number : 0;
          const curD = props.Dislikes && props.Dislikes.number ? props.Dislikes.number : 0;
          var dL = 0;
          var dD = 0;
          var prev = body.prevType || '';
          var next = body.type || '';
          if (prev === 'like') dL -= 1;
          if (prev === 'dislike') dD -= 1;
          if (next === 'like') dL += 1;
          if (next === 'dislike') dD += 1;
          await fetch('https://api.notion.com/v1/pages/' + pp.id, {
            method: 'PATCH',
            headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
            body: JSON.stringify({ properties: { 'Likes': { number: Math.max(0, curL + dL) }, 'Dislikes': { number: Math.max(0, curD + dD) } } })
          });
          return json({ ok: true });
        }
      } catch (e) {}
      return json({ ok: false }, 500);
    }

    /* 蜜罐 + 时限（防刷，无需密码） */
    if (body.hp && String(body.hp).trim() !== '') return json({ error: 'spam' }, 400);
    var postElapsed = Date.now() - (parseInt(body.loadTime, 10) || 0);
    if (postElapsed < 1500) return json({ error: '请稍候再提交' }, 400);

    /* ★ 敏感词门禁：只拦「发帖 / 编辑正文」，不拦 view / 点赞 / clearblocks 这些轻操作。
       命中且没带 ack=1 → 先返回 needAck，前端弹「三思而行」；
       用户确认后带 ack=1 重发，这里才写 modlog + 通报站长。 */
    if (!body.action || body.action === 'edit') {
      const modSrc = [
        String(body.title || ''),
        String(body.desc || ''),
        Array.isArray(body.tags) ? body.tags.join(' ') : '',
        String(body.content || '').replace(/<[^>]*>/g, ' ')
      ].join('\n');
      const modHit = await modScan(env, modSrc);
      if (modHit.hits.length) {
        if (String(body.ack || '') !== '1') {
          return json({ ok: false, needAck: true, hits: modHit.hits, error: MOD_ACK_MSG });
        }
        await modReport(env, {
          kind: 'post',
          slug: String(body.slug || ''),
          uid: (sess && sess.uid) || '',
          nick: (sess && sess.name) || String(body.author || ''),
          hits: modHit.hits,
          text: modSrc,
          request: request
        });
      }
    }

    /* 分批删除旧正文块（编辑用） */
    if (body && body.action === 'clearblocks' && body.slug) {
      const cq = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify({ page_size: 1, filter: { property: 'Slug', rich_text: { equals: String(body.slug) } } })
      });
      const cd = await cq.json();
      const cpage = cd.results && cd.results[0];
      if (!cpage) return json({ error: '文章不存在' }, 404);
      const bl = await fetch('https://api.notion.com/v1/blocks/' + cpage.id + '/children', {
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Notion-Version': '2022-06-28' }
      });
      const bd = await bl.json();
      const olds = bd.results || [];
      const batch = olds.slice(0, 30);
      await Promise.all(batch.map(function (b) {
        return fetch('https://api.notion.com/v1/blocks/' + b.id, {
          method: 'DELETE',
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Notion-Version': '2022-06-28' }
        });
      }));
      return json({ ok: true, more: olds.length > 30 || !!bd.has_more });
    }

    /* 追加新正文块（编辑用，每批 ≤100） */
    if (body && body.action === 'appendblocks' && body.slug) {
      const aq = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify({ page_size: 1, filter: { property: 'Slug', rich_text: { equals: String(body.slug) } } })
      });
      const ad = await aq.json();
      const apage = ad.results && ad.results[0];
      if (!apage) return json({ error: '文章不存在' }, 404);
      const blocks = contentToBlocks(String(body.content || ''));
      for (let i = 0; i < blocks.length; i += 100) {
        await fetch('https://api.notion.com/v1/blocks/' + apage.id + '/children', {
          method: 'PATCH',
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
          body: JSON.stringify({ children: blocks.slice(i, i + 100) })
        });
      }
      purgeListCache(context);
      return json({ ok: true });
    }

    /* 编辑文章 */
    if (body && body.action === 'edit') {
      try {
        const eslug = String(body.slug || '').trim();
        const econtent = String(body.content || '').trim();
        if (!eslug) return json({ error: '缺少 slug' }, 400);
        if (!econtent) return json({ error: '正文不能为空' }, 400);
        const eq = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
          body: JSON.stringify({ page_size: 1, filter: { property: 'Slug', rich_text: { equals: eslug } } })
        });
        const eqd = await eq.json();
        const epage = eqd.results && eqd.results[0];
        if (!epage) return json({ error: '文章不存在' }, 404);
        const eprops = {
          'Title': { title: [{ text: { content: String(body.title || '').trim() || autoTitle(econtent) } }] },
          'Desc': { rich_text: [{ text: { content: String(body.desc || '').trim() || cleanDesc(econtent) } }] }
        };
        if (Array.isArray(body.tags) && body.tags.length) eprops['Tags'] = { multi_select: body.tags.slice(0, 5).map(function (t) { return { name: String(t).trim() }; }) };
        if (body.author) eprops['Author'] = { rich_text: [{ text: { content: String(body.author).trim().slice(0, 20) } }] };
        /* 手动封面：只更新明确传入且合法的值，留空保持原封面不动 */
        const ecover = cleanCoverUrl(body.cover);
        if (ecover) eprops['Cover'] = { rich_text: [{ text: { content: ecover } }] };
        await fetch('https://api.notion.com/v1/pages/' + epage.id, {
          method: 'PATCH',
          headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
          body: JSON.stringify({ properties: eprops })
        });
        if (env.BLOG_KV) {
          const oldContent = (await env.BLOG_KV.get(eslug)) || '';
          const orev = (await env.BLOG_KV.get('rev:'+eslug)) || '1';
          const nrev = (parseInt(orev,10)||1) + 1;
          await env.BLOG_KV.put('rev:'+eslug, String(nrev));
          let arr = [];
          try { const h = await env.BLOG_KV.get('hist:'+eslug); arr = h ? JSON.parse(h) : []; } catch(e){}
          arr.push({ t: Date.now(), r: nrev, title: String(body.title||''), content: oldContent });
          if (arr.length > 20) arr = arr.slice(-20);
          await env.BLOG_KV.put('hist:'+eslug, JSON.stringify(arr));
          try { await env.BLOG_KV.delete('trans:'+eslug+':'+orev+':en'); await env.BLOG_KV.delete('trans:'+eslug+':'+orev+':ja'); } catch(e){}
          await env.BLOG_KV.put(eslug, String(body.content||''));
          /* 源码编辑器存的就是 wikitext，原位编辑留下的镜像已经没有意义，删掉免得两边打架 */
          try { await env.BLOG_KV.delete('wt:' + eslug); } catch (e4) {}
        }
        if (env.DB) {
          try {
            /* ★ 从 Notion 页面属性里取全字段。
               原来只写 content，行不存在时会造出 no/title/date/author 全为 NULL 的残行。 */
            const ep = (epage && epage.properties) || {};
            const exNo = ep.No && typeof ep.No.number === 'number' ? ep.No.number : 0;
            const exTitle = String(body.title || '').trim() || autoTitle(econtent);
            const exDate = String((ep.Date && ep.Date.date && ep.Date.date.start) || new Date().toISOString()).slice(0, 10);
            const exAuthor = (ep.Author && ep.Author.rich_text && ep.Author.rich_text[0])
                           ? ep.Author.rich_text[0].plain_text
                           : String(body.author || '').trim();

            /* 先读旧值，避免 INSERT OR REPLACE 把 meta / top / starred / pub / 文章归属冲掉 */
            const hasOwnerCol = await ensureAuthorUidCol(env.DB);
            let exMeta = '{}', exTop = 0, exStar = 0, exPub = 1, exAuthorUid = '';
            try {
              const old = await env.DB.prepare(
                'SELECT meta, top, starred, pub' + (hasOwnerCol ? ', author_uid' : '') + ' FROM articles WHERE slug=?'
              ).bind(eslug).first();
              if (old) {
                if (old.meta) exMeta = old.meta;
                if (old.top != null) exTop = old.top;
                if (old.starred != null) exStar = old.starred;
                if (old.pub != null) exPub = old.pub;
                if (hasOwnerCol && old.author_uid) exAuthorUid = String(old.author_uid);
              }
            } catch (e2) {}

            /* ★ 2026-11-09：老文章没登记归属时，编辑者就是作者本人（昵称一致）才补上 —— 只补不覆盖，
               重名账号互相编辑时不会把文章抢过去。 */
            if (hasOwnerCol && !exAuthorUid && sess && sess.uid) {
              let myNick = String(sess.name || '');
              try {
                const u = await env.DB.prepare('SELECT nick FROM users WHERE uid=?').bind(String(sess.uid)).first();
                if (u && u.nick) myNick = u.nick;
              } catch (e3) {}
              if (myNick && exAuthor === myNick) exAuthorUid = String(sess.uid);
            }

            /* ★ UPSERT：REPLACE 会先删后插，把 created_at / views 一起重置（详见 admin.js 里同样的注释） */
            const colList = '(slug, id, no, title, date, author, content, meta, top, starred, pub, created_at, updated_at'
                          + (hasOwnerCol ? ', author_uid' : '') + ')';
            const markList = '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?' + (hasOwnerCol ? ', ?' : '');
            const args = [
              eslug,
              epage.id || '',
              exNo,
              exTitle,
              exDate,
              exAuthor,
              String(body.content || ''),
              exMeta,
              exTop,
              exStar,
              exPub,
              new Date().toISOString(),
              Date.now()
            ];
            if (hasOwnerCol) args.push(exAuthorUid);

            await env.DB.prepare(
              'INSERT INTO articles ' + colList +
              ' VALUES (' + markList + ') ' +
              'ON CONFLICT(slug) DO UPDATE SET id=excluded.id, no=excluded.no, title=excluded.title, date=excluded.date, ' +
              'author=excluded.author, content=excluded.content, meta=excluded.meta, top=excluded.top, ' +
              'starred=excluded.starred, pub=excluded.pub, updated_at=excluded.updated_at' +
              (hasOwnerCol ? ", author_uid=COALESCE(NULLIF(excluded.author_uid,''), articles.author_uid)" : '')
            ).bind(...args).run();
          } catch (e) {
            console.error('edit-d1:', e);
          }
        }
        purgeListCache(context);
        return json({ ok: true, slug: eslug });
      } catch (e) {
        return json({ error: '编辑失败: ' + (e && e.message ? e.message : String(e)) }, 500);
      }
    }

    /* ===== 发新文章 ===== */
    const contentRaw = String(body.content || '');
    const content = contentRaw.trim();
    if (!content) return json({ error: '正文不能为空' }, 400);

    const title = String(body.title || '').trim() || autoTitle(content);
    const desc = String(body.desc || '').trim() || cleanDesc(content);
    const slugRaw = String(body.slug || '').trim();
    if (slugRaw && !/^[a-zA-Z0-9_-]+$/.test(slugRaw)) return json({ error: 'Slug 只能含英文/数字/-/_' }, 400);

    const ld = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
      body: JSON.stringify({ page_size: 100 })
    }).then(function (r) { return r.json(); });
    /* 编号 = max(Notion 里的最大值, KV 里记的计数器) + 1
       —— 保证只增不减，Notion 里删了文章编号也不会退回去撞旧数据 */
    let maxNo = 0;
    (ld.results || []).forEach(function (it) {
      const n = it.properties && it.properties.No && it.properties.No.number;
      if (typeof n === 'number' && n > maxNo) maxNo = n;
    });

    let seqNo = 0;
    if (env.BLOG_KV) {
      try { seqNo = parseInt((await env.BLOG_KV.get('post:seq')) || '0', 10) || 0; } catch (e) {}
    }

    /* 第三层兜底：D1 里记着的最大编号 */
    let d1Max = 0;
    if (env.DB) {
      try {
        const r = await env.DB.prepare('SELECT MAX(CAST(no AS INTEGER)) AS m FROM articles').first();
        if (r && typeof r.m === 'number' && r.m > d1Max) d1Max = r.m;
      } catch (e) {}
    }

    const no = Math.max(maxNo, seqNo, d1Max) + 1;
    const slug = slugRaw || String(no);

    if (env.BLOG_KV) {
      try { await env.BLOG_KV.put('post:seq', String(no)); } catch (e) {}
    }

    const ip = request.headers.get('CF-Connecting-IP') || '';
    const cc = (request.headers.get('CF-IPCountry') || '').toUpperCase();
    let location = '';
    if (cc === 'HK') location = '中国香港';
    else if (cc === 'MO') location = '中国澳门';
    else if (cc === 'TW') location = '中国台湾';
    else if (cc === 'CN') location = (await cnRegion(env, ip)) || '中国';
    else location = COUNTRY[cc] || '';

    const props = {
      'Title': { title: [{ text: { content: title } }] },
      'Slug':  { rich_text: [{ text: { content: slug } }] },
      'No':    { number: no },
      'Location': { rich_text: [{ text: { content: String(location).slice(0, 30) } }] }
    };
    if (body.author) props['Author'] = { rich_text: [{ text: { content: String(body.author).trim().slice(0, 20) } }] };
    if (desc) props['Desc'] = { rich_text: [{ text: { content: String(desc).slice(0, 200) } }] };
    if (body.tags && body.tags.length) props['Tags'] = { multi_select: body.tags.slice(0, 5).map(function (t) { return { name: String(t).trim() }; }) };

    /* ===== 从正文里抽封面 ===== */
    var imgUrls = [];
    if (Array.isArray(body.imgUrls)) {
      imgUrls = body.imgUrls.map(function (u) { return String(u).trim(); }).filter(Boolean);
    } else if (body.imgUrl) {
      imgUrls = String(body.imgUrl).split('\n').map(function (u) { return u.trim(); }).filter(Boolean);
    }

    var ctext = String(content);

    /* ① live 行优先：取竖线前面那个图片 URL（短写 l: 也认） */
    var liveM = ctext.match(/^(?:l|lp|live|lives|实况)[:：]\s*((?:https?:\/\/|\/)\S+?)\s*[|｜]/im);

    /* ② 「图:」行（短写 i: 也认） */
    var lineM = ctext.match(/^(?:i|图)[:：]\s*((?:https?:\/\/|\/)\S+)/im);

    /* ③ 正文里的 <img> 标签 */
    var htmlM = ctext.match(/<img[^>]+src="([^"]+)"/i);

    /* ④ 兜底：正文里第一个图片 URL */
    var anyM = ctext.match(/https?:\/\/[^\s"'<>]+\.(png|jpe?g|gif|webp|avif|bmp)/i);

    var firstCover = (liveM && liveM[1])
                  || imgUrls[0]
                  || (lineM && lineM[1])
                  || (htmlM && htmlM[1])
                  || (anyM && anyM[0])
                  || '';
    /* 手动封面优先于「正文第一张图」 */
    var manualCover = cleanCoverUrl(body.cover);
    if (manualCover) firstCover = manualCover;

    if (firstCover) {
      props['Cover'] = { rich_text: [{ text: { content: String(firstCover).trim().slice(0, 500) } }] };
    }
    /* ===== 创建 Notion 页面 ===== */
    const create = await fetch('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
      body: JSON.stringify({ parent: { database_id: DB }, properties: props })
    });
    if (!create.ok) return json({ error: '创建失败: ' + (await create.text()).slice(0, 200) }, 500);
    const created = await create.json();
    /* ★ 每一步单独 try，失败也照样返回 200 + 详细报告 */
    var report = { kv: 'skip', d1: 'skip' };

    if (env.BLOG_KV) {
      try {
        await env.BLOG_KV.put(slug, String(body.content || ''));
        await env.BLOG_KV.put('rev:' + slug, '1');
        const init = [{ t: Date.now(), r: 1, title: title, content: String(body.content || '') }];
        await env.BLOG_KV.put('hist:' + slug, JSON.stringify(init));
        report.kv = 'ok';
      } catch (e) {
        report.kv = 'FAIL: ' + ((e && e.message) || e);
        console.error('publish-kv:', e);
      }
    }

    if (env.DB) {
      try {
        /* ★ 2026-11-09：文章归属记到 uid 上，昵称只用于展示
           （同名账号不会互相抢文章 / 串主页）。见 src/articleowner.js。 */
        const hasOwnerCol = await ensureAuthorUidCol(env.DB);
        let authorUid = '';
        if (hasOwnerCol && sess && sess.uid) {
          let myNick = String(sess.name || '');
          try {
            const u = await env.DB.prepare('SELECT nick FROM users WHERE uid=?').bind(String(sess.uid)).first();
            if (u && u.nick) myNick = u.nick;
          } catch (e2) {}
          authorUid = await pickAuthorUid(env.DB, body.author, sess.uid, myNick);
        }
        const colList = '(slug, id, no, title, date, author, content, meta, top, starred, pub, created_at, updated_at'
                      + (hasOwnerCol ? ', author_uid' : '') + ')';
        const markList = "?, ?, ?, ?, ?, ?, ?, '{}', 0, 0, 1, ?, ?" + (hasOwnerCol ? ', ?' : '');
        const args = [
          slug, created.id, no,
          title,                                    /* ★ 补上这一行 */
          new Date().toISOString().slice(0, 10),
          (body.author || ''),
          String(body.content || ''),
          new Date().toISOString(),
          Date.now()
        ];
        if (hasOwnerCol) args.push(authorUid);
        await env.DB.prepare(
          /* ★ UPSERT：新发布时插入；slug 已存在（极少见）只更新正文相关字段，
             不碰 meta / top / starred / pub（REPLACE 会把它们重置成默认值）。 */
          'INSERT INTO articles ' + colList +
          ' VALUES (' + markList + ') ' +
          'ON CONFLICT(slug) DO UPDATE SET id=excluded.id, no=excluded.no, title=excluded.title, ' +
          'date=excluded.date, author=excluded.author, content=excluded.content, updated_at=excluded.updated_at' +
          (hasOwnerCol ? ", author_uid=COALESCE(NULLIF(excluded.author_uid,''), articles.author_uid)" : '')
        ).bind(...args).run();
        report.d1 = 'ok';
      } catch (e) {
        report.d1 = 'FAIL: ' + ((e && e.message) || e);
        console.error('publish-d1:', e);
      }
    }

    if (!env.BLOG_KV && !env.DB) {
      return json({ error: '存储未绑定，无法发布' }, 500);
    }
    purgeListCache(context);
    return json({ ok: true, slug: slug, no: no, location: location, report: report });
  }

  return json({ error: 'method not allowed' }, 405);
}
