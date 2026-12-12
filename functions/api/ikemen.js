export async function onRequest(context) {
  const { env } = context;

  const NOTION_TOKEN = env.IKEMEN_NOTION_TOKEN;
  const NOTION_DATABASE_ID = env.IKEMEN_DATABASE_ID;

  if (!NOTION_TOKEN) {
    return new Response(
      JSON.stringify({ error: 'IKEMEN_NOTION_TOKEN 未配置' }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  if (!NOTION_DATABASE_ID) {
    return new Response(
      JSON.stringify({ error: 'IKEMEN_DATABASE_ID 未配置' }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  try {
    const response = await fetch(`https://api.notion.com/v1/databases/${NOTION_DATABASE_ID}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${NOTION_TOKEN}`,
        'Content-Type': 'application/json',
        'Notion-Version': '2022-06-28'
      },
      body: JSON.stringify({ page_size: 100 })
    });

    if (!response.ok) {
      const errText = await response.text();
      return new Response(
        JSON.stringify({ error: 'Notion 请求失败', details: errText }),
        { status: response.status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }

    const data = await response.json();
    const results = data.results || [];

    const cleaned = results
      .map(item => {
        const props = item.properties || {};
        let mediaUrl = '';

        const mediaFile = props.Media?.files?.[0];
        if (mediaFile) {
          if (mediaFile.type === 'file' && mediaFile.file?.url) {
            mediaUrl = mediaFile.file.url;
          } else if (mediaFile.type === 'external' && mediaFile.external?.url) {
            mediaUrl = mediaFile.external.url;
          }
        }

        const links = [
          { name: '抖音', url: props['抖音']?.url || '' },
          { name: '抖音-Alt', url: props['抖音-Alt']?.url || '' },
          { name: 'Bilibili', url: props['Bilibili']?.url || '' },
          { name: 'Bilibili-Alt', url: props['Bilibili-Alt']?.url || '' },
          { name: '切片', url: props['切片']?.url || '' },
          { name: '切片-Alt', url: props['切片-Alt']?.url || '' },
          { name: '小红书', url: props['小红书']?.url || '' },
          { name: '小红书-Alt', url: props['小红书-Alt']?.url || '' },
          { name: '微博', url: props['微博']?.url || '' },
          { name: '微博-Alt', url: props['微博-Alt']?.url || '' },
          { name: 'Instagram', url: props['Instagram']?.url || '' },
          { name: 'X', url: props['X']?.url || '' },
          { name: 'Baidu Baike', url: props['Baidu Baike']?.url || '' },
          { name: 'Wikipedia', url: props['Wikipedia']?.url || '' },
          { name: 'Douyin Baike', url: props['Douyin Baike']?.url || '' }
        ].filter(link => link.url);

return {
  name: props.Name?.title?.[0]?.plain_text || '未命名',
  type: props.Type?.select?.name || '',
  desc: props.Desc?.rich_text?.[0]?.plain_text || '',
  tag: props.Tag?.select?.name || '',
  media: mediaUrl,
  links: links,
  birthday: props.Birthday?.date?.start || null  
};
      });

    return new Response(
      JSON.stringify({ success: true, data: cleaned }),
      { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );

  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
}
