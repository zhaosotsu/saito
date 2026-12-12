/* ===== 百科正文 HTML → wikitext 反向转换器（2026-11-12） =====
   为什么需要它
   百科正文有两种存法：以 `<!--wiki-->` 开头的 wikitext（写稿器产出的），或者渲染后的
   HTML（历史遗留 + 原位编辑保存后的）。原位编辑直接改 DOM，保存下来的必然是 HTML，
   但「编辑本页 / 源码视图」和下一次渲染仍然需要 wikitext，所以保存时顺手生成一份镜像
   （KV `wt:<slug>`）。HTML 是真相，wikitext 只是镜子。

   方言必须和 assets/js/wiki-parser.js 一一对齐：那边改语法，这边必须跟着改，
   并且跑一遍 _diag/roundtrip.mjs（wikitext → 渲染 → 转回 → 再渲染，两次 HTML 必须一致）。

   原则：能无损表达就转成 wikitext；转不了的裸 HTML 块原样保留。
   宁可在源码里留一段 HTML，也绝不静默丢掉内容。
*/

/* ---------- 小工具 ---------- */

/* 解析出来的 HTML 里文本已经被 escapeHtml 处理过，转回 wikitext 前要还原，
   否则 `&amp;` 会被再转义一次变成 `&amp;amp;`。 */
function decodeEntities(s) {
  return String(s == null ? '' : s).replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/gi, function (m, k) {
    switch (String(k).toLowerCase()) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'nbsp': return ' ';
      case '#39': case '#x27': return "'";
      default: return m;
    }
  });
}

function attrOf(attrs, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(attrs || '');
  if (!m) return '';
  return decodeEntities(m[2] != null ? m[2] : (m[3] != null ? m[3] : (m[4] || '')));
}

/* 找到与 openEnd 处开启的 <tag> 配对的闭合标签。
   只数同名标签的深度，够用（div 里套 div、p 里套 span 都能处理）。 */
function elementEnd(s, openEnd, tag) {
  const re = new RegExp('<(/?)' + tag + '\\b([^>]*)>', 'gi');
  re.lastIndex = openEnd;
  let depth = 1, m;
  while ((m = re.exec(s))) {
    if (m[1] === '/') {
      depth--;
      if (depth <= 0) return { innerEnd: m.index, end: m.index + m[0].length };
    } else if (!/\/\s*$/.test(m[2] || '')) {
      depth++;
    }
  }
  return { innerEnd: s.length, end: s.length };
}

/* <li>/<dt>/<dd> 的配对要跳过内层嵌套的 <ul>/<ol>/<dl>，
   否则 `<li>a<ul><li>b</li></ul></li>` 会在内层 </li> 处提前收尾。 */
function itemEnd(s, openEnd) {
  const re = /<(\/?)(li|ul|ol|dl|dt|dd)\b[^>]*>/gi;
  re.lastIndex = openEnd;
  let listDepth = 0, m;
  while ((m = re.exec(s))) {
    const closing = m[1] === '/';
    const t = m[2].toLowerCase();
    if (t === 'li' || t === 'dt' || t === 'dd') {
      if (listDepth === 0) {
        /* 闭合 = 这一项结束；再遇到同层开标签说明上一项没闭合，就地收尾 */
        return { innerEnd: m.index, end: m.index + (closing ? m[0].length : 0) };
      }
      continue;
    }
    if (!closing) listDepth++;
    else if (listDepth > 0) listDepth--;
  }
  return { innerEnd: s.length, end: s.length };
}

/* 段落行首如果是 wikitext 的块级标记（列表 / 标题 / 引用 / 预格式化 / 模板），
   再渲染一次就会被当成语法吃掉。塞一个空的 nowiki 占位，渲染结果是空串，HTML 不变。 */
function guardLine(line) {
  const t = String(line || '');
  if (!t) return t;
  if (/^[\s*#;:=><{]/.test(t)) return '<nowiki></nowiki>' + t;
  return t;
}

/* 模板参数 / 链接文字里出现裸竖线会把语法拆坏，这种行内就别硬转，原样留 HTML。 */
function hasPipe(s) {
  return /\|/.test(String(s == null ? '' : s));
}

/* ---------- 行内 ---------- */

const VOID_TAGS = /^(br|img|hr|input|meta|link|source|track|wbr|col|area|base|embed|param)$/;

function inlineConv(html, ctx) {
  const s = String(html == null ? '' : html);
  let out = '', i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { out += decodeEntities(s.slice(i)); break; }
    if (lt > i) out += decodeEntities(s.slice(i, lt));
    const rest = s.slice(lt);

    if (rest.slice(0, 4) === '<!--') {
      const e = rest.indexOf('-->');
      if (e < 0) { out += '&lt;'; i = lt + 1; continue; }
      i = lt + e + 3;
      continue;
    }

    const tm = /^<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/.exec(rest);
    if (!tm) { out += '&lt;'; i = lt + 1; continue; }
    const closing = tm[1] === '/';
    const tag = tm[2].toLowerCase();
    const attrs = tm[3] || '';
    const openLen = tm[0].length;

    if (closing) { out += decodeEntities(tm[0]); i = lt + openLen; continue; }

    if (VOID_TAGS.test(tag) || /\/\s*$/.test(attrs)) {
      out += voidInline(tag, attrs, ctx);
      i = lt + openLen;
      continue;
    }

    const e = elementEnd(s, lt + openLen, tag);
    const inner = s.slice(lt + openLen, e.innerEnd);
    out += elementInline(tag, attrs, inner, ctx);
    i = e.end;
  }
  return out;
}

function voidInline(tag, attrs, ctx) {
  if (tag === 'br') return '<br>';
  if (tag === 'img') {
    const cls = attrOf(attrs, 'class');
    const src = attrOf(attrs, 'src');
    if (/wiki-file/.test(cls) && src) {
      const alt = attrOf(attrs, 'alt');
      return '[[' + '文件:' + src + (alt ? '|' + alt : '') + ']]';
    }
  }
  return '<' + tag + attrs + '>';
}

function elementInline(tag, attrs, inner, ctx) {
  const cls = attrOf(attrs, 'class');
  const style = attrOf(attrs, 'style');
  const conv = (x) => inlineConv(x, ctx);
  const raw = () => '<' + tag + attrs + '>' + inner + '</' + tag + '>';

  switch (tag) {
    case 'strong': case 'b': {
      /* 粗斜体是 <strong><em>…</em></strong>，要在转换之前认出来，否则会退化成裸 HTML */
      const emRaw = /^<em\b[^>]*>([\s\S]*)<\/em>$/i.exec(inner.trim());
      if (emRaw) {
        const t = conv(emRaw[1]);
        if (t.trim() && t.indexOf("'") < 0) return "'''''" + t + "'''''";
      }
      const t = conv(inner);
      if (!t.trim()) return '';
      /* 粗体 / 斜体用 ' 标记，正文里带英文撇号时正则 `'''([^']+)'''` 会配不上，
         这种情况退回裸 HTML —— 渲染结果完全一样。 */
      if (t.indexOf("'") >= 0) return raw();
      return "'''" + t + "'''";
    }
    case 'em': case 'i': {
      const t = conv(inner);
      if (!t.trim()) return '';
      if (t.indexOf("'") >= 0) return raw();
      return "''" + t + "''";
    }
    case 'span': {
      if (/\bwiki-ed\b/.test(cls)) return '';
      if (/\bwiki-tpl-unknown\b/.test(cls)) {
        const title = attrOf(attrs, 'title');
        if (title) return title;
      }
      if (/\bwiki-hide\b/.test(cls)) return tpl('黑幕', [conv(inner)], raw());
      const lang = attrOf(attrs, 'lang');
      if (lang) return tpl('lang', [lang, conv(inner)], raw());
      if (/\bcolor\s*:/i.test(style)) {
        const c = (/color\s*:\s*([^;]+)/i.exec(style) || [])[1] || '';
        return tpl('color', [c.trim(), conv(inner)], raw());
      }
      if (/\bbackground\s*:/i.test(style)) {
        const c = (/background\s*:\s*([^;]+)/i.exec(style) || [])[1] || '';
        return tpl('背景色', [c.trim().replace(/;padding:.*$/, ''), conv(inner)], raw());
      }
      if (/font-size\s*:/i.test(style)) {
        const c = (/font-size\s*:\s*([^;]+)/i.exec(style) || [])[1] || '';
        return tpl('fontsize', [c.trim(), conv(inner)], raw());
      }
      return raw();
    }
    case 'a': {
      const href = attrOf(attrs, 'href');
      const text = conv(inner);
      if (/\bwiki-extlink\b/.test(cls)) {
        if (!href) return text;
        return '[' + href + (text && text !== href ? ' ' + text : '') + ']';
      }
      if (/\bwiki-event\b/.test(cls)) {
        const k = attrOf(attrs, 'data-k') || qParam(href, 'q');
        if (k) return '[[' + (hasPipe(text) ? '' : '事件:' + k + (text && text !== k ? '|' + text : '')) + ']]';
        return text;
      }
      if (/\bwiki-searchlink\b/.test(cls)) {
        const q = qParam(href, 'q');
        if (q) return '[[' + q + (text && text !== q ? '|' + text : '') + ']]';
        return text;
      }
      if (/\bwiki-ilink\b/.test(cls)) {
        const m = /^\/blog\/(.+)$/.exec(href || '');
        if (m) {
          let slug = m[1];
          try { slug = decodeURIComponent(slug); } catch (err) { /* 保持原样 */ }
          return '[[' + '文章:' + slug + (text && text !== slug ? '|' + text : '') + ']]';
        }
        if (/^https?:\/\//i.test(href || '')) return '[' + href + (text && text !== href ? ' ' + text : '') + ']';
        return text;
      }
      return raw();
    }
    case 'ruby': {
      const rt = /<rt[^>]*>([\s\S]*?)<\/rt>/i.exec(inner);
      if (!rt) return raw();
      const base = conv(inner.replace(/<rt[^>]*>[\s\S]*?<\/rt>/i, ''));
      return tpl('ruby', [base, conv(rt[1])], raw());
    }
    case 'sup': {
      if (/\bwiki-ref\b/.test(cls)) return refOf(attrs, ctx);
      return raw();
    }
    case 'del': case 's': case 'strike': return tpl('删除线', [conv(inner)], raw());
    case 'u': case 'ins': return tpl('下划线', [conv(inner)], raw());
    case 'small': return tpl('小', [conv(inner)], raw());
    case 'big': return tpl('大', [conv(inner)], raw());
    case 'abbr': {
      const title = attrOf(attrs, 'title');
      return title ? tpl('abbr', [title, conv(inner)], raw()) : raw();
    }
    case 'code': case 'kbd': case 'samp': case 'tt': case 'mark': case 'sub':
      return raw();
    default:
      return raw();
  }
}

/* 输出一个模板；参数里带竖线会拆坏语法，就近退回 fallback（裸 HTML）。 */
function tpl(name, args, fallback) {
  for (let i = 0; i < args.length; i++) if (hasPipe(args[i])) return fallback == null ? null : fallback;
  const flat = args.filter(function (a) { return a != null && a !== ''; });
  if (!flat.length) return '';
  return '{{' + name + '|' + flat.join('|') + '}}';
}

function qParam(href, key) {
  const m = new RegExp('[?&]' + key + '=([^&#]*)').exec(href || '');
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (err) { return m[1]; }
}

/* 脚注：<sup class="wiki-ref" id="cite_ref-x"><a href="#cite_note-x">[n]</a></sup>
   → <ref>正文</ref> / <ref name="x">正文</ref> / 同名后续 <ref name="x"/> */
function refOf(attrs, ctx) {
  const id = attrOf(attrs, 'id') || '';
  const suffix = id.replace(/^cite_ref-/, '');
  const noteId = 'cite_note-' + suffix;
  const content = ctx.refs.get(noteId);
  let name = '';
  if (!/^\d+$/.test(suffix)) {
    try { name = decodeURIComponent(suffix); } catch (err) { name = suffix; }
  }
  if (content == null) {
    /* 找不到对应的注释条目（可能被人删过），至少不要把编号丢掉 */
    return '<ref' + (name ? ' name="' + name + '"' : '') + '></ref>';
  }
  const prepared = /(?:name|group)\s*=\s*["']/.test(content) ? content : content;
  ctx.usedNamed = ctx.usedNamed || {};
  const key = name || ('#' + suffix);
  if (name && ctx.usedNamed[key]) return '<ref name="' + name + '"/>';
  if (name) ctx.usedNamed[key] = 1;
  const body = inlineConv(prepared, ctx);
  return '<ref' + (name ? ' name="' + name + '"' : '') + '>' + body + '</ref>';
}

/* ---------- 块级 ---------- */

function blocksConv(html, ctx) {
  const s = String(html == null ? '' : html);
  const parts = [];
  let i = 0;
  while (i < s.length) {
    const ws = /^[\s\uFEFF]+/.exec(s.slice(i));
    if (ws && ws[0].length) {
      i += ws[0].length;
      if (i >= s.length) break;
    }
    if (s.slice(i, i + 4) === '<!--') {
      const e = s.indexOf('-->', i);
      if (e < 0) break;
      parts.push(s.slice(i, e + 3));
      i = e + 3;
      continue;
    }
    const tm = /^<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/.exec(s.slice(i));
    if (!tm) {
      const nx = s.indexOf('<', i);
      const chunk = s.slice(i, nx < 0 ? s.length : nx);
      if (chunk.trim()) parts.push(guardLine(inlineConv(chunk, ctx).trim()));
      i = nx < 0 ? s.length : nx;
      continue;
    }
    const tag = tm[1].toLowerCase();
    const attrs = tm[2] || '';
    const openEnd = i + tm[0].length;

    if (VOID_TAGS.test(tag) && tag === 'hr') { parts.push('----'); i = openEnd; continue; }

    /* 脚注落点：渲染器原样输出 <references/>，转回去也必须是这一行 */
    if (tag === 'references') {
      if (/\/\s*$/.test(attrs)) { parts.push('<references/>'); i = openEnd; continue; }
      const e = elementEnd(s, openEnd, tag);
      parts.push('<references/>');
      i = e.end;
      continue;
    }

    if (/^h[2-6]$/.test(tag)) {
      const e = elementEnd(s, openEnd, tag);
      const text = inlineConv(s.slice(openEnd, e.innerEnd), ctx).trim();
      const lv = '='.repeat(parseInt(tag.slice(1), 10));
      if (text) parts.push(lv + ' ' + text + ' ' + lv);
      i = e.end;
      continue;
    }

    if (tag === 'p') {
      const e = elementEnd(s, openEnd, tag);
      const text = inlineConv(s.slice(openEnd, e.innerEnd), ctx).trim();
      if (text) parts.push(guardLine(text));
      i = e.end;
      continue;
    }

    if (tag === 'ul' || tag === 'ol' || tag === 'dl') {
      const e = elementEnd(s, openEnd, tag);
      const lines = [];
      walkList(s.slice(openEnd, e.innerEnd), tag, 1, lines, ctx);
      if (lines.length) parts.push(lines.join('\n'));
      i = e.end;
      continue;
    }

    if (tag === 'blockquote') {
      const e = elementEnd(s, openEnd, tag);
      const inner = blocksConv(s.slice(openEnd, e.innerEnd), ctx);
      const quoted = inner.split('\n').map(function (l) { return l ? '> ' + l : '>'; }).join('\n');
      if (quoted.trim()) parts.push(quoted);
      i = e.end;
      continue;
    }

    if (tag === 'pre') {
      const e = elementEnd(s, openEnd, tag);
      const body = decodeEntities(s.slice(openEnd, e.innerEnd)).replace(/\s+$/, '');
      const indented = body.split('\n').map(function (l) { return ' ' + l; }).join('\n');
      if (indented.trim()) parts.push(indented);
      i = e.end;
      continue;
    }

    if (tag === 'figure') {
      const e = elementEnd(s, openEnd, tag);
      const inner = s.slice(openEnd, e.innerEnd);
      const m = /<(img|audio|video)\b([^>]*)>/i.exec(inner);
      if (m) {
        const kind = m[1].toLowerCase();
        const src = attrOf(m[2], 'src');
        if (src) parts.push((kind === 'img' ? 'i: ' : kind === 'audio' ? 'a: ' : 'v: ') + src);
        i = e.end;
        continue;
      }
      parts.push('<' + tag + attrs + '>' + inner + '</' + tag + '>');
      i = e.end;
      continue;
    }

    if (tag === 'div') {
      const e = elementEnd(s, openEnd, tag);
      const inner = s.slice(openEnd, e.innerEnd);
      const out = divConv(attrs, inner, ctx);
      if (out != null) { if (out.trim()) parts.push(out); }
      else parts.push('<' + tag + attrs + '>' + inner + '</' + tag + '>');
      i = e.end;
      continue;
    }

    /* 其余块级裸 HTML（div 之外的 section / iframe / table / style …）原样保留 */
    if (/^(table|section|nav|details|iframe|video|audio|style|script|aside|header|footer|form)$/.test(tag)) {
      const e = elementEnd(s, openEnd, tag);
      parts.push('<' + tag + attrs + '>' + s.slice(openEnd, e.innerEnd) + '</' + tag + '>');
      i = e.end;
      continue;
    }

    /* 顶层的行内标签：并进一个段落 */
    const nx = nextBlockStart(s, i);
    const chunk = s.slice(i, nx < 0 ? s.length : nx);
    const text = inlineConv(chunk, ctx).trim();
    if (text) parts.push(guardLine(text));
    i = nx < 0 ? s.length : nx;
  }
  return parts.join('\n\n').trim();
}

function nextBlockStart(s, from) {
  const re = /<(h[2-6]|p|ul|ol|dl|blockquote|table|figure|pre|div|section|nav|details|iframe|video|audio|style|script)\b/gi;
  re.lastIndex = from + 1;
  const m = re.exec(s);
  return m ? m.index : -1;
}

function divConv(attrs, inner, ctx) {
  const cls = attrOf(attrs, 'class');
  if (/\bwiki-table-wrap\b/.test(cls)) return tableConv(inner, ctx);
  if (/\bwiki-navbox\b/.test(cls)) return navboxConv(inner, ctx);
  if (/\bwiki-center\b/.test(cls)) {
    const r = tpl('center', [inlineConv(inner, ctx)]);
    return r == null ? null : r;
  }
  if (/\bwiki-hatnote\b/.test(cls)) {
    const text = inlineConv(inner, ctx).trim();
    const main = /^主条目：\s*([\s\S]*)$/.exec(text);
    if (main) { const r = tpl('main', [main[1]]); return r == null ? null : r; }
    const see = /^参见：\s*([\s\S]*)$/.exec(text);
    if (see) { const r = tpl('see also', [see[1]]); return r == null ? null : r; }
    return null;
  }
  if (/\bwiki-template-block\b/.test(cls)) {
    /* 独占一行的模板会被包一层 div；里面如果还能还原成单个模板就取出来，否则整块留 HTML */
    const text = blocksConv(inner, ctx).trim();
    if (/^\{\{[\s\S]*\}\}$/.test(text)) return text;
    return null;
  }
  if (/clear\s*:\s*both/i.test(attrOf(attrs, 'style'))) return '{{clear}}';
  return null;
}

/* 表格：{|
   |+ 说明
   ! 表头 !! 表头
   |-
   | 单元格 || 单元格
   |}  */
function tableConv(html, ctx) {
  const s = String(html || '');
  const tm = /<table\b([^>]*)>/i.exec(s);
  if (!tm) return null;
  const tableAttrs = tm[1] || '';
  const tableStart = tm.index + tm[0].length;
  const te = elementEnd(s, tableStart, 'table');
  const body = s.slice(tableStart, te.innerEnd);

  const cls = attrOf(tableAttrs, 'class');
  const extra = cls.split(/\s+/).filter(function (c) { return c && c !== 'wikitable'; });
  const lines = ['{| class="wikitable' + (extra.length ? ' ' + extra.join(' ') : '') + '"'];

  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm, rowIdx = 0;
  while ((rm = rowRe.exec(body))) {
    const rowHtml = rm[1];
    const cells = [];
    const cellRe = /<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let cm;
    while ((cm = cellRe.exec(rowHtml))) cells.push({ tag: cm[1].toLowerCase(), attrs: cm[2] || '', text: cm[3] });
    if (!cells.length) continue;
    const allTh = cells.every(function (c) { return c.tag === 'th'; });
    if (allTh && rowIdx === 0) {
      lines.push('! ' + cells.map(function (c) { return cellText(c, ctx); }).join(' !! '));
    } else {
      lines.push('|-');
      lines.push('| ' + cells.map(function (c) { return cellText(c, ctx); }).join(' || '));
    }
    rowIdx++;
  }
  lines.push('|}');
  return lines.join('\n');
}

function cellText(cell, ctx) {
  let text = inlineConv(cell.text, ctx).trim();
  /* 单元格里的块级 HTML（列表 / 表格）用 wikitext 表达不了，整格退回裸 HTML */
  if (/<(ul|ol|dl|table|div|p)\b/i.test(text)) text = cell.text.trim();
  const attrs = (cell.attrs || '').trim();
  if (attrs && /\b(colspan|rowspan|style|class|align|scope)\s*=/i.test(attrs) && !/^(th|td)$/i.test(attrs)) {
    return attrs + ' | ' + text;
  }
  return text;
}

/* 导航框：{{导航框|标题=…|分组1=…|列表1=…}} */
function navboxConv(html, ctx) {
  const s = String(html || '');
  const titleM = /<div class="wiki-navbox-title">([\s\S]*?)<\/div>/i.exec(s);
  const title = titleM ? inlineConv(titleM[1], ctx).trim() : '';
  const lines = ['{{导航框'];
  if (title) lines.push('| 标题 = ' + title);
  const rowRe = /<tr>\s*<th class="wiki-navbox-group">([\s\S]*?)<\/th>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/gi;
  let m, n = 0;
  while ((m = rowRe.exec(s))) {
    n++;
    lines.push('| 分组' + n + ' = ' + inlineConv(m[1], ctx).trim());
    lines.push('| 列表' + n + ' = ' + inlineConv(m[2], ctx).trim());
  }
  lines.push('}}');
  if (!n && !title) return null;
  return lines.join('\n');
}

/* 列表：<ul><li>…</li></ul> → * …；<ol> → #；<dl> → ; / : */
function walkList(html, container, depth, lines, ctx) {
  const s = String(html || '');
  const re = /<(li|dt|dd)\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(s))) {
    const tag = m[1].toLowerCase();
    const openEnd = m.index + m[0].length;
    const e = itemEnd(s, openEnd);
    const itemInner = s.slice(openEnd, e.innerEnd);
    const nestedM = /<(ul|ol|dl)\b/i.exec(itemInner);
    let own = itemInner, nested = '';
    if (nestedM) { own = itemInner.slice(0, nestedM.index); nested = itemInner.slice(nestedM.index); }
    const ch = tag === 'dt' ? ';' : tag === 'dd' ? ':' :
      (container === 'ol' ? '#' : '*');
    const text = inlineConv(own, ctx).trim();
    if (text) lines.push('*'.repeat(0) + ch.repeat(depth) + ' ' + text);
    if (nested) {
      const nt = (/<(ul|ol|dl)\b/i.exec(nested) || [])[1] || 'ul';
      walkList(nested, nt.toLowerCase(), depth + 1, lines, ctx);
    }
    if (e.end <= m.index) re.lastIndex = openEnd;
    else re.lastIndex = e.end;
  }
}

/* ---------- 对外 ---------- */

/**
 * 把渲染后的百科正文 HTML 转回 wikitext。
 * @param {string} html 文章正文 HTML（`.wiki-body` 的 innerHTML）
 * @param {object} [opts]
 * @param {string[]} [opts.categories] 显式 [[分类:…]]（HTML 里已被渲染器吃掉，只能外部补回）
 * @returns {string} wikitext（不含 `<!--wiki-->` 前缀）
 */
export function htmlToWikitext(html, opts) {
  const options = opts || {};
  /* ★ 先剥掉渲染期注入的东西：tts.js 会往每个 p / h2 / li 里塞一颗「朗读」按钮，
     那是运行时 UI，不属于正文。不剥掉的话镜像里会混进 <button><svg> 并且越存越多。 */
  const src = String(html == null ? '' : html)
    .replace(/<button\b[^>]*class\s*=\s*"[^"]*\bread-btn\b[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '');
  const ctx = { refs: collectRefs(src), usedNamed: {} };

  let body = htmlToBody(src, ctx);

  /* 分类在渲染时被 renderInternalLink 吃进 ctx.categories，HTML 里看不到，从外部补 */
  const cats = Array.isArray(options.categories) ? options.categories.filter(Boolean) : [];
  if (cats.length) {
    const lines = cats.map(function (c) { return '[[分类:' + String(c).trim() + ']]'; });
    body = (body ? body + '\n\n' : '') + lines.join('\n');
  }
  return body.trim();
}

/* 单独导出：正文里如果没有 <references/> 落点，把注释表也转成 <references/> */
function htmlToBody(html, ctx) {
  /* 注释表单独摘出来，换成 <references/> 占位，这样再渲染一次仍然落在同一处 */
  const olRe = /<ol class="wiki-references">[\s\S]*?<\/ol>/i;
  let body = html;
  const m = olRe.exec(body);
  if (m) {
    /* 注释表前面通常是一行 <h2 id="注释">；<references/> 自己会带标题，别重复 */
    body = body.slice(0, m.index) + '<references/>' + body.slice(m.index + m[0].length);
  }
  return blocksConv(body, ctx);
}

/* 从 <ol class="wiki-references"> 里收集每一条注释正文 */
function collectRefs(html) {
  const map = new Map();
  const m = /<ol class="wiki-references">([\s\S]*?)<\/ol>/i.exec(html);
  if (!m) return map;
  const liRe = /<li\b([^>]*)>([\s\S]*?)<\/li>/gi;
  let lm;
  while ((lm = liRe.exec(m[1]))) {
    const id = attrOf(lm[1], 'id');
    if (!id) continue;
    const inner = lm[2].replace(/<a class="wiki-ref-back"[\s\S]*?<\/a>/i, '').trim();
    map.set(id, inner);
  }
  return map;
}

if (typeof window !== 'undefined') {
  window.WikiH2W = { htmlToWikitext: htmlToWikitext };
}
