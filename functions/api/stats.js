export async function onRequest(context) {
  const { env } = context;
  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const BLOG_DB = env.BLOG_DATABASE_ID;
  const COMMENT_DB = env.COMMENT_DATABASE_ID;
  if (!TOKEN || !BLOG_DB) return json({ error: '配置缺失' }, 500);

  const START_DATE = '2026-05-23'; /* 建站日期，可改 */

  try {
    let posts = 0;
    let views = 0;
    /* ★ 翻页拉全：Notion 单次最多 100 条，只查一次的话「文章数 / 总浏览量」到 100 就封顶 */
    let cursor;
    do {
      const qb = { page_size: 100 };
      if (cursor) qb.start_cursor = cursor;
      const br = await fetch(`https://api.notion.com/v1/databases/${BLOG_DB}/query`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify(qb)
      });
      if (!br.ok) break;
      const bd = await br.json();
      const rows = bd.results || [];
      posts += rows.length;
      rows.forEach(function (it) {
        const n = it.properties?.Views?.number;
        if (typeof n === 'number') views += n;
      });
      cursor = bd.has_more ? bd.next_cursor : null;
    } while (cursor);

    let comments = 0;
    if (COMMENT_DB) {
      let cursor;
      let total = 0;
      do {
        const qb = { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) };
        const cr = await fetch(`https://api.notion.com/v1/databases/${COMMENT_DB}/query`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
          body: JSON.stringify(qb)
        });
        const cd = await cr.json();
        total += (cd.results || []).length;
        cursor = cd.has_more ? cd.next_cursor : null;
      } while (cursor);
      comments = total;
    }

    const days = Math.max(0, Math.floor((Date.now() - new Date(START_DATE).getTime()) / 86400000));

    return json({ ok: true, posts: posts, comments: comments, views: views, days: days });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}
