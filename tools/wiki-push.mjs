#!/usr/bin/env node
/* ===== 把 content/wiki/<slug>.wiki 推到站内（2026-11-11） =====
   为什么需要它：正式正文在 D1，站内编辑接口要求「已登录且已认证」的会话，
   本地没有后台密钥，所以只能由你带一次浏览器 Cookie 来跑。

   用法：
     1. 登录 zhaosotsu.com，打开 DevTools → Application → Cookies，
        复制 `blog_auth` 的值（只要值，不要 `blog_auth=` 前缀）。
     2. PowerShell：
          $env:BLOG_COOKIE="<粘贴值>"
          node tools/wiki-push.mjs
        或：
          node tools/wiki-push.mjs --cookie "<粘贴值>"
     3. 想先看会发什么：加 --dry；命中敏感词要确认：加 --ack。

   参数：
     --slug 177          默认 177
     --base https://...  默认 https://zhaosotsu.com
     --dry               只打印 payload，不发请求
     --ack               命中 needAck 时直接带 ack=1 重发
*/
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
function arg(name, def) {
  const i = args.indexOf('--' + name);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  return def;
}
const slug = arg('slug', '177');
const base = arg('base', 'https://zhaosotsu.com').replace(/\/+$/, '');
const dry = args.includes('--dry');
const ack = args.includes('--ack');
const cookie = arg('cookie', process.env.BLOG_COOKIE || '');

if (!slug) { console.error('缺少 --slug'); process.exit(1); }
if (!cookie && !dry) { console.error('缺少 cookie：设置 BLOG_COOKIE 或传 --cookie'); process.exit(1); }

const dir = path.resolve('content/wiki');
const srcPath = path.join(dir, slug + '.wiki');
const metaPath = path.join(dir, slug + '.json');
if (!fs.existsSync(srcPath)) { console.error('找不到 ' + srcPath); process.exit(1); }
if (!fs.existsSync(metaPath)) { console.error('找不到 ' + metaPath); process.exit(1); }

const content = fs.readFileSync(srcPath, 'utf8');
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
if (!/^\s*<!--\s*wiki(?:text)?\s*-->/i.test(content)) {
  console.error('源码缺少 <!--wiki--> 头，服务端会当 HTML 处理；请先补上。');
  process.exit(1);
}

const payload = {
  action: 'edit',
  slug: meta.slug || slug,
  title: meta.title || '',
  desc: meta.desc || '',
  tags: meta.tags || ['百科'],
  author: meta.author || '',
  content,
  hp: '',
  loadTime: Date.now() - 5000,
  ack: ack ? '1' : ''
};

console.log('slug:', payload.slug, '| title:', payload.title, '| tags:', payload.tags.join(', '));
console.log('content:', content.length, 'chars |', content.split('\n').length, 'lines');
if (dry) {
  console.log('\n--- payload (dry) ---');
  console.log(JSON.stringify({ ...payload, content: content.slice(0, 400) + (content.length > 400 ? '…' : '') }, null, 2));
  process.exit(0);
}

const res = await fetch(base + '/api/blog', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: 'blog_auth=' + cookie },
  body: JSON.stringify(payload)
});
const text = await res.text();
let data;
try { data = JSON.parse(text); } catch (e) { data = { raw: text }; }
console.log('HTTP', res.status);
console.log(JSON.stringify(data).slice(0, 1200));

if (data && data.needAck) {
  if (!ack) {
    console.error('\n命中敏感词，未保存。确认无误后加 --ack 重跑。');
    process.exit(2);
  }
  console.error('\n仍返回 needAck（ack 没生效？）');
  process.exit(3);
}
if (!res.ok || !data.ok) process.exit(4);
console.log('\n已保存：' + base + '/blog/' + encodeURIComponent(payload.slug));
