/* ★ 下架保护：判断访问者是不是已登录且已认证的用户（作者本人可以看自己下架的文章） */
import { ensureAuthorUidCol, ownersOfNick } from '../../src/articleowner.js';
import { renderWiki, decorateWikiHtml, renderToc } from '../../assets/js/wiki-parser.js';
import { wikiSrcComment, readWikiSrc, wikiSrcPayload } from '../../assets/js/wiki-src.js';
async function isAuthedUser(env, request) {
  try {
    const c = request.headers.get('Cookie') || '';
    const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf('blog_auth=') === 0; });
    if (!m || !env.BLOG_KV) return false;
    const tk = decodeURIComponent(m.slice('blog_auth='.length));
    if (!tk) return false;
    const s = await env.BLOG_KV.get('session:' + tk);
    if (!s) return false;
    const sess = JSON.parse(s);
    return !!(sess && sess.uid && sess.verified);
  } catch (e) { return false; }
}

export async function onRequest(context) {
  const { env, params, request } = context;
  /* ★ params.slug 和 api/gh 的 params.path 同源：Cloudflare 给的是 URL 里的**原始片段**
     （没有解码）。slug 是汉字时进来就是 %E7%8E%8B%E4%B8%80… 这种，
     直接拿去查 Notion / D1 一条也匹配不上，表现是「文章打不开」（见 ARCHITECTURE.md 坑 17）。
     解码失败（畸形转义）就当原样用，ASCII slug 完全不受影响。 */
  let slug = String(params.slug == null ? '' : params.slug);
  try { slug = decodeURIComponent(slug); } catch (e) {}
  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const DB = env.BLOG_DATABASE_ID;

  if (!TOKEN || !DB) return renderPage('配置缺失', '', '<p>环境变量未配置。</p>', '', '', '', 'zhaosotsu', 0, 0, false, 500);

  try {
    const isNum = /^\d+$/.test(slug);
    const qFilter = isNum
      ? { property: 'No', number: { equals: parseInt(slug, 10) } }
      : { property: 'Slug', rich_text: { equals: slug } };

    const q = await fetch(`https://api.notion.com/v1/databases/${DB}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${TOKEN}`,
        'Content-Type': 'application/json',
        'Notion-Version': '2022-06-28'
      },
      body: JSON.stringify({ page_size: 1, filter: qFilter })
    });
    const qData = await q.json();
    const page = qData.results?.[0];
    if (!page) return renderPage('Not Found', '', '<p>記事は存在しません。</p>', '', '', '', 'zhaosotsu', 0, 0, false, 404);
    const p = page.properties || {};
    const pageTitle = p.Title?.title?.[0]?.plain_text || 'Untitled';
    /* ★ 百科条目：Tags 含「百科」就走百科皮肤（/api/wiki 用的是同一个口径） */
    const tags = ((p.Tags && p.Tags.multi_select) || []).map(t => t && t.name).filter(Boolean);
    const isWiki = tags.indexOf('百科') >= 0;

    const realSlug = p.Slug?.rich_text?.[0]?.plain_text || slug;

    /* ★ 下架保护：D1 里 pub=0 的文章对外返回 404（作者本人登录后可预览） */
    if (env.DB) {
      try {
        const pr = await env.DB.prepare('SELECT COALESCE(pub,1) AS pub FROM articles WHERE slug = ?').bind(realSlug).first();
        if (pr && Number(pr.pub) === 0 && !(await isAuthedUser(env, request))) {
          return renderPage('Not Found', '', '<p>記事は存在しません。</p>', '', '', '', 'zhaosotsu', 0, 0, false, 404);
        }
      } catch (e) { console.error('pub-check:', e); }
    }

    /* ① 正文优先读 D1（后台编辑器保存的就是这里）
       ★ 2026-11-09：顺手取 author_uid —— 同名账号要靠它认作者，不能只看昵称。 */
    let bodyHtml = '';
    let authorUid = '';
    if (env.DB) {
      try {
        const hasOwnerCol = await ensureAuthorUidCol(env.DB);
        const a = hasOwnerCol
          ? await env.DB.prepare('SELECT content, author_uid FROM articles WHERE slug = ?').bind(realSlug).first()
          : await env.DB.prepare('SELECT content FROM articles WHERE slug = ?').bind(realSlug).first();
        if (a) {
          if (a.content) bodyHtml = a.content;
          if (hasOwnerCol && a.author_uid) authorUid = String(a.author_uid);
        }
      } catch (e) { console.error('d1-content:', e); }
    }
    /* ② 其次读 KV（兼容迁移前的旧数据） */
    if (!bodyHtml && env.BLOG_KV) {
      try { const kv = await env.BLOG_KV.get(realSlug); if (kv) bodyHtml = kv; } catch (e) {}
    }
    /* ③ 都没有，才回退 Notion blocks */
    if (!bodyHtml) {
      let blocks = [], cursor;
      do {
        const burl = `https://api.notion.com/v1/blocks/${page.id}/children?page_size=100` + (cursor ? `&start_cursor=${cursor}` : '');
        const br = await fetch(burl, { headers: { 'Authorization': `Bearer ${TOKEN}`, 'Notion-Version': '2022-06-28' } });
        if (!br.ok) break;
        const bd = await br.json();
        blocks = blocks.concat(bd.results || []);
        cursor = bd.has_more ? bd.next_cursor : null;
      } while (cursor);
      bodyHtml = renderBlocks(blocks);
    }
    bodyHtml = embedMedia(bodyHtml);

    /* ★ 2026-11-11：百科条目换皮肤。
       正文有两种：
       ① 以 <!--wiki--> 开头的 wikitext（新编辑器保存的）→ 用 renderWiki 渲染；
       ② 老的 HTML 正文 → 只抽出信息栏、补目录 / 分节编辑链接，正文原样保留。
       两种都会进 .wiki-page，右侧栏拿 infobox / toc / tools。 */
    let wiki = null;
    if (isWiki) {
      const raw = String(bodyHtml || '').trim();
      /* 题图只在百科条目上读一次 json（读不到就返回 null，不额外报错） */
      const heroCfg = await loadWikiHero(env, realSlug, request);
      if (/^<!--\s*wiki/i.test(raw)) {
        const parsed = renderWiki(raw, { slug: realSlug, title: pageTitle, tags: tags });
        bodyHtml = embedMedia(parsed.html);
        wiki = {
          infobox: parsed.infobox, toc: parsed.toc, categories: parsed.categories,
          /* ★ 2026-11-12：信息栏 / 分类在渲染后的 HTML 里看不回来，把它们的原文塞进
             一条不可见注释带进正文。原位编辑保存的是 innerHTML，注释原样跟着走，
             所以即使 content 变成了 HTML，信息栏和分类也不会消失。 */
          srcComment: wikiSrcComment(wikiSrcPayload(raw)),
          hero: heroCfg
        };
      } else {
        const dec = decorateWikiHtml(raw, { slug: realSlug, tags: tags });
        bodyHtml = dec.html;
        /* 原位编辑保存过的条目：content 是 HTML，信息栏 / 分类要从注释里取回来 */
        const srcText = readWikiSrc(raw);
        const srcMeta = srcText ? renderWiki(srcText, {}) : null;
        wiki = {
          infobox: (srcMeta && srcMeta.infobox) || dec.infobox,
          toc: dec.toc,
          categories: (srcMeta && srcMeta.categories.length) ? srcMeta.categories : dec.categories,
          hero: heroCfg
        };
      }
    }
    const date = (p.Date?.date?.start || page.created_time).slice(0, 10);
    const loc = p.Location?.rich_text?.[0]?.plain_text || '';
    const views = p.Views?.number || 0;
    const author = p.Author?.rich_text?.[0]?.plain_text || 'zhaosotsu';
    const postLikes = p.Likes?.number || 0;
    const postDislikes = p.Dislikes?.number || 0;
    const starred = !!(p.Star?.checkbox);

    /* ★ 查作者资料（头像 / 昵称 / 认证 / uid）
       ★ 2026-11-09：先认 author_uid；老文章没有登记时按昵称兜底，
         重名取「最早注册」的那个号（跟 /api/user 同一套口径），保证头像 / 链接稳定。
         以前是 `WHERE nick=? OR username=? LIMIT 1` —— 重名时命中哪个由 SQLite 决定。 */
    let authorInfo = null;
    if (env.DB) {
      try {
        let au = null;
        if (authorUid) {
          au = await env.DB.prepare(
            'SELECT uid, nick, avatar, verified FROM users WHERE uid = ?'
          ).bind(authorUid).first();
        }
        if (!au) {
          const own = await ownersOfNick(env.DB, author);
          const auid = own.uid;
          if (auid) {
            au = await env.DB.prepare(
              'SELECT uid, nick, avatar, verified FROM users WHERE uid = ?'
            ).bind(auid).first();
          }
        }
        if (!au) {
          au = await env.DB.prepare(
            'SELECT uid, nick, avatar, verified FROM users WHERE username = ? ' +
            'ORDER BY COALESCE(first_login,0) ASC, uid ASC LIMIT 1'
          ).bind(author).first();
        }
        if (au) authorInfo = {
          uid: au.uid || '',
          nick: au.nick || author,
          avatar: au.avatar || '',
          verified: !!au.verified
        };
      } catch (e) { console.error('author-info:', e); }
    }

    /* ★ 2026-11-13：App 原生详情页要结构化数据。
       走的是同一套渲染管线（D1 正文 / KV / Notion 回退、百科 wikitext、embedMedia 播客条），
       只是最后不套页面模板，直接给 JSON —— 这样原生端和网页端渲染的是同一份正文，
       不用在两边各维护一套 Markdown / wikitext 解析。 */
    if (new URL(request.url).searchParams.get('format') === 'json') {
      const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
      return new Response(JSON.stringify({
        ok: true,
        post: {
          slug: realSlug,
          no: (p.No && typeof p.No.number === 'number') ? p.No.number : null,
          title: pageTitle,
          desc: (p.Desc?.rich_text?.[0]?.plain_text) || '',
          cover: (p.Cover?.rich_text?.[0]?.plain_text) || '',
          date: date,
          location: loc,
          views: views,
          author: author,
          authorInfo: authorInfo,
          likes: postLikes,
          dislikes: postDislikes,
          starred: starred,
          tags: tags,
          isWiki: isWiki,
          content: appifyContent(bodyHtml),
          wiki: wiki ? {
            infobox: wiki.infobox || '',
            toc: wiki.toc || [],
            categories: wiki.categories || [],
            hero: wiki.hero || null
          } : null
        }
      }), { headers: jsonHeaders });
    }

    return renderPage(
      pageTitle,
      date,
      bodyHtml,
      realSlug,
      loc,
      views,
      author,
      postLikes,
      postDislikes,
      starred,
      200,
      authorInfo,
      tags,
      wiki
    );
  } catch (err) {
    return renderPage('Error', '', '<p>页面出错了，请稍后再试。</p>', '', '', 'zhaosotsu', 0, 0, false, 500);
  }
}

function renderPage(title, date, body, slug, location, views, author, postLikes, postDislikes, starred, status = 200, authorInfo = null, tags = [], wiki = null) {
  const authorNick = (authorInfo && authorInfo.nick) ? authorInfo.nick : author;
  const authorAva  = (authorInfo && authorInfo.avatar) ? authorInfo.avatar
                   : ('https://api.dicebear.com/9.x/notionists/svg?seed=' + encodeURIComponent(author || 'x'));
  const authorVer  = !!(authorInfo && authorInfo.verified);
  /* ★ 2026-11-09：带上 nick 做兜底 —— /api/user 在 uid 查不到时会按昵称聚合，
     只带 uid 的老链接一旦 uid 失效（账号被删 / 早期设备身份）就会 404。 */
  const authorNickQ = authorNick ? ('&nick=' + encodeURIComponent(authorNick)) : '';
  const authorHref = (authorInfo && authorInfo.uid)
    ? ('/user?uid=' + encodeURIComponent(authorInfo.uid) + authorNickQ)
    : ('/user?nick=' + encodeURIComponent(authorNick));

  /* ===== 百科皮肤要用的派生数据 ===== */
  const isWiki = !!wiki;
  /* ★ wikiMain 是模板字面量，普通文章也会先求值一遍；这里给个空壳，别让 null.infobox 打挂整页 */
  wiki = wiki || { infobox: '', toc: [], categories: [] };
  const wikiToc = (wiki && Array.isArray(wiki.toc) && wiki.toc.length) ? renderToc(wiki.toc) : '';
  const wikiCats = (wiki && Array.isArray(wiki.categories)) ? wiki.categories.filter(t => t && t !== '百科') : [];
  /* ★ 快速信息：整块信息栏收进一个折叠面板，点开才展开（版式学 WikiWand）。
     摘要行里那串「组合名、国籍…」由 wiki-article.js 从信息栏里取前几个字段名填进 .wk-facts-p，
     服务端不再解析信息栏 HTML，省一层出错的机会。
     ★ 2026-11-12：<details> 换成 button + div —— <details> 的内容槽在 Chrome 里是
     content-visibility: hidden，展开动画怎么都做不出来；普通元素的 max-height 过渡是稳的。 */
  const wikiFacts = (wiki && wiki.infobox)
    ? '<div class="wk-facts">'
      + '<button type="button" class="wk-facts-sum" aria-expanded="false" aria-controls="wk-facts-body">'
      + '<span class="wk-facts-t">快速信息</span><span class="wk-facts-p"></span>'
      + '<svg class="wk-facts-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
      + '</button>'
      + '<div class="wk-facts-body" id="wk-facts-body"><div class="wiki-rail-card wiki-rail-infobox">' + wiki.infobox + '</div></div>'
      + '</div>'
    : '';
  const wikiCatHtml = wikiCats.length
    ? '<div class="wiki-cats"><b>分类：</b>' + wikiCats.map(function (t) {
        return '<a class="wiki-cat" href="/blog?tag=' + encodeURIComponent(t) + '">' + t + '</a>';
      }).join('') + '</div>'
    : '';
  const wikiTools = '<div class="wiki-rail-card"><div class="wiki-rail-title">页面工具</div><div class="wiki-tools">'
    + '<a href="/blog?edit=' + encodeURIComponent(slug) + '&amp;wiki=1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>编辑本页</a>'
    + '<button type="button" id="wiki-hist-link"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l3 2"/></svg>编辑历史</button>'
    + '<button type="button" id="wiki-info-link"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>页面信息</button>'
    + '<button type="button" id="wiki-copy-link"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L11 5"/><path d="M14 11a5 5 0 0 0-7.07 0L4.8 13.12a5 5 0 0 0 7.07 7.07L13 19"/></svg>固定链接</button>'
    + '<button type="button" onclick="window.print()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/></svg>打印条目</button>'
    + '<a href="/blog?tag=' + encodeURIComponent('百科') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>百科专区</a>'
    + '<div class="wiki-tool-note">本条目由站内编辑共同维护。最后修订：' + date + '</div>'
    + '</div></div>';

  /* 主题色：只改本机偏好（localStorage），不动别人看到的默认色；默认 = 桃橙。
     ★ 颜色直接写成 --wk-accent-base 内联变量，soft / ink 由 CSS 派生，加色号只改这张表。 */
  const WIKI_THEMES = [
    { g: '经典', items: [['桃橙', '#eb9776'], ['靛蓝', '#6366f1'], ['青碧', '#14b8a6'], ['樱粉', '#ec6f9e'], ['墨绿', '#4f9d69'], ['石墨', '#6b7280']] },
    { g: '彩虹', items: [['红', '#ef4444'], ['橙', '#f97316'], ['黄', '#eab308'], ['绿', '#22c55e'], ['蓝', '#3b82f6'], ['紫', '#8b5cf6']] },
    { g: 'iPhone', items: [['粉', '#f2b8c6'], ['黄', '#f0e3a8'], ['绿', '#c9dfc9'], ['蓝', '#b9cfe3'], ['群青', '#4a5fc1'], ['钛灰', '#8c8378']] },
    { g: 'Perfume', items: [['GAME 银', '#9aa3ad'], ['⊿ 绯', '#d94b4b'], ['JPN 朱', '#e2452f'], ['LEVEL3 荧光', '#c8e64b'], ['COSMIC 紫', '#7c5cff'], ['Future Pop 粉', '#ff5fa2']] }
  ];
  const wikiThemeCard = '<div class="wiki-rail-card"><div class="wiki-rail-title">主题色</div>'
    + '<div class="wiki-theme-wrap">'
    + WIKI_THEMES.map(gr =>
        '<div class="wiki-theme-grp"><span class="wiki-theme-lab">' + gr.g + '</span><div class="wiki-theme-dots">'
        + gr.items.map(it =>
            '<button type="button" class="wiki-theme-dot" data-color="' + it[1] + '"'
            + ' title="' + it[0] + '" aria-label="' + it[0] + '" style="--dot:' + it[1] + '"></button>'
          ).join('')
        + '</div></div>'
      ).join('')
    + '</div></div>';

  /* ★ 2026-11-12：原来那排「条目 / 讨论 / 编辑 / 历史 / 源码」删掉了。
     它是照搬维基百科的信息架构，个人站没有「讨论页 / 条目 / 源代码」那套社区流程，
     实际行为也是错的（条目只刷新本页、讨论跳页尾评论、编辑和源码同一个地址、历史是弹窗）。
     现在编辑入口在标题右侧和正文底部工具条，历史/页面信息也留在底部，不再单独占一排 tab。 */

  /* ===== 两种主布局：普通文章 / 百科条目 =====
     普通布局原样保留；百科布局是 2026-11-11 新增的「复刻百科」外壳。 */
  const normalMain = `
<main class="max-w-4xl mx-auto px-4 sm:px-6 pt-32 pb-24 flex-grow w-full">
  <a href="/blog" class="inline-flex items-center gap-1.5 text-[11px] font-mono text-gray-400 dark:text-gray-500 hover:text-blue-500 dark:hover:text-blue-400 transition-colors mb-6">
    <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/></svg>
    Blog 一覧へ戻る / 返回博客
  </a>

  <article class="space-y-6">

    <!-- ===== 标题 + 作者 ===== -->
    <div class="mb-8">
      <h1 class="text-2xl sm:text-[27px] font-bold text-gray-900 dark:text-white tracking-wide leading-snug border-l-2 border-blue-500 pl-4">
        ${title}${starred ? '<span class="ml-2 align-middle text-[10px] font-bold text-white bg-amber-500 rounded px-1.5 py-0.5">精</span>' : ''}
      </h1>

      <div class="post-author-row mt-5 flex items-center gap-3 flex-wrap">
        <img src="${authorAva}" alt="" class="w-10 h-10 rounded-full object-cover bg-gray-100 dark:bg-[#242424] border border-gray-200 dark:border-gray-800 flex-shrink-0">

        <div class="post-author-main min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <a href="${authorHref}" class="text-sm font-bold text-gray-800 dark:text-gray-100 hover:text-blue-500 dark:hover:text-blue-400 transition-colors truncate">${authorNick}</a>
            ${authorVer ? '<svg viewBox="0 0 24 24" style="width:15px;height:15px;flex-shrink:0" aria-label="已认证"><path d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81C14.67 2.63 13.43 1.75 12 1.75s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" fill="#1DA1F2"/><path d="M10.09 15.73l-3.6-3.6 1.06-1.06 2.54 2.54 6.34-6.34 1.06 1.06z" fill="#fff"/></svg>' : ''}
          </div>
          <div class="post-meta mt-1">
            <time>${date}</time><span class="sep">·</span>浏览 ${views}${location ? '<span class="sep">·</span>' + location : ''}<span id="post-readtime"></span>
          </div>
        </div>

        <div class="post-tools flex items-center gap-0.5 flex-shrink-0">
          <span id="post-edit-slot"></span>
          <button onclick="openShare({title:document.querySelector('h1').innerText,url:location.href})" class="post-tool">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>分享
          </button>
        </div>
      </div>
    </div>

    <div id="post-toc" class="mb-6 rounded-xl bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-800 shadow-sm p-4"></div>
    <div class="article">${body}</div>

    <nav id="post-nav" data-slug="${slug}" class="mt-10 pt-4 border-t border-gray-100 dark:border-gray-800"></nav>

    <!-- ===== 底部互动（B站风） ===== -->
    <div class="mt-8 flex items-center justify-center gap-3">
      <button type="button" id="post-like" class="vote-btn post-vote-btn">
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>
        点赞 <span id="post-like-n">${postLikes}</span>
      </button>
      <button type="button" id="post-dislike" class="vote-btn post-vote-btn">
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>
        踩 <span id="post-dislike-n">${postDislikes}</span>
      </button>
    </div>

    <!-- ===== 评论区（组件化） ===== -->
    <section id="comments-root" class="mt-12 border-t border-gray-100 dark:border-gray-800 pt-8" data-slug="${slug}" data-author="${author}" data-post-likes="${postLikes}" data-post-dislikes="${postDislikes}"></section>
  </article>
</main>`;

  /* ===== 百科题图（2026-11-12，二次调整：不再在图上压字）=====
     条目在 assets/img/wiki/<slug>.json 里声明了 hero 才有；现在题图只是一张干净的照片，
     标题 / 作者 / 徽章全部回到纸面（见下方 .wiki-head）。
     两种形态：band 在正文列顶部（目录不动）、full 通栏（目录下移）。 */
  const wikiHeroCfg = (wiki && wiki.hero) ? wiki.hero : null;
  const wikiHeadInner = `
        <a class="wk-back" href="/blog">← 回到博客</a>
        <h1>${title}${starred ? '<span class="ml-2 align-middle text-[10px] font-bold text-white bg-amber-500 rounded px-1.5 py-0.5">精</span>' : ''}</h1>
        <div class="wiki-subtitle">Hankike 百科 · 自由整理的站内条目</div>

        <div class="wk-byline">
          <img class="wk-ava" src="${authorAva}" alt="">
          <div class="wk-by">
            <a class="wk-author" href="${authorHref}">${authorNick}</a>
            <div class="wiki-meta">
              <span>最后修订 ${date}</span><span class="dot">·</span>
              <span>${views} 次浏览</span>
              ${location ? '<span class="dot">·</span><span>' + location + '</span>' : ''}
              <a class="wiki-badge" href="/blog?tag=${encodeURIComponent('百科')}">百科</a>
            </div>
          </div>
          <div class="wk-head-tools">
            <a class="wk-tool" href="/blog?edit=${encodeURIComponent(slug)}&amp;wiki=1">编辑本页</a>
            <button type="button" class="wk-tool" onclick="openShare({title:document.querySelector('h1').innerText,url:location.href})">分享</button>
          </div>
        </div>`;
  const wikiHeroMedia = wikiHeroCfg
    ? (wikiHeroCfg.type === 'video'
        ? '<video class="wk-hero-media" src="' + escAttr(wikiHeroCfg.src) + '" poster="' +
          escAttr(wikiHeroCfg.poster || wikiHeroCfg.src) +
          '" muted loop playsinline preload="none" aria-hidden="true"></video>'
        : '<img class="wk-hero-media" src="' + escAttr(wikiHeroCfg.src) + '" alt="" fetchpriority="high">')
    : '';
  const wikiHeroBlock = wikiHeroCfg
    ? '<div class="wk-hero wk-hero-' + wikiHeroCfg.layout + '" style="--hero-focus:' + escAttr(wikiHeroCfg.focus) + '">'
      + wikiHeroMedia
      + (wikiHeroCfg.credit ? '<span class="wk-hero-credit">' + escAttr(wikiHeroCfg.credit) + '</span>' : '')
      + '</div>'
    : '';

  const wikiMain = `
<main class="wiki-shell">
  <div class="wiki-topbar">
    <a class="wiki-brand" href="/blog?tag=${encodeURIComponent('百科')}" title="返回百科专区">
      <img class="wiki-brand-avatar" src="/assets/img/wiki-mascot.jpg" alt="" width="26" height="26">
      <span class="wiki-brand-text"><b>百科</b></span>
    </a>
    <form class="wiki-search" action="/blog" method="get" role="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" name="q" placeholder="搜索百科条目…" aria-label="搜索百科条目">
      <button type="submit">搜索</button>
    </form>
  </div>

  ${wikiHeroCfg && wikiHeroCfg.layout === 'full' ? wikiHeroBlock : ''}

  <div class="wiki-grid">
    <aside class="wk-rail" aria-label="条目目录">
      ${wikiToc ? '<nav class="wiki-toc" aria-label="目录">' + wikiToc + '</nav>' : ''}
    </aside>

    <div class="wiki-main">
      ${wikiHeroCfg && wikiHeroCfg.layout !== 'full' ? wikiHeroBlock : ''}
      <header class="wiki-head">${wikiHeadInner}</header>

      ${wikiFacts}

      <div class="wiki-body article">${wiki.srcComment || ''}${body}</div>

      <div class="wk-footer-tools">
        ${wikiTools}
        ${wikiThemeCard}
      </div>

      ${wikiCatHtml}
      <div class="wiki-license">
        <div class="wiki-lastmod">
          <span>本页面最后修订于 ${date}</span>
          <span class="dot">·</span>
          <span>条目编号 ${slug}</span>
          <span class="dot">·</span>
          <span>由 zhaosotsu.com 编辑共同维护</span>
        </div>
        <p>除非另有声明，本条目文字采用 <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a> 许可协议。引用请注明来源。</p>
        <p class="wiki-disclaimer">
          <b>版式来源：</b>本站百科的阅读版式参考
          <a href="https://www.wikiwand.com/" target="_blank" rel="noopener">WikiWand</a>（左侧目录 / 快速信息 / 脚注角标），
          条目组织方式参考
          <a href="https://zh.moegirl.org.cn/" target="_blank" rel="noopener">萌娘百科（Moegirlpedia）</a>，
          仅作排版参考，<b>与二者及其运营方、贡献者没有隶属、合作或授权关系</b>。
          条目文字由本站编辑自行整理（引用来源见文末脚注），不代表上述站点的观点。
        </p>
      </div>

      <div class="wiki-after">
        <nav id="post-nav" data-slug="${slug}" class="mt-8 pt-4 border-t border-gray-100 dark:border-gray-800"></nav>
        <div class="mt-6 flex items-center justify-center gap-3">
          <button type="button" id="post-like" class="vote-btn post-vote-btn">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>
            点赞 <span id="post-like-n">${postLikes}</span>
          </button>
          <button type="button" id="post-dislike" class="vote-btn post-vote-btn">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>
            踩 <span id="post-dislike-n">${postDislikes}</span>
          </button>
          <button type="button" class="post-tool" onclick="openShare({title:document.querySelector('h1').innerText,url:location.href})">分享条目</button>
        </div>
        <section id="comments-root" class="mt-10 border-t border-gray-100 dark:border-gray-800 pt-8" data-slug="${slug}" data-author="${author}" data-post-likes="${postLikes}" data-post-dislikes="${postDislikes}"></section>
      </div>
    </div>
  </div>
</main>`;

  const mainHtml = isWiki ? wikiMain : normalMain;

  const html = `<!DOCTYPE html>
<html lang="zh-CN" class="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<title>${title} | zhaosotsu.com</title>
<link rel="icon" href="/gemini-svg.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0b1220">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">
<script src="https://cdn.tailwindcss.com"></script>
<script>tailwind.config={darkMode:'class',theme:{extend:{fontFamily:{sans:['"Segoe UI"','Roboto','"Helvetica Neue"','Arial','"PingFang SC"','"Hiragino Sans GB"','"Microsoft YaHei"','"Noto Sans CJK SC"','Meiryo','system-ui','sans-serif']}}}}</script>
<style>
html{scroll-behavior:smooth}
.tag{font-size:10px;font-family:ui-monospace,monospace;padding:2px 8px;border-radius:4px;border-width:1px;white-space:nowrap}
.tag-life{color:#0f766e;background-color:rgba(204,251,241,.5);border-color:rgba(94,234,212,.5)}
.dark .tag-life{color:#2dd4bf;background-color:rgba(19,78,74,.2);border-color:rgba(17,94,89,.3)}
.article{font-size:15px;line-height:2;color:#374151}
.dark .article{color:#cbd5e1}
.article h2{font-size:18px;font-weight:700;color:#111827;margin:2.2rem 0 .8rem;padding-bottom:.4rem;border-bottom:1px solid #e5e7eb}
.dark .article h2{color:#f3f4f6;border-bottom-color:#1f2937}
.article h3{font-size:16px;font-weight:700;color:#111827;margin:1.8rem 0 .6rem}
.dark .article h3{color:#f3f4f6}
.article h4{font-size:14px;font-weight:700;color:#111827;margin:1.5rem 0 .5rem}
.dark .article h4{color:#f3f4f6}
.article p{margin:1rem 0}
.article a{color:#2563eb;text-decoration:underline;text-underline-offset:3px}
.dark .article a{color:#60a5fa}
.article strong{color:#111827}
.dark .article strong{color:#f3f4f6}
.article ul,.article ol{margin:1rem 0;padding-left:1.5rem}
.article ul{list-style:disc}
.article ol{list-style:decimal}
.article li{margin:.35rem 0}
.article blockquote{margin:1.4rem 0;padding:.7rem 1.1rem;border-left:3px solid #3b82f6;background:rgba(59,130,246,.06);color:#6b7280;border-radius:0 8px 8px 0}
.dark .article blockquote{color:#9ca3af;background:rgba(59,130,246,.1)}
.article pre{margin:1.4rem 0;padding:1rem 1.1rem;background:#1a1a1a;color:#e5e7eb;border:1px solid #374151;border-radius:10px;overflow-x:auto;font-size:13px;line-height:1.8}
.dark .article pre{background:#0d0d0d}
.article code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em;background:rgba(0,0,0,.06);padding:.15em .4em;border-radius:4px}
.dark .article code{background:rgba(255,255,255,.1)}
.article pre code{background:none;padding:0}
.article hr{margin:2rem 0;border:none;border-top:1px solid #e5e7eb}
.dark .article hr{border-top-color:#1f2937}
.article figure{margin:1.5rem 0}
.article img{max-width:100%;height:auto;border-radius:12px}
.article .callout{margin:1.4rem 0;padding:.8rem 1rem;border-radius:10px;background:rgba(59,130,246,.06);border:1px solid rgba(59,130,246,.15)}
#post-toc:empty{display:none}
#post-toc{animation:tocIn .28s ease both}
@keyframes tocIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}

/* ===== 评论区的投票按钮（保持不变） ===== */
.vote-btn { font-size: 11px; font-family: ui-monospace, monospace; padding: 2px 8px; border-radius: 9999px; border: 1px solid rgba(156,163,175,.4); color: #6b7280; background: transparent; cursor: pointer; transition: all .2s; }
.dark .vote-btn { color: #9ca3af; border-color: rgba(75,85,99,.4); }
.vote-btn:hover { background: rgba(59,130,246,.08); border-color: rgba(59,130,246,.4); }
.vote-on { background: rgba(59,130,246,.15); border-color: #3b82f6; color: #2563eb; }
.dark .vote-on { color: #60a5fa; }

/* ===== 文章页：作者行 ===== */
.post-meta{ font-size:11px; font-family:ui-monospace,monospace; color:#9ca3af; line-height:1.6; }
.dark .post-meta{ color:#6b7280; }
.post-meta .sep{ opacity:.4; margin:0 5px; }
#post-readtime:not(:empty)::before{ content:"·"; opacity:.4; margin:0 5px; }

/* ===== 手机适配 ===== */
.article{ overflow-wrap:break-word; word-break:break-word; }
.article table{ display:block; width:100%; overflow-x:auto; border-collapse:collapse; margin:1.2rem 0; font-size:.94em; }
.article table th,.article table td{ border:1px solid #e5e7eb; padding:6px 10px; text-align:left; }
.article table th{ background:rgba(59,130,246,.08); font-weight:700; }
.dark .article table th,.dark .article table td{ border-color:#2a2a2a; }
.article iframe{ max-width:100%; }

@media (max-width:768px){
  /* 作者行：工具按钮换到第二排 */
  .post-author-main{ flex:1 1 auto !important; min-width:0; }
  .post-tools{
    flex:0 0 100% !important;
    justify-content:flex-end;
    margin-top:6px;
    padding-top:8px;
    border-top:1px dashed rgba(156,163,175,.22);
  }
  .post-tools .post-tool{ padding:8px 12px; font-size:12px; }

  .post-meta{ line-height:1.9; }
  .post-vote-btn{ padding:11px 20px !important; }

  .article{ font-size:15px; }
  .article h2{ font-size:17px; }
  .article h3{ font-size:15.5px; }
  .article pre{ font-size:12px; padding:.85rem .9rem; }
  .article blockquote{ padding:.6rem .9rem; }

  #acc-box .acc-pill span{
    display:inline-block; max-width:76px;
    overflow:hidden; text-overflow:ellipsis;
    white-space:nowrap; vertical-align:middle;
  }
}

/* ===== 文章页：工具按钮 ===== */
.post-tool{
  display:inline-flex; align-items:center; gap:4px;
  font-size:11px; font-family:ui-monospace,monospace;
  color:#9ca3af; background:transparent; border:0;
  padding:5px 9px; border-radius:8px; cursor:pointer;
  text-decoration:none; line-height:1;
  transition:color .18s, background .18s;
}
.dark .post-tool{ color:#6b7280; }
.post-tool:hover{ color:#3b82f6; background:rgba(59,130,246,.08); }
.dark .post-tool:hover{ color:#60a5fa; background:rgba(59,130,246,.12); }
.post-tool svg{ width:12px; height:12px; flex-shrink:0; }

/* ===== 文章页：底部互动 ===== */
.post-vote-btn{
  display:inline-flex; align-items:center; gap:6px;
  font-size:12px !important; font-family:inherit !important;
  padding:8px 18px !important; border-radius:9999px;
  border:1px solid rgba(156,163,175,.35);
  color:#6b7280; background:transparent; cursor:pointer;
  transition:all .2s;
}
.dark .post-vote-btn{ color:#9ca3af; border-color:rgba(75,85,99,.4); }
.post-vote-btn:hover{ color:#3b82f6; border-color:rgba(59,130,246,.5); background:rgba(59,130,246,.06); transform:translateY(-1px); }
.dark .post-vote-btn:hover{ color:#60a5fa; }
.post-vote-btn:active{ transform:scale(.97); }
.post-vote-btn svg{ width:14px; height:14px; }
</style>
${isWiki ? '<link rel="stylesheet" href="/assets/css/wiki.css?v=20261112n">' : ''}
</head>
<body class="bg-gray-50 dark:bg-[#121212] text-gray-800 dark:text-gray-200 antialiased min-h-screen flex flex-col selection:bg-blue-600 selection:text-white transition-colors duration-300${isWiki ? ' wiki-page' : ''}">
<div id="post-progress" class="fixed top-0 left-0 h-0.5 bg-blue-500 z-50" style="width:0"></div>
<header class="fixed top-0 w-full z-50 bg-white/80 dark:bg-[#121212]/90 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 transition-colors duration-300">
  <div class="max-w-4xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex flex-col md:flex-row justify-between items-center gap-3 sm:gap-4">
    <a href="/" class="text-xl font-bold tracking-widest text-gray-900 dark:text-white flex items-center gap-2 cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 transition-colors"><span class="w-2 h-2 bg-blue-500 rounded-full"></span>zhaosotsu.com</a>
    <div class="flex items-center gap-3">
      <a href="/blog" class="text-[11px] font-mono text-gray-400 dark:text-gray-500 hover:text-blue-500 dark:hover:text-blue-400 transition-colors">Blog</a>
      <button id="themeToggle" class="px-3 py-1.5 rounded-full bg-gray-100 dark:bg-[#1e1e1e] hover:bg-gray-200 dark:hover:bg-[#2a2a2a] transition-colors flex-shrink-0 text-xs font-semibold text-gray-600 dark:text-gray-300" title="テーマ切替"><span id="themeIcon" class="hidden"></span><span class="dark:hidden">ライト</span><span class="hidden dark:inline">ダーク</span></button>
    </div>
  </div>
</header>
${mainHtml}
<div id="site-footer"></div>
<script src="/assets/js/theme.js?v=20261116a"></script>
<script src="/assets/js/footer.js"></script>
<script src="/assets/js/comments.js"></script>
<script src="/assets/js/draw-pad.js"></script>
<script src="/assets/js/post.js"></script>
<script src="/assets/js/refs.js"></script>
<script src="/assets/js/ai-assist.js"></script>
<script src="/assets/js/typhoon-assist.js"></script>
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js"></script>
<script src="/assets/js/share.js?v=20261116a"></script>
<script src="/assets/js/tts.js?v=20261112a"></script>
<script src="/assets/js/article-history.js"></script>
<script>
/* 编辑入口：仅已认证用户可见 */
(function () {
  var SLUG = ${JSON.stringify(slug)};
  fetch('/api/auth?action=me').then(function (r) { return r.json(); }).then(function (d) {
    if (!d || !d.loggedIn || !d.verified) return;
    var slot = document.getElementById('post-edit-slot');
    if (!slot) return;
    slot.innerHTML = '<a href="/blog?edit=' + encodeURIComponent(SLUG) + '" class="post-tool">'
      + '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
      + '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>'
      + '<path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>编辑</a>';
  }).catch(function () {});
})();
</script>
${isWiki ? '<script src="/assets/js/wiki-article.js?v=20261112l"></script>' : ''}
${isWiki ? '<script src="/assets/js/wiki-inplace.js?v=20261112d"></script>' : ''}
</body>
</html>`;
  const h = { 'Content-Type': 'text/html; charset=utf-8' };
  if (status === 200) h['Cache-Control'] = 'public, max-age=60, s-maxage=300';
  return new Response(html, { status, headers: h });
}

/* ===== App 正文装饰 =====
   站点的实况照片 / 堆叠相册是**前端 JS** 在运行时把正文里的简写替换成组件：
     live: 图片URL | 视频URL      （旧写法 l: / lp: / 实况:）
     s: 图1 | 图2 | 图3           （s: / stack: / 相册: / 图集: / 堆叠:）
   原生端没有这套 JS，所以在 ?format=json 这条路上就地把它们换成显式标签，
   客户端按标签渲染原生组件，不用再把前端的正则抄一遍。 */
function appifyContent(html) {
  if (!html) return html;
  /* 百科条目的分节「编辑」链接（<span class="wiki-ed">）在原生端没用，直接摘掉 */
  html = String(html).replace(/<span class="wiki-ed">[\s\S]*?<\/span>/gi, '');
  return String(html).replace(/<p(\s[^>]*)?>([\s\S]*?)<\/p>/gi, function (whole, attrs, inner) {
    var text = String(inner).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
    if (!text) return whole;
    /* 实况照片组件自带的角标文案，原生端由组件自己画，正文里这几行丢掉 */
    if (/^(LIVE|长按播放实况|长按播放|松手回到静帧)$/i.test(text)) return '';
    var m = text.match(/^(?:l|lp|live|lives|实况)\s*[:：]\s*(\S+)\s*[|｜]\s*(\S+)/i);
    if (m) {
      return '<div data-live-photo="1" data-img="' + escAttr(m[1]) + '" data-vid="' + escAttr(m[2]) + '"></div>';
    }
    m = text.match(/^(?:s|stack|相册|图集|堆叠)\s*[:：]\s*([\s\S]+)$/i);
    if (m) {
      var items = m[1].split(/[|｜]/).map(function (x) { return x.trim(); })
        .filter(function (x) { return /^(https?:\/\/|\/)\S+$/i.test(x); });
      if (items.length >= 2) {
        return '<div data-photo-stack="1" data-items="' + escAttr(items.join('|')) + '"></div>';
      }
    }
    return whole;
  });
}

/* ===== markdown 兜底渲染（防止源码显示） ===== */
function md(s) {
  let t = String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  t = t.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return t;
}

/* ===== 网易云播放器条（服务端版）=====
   ★ 为什么服务端也要转：Notion 回退渲染这条路（D1 没正文时）以前只认 bili，
     网易云那一行会当成普通文字原样显示出来。这里直接出成品 iframe。 */
const M163_MAP = { song: 2, album: 1, playlist: 0, djradio: 3, program: 4 };
const M163_CN  = { '单曲': 2, '歌曲': 2, '专辑': 1, '歌单': 0, '电台': 3, '节目': 4 };
function m163Code(v) {
  const s = String(v || '').trim();
  if (/^\d+$/.test(s)) return Number(s);
  const k = s.toLowerCase();
  const c = M163_MAP[k] != null ? M163_MAP[k] : M163_CN[s];
  return c == null ? 2 : c;
}
function m163Block(raw) {
  const s = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/&amp;/gi, '&').trim();
  if (!s) return '';
  let type = 2, id = '';
  const fm = s.match(/<iframe[^>]*\ssrc\s*=\s*["']?([^"'\s>]+)/i);
  const u = fm ? fm[1] : (s.match(/^https?:\/\/[^\s"'<>|]+/i) || [''])[0];
  if (u && /music\.163\.com/i.test(u)) {
    const mi = u.match(/[?&]id=(\d+)/);
    const mt = u.match(/[?&]type=(\d+)/);
    const mk = u.match(/(?:[?&#/])(song|album|playlist|djradio|program)/i);
    if (mi) { type = mt ? Number(mt[1]) : (mk ? m163Code(mk[1]) : 2); id = mi[1]; }
    else {
      const mp = u.match(/\/(song|album|playlist|djradio|program)\/(\d{3,})/i);
      if (!mp) return '';
      type = m163Code(mp[1]); id = mp[2];
    }
  } else {
    const pm = s.match(/^([^\s:：]{1,8})\s*[:：]\s*(\d{3,})$/);
    if (pm) { type = m163Code(pm[1]); id = pm[2]; }
    else if (/^\d{3,}$/.test(s)) { id = s; }
    else return '';
  }
  return '<div class="embed m163" style="position:relative;aspect-ratio:auto;height:86px;overflow:hidden;margin:1.7rem 0">'
       + '<iframe src="https://music.163.com/outchain/player?type=' + type + '&amp;id=' + id + '&amp;auto=0&amp;height=66"'
       + ' style="position:absolute;inset:0;width:100%;height:100%;border:0;display:block"></iframe></div>';
}

function mdBlock(rt) {
  const txt = (rt || []).map(t => t.plain_text).join('');
  /* 独占一行的 *** / --- / ___ → 分隔线（以前会原样显示成一行符号） */
  if (/^[-*_]{3,}$/.test(txt.trim())) return '<hr>';
  const hm = txt.match(/^(#{1,6})\s+(.*)/);
  if (hm) {
    const lv = Math.min(hm[1].length + 1, 4);
    return '<h' + lv + '>' + md(hm[2]) + '</h' + lv + '>';
  }
  /* 媒体行：短写法 i: / v: / a: / l: 与旧写法「图: / 视频: / 音乐: / live:」都认
     （冒号后面必须是 http(s):// 或以 / 开头的站内地址，免得把普通英文句子当成媒体行） */
  const im = txt.match(/^(?:i|图)[:：]\s*((?:https?:\/\/|\/)\S.*)/);
  if (im) return '<figure><img src="' + im[1].trim() + '" alt="" loading="lazy"></figure>';
  const vm = txt.match(/^(?:v|视频|影片|video)[:：]\s*((?:https?:\/\/|\/)\S.*)/i);
  if (vm) {
    /* 行尾 ` #mv` = 这个视频要在歌曲全屏里当 MV；不写就只是正文里的独立视频 */
    const vMv = /\s#mv\s*$/i.test(vm[1]);
    const vSrc = vm[1].replace(/\s#mv\s*$/i, '').trim();
    return '<figure' + (vMv ? ' data-mv="1"' : '') + '><video src="' + vSrc + '" controls playsinline style="max-width:100%;border-radius:12px;background:#000;"></video></figure>';
  }
  const mm = txt.match(/^(?:a|音乐|audio)[:：]\s*((?:https?:\/\/|\/)\S.*)/i);
  if (mm) return '<figure><audio src="' + mm[1].trim() + '" controls preload="metadata" style="width:100%;"></audio></figure>';
  /* live 行原样输出成 <p>，交给前端 article-live.js 组装组件（服务端不造 figure，免得编辑器拆散） */
  const lvm = txt.match(/^(?:l|lp|live|lives|实况)[:：]\s*((?:https?:\/\/|\/)\S+)\s*[|｜]\s*((?:https?:\/\/|\/)\S+)\s*$/i);
  if (lvm) return '<p>l: ' + lvm[1] + ' | ' + lvm[2] + '</p>';
  /* 堆叠照片（s:）同理，原样留在 <p> 里，由 article-stack.js 组装 */
  const svm = txt.match(/^(?:s|stk|stack|堆叠|相册|图集)[:：]\s*(.+)$/i);
  if (svm && /^(?:https?:\/\/|\/)\S*\s*[|｜]/.test(svm[1].trim())) return '<p>s: ' + svm[1].trim() + '</p>';
  const bm = txt.match(/^bili(?:bili)?:\s*(BV[a-zA-Z0-9]+|av\d+)/i);
  if (bm) {
    const id = bm[1];
    const isBvid = /^BV/i.test(id);
    const q = isBvid ? 'bvid=' + id : 'aid=' + id.replace(/^av/i, '');
    /* 行尾 ` #mv` = 这个 B站视频当全屏 MV；不写就是正文里的独立嵌入（不进全屏） */
    const bMv = /\s#mv\s*$/i.test(txt) ? ' data-mv="1"' : '';
    return '<div' + bMv + ' style="margin:1.5rem 0"><iframe src="https://player.bilibili.com/player.html?' + q + '&page=1&high_quality=1&danmaku=0&autoplay=0" scrolling="no" border="0" frameborder="no" allowfullscreen="true" style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px;display:block;background:#000"></iframe></div>';
  }
  /* 网易云（Notion 回退渲染这条路上也要认，不然整行会当成普通文字显示出来） */
  const nm = txt.match(/^(?:网易云音乐|网易云|music163|netease)[:：]\s*(.+)$/i);
  if (nm) {
    const em = m163Block(nm[1]);
    if (em) return em;
  }
  const qm = txt.match(/^>\s?(.*)/);
  if (qm) return '<blockquote>' + md(qm[1]) + '</blockquote>';
  const lm = txt.match(/^[-*]\s+(.*)/);
  if (lm) return '<ul><li>' + md(lm[1]) + '</li></ul>';
  return null;
}

function richText(rt) {
  return (rt || []).map(t => {
    let s = md(t.plain_text);
    if (t.annotations.bold) s = '<strong>' + s + '</strong>';
    if (t.annotations.italic) s = '<em>' + s + '</em>';
    if (t.annotations.code) s = '<code>' + s + '</code>';
    if (t.annotations.strikethrough) s = '<del>' + s + '</del>';
    if (t.href) s = '<a href="' + t.href + '" target="_blank" rel="noopener">' + s + '</a>';
    return s;
  }).join('');
}

/* ===== 源码镜像的注释载体在 assets/js/wiki-src.js =====
   那里同时给浏览器用（wiki-inplace.js 保存时读同一条注释），一套正则两边共用。 */
/* 百科条目的「题图」配置写在 /assets/img/wiki/<slug>.json 的 hero 字段里：
     "hero": { "layout": "band|full", "type": "image|video",
               "src": "…", "poster": "…", "focus": "50% 28%",
               "credit": "…" }
   （旧的 "scrim" 已无用，写了也不会报错，只是被忽略。）
   ★ 为什么在服务端读：题图要在首屏就有图，交给客户端后补会先空一块再跳出来。
     读不到就当没有，不影响正常渲染。 */
async function loadWikiHero(env, slug, request) {
  try {
    if (!slug) return null;
    const url = new URL('/assets/img/wiki/' + encodeURIComponent(slug) + '.json', request.url).toString();
    let res = null;
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') res = await env.ASSETS.fetch(url);
    else res = await fetch(url);
    if (!res || !res.ok) return null;
    const j = await res.json();
    const h = j && j.hero;
    if (!h || !h.src) return null;
    return {
      layout: String(h.layout || 'band').toLowerCase() === 'full' ? 'full' : 'band',
      type: String(h.type || 'image').toLowerCase() === 'video' ? 'video' : 'image',
      src: String(h.src),
      poster: h.poster ? String(h.poster) : '',
      focus: h.focus ? String(h.focus) : '50% 50%',
      credit: h.credit ? String(h.credit) : ''
    };
  } catch (e) { return null; }
}

function escAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function embedMedia(html) {
  if (!html) return html;
  html = html.replace(/(?:bilibili|bili):\s*(BV[a-zA-Z0-9]+|av\d+)(\s#mv)?/gi, function (m, id, flag) {
    var isBvid = /^BV/i.test(id);
    var q = isBvid ? 'bvid=' + id : 'aid=' + id.replace(/^av/i, '');
    return '<div' + (flag ? ' data-mv="1"' : '') + ' style="margin:1.5rem 0"><iframe src="https://player.bilibili.com/player.html?' + q + '&page=1&high_quality=1&danmaku=0&autoplay=0" scrolling="no" border="0" frameborder="no" allowfullscreen="true" style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px;display:block;background:#000"></iframe></div>';
  });
  return html;
}

function renderBlocks(blocks) {
  let html = '', openList = null;
  const close = () => { if (openList) { html += '</' + openList + '>'; openList = null; } };
  for (const b of blocks) {
    if (b.type === 'bulleted_list_item' || b.type === 'numbered_list_item') {
      const tag = b.type === 'bulleted_list_item' ? 'ul' : 'ol';
      if (openList !== tag) { close(); openList = tag; html += '<' + tag + '>'; }
      const rt = (b.type === 'bulleted_list_item' ? b.bulleted_list_item : b.numbered_list_item).rich_text;
      html += '<li>' + richText(rt) + '</li>';
      continue;
    }
    close();
    switch (b.type) {
      case 'paragraph': {
        const blk = mdBlock(b.paragraph.rich_text);
        html += blk !== null ? blk : ('<p>' + richText(b.paragraph.rich_text) + '</p>');
        break;
      }
      case 'heading_1': html += '<h2>' + richText(b.heading_1.rich_text) + '</h2>'; break;
      case 'heading_2': html += '<h3>' + richText(b.heading_2.rich_text) + '</h3>'; break;
      case 'heading_3': html += '<h4>' + richText(b.heading_3.rich_text) + '</h4>'; break;
      case 'quote': html += '<blockquote>' + richText(b.quote.rich_text) + '</blockquote>'; break;
      case 'code': html += '<pre><code>' + b.code.rich_text.map(t => md(t.plain_text)).join('') + '</code></pre>'; break;
      case 'divider': html += '<hr>'; break;
      case 'callout': html += '<div class="callout">' + richText(b.callout.rich_text) + '</div>'; break;
      case 'video': {
        const u = b.video.type === 'external' ? b.video.external.url : (b.video.file ? b.video.file.url : '');
        html += '<figure><video src="' + u + '" controls playsinline style="max-width:100%;border-radius:12px;background:#000;"></video></figure>';
        break;
      }
      case 'audio': {
        const u = b.audio && (b.audio.type === 'external' ? b.audio.external.url : (b.audio.file ? b.audio.file.url : ''));
        html += '<figure><audio src="' + u + '" controls preload="metadata" style="width:100%;"></audio></figure>';
        break;
      }
      case 'image': {
        const u = b.image.type === 'external' ? b.image.external.url : b.image.file.url;
        html += '<figure><img src="' + u + '" alt="" loading="lazy"></figure>';
        break;
      }
      default: break;
    }
  }
  close();
  return html;
}
