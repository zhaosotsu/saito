import { adminAuthOk } from '../../src/adminauth.js';
/* ★ 2026-11-09：同名昵称的归属判断（文章按 uid，不按昵称），见 src/articleowner.js */
import { ensureAuthorUidCol, ownersOfNick } from '../../src/articleowner.js';

// functions/api/user.js —— 公开用户主页数据（不需要 admin token）
function json(d, s) {
  /* ★ 2026-11-07：加 no-store。
     以前没写缓存头，404 有可能被浏览器 / 边缘节点记住 ——
     修好数据之后访客那边还是「找不到这个用户」，很难排查。
     评论接口（comment.js）也是同一套写法。 */
  return new Response(JSON.stringify(d), {
    status: s || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

function lvOfExp(e) {
  if (e <= 0) return 0;
  if (e < 200) return 1;
  if (e < 1500) return 2;
  if (e < 4500) return 3;
  if (e < 10800) return 4;
  if (e < 28800) return 5;
  if (e < 50000) return 6;
  return 7;
}

/* ★ 2026-11-11：first_login 在 D1 里读出来可能是毫秒数字、秒级数字、数字字符串，
   也可能是访客昵称资料那种占位值 "0.0"。以前这里只写 `if (!firstMs) return 0` ——
   字符串 "0.0" 是真值挡不住，`Date.now() - "0.0"` 又被隐式转成减 0，
   于是「加入时间」= 1970-01-01 → 20769 天 × 5 = 103845 经验，
   所有没评论过的「访客昵称」主页直接显示 Lv.7（Perfume / 西脇綾香 都是这样）。
   现在统一先归一化成毫秒数，拿不到有效时间就返回 0 = 未知。
   归一化口径跟后台 admin.js 的 msOf() 一致（毫秒 / 秒 / ISO 字符串都认）。 */
function msOf(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') {
    if (!isFinite(v) || v <= 0) return 0;
    return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  }
  const s = String(v).trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (!n) return 0;
    return n < 1e12 ? n * 1000 : n;
  }
  const t = Date.parse(s.replace(' ', 'T'));
  return isNaN(t) ? 0 : t;
}

function dayExp(firstMs) {
  const t = msOf(firstMs);
  if (!t) return 0;
  return Math.max(1, Math.floor((Date.now() - t) / 86400000) + 1);
}

/* 兜底：访客昵称资料 / 匿名作者没有 first_login（评论表里也查不到人），
   就用「最早一篇文章的日期」当加入时间 —— 否则修好公式后这些有文章的主页会掉成 Lv.0。 */
function earliestArticleMs(list) {
  let min = 0;
  (list || []).forEach(function (a) {
    const t = msOf(a && a.date);
    if (t && (!min || t < min)) min = t;
  });
  return min;
}

const FLOOR = [0, 0, 200, 1500, 4500, 10800, 28800, 50000, null];

function cleanTitle(t, no) {
  var s = String(t || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/<[^>]*$/, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) s = 'No.' + no;
  return s.slice(0, 80);
}

export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const uid = String(url.searchParams.get('uid') || '').slice(0, 64);
  let nickQ = String(url.searchParams.get('nick') || '').slice(0, 40);

  if (!nickQ && uid.slice(0, 2) === 'n:') nickQ = uid.slice(2);
  if (!env.DB) return json({ error: 'no db' }, 500);
  if (!uid && !nickQ) return json({ error: '缺少参数' }, 400);

  const DB = env.DB;
  const dbg = [];

  let prof = null;
  /* ★ 2026-11-07：资料是不是从 users 表查出来的（= 有收件箱，能收私信）。
     评论聚合出来的虚拟资料只回 inbox:false，前端据此给「发消息」按钮一句人话提示。 */
  let hasUserRow = false;
  try {
    if (uid) { prof = await DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first(); if (prof) hasUserRow = true; }
    /* ★ 2026-11-09：按昵称查账号必须稳定。裸 `WHERE nick=?` 在重名时命中哪个由 SQLite
       决定，同名账号会随机串号；统一取「最早注册的那个」（老文章都是它写的）。 */
    if (!prof && nickQ) {
      const own = await ownersOfNick(DB, nickQ);
      if (own.uid) {
        prof = await DB.prepare('SELECT * FROM users WHERE uid=?').bind(own.uid).first();
        if (prof) hasUserRow = true;
      }
    }

    /* ★ 2026-11-07：uid 查不到 users 行时，用评论表反查昵称。
       匿名评论的 uid 是「n:<昵称>」或早期版本的设备 id（d 开头），
       users 表里通常没有这一行；而下面那段兜底以前只认 ?nick=，
       所以只要入口传的是 uid（评论区头像卡片、文章作者、老分享链接），
       绝大多数普通用户的主页就会直接 404 —— 只有站长这种在 users 表里有行的才打得开。 */
    if (!prof && uid) {
      const cn = await DB.prepare(
        "SELECT nickname, COUNT(*) AS cnt, MIN(date) AS first FROM comments " +
        "WHERE uid=? AND nickname<>'' AND nickname<>'匿名' GROUP BY nickname ORDER BY cnt DESC LIMIT 1"
      ).bind(uid).first();
      if (cn && cn.nickname) {
        nickQ = cn.nickname;
        /* ★ 2026-11-09：重名时不把「昵称身份」硬绑到某个真实账号上（会认错人）；
           只有昵称唯一时才映射，否则留给下面按昵称聚合的虚拟资料。 */
        const own = await ownersOfNick(DB, nickQ);
        if (own.dup === 1) {
          prof = await DB.prepare('SELECT * FROM users WHERE uid=?').bind(own.uid).first();
          if (prof) hasUserRow = true;
        }
        if (!prof) {
          prof = {
            uid: 'n:' + nickQ, username: '', nick: nickQ, avatar: '', bio: '', count: cn.cnt,
            exp_override: -1, exp_bonus: 0, verified: 0, banned: 0,
            first_login: Date.parse(cn.first) || 0
          };
        }
      }
    }

    if (!prof && nickQ) {
      const c = await DB.prepare('SELECT COUNT(*) AS cnt, MIN(date) AS first FROM comments WHERE nickname=?').bind(nickQ).first();
      if (c && c.cnt) {
        prof = {
          /* uid 用「n:<昵称>」而不是空串：前端分享 / 复制出来的链接才有可用的身份，
             空 uid 的链接只能靠当前页面地址，换设备就丢了。 */
          uid: 'n:' + nickQ, username: '', nick: nickQ, avatar: '', bio: '', count: c.cnt,
          exp_override: -1, exp_bonus: 0, verified: 0, banned: 0,
          first_login: Date.parse(c.first) || 0
        };
      }

      /* ★ 2026-11-09：文章作者也要有主页。
         以前这里只认 users 表 + comments 表 ——
         Notion 里手填的作者署名（比如转载帖署名「西脇綾香」）既没有账号，
         也没用这个名字留过评论，文章页作者链接点进去就显示「这个用户还没有主页」。
         现在 D1 的 articles.author 有它的已发布文章时，用同样的 n:<昵称> 虚拟资料兜底；
         下面的文章列表本来就按 Author 查，点进去能看到 TA 的文章。
         ★ D1 的 author 列历史上有缺行，所以 D1 查不到时再问一次 Notion（只取 1 条，确认存在即可）。 */
      if (!prof) {
        let ac = null;
        try {
          ac = await DB.prepare(
            'SELECT COUNT(*) AS cnt, MIN(date) AS first FROM articles WHERE author=? AND COALESCE(pub,1)=1'
          ).bind(nickQ).first();
        } catch (e) {
          dbg.push('author-articles: ' + String((e && e.message) || e));
        }
        if (!(ac && ac.cnt) && env.IKEMEN_NOTION_TOKEN && env.BLOG_DATABASE_ID) {
          try {
            const nr = await fetch(
              'https://api.notion.com/v1/databases/' + env.BLOG_DATABASE_ID + '/query',
              {
                method: 'POST',
                headers: {
                  'Authorization': 'Bearer ' + env.IKEMEN_NOTION_TOKEN,
                  'Content-Type': 'application/json',
                  'Notion-Version': '2022-06-28'
                },
                body: JSON.stringify({
                  page_size: 1,
                  filter: { property: 'Author', rich_text: { equals: nickQ } }
                })
              }
            );
            if (nr.ok) {
              const nd = await nr.json();
              if ((nd.results || []).length) ac = { cnt: 1, first: '' };
            }
          } catch (e) {
            dbg.push('author-notion: ' + String((e && e.message) || e));
          }
        }
        if (ac && ac.cnt) {
          prof = {
            uid: 'n:' + nickQ, username: '', nick: nickQ, avatar: '', bio: '', count: 0,
            exp_override: -1, exp_bonus: 0, verified: 0, banned: 0,
            first_login: Date.parse(ac.first) || 0
          };
          dbg.push('author-prof: ' + ac.cnt);
        }
      }
    }
  } catch (e) {
    dbg.push('profile: ' + String((e && e.message) || e));
  }

  if (!prof) return json({ error: '找不到这个用户', debug: dbg.join(' | ') }, 404);

  const U = String(prof.uid || '');
  const N = String(prof.nick || '');

  /* ★ 2026-11-09：同名昵称的归属判断。
     hasUserRow = 这是 users 表里的真实账号；重名时只有「最早注册的那个」才接收
     没有登记 author_uid 的老文章，另一个同名账号只能看到明确记在自己名下的文章。 */
  let nickOwners = { list: [], uid: '', dup: 0 };
  try { nickOwners = await ownersOfNick(DB, N); } catch (e) { dbg.push('owners: ' + String((e && e.message) || e)); }
  const isPrimaryOwner = !hasUserRow || !nickOwners.uid || String(nickOwners.uid) === U;
  const otherUids = nickOwners.list
    .map(function (x) { return String(x.uid || ''); })
    .filter(function (x) { return x && x !== U; });

  /* 评论归属：真实账号按 uid 优先，昵称只兜底「没写 uid / 早期设备 id 的老评论」。
     ★ 2026-11-09 二次修正：不再用「排除同名账号 uid」的写法 —— 账号改名后，
       历史评论里留的还是旧昵称快照，那样会把别人的评论认领到原账号头上。
       改用 NOT EXISTS：只要这条评论的 uid 在 users 表里是**另一个真实账号**，
       昵称一样也不算我的。
     ★ 重名时昵称兜底只给「最早注册的那个」；另一个同名账号只认明确写着自己 uid 的评论。 */
  let cmtWhere = '(uid=? OR nickname=?)';
  let cmtArgs = [U, N];
  if (hasUserRow) {
    if (otherUids.length && !isPrimaryOwner) {
      cmtWhere = 'uid=?';
      cmtArgs = [U];
    } else {
      cmtWhere = "(uid=? OR (nickname=? AND (uid IS NULL OR uid='' OR NOT EXISTS (SELECT 1 FROM users pu WHERE pu.uid=comments.uid))))";
      cmtArgs = [U, N];
    }
  }

  let raw = [];
  try {
    const st = await DB.prepare(
      'SELECT * FROM comments WHERE ' + cmtWhere + ' ORDER BY date DESC LIMIT 120'
    ).bind(...cmtArgs).all();
    raw = (st && st.results) || [];
  } catch (e) {
    dbg.push('comments: ' + String((e && e.message) || e));
  }

  let commentCount = raw.length;
  try {
    const r0 = await DB.prepare(
      'SELECT COUNT(*) AS n FROM comments WHERE ' + cmtWhere
    ).bind(...cmtArgs).first();
    if (r0 && typeof r0.n === 'number') commentCount = r0.n;
  } catch (e) {
    dbg.push('count: ' + String((e && e.message) || e));
  }

  const slugs = Array.from(new Set(raw.map(function (c) { return c.slug; }).filter(Boolean))).slice(0, 40);
  const titleMap = {};
  if (slugs.length) {
    try {
      const ph = slugs.map(function () { return '?'; }).join(',');
      const stmt = DB.prepare('SELECT slug,title FROM articles WHERE slug IN (' + ph + ')');
      const r = await stmt.bind(...slugs).all();
      ((r && r.results) || []).forEach(function (a) { titleMap[a.slug] = a.title; });
    } catch (e) {
      dbg.push('titles: ' + String((e && e.message) || e));
    }
  }

  /* ★ 2026-11-07：正文在接口里只截 400 字（用户主页只展示摘要），
     但要把「有没有被截断」告诉前端 —— 否则长评论看起来就像说到一半断了。 */
  const comments = raw.map(function (c) {
    const body = String(c.content || '');
    return {
      id: c.id, slug: c.slug, floor: c.floor,
      title: titleMap[c.slug] || '',
      content: body.slice(0, 400),
      truncated: body.length > 400,
      date: c.date,
      likes: c.likes || 0,
      dislikes: c.dislikes || 0,
      reply: c.reply || ''
    };
  });

  /* ★ 2026-11-07：获赞改成全量 SUM。
     以前是累加上面那 120 条（评论列表的 LIMIT），评论多的用户「获赞」会偏小。 */
  let likesReceived = 0;
  try {
    const lr = await DB.prepare(
      'SELECT COALESCE(SUM(likes),0) AS s FROM comments WHERE ' + cmtWhere
    ).bind(...cmtArgs).first();
    if (lr && lr.s != null) likesReceived = Number(lr.s) || 0;
  } catch (e) {
    dbg.push('likes: ' + String((e && e.message) || e));
  }

  /* ---------- 5. 文章 ---------- */
  let articles = [];

  /* 5a. 优先查 Notion —— D1 的 author 列历史上不可靠（有 null、空串、漏行） */
  if (env.IKEMEN_NOTION_TOKEN && env.BLOG_DATABASE_ID && N) {
    try {
      /* ★ 翻页拉全：Notion 单次最多 100 条，只查一次时单个作者超过 100 篇会漏 */
      let nres = [];
      let ncur;
      let nok = true;
      do {
        const nb = {
          page_size: 100,
          filter: { property: 'Author', rich_text: { equals: N } },
          sorts: [{ property: 'No', direction: 'descending' }]
        };
        if (ncur) nb.start_cursor = ncur;
        const nresp = await fetch(
          'https://api.notion.com/v1/databases/' + env.BLOG_DATABASE_ID + '/query',
          {
            method: 'POST',
            headers: {
              'Authorization': 'Bearer ' + env.IKEMEN_NOTION_TOKEN,
              'Content-Type': 'application/json',
              'Notion-Version': '2022-06-28'
            },
            body: JSON.stringify(nb)
          }
        );
        if (!nresp.ok) { nok = false; dbg.push('notion HTTP ' + nresp.status); break; }
        const nd = await nresp.json();
        nres = nres.concat(nd.results || []);
        ncur = nd.has_more ? nd.next_cursor : null;
      } while (ncur);
      if (nok) {
        articles = nres.map(function (it) {
          const p  = it.properties || {};
          const t  = p.Title && p.Title.title && p.Title.title[0] ? p.Title.title[0].plain_text : '';
          const sl = p.Slug && p.Slug.rich_text && p.Slug.rich_text[0] ? p.Slug.rich_text[0].plain_text : '';
          const nv = p.No && typeof p.No.number === 'number' ? p.No.number : null;
          const dt = String((p.Date && p.Date.date && p.Date.date.start) || it.created_time || '').slice(0, 10);
          return { slug: sl, no: nv, date: dt, title: cleanTitle(t, nv) };
        }).filter(function (a) { return a.slug; });
        dbg.push('notion=' + articles.length);
      }
    } catch (e) {
      dbg.push('notion-err: ' + String((e && e.message) || e));
    }
  }

  /* ★ 2026-11-09：按 uid 过滤文章，同名账号不互相看到对方的文章。
     · 文章登记了 author_uid → 只认登记的那个账号；
     · 老文章没登记（author_uid 为空）→ 重名时只归最早注册的账号（isPrimaryOwner），
       昵称唯一时和以前一样全部保留。 */
  if (articles.length && DB && hasUserRow) {
    try {
      if (await ensureAuthorUidCol(DB)) {
        const slugs = articles.map(function (a) { return a.slug; }).filter(Boolean);
        if (slugs.length) {
          const ph = slugs.map(function () { return '?'; }).join(',');
          const or = await DB.prepare('SELECT slug, author_uid FROM articles WHERE slug IN (' + ph + ')').bind(...slugs).all();
          const ownerOf = {};
          ((or && or.results) || []).forEach(function (r) {
            if (r && r.slug) ownerOf[r.slug] = String(r.author_uid || '');
          });
          articles = articles.filter(function (a) {
            const o = ownerOf[a.slug] || '';
            if (o) return o === U;
            return isPrimaryOwner;
          });
        }
      }
    } catch (e) {
      dbg.push('owner-filter: ' + String((e && e.message) || e));
    }
  }

  /* ★ 下架过滤：D1 里 pub=0 的文章不出现在公开主页（D1 里没有行 = 没下架过，照常显示） */
  if (articles.length && DB) {
    try {
      const hr = await DB.prepare('SELECT slug FROM articles WHERE COALESCE(pub,1)=0').all();
      const hidden = {};
      ((hr && hr.results) || []).forEach(function (r) { if (r.slug) hidden[r.slug] = 1; });
      articles = articles.filter(function (a) { return !hidden[a.slug]; });
    } catch (e) {
      dbg.push('pub-filter: ' + String((e && e.message) || e));
    }
  }

  /* 5b. Notion 查不到就退回 D1。
     ★ 2026-11-09：真实账号优先按 author_uid 查；老文章（author_uid 为空）只在
        「最早注册的那个同名账号」名下参与 author= 匹配，避免同名账号互相认领。 */
  if (!articles.length) {
    const seen = {};
    const merged = [];
    const pushRows = function (r) {
      ((r && r.results) || []).forEach(function (a) {
        if (!a || !a.slug || seen[a.slug]) return;
        seen[a.slug] = 1;
        merged.push(a);
      });
    };

    try {
      const hasOwnerCol = await ensureAuthorUidCol(DB);
      if (hasOwnerCol && hasUserRow) {
        /* 明确登记在我们名下的文章 */
        try {
          pushRows(await DB.prepare(
            'SELECT slug,no,title,date FROM articles WHERE author_uid=? AND COALESCE(pub,1)=1 ORDER BY date DESC LIMIT 60'
          ).bind(U).all());
        } catch (e) { dbg.push('d1[uid]: ' + String((e && e.message) || e)); }

        /* 老文章：只给最早注册的那个同名账号 */
        if (isPrimaryOwner) {
          const names = [N, String(prof.username || '')].filter(Boolean);
          if (N) names.push('n:' + N);
          if (U) names.push(U);
          const uniqNames = Array.from(new Set(names));
          for (let i = 0; i < uniqNames.length; i++) {
            try {
              pushRows(await DB.prepare(
                "SELECT slug,no,title,date FROM articles WHERE author=? AND COALESCE(pub,1)=1 " +
                "AND (author_uid IS NULL OR author_uid='') ORDER BY date DESC LIMIT 60"
              ).bind(uniqNames[i]).all());
            } catch (e) {
              dbg.push('d1[' + uniqNames[i] + ']: ' + String((e && e.message) || e));
            }
          }
        }
      } else {
        /* 没建列 / 虚拟资料：保持老逻辑（多种 author 写法都试） */
        const names = [N, String(prof.username || '')].filter(Boolean);
        if (N) names.push('n:' + N);
        if (U) names.push(U);
        const uniqNames = Array.from(new Set(names));
        for (let i = 0; i < uniqNames.length; i++) {
          try {
            pushRows(await DB.prepare(
              'SELECT slug,no,title,date FROM articles WHERE author=? AND COALESCE(pub,1)=1 ORDER BY date DESC LIMIT 60'
            ).bind(uniqNames[i]).all());
          } catch (e) {
            dbg.push('d1[' + uniqNames[i] + ']: ' + String((e && e.message) || e));
          }
        }
      }
    } catch (e) {
      dbg.push('d1-owner: ' + String((e && e.message) || e));
    }

    merged.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    articles = merged.slice(0, 60).map(function (a) {
      return { slug: a.slug, no: a.no, date: a.date, title: cleanTitle(a.title, a.no) };
    });
  }

  /* ★ 2026-11-11：经验 / 等级放在文章列表之后算 —— 因为「加入时间」缺失时
     要用最早一篇文章的日期兜底（earliestArticleMs）。
     口径：锁定值优先；否则 评论数×20 + 入驻天数×5 + 加成，跟后台 admin.js 一致。 */
  const firstMs = msOf(prof.first_login) || msOf(prof.created_at) || earliestArticleMs(articles);
  const exp = (prof.exp_override != null && prof.exp_override >= 0)
    ? (Number(prof.exp_override) || 0)
    : ((prof.count || 0) * 20 + dayExp(firstMs) * 5 + (prof.exp_bonus || 0));
  const level = lvOfExp(exp);
  const nextExp = (FLOOR[level + 1] == null) ? null : FLOOR[level + 1];

  /* ★ 2026-10-30 安全修复：`debug` 不再无条件回给公众。
     以前不管谁访问，都把内部 dbg（D1 报错原文、Notion HTTP 状态、表结构相关提示）
     一起返回；那是给站长排查用的，不该出现在公开接口里。
     需要时带 `?debug=1` 并且带上后台令牌（Authorization: Bearer <admin token>）才回。 */
  let debugOut = '';
  if (url.searchParams.get('debug') === '1') {
    try {
      /* 令牌：HttpOnly cookie 优先（Authorization 头仍兼容），统一走 src/adminauth.js */
      if (await adminAuthOk(env, request)) debugOut = dbg.join(' | ');
    } catch (e) {}
  }

  return json({
    ok: true,
    profile: {
      uid: U, username: prof.username || '', nick: N || '匿名',
      avatar: prof.avatar || '', bio: prof.bio || '',
      bg: prof.bg || '',
      verified: !!prof.verified, banned: !!prof.banned,
      level: level, exp: exp, nextExp: nextExp, floor: FLOOR[level],
      /* ★ 2026-11-11：回归一化后的毫秒数（0 = 未知），前端「加入于」才不会再渲染成 1970-01-01 */
      firstLogin: firstMs,
      commentCount: commentCount,
      articleCount: articles.length,
      likesReceived: likesReceived,
      /* ★ 2026-11-07：users 表里确有这一行 = 有私信箱（能收私信）。
         评论聚合出来的虚拟资料是 false —— 前端「发消息」点了给提示，不空跳。 */
      /* ★ 2026-11-09：users 表里有没有这一行不代表能收私信。
         n:<昵称> 现在会被「后台设置访客昵称资料」建出资料行（头像 / 简介 / 背景），
         但消息表里没有任何账号会认领这个 uid —— 聊天记录挂在 n:西脇綾香 名下没人看得到。
         所以 inbox 只认「真实账号」，前端点「发消息」仍给「TA 是访客身份」的提示。 */
      inbox: hasUserRow && String(U).slice(0,2) !== 'n:'
    },
    comments: comments,
    articles: articles,
    debug: debugOut
  });
}
