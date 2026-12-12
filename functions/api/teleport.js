export async function onRequest(context) {
  const { env } = context;
  const NOTION_TOKEN = env.IKEMEN_NOTION_TOKEN || env.NOTION_TOKEN;
  const TELEPORT_DATABASE_ID = env.TELEPORT_DATABASE_ID;

  if (!NOTION_TOKEN || !TELEPORT_DATABASE_ID) {
    return new Response(
      JSON.stringify({ error: 'TELEPORT 环境变量未配置' }), 
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  try {
    const response = await fetch(`https://api.notion.com/v1/databases/${TELEPORT_DATABASE_ID}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${NOTION_TOKEN}`,
        'Content-Type': 'application/json',
        'Notion-Version': '2022-06-28'
      },
      body: JSON.stringify({
        sorts: [{ property: 'Order', direction: 'ascending' }],
        page_size: 50
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      return new Response(
        JSON.stringify({ error: 'Notion 请求失败', details: errText }), 
        { status: response.status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }

    const data = await response.json();
    const list = data.results.map(item => {
      const props = item.properties || {};
      return {
        title: props.Title?.title?.[0]?.plain_text || '未命名',
        url: props.URL?.url || '#',
        desc: props.Desc?.rich_text?.[0]?.plain_text || '',
        icon: props.Icon?.rich_text?.[0]?.plain_text || '',
        order: props.Order?.number || 99,
        /* ★ 2026-11-11：勾了 Nav 的这一行会追加进首页顶部切换框。
           传送门库没建这个 checkbox 属性时这里是 false，顶栏保持原样。 */
        nav: !!(props.Nav && props.Nav.checkbox)
      };
    });

    return new Response(
      JSON.stringify({ success: true, data: list }), 
      { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );

  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message }), 
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
}
