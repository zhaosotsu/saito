/* ===== src/digest.js —— 站点情报：日报 / 周报 / 站长下指令（2026-10-30） =====
   谁在用：
     · functions/api/digest.js —— 后台按钮 / curl 指令（preview / send / custom / auto）
     · functions/_middleware.js —— 每天（北京时间）第一波页面访问时自动发日报
   口径（改之前先看）：
     · 「一天」按 **北京时间（UTC+8）** 切，直接查 `visits.t` 的毫秒区间。
       ★ 不要用 `stats_daily.date`：那一列是 track.js 用 `toISOString()` 写的 **UTC 日期**，
         跟北京时间的今天差 8 小时（北京时间 0–8 点的访问会被算到「昨天」）。
     · PV = visits 行数，UV = distinct ip（和 /api/track 同一个口径）。
     · 评论按 `comments.date`（ISO 字符串）比较；新用户看 `users.created_at`，
       没有就退回 `first_login`（老库的 created_at 可能整列为空）。
   去重：KV `digest:sent:daily:<北京今天>` / `digest:sent:weekly:<上周一>` 写过就不再自动发，
     发失败也写（避免每个访问都重试、把企微 20 条/分钟刷爆）——补发去后台点「发送日报」。
   ★ Cloudflare Pages 没有 cron，自动发送靠「当天第一个 HTML 访问」触发（见 ARCHITECTURE 坑 20）。 */
import { sendWebhook } from './webhook.js';

const TZ = 8 * 3600 * 1000;   /* 北京时间偏移 */
const DAY = 86400000;

const CC_CN = {
  CN: '中国', HK: '中国香港', MO: '中国澳门', TW: '中国台湾', JP: '日本', US: '美国',
  GB: '英国', KR: '韩国', FR: '法国', DE: '德国', CA: '加拿大', AU: '澳大利亚',
  SG: '新加坡', MY: '马来西亚', TH: '泰国', VN: '越南', ID: '印尼', PH: '菲律宾',
  RU: '俄罗斯', IN: '印度', IT: '意大利', ES: '西班牙', NL: '荷兰', SE: '瑞典',
  NZ: '新西兰', AE: '阿联酋', SA: '沙特', BR: '巴西', MX: '墨西哥', UA: '乌克兰'
};

/* 北京时间的日期字符串（offsetDays=1 → 昨天） */
export function bjDate(offsetDays) {
  return new Date(Date.now() + TZ - (Number(offsetDays) || 0) * DAY).toISOString().slice(0, 10);
}
function dayRange(dateStr) {
  const s = Date.parse(dateStr + 'T00:00:00+08:00');
  return [s, s + DAY];
}
function weekdayCN(dateStr) {
  return '周' + '日一二三四五六'[new Date(Date.parse(dateStr + 'T00:00:00+08:00') + TZ).getUTCDay()];
}
function nowBJ() {
  return new Date(Date.now() + TZ).toISOString().slice(0, 16).replace('T', ' ');
}
/* 涨跌：▲ / ▼ + 百分比；没有上一期就说「新增 / 持平」。
   ★ 纯文本和富文本共用这一份，别在两个分支里各写一遍。 */
function trend(cur, prev) {
  if (!prev) return cur ? '新增' : '持平';
  const d = Math.round((cur - prev) / prev * 1000) / 10;
  if (!d) return '持平';
  return (d > 0 ? '▲ ' : '▼ ') + Math.abs(d) + '%';
}
/* 上涨算好消息（企微 markdown 的 info = 绿），回落用 warning（橙红） */
function tcolor(cur, prev) {
  return (prev && cur < prev) ? 'warning' : 'info';
}
/* 千分位：不依赖 Intl（Workers 各运行时行为不一致），正则足够 */
function nf(v) {
  return String(n0(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function n0(v) { return Number(v) || 0; }
function shortPage(p) {
  const s = String(p || '');
  return s.length > 26 ? s.slice(0, 25) + '…' : s;
}
function nameOf(cc) { return CC_CN[String(cc || '').toUpperCase()] || String(cc || '?'); }

/* visits(t) 索引：日报按时间区间查，没索引就是全表扫（D1 免费版按行读计费）。
   ★ 懒建 + isolate 内缓存，跟 modlog / users.bg 同一套写法。 */
let IDX = false;
async function ensureIdx(D1) {
  if (IDX) return;
  try { await D1.prepare('CREATE INDEX IF NOT EXISTS idx_visits_t ON visits (t)').run(); IDX = true; }
  catch (e) { console.error('visits-idx:', e); }
}
async function all(DB, sql, args) {
  try {
    const st = DB.prepare(sql);
    const r = (args && args.length) ? await st.bind.apply(st, args).all() : await st.all();
    return (r && r.results) || [];
  } catch (e) { console.error('digest-sql:', sql.slice(0, 70), e); return []; }
}
async function one(DB, sql, args) {
  try {
    const st = DB.prepare(sql);
    const r = (args && args.length) ? await st.bind.apply(st, args).first() : await st.first();
    return r || {};
  } catch (e) { console.error('digest-sql:', sql.slice(0, 70), e); return {}; }
}

/* 一段区间的全部指标。
   withExtra=true 时才查「活跃时段 / 回访 / 页面总数 / 最新评论」——
   周报要对比前 7 天，前一期不需要这些（省 4 条查询）。 */
async function rangeStats(DB, s, e, withExtra) {
  const v = await one(DB, 'SELECT COUNT(*) AS pv, COUNT(DISTINCT ip) AS uv FROM visits WHERE t>=? AND t<?', [s, e]);
  const ccs = await all(DB, 'SELECT cc, COUNT(*) AS c FROM visits WHERE t>=? AND t<? GROUP BY cc ORDER BY c DESC LIMIT 4', [s, e]);
  const pgs = await all(DB, 'SELECT page, COUNT(*) AS c FROM visits WHERE t>=? AND t<? GROUP BY page ORDER BY c DESC LIMIT 5', [s, e]);
  const iso = [new Date(s).toISOString(), new Date(e).toISOString()];
  const cm = await one(DB, 'SELECT COUNT(*) AS n FROM comments WHERE date>=? AND date<?', iso);
  /* 新用户：优先 created_at（注册时间），老库整列为空时退回 first_login */
  let us = await one(DB, 'SELECT COUNT(*) AS n FROM users WHERE (created_at>=? AND created_at<?) OR ((created_at IS NULL OR created_at=0) AND first_login>=? AND first_login<?)', [s, e, s, e]);
  if (us.n == null) us = await one(DB, 'SELECT COUNT(*) AS n FROM users WHERE first_login>=? AND first_login<?', [s, e]);
  const md = await one(DB, 'SELECT COUNT(*) AS n, SUM(CASE WHEN mailed=0 THEN 1 ELSE 0 END) AS unm FROM modlog WHERE created_at>=? AND created_at<?', [s, e]);

  let hour = null, returning = 0, pageCount = 0, latest = [];
  if (withExtra) {
    /* 活跃时段：按北京时间的小时分组，取访问最多的那一个小时 */
    const hr = await one(DB, "SELECT CAST(strftime('%H', CAST(t/1000 AS INTEGER), 'unixepoch', '+8 hours') AS INTEGER) AS h, COUNT(*) AS c " +
      'FROM visits WHERE t>=? AND t<? GROUP BY h ORDER BY c DESC LIMIT 1', [s, e]);
    if (hr && hr.h != null) hour = { h: n0(hr.h), c: n0(hr.c) };
    /* 回访：同一个 IP 在这个区间里来了不止一次 */
    const rb = await one(DB, 'SELECT COUNT(*) AS n FROM (SELECT ip FROM visits WHERE t>=? AND t<? GROUP BY ip HAVING COUNT(*)>1)', [s, e]);
    returning = n0(rb.n);
    /* 页面总数（按 page 去重） */
    const pc = await one(DB, 'SELECT COUNT(DISTINCT page) AS n FROM visits WHERE t>=? AND t<?', [s, e]);
    pageCount = n0(pc.n);
    /* 最新评论：有评论才查，一条都没有就省掉这次查询 */
    if (n0(cm.n) > 0) {
      const rows = await all(DB, 'SELECT nickname, content FROM comments WHERE date>=? AND date<? ORDER BY date DESC LIMIT 2', iso);
      latest = rows.map(function (r) { return { nick: r.nickname || '匿名', text: plainComment(r.content) }; });
    }
  }

  return {
    pv: n0(v.pv), uv: n0(v.uv),
    countries: ccs.map(function (r) { return nameOf(r.cc) + ' ' + n0(r.c); }),
    pages: pgs.map(function (r) { return shortPage(r.page) + ' ' + n0(r.c); }),
    comments: n0(cm.n), newUsers: n0(us.n),
    mod: n0(md.n), modUnmailed: n0(md.unm),
    hour: hour, returning: returning, pageCount: pageCount, latest: latest
  };
}

/* ---------- 展示层小工具（md=true 时数字加粗，纯文本版自动退化成普通数字） ---------- */
function b(v, md) { return md ? '**' + nf(v) + '**' : nf(v); }

/* 评论正文压成一行：图片标记 → 「[图片]」，去掉 HTML 和换行，截 24 字 */
function plainComment(s) {
  let t = String(s == null ? '' : s);
  t = t.replace(/i:https?:\/\/\S+/g, '[图片]');
  t = t.replace(/<img[^>]*>/gi, '[图片]');
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]');
  t = t.replace(/<[^>]+>/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > 24 ? (t.slice(0, 24) + '…') : t;
}
function shortTitle(t) {
  const s = String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
  return s.length > 16 ? (s.slice(0, 16) + '…') : s;
}

/* 人均 / 回访 / 活跃时段：没有的项自动省略，不留空档 */
function extraLine(st, md) {
  const parts = [];
  if (st.uv > 0) parts.push('人均 ' + (Math.round(st.pv / st.uv * 10) / 10) + ' 页');
  if (st.returning > 0) parts.push('回访 ' + b(st.returning, md) + ' 人');
  if (st.hour) parts.push('活跃 ' + ('0' + st.hour.h).slice(-2) + ':00 · ' + nf(st.hour.c) + ' 次');
  return parts.join(' · ');
}

/* 热门页面：一行 3 个，最多 5 个（更多由 SQL 的 LIMIT 5 截掉） */
function pageLines(pages, md) {
  if (!pages.length) return '暂无数据';
  const rows = [];
  for (let i = 0; i < pages.length; i += 3) rows.push(pages.slice(i, i + 3).join(' · '));
  return rows.join('\n');
}

/* 文章榜：一行 2 个（标题长短不一，3 个容易挤） */
function artLines(arts, md) {
  if (!arts.length) return '近 7 天没有文章访问';
  const parts = arts.map(function (a) { return shortTitle(a.title) + ' ' + b(a.n, md); });
  const rows = [];
  for (let i = 0; i < parts.length; i += 2) rows.push(parts.slice(i, i + 2).join(' · '));
  return rows.join('\n');
}

/* 最新评论：第一条带「最新：」，第二条用全角空格对齐 */
function latestLines(list, md, emptyText) {
  if (!list.length) return emptyText;
  const fmt = function (x) { return x.nick + '「' + x.text + '」'; };
  let out = '最新：' + fmt(list[0]);
  if (list.length > 1) out += '\n　　　' + fmt(list[1]);
  return out;
}

function mdTrend(cur, prev) { return '<font color="' + tcolor(cur, prev) + '">' + trend(cur, prev) + '</font>'; }
function prevNote(prev, md) {
  if (!prev) return '';
  return md ? (' <font color="comment">（上期 ' + nf(prev) + '）</font>') : ('（上期 ' + nf(prev) + '）');
}

/* 一句话结论：16 次浏览 / 8 位访客，比前一天少 27.3% */
function summaryText(cur, prev, label) {
  const base = nf(cur.pv) + ' 次浏览 / ' + nf(cur.uv) + ' 位访客';
  if (!prev.pv) return base + (cur.pv ? '（' + label + '没有访问）' : '');
  const d = Math.round((cur.pv - prev.pv) / prev.pv * 1000) / 10;
  if (!d) return base + '，与' + label + '持平';
  return base + '，比' + label + (d > 0 ? '多 ' : '少 ') + Math.abs(d) + '%';
}

/* ---------- 近 7 天：逐日 PV + 累计 / 日均 / 峰值 / 最低 + 去重 UV ---------- */
async function weekTrend(DB, s, e) {
  const rows = await all(DB, "SELECT strftime('%Y-%m-%d', CAST(t/1000 AS INTEGER), 'unixepoch', '+8 hours') AS d, COUNT(*) AS c " +
    'FROM visits WHERE t>=? AND t<? GROUP BY d', [s, e]);
  const map = {};
  rows.forEach(function (r) { map[String(r.d)] = n0(r.c); });
  const days = [];
  for (let i = 0; i < 7; i++) days.push(n0(map[new Date(s + i * DAY + TZ).toISOString().slice(0, 10)]));
  const u = await one(DB, 'SELECT COUNT(DISTINCT ip) AS n FROM visits WHERE t>=? AND t<?', [s, e]);
  const sum = days.reduce(function (a, x) { return a + x; }, 0);
  return {
    days: days, sum: sum, uv: n0(u.n),
    avg: Math.round(sum / 7), max: Math.max.apply(null, days), min: Math.min.apply(null, days)
  };
}

/* ---------- 文章榜：/blog/<slug> 的访问次数，回查 articles.title ---------- */
async function articleTop(DB, s, e, limit) {
  const rows = await all(DB,
    "SELECT CASE WHEN instr(page,'#')>0 THEN substr(page,1,instr(page,'#')-1) ELSE page END AS p, COUNT(*) AS c " +
    "FROM visits WHERE t>=? AND t<? AND page LIKE '/blog/%' GROUP BY p ORDER BY c DESC LIMIT 12", [s, e]);
  /* SQL 已经按「去掉 # 的路径」分过组，这里再兜一次底（老数据可能带 ?query / 尾斜杠），
     并按 slug 合并计数 —— 同一篇文章不该在榜上出现两行。 */
  const map = {};
  rows.forEach(function (r) {
    const p = String(r.p || '').split('#')[0].split('?')[0].replace(/\/+$/, '');
    if (p.indexOf('/blog/') !== 0) return;
    const slug = p.slice(6);
    if (!slug) return;
    map[slug] = (map[slug] || 0) + n0(r.c);
  });
  const items = Object.keys(map).map(function (slug) { return { slug: slug, n: map[slug] }; })
    .sort(function (a, b2) { return b2.n - a.n; }).slice(0, Number(limit) || 4);
  if (!items.length) return [];
  const ph = items.map(function () { return '?'; }).join(',');
  const arts = await all(DB, 'SELECT slug, title FROM articles WHERE slug IN (' + ph + ')',
    items.map(function (x) { return x.slug; }));
  const title = {};
  arts.forEach(function (a) { title[a.slug] = a.title; });
  items.forEach(function (x) { x.title = title[x.slug] || x.slug; });
  return items;
}

/* ---------- 统一排版：日报 / 周报 / 今日速报共用 ----------
   o = {
     title, summary        标题 / 引用行（一句话结论）
     cur, prev             当期 / 上一期指标（速报的 prev 传空对象）
     trend, arts           近 7 天（weekTrend）/ 文章榜（articleTop）
     rangeLabel            近 7 天区块标题，例如「近 7 天（10-31 ~ 11-06）」
     withTrend             是否显示 ▲▼ 与「上期」
     emptyComment          没有评论时的说法
     tail                  底部时间
   }
   ★ md 与 text 在同一处生成，改文案时两边不会漂。 */
function composeReport(o) {
  const cur = o.cur || {}, prev = o.prev || {};
  const md = [], text = [];

  md.push('### ' + o.title, '> ' + o.summary);
  text.push(o.title, o.summary);

  /* 访问 */
  md.push('', '**访问**');
  text.push('');
  if (o.withTrend) {
    md.push('PV **' + nf(cur.pv) + '** ' + mdTrend(cur.pv, prev.pv) + prevNote(prev.pv, true));
    md.push('UV **' + nf(cur.uv) + '** ' + mdTrend(cur.uv, prev.uv) + prevNote(prev.uv, true));
    text.push('PV ' + nf(cur.pv) + ' ' + trend(cur.pv, prev.pv) + prevNote(prev.pv, false) +
      ' · UV ' + nf(cur.uv) + ' ' + trend(cur.uv, prev.uv) + prevNote(prev.uv, false));
  } else {
    md.push('PV **' + nf(cur.pv) + '**　UV **' + nf(cur.uv) + '**');
    text.push('PV ' + nf(cur.pv) + ' · UV ' + nf(cur.uv));
  }
  const exMd = extraLine(cur, true), exText = extraLine(cur, false);
  if (exMd) md.push(exMd);
  if (exText) text.push(exText);

  /* 近 7 天：逐日数字 + 累计 / 日均 / 峰值 / 最低 */
  md.push('', '**' + o.rangeLabel + '**', o.trend.days.join(' · '));
  md.push('累计 **' + nf(o.trend.sum) + '** PV / **' + nf(o.trend.uv) + '** UV · 日均 **' + nf(o.trend.avg) +
    '** · 峰值 **' + nf(o.trend.max) + '** · 最低 **' + nf(o.trend.min) + '**');
  text.push('', o.rangeLabel, o.trend.days.join(' · '));
  text.push('累计 ' + nf(o.trend.sum) + ' PV / ' + nf(o.trend.uv) + ' UV · 日均 ' + nf(o.trend.avg) +
    ' · 峰值 ' + nf(o.trend.max) + ' · 最低 ' + nf(o.trend.min));

  /* 互动 */
  md.push('', '**互动**',
    '评论 **' + nf(cur.comments) + '** · 新用户 **' + nf(cur.newUsers) + '** · 敏感词 **' + nf(cur.mod) + '**',
    latestLines(cur.latest || [], true, o.emptyComment));
  text.push('', '评论 ' + nf(cur.comments) + ' · 新用户 ' + nf(cur.newUsers) + ' · 敏感词 ' + nf(cur.mod),
    latestLines(cur.latest || [], false, o.emptyComment));

  /* 地区 */
  const ccs = (cur.countries && cur.countries.length) ? cur.countries.join(' · ') : '暂无数据';
  md.push('', '**地区**', ccs);
  text.push('', '地区：' + ccs);

  /* 热门页面 */
  const pgTitle = '热门页面' + (cur.pageCount ? '（共 ' + nf(cur.pageCount) + ' 个）' : '');
  md.push('', '**' + pgTitle + '**', pageLines(cur.pages || [], true));
  text.push('', pgTitle + '：' + pageLines(cur.pages || [], false).replace(/\n/g, ' · '));

  /* 文章榜 */
  const artTitle = o.artLabel || '文章榜（近 7 天）';
  md.push('', '**' + artTitle + '**', artLines(o.arts || [], true));
  text.push('', artTitle + '：' + artLines(o.arts || [], false).replace(/\n/g, ' · '));

  /* 没发出去的敏感词通报 */
  if (cur.modUnmailed) {
    md.push('', '注意：**' + cur.modUnmailed + ' 条敏感词通报没发出去**（后台「敏感词通报」看原因）');
    text.push('', '注意：' + cur.modUnmailed + ' 条敏感词通报没发出去（后台「敏感词通报」看原因）');
  }

  md.push('', '<font color="comment">' + o.tail + '</font>');
  text.push('', o.tail);

  return { md: md.join('\n'), text: text.join('\n') };
}

/* 生成文本（kind: daily = 昨天 / today = 今天到现在 / weekly = 过去 7 天） */
export async function buildDigest(env, kind) {
  const DB = env && env.DB;
  const k = (kind === 'weekly' || kind === 'today') ? kind : 'daily';
  if (!DB) return { kind: k, text: '（没有绑定 D1，生成不了站点情报）', meta: {} };
  await ensureIdx(DB);

  if (k === 'today') {
    const d = bjDate(0);
    const now = Date.now();
    const s0 = dayRange(d)[0];
    const startD7 = bjDate(6);
    const s7 = dayRange(startD7)[0];
    const cur = await rangeStats(DB, s0, now, true);
    const trend7 = await weekTrend(DB, s7, now);
    const arts = await articleTop(DB, s7, now, 4);
    const wd = weekdayCN(d), hm = nowBJ().slice(11);
    const r = composeReport({
      title: '站点今日速报 · ' + d + ' ' + wd,
      summary: '截至 ' + hm + ' · 北京时间',
      cur: cur, prev: {}, withTrend: false,
      trend: trend7, arts: arts,
      rangeLabel: '近 7 天（' + startD7.slice(5) + ' ~ ' + d.slice(5) + '）',
      emptyComment: '今天还没有新评论',
      tail: '生成于 ' + nowBJ() + ' · 北京时间'
    });
    return { kind: k, text: r.text, md: r.md, title: '站点今日速报 · ' + d, meta: cur };
  }

  if (k === 'weekly') {
    const startD = bjDate(7), todayD = bjDate(0), endD = bjDate(1);
    const s1 = dayRange(startD)[0];
    const s2 = dayRange(todayD)[0];        /* 截止到今天 0 点 = 昨天 24 点 */
    const cur = await rangeStats(DB, s1, s2, true);
    const prev = await rangeStats(DB, s1 - 7 * DAY, s1, false);
    const trend7 = await weekTrend(DB, s1, s2);
    const arts = await articleTop(DB, s1, s2, 4);
    const range = startD + ' ~ ' + endD;
    const r = composeReport({
      title: '站点周报 · ' + startD.slice(5) + ' ~ ' + endD.slice(5),
      summary: summaryText(cur, prev, '前 7 天'),
      cur: cur, prev: prev, withTrend: true,
      trend: trend7, arts: arts,
      rangeLabel: '本周逐日',
      artLabel: '文章榜（本周）',
      emptyComment: '这周没有新评论',
      tail: '生成于 ' + nowBJ() + ' · 北京时间'
    });
    return { kind: k, text: r.text, md: r.md, title: '站点周报 · ' + range, meta: cur };
  }

  /* daily：默认报「昨天」（早上发，数据已定稿） */
  const d = bjDate(1);
  const s1 = dayRange(d)[0];
  const startD7 = bjDate(7);
  const s7 = dayRange(startD7)[0];
  const cur = await rangeStats(DB, s1, s1 + DAY, true);
  const prev = await rangeStats(DB, s1 - DAY, s1, false);
  const trend7 = await weekTrend(DB, s7, s1 + DAY);
  const arts = await articleTop(DB, s7, s1 + DAY, 4);
  const r = composeReport({
    title: '站点日报 · ' + d + ' ' + weekdayCN(d),
    summary: summaryText(cur, prev, '前一天'),
    cur: cur, prev: prev, withTrend: true,
    trend: trend7, arts: arts,
    rangeLabel: '近 7 天（' + startD7.slice(5) + ' ~ ' + d.slice(5) + '）',
    emptyComment: '昨天没有新评论',
    tail: '生成于 ' + nowBJ() + ' · 北京时间'
  });
  return { kind: k, text: r.text, md: r.md, title: '站点日报 · ' + d, meta: cur };
}

/* 最近发送记录（后台面板显示，最多 10 条） */
async function logSent(env, item) {
  try {
    if (!env.BLOG_KV) return;
    const raw = await env.BLOG_KV.get('digest:log');
    const arr = raw ? (JSON.parse(raw) || []) : [];
    arr.unshift(item);
    await env.BLOG_KV.put('digest:log', JSON.stringify(arr.slice(0, 10)));
  } catch (e) { console.error('digest-log:', e); }
}
export async function digestLog(env) {
  try {
    if (!env.BLOG_KV) return [];
    const raw = await env.BLOG_KV.get('digest:log');
    return raw ? (JSON.parse(raw) || []) : [];
  } catch (e) { return []; }
}

/* 生成 + 发送（daily / weekly / today） */
export async function sendDigest(env, kind) {
  const built = await buildDigest(env, kind);
  /* 富文本版交给 webhook 层按平台决定用不用；被拒它会自动降级纯文本重发 */
  const w = await sendWebhook(env, built.text, { markdown: built.md, title: built.title });
  await logSent(env, { at: Date.now(), kind: built.kind, ok: w.ok, channel: w.channel, format: w.format, errs: (w.errs || []).slice(0, 2) });
  return { ok: w.ok, channel: w.channel, errs: w.errs, format: w.format, text: built.text, markdown: built.md, kind: built.kind };
}

/* 站长下指令：原样发一条（后台输入框 / curl 都走这里） */
export async function sendCustom(env, text) {
  const t = String(text == null ? '' : text).slice(0, 1500);
  if (!t.trim()) return { ok: false, channel: '', errs: ['内容为空'] };
  const w = await sendWebhook(env, t);
  await logSent(env, { at: Date.now(), kind: 'custom', ok: w.ok, channel: w.channel, errs: (w.errs || []).slice(0, 2) });
  return { ok: w.ok, channel: w.channel, errs: w.errs };
}

/* 自动通报开关（KV `digest:auto`）：{"daily":true,"weekly":true,"hour":9} */
export async function autoConfig(env) {
  const cfg = { daily: true, weekly: true, hour: 9 };
  try {
    const raw = env && env.BLOG_KV ? await env.BLOG_KV.get('digest:auto') : null;
    if (raw) {
      const o = JSON.parse(raw) || {};
      if (typeof o.daily === 'boolean') cfg.daily = o.daily;
      if (typeof o.weekly === 'boolean') cfg.weekly = o.weekly;
      if (o.hour != null) cfg.hour = Number(o.hour) || 0;
    }
  } catch (e) { console.error('digest-auto-cfg:', e); }
  cfg.hour = Math.min(23, Math.max(0, cfg.hour));
  return cfg;
}
export async function saveAutoConfig(env, patch) {
  const cur = await autoConfig(env);
  const next = {
    daily: (patch && typeof patch.daily === 'boolean') ? patch.daily : cur.daily,
    weekly: (patch && typeof patch.weekly === 'boolean') ? patch.weekly : cur.weekly,
    hour: (patch && patch.hour != null) ? Math.min(23, Math.max(0, Number(patch.hour) || 0)) : cur.hour
  };
  if (env && env.BLOG_KV) await env.BLOG_KV.put('digest:auto', JSON.stringify(next));
  return next;
}

/* 自动触发（供 _middleware.js 用）：每天北京 hour 点后第一次访问发日报，周一发周报。
   ★ 模块级节流 5 分钟：中间件每一页都会调，不能每次都读 KV。
   ★ 先写 `sending` 占位再发：并发 isolate 最多重复一条，好过一条都不发。 */
let AUTO = { t: 0, busy: false };
export async function maybeAutoDigest(env) {
  if (!env || !env.DB || !env.BLOG_KV || !env.MOD_WEBHOOK_URL) return;
  if (AUTO.busy) return;
  if (Date.now() - AUTO.t < 5 * 60000) return;
  AUTO.t = Date.now();

  const cfg = await autoConfig(env);
  const bj = new Date(Date.now() + TZ);
  if (bj.getUTCHours() < cfg.hour) return;      /* 还没到点，别在半夜发 */

  AUTO.busy = true;
  try {
    if (cfg.daily) {
      const key = 'digest:sent:daily:' + bjDate(0);
      if (!(await env.BLOG_KV.get(key))) {
        await env.BLOG_KV.put(key, 'sending', { expirationTtl: 40 * 86400 });
        const r = await sendDigest(env, 'daily');
        await env.BLOG_KV.put(key, r.ok ? 'ok' : 'fail', { expirationTtl: 40 * 86400 });
      }
    }
    if (cfg.weekly && bj.getUTCDay() === 1) {   /* 周一才发周报 */
      const key = 'digest:sent:weekly:' + bjDate(7);
      if (!(await env.BLOG_KV.get(key))) {
        await env.BLOG_KV.put(key, 'sending', { expirationTtl: 40 * 86400 });
        const r = await sendDigest(env, 'weekly');
        await env.BLOG_KV.put(key, r.ok ? 'ok' : 'fail', { expirationTtl: 40 * 86400 });
      }
    }
  } catch (e) { console.error('digest-auto:', e); }
  AUTO.busy = false;
}



