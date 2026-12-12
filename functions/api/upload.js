/* ===== functions/api/upload.js —— 上传到 GitHub 仓库 ===== */
export async function onRequest(context) {
  const { env, request } = context;
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const owner = env.GH_OWNER;
  const repo  = env.GH_REPO;
  const token = env.GH_TOKEN;
  if (!owner || !repo || !token) return json({ error: 'GitHub 配置缺失' }, 500);

  /* ===== ★ 登录态 ===== */
  let sess = null;
  try {
    const ck = request.headers.get('Cookie') || '';
    const m = ck.split(';').map(function (x) { return x.trim(); })
               .find(function (x) { return x.indexOf('blog_auth=') === 0; });
    if (m) {
      const raw = await env.BLOG_KV.get('session:' + decodeURIComponent(m.slice('blog_auth='.length)));
      if (raw) sess = JSON.parse(raw);
    }
  } catch (e) {}

  const isGuest = !(sess && sess.uid);
  const ip = request.headers.get('CF-Connecting-IP') || 'x';

  /* ===== ★ 限流（三档）：已认证 300 次/小时，普通登录 20 次/小时，未登录 3 次/小时 ===== */
  const bucket = Math.floor(Date.now() / 3600000);
  const rk = isGuest ? ('up:ip:' + ip + ':' + bucket) : ('up:' + sess.uid + ':' + bucket);
  try {
    const n = parseInt((await env.BLOG_KV.get(rk)) || '0', 10) || 0;

    /* 是否「已认证」：session 里的 verified 只是登录那一刻的快照；
       ★ 后台「设为已认证（蓝勾）」只改 D1，不会回头刷新已经签发的 session，
         所以普通登录用户要用 D1 再确认一次 —— 但只在已经用掉 20 次之后才查，
         免得每次上传都多打一次数据库。 */
    let verified = !!(sess && sess.verified);
    let LIMIT = isGuest ? 3 : (verified ? 300 : 20);
    if (!isGuest && !verified && n >= 20) {
      try {
        const row = await env.DB.prepare('SELECT verified FROM users WHERE uid = ?').bind(String(sess.uid)).first();
        if (row && row.verified) { verified = true; LIMIT = 300; }
      } catch (e) { /* 查不到 / 没绑定 DB：按普通登录处理 */ }
    }

    if (n >= LIMIT) {
      /* 限流按「整点小时」分桶（rk 里的 bucket 就是 UTC 小时序号），到下一个整点自动换 key、额度恢复。
         以前只说「稍后再试」，用户不知道是等 1 分钟还是 59 分钟；现在把恢复时间一起说清楚。 */
      const waitMin = Math.max(1, Math.ceil((3600000 - (Date.now() % 3600000)) / 60000));
      const tip = isGuest ? '上传太频繁，请登录后继续' : '上传太频繁，请稍后再试';
      const who = isGuest ? '未登录' : (verified ? '已认证用户' : '登录用户');
      return json({ error: tip + '（' + who + '每小时 ' + LIMIT + ' 次，约 ' + waitMin + ' 分钟后恢复）' }, 429);
    }
    await env.BLOG_KV.put(rk, String(n + 1), { expirationTtl: 7200 });
  } catch (e) {}

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!file) return json({ error: '没有文件' }, 400);

    /* ★ 可选：form 里带 repo=sports 时传到独立媒体仓库（运动会这类专题）。
       不传就还是主仓库，老调用方（发帖页 / 评论区 / 后台 / 主页）行为完全不变。
       仓库本身由 /api/gh/@sports 和 /api/media?repo=sports 负责读。 */
    const wantRepo = String(form.get('repo') || '').toLowerCase();
    const useSports = wantRepo === 'sports' && !!env.GH_REPO_SPORTS;
    const repoName = useSports ? env.GH_REPO_SPORTS : repo;
    const alias = useSports ? '@sports/' : '';

    /* ===== ★ 大小上限 8MB ===== */
    const MAX = 8 * 1024 * 1024;
    if (file.size > MAX) {
      return json({ error: '文件太大（上限 8MB），请先压缩' }, 413);
    }

    /* ===== 扩展名（从文件名，或 MIME 推断） ===== */
    let ext = (file.name || '').split('.').pop() || '';
    ext = ext.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!ext) {
      const m = {
        'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp',
        'image/svg+xml':'svg','image/avif':'avif',
        'video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov',
        'audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/mp4':'m4a',
        'audio/x-m4a':'m4a','audio/aac':'aac','audio/ogg':'ogg',
        'application/pdf':'pdf','text/csv':'csv'
      };
      ext = m[file.type] || '';
    }

    /* ===== ★ 白名单 =====
       ★ 2026-10-30 安全修复：**不再允许上传 svg**。
         原因：svg 是唯一能内嵌 <script> 的「图片」。文件落在 GitHub 公开仓库，
         经 /api/gh 以 image/svg+xml 同源直出；CSP 目前还是 Report-Only，
         于是「匿名传一个带 onload 的 svg → 把 /api/gh/xxx.svg 发给站长 →
         同源执行脚本 → 读走 localStorage 里的 admin_token」这条链是通的。
         站内所有 svg（level 图标 / favicon）都是仓库里的静态资源，不走上传，
         所以禁掉不影响任何现有功能。想恢复必须同时满足：上传要鉴权 + 代理层强制 sandbox。 */
    const GUEST_ALLOW = [
      'jpg','jpeg','png','gif','webp','avif','bmp',
      'mp3','wav','m4a','aac','ogg','opus','webm'
    ];
    const USER_ALLOW = GUEST_ALLOW.concat([
      'mp4','mov','m4v','flac',
      'pdf','csv','tsv','xlsx','xls','ods','txt','md','json',
      /* ★ 2026-11-09：私信「文件」需要能发常见文档 / 压缩包（仍然不放行 html / svg / exe） */
      'doc','docx','ppt','pptx','zip','rar','7z'
    ]);

    const allow = isGuest ? GUEST_ALLOW : USER_ALLOW;
    if (!ext || allow.indexOf(ext) < 0) {
      if (isGuest) return json({ error: '未登录只能上传图片和音频，登录后可上传文档' }, 403);
      return json({ error: '不支持的文件类型：' + (ext ? '.' + ext : '(无法识别)') }, 400);
    }

    /* ===== 唯一文件名 + 可读后缀 ===== */
    var base = String(file.name || '').replace(/\.[^.]*$/, '');
    var safe = base
      .replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]+/g, '-')   /* 只留汉字 / 字母 / 数字 / _ - */
      .replace(/^-+|-+$/g, '')
      .slice(0, 30);
    const key = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)
              + (safe ? ('_' + safe) : '') + '.' + ext;

    /* ===== 转 base64 ===== */
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);

    /* ★ 2026-11-11 安全整改：文件头（魔数）校验。
       扩展名和 MIME 全是**客户端说了算** —— 把 index.html 改名成 a.png 就能绕过上面那张白名单。
       代理层（/api/gh）虽然已经有 nosniff、svg 也进了沙箱，但这里该补的一层还是得补：
       判据从「文件名」换成「文件里真正是什么」，成本只有读前几百字节。 */
    const sniff = sniffProblem(bytes, ext);
    if (sniff) return json({ error: sniff }, 400);

    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    const b64 = btoa(binary);

    /* ===== 写入 GitHub ===== */
    const res = await fetch(`https://api.github.com/repos/${owner}/${repoName}/contents/${key}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': owner,
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: JSON.stringify({ message: 'upload media', content: b64 })
    });
    if (!res.ok) {
      const t = await res.text();
      return json({ error: '上传失败: ' + t.slice(0, 200) }, 500);
    }

    /* ★ 媒体 URL 前缀：默认走本站自建代理 /api/gh/（见 functions/api/gh/[[path]].js）。
       为什么不用 jsDelivr 了 —— 它有两条硬限制（官方 README）：
         · 单文件 > 20MB → 403
         · 仓库 > 150MB  → 不再服务**新文件**（老文件靠缓存还能访问）
       本站媒体仓库当时 378.6MB，于是「上传成功、接口 200，但图出不来」。
       ★ 换源只改环境变量 MEDIA_BASE，代码不用动：
           退回 jsDelivr → https://cdn.jsdelivr.net/gh/<owner>/<repo>@main
           以后上 R2     → https://media.zhaosotsu.com
       ★ 本地 wrangler 调试时也给 .dev.vars 配上 MEDIA_BASE=https://zhaosotsu.com，
         否则插进正文的 URL 会被写死成 localhost。 */
    const MEDIA_BASE = String(env.MEDIA_BASE || (new URL(request.url).origin + '/api/gh')).replace(/\/+$/, '');
    /* alias 非空时 URL 形如 /api/gh/@sports/<文件> —— 由 gh 代理切到 GH_REPO_SPORTS */
    const url = MEDIA_BASE + '/' + alias + encodeURIComponent(key);

    /* ===== ★ 短链（2026-10-30）：/m/<6位>.<ext> → 302 到上面的 url =====
       · **只给图片发短码**：音频卡片要靠「同名 .lrc / .jpg」找歌词封面（article-audio.js
         的 siblingsOf 直接替换扩展名），视频/音频卡片还要拿文件名当标题 ——
         短码会把这些全打坏，所以 mp3/mp4 继续用长链。
       · 只给**新上传**的资源发短码；老文章里的长 URL 保持原样（老链接不失效）
       · KV 没绑 / 写失败就退回长链 —— 短链是锦上添花，绝不能把上传搞失败
       · 必须带扩展名：浏览器兜底 MIME、文章页按后缀识别媒体类型都看后缀
       · 短链路由见 functions/m/[code].js */
    const SHORT_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp'];
    let short = '';
    if (SHORT_EXT.indexOf(ext) >= 0) {
      try {
        const code = await makeShort(env, url);
        if (code) short = shortBase(env, request) + '/' + code + '.' + ext;
      } catch (e) { short = ''; }
    }

    return json({ ok: true, url: short || url, full: url, short: short, ext, size: file.size });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

/* ===== 文件头（魔数）识别 =====
   ★ 2026-11-11 新增。返回一个粗类型字符串，认不出来就返回 ''。
   只读前 16 字节，8MB 的文件也几乎不花时间。 */
const IMG_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp'];
const MEDIA_EXT = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'webm', 'mp4', 'mov', 'm4v', 'flac'];
const ARCHIVE_EXT = ['zip', 'rar', '7z', 'docx', 'xlsx', 'pptx', 'ods', 'doc', 'xls', 'ppt'];
/* ★ 纯文本类：它们会被代理层按 text/plain / application/json 直出（带 nosniff），
   浏览器不会当网页执行，所以**不做**「看起来像 HTML 就拒」——
   不然一篇开头写 `<div>` 的 markdown 笔记、或贴了 HTML 片段的 .txt 会被误杀。 */
const TEXT_EXT = ['txt', 'md', 'csv', 'tsv', 'json'];

function magicOf(bytes) {
  const at = function (i) { return bytes[i] || 0; };
  const str = function (i, n) {
    let s = '';
    for (let k = 0; k < n; k++) s += String.fromCharCode(at(i + k));
    return s;
  };
  if (at(0) === 0x89 && str(1, 3) === 'PNG') return 'png';
  if (at(0) === 0xFF && at(1) === 0xD8 && at(2) === 0xFF) return 'jpg';
  if (str(0, 4) === 'GIF8') return 'gif';
  if (str(0, 4) === 'RIFF' && str(8, 4) === 'WEBP') return 'webp';
  if (str(0, 4) === 'RIFF' && str(8, 4) === 'WAVE') return 'wav';
  if (str(0, 2) === 'BM') return 'bmp';
  /* mp4 / m4a / mov / m4v / avif 都是 ISO BMFF，第 4-8 字节是 ftyp */
  if (str(4, 4) === 'ftyp') return 'mp4';
  if (str(0, 4) === 'OggS') return 'ogg';          /* ogg / opus */
  if (str(0, 4) === 'fLaC') return 'flac';
  if (str(0, 3) === 'ID3') return 'mp3';           /* ★ ID3 是 3 字节，别按 4 字节比 */
  if (at(0) === 0xFF && (at(1) & 0xE0) === 0xE0) return 'mp3';   /* MPEG 帧同步 / AAC ADTS */
  if (at(0) === 0x1A && at(1) === 0x45 && at(2) === 0xDF && at(3) === 0xA3) return 'webm';
  if (str(0, 4) === '%PDF') return 'pdf';
  if (str(0, 2) === 'PK') return 'zip';            /* zip / docx / xlsx / pptx / ods */
  if (at(0) === 0xD0 && at(1) === 0xCF && at(2) === 0x11 && at(3) === 0xE0) return 'cfb';  /* doc/xls/ppt */
  return '';
}

/* 返回 null = 放行；返回字符串 = 给用户看的原因。
   ★ 判据故意宽松一档（图片只要「像任意一种图片」就过）：
     手机上把 .png 存成 .jpg、画板导出的名字和真实格式不一致都很常见，
     按「扩展名必须等于魔数」会误伤正常上传。这里只拦「根本不是那类文件」的。 */
function sniffProblem(bytes, ext) {
  /* 纯文本类直接放行（理由见 TEXT_EXT 那里的注释） */
  if (TEXT_EXT.indexOf(ext) >= 0) return null;

  /* ① 先挡「文本 / HTML / 脚本」伪装成二进制：不管扩展名是什么，命中就拒。
        这一条就是审计里担心的「上传 .svg/.html 再同源打开 = 存储型 XSS」的直接防线。 */
  let head = '';
  for (let i = 0; i < Math.min(bytes.length, 512); i++) head += String.fromCharCode(bytes[i]);
  if (/^\s*<(?:!doctype|html|head|body|script|iframe|svg|\?xml|meta|link)/i.test(head)) {
    return '文件内容看起来是网页或脚本，已拒绝';
  }

  const kind = magicOf(bytes);
  if (IMG_EXT.indexOf(ext) >= 0) {
    /* avif 也走 ftyp → 'mp4'，所以 mp4 一并放行 */
    if (['png', 'jpg', 'gif', 'webp', 'bmp', 'mp4'].indexOf(kind) < 0) {
      return '这不是有效的图片文件（扩展名和内容对不上）';
    }
    return null;
  }
  if (MEDIA_EXT.indexOf(ext) >= 0) {
    if (['mp3', 'wav', 'ogg', 'flac', 'webm', 'mp4'].indexOf(kind) < 0) {
      return '这不是有效的音视频文件（扩展名和内容对不上）';
    }
    return null;
  }
  if (ext === 'pdf') {
    return kind === 'pdf' ? null : '这不是有效的 PDF 文件';
  }
  if (ARCHIVE_EXT.indexOf(ext) >= 0) {
    return (kind === 'zip' || kind === 'cfb') ? null : '这不是有效的压缩包或 Office 文档';
  }
  /* 纯文本类（txt/md/csv/tsv/json）没有魔数，上面已经挡掉 HTML，这里放行 */
  return null;
}

/* ===== 短链工具（/api/upload → functions/m/[code].js） =====
   KV key `m:<6位小写 base36>`，value = 完整目标 URL（跟 /m 路由里的读取口径一致）。
   ★ 为什么不把「仓库 + 路径」拆开存：以后换 MEDIA_BASE（R2 / 别的域名）时，
     老短链仍然指向当时那个能访问的地址，不会集体 404。 */
const CODE_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

function randCode(n) {
  let s = '';
  const buf = new Uint8Array(n);
  crypto.getRandomValues(buf);
  for (let i = 0; i < n; i++) s += CODE_CHARS[buf[i] % CODE_CHARS.length];
  return s;
}

/* 短链基址：SHORT_BASE 优先；否则用 MEDIA_BASE 的站点 + /m
   （本地调试把 MEDIA_BASE 配成线上域名时，短链也跟着指向线上，不会写死 localhost） */
function shortBase(env, request) {
  const raw = env.SHORT_BASE
    || (function () {
      try { return new URL(env.MEDIA_BASE || request.url, request.url).origin + '/m'; }
      catch (e) { return new URL(request.url).origin + '/m'; }
    })();
  return String(raw).replace(/\/+$/, '');
}

async function makeShort(env, url) {
  const kv = env.BLOG_KV;
  if (!kv || !url) return '';
  for (let i = 0; i < 5; i++) {
    const code = randCode(6);
    try {
      if (await kv.get('m:' + code)) continue;      /* 撞码就换一个 */
      await kv.put('m:' + code, String(url));
      return code;
    } catch (e) { return ''; }                       /* KV 写不进去 → 退回长链 */
  }
  return '';
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
