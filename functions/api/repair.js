// functions/api/repair.js —— 一次性补录（只在 KV 里、Notion 里没有的文章）
import { adminAuthOk } from '../../src/adminauth.js';

function json(d, s) {
  return new Response(JSON.stringify(d), { status: s || 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}

function autoTitle(text) {
  var lines = String(text).split('\n');
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i]
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!l) continue;
    var t = l.replace(/^#{1,3}\s*/, '').slice(0, 60).trim();
    if (t) return t;
  }
  return '无题';
}

function cleanDesc(text) {
  var clean = String(text)
    .replace(/<[^>]*>/g, ' ')
    .replace(/^[#>\-\s]+/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, 120);
}

function pickCover(text) {
  var c = String(text);
  var m = c.match(/^(?:l|lp|live|lives|实况)[:：]\s*((?:https?:\/\/|\/)\S+?)\s*[|｜]/im)
       || c.match(/^(?:i|图)[:：]\s*((?:https?:\/\/|\/)\S+)/im)
       || c.match(/https?:\/\/[^\s"'<>]+\.(png|jpe?g|gif|webp|avif|bmp)/i);
  if (!m) return '';
  return m[1] || m[0];
}

export async function onRequest(context) {
  const { env, request } = context;
  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const DB = env.BLOG_DATABASE_ID;
  if (!TOKEN || !DB) return json({ error: '配置缺失' }, 500);

  /* ★ 2026-10-30 安全修复：这里改成**只认后台令牌**（HttpOnly cookie 或 Bearer）。
     原来只要求「登录且 verified」—— 可这个接口会**创建 Notion 页面并覆盖 D1 的 articles 行**，
     拿普通登录态当门禁太松了（后台才是它的使用场景）。
     另：这本来就是一次性补录工具，补完建议直接删掉这个文件。 */
  if (!(await adminAuthOk(env, request))) {
    return json({ error: '未授权：请先登录后台（/admin）' }, 401);
  }

  const url = new URL(request.url);
  const slugs = (url.searchParams.get('slugs') || '')
    .split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!slugs.length) return json({ error: '缺少 slugs，例如 ?slugs=51,52,53,54,55' }, 400);

  const author = (url.searchParams.get('author') || '').slice(0, 20);
  /* ★ 开源版：不再兜底成某个具体昵称，必须显式传 author */
  if (!author) return json({ error: '缺少 author，例如 ?author=你的昵称' }, 400);
  const loc = (url.searchParams.get('loc') || '').slice(0, 30);
  const dry = url.searchParams.get('dry') === '1';

  const results = [];

  for (let i = 0; i < slugs.length; i++) {
    const slug = slugs[i];
    const item = { slug: slug, ok: false, step: '' };
    try {
      const content = await env.BLOG_KV.get(slug);
      if (!content) { item.step = 'KV 里没有正文'; results.push(item); continue; }
      item.len = content.length;

      const chk = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify({ page_size: 1, filter: { property: 'Slug', rich_text: { equals: slug } } })
      });
      const chkd = await chk.json();
      if (chkd.results && chkd.results.length) {
        item.step = 'Notion 里已存在，跳过';
        item.ok = true;
        results.push(item);
        continue;
      }

      const no = parseInt(slug, 10) || 0;
      const title = autoTitle(content);
      const desc = cleanDesc(content);
      const cover = pickCover(content);

      item.title = title;
      item.cover = cover ? cover.slice(0, 60) : '(无)';

      if (dry) { item.step = '预演，未写入'; item.ok = true; results.push(item); continue; }

      const props = {
        'Title': { title: [{ text: { content: title } }] },
        'Slug':  { rich_text: [{ text: { content: slug } }] },
        'No':    { number: no },
        'Author': { rich_text: [{ text: { content: author } }] }
      };
      if (desc)  props['Desc']  = { rich_text: [{ text: { content: desc.slice(0, 200) } }] };
      if (cover) props['Cover'] = { rich_text: [{ text: { content: cover.slice(0, 500) } }] };
      if (loc)   props['Location'] = { rich_text: [{ text: { content: loc } }] };

      const create = await fetch('https://api.notion.com/v1/pages', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
        body: JSON.stringify({ parent: { database_id: DB }, properties: props })
      });
      if (!create.ok) {
        item.step = 'Notion 创建失败: ' + (await create.text()).slice(0, 160);
        results.push(item);
        continue;
      }
      const created = await create.json();

      if (env.DB) {
        try {
          await env.DB.prepare(
            'INSERT OR REPLACE INTO articles (slug, id, no, title, date, author, content, meta, top, starred, pub, created_at, updated_at) ' +
            'VALUES (?, ?, ?, ?, ?, ?, ?, \'{}\', 0, 0, 1, ?, ?)'
          ).bind(
            slug, created.id, no, title,
            new Date().toISOString().slice(0, 10),
            author,
            content,
            new Date().toISOString(), Date.now()
          ).run();
          item.d1 = 'ok';
        } catch (e) {
          item.d1 = 'FAIL: ' + ((e && e.message) || e);
        }
      }

      item.ok = true;
      item.step = '已补录';
      item.notionId = created.id;
    } catch (e) {
      item.step = '异常: ' + ((e && e.message) || e);
    }
    results.push(item);
  }

  return json({ ok: true, author: author, dry: dry, results: results });
}
