/* ===== 百科 wikitext 体检（2026-11-12）=====
   为什么需要：批量写条目时，真正让人返工的不是「写得不好」，而是四种静默失败——
     ① 渲染崩掉（{{ }} 或 <ref> 没闭合，整段被吞）；
     ② 渲染「成功」但内容丢了（<ref name="x"/> 写在定义之前，角标直接不出现）；
     ③ 模板名手滑（{{导航}} 之类），页面里变成一枚黄色小标；
     ④ 事实没来源，或者信息栏标题写得跟正文对不上。
   这些在页面上都「看起来还行」，人工抽查看不出来。这里用确定性的规则先把它们挡住。

   单独跑：node tools/wiki-lint.mjs [--slug 177] [--full]
   被 tools/wiki-batch.mjs 引用时用 lintWiki()。
*/
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/* 解析器认得的所有模板名（小写比较，见 assets/js/wiki-parser.js 的 renderTemplate）。
   新增模板时必须同步这里，否则条目会被自己判成「未知模板」。 */
const KNOWN_TEMPLATES = new Set([
  '信息栏', 'infobox', '信息框', '导航框', 'navbox',
  'ruby', '注音', '振假名', '振り仮名',
  'lang', '语言', 'color', '颜色', 'colour', '背景色', 'bgcolor',
  '黑幕', 'hide', 'spoiler', '隐藏', '删除线', 'del', 'strike',
  '下划线', 'u', '强调', 'strong', '粗体', '小', 'small', '大', 'big',
  'abbr', 'tooltip', '提示', 'reflist', 'references', '参考文献', '脚注',
  'toc', '目录', 'clear', '清除浮动', 'center', '居中',
  'main', '主条目', '主页面', 'see also', '参见', '另见',
  'quote', '引用', '引文', 'fontsize', '字号'
]);

const INFOBOX_NAMES = ['信息栏', '信息框', 'infobox'];
const NAVBOX_NAMES = ['导航框', 'navbox'];

/* ---------- 小工具 ---------- */

/** 把 <!-- … --> 的内容替换成等长空格，保留换行，这样行号不会错位。 */
function maskComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** 字符下标 → 行号（1 起）。 */
function makeLineOf(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  return (idx) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= idx) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** 顶层切分：只在括号深度为 0 的 sep 处断开。 */
function splitTopLevel(str, sep) {
  const out = [];
  let cur = '', depth = 0;
  for (let i = 0; i < str.length; i++) {
    const two = str.slice(i, i + 2);
    if (two === '{{' || two === '[[') { depth++; cur += two; i++; continue; }
    if (two === '}}' || two === ']]') { depth--; cur += two; i++; continue; }
    if (str[i] === sep && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += str[i];
  }
  out.push(cur);
  return out;
}

/** 扫出所有模板（含嵌套），顺便给出名字。 */
function scanTemplates(masked) {
  const found = [];
  const stack = [];
  for (let i = 0; i < masked.length - 1; i++) {
    if (masked[i] === '{' && masked[i + 1] === '{') {
      stack.push({ start: i });
      i++;
      continue;
    }
    if (masked[i] === '}' && masked[i + 1] === '}') {
      const open = stack.pop();
      if (!open) continue;
      const head = masked.slice(open.start + 2, Math.min(open.start + 2 + 40, i));
      const name = head.split(/[|}\n]/)[0].trim();
      found.push({
        start: open.start,
        end: i + 2,
        depth: stack.length,
        name,
        key: name.replace(/^template\s*:\s*/i, '').toLowerCase(),
        body: masked.slice(open.start + 2, i)
      });
      i++;
    }
  }
  return found;
}

/** 从信息栏模板里取顶层参数 key（分组1 / 内容1 这类）。 */
function templateParams(tpl) {
  const parts = splitTopLevel(tpl.body, '|');
  const names = [];
  const positional = [];
  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf('=');
    if (eq > 0) {
      const k = parts[i].slice(0, eq).trim();
      if (k && k.length <= 24 && !/[\[\]{}<>|]/.test(k)) names.push(k);
      else positional.push(parts[i]);
    } else if (parts[i].trim()) positional.push(parts[i]);
  }
  return { names, positional };
}

/* ---------- 主检查 ---------- */

/**
 * @param {object} o
 * @param {string} o.slug     条目 slug（用于 meta 比对、图片路径）
 * @param {string} o.content  wikitext 全文
 * @param {object} [o.meta]   <slug>.json 的内容
 * @param {(p:string)=>boolean} [o.fileExists] 传入则检查 /assets/… 本地图片是否存在
 * @returns {{level:'error'|'warn', code:string, line:number, msg:string}[]}
 */
export function lintWiki({ slug, content, meta, fileExists }) {
  const issues = [];
  const add = (level, code, line, msg) => issues.push({ level, code, line, msg });

  const src = String(content == null ? '' : content).replace(/\r\n/g, '\n');
  const masked = maskComments(src);
  const lines = masked.split('\n');
  const rawLines = src.split('\n');
  const lineOf = makeLineOf(masked);

  /* 1. 编码 / 体积 */
  if (src.charCodeAt(0) === 0xfeff) add('error', 'BOM', 1, '文件开头有 BOM，整条目会被当成 HTML 处理，请存成无 BOM 的 UTF-8');
  if (src.length > 400000) add('error', 'SIZE', 1, `正文 ${src.length} 字符，超过接口上限 400KB`);

  /* 2. <!--wiki--> 头 */
  const firstIdx = rawLines.findIndex((l) => l.trim());
  if (firstIdx < 0 || !/^\s*<!--\s*wiki(?:text)?\s*-->\s*$/i.test(rawLines[firstIdx] || '')) {
    add('error', 'HEADER', firstIdx + 1 || 1, '第一行必须是 <!--wiki-->，否则服务端按 HTML 渲染（模板、<ref>、信息栏全部失效）');
  } else {
    const dup = rawLines.slice(0, firstIdx + 3).filter((l) => /^\s*<!--\s*wiki(?:text)?\s*-->\s*$/i.test(l)).length;
    if (dup > 1) add('warn', 'HEADER-DUP', firstIdx + 1, `开头有 ${dup} 个 <!--wiki--> 标记，多余的那几行删掉`);
  }

  /* 3. 花括号平衡（模板没闭合 = 后面整段被吞） */
  const open = (masked.match(/\{\{/g) || []).length;
  const close = (masked.match(/\}\}/g) || []).length;
  if (open !== close) {
    const at = open > close ? masked.lastIndexOf('{{') : masked.indexOf('}}');
    add('error', 'BRACE', lineOf(Math.max(0, at)), `{{ 与 }} 数量不等（${open} vs ${close}）：模板没闭合，后面内容会被整段吞掉`);
  }

  /* 4. 内链平衡 */
  const lb = (masked.match(/\[\[/g) || []).length;
  const rb = (masked.match(/\]\]/g) || []).length;
  if (lb !== rb) add('error', 'LINK-BRACE', 1, `[[ 与 ]] 数量不等（${lb} vs ${rb}）`);

  /* 5. 模板：未知名字 / 结构 */
  const templates = scanTemplates(masked);
  const unknown = new Map();
  for (const t of templates) {
    if (!t.key) continue;
    if (!KNOWN_TEMPLATES.has(t.key)) {
      const k = t.key + '|' + lineOf(t.start);
      if (!unknown.has(k)) unknown.set(k, t);
    }
  }
  for (const t of unknown.values()) {
    add('error', 'TPL-UNKNOWN', lineOf(t.start), `未知模板 {{${t.name}}}：页面上会变成一枚黄色小标（名字拼错？不是 {{${t.name}}} 而是信息栏 / 导航框 / ruby / lang …）`);
  }

  /* 6. <ref> 配对 + 具名引用顺序 + 重复定义 */
  const refOpen = (masked.match(/<ref\b/gi) || []).length;
  const refClose = (masked.match(/<\/ref\s*>/gi) || []).length;
  const refSelf = (masked.match(/<ref\b[^>]*\/\s*>/gi) || []).length;
  if (refOpen !== refClose + refSelf) {
    add('error', 'REF-PAIR', 1,
      `<ref> 不配对：开始 ${refOpen} 个，</ref> ${refClose} 个，自闭合 ${refSelf} 个。` +
      '最常见是一段引用里写了 <ref> 却忘了 </ref>，后面的正文会被当成引文吞掉');
  }

  const defs = new Map();   // name → [{index, inner}]
  const uses = [];          // {index, name}
  const defRe = /<ref\b((?:[^>]*[^/>])?)>([\s\S]*?)<\/ref\s*>/gi;
  let m;
  while ((m = defRe.exec(masked))) {
    const name = (m[1].match(/\bname\s*=\s*["']?([^"'\s>\/]+)/i) || [])[1] || '';
    const inner = m[2];
    if (!inner.trim()) add('error', 'REF-EMPTY', lineOf(m.index), '空的 <ref></ref>：会渲染成一个指向空白脚注的角标');
    if (name) {
      if (!defs.has(name)) defs.set(name, []);
      defs.get(name).push({ index: m.index, inner });
    }
  }
  const useRe = /<ref\b([^>]*?)\/>/gi;
  while ((m = useRe.exec(masked))) {
    const name = (m[1].match(/\bname\s*=\s*["']?([^"'\s>\/]+)/i) || [])[1] || '';
    if (!name) add('error', 'REF-SELF-ANON', lineOf(m.index), '<ref /> 没有名字：复用不了任何来源，直接消失');
    else uses.push({ index: m.index, name });
  }
  for (const u of uses) {
    const list = defs.get(u.name) || [];
    const before = list.filter((d) => d.index < u.index).length;
    if (!before) {
      add('error', 'REF-UNDEFINED', lineOf(u.index),
        `<ref name="${u.name}" /> 用在了定义之前：角标不会出现（静默丢一个引用）。把第一次的完整定义挪到前面`);
    }
  }
  for (const [name, list] of defs) {
    if (list.length > 1) {
      const same = list.every((d) => d.inner.trim() === list[0].inner.trim());
      if (!same) {
        add('warn', 'REF-DUP', lineOf(list[1].index),
          `来源「${name}」定义了 ${list.length} 次且内容不同：渲染器只认第一次，后面的定义被忽略（建议后面改写 <ref name="${name}" />）`);
      }
    }
  }

  const refTotal = refOpen;
  const refsMissing = refTotal > 0 && !/<references\s*\/?>|{{reflist|{{参考文献|{{脚注/i.test(masked);
  if (refsMissing) add('warn', 'REF-NOLIST', 1, '有 <ref> 但没有 <references/> 或 {{reflist}}：脚注区不会出现');

  /* 7. 表格：一个 |- 是一行，单元格可以连写也可以每行一个，所以按行累计 */
  let tbl = null;
  const flushRow = (endLine) => {
    if (!tbl || !tbl.rowCells) return;
    if (tbl.rowIsHeader) {
      if (!tbl.headerCols) tbl.headerCols = tbl.rowCells;
      else if (tbl.headerCols !== tbl.rowCells) add('warn', 'TABLE-COLS', tbl.rowLine, `表头行 ${tbl.rowCells} 列，与上一行 ${tbl.headerCols} 列不一致`);
    } else if (tbl.headerCols && tbl.rowCells !== tbl.headerCols) {
      add('warn', 'TABLE-COLS', tbl.rowLine,
        `表格行 ${tbl.rowCells} 列，表头是 ${tbl.headerCols} 列（多的列溢出，少的列错位）`);
    }
    tbl.rowCells = 0;
    tbl.rowLine = endLine;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\{\|/.test(l)) {
      if (tbl) add('error', 'TABLE-NESTED', i + 1, '上一个表格没写 |} 就开了新表格');
      tbl = { line: i + 1, headerCols: 0, rowCells: 0, rowIsHeader: false, rowLine: i + 1 };
      continue;
    }
    if (/^\|\}/.test(l)) {
      if (!tbl) add('error', 'TABLE-ORPHAN', i + 1, '| } 多余：前面没有对应的 {|');
      else flushRow(lines.length + 1);
      tbl = null;
      continue;
    }
    if (!tbl) continue;
    if (/^\|-/.test(l)) { flushRow(i + 1); tbl.rowIsHeader = false; tbl.rowLine = i + 1; continue; }
    if (/^!/.test(l)) {
      if (!tbl.rowCells) { tbl.rowIsHeader = true; tbl.rowLine = i + 1; }
      tbl.rowCells += l.replace(/^!\s?/, '').split(/\s*!!\s*/).length;
      continue;
    }
    if (/^\|/.test(l)) {
      if (!tbl.rowCells) tbl.rowLine = i + 1;
      tbl.rowCells += l.replace(/^\|\s?/, '').split(/\s*\|\|\s*/).length;
    }
  }
  if (tbl) add('error', 'TABLE-UNCLOSED', tbl.line, '表格没有 |} 收尾');

  /* 8. 标题层级 */
  const headings = [];
  for (let i = 0; i < lines.length; i++) {
    const hm = lines[i].match(/^(={1,6})\s*(.*?)\s*\1\s*$/);
    if (!hm) continue;
    const level = hm[1].length;
    const text = hm[2].trim();
    if (!text) { add('error', 'H-EMPTY', i + 1, '空标题'); continue; }
    headings.push({ level, text, line: i + 1 });
  }
  if (!headings.length) add('warn', 'H-NONE', 1, '没有任何 == 标题：长条目会没有目录');
  if (headings.length) {
    if (headings[0].level !== 2) add('warn', 'H-FIRST', headings[0].line, `第一个标题是 ${headings[0].level} 级，建议 == 标题 ==`);
    for (let i = 1; i < headings.length; i++) {
      if (headings[i].level - headings[i - 1].level > 1) {
        add('warn', 'H-JUMP', headings[i].line, `标题从 ${headings[i - 1].level} 级跳到 ${headings[i].level} 级，目录会断层`);
      }
    }
    const seen = new Map();
    for (const h of headings) {
      const k = h.level + '|' + h.text;
      if (seen.has(k)) add('warn', 'H-DUP', h.line, `同名标题「${h.text}」出现两次，锚点会追加 -2`);
      seen.set(k, 1);
    }
    /* 空章节：到「下一个同级或更高级标题」之间没有正文。
       只有子标题（=== … ===）不算空——那是正常的层级结构。 */
    for (let i = 0; i < headings.length; i++) {
      const cur = headings[i];
      let end = lines.length + 1;
      for (let j = i + 1; j < headings.length; j++) {
        if (headings[j].level <= cur.level) { end = headings[j].line; break; }
      }
      let hasBody = false;
      for (let j = cur.line; j <= end - 2; j++) {
        const l = (lines[j] || '').trim();
        if (!l) continue;
        if (/^(={1,6})\s*(.*?)\s*\1\s*$/.test(l)) continue;
        hasBody = true; break;
      }
      if (!hasBody) add('warn', 'H-EMPTY-SECTION', cur.line, `章节「${cur.text}」下面是空的（或直接跟着下一个同级标题）`);
    }
  }

  /* 9. 引言段：第一个标题之前必须有正文，不能上来就是信息栏 + 标题 */
  let hasLead = false, inTpl = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (inTpl > 0) {
      inTpl += (l.match(/\{\{/g) || []).length - (l.match(/\}\}/g) || []).length;
      continue;
    }
    if (!l.trim()) continue;
    if (/^\{\{/.test(l)) { inTpl += (l.match(/\{\{/g) || []).length - (l.match(/\}\}/g) || []).length; continue; }
    if (/^</.test(l)) continue;
    if (/^(={1,6})\s*(.*?)\s*\1\s*$/.test(l)) break;
    hasLead = true; break;
  }
  if (!hasLead) add('error', 'LEAD', 1, '第一个标题前没有引言段：百科条目必须先有一句定义句（它是搜索摘要和首段）');

  /* 10. 信息栏 */
  const info = templates.find((t) => INFOBOX_NAMES.includes(t.key));
  if (!info) {
    add('warn', 'INFOBOX-MISSING', 1, '没有 {{信息栏}}：右栏会缺资料卡，条目也不进「角色/作品」类聚合');
  } else {
    const { names } = templateParams(info);
    const hasTitle = names.some((k) => ['标题', '名称', 'name', 'title'].includes(k));
    if (!hasTitle) add('error', 'INFOBOX-TITLE', lineOf(info.start), '信息栏缺 标题=，会退回用文章标题，右栏和正文容易对不上');
    for (const k of names) {
      const gm = k.match(/^分组\s*(\d+)$/);
      if (gm && !names.includes('内容' + gm[1]) && !names.includes('列表' + gm[1])) {
        add('warn', 'INFOBOX-GROUP', lineOf(info.start), `信息栏有 分组${gm[1]}=「分组」但缺 内容${gm[1]}=，这一组只有标题没有内容`);
      }
    }
    const imgEntry = names.find((k) => ['图片', 'image', '照片'].includes(k));
    if (imgEntry) {
      const body = info.body;
      const v = (body.match(new RegExp('\\|\\s*' + imgEntry + '\\s*=\\s*([^|\\n]*)')) || [])[1] || '';
      const url = v.trim();
      if (url && !/^(https?:\/\/|\/)/i.test(url) && !/^[^\s]+\.(jpg|jpeg|png|webp|gif|svg)$/i.test(url)) {
        add('warn', 'INFOBOX-IMG', lineOf(info.start), `信息栏 ${imgEntry}= 不是 URL（会被当成纯文字显示）：${url.slice(0, 40)}`);
      }
    }
  }

  /* 11. Markdown 残留 / 粗体不成对 */
  const mdCount = (masked.match(/\*\*/g) || []).length;
  if (mdCount) add('warn', 'MD-BOLD', lineOf(masked.indexOf('**')), `正文有 ${mdCount} 处 **（Markdown 粗体）：能渲染，但请统一改成 '''粗体'''`);
  lines.forEach((l, i) => {
    const n = (l.match(/'''/g) || []).length;
    if (n % 2) add('warn', 'BOLD-ODD', i + 1, "''' 数量是奇数：粗体没闭合，后面同段全部变粗");
  });

  /* 12. 裸链接（没有说明文字的 URL，正文里会露出长串） */
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  const noRefs = masked.replace(/<ref\b[\s\S]*?<\/ref\s*>/gi, blank).replace(/<ref\b[^>]*\/>/gi, '');
  const noLinks = noRefs.replace(/\[https?:\/\/[^\]]*\]/gi, blank).replace(/<[^>]*>/g, blank);
  const bare = noLinks.match(/https?:\/\/[^\s<>"'）)】\]]+/g) || [];
  if (bare.length) {
    add('warn', 'BARE-URL', 1, `有 ${bare.length} 处不在 <ref> 也不在外链语法里的裸 URL，例如：${bare[0].slice(0, 60)}`);
  }

  /* 13. 来源数量（准确性的下限，不是上限） */
  if (refTotal > 0 && refTotal < 3) add('warn', 'REF-FEW', 1, `只有 ${refTotal} 条 <ref>：短条目也建议至少 3 条来源`);
  const wish = Math.max(3, Math.ceil(src.length / 2500));
  if (refTotal > 0 && refTotal < wish) {
    add('warn', 'REF-DENSITY', 1, `全文 ${src.length} 字符只有 ${refTotal} 条 <ref>，按每 2500 字一条估算建议 ≥ ${wish} 条`);
  }

  /* 14. 本地图片是否存在 */
  if (fileExists) {
    const candidates = [];
    const imgRe = /^\s*(?:i|img|图片|图)\s*[:：]\s*(\S+)/gim;
    while ((m = imgRe.exec(masked))) candidates.push({ url: m[1], line: lineOf(m.index) });
    const tplImgRe = /\|\s*(?:图片|image|照片)\s*=\s*([^|\n]+)/gi;
    while ((m = tplImgRe.exec(masked))) candidates.push({ url: m[1].trim(), line: lineOf(m.index) });
    const seen = new Set();
    for (const c of candidates) {
      const u = String(c.url).split(/\s+/)[0];
      if (!u.startsWith('/') || seen.has(u)) continue;
      seen.add(u);
      if (!fileExists(u)) add('warn', 'IMG-404', c.line, `本地图片不存在：${u}（页面会显示破图）`);
    }
  }

  /* 15. meta（<slug>.json） */
  if (meta) {
    if (meta.slug && String(meta.slug) !== String(slug)) {
      add('error', 'META-SLUG', 1, `<slug>.json 里 slug="${meta.slug}"，与文件名 ${slug}.wiki 不一致：推送会写到错误的条目上`);
    }
    if (!String(meta.title || '').trim()) add('error', 'META-TITLE', 1, '.json 缺 title：推送时标题会被自动截断成正文第一句');
    if (!Array.isArray(meta.tags) || !meta.tags.includes('百科')) {
      add('error', 'META-TAGS', 1, '.json 的 tags 必须包含 "百科"，否则条目不会出现在百科专区');
    }
    if (String(meta.desc || '').length > 200) add('warn', 'META-DESC', 1, `.json 的 desc 有 ${String(meta.desc).length} 字，接口只存前 200 字`);
  }

  return issues;
}

/* ---------- CLI（单独跑，给人看） ---------- */
const isMain = (() => {
  try { return !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href; }
  catch (e) { return false; }
})();

if (isMain) {
  const argv = process.argv.slice(2);
  const argOf = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
  const only = argOf('slug', '');
  const full = argv.includes('--full');
  const dir = path.resolve(argOf('dir', 'content/wiki'));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.wiki') && !f.startsWith('_'));
  const picked = only ? files.filter((f) => path.basename(f, '.wiki') === only) : files;
  if (!picked.length) { console.error('没找到条目' + (only ? '：' + only : '')); process.exit(1); }

  let bad = 0, warnTotal = 0;
  for (const f of picked) {
    const slug = path.basename(f, '.wiki');
    const content = fs.readFileSync(path.join(dir, f), 'utf8');
    let meta = null;
    const mp = path.join(dir, slug + '.json');
    if (fs.existsSync(mp)) { try { meta = JSON.parse(fs.readFileSync(mp, 'utf8')); } catch (e) { meta = null; } }
    const issues = lintWiki({
      slug, content, meta,
      fileExists: (u) => {
        const p = path.join(path.resolve('.'), u.replace(/^\//, '').split('?')[0]);
        return fs.existsSync(p);
      }
    });
    const errs = issues.filter((i) => i.level === 'error');
    const warns = issues.filter((i) => i.level === 'warn');
    bad += errs.length; warnTotal += warns.length;
    console.log(`\n${errs.length ? '✗' : '✓'} ${slug}.wiki  ${content.length} 字符 · ${errs.length} 错误 / ${warns.length} 警告`);
    const show = full ? issues : errs.length ? issues : warns.slice(0, 6);
    for (const it of show) {
      console.log(`  ${it.level === 'error' ? 'E' : 'W'} L${String(it.line).padEnd(5)} ${it.code.padEnd(16)} ${it.msg}`);
    }
    if (!full && warns.length > 6 && !errs.length) console.log(`  …还有 ${warns.length - 6} 条警告，加 --full 看全部`);
  }
  console.log(`\n合计：${bad} 个错误，${warnTotal} 个警告`);
  process.exit(bad ? 1 : 0);
}
