export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const page = url.searchParams.get('page') || 'rules';
  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const map = {
    rules: env.RULES_PAGE_ID,
    about: env.ABOUT_PAGE_ID,
    changelog: env.CHANGELOG_PAGE_ID,
    terms: env.TERMS_PAGE_ID,
    privacy: env.PRIVACY_PAGE_ID,
    disclaimer: env.DISCLAIMER_PAGE_ID
  };
  const PID = map[page];
  if (!TOKEN || !PID) return json({ error: '配置缺失' }, 500);
  try {
    let blocks = [], cursor;
    do {
      const u = `https://api.notion.com/v1/blocks/${PID}/children` + (cursor ? `?start_cursor=${cursor}` : '');
      const r = await fetch(u, { headers: { 'Authorization': `Bearer ${TOKEN}`, 'Notion-Version': '2022-06-28' } });
      const d = await r.json();
      blocks = blocks.concat(d.results || []);
      cursor = d.has_more ? d.next_cursor : null;
    } while (cursor);
    return json({ ok: true, html: renderRules(blocks) });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}

function json(data, status) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

function renderRules(blocks) {
  let html = '';
  let inUl = false;
  const closeUl = () => { if (inUl) { html += '</ul>'; inUl = false; } };
  (blocks || []).forEach(function (b) {
    var type = b.type;
    var rt = (b[type] && b[type].rich_text) ? b[type].rich_text : [];
    var text = rt.map(function (t) { return t.plain_text; }).join('');
    if (type === 'bulleted_list_item' || type === 'numbered_list_item') {
      if (!inUl) { inUl = true; html += '<ul class="list-disc pl-5 space-y-2 text-gray-600 dark:text-gray-300">'; }
      html += '<li>' + text + '</li>';
    } else {
      closeUl();
      if (type === 'paragraph') html += '<p>' + text + '</p>';
      else if (type === 'heading_1') html += '<h2 class="text-lg font-bold my-3">' + text + '</h2>';
      else if (type === 'heading_2') html += '<h3 class="text-base font-bold my-2">' + text + '</h3>';
      else if (type === 'quote') html += '<blockquote class="border-l-3 border-blue-500 pl-3 my-2 text-gray-500">' + text + '</blockquote>';
    }
  });
  closeUl();
  return html;
}
