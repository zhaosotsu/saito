/* ===== functions/api/translate.js —— 翻译（DeepL 优先，Google 兜底，KV 缓存） ===== */

/* DeepL 语言码映射：收到什么都能对上 */
const TL_MAP = {
  zh: 'ZH', 'zh-cn': 'ZH', zhcn: 'ZH', 'zh-hans': 'ZH', hans: 'ZH', cn: 'ZH', 'zh-sg': 'ZH',
  tw: 'ZH-HANT', 'zh-tw': 'ZH-HANT', 'zh-hant': 'ZH-HANT', hant: 'ZH-HANT', hk: 'ZH-HANT',
  en: 'EN', 'en-us': 'EN-US', 'en-gb': 'EN-GB',
  ja: 'JA', jp: 'JA',
  ko: 'KO', fr: 'FR', de: 'DE', es: 'ES', it: 'IT', ru: 'RU', pt: 'PT-BR'
};

/* Google translate 的语言码（兜底用） */
const GL_MAP = {
  ZH: 'zh-CN', 'ZH-HANT': 'zh-TW', EN: 'en', 'EN-US': 'en', 'EN-GB': 'en', JA: 'ja',
  KO: 'ko', FR: 'fr', DE: 'de', ES: 'es', IT: 'it', RU: 'ru', 'PT-BR': 'pt'
};

function json(d, s, extra) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (extra) Object.keys(extra).forEach(k => { headers[k] = extra[k]; });
  return new Response(JSON.stringify(d), { status: s || 200, headers });
}

function hash(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/* ★ 2026-11-11：DeepL 免费版 50 万字/月，用完之后整站翻译直接瘫（前端只看到「超限」）。
   这里加 Google 的公开端点做兜底：一次 POST 翻一整批，段落之间用 @@@ 分隔，回来再按 @@@ 拆开。
   对不齐（段数变了）就整批放弃，宁可保持原文也不要把段落错位到别的标题下面。 */
async function googleTranslate(texts, tl) {
  const target = GL_MAP[tl] || 'zh-CN';
  const SEP = '\n@@@\n';
  const batches = [];
  let cur = [], len = 0;
  for (const t of texts) {
    const s = String(t || '');
    if (cur.length && (cur.length >= 20 || len + s.length > 3500)) { batches.push(cur); cur = []; len = 0; }
    cur.push(s); len += s.length + SEP.length;
  }
  if (cur.length) batches.push(cur);

  const out = [];
  for (const b of batches) {
    const form = new URLSearchParams();
    form.append('client', 'gtx');
    form.append('sl', 'auto');
    form.append('tl', target);
    form.append('dt', 't');
    form.append('q', b.join(SEP));
    const r = await fetch('https://translate.googleapis.com/translate_a/single', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Mozilla/5.0 (compatible; zhaosotsu-wiki/1.0)'
      },
      body: form.toString()
    });
    if (!r.ok) throw new Error('google ' + r.status);
    const d = await r.json();
    const txt = (d[0] || []).map(x => (x && x[0]) ? x[0] : '').join('');
    const parts = txt.split(/@@@/).map(s => s.replace(/^\n+|\n+$/g, ''));
    if (parts.length !== b.length) return null;
    out.push.apply(out, parts);
  }
  return out;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const key = env.DEEPL_API_KEY;
  const KV = env.BLOG_KV;

  let body;
  try { body = await request.json(); } catch (e) { body = {}; }

  /* ★ 2026-10-30 安全修复：限流 + 长度上限。
     这个接口是**直接花 DEEPL_API_KEY 的钱**的，以前完全对外开放、也不限长度：
     任何人写个循环就能把你的 DeepL 额度刷光（KV 缓存只能省下重复的文本）。
     每 IP 每分钟 90 次；单次最多 50 段、总计 2 万字符（整篇翻译由前端分批调用）。
     2026-11-11：限额从 30 提到 90 —— 一篇长条目要分 4~6 批，30 次根本不够。 */
  const texts0 = Array.isArray(body.texts) ? body.texts : [];
  if (texts0.length > 50) return json({ error: '一次最多 50 段（前端会自动分批）' }, 400);
  if (texts0.join('').length > 20000) return json({ error: '文本太长（前端会自动分批）' }, 413);
  if (KV) {
    try {
      const ip0 = request.headers.get('CF-Connecting-IP') || 'x';
      const rk0 = 'tl:' + ip0 + ':' + Math.floor(Date.now() / 60000);
      const n0 = parseInt((await KV.get(rk0)) || '0', 10) || 0;
      if (n0 >= 90) return json({ error: '翻译太频繁，请稍后再试' }, 429);
      await KV.put(rk0, String(n0 + 1), { expirationTtl: 120 });
    } catch (e) {}
  }

  const texts = texts0.map(function (t) { return String(t || ''); });
  if (!texts.length) return json({ error: 'no texts' }, 400);

  /* ① 语言映射：zh-CN / zhcn / zh 全都认 */
  const want = String(body.target || 'zh-CN').toLowerCase();
  const tl = TL_MAP[want] || 'ZH';

  /* ② 缓存 key = 目标语言 + 内容指纹（文章改了自动失效，不用管 rev） */
  const ck = 'trans:' + tl + ':' + hash(texts.join('\u0001'));
  if (KV) {
    try {
      const hit = await KV.get(ck);
      if (hit) {
        return new Response(hit, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Cache': 'HIT' }
        });
      }
    } catch (e) {}
  }

  /* ③ 先 DeepL（有 key 才试），失败 / 额度用完就换 Google */
  let translations = null;
  let provider = '';
  if (key) {
    try {
      const params = new URLSearchParams();
      texts.forEach(function (t) { params.append('text', t || ''); });
      params.append('target_lang', tl);
      const r = await fetch('https://api-free.deepl.com/v2/translate', {
        method: 'POST',
        headers: {
          'Authorization': 'DeepL-Auth-Key ' + key,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: params.toString()
      });
      if (r.ok) {
        const d = await r.json();
        const arr = (d.translations || []).map(function (x) { return x.text; });
        if (arr.length === texts.length) { translations = arr; provider = 'deepl'; }
      }
    } catch (e) {}
  }

  if (!translations) {
    try {
      const g = await googleTranslate(texts, tl);
      if (g && g.length === texts.length) { translations = g; provider = 'google'; }
    } catch (e) {}
  }

  if (!translations) {
    return json({ error: '翻译服务暂时不可用（DeepL 额度可能已用完，Google 兜底也没成功）', translations: [] });
  }

  /* ④ 一一对应才对得上才缓存，避免脏数据 */
  if (KV) {
    try {
      await KV.put(ck, JSON.stringify({ translations: translations }), { expirationTtl: 30 * 24 * 3600 });
    } catch (e) {}
  }

  return json({ translations: translations }, 200, { 'X-Provider': provider });
}
