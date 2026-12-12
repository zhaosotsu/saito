/* ===== functions/api/comment.js —— 评论（D1 权威 + Notion 双写备份） ===== */
/* ★ 敏感词检测 / 站长通报：见 src/moderation.js（共享模块放在 functions/ 之外，官方支持的写法） */
import { scan as modScan, report as modReport, NEED_ACK_MSG as MOD_ACK_MSG } from '../../src/moderation.js';
var COUNTRY = {'CN':'中国','HK':'中国香港','MO':'中国澳门','TW':'中国台湾','JP':'日本','US':'美国','GB':'英国','KR':'韩国','FR':'法国','DE':'德国','CA':'加拿大','AU':'澳大利亚','SG':'新加坡','MY':'马来西亚','TH':'泰国','VN':'越南','ID':'印度尼西亚','PH':'菲律宾','RU':'俄罗斯','IN':'印度','IT':'意大利','ES':'西班牙','NL':'荷兰','SE':'瑞典','NZ':'新西兰','AE':'阿联酋','SA':'沙特阿拉伯','BR':'巴西','AR':'阿根廷','MX':'墨西哥','ZA':'南非','EG':'埃及','UA':'乌克兰','PL':'波兰','CH':'瑞士','AT':'奥地利','BE':'比利时','PT':'葡萄牙','TR':'土耳其','IR':'伊朗','PK':'巴基斯坦','BD':'孟加拉国','LK':'斯里兰卡','MM':'缅甸','KH':'柬埔寨','KZ':'哈萨克斯坦','IE':'爱尔兰','DK':'丹麦','NO':'挪威','FI':'芬兰','CZ':'捷克','HU':'匈牙利'};
var PROV = {'Beijing':'北京','Tianjin':'天津','Hebei':'河北','Shanxi':'山西','Inner Mongolia':'内蒙古','Nei Mongol':'内蒙古','Liaoning':'辽宁','Jilin':'吉林','Heilongjiang':'黑龙江','Shanghai':'上海','Jiangsu':'江苏','Zhejiang':'浙江','Anhui':'安徽','Fujian':'福建','Jiangxi':'江西','Shandong':'山东','Henan':'河南','Hubei':'湖北','Hunan':'湖南','Guangdong':'广东','Guangxi':'广西','Hainan':'海南','Chongqing':'重庆','Sichuan':'四川','Guizhou':'贵州','Yunnan':'云南','Tibet':'西藏','Xizang':'西藏','Shaanxi':'陕西','Gansu':'甘肃','Qinghai':'青海','Ningxia':'宁夏','Xinjiang':'新疆'};
async function cnRegion(env, ip) {
  try {
    const r = await fetch('https://apis.map.qq.com/ws/location/v1/ip?ip=' + ip + '&key=' + env.TENCENT_LBS_KEY);
    if (r.ok) {
      const d = await r.json();
      if (d.status === 0 && d.result && d.result.ad_info) {
        var prov = d.result.ad_info.province || '';
        prov = prov.replace(/(壮族|回族|维吾尔)自治区$/, '').replace(/自治区$/, '').replace(/(省|市)$/, '');
        return prov;
      }
    }
  } catch (e) {}
  return '';
}
/* ★ 2026-11-11：dayExp 先归一化 firstLogin。
   以前直接 `if (!firstMs) return 0`，遇到字符串 "0.0"（访客昵称资料的占位值）挡不住，
   `Date.now() - "0.0"` 被转成减 0 → 按 1970-01-01 算 → 20769 天 → 103845 经验、Lv.7。
   口径跟 functions/api/user.js、admin.js 的 msOf() 一致。 */
function msOf(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') {
    if (!isFinite(v) || v <= 0) return 0;
    return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  }
  var s = String(v).trim();
  if (/^\d+$/.test(s)) {
    var n = Number(s);
    if (!n) return 0;
    return n < 1e12 ? n * 1000 : n;
  }
  var t = Date.parse(s.replace(' ', 'T'));
  return isNaN(t) ? 0 : t;
}
function expOf(u) { if (!u) return 0; if (u.exp_override != null && u.exp_override >= 0) return Number(u.exp_override) || 0; return (u.count || 0) * 20 + dayExp(u.firstLogin) * 5 + (u.exp_bonus || 0); }
function lvOfExp(e) { if (e <= 0) return 0; if (e < 200) return 1; if (e < 1500) return 2; if (e < 4500) return 3; if (e < 10800) return 4; if (e < 28800) return 5; if (e < 50000) return 6; return 7; }
function dayExp(firstMs) { var t = msOf(firstMs); if (!t) return 0; var d = Math.floor((Date.now() - t) / 86400000); return Math.max(1, d + 1); }
function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); }).find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }); }

export async function onRequest(context) {
  const { env, request } = context;
  const TOKEN = env.IKEMEN_NOTION_TOKEN;
  const DB = env.COMMENT_DATABASE_ID;
  const D1 = env.DB;
  if (!TOKEN || !DB) return json({ error: '配置缺失' }, 500);
  const url = new URL(request.url);

  /* GET 评论列表（D1） */
  if (request.method === 'GET') {
    const slug = url.searchParams.get('slug') || '';
    const out = [];
    /* ★ 该文章的「开放评论区」开关：后台编辑器 → D1 articles.meta.comments。
       以前这份设置没有任何消费者（关了照样能评论），现在随列表一起返回给前端。 */
    let allowComments = true;
    if (D1) {
      try {
        const am = await D1.prepare('SELECT meta FROM articles WHERE slug = ?').bind(slug).first();
        if (am && am.meta) { const m = JSON.parse(am.meta) || {}; allowComments = (m.comments !== false); }
      } catch (e) { console.error('meta-comments:', e); }
      try {
        const rows = await D1.prepare('SELECT * FROM comments WHERE slug = ?').bind(slug).all();
        const list = rows.results || [];
        const uids = [], uidSet = {}, nkeys = [], nkeySet = {};
        list.forEach(function (c) {
          if (c.uid) { if (!uidSet[c.uid]) { uidSet[c.uid] = 1; uids.push(c.uid); } }
          else if (c.nickname && c.nickname !== '匿名') { const k = 'n:' + c.nickname; if (!nkeySet[k]) { nkeySet[k] = 1; nkeys.push(k); } }
        });
        const uMap = {};
        if (uids.length) {
          const ph = uids.map(function () { return '?'; }).join(',');
          const st = D1.prepare('SELECT * FROM users WHERE uid IN (' + ph + ')');
          const ur = await st.bind.apply(st, uids).all();
          (ur.results || []).forEach(function (u) { uMap[u.uid] = u; });
        }
        const nickMap = {};
        if (nkeys.length) {
          const ph = nkeys.map(function () { return '?'; }).join(',');
          const st2 = D1.prepare('SELECT * FROM users WHERE uid IN (' + ph + ')');
          const nr = await st2.bind.apply(st2, nkeys).all();
          (nr.results || []).forEach(function (u) { nickMap[u.uid] = u; });
        }
        /* 无 uid 评论：按昵称全库聚合（与后台经验一致） */
        const nickAgg = {};
        if (nkeys.length) {
          const ph = nkeys.map(function () { return '?'; }).join(',');
          const st3 = D1.prepare('SELECT nickname, COUNT(*) AS cnt, MIN("date") AS first FROM comments WHERE nickname IN (' + ph + ') GROUP BY nickname');
          const nr3 = await st3.bind.apply(st3, nkeys.map(function (k) { return k.slice(2); })).all();
          (nr3.results || []).forEach(function (r) { nickAgg[r.nickname] = { count: r.cnt, first: Date.parse(r.first) || 0 }; });
        }
        list.forEach(function (c) {
          let us = null;
          /* ① 带 uid（登录/认证）评论：按 UID 取身份 */
          if (c.uid) {
            const uu = uMap[c.uid];
            if (uu) us = { nick: uu.nick, bio: uu.bio, avatar: uu.avatar, verified: uu.verified, count: uu.count, firstLogin: uu.first_login, exp_override: uu.exp_override, exp_bonus: uu.exp_bonus };
          }
          /* ② 匿名评论：按昵称取身份（先 users 表 n: 行，再动态聚合） */
          if (!us && c.nickname) {
            const nu = nickMap['n:' + c.nickname];
            if (nu) us = { nick: nu.nick, bio: nu.bio, avatar: nu.avatar, verified: nu.verified, count: nu.count, firstLogin: nu.first_login, exp_override: nu.exp_override, exp_bonus: nu.exp_bonus };
            if (!us) {
              const ag = nickAgg[c.nickname];
              if (ag) us = { nick: c.nickname, avatar: '', bio: '', count: ag.count, firstLogin: ag.first, exp_override: -1, exp_bonus: 0 };
            }
          }
          if (!us) us = { nick: c.nickname || '匿名', avatar: '', bio: '', count: 0, firstLogin: Date.parse(c.date) || 0, exp_override: -1, exp_bonus: 0 };
          const exp = expOf(us);
          out.push({ id: c.id || '', slug: c.slug || slug, floor: String(c.floor), parentId: c.parent_id || '', nickname: us.nick || c.nickname || '匿名', content: c.content || '', location: c.location || '', likes: c.likes || 0, dislikes: c.dislikes || 0, pinned: c.pinned ? 1 : 0, date: c.date || '', _uid: c.uid || '', _user: us, exp: exp, level: lvOfExp(exp), avatar: us.avatar || '', author: !!(us.verified), reply: c.reply || '' });
        });
        function floorKey(f) { return String(f || '0').split('-').map(function (x) { return String(parseInt(x, 10) || 0).padStart(4, '0'); }).join('.'); }
        out.sort(function (a, b) { return floorKey(a.floor).localeCompare(floorKey(b.floor)); });
      } catch (e) { console.error('comment-get:', e); }
    }
    if (!out.length && env.BLOG_KV) {
      try {
        const agg = await env.BLOG_KV.get('cl:' + slug);
        if (agg) {
          const arr = JSON.parse(agg);
          arr.forEach(function (c) {
            const s = c._snap || {};
            const exp = expOf({ count: s.count, firstLogin: s.firstLogin, exp_override: s.exp_override, exp_bonus: s.exp_bonus });
            out.push({ id: c.id, slug: c.slug || slug, floor: c.floor || '', parentId: c.parentId || '', nickname: s.nick || c.nickname || '匿名', content: c.content || '', location: c.location || '', likes: c.likes || 0, dislikes: c.dislikes || 0, pinned: c.pinned ? 1 : 0, date: c.date || '', _uid: c.uid || '', _user: s, exp: exp, level: lvOfExp(exp), avatar: s.avatar || '', author: !!(s.verified), reply: c.reply || '' });
          });
        }
      } catch (e) {}
    }
    return new Response(JSON.stringify({ comments: out, allowComments: allowComments }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  /* POST */
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }

    if (body && body.action === 'vote' && body.commentId) {
      var deltaLike = 0, deltaDis = 0;
      var prev = body.prevType || '', next = body.type || '';
      if (prev === 'like') deltaLike -= 1;
      if (prev === 'dislike') deltaDis -= 1;
      if (next === 'like') deltaLike += 1;
      if (next === 'dislike') deltaDis += 1;
      const kslug = String(body.slug || ''), kfloor = String(body.floor || '');
      if (D1 && kslug && kfloor) {
        try {
          const row = await D1.prepare('SELECT likes, dislikes FROM comments WHERE slug = ? AND floor = ?').bind(kslug, kfloor).first();
          if (row) { await D1.prepare('UPDATE comments SET likes = ?, dislikes = ? WHERE slug = ? AND floor = ?').bind(Math.max(0, (row.likes || 0) + deltaLike), Math.max(0, (row.dislikes || 0) + deltaDis), kslug, kfloor).run(); }
        } catch (e) { console.error('vote-d1:', e); }
      }
      try {
        const pv = await fetch('https://api.notion.com/v1/pages/' + String(body.commentId), { headers: { 'Authorization': 'Bearer ' + TOKEN, 'Notion-Version': '2022-06-28' } });
        if (pv.ok) {
          const pd = await pv.json();
          const curLike = (pd.properties && pd.properties.Likes && pd.properties.Likes.number) || 0;
          const curDis = (pd.properties && pd.properties.Dislikes && pd.properties.Dislikes.number) || 0;
          await fetch('https://api.notion.com/v1/pages/' + String(body.commentId), { method: 'PATCH', headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' }, body: JSON.stringify({ properties: { 'Likes': { number: Math.max(0, curLike + deltaLike) }, 'Dislikes': { number: Math.max(0, curDis + deltaDis) } } }) });
        }
      } catch (e) {}
      return json({ ok: true });
    }

    /* 更新个人资料（bio/avatar/nick） */
    if (body && body.action === 'updateProfile') {
      let sessP = null;
      try { const tkP = cookieOf(request, 'blog_auth'); if (tkP) { const sP = await env.BLOG_KV.get('session:' + tkP); if (sP) sessP = JSON.parse(sP); } } catch (e) {}
      if (!sessP || !sessP.uid) return json({ error: '请先登录' }, 401);
      const uid4 = String(sessP.uid).slice(0, 64);      /* ★ 用 session，不信 body */
      const sets = [], args = [];
      if (body.bio !== undefined) { sets.push('bio=?'); args.push(String(body.bio).slice(0, 120)); }
      if (body.avatar !== undefined) { sets.push('avatar=?'); args.push(String(body.avatar).slice(0, 1000)); }
      if (body.nick !== undefined) { sets.push('nick=?'); args.push(String(body.nick).slice(0, 20)); }
      if (!sets.length) return json({ error: '无更新' }, 400);
      if (D1) {
        args.push(uid4);
        await D1.prepare('UPDATE users SET ' + sets.join(',') + ' WHERE uid=?').bind(...args).run();
        return json({ ok: true });
      }
      return json({ error: 'no db' }, 500);
    }
    
    if (body && body.action === 'bindavatar' && body.nickname) {
      const nick = String(body.nickname).trim().slice(0, 20) || '匿名';
      const url2 = String(body.url || '').slice(0, 1000);
      let sessB = null;
      try { const tkB = cookieOf(request, 'blog_auth'); if (tkB) { const sB = await env.BLOG_KV.get('session:' + tkB); if (sB) sessB = JSON.parse(sB); } } catch (e) {}
      /* ★ 2026-10-30 安全修复：绑定头像必须登录。
         以前没登录时 uid 会退回 'n:' + 昵称 —— 等于任何人都能拿着别人的昵称
         改掉那一行的头像（塞外链图、覆盖掉原作者的头像）。
         ★ 另外顺手校验一下协议：只收 http(s) 或站内绝对路径，
           免得把 javascript: / data: 之类的字符串写进 users.avatar（现在都用 <img src>，不执行，
           但存进去以后任何新的渲染方式都可能被它咬到）。 */
      /* ★ 未登录只提示「去登录」，不写库：
         写 `n:<昵称>` 等于任何人都能改别人那一行头像（详见上面注释）。
         返回 200 + needLogin，前端会显示友好提示，不会弹「绑定失败」。 */
      if (!sessB || !sessB.uid) return json({ ok: false, needLogin: true, error: '请先登录后再保存头像' });
      if (url2 && !/^(?:https?:\/\/|\/(?!\/))/i.test(url2)) return json({ error: '头像地址不合法' }, 400);
      const uid2 = String(sessB.uid).slice(0, 64);
      if (D1 && url2) {
        try {
          if (uid2) { await D1.prepare('UPDATE users SET avatar = ? WHERE uid = ?').bind(url2, uid2).run(); }
          else { await D1.prepare('INSERT INTO users (uid, nick, avatar, count, exp_override, exp_bonus, verified, banned) VALUES (?, ?, ?, 0, -1, 0, 0, 0) ON CONFLICT(uid) DO UPDATE SET avatar = excluded.avatar').bind('n:' + nick, nick, url2).run(); }
          return json({ ok: true });
        } catch (e) { console.error('bindava-d1:', e); }
      }
      if (env.BLOG_KV && url2) {
        try {
          await env.BLOG_KV.put('avatar:' + nick, url2);
          if (uid2) { const ukey = 'users:' + uid2; const old = JSON.parse((await env.BLOG_KV.get(ukey)) || '{}'); await env.BLOG_KV.put(ukey, JSON.stringify(Object.assign(old, { uid: uid2, nick: old.nick || nick, avatar: url2 }))); }
          return json({ ok: true });
        } catch (e) {}
      }
      return json({ ok: false }, 500);
    }

    if (body && body.action === 'setexp') {
      const uid3 = String(body.uid || '').slice(0, 64);
      const exp3 = parseInt(body.exp, 10);
      if (!uid3 || isNaN(exp3) || exp3 < 0) return json({ error: '参数错误' }, 400);
      let sess3 = null;
      try { const tk3 = cookieOf(request, 'blog_auth'); if (tk3) { const s3 = await env.BLOG_KV.get('session:' + tk3); if (s3) sess3 = JSON.parse(s3); } } catch (e) {}
      if (!sess3 || !sess3.verified) return json({ error: '仅作者可操作' }, 403);
      if (D1) {
        try {
          const su = await D1.prepare('SELECT verified FROM users WHERE uid = ?').bind(String(sess3.uid)).first();
          if (!su) return json({ error: '账号不存在或已注销，请重新登录' }, 403);
        } catch (e) {}
        await D1.prepare('UPDATE users SET exp_override = ? WHERE uid = ?').bind(exp3, uid3).run();
        return json({ ok: true });
      }
      return json({ error: 'no db' }, 500);
    }

    const { slug, nickname, content, hp, loadTime, parentId } = body || {};
    if (!slug || !content) return json({ error: '缺少内容' }, 400);
    /* ★ 文章关了评论区就拒绝写入（后台编辑器「开放评论区」开关现在真的生效） */
    if (D1) {
      try {
        const am = await D1.prepare('SELECT meta FROM articles WHERE slug = ?').bind(slug).first();
        if (am && am.meta) { let m = {}; try { m = JSON.parse(am.meta) || {}; } catch (e) {} if (m.comments === false) return json({ error: '本文已关闭评论区' }, 403); }
      } catch (e) { console.error('meta-comments-post:', e); }
    }
    if (hp && String(hp).trim() !== '') return json({ error: 'spam' }, 400);
    /* ★ 2026-10-30 安全修复：评论限流。
       以前只有「蜜罐 + 页面加载满 1.5 秒」两道，挡不住脚本刷 —— 每次提交都要写 D1，
       还能把评论区刷满。跟弹幕 / 私信用同一套写法：3 秒 1 条 + 每分钟 8 条。 */
    if (env.BLOG_KV) {
      try {
        const ip0 = request.headers.get('CF-Connecting-IP') || 'x';
        const now0 = Date.now();
        const gk = 'cmrl:' + ip0;
        const last = parseInt((await env.BLOG_KV.get(gk)) || '0', 10) || 0;
        if (last && now0 - last < 3000) return json({ error: '评论太快了，歇一下再发' }, 429);
        const mk = 'cmrl:' + ip0 + ':' + Math.floor(now0 / 60000);
        const mn = parseInt((await env.BLOG_KV.get(mk)) || '0', 10) || 0;
        if (mn >= 8) return json({ error: '这一分钟评论太多了，稍后再试' }, 429);
        await env.BLOG_KV.put(gk, String(now0), { expirationTtl: 60 });
        await env.BLOG_KV.put(mk, String(mn + 1), { expirationTtl: 180 });
      } catch (e) { /* 限流失败就放行 */ }
    }
    var elapsed = Date.now() - (parseInt(loadTime, 10) || 0);
    if (elapsed < 1500) return json({ error: '请稍候再提交' }, 400);
    let nick = (nickname || '').trim().slice(0, 20) || '匿名';
    let sess = null;
    try { const tk0 = cookieOf(request, 'blog_auth'); if (tk0) { const s0 = await env.BLOG_KV.get('session:' + tk0); if (s0) sess = JSON.parse(s0); } } catch (e) {}
    if (sess && sess.uid && D1) {
      try {
        const pu = await D1.prepare('SELECT nick, banned FROM users WHERE uid = ?').bind(String(sess.uid)).first();
        if (pu) {
          if (pu.banned) return json({ error: '账号已被封禁，无法发表评论' }, 403);
          if (pu.nick) nick = String(pu.nick).slice(0, 20);
        } else {
          /* ★ 2026-11-09：session 还在但 users 行没了（账号被硬删除）→ 不能再落库，
             以前这里会走下面的 INSERT 把账号“复活”成一个只有昵称的空行。 */
          return json({ error: '账号不存在或已注销，请重新登录' }, 403);
        }
      } catch (e) {}
    }
    if (D1 && !(sess && sess.uid)) {
      try {
        const nu = await D1.prepare('SELECT banned FROM users WHERE uid = ?').bind('n:' + nick).first();
        if (nu && nu.banned) return json({ error: '该昵称已被封禁，无法发表评论' }, 403);
      } catch (e) {}
    }
    const rawText = String(content).trim();
    if (!rawText) return json({ error: '内容为空' }, 400);

    /* ★ 敏感词门禁：命中先返回 needAck，前端弹「三思而行」；
       用户确认后带 ack=1 重发，这里才写 modlog + 通报站长。 */
    const modHit = await modScan(env, rawText);
    if (modHit.hits.length) {
      if (String(body.ack || '') !== '1') {
        return json({ ok: false, needAck: true, hits: modHit.hits, error: MOD_ACK_MSG });
      }
      await modReport(env, {
        kind: 'comment',
        slug: String(slug || ''),
        uid: (sess && sess.uid) || '',
        nick: nick,
        hits: modHit.hits,
        text: rawText,
        request: request
      });
    }
    let text = rawText, kvKey = '';
    const NOTION_MAX = 1900;
    if (env.BLOG_KV && rawText.length > NOTION_MAX) {
      kvKey = (crypto.randomUUID ? crypto.randomUUID() : ('c' + Date.now() + Math.random().toString(36).slice(2)));
      await env.BLOG_KV.put(kvKey, rawText);
      text = '@kv:' + kvKey;
    }

    /* 楼层：D1（列名加引号）+ Notion 兜底 */
    let floor = '';
    try {
      if (D1) {
        if (!parentId) {
          const m = await D1.prepare('SELECT MAX(CAST("floor" AS INTEGER)) AS m FROM comments WHERE slug = ? AND "floor" NOT LIKE \'%-%\' ').bind(slug).first();
          floor = String(((m && m.m) || 0) + 1);
        } else {
          const p = await D1.prepare('SELECT "floor" FROM comments WHERE id = ? AND slug = ?').bind(String(parentId), slug).first();
          const pf = p ? p.floor : '';
          if (pf) {
            const mc = await D1.prepare('SELECT MAX(CAST(REPLACE("floor", ? || \'-\', \'\') AS INTEGER)) AS m FROM comments WHERE slug = ? AND "floor" LIKE ?').bind(pf, slug, pf + '-%').first();
            floor = pf + '-' + (((mc && mc.m) || 0) + 1);
          }
        }
      }
    } catch (e) { console.error('floor-d1:', e); }
    if (!floor && TOKEN && DB) {
      try {
        const allQ = await fetch('https://api.notion.com/v1/databases/' + DB + '/query', { method: 'POST', headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' }, body: JSON.stringify({ filter: { property: 'PostSlug', rich_text: { equals: slug } }, page_size: 100 }) });
        const allD = await allQ.json();
        const allCs = allD.results || [];
        if (!parentId) {
          let maxTop = 0;
          allCs.forEach(function (it) { const f = it.properties && it.properties.Floor && it.properties.Floor.rich_text && it.properties.Floor.rich_text[0] ? it.properties.Floor.rich_text[0].plain_text : ''; if (f && /^\d+$/.test(f)) { const n = parseInt(f, 10); if (n > maxTop) maxTop = n; } });
          floor = String(maxTop + 1);
        } else {
          let parentFloor = '';
          allCs.forEach(function (it) { if (it.id === parentId) parentFloor = (it.properties && it.properties.Floor && it.properties.Floor.rich_text && it.properties.Floor.rich_text[0]) ? it.properties.Floor.rich_text[0].plain_text : ''; });
          let maxChild = 0;
          allCs.forEach(function (it) { const p2 = it.properties && it.properties.ParentId && it.properties.ParentId.rich_text && it.properties.ParentId.rich_text[0] ? it.properties.ParentId.rich_text[0].plain_text : ''; if (p2 === parentId) { const f2 = it.properties && it.properties.Floor && it.properties.Floor.rich_text && it.properties.Floor.rich_text[0] ? it.properties.Floor.rich_text[0].plain_text : ''; const parts = f2.split('-'); const last = parseInt(parts[parts.length - 1], 10); if (!isNaN(last) && last > maxChild) maxChild = last; } });
          floor = parentFloor ? (parentFloor + '-' + (maxChild + 1)) : '';
        }
      } catch (e) { console.error('floor-notion:', e); }
    }

    const ip = request.headers.get('CF-Connecting-IP') || '';
    const cc = (request.headers.get('CF-IPCountry') || '').toUpperCase();
    let location = '';
    if (cc === 'HK') location = '中国香港';
    else if (cc === 'MO') location = '中国澳门';
    else if (cc === 'TW') location = '中国台湾';
    else if (cc === 'CN') location = (await cnRegion(env, ip)) || '中国';
    else location = COUNTRY[cc] || '';

    const create = await fetch('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
      body: JSON.stringify({ parent: { database_id: DB }, properties: { 'Content': { title: [{ text: { content: text } }] }, 'PostSlug': { rich_text: [{ text: { content: String(slug).slice(0, 100) } }] }, 'Nickname': { rich_text: [{ text: { content: nick } }] }, 'Location': { rich_text: [{ text: { content: String(location).slice(0, 30) } }] }, 'ParentId': { rich_text: [{ text: { content: String(parentId || '').slice(0, 100) } }] }, 'Floor': { rich_text: [{ text: { content: String(floor).slice(0, 50) } }] } } })
    });
    if (!create.ok) return json({ error: '评论写入失败' }, 500);
    const created = await create.json();
    let uid = '';
    const isAuthor = !!(sess && sess.verified);
    if (sess && sess.uid) {
      uid = String(sess.uid);              /* 登录了 → 用账号 uid */
    } else if (nick && nick !== '匿名') {
      uid = 'n:' + nick;                   /* 没登录 → 用昵称做临时身份 */
    } else {
      uid = '';
    }

    /* D1 写入：users 和 comments 分开 try，任何错误都打印 */
    const dbInfo = { floor: floor, hasD1: !!D1, userOk: false, commentOk: false };
    if (D1 && floor) {
      if (uid) {
        try {
          const old = await D1.prepare('SELECT * FROM users WHERE uid = ?').bind(uid).first();
          if (old) {
            await D1.prepare('UPDATE users SET nick = ?, avatar = ?, verified = ?, count = count + 1, first_login = ? WHERE uid = ?')
              .bind(old.nick || nick, old.avatar || '', isAuthor ? 1 : (old.verified || 0), old.first_login || Date.now(), uid).run();
          } else {
            await D1.prepare('INSERT INTO users (uid, nick, avatar, verified, count, first_login) VALUES (?, ?, ?, ?, 1, ?)')
              .bind(uid, nick, '', isAuthor ? 1 : 0, Date.now()).run();
          }
          dbInfo.userOk = true;
        } catch (e) { console.error('user-d1:', e); }
      } else { dbInfo.userOk = true; }
      try {
        await D1.prepare('INSERT INTO comments (slug, floor, id, parent_id, uid, nickname, content, location, date, likes, dislikes, pinned, reply) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)')
          .bind(slug, String(floor), created.id, String(parentId || ''), uid, nick, rawText, location, new Date().toISOString(), '').run();
        dbInfo.commentOk = true;
      } catch (e) { console.error('comment-d1-insert:', e); }
    }
    return json({ ok: true, debug: dbInfo });
  }
  return json({ error: 'method not allowed' }, 405);
}
