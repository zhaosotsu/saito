/* ===== 百科 wikitext 渲染器（2026-11-11） =====
   一份实现，两处使用：
   · 服务端：functions/blog/[slug].js 里 import { renderWiki, decorateWikiHtml }，把
     以 <!--wiki--> 开头的正文渲染成 HTML（信息栏 / 目录 / 脚注 / 分类都在这里出）。
   · 浏览器：发帖页「百科」编辑模式用 `import('/assets/js/wiki-parser.js')` 拿同一份实现做实时预览。

   语法刻意只做「够用」的那一小撮，别把它写成完整 MediaWiki：
     == 标题 == / === 子标题 ===
     '''粗体''' / ''斜体''
     [[文章:slug|显示文字]] / [[事件:名称]] / [[分类:歌唱组合]] / [https://... 外链]
     {{ruby|汉字|かな}} {{注音|...}} {{黑体|...}} {{黑幕|...}} {{删除线|...}}
     {{lang|ja|...}} {{color|#hex|...}} {{abbr|提示|文字}}
     {{信息栏|...}} {{导航框|...}}
     <ref>...</ref> / <references/>
     * 列表 / # 列表 / ; 定义 / : 缩进
     {| class="wikitable" ... |}
     ---- / > 引用 / 行首空格 = 预格式化
   裸 HTML 原样放行（正文编辑器本来就是 HTML 世界，不搞二次转义）。
*/

const PUA_A = '\uE000';
const PUA_B = '\uE001';
let PH_SEQ = 0;

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&(?!#?\w+;)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function slugifyHeading(text) {
  const plain = String(text || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-z#0-9]+;/gi, '')
    .replace(/['"“”‘’「」『』《》〈〉【】\[\]()（）{}]/g, '')
    .trim();
  let s = plain.replace(/\s+/g, '_').replace(/[^\w\u00C0-\uFFFF\-_.]/g, '');
  if (!s) s = 'section';
  return s.slice(0, 80);
}

/* 顶层分割：不切 {{ }}、[[ ]]、<ref>…</ref>、引号里的 | */
function splitTopLevel(str, sep) {
  const out = [];
  let buf = '', t = 0, l = 0, tag = 0, quote = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];

    /* ★ <ref> 整块不拆：来源里经常出现「レーベル | Polydor」「[url 标题 | 站点]」这种竖线，
       以前一刀切下去，信息栏的值就被截断、后半截变成一个新参数 —— 页面上看到的就是残缺的链接。 */
    if (ch === '<' && /^<ref\b/i.test(str.slice(i, i + 5))) {
      const self = str.slice(i).match(/^<ref\b[^>]*\/>/i);
      if (self) { buf += self[0]; i += self[0].length - 1; continue; }
      const end = str.indexOf('</ref>', i);
      if (end > 0) { buf += str.slice(i, end + 6); i = end + 5; continue; }
      /* 没有闭合标签：当普通 < 处理，下面照旧 */
    }

    if (quote) {
      buf += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"') { quote = ch; buf += ch; continue; }
    if (ch === '“' || ch === '「') { quote = ch === '“' ? '”' : '」'; buf += ch; continue; }
    if (ch === '<') { tag++; buf += ch; continue; }
    if (ch === '>' && tag) { tag--; buf += ch; continue; }
    if (ch === '{' && str[i + 1] === '{') { t++; buf += '{{'; i++; continue; }
    if (ch === '}' && str[i + 1] === '}' && t) { t--; buf += '}}'; i++; continue; }
    if (ch === '[' && str[i + 1] === '[') { l++; buf += '[['; i++; continue; }
    if (ch === ']' && str[i + 1] === ']' && l) { l--; buf += ']]'; i++; continue; }
    if (ch === sep && !t && !l && !tag) { out.push(buf); buf = ''; continue; }
    buf += ch;
  }
  out.push(buf);
  return out;
}

function isBlockHtml(s) {
  return /^\s*<(table|div|figure|section|nav|details|iframe|video|audio|style|script|p|ul|ol|blockquote|h[1-6]|dl|pre)\b/i.test(s);
}

/* 行首是 Markdown 粗体（**文字**）而不是列表项：`** ` 才算列表，`**文` 算段落 */
function isMdBoldLine(s) {
  const t = String(s || '');
  return /^\*\*[^*\s]/.test(t) && t.indexOf('**', 2) > 0;
}

function stripTags(s) {
  return String(s || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim();
}

function refSup(n, name) {
  const id = name ? ('cite_ref-' + encodeURIComponent(name)) : ('cite_ref-' + n);
  const note = name ? ('cite_note-' + encodeURIComponent(name)) : ('cite_note-' + n);
  return '<sup class="wiki-ref" id="' + id + '"><a href="#' + note + '">[' + n + ']</a></sup>';
}

function addRef(ctx, name, html) {
  if (name && ctx.refMap[name]) return ctx.refMap[name];
  const n = ctx.refs.length + 1;
  ctx.refs.push({ n, name, html });
  if (name) ctx.refMap[name] = n;
  return n;
}

function renderRefs(ctx) {
  if (!ctx.refs.length) return '';
  const items = ctx.refs.map(r => {
    const id = r.name ? ('cite_note-' + encodeURIComponent(r.name)) : ('cite_note-' + r.n);
    const back = r.name ? ('cite_ref-' + encodeURIComponent(r.name)) : ('cite_ref-' + r.n);
    return '<li id="' + id + '">' + r.html + ' <a class="wiki-ref-back" href="#' + back + '" title="回到正文">↑</a></li>';
  }).join('');
  return '<ol class="wiki-references">' + items + '</ol>';
}

/* ---------- 模板 ---------- */
function renderTemplate(inner, ctx) {
  const parts = splitTopLevel(inner, '|');
  const rawName = (parts[0] || '').trim();
  const name = rawName.replace(/^template\s*:\s*/i, '').toLowerCase();
  const named = {};
  const positional = [];
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    const eq = p.indexOf('=');
    if (eq > 0) {
      const k = p.slice(0, eq).trim();
      if (k && k.length <= 24 && !/[\[\]{}<>|]/.test(k)) { named[k] = p.slice(eq + 1).trim(); continue; }
    }
    positional.push(p);
  }
  const arg = (i, d) => (positional[i] != null ? positional[i] : (d == null ? '' : d));
  const val = (keys, d) => {
    for (const k of keys) if (named[k] != null && named[k] !== '') return named[k];
    return d == null ? '' : d;
  };
  const inline = (s) => renderInline(s, ctx);

  if (name === '信息栏' || name === 'infobox' || name === '信息框') {
    ctx.infobox = renderInfobox(named, positional, ctx);
    return '';
  }
  if (name === '导航框' || name === 'navbox') {
    return renderNavbox(named, ctx);
  }
  if (name === 'ruby' || name === '注音' || name === '振假名' || name === '振り仮名') {
    const base = inline(arg(0));
    const rt = inline(arg(1));
    return '<ruby class="wiki-ruby">' + base + '<rt>' + rt + '</rt></ruby>';
  }
  if (name === 'lang' || name === '语言') {
    const lang = stripTags(arg(0));
    return '<span lang="' + escapeHtml(lang) + '">' + inline(arg(1)) + '</span>';
  }
  if (name === 'color' || name === '颜色' || name === 'colour') {
    const c = stripTags(arg(0));
    return '<span style="color:' + escapeHtml(c) + '">' + inline(arg(1)) + '</span>';
  }
  if (name === '背景色' || name === 'bgcolor') {
    const c = stripTags(arg(0));
    return '<span style="background:' + escapeHtml(c) + ';padding:0 .2em">' + inline(arg(1)) + '</span>';
  }
  if (name === '黑幕' || name === 'hide' || name === 'spoiler' || name === '隐藏') {
    return '<span class="wiki-hide" title="点击 / 悬停显示">' + inline(arg(0)) + '</span>';
  }
  if (name === '删除线' || name === 'del' || name === 'strike') return '<del>' + inline(arg(0)) + '</del>';
  if (name === '下划线' || name === 'u') return '<u>' + inline(arg(0)) + '</u>';
  if (name === '强调' || name === 'strong' || name === '粗体') return '<strong>' + inline(arg(0)) + '</strong>';
  if (name === '小' || name === 'small') return '<small>' + inline(arg(0)) + '</small>';
  if (name === '大' || name === 'big') return '<big>' + inline(arg(0)) + '</big>';
  if (name === 'abbr' || name === 'tooltip' || name === '提示') {
    return '<abbr title="' + escapeHtml(stripTags(arg(0))) + '">' + inline(arg(1)) + '</abbr>';
  }
  if (name === 'reflist' || name === 'references' || name === '参考文献' || name === '脚注') {
    return renderRefs(ctx);
  }
  if (name === 'toc' || name === '目录') return '__WIKI_TOC__';
  if (name === 'clear' || name === '清除浮动') return '<div style="clear:both"></div>';
  if (name === 'center' || name === '居中') return '<div class="wiki-center">' + inline(arg(0)) + '</div>';
  if (name === 'main' || name === '主条目' || name === '主页面') {
    return '<div class="wiki-hatnote">主条目：' + inline(arg(0)) + '</div>';
  }
  if (name === 'see also' || name === '参见' || name === '另见') {
    return '<div class="wiki-hatnote">参见：' + inline(arg(0)) + '</div>';
  }
  if (name === 'quote' || name === '引用' || name === '引文') {
    return '<blockquote class="wiki-quote">' + inline(arg(0)) + '</blockquote>';
  }
  if (name === 'fontsize' || name === '字号') {
    return '<span style="font-size:' + escapeHtml(stripTags(arg(0))) + '">' + inline(arg(1)) + '</span>';
  }
  /* 未知模板：不静默丢掉，给一枚可点开的黄色小标 */
  const raw = '{{' + inner + '}}';
  return '<span class="wiki-tpl-unknown" title="' + escapeHtml(raw) + '">' + escapeHtml(rawName || '模板') + '</span>';
}

function renderInfobox(named, positional, ctx) {
  const get = (...keys) => {
    for (const k of keys) if (named[k] != null && named[k] !== '') return named[k];
    return '';
  };
  const title = get('标题', '名称', 'name', 'title') || ctx.title || '';
  const image = get('图片', 'image', '照片');
  const caption = get('图片说明', 'caption', '说明');
  const color = get('颜色', 'color', '主题色') || '';
  const rows = [];
  const reserved = new Set(['标题', '名称', 'name', 'title', '图片', 'image', '照片', '图片说明', 'caption', '说明', '颜色', 'color', '主题色']);
  const used = new Set();
  /* 按书写顺序输出，分组（分组N + 内容N）在它出现的位置展开 */
  Object.keys(named).forEach(k => {
    if (reserved.has(k) || used.has(k)) return;
    if (/^分组\s*\d+$/.test(k)) {
      const n = k.replace(/\D/g, '');
      rows.push({ type: 'group', text: named[k] });
      const content = named['内容' + n] != null ? named['内容' + n] : named['列表' + n];
      if (content != null && String(content).trim()) rows.push({ type: 'full', text: content });
      used.add('内容' + n); used.add('列表' + n);
      return;
    }
    if (/^(内容|列表)\s*\d+$/.test(k)) return;
    rows.push({ type: 'row', key: k, value: named[k] });
  });
  /* 位置参数：第 0 个是标题，其余当全宽行 */
  positional.forEach((p, i) => { if (i > 0 && String(p).trim()) rows.push({ type: 'full', text: p }); });

  const rowsHtml = rows.map(r => {
    if (r.type === 'group') {
      return '<tr class="wiki-infobox-group"><th colspan="2">' + renderInline(r.text, ctx) + '</th></tr>';
    }
    if (r.type === 'full') {
      return '<tr><td colspan="2" class="wiki-infobox-full">' + renderInline(String(r.text).replace(/\n/g, '<br>'), ctx) + '</td></tr>';
    }
    return '<tr><th>' + renderInline(r.key, ctx) + '</th><td>' + renderInline(String(r.value).replace(/\n/g, '<br>'), ctx) + '</td></tr>';
  }).join('');

  const imgHtml = image
    ? (/^https?:\/\//i.test(image.trim()) || image.trim().startsWith('/')
        ? '<div class="wiki-infobox-image"><img src="' + escapeHtml(image.trim()) + '" alt="' + escapeHtml(stripTags(title)) + '" loading="lazy"></div>'
        : '<div class="wiki-infobox-image wiki-infobox-noimg">' + escapeHtml(image) + '</div>')
    : '';

  /* 条目没写 颜色= 时不要硬塞一个桃色：跟随站点主题色（--wk-accent，见 wiki.css 的 wk-theme-*） */
  return '<table class="wiki-infobox"' + (color ? ' style="--wk-infobox-accent:' + escapeHtml(color) + '"' : '') + '>' +
    '<tbody>' +
    '<tr class="wiki-infobox-title"><th colspan="2">' + renderInline(title, ctx) + '</th></tr>' +
    (imgHtml ? '<tr><td colspan="2" class="wiki-infobox-imagecell">' + imgHtml +
      (caption ? '<div class="wiki-infobox-caption">' + renderInline(caption, ctx) + '</div>' : '') + '</td></tr>' : '') +
    rowsHtml +
    '</tbody></table>';
}

function renderNavbox(named, ctx) {
  const title = named['标题'] || named['name'] || named['title'] || '导航';
  const groups = [];
  for (let i = 1; i <= 20; i++) {
    const g = named['分组' + i] || named['group' + i];
    const l = named['列表' + i] || named['list' + i];
    if (g == null && l == null) continue;
    groups.push({ g: g || '', l: l || '' });
  }
  const body = groups.map(x => '<tr><th class="wiki-navbox-group">' + renderInline(x.g, ctx) + '</th><td>' + renderInline(x.l, ctx) + '</td></tr>').join('');
  return '<div class="wiki-navbox"><div class="wiki-navbox-title">' + renderInline(title, ctx) + '</div>' +
    '<table><tbody>' + body + '</tbody></table></div>';
}

/* ---------- 行内 ---------- */
export function renderInline(text, ctx) {
  if (text == null) return '';
  let s = String(text);
  const ph = [];
  const seq = ++PH_SEQ;
  const token = (i) => PUA_A + 'p' + seq + '_' + i + PUA_B;
  const hold = (html) => {
    const k = token(ph.length);
    ph.push(html);
    return k;
  };
  const restore = (str) => {
    let out = str;
    const re = new RegExp(PUA_A + 'p' + seq + '_(\\d+)' + PUA_B, 'g');
    for (let n = 0; n < 8; n++) {
      const next = out.replace(re, (m, i) => (ph[+i] != null ? ph[+i] : m));
      if (next === out) break;
      out = next;
    }
    return out;
  };

  /* nowiki */
  s = s.replace(/<nowiki>([\s\S]*?)<\/nowiki>/gi, (m, inner) => hold(escapeHtml(inner)));

  /* 注释先保护（模板里也可能有注释） */
  s = s.replace(/<!--[\s\S]*?-->/g, m => hold(m));

  /* ★ 模板要在「保护裸 HTML」之前做：
     否则信息栏参数里的 <br> 会先变成外层占位符，再被嵌套 renderInline 的占位符串号，
     表现就是信息栏里出现重复的注音 / 残留的 p1_0。 */
  s = replaceTemplates(s, ctx, hold);

  /* <ref>（模板内的 ref 由嵌套 renderInline 处理） */
  /* ★ 2026-11-12：自闭合的 `<ref name="x"/>` 必须在这里跳过 ——
     以前 `[^>]*` 会把 `name="x"/` 整个吃进属性，再去找「下一个」`</ref>`，
     于是两条引用之间的正文被整段吞掉（静默丢内容，页面上看不出来）。
     光在回调里 `return m` 还不够：正则已经吃掉了中间那条完整的 `<ref>…</ref>`，
     扫描位置跳到它的 `</ref>` 之后，那条引用就再也轮不到了。
     所以属性组用 `(?:[^>]*[^/>])?` —— 以 `/` 结尾的自闭合标签根本匹配不上。 */
  s = s.replace(/<ref\b((?:[^>]*[^/>])?)>([\s\S]*?)<\/ref>/gi, (m, attrs, inner) => {
    if (/\/\s*$/.test(attrs || '')) return m;
    const nm = (attrs.match(/\bname\s*=\s*["']?([^"'\s>]+)/i) || [])[1] || '';
    const n = addRef(ctx, nm, renderInline(inner, ctx));
    return hold(refSup(n, nm));
  });
  /* ★ 2026-11-12：`<ref name="x"/>` 以前被整条丢掉 —— 同一个来源引用两次时，
     第二次角标根本不显示（正文里静默少一个 [n]），而「HTML→wikitext」的镜像
     正好要靠它表达重复引用。现在按 MediaWiki 的习惯复用第一次的编号。 */
  s = s.replace(/<ref\b([^>]*)\/>/gi, (m, attrs) => {
    const nm = (attrs.match(/\bname\s*=\s*["']?([^"'\s>]+)/i) || [])[1] || '';
    if (!nm || !ctx.refMap[nm]) return '';
    return hold(refSup(ctx.refMap[nm], nm));
  });

  /* 裸 HTML 标签原样保护 */
  s = s.replace(/<\/?[a-zA-Z][^<>]*>/g, m => hold(m));

  /* 内链 */
  s = s.replace(/\[\[([^\[\]]+?)\]\]/g, (m, inner) => hold(renderInternalLink(inner, ctx)));
  /* 外链：标签里允许成对的 [ ]（「ネビュラロマンス 後篇 [通常盤][CD]」这种），不然会在第一个 ] 处截断 */
  s = s.replace(/\[(https?:\/\/[^\s\]]+)(?:\s+((?:[^\[\]]|\[[^\[\]]*\])*))?\]/gi, (m, url, label) => {
    const t = (label || url).trim();
    return hold('<a class="wiki-extlink" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">' + renderInline(t, ctx) + '</a>');
  });

  /* 粗斜体 */
  s = s.replace(/'''''([^']+)'''''/g, (m, t) => hold('<strong><em>' + renderInline(t, ctx) + '</em></strong>'));
  s = s.replace(/'''([^']+)'''/g, (m, t) => hold('<strong>' + renderInline(t, ctx) + '</strong>'));
  s = s.replace(/''([^']+)''/g, (m, t) => hold('<em>' + renderInline(t, ctx) + '</em>'));

  /* ★ Markdown 粗体 **…**（2026-11-11）：站里不少稿子是 AI 用 Markdown 写的，
     正文里直接就是 **这种**，以前会原样显示星号。''' 仍是首选写法，这里只做兼容。 */
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, (m, t) => hold('<strong>' + renderInline(t, ctx) + '</strong>'));
  /* 配不上对的残余星号（AI 稿里常见收尾多一个 **）：清掉，别让读者看到标记 */
  s = s.replace(/\*{2,}/g, '');

  /* 转义剩余文本 */
  s = escapeHtml(s);
  /* 单个换行 → <br>（块级里已处理段落，这里只服务模板参数） */
  s = s.replace(/\n/g, '<br>');
  return restore(s);
}

function replaceTemplates(s, ctx, hold) {
  let out = '', i = 0;
  while (i < s.length) {
    if (s[i] === '{' && s[i + 1] === '{') {
      let depth = 1, j = i + 2;
      while (j < s.length && depth > 0) {
        if (s[j] === '{' && s[j + 1] === '{') { depth++; j += 2; }
        else if (s[j] === '}' && s[j + 1] === '}') { depth--; j += 2; }
        else j++;
      }
      if (depth === 0) {
        const inner = s.slice(i + 2, j - 2);
        const html = renderTemplate(inner, ctx);
        out += html ? hold(html) : '';
        i = j;
        continue;
      }
    }
    out += s[i++];
  }
  return out;
}

function renderInternalLink(inner, ctx) {
  const parts = splitTopLevel(inner, '|');
  let target = (parts[0] || '').trim();
  /* 不写显示文字时，[[事件:香遇日]] 显示「香遇日」而不是整串 */
  const autoLabel = target.replace(/^(文章|blog|条目|事件|event|分类|category|cat)\s*:\s*/i, '');
  let label = (parts[1] != null ? parts[1] : autoLabel || target).trim();
  const cat = target.match(/^(分类|category|cat)\s*:\s*(.+)$/i);
  if (cat) {
    const name = cat[2].trim();
    if (name && ctx.categories.indexOf(name) < 0) ctx.categories.push(name);
    return '';
  }
  const file = target.match(/^(文件|file|image|图片)\s*:\s*(.+)$/i);
  if (file) {
    const v = file[2].trim();
    if (/^https?:\/\//i.test(v) || v.startsWith('/')) {
      return '<img class="wiki-file" src="' + escapeHtml(v) + '" alt="' + escapeHtml(stripTags(label)) + '" loading="lazy">';
    }
    return '<span class="wiki-file-missing">文件：' + escapeHtml(v) + '</span>';
  }
  const art = target.match(/^(文章|blog|条目)\s*:\s*(.+)$/i);
  if (art) {
    const slug = art[2].trim();
    const href = /^\d+$/.test(slug) ? '/blog/' + slug : '/blog/' + encodeURIComponent(slug.replace(/\s+/g, ''));
    return '<a class="wiki-ilink" href="' + href + '">' + renderInline(label, ctx) + '</a>';
  }
  const ev = target.match(/^(事件|event)\s*:\s*(.+)$/i);
  if (ev) {
    const name = ev[2].trim();
    return '<a class="wiki-ilink wiki-event" data-k="' + escapeHtml(name) + '" href="/blog?tag=' +
      encodeURIComponent('百科') + '&q=' + encodeURIComponent(name) + '">' + renderInline(label, ctx) + '</a>';
  }
  if (/^(w|wikipedia|维基)\s*:/i.test(target)) {
    const q = target.replace(/^(w|wikipedia|维基)\s*:/i, '').trim();
    return '<a class="wiki-extlink" href="https://zh.wikipedia.org/wiki/' + encodeURIComponent(q.replace(/\s+/g, '_')) +
      '" target="_blank" rel="noopener">' + renderInline(label, ctx) + '</a>';
  }
  if (/^https?:\/\//i.test(target)) {
    return '<a class="wiki-extlink" href="' + escapeHtml(target) + '" target="_blank" rel="noopener">' + renderInline(label, ctx) + '</a>';
  }
  const href = '/blog?tag=' + encodeURIComponent('百科') + '&q=' + encodeURIComponent(target);
  return '<a class="wiki-ilink wiki-searchlink" href="' + href + '" title="在百科专区搜索：' + escapeHtml(target) + '">' + renderInline(label, ctx) + '</a>';
}

/* ---------- 块级 ---------- */
function renderTable(lines, start, ctx) {
  const attrs = lines[start].replace(/^\{\|/, '').trim();
  const cls = /class\s*=\s*["']([^"']+)/i.exec(attrs);
  const tableClass = 'wikitable' + (cls && cls[1] && !/wikitable/.test(cls[1]) ? ' ' + cls[1] : '');
  let i = start + 1;
  const rows = [];
  let cur = null;
  while (i < lines.length && !/^\|\}/.test(lines[i])) {
    const line = lines[i];
    if (/^\|-/.test(line)) {
      if (cur) rows.push(cur);
      cur = { header: false, cells: [] };
      i++; continue;
    }
    if (/^!/.test(line)) {
      if (!cur) cur = { header: false, cells: [] };
      const cells = line.replace(/^!\s?/, '').split(/\s*!!\s*/);
      cells.forEach(c => cur.cells.push({ h: true, text: c }));
      i++; continue;
    }
    if (/^\|/.test(line)) {
      if (!cur) cur = { header: false, cells: [] };
      const cells = line.replace(/^\|\s?/, '').split(/\s*\|\|\s*/);
      cells.forEach(c => {
        const m = c.match(/^([^|]*?)\s*\|\s*([\s\S]*)$/);
        if (m && /(?:=|style|class|colspan|rowspan|align)/i.test(m[1])) cur.cells.push({ attrs: m[1].trim(), text: m[2] });
        else cur.cells.push({ text: c });
      });
      i++; continue;
    }
    if (/^\|\+/.test(line)) {
      if (!cur) cur = { header: false, cells: [], caption: line.replace(/^\|\+\s?/, '') };
      i++; continue;
    }
    i++;
  }
  if (cur) rows.push(cur);
  const html = rows.map(r => {
    const tag = r.header ? 'th' : 'td';
    const cells = r.cells.map(c => {
      const t = c.h ? 'th' : tag;
      const attrs2 = c.attrs ? ' ' + c.attrs : '';
      return '<' + t + attrs2 + '>' + renderInline(c.text, ctx) + '</' + t + '>';
    }).join('');
    return '<tr>' + cells + '</tr>';
  }).join('');
  return { html: '<div class="wiki-table-wrap"><table class="' + tableClass + '"><tbody>' + html + '</tbody></table></div>', next: i + 1 };
}

function renderList(lines, start, ctx) {
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = lines[i].match(/^([*#;:]+)\s*(.*)$/);
    if (!m) break;
    items.push({ prefix: m[1], text: m[2] });
    i++;
  }
  const build = (from, depth) => {
    const first = items[from];
    const tag = first.prefix[0] === '#' ? 'ol' : (first.prefix[0] === ';' || first.prefix[0] === ':') ? 'dl' : 'ul';
    let out = '<' + tag + '>', idx = from;
    while (idx < items.length && items[idx].prefix.length >= depth) {
      const ch = items[idx].prefix[0];
      const itemTag = ch === '#' ? 'ol' : (ch === ';' || ch === ':') ? 'dl' : 'ul';
      /* 同一层换了列表类型（* 接 #）就先收尾，交给外层再开一个新列表 */
      if (items[idx].prefix.length === depth && itemTag !== tag) break;
      if (items[idx].prefix.length > depth) {
        const r = build(idx, depth + 1);
        out += r.html; idx = r.next; continue;
      }
      const text = items[idx].text;
      const kind = items[idx].prefix[0];
      idx++;
      let child = '';
      if (idx < items.length && items[idx].prefix.length > depth) {
        const r = build(idx, depth + 1);
        child = r.html; idx = r.next;
      }
      if (tag === 'dl') {
        if (kind === ';') out += '<dt>' + renderInline(text, ctx) + '</dt>';
        else out += '<dd>' + renderInline(text, ctx) + '</dd>';
      } else {
        out += '<li>' + renderInline(text, ctx) + child + '</li>';
      }
    }
    out += '</' + tag + '>';
    return { html: out, next: idx };
  };
  let html = '', idx = 0;
  while (idx < items.length) {
    const r = build(idx, 1);
    html += r.html;
    idx = r.next > idx ? r.next : idx + 1;
  }
  return { html, next: i };
}

function renderBlocks(lines, ctx) {
  let html = '', i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    /* 注释 */
    if (/^\s*<!--/.test(line)) {
      while (i < lines.length && !/-->/.test(lines[i])) i++;
      i++; continue;
    }

    /* 媒体行（站内通用短写法）：i: / v: / a: → img / video / audio。
       百科模式里上传图片 / 视频 / 音频写的就是这几行；没有这段时它们只会变成 <p>i: https://…</p>。
       冒号后必须是 URL 或 / 开头，避免把正文里「a: …」之类的句子吃掉。 */
    const mediaM = line.match(/^\s*(i|img|图片|图|v|video|视频|a|audio|音频|音乐)\s*:\s*(\S.*?)\s*$/i);
    if (mediaM) {
      const key = mediaM[1].toLowerCase();
      const url = mediaM[2].replace(/\s+#mv$/i, '').trim();
      if (/^(https?:\/\/|\/)/i.test(url)) {
        const kind = /^(i|img|图片|图)$/.test(key) ? 'img' : (/^(a|audio|音频|音乐)$/.test(key) ? 'audio' : 'video');
        if (kind === 'img') {
          html += '<figure class="wiki-media"><img class="wiki-file" src="' + escapeHtml(url) + '" alt="" loading="lazy"></figure>';
        } else if (kind === 'audio') {
          html += '<figure class="wiki-media"><audio controls preload="metadata" src="' + escapeHtml(url) + '"></audio></figure>';
        } else {
          html += '<figure class="wiki-media"><video controls preload="metadata" src="' + escapeHtml(url) + '"></video></figure>';
        }
        i++; continue;
      }
    }

    /* 标题 */
    const hm = line.match(/^(={1,6})\s*(.+?)\s*\1\s*$/);
    if (hm) {
      const rawLevel = hm[1].length;
      const level = Math.max(2, Math.min(5, rawLevel));
      const text = hm[2];
      const id = slugifyHeading(stripTags(text));
      let uniq = id, n = 2;
      while (ctx.usedIds[uniq]) { uniq = id + '-' + n; n++; }
      ctx.usedIds[uniq] = 1;
      ctx.toc.push({ level, id: uniq, text: stripTags(text) });
      const ed = ctx.slug
        ? '<span class="wiki-ed"><a href="/blog?edit=' + encodeURIComponent(ctx.slug) + '&amp;section=' + encodeURIComponent(uniq) + '" title="编辑本节">编辑</a></span>'
        : '';
      html += '<h' + level + ' id="' + uniq + '">' + renderInline(text, ctx) + ed + '</h' + level + '>';
      i++; continue;
    }

    /* 表格 */
    if (/^\{\|/.test(line)) {
      const r = renderTable(lines, i, ctx);
      html += r.html; i = r.next; continue;
    }

    /* 列表（★ 行首 **粗体** 不算列表：Markdown 稿子每段都以 ** 开头，
       以前会被当成二级列表吃掉开头的 **，只剩一个收尾星号挂在句尾） */
    if (/^[*#;:]/.test(line) && !isMdBoldLine(line)) {
      const r = renderList(lines, i, ctx);
      html += r.html; i = r.next; continue;
    }

    /* 分隔线 */
    if (/^-{4,}\s*$/.test(line.trim())) { html += '<hr>'; i++; continue; }

    /* 脚注落点（独占一行时不要被包进 <p>） */
    if (/^\s*<references\s*\/?>(?:\s*<\/references>)?\s*$/i.test(line)) {
      html += line; i++; continue;
    }

    /* 引用 */
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      html += '<blockquote>' + renderBlocks(buf, ctx) + '</blockquote>';
      continue;
    }

    /* 预格式化 */
    if (/^\s/.test(line)) {
      const buf = [];
      while (i < lines.length && (/^\s/.test(lines[i]) || !lines[i].trim())) { buf.push(lines[i].replace(/^\s/, '')); i++; }
      html += '<pre class="wiki-pre">' + escapeHtml(buf.join('\n').replace(/\s+$/, '')) + '</pre>';
      continue;
    }

    /* 裸 HTML 块 */
    if (isBlockHtml(line)) {
      const m = line.match(/^\s*<([a-zA-Z0-9]+)/);
      const tag = m ? m[1].toLowerCase() : 'div';
      const voidTag = /^(br|hr|img|input|meta|link|source|track|wbr)$/.test(tag);
      let j = i, depth = 0;
      if (voidTag) { j = i + 1; }
      else {
        do {
          const opens = (lines[j].match(new RegExp('<' + tag + '\\b', 'gi')) || []).length;
          const closes = (lines[j].match(new RegExp('</' + tag + '\\s*>', 'gi')) || []).length;
          depth += opens - closes;
          j++;
        } while (depth > 0 && j < lines.length);
      }
      html += lines.slice(i, j).join('\n');
      i = j; continue;
    }

    /* 多行块级模板：信息栏 / 导航框（不能包进 <p>，否则 div 会被浏览器拆开） */
    if (/^\s*\{\{\s*(信息栏|infobox|信息框|导航框|navbox)(?=\s|\||\}\}|$)/i.test(line)) {
      let depth = 0, j = i;
      do {
        const opens = (lines[j].match(/\{\{/g) || []).length;
        const closes = (lines[j].match(/\}\}/g) || []).length;
        depth += opens - closes;
        j++;
      } while (depth > 0 && j < lines.length);
      const out = renderInline(lines.slice(i, j).join('\n'), ctx);
      if (out && out.trim()) html += out;
      i = j;
      continue;
    }

    /* 独占一行的模板 = 块级（信息栏 / 导航框 / 目录） */
    if (/^\s*\{\{/.test(line) && /\}\}\s*$/.test(line)) {
      const before = ctx.infobox;
      const out = renderInline(line, ctx);
      if (out && out.trim()) html += '<div class="wiki-template-block">' + out + '</div>';
      if (ctx.infobox !== before) { /* 信息栏已收进 ctx.infobox */ }
      i++; continue;
    }

    /* 段落 */
    const buf = [];
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) break;
      if (/^(={1,6})\s*.+\1\s*$/.test(l)) break;
      if (/^\{\|/.test(l) || (/^[*#;:]/.test(l) && !isMdBoldLine(l)) || /^-{4,}\s*$/.test(l.trim()) || /^>\s?/.test(l) || isBlockHtml(l)) break;
      if (/^\s*\{\{/.test(l) && /\}\}\s*$/.test(l)) break;
      buf.push(l); i++;
    }
    if (buf.length) {
      const text = buf.join(' ').trim();
      if (text) html += '<p>' + renderInline(text, ctx) + '</p>';
      else i++;
    } else {
      i++;
    }
  }
  return html;
}

/* ---------- 对外 ---------- */
export function renderWiki(source, opts = {}) {
  const ctx = {
    slug: opts.slug || '',
    title: opts.title || '',
    refs: [],
    refMap: {},
    toc: [],
    categories: [],
    usedIds: {},
    infobox: ''
  };
  let src = String(source == null ? '' : source).replace(/\r\n?/g, '\n');
  src = src.replace(/^\s*<!--\s*wiki(?:text)?\s*-->\s*/i, '');
  let html = renderBlocks(src.split('\n'), ctx);
  html = html.replace(/<p>\s*<\/p>/g, '').trim();

  const refsHtml = renderRefs(ctx);
  html = html.replace(/<references\s*\/?>(?:<\/references>)?/gi, refsHtml);
  html = html.replace(/__WIKI_TOC__/g, '');
  if (refsHtml && html.indexOf('wiki-references') < 0) {
    html += '<h2 id="注释">注释</h2>' + refsHtml;
    ctx.toc.push({ level: 2, id: '注释', text: '注释' });
  }

  return {
    html: html,
    infobox: ctx.infobox,
    toc: ctx.toc,
    categories: ctx.categories.concat(
      (Array.isArray(opts.tags) ? opts.tags : []).filter(t => t && t !== '百科' && ctx.categories.indexOf(t) < 0)
    ),
    refs: ctx.refs
  };
}

/* 老 HTML 正文（没有 <!--wiki--> 标记）：只做“套壳”所需的最小加工 */
export function decorateWikiHtml(html, opts = {}) {
  let body = String(html || '');
  /* 老正文里大量 <p><br></p> 是当年富文本留下的空行；百科版式行距大，留着会变成一片空白 */
  body = body.replace(/<p>\s*(?:<br\s*\/?>|&nbsp;|\s)*<\/p>/gi, '');
  let infobox = '';
  const tableM = body.match(/<table[^>]*class="[^"]*infobox[^"]*"[^>]*>[\s\S]*?<\/table>/i);
  if (tableM) {
    infobox = tableM[0];
    body = body.replace(tableM[0], '');
  }
  const toc = [];
  const used = {};
  body = body.replace(/<h([2-4])([^>]*)>([\s\S]*?)<\/h\1>/gi, (m, lv, attrs, inner) => {
    const level = parseInt(lv, 10);
    if (level < 2) return m;
    let id = (attrs.match(/id\s*=\s*["']([^"']+)/i) || [])[1] || slugifyHeading(stripTags(inner));
    let uniq = id, n = 2;
    while (used[uniq]) { uniq = id + '-' + n; n++; }
    used[uniq] = 1;
    toc.push({ level, id: uniq, text: stripTags(inner) });
    const ed = opts.slug
      ? '<span class="wiki-ed"><a href="/blog?edit=' + encodeURIComponent(opts.slug) + '&amp;section=' + encodeURIComponent(uniq) + '">编辑</a></span>'
      : '';
    return '<h' + level + ' id="' + uniq + '">' + inner + ed + '</h' + level + '>';
  });
  const cats = (opts.tags || []).filter(t => t && t !== '百科');
  return { html: body.trim(), infobox, toc, categories: cats };
}

/* 给浏览器预览用：把 toc 渲染成目录 HTML（服务端也直接用这个，保证两边一致） */
export function renderToc(toc) {
  if (!toc || !toc.length) return '';
  const min = Math.min.apply(null, toc.map(t => t.level));
  let html = '<div class="wiki-toc-head"><span>目录</span><button type="button" class="wiki-toc-toggle" aria-label="收起目录">[收起]</button></div><div class="wiki-toc-body"><ol>';
  toc.forEach(t => {
    const depth = Math.max(0, t.level - min);
    html += '<li class="wiki-toc-lv' + Math.min(depth, 2) + '"><a href="#' + t.id + '">' + escapeHtml(t.text) + '</a></li>';
  });
  html += '</ol></div>';
  return html;
}

/* 给浏览器预览用：信息栏 + 目录 + 分类的整块右侧栏 */
export function renderRail(data) {
  return (data.infobox ? '<div class="wiki-rail-card wiki-rail-infobox">' + data.infobox + '</div>' : '') +
    (data.toc && data.toc.length ? '<nav class="wiki-rail-card wiki-toc" aria-label="目录">' + renderToc(data.toc) + '</nav>' : '');
}

if (typeof window !== 'undefined') {
  window.WikiText = { renderWiki, renderInline, decorateWikiHtml, renderToc, renderRail, escapeHtml, slugifyHeading };
}
