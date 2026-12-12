export async function onRequest(context) {
  const { env } = context;
  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const DB = env.FOOTER_DATABASE_ID;
  if (!TOKEN || !DB) return json({ error: '配置缺失' }, 500);

  try {
    const resp = await fetch(`https://api.notion.com/v1/databases/${DB}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${TOKEN}`,
        'Content-Type': 'application/json',
        'Notion-Version': '2022-06-28'
      },
      body: JSON.stringify({
        page_size: 100,
        sorts: [{ property: 'Order', direction: 'ascending' }]
      })
    });
    if (!resp.ok) return json({ error: 'Notion 请求失败' }, resp.status);
    const data = await resp.json();

    var sections = {};
    var intro = { title: '', text: '' };
    var footer = [];

    (data.results || []).forEach(function (it) {
      var p = it.properties || {};
      var label = p.Label?.title?.[0]?.plain_text || '';
      var section = p.Section?.select?.name || '底部';
      var url = p.Url?.url || '';
      var text = p.Text?.rich_text?.[0]?.plain_text || '';
      var item = { label: label, url: url };

      if (section === '简介') { intro = { title: label, text: text }; return; }
      if (section === '底部') { footer.push(item); return; }
      if (!sections[section]) sections[section] = [];
      sections[section].push(item);
    });

    var order = ['关于本站', '协议与声明', '传送门'];
    var sectionList = order.filter(function (s) { return sections[s]; }).map(function (s) {
      return { name: s, items: sections[s] };
    });
    Object.keys(sections).forEach(function (s) {
      if (order.indexOf(s) === -1) sectionList.push({ name: s, items: sections[s] });
    });

    return json({ ok: true, sections: sectionList, intro: intro, footer: footer });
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
