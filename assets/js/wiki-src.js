/* ===== 百科源码镜像的「注释载体」（2026-11-12）=====
   为什么要有它：百科条目原位编辑改的是渲染后的 HTML，保存下来的 content 也是 HTML。
   可 {{信息栏}} 和 [[分类:…]] 在 HTML 里已经被渲染成 <table> / 链接，反推不回原文。
   于是渲染时把这两段原文用百分号编码塞进一条 HTML 注释，放在 .wiki-body 最前面：

     <!--wk-src %7B%7B%E4%BF%A1%E6%81%AF%E6%A0%8F… -->

   注释不显示、不可点、contenteditable 也改不到；它属于 innerHTML，原位编辑保存时
   会原样带回 D1。下次渲染从注释里读回信息栏，页面就不会因为「content 变成 HTML」
   而丢掉信息栏和分类。

   注释里不能出现 `--`，所以连字符也一并编码。
   服务端（functions/blog/[slug].js）和浏览器（wiki-inplace.js）用同一份实现，
   别再各写一遍正则。 */

export function wikiSrcComment(payload) {
  const p = String(payload == null ? '' : payload).trim();
  if (!p) return '';
  return '<!--wk-src ' + encodeURIComponent(p).replace(/-/g, '%2D') + ' -->';
}

export function readWikiSrc(html) {
  const m = /<!--\s*wk-src\s+([A-Za-z0-9%._~!*'()\-]+)\s*-->/.exec(String(html == null ? '' : html));
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (e) { return ''; }
}

/* 从 wikitext 里摘下信息栏模板与分类行（就是渲染后看不回来的那两样） */
export function wikiSrcPayload(raw) {
  const s = String(raw == null ? '' : raw);
  const parts = [];
  const ib = takeTemplateBlock(s, '信息栏');
  if (ib) parts.push(ib);
  const cats = s.match(/^[ \t]*\[\[\s*(?:分类|category|cat)\s*:[^\]]*\]\][ \t]*$/gim);
  if (cats && cats.length) parts.push(cats.map(function (c) { return c.trim(); }).join('\n'));
  return parts.join('\n');
}

/* 按 {{ }} 的嵌套深度取出一整个模板块 */
function takeTemplateBlock(src, name) {
  const re = new RegExp('\\{\\{\\s*(?:' + name + '|信息框|infobox)\\s*(?=[|\\n}])', 'i');
  const m = re.exec(src);
  if (!m) return '';
  let depth = 0, i = m.index;
  while (i < src.length) {
    if (src[i] === '{' && src[i + 1] === '{') { depth++; i += 2; continue; }
    if (src[i] === '}' && src[i + 1] === '}') {
      depth--; i += 2;
      if (depth === 0) return src.slice(m.index, i);
      continue;
    }
    i++;
  }
  return src.slice(m.index);
}

if (typeof window !== 'undefined') {
  window.WikiSrc = { wikiSrcComment: wikiSrcComment, readWikiSrc: readWikiSrc, wikiSrcPayload: wikiSrcPayload };
}
