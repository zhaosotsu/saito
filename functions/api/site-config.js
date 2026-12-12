// functions/api/site-config.js
// 从 Notion 读取语录 + 社交链接（支持分页，不限100条）
// 密钥一律从环境变量读取，禁止写死在代码里！

/* ★ 开源版改动：这两个库 ID 以前写死在这里，属于站点私有标识，改成环境变量。
   配 QUOTES_DATABASE_ID / SOCIAL_DATABASE_ID；没配就返回空结构，页面不报错。 */

export async function onRequest(context) {
  const env = context.env || {};
  const DATABASE_IDS = {
    quotes: env.QUOTES_DATABASE_ID || '',
    social: env.SOCIAL_DATABASE_ID || ''
  };
  try {
    const NOTION_TOKEN = context.env.IKEMEN_NOTION_TOKEN; // ← 只从环境变量读
    if (!NOTION_TOKEN || !DATABASE_IDS.quotes || !DATABASE_IDS.social) {
      return new Response(JSON.stringify({ quotes: {}, social_links: [], configured: false }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const [quotesData, socialData] = await Promise.all([
      fetchNotionDatabase(DATABASE_IDS.quotes, NOTION_TOKEN),
      fetchNotionDatabase(DATABASE_IDS.social, NOTION_TOKEN)
    ]);

    // 整理语录
    const quotes = {};
    (quotesData.results || []).forEach(item => {
      const p = item.properties;
      const text = p.Title?.title?.[0]?.plain_text;
      const page = p.Page?.select?.name || '';
      const active = p.Active?.checkbox;
      if (text && active !== false) {
        // 所有语录都放入「通用」
        if (!quotes['通用']) quotes['通用'] = [];
        quotes['通用'].push(text);
        // 如果标签是 ike，额外放入「排行榜」
        if (page === 'ike') {
          if (!quotes['排行榜']) quotes['排行榜'] = [];
          quotes['排行榜'].push(text);
        }
      }
    });

    // 整理社交链接
    const socialLinks = (socialData.results || []).map(item => {
      const p = item.properties;
      return {
        name: p.Name?.title?.[0]?.plain_text || '',
        url: p.URL?.url || '',
        sort: p.Sort?.number || 99,
        active: p.Active?.checkbox !== false
      };
    }).filter(l => l.name && l.url);

    return new Response(JSON.stringify({ quotes, social_links: socialLinks }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

async function fetchNotionDatabase(databaseId, token) {
  let allResults = [];
  let cursor = undefined;

  while (true) {
    const body = {};
    if (cursor) body.start_cursor = cursor;

    const response = await fetch(`https://api.notion.com/v1/databases/${databaseId}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`Notion API 请求失败: ${response.status}`);
    }

    const data = await response.json();
    allResults = allResults.concat(data.results || []);

    if (!data.has_more) break;
    cursor = data.next_cursor;
  }

  return { results: allResults };
}
