/* ===== functions/api/wiki.js —— 站内百科专区（2026-11-11 新增） =====
   背景：首页日历里点事件名，以前一律弹「百度百科 / 维基百科」站外导链。
   现在改成「站内条目优先」：只要博客里有一篇打了「百科」标签的文章，首页就导到它。
   这里只负责把这类文章列出来（首页的百科书架 + 事件名的站内匹配都读它）。

   设计要点：
   · **不新增 Notion 属性**：约定 Tags 里带「百科」就是百科条目，
     博客页 /blog?tag=百科 天然就是专区入口（blog-list.js 本来就吃 ?tag=）。
   · **不写 KV**：KV 免费版每天只有 1000 次写（见 ARCHITECTURE.md 坑 22），
     这里只做 isolate 内 5 分钟缓存 + 浏览器 60 秒缓存，够用且不占额度。
   · 下架（D1 articles.pub=0）的条目要滤掉，口径跟 /api/blog 列表一致。
   · ★ 别给这个接口返回 5xx：Pages 会把 Functions 的 5xx 换成平台自己的
     `error code: 502` 纯文本页（2026-11-11 实测），前端拿不到 JSON。
     所有「可预期的失败」都用 HTTP 200 + `ok:false` 回去。

   ★ 一个已经踩过的坑：Notion 的 multi_select 过滤 **要求选项已经存在**。
     如果还没有任何文章用过「百科」这个标签，`filter: {multi_select:{contains:'百科'}}`
     会直接 400（validation_error: multi_select option "百科" not found）。
     这时不是故障，按「专区还空着」处理（`ok:true, items:[], note:'notag'`），
     等你在博客里发第一篇打「百科」标签的文章，Notion 会自动建出这个选项，接口就正常了。 */

let CACHE = { at: 0, items: null };
const TTL = 5 * 60 * 1000;

function json(data, status = 200, extra = {}) {
  const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extra);
  return new Response(JSON.stringify(data), { status, headers: h });
}

export async function onRequest(context) {
  const { env } = context;

  /* 只读接口：POST / DELETE 一律拒掉，免得被当成写入面 */
  if (context.request.method !== 'GET') {
    return json({ ok: false, error: 'method not allowed' }, 405);
  }

  if (CACHE.items && Date.now() - CACHE.at < TTL) {
    return json({ ok: true, tag: '百科', cached: true, items: CACHE.items },
      200, { 'Cache-Control': 'public, max-age=60' });
  }

  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const DB = env.BLOG_DATABASE_ID;
  if (!TOKEN || !DB) return json({ ok: false, error: '配置缺失' }, 200);

  try {
    let results = [];
    let cursor;
    do {
      const body = {
        page_size: 100,
        filter: { property: 'Tags', multi_select: { contains: '百科' } },
        sorts: [
          { property: 'Pin', direction: 'descending' },
          { property: 'No', direction: 'descending' }
        ]
      };
      if (cursor) body.start_cursor = cursor;
      const r = await fetch(`https://api.notion.com/v1/databases/${DB}/query`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${TOKEN}`,
          'Content-Type': 'application/json',
          'Notion-Version': '2022-06-28'
        },
        body: JSON.stringify(body)
      });
      if (!r.ok) {
        const txt = await r.text();
        /* 选项还不存在 = 专区还没有条目，不是错误（见文件头注释） */
        if (r.status === 400 && /multi_select option .* not found/i.test(txt)) {
          return json({ ok: true, tag: '百科', items: [], note: 'notag' },
            200, { 'Cache-Control': 'public, max-age=60' });
        }
        return json({ ok: false, error: 'Notion 请求失败: ' + txt.slice(0, 160), items: [] }, 200);
      }
      const d = await r.json();
      results = results.concat(d.results || []);
      cursor = d.has_more ? d.next_cursor : null;
    } while (cursor);

    /* 下架过滤（D1 没有行 = 从未下架，照常显示） */
    const hidden = {};
    if (env.DB) {
      try {
        const hr = await env.DB.prepare('SELECT slug FROM articles WHERE COALESCE(pub,1)=0').all();
        (hr.results || []).forEach(function (row) { if (row.slug) hidden[row.slug] = 1; });
      } catch (e) { console.error('wiki-hidden:', e); }
    }

    const items = results.map(function (item) {
      const p = item.properties || {};
      const slug = (p.Slug && p.Slug.rich_text && p.Slug.rich_text[0]) ? p.Slug.rich_text[0].plain_text : item.id;
      return {
        slug: slug,
        no: (p.No && typeof p.No.number === 'number') ? p.No.number : null,
        title: (p.Title && p.Title.title && p.Title.title[0]) ? p.Title.title[0].plain_text : '未命名',
        desc: (p.Desc && p.Desc.rich_text && p.Desc.rich_text[0]) ? p.Desc.rich_text[0].plain_text : '',
        date: ((p.Date && p.Date.date && p.Date.date.start) || item.created_time || '').slice(0, 10),
        tags: ((p.Tags && p.Tags.multi_select) || []).map(function (t) { return t.name; }),
        pinned: !!(p.Pin && p.Pin.checkbox),
        starred: !!(p.Star && p.Star.checkbox)
      };
    }).filter(function (it) { return !hidden[it.slug]; });

    CACHE = { at: Date.now(), items: items };
    return json({ ok: true, tag: '百科', items: items }, 200, { 'Cache-Control': 'public, max-age=60' });
  } catch (e) {
    console.error('wiki:', e);
    /* 出错时如果手里有旧缓存，宁可给旧的也别让首页书架空掉 */
    if (CACHE.items) return json({ ok: true, tag: '百科', cached: true, stale: true, items: CACHE.items }, 200);
    return json({ ok: false, error: '百科专区加载失败', items: [] }, 200);
  }
}
