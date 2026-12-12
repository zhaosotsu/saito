#!/usr/bin/env node
/* ===== 百科条目：批量体检 + 批量推送（2026-11-12）=====
   为什么需要：条目源文件在 content/wiki/，但正式正文在 D1（走 /api/blog），
   一条一条开网页贴太慢，而且贴之前没有人拦格式错。这里把「体检 → 推送」串成一条命令，
   并且每次都先跑 lint：有错误就整条不推，绝不让半坏的内容上线。

   用法：
     # 1. 只体检（默认动作，不需要登录）
     node tools/wiki-batch.mjs
     node tools/wiki-batch.mjs --only 177 --full

     # 2. 预演：看会发什么，不发请求
     node tools/wiki-batch.mjs --push --dry

     # 3. 真推（需要带一次浏览器 Cookie，见下）
     $env:BLOG_COOKIE="<blog_auth 的值>"
     node tools/wiki-batch.mjs --push

   参数：
     --push            真发请求（不带就只体检）
     --only a,b,c      只处理这几条
     --limit N         最多推 N 条（第一次小批量试水用）
     --changed         只推内容有变化的（比对 tools/out/wiki-pushed.json）
     --ack             命中站内敏感词时自动带 ack=1
     --force           有 lint 错误也照推（不建议）
     --dry             只打印 payload
     --delay 1500      每条之间等多少毫秒
     --base URL        默认 https://zhaosotsu.com
     --cookie VALUE    等价于 BLOG_COOKIE

   退出码：0 全部成功 / 1 体检有错误 / 2 推送有失败
*/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { lintWiki } from './wiki-lint.mjs';

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const argOf = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};

const DIR = path.resolve(argOf('dir', 'content/wiki'));
const BASE = argOf('base', 'https://zhaosotsu.com').replace(/\/+$/, '');
const COOKIE = argOf('cookie', process.env.BLOG_COOKIE || '');
const PUSH = flag('push');
const DRY = flag('dry');
const ACK = flag('ack');
const FORCE = flag('force');
const ONLY = argOf('only', '').split(',').map((s) => s.trim()).filter(Boolean);
const LIMIT = parseInt(argOf('limit', '0'), 10) || 0;
const DELAY = parseInt(argOf('delay', '1500'), 10);
const STATE_FILE = path.resolve(argOf('state', 'tools/out/wiki-pushed.json'));
const REPORT_FILE = path.resolve('tools/out/wiki-push-report.json');

/* ---------- 收集条目 ---------- */
if (!fs.existsSync(DIR)) { console.error('目录不存在：' + DIR); process.exit(1); }

const slugs = fs.readdirSync(DIR)
  .filter((f) => f.endsWith('.wiki') && !f.startsWith('_'))
  .map((f) => path.basename(f, '.wiki'))
  .filter((s) => !ONLY.length || ONLY.includes(s))
  .sort();

if (!slugs.length) { console.error('没有匹配的条目'); process.exit(1); }

function readEntry(slug) {
  const content = fs.readFileSync(path.join(DIR, slug + '.wiki'), 'utf8');
  let meta = {};
  const mp = path.join(DIR, slug + '.json');
  if (fs.existsSync(mp)) {
    try { meta = JSON.parse(fs.readFileSync(mp, 'utf8')); }
    catch (e) { console.error(`! ${slug}.json 解析失败：${e.message}`); }
  }
  return { slug, content, meta };
}

/* 站点根路径 → 本地文件是否存在（用来提前发现破图） */
const fileExists = (u) => {
  const p = path.join(path.resolve('.'), decodeURIComponent(u.replace(/^\//, '').split('?')[0].split('#')[0]));
  return fs.existsSync(p);
};

/* 没有 title 时从正文里捞一个：'''xxx''' 或第一句 */
function deriveTitle(content) {
  const bold = content.match(/'''([^'\n]{2,40})'''/);
  if (bold) return bold[1].trim();
  const line = content.split('\n').find((l) => l.trim() && !/^(<!--|\{\{|[:|!])/.test(l.trim()) && !/^=/.test(l.trim()));
  return (line || '').replace(/<ref[\s\S]*?<\/ref>/g, '').replace(/'''|''/g, '').replace(/\[\[|\]\]/g, '').trim().slice(0, 40);
}

/* ---------- 体检 ---------- */
const results = [];
for (const slug of slugs) {
  const { content, meta } = readEntry(slug);
  const issues = lintWiki({ slug, content, meta, fileExists });
  const errors = issues.filter((i) => i.level === 'error');
  const warns = issues.filter((i) => i.level === 'warn');
  results.push({ slug, content, meta, issues, errors, warns });
}

const width = Math.max(...results.map((r) => r.slug.length), 4);
let errCount = 0;
console.log('\n=== 体检 ===');
for (const r of results) {
  errCount += r.errors.length;
  const mark = r.errors.length ? '✗' : r.warns.length ? '·' : '✓';
  const title = String(r.meta.title || deriveTitle(r.content)).slice(0, 28);
  console.log(`${mark} ${r.slug.padEnd(width)}  ${String(r.content.length).padStart(6)} 字符  ` +
    `${r.errors.length} 错误 ${r.warns.length} 警告  ${title}`);
  for (const e of r.errors) console.log(`    E L${e.line} ${e.code}: ${e.msg}`);
  if (flag('v') || flag('full')) {
    for (const w of r.warns) console.log(`    W L${w.line} ${w.code}: ${w.msg}`);
  }
}
if (errCount) console.log(`\n共 ${errCount} 个错误。默认不推有错误的条目（--force 可跳过检查，不建议）。`);

if (!PUSH) {
  console.log('\n（只做了体检。要推送加 --push；先看 payload 加 --dry）');
  process.exit(errCount ? 1 : 0);
}

/* ---------- 推送 ---------- */
if (!COOKIE && !DRY) {
  console.error('\n缺少 Cookie。登录 zhaosotsu.com 后，DevTools → Application → Cookies 复制 blog_auth 的值：');
  console.error('  $env:BLOG_COOKIE="<值>";  node tools/wiki-batch.mjs --push');
  process.exit(2);
}

/* 已存在的 slug：一次拉列表，决定新建还是覆盖（列表是公开 GET，不需要 Cookie）。
   网络偶发失败时重试一次——宁可多等一秒，也不要因为一次抖动去重复建条目。 */
let existing = new Set();
async function fetchPosts() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetch(BASE + '/api/blog', { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((r2) => setTimeout(r2, 900));
    }
  }
}
try {
  const list = await fetchPosts();
  existing = new Set((list.posts || []).map((p) => String(p.slug)));
  console.log(`\n站内已有 ${existing.size} 篇，其中百科 ${[...existing].filter((s) => results.some((r) => r.slug === s)).length} 条命中`);
} catch (e) {
  console.error('拉文章列表失败：' + e.message + (DRY ? '（预演继续，模式一律显示 create）' : '\n为了不重复建条目，已中止。'));
  if (!DRY) process.exit(2);
}

/* 本地记录：哪些推过、内容指纹是什么 */
let state = {};
try { if (fs.existsSync(STATE_FILE)) state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { state = {}; }
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

let queue = results.filter((r) => FORCE || !r.errors.length);
if (flag('changed')) queue = queue.filter((r) => !state[r.slug] || state[r.slug].sha !== sha(r.content));
if (LIMIT) queue = queue.slice(0, LIMIT);

if (!queue.length) {
  console.log('\n没有需要推送的条目（要么都有错，要么都没改）。');
  process.exit(errCount ? 1 : 0);
}

console.log(`\n=== ${DRY ? '预演' : '推送'} ${queue.length} 条 ===`);
const report = { at: new Date().toISOString(), base: BASE, items: [] };

for (const r of queue) {
  const title = String(r.meta.title || deriveTitle(r.content)).trim();
  const payload = {
    slug: r.slug,
    title,
    desc: String(r.meta.desc || '').trim(),
    tags: Array.isArray(r.meta.tags) && r.meta.tags.length ? r.meta.tags : ['百科'],
    author: String(r.meta.author || '').trim(),
    content: '<!--wiki-->' + r.content.replace(/^\s*<!--\s*wiki(?:text)?\s*-->/i, ''),
    hp: '',
    loadTime: Date.now() - 6000   /* 服务端要求提交耗时 >1.5s */
  };
  if (existing.has(r.slug)) payload.action = 'edit';

  if (DRY) {
    console.log(`\n[${payload.action || 'create'}] ${r.slug}  ${payload.content.length} 字符  tags=${payload.tags.join(',')}`);
    console.log('  title:', title);
    console.log('  desc :', payload.desc.slice(0, 80) + (payload.desc.length > 80 ? '…' : ''));
    report.items.push({ slug: r.slug, mode: payload.action || 'create', dry: true });
    continue;
  }

  const send = async (extra) => {
    const res = await fetch(BASE + '/api/blog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: 'blog_auth=' + COOKIE },
      body: JSON.stringify({ ...payload, ...extra })
    });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch (e) { data = { raw: text.slice(0, 300) }; }
    return { status: res.status, data };
  };

  let out = await send({ ack: ACK ? '1' : '' });
  if (out.data && out.data.needAck && ACK) out = await send({ ack: '1' });

  const mode = payload.action || 'create';
  let line;
  if (out.data && out.data.needAck) {
    line = `! ${r.slug} 命中敏感词（${(out.data.hits || []).join('、')}），未保存；确认无误加 --ack`;
  } else if (out.status === 200 && out.data && out.data.ok !== false) {
    line = `✓ ${r.slug} ${mode === 'create' ? '新建' : '更新'}完成`;
    state[r.slug] = { sha: sha(r.content), at: new Date().toISOString(), mode };
  } else {
    line = `✗ ${r.slug} HTTP ${out.status} ${JSON.stringify(out.data).slice(0, 200)}`;
  }
  console.log(line);
  report.items.push({ slug: r.slug, mode, status: out.status, ok: /^✓/.test(line), data: out.data });
  await new Promise((r2) => setTimeout(r2, Math.max(300, DELAY)));
}

if (!DRY) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2));
  const failed = report.items.filter((i) => !i.ok);
  console.log(`\n成功 ${report.items.length - failed.length} 条，失败 ${failed.length} 条。`);
  console.log('明细：' + REPORT_FILE);
  if (failed.length) process.exit(2);
  console.log('\n打开 ' + BASE + '/blog/<slug> 看一眼渲染，再决定要不要继续写下一批。');
}
process.exit(0);
