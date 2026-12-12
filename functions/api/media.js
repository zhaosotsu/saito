/* ===== functions/api/media.js —— 列出仓库里的全部媒体文件 ===== */
export async function onRequest(context) {
  const { env, request } = context;
  const owner = env.GH_OWNER;
  const repo  = env.GH_REPO;
  const token = env.GH_TOKEN;
  if (!owner || !repo || !token) return json({ error: '配置缺失' }, 500);

  const BRANCH = 'main';                       /* 与 upload.js 写入的分支保持一致 */
  /* ★ 媒体 URL 前缀：跟 upload.js 是同一套 —— 默认本站自建代理 /api/gh/
     （绕开 jsDelivr 的单文件 20MB / 仓库 150MB 限制，见 api/gh/[[path]].js）。
     换源只改环境变量 MEDIA_BASE，代码不用动。 */
  const CDN = String(env.MEDIA_BASE || (new URL(request.url).origin + '/api/gh')).replace(/\/+$/, '') + '/';

  /* ★ 多仓库（2026-10-29）：主媒体仓库 + 可选的运动会仓库。
     /api/media?repo=sports 只列新仓库，?repo=all 合并，不带参数**只列主仓库**。
     为什么不默认合并：图库是一次性 innerHTML 全部格子（坑 8），
     运动会 500 个文件一起塞进去，图库会从「秒开」变成「转半天」。 */
  const repos = [{ key: 'main', repo: repo, alias: '' }];
  if (env.GH_REPO_SPORTS) repos.push({ key: 'sports', repo: env.GH_REPO_SPORTS, alias: '@sports' });
  const want = String(new URL(request.url).searchParams.get('repo') || '').toLowerCase();
  const use = want
    ? (want === 'all' ? repos : repos.filter(function (r) { return r.key === want; }))
    : [repos[0]];
  if (!use.length) {
    return json({ error: '未知仓库：' + want + '（可选 main / sports / all）' }, 400);
  }

  function classify(name) {
    var ext = String(name).split('.').pop().toLowerCase();
    if (/^(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/.test(ext)) return 'image';
    if (/^(mp4|mov|m4v|ogv)$/.test(ext)) return 'video';
    if (ext === 'webm') return 'audio';          /* 你的评论语音是 webm，归音频 */
    if (/^(mp3|wav|m4a|aac|ogg|opus|flac)$/.test(ext)) return 'audio';
    if (/^(pdf|csv|tsv|xlsx|xls|ods|docx?|pptx?|txt|md|json|zip)$/.test(ext)) return 'doc';
    return 'other';
  }
  function lineOf(type, ext, url) {
    if (type === 'image') return 'i: ' + url;
    if (type === 'audio') return 'a: ' + url;
    if (type === 'video') return 'v: ' + url;
    if (ext === 'pdf') return 'pdf: ' + url;
    if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') return 'xlsx: ' + url;
    if (ext === 'csv' || ext === 'tsv') return 'csv: ' + url;
    return '';
  }
  function stamp(name) {
    var n = parseInt(String(name).split('_')[0], 36);
    return isNaN(n) ? 0 : n;
  }

  try {
    /* ★ 改用 Git Trees 接口（原先用 contents 接口）。
       contents 接口对**单个目录**有 1000 个文件的硬上限（GitHub 官方文档：
       "This API has an upper limit of 1,000 files for a directory"），超了不会报错，
       只是静默漏文件 —— 表现就是图库莫名其妙少东西，极难排查。
       git/trees/<branch>?recursive=1 一次返回整棵树的全部 blob（官方上限约 10 万个条目），
       彻底摆脱 1000 这个限制，顺带支持以后把上传按年月分子目录。
       ★ 旧的 per_page / page 参数是被 contents 接口忽略的，不要再加回来。 */
    const items = [];
    let truncated = false;

    for (const rp of use) {
      const r = await fetch(
        'https://api.github.com/repos/' + owner + '/' + rp.repo + '/git/trees/' + BRANCH + '?recursive=1',
        { headers: {
            'Authorization': 'Bearer ' + token,
            'User-Agent': owner,
            'X-GitHub-Api-Version': '2022-11-28'
        } }
      );
      if (!r.ok) return json({ error: 'GitHub 请求失败 ' + r.status + '（' + rp.key + '）' }, r.status);

      const tree = await r.json();
      if (!tree || !Array.isArray(tree.tree)) {
        return json({ error: 'GitHub 返回异常（' + rp.key + '）' }, 500);
      }
      truncated = truncated || !!tree.truncated;

      /* ★ 别名仓库的 URL 必须带 @sports，否则 /api/gh 会去主仓库找同名文件 */
      const base = CDN + (rp.alias ? rp.alias + '/' : '');
      for (const f of tree.tree) {
        if (f.type !== 'blob') continue;                       /* blob = 文件，tree = 目录 */
        const path = String(f.path || '');
        const name = path.split('/').pop();                    /* 子目录里也用文件名展示 / 排序 */
        const ext  = name.split('.').pop().toLowerCase();
        const type = classify(name);
        /* 汉字文件名（upload.js 会保留汉字）要逐段编码，拼出来的 URL 才能直接用 */
        const url  = base + path.split('/').map(function (s) { return encodeURIComponent(s); }).join('/');
        items.push({ name: name, path: path, url: url, ext: ext, type: type,
                     size: f.size || 0, line: lineOf(type, ext, url), repo: rp.key });
      }
    }

    items.sort(function (a, b) { return stamp(b.name) - stamp(a.name); });   /* 新的在前 */

    return json({
      ok: true,
      branch: BRANCH,
      repos: use.map(function (x) { return x.key; }),
      truncated: truncated,          /* true = 仓库文件超出一次能返回的量，列表不完整 */
      files: items.map(function (x) { return x.url; }),   /* 兼容老格式 */
      items: items
    });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
