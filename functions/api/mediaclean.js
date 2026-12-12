// functions/api/mediaclean.js —— 媒体库「引用体检」（★ 只读，不删任何文件）
//
// 为什么需要它：媒体仓库体积已经撞上 jsDelivr 的上限（单文件 20MB / 仓库 150MB，
// 详见 functions/api/gh/[[path]].js 顶部）。要清文件，先得知道「哪些文件站内已经没人引用」。
//
// 用法：/api/mediaclean?pass=<ADMIN_PASS>
//   &days=7      最近 N 天上传的先不算孤儿（默认 7）
//                —— 文件名首段就是 upload.js 写的时间戳，刚传完还没写进正文的不会被误判
//   &show=used   连「仍被引用」的清单一起返回（默认只给 orphan）
//   &kvhist=1    额外扫 KV 历史版本（hist:*，默认最多 300 个，可用 &kvlimit= 调）
//                ★ 默认不扫：hist key 多，每个都要 get，容易撞 Workers 的 subrequest 限额
//
// ★ 它只能看见「站内引用」。别人贴到站外的链接、搜索引擎缓存、分享卡片查不到，
//   所以这份报告是「体检」不是「判决」—— 删之前请自己再看一眼清单。
function json(d, s) {
  return new Response(JSON.stringify(d), {
    status: s || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

/* 从 HTML / 文本里抠出「像媒体文件名」的 token：
   · 字符类里含 %，所以 percent 编码的汉字文件名（%E4%B8%AD…）也能抓到
   · 不含 / 和 ?，所以 token 天然就是最后一段（basename），不用再切
   ★ 这是 /g 正则，重复使用前必须把 lastIndex 归零，
     否则第二次调用会从上次停下的位置继续 → 静默漏掉前面的内容。 */
const FILE_RE = /[A-Za-z0-9_%\-.\u4e00-\u9fa5]{1,160}\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg|mp4|mov|m4v|ogv|webm|mp3|wav|m4a|aac|ogg|opus|flac|pdf|csv|tsv|xlsx?|ods|docx?|pptx?|txt|md|json|zip)/gi;

function mb(n) { return Math.round((n / 1048576) * 100) / 100; }

/* 文件名首段 = upload.js 写的时间戳（Date.now().toString(36)），
   跟 media.js 的 stamp() 同一套算法 */
function uploadedAt(name) {
  var n = parseInt(String(name).split('_')[0], 36);
  return isNaN(n) ? 0 : n;
}

/* 媒体短链（/m/<code>.<ext>）：FILE_RE 只会抓到「短码.jpg」这种并不存在的文件名，
   真正的图片会被误判成孤儿。所以 collect 时先把短码记下来，扫完再统一展开成真实文件名。 */
const SHORT_RE = /\/m\/([a-z0-9]{3,16})(?:\.[a-z0-9]{1,8})?/gi;

/* 把一段文本里的文件名收进 refs（raw = 原样，dec = 解码后的），返回字符数 */
function collect(text, refs) {
  if (!text) return 0;
  var s = String(text);
  FILE_RE.lastIndex = 0;
  var m, n = 0;
  while ((m = FILE_RE.exec(s)) !== null) {
    n++;
    refs.raw.add(m[0]);
    try { refs.dec.add(decodeURIComponent(m[0])); } catch (e) { refs.dec.add(m[0]); }
  }
  if (refs.short) {
    SHORT_RE.lastIndex = 0;
    while ((m = SHORT_RE.exec(s)) !== null) refs.short.add(m[1].toLowerCase());
  }
  return s.length;
}

function typeOf(n) {
  var e = String(n).split('.').pop().toLowerCase();
  if (/^(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/.test(e)) return 'image';
  if (/^(mp4|mov|m4v|ogv|webm)$/.test(e)) return 'video';
  if (/^(mp3|wav|m4a|aac|ogg|opus|flac)$/.test(e)) return 'audio';
  if (/^(pdf|csv|tsv|xlsx?|ods|docx?|pptx?|txt|md|json|zip)$/.test(e)) return 'doc';
  return 'other';
}

export async function onRequest(context) {
  const { env, request } = context;

  let pass = '', q = null;
  try {
    q = new URL(request.url).searchParams;
    /* ★ 2026-10-30：优先读 `X-Admin-Pass` 头（不进 URL / 日志 / 浏览器历史），
       其次才是 ?pass= 和 POST body（老用法继续可用）。 */
    pass = request.headers.get('X-Admin-Pass') || q.get('pass') || '';
    if (!pass && request.method === 'POST') {
      const b = await request.json().catch(function () { return {}; });
      pass = (b && b.pass) || '';
    }
  } catch (e) {}

  if (!env.ADMIN_PASS) return json({ error: '未配置 ADMIN_PASS' }, 500);
  if (pass !== env.ADMIN_PASS) return json({ error: '未授权' }, 401);

  const owner = env.GH_OWNER, repo = env.GH_REPO, token = env.GH_TOKEN;
  if (!owner || !repo || !token) return json({ error: 'GitHub 配置缺失' }, 500);

  /* ★ 这里不能用 `parseInt(x) || 默认` —— 那样 `&days=0` 会被吞成 7。
     0 是有意义的：0 = 关掉「最近上传」保护 / 不扫历史版本。 */
  const daysRaw   = q ? q.get('days') : null;
  const kvlimRaw  = q ? q.get('kvlimit') : null;
  const days      = (daysRaw === null || daysRaw === '') ? 7 : Math.max(0, parseInt(daysRaw, 10) || 0);
  const histLimit = Math.min(1000, (kvlimRaw === null || kvlimRaw === '') ? 300 : Math.max(0, parseInt(kvlimRaw, 10) || 0));
  const showUsed  = !!(q && q.get('show') === 'used');
  const withHist  = !!(q && q.get('kvhist') === '1');

  /* ---------- 1) 媒体清单（跟 media.js 同一套 Git Trees 调用） ---------- */
  let tree;
  try {
    const r = await fetch(
      'https://api.github.com/repos/' + owner + '/' + repo + '/git/trees/main?recursive=1',
      { headers: {
          'Authorization': 'Bearer ' + token,
          'User-Agent': owner,
          'X-GitHub-Api-Version': '2022-11-28'
      } }
    );
    if (!r.ok) return json({ error: 'GitHub 请求失败 ' + r.status }, 502);
    tree = await r.json();
  } catch (e) {
    return json({ error: '拉媒体清单失败：' + ((e && e.message) || e) }, 502);
  }
  const blobs = ((tree && tree.tree) || []).filter(function (f) { return f.type === 'blob'; });

  /* ---------- 2) 收集引用 ---------- */
  const refs = { raw: new Set(), dec: new Set(), short: new Set() };
  const scanned = {};
  let d1Chars = 0;
  const DB = env.DB;

  async function scanSql(sql, label, fields) {
    if (!DB) { scanned[label] = '无 DB 绑定，跳过'; return; }
    try {
      const r = await DB.prepare(sql).all();
      const rows = (r && r.results) || [];
      const list = Array.isArray(fields) ? fields : [fields];
      let chars = 0;
      rows.forEach(function (row) {
        list.forEach(function (f) { if (row[f]) chars += collect(row[f], refs); });
      });
      scanned[label] = rows.length + ' 行 / ' + chars + ' 字符';
      d1Chars += chars;
    } catch (e) {
      scanned[label] = '失败：' + ((e && e.message) || e);
    }
  }

  await scanSql('SELECT content FROM articles',      'articles.content',    'content');
  await scanSql('SELECT meta FROM articles',         'articles.meta',       'meta');
  await scanSql('SELECT content FROM comments',      'comments.content',    'content');
  await scanSql('SELECT content FROM messages',      'messages.content',    'content');
  await scanSql('SELECT avatar, bg, bio FROM users', 'users.avatar/bg/bio', ['avatar', 'bg', 'bio']);

  if (env.BLOG_KV) {
    const keys = ['site_settings', 'users_cache'];
    for (const k of keys) {
      try {
        const v = await env.BLOG_KV.get(k);
        scanned['KV ' + k] = v ? (collect(v, refs) + ' 字符') : '（空）';
      } catch (e) { scanned['KV ' + k] = '失败：' + ((e && e.message) || e); }
    }
  }

  /* D1 里没正文的文章：正文可能只在 KV(<slug>) 或 Notion blocks 里，按需补扫 KV 那一份 */
  let noContent = [];
  if (DB) {
    try {
      const r = await DB.prepare("SELECT slug FROM articles WHERE content IS NULL OR TRIM(content) = ''").all();
      noContent = ((r && r.results) || []).map(function (x) { return x.slug; }).filter(Boolean);
    } catch (e) {}
  }
  if (env.BLOG_KV && noContent.length && noContent.length <= 50) {
    let chars = 0;
    for (const slug of noContent) {
      try { const v = await env.BLOG_KV.get(slug); if (v) chars += collect(v, refs); } catch (e) {}
    }
    scanned['KV 正文补齐'] = noContent.length + ' 篇 / ' + chars + ' 字符';
  }

  if (withHist && env.BLOG_KV) {
    let cur = null, n = 0, chars = 0;
    try {
      do {
        const r = await env.BLOG_KV.list({ prefix: 'hist:', limit: 200, cursor: cur });
        for (const k of r.keys) {
          if (n >= histLimit) break;
          n++;
          const v = await env.BLOG_KV.get(k.name);
          if (v) chars += collect(v, refs);
        }
        cur = r.list_complete ? null : r.cursor;
      } while (cur && n < histLimit);
      scanned['KV hist:*'] = n + ' 个 / ' + chars + ' 字符';
    } catch (e) {
      scanned['KV hist:*'] = '失败：' + ((e && e.message) || e);
    }
  } else {
    scanned['KV hist:*'] = '未扫描（要扫就加 &kvhist=1；只出现在历史版本里的图可能被列进 orphan）';
  }

  /* ---------- 2.5) 展开短链 /m/<code> ----------
     正文里写短链时，FILE_RE 只抓到「a1b2c3.jpg」这种不存在的文件名，
     不展开就会把真实图片全判成孤儿（只是报告错，不会删文件，但报告就废了）。
     ★ 每个短码都要 KV get 一次，超过 300 个只展开前 300 个，避免撞 Workers 的 subrequest 限额。 */
  if (env.BLOG_KV && refs.short.size) {
    const codes = Array.from(refs.short).slice(0, 300);
    let ok = 0;
    for (const c of codes) {
      try {
        const v = await env.BLOG_KV.get('m:' + c);
        if (!v) continue;
        let t = v;
        if (String(t).charAt(0) === '{') {
          try { const j = JSON.parse(t); if (j && typeof j === 'object') t = j.u || j.url || ''; } catch (e) {}
        }
        const name = String(t || '').split('?')[0].split('#')[0].split('/').pop();
        if (!name) continue;
        refs.raw.add(name);
        try { refs.dec.add(decodeURIComponent(name)); } catch (e) { refs.dec.add(name); }
        ok++;
      } catch (e) {}
    }
    scanned['短链 /m/'] = codes.length + ' 个（展开 ' + ok + ' 个）'
      + (refs.short.size > codes.length ? '；超过 300 个只展开前 300 个' : '');
  }

  /* ---------- 3) 比对 ---------- */
  const now = Date.now();
  const used = [], recent = [], orphan = [];
  let totalBytes = 0;

  blobs.forEach(function (f) {
    const path = String(f.path || '');
    const name = path.split('/').pop();
    const size = f.size || 0;
    totalBytes += size;

    /* 按「文件名」比对，不按完整 URL —— 同一个文件可能写成
       jsDelivr / raw / /api/gh 三种 URL 形式，甚至被 percent 编码 */
    let hit = refs.dec.has(name) || refs.raw.has(name);
    if (!hit) { try { hit = refs.dec.has(decodeURIComponent(name)); } catch (e) {} }
    if (hit) { used.push(name); return; }

    const t = uploadedAt(name);
    if (days > 0 && t && (now - t) < days * 86400000) { recent.push(name); return; }

    orphan.push({
      name: name,
      path: path,
      sizeMB: mb(size),
      uploaded: t ? new Date(t).toISOString().slice(0, 10) : ''
    });
  });

  /* 大的排前面：清体积优先砍视频和大图 */
  orphan.sort(function (a, b) { return b.sizeMB - a.sizeMB; });
  const orphanMB = orphan.reduce(function (s, x) { return s + x.sizeMB; }, 0);

  const byType = {};
  orphan.forEach(function (x) {
    const t = typeOf(x.name);
    const o = byType[t] || (byType[t] = { count: 0, MB: 0 });
    o.count++;
    o.MB = Math.round((o.MB + x.sizeMB) * 100) / 100;
  });

  const notes = [];
  if (tree.truncated) notes.push('★ GitHub 返回 truncated=true，媒体清单不完整，这份报告偏低。');
  if (d1Chars < 500) notes.push('★ D1 扫到的正文几乎为空，报告不可信 —— 先确认 articles / comments 表里真有数据。');
  if (noContent.length > 50) notes.push('★ 有 ' + noContent.length + ' 篇文章在 D1 里没有正文（只存在于 Notion blocks），本次未扫描。');
  notes.push('只覆盖站内引用（D1 + KV 指定的几处）；站外链接 / 搜索引擎缓存查不到。');
  notes.push('孤儿判定按「文件名」比对，所以老文章里写 jsDelivr URL 的图同样算被引用。');
  notes.push('正文里写的是 /m/<短码> 时会先展开成真实文件名再比对（最多展开 300 个，见 scanned 里的「短链 /m/」）。');

  return json({
    ok: true,
    repo: owner + '/' + repo,
    files: { total: blobs.length, totalMB: mb(totalBytes) },
    usedCount: used.length,
    recentCount: recent.length,
    orphan: {
      count: orphan.length,
      totalMB: Math.round(orphanMB * 100) / 100,
      items: orphan.slice(0, 500)
    },
    byType: byType,
    used: showUsed ? used : undefined,
    scanned: scanned,
    notes: notes
  });
}
