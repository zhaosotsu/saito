/* ===== functions/api/study.js —— 学习 / 成绩记录（D1） =====
   GET  /api/study?action=all                       → { ok, ready, list, exams, subjects, meta }
   GET  /api/study?action=list&subject=&kind=&from=&to=&limit=
   GET  /api/study?action=exams                     → 按场次（date + exam）聚合
   GET  /api/study?action=summary                   → 按科目聚合（均分 / 最高 / 最新 / 趋势点）
   POST /api/study  { action:'add'|'update'|'del'|'bulk'|'wipe', ... }
        鉴权：Authorization: Bearer <admin token>（跟 /api/moderation 同一把 KV admin_token），
              或 ?pass=<ADMIN_PASS>（方便控制台 / 脚本灌历史数据）
   ★ 表是**懒建**的（CREATE TABLE IF NOT EXISTS，每个 isolate 只跑一次）——
     不用去 D1 控制台手写 SQL；建不出来就 ready:false / 给人话错误，前端不乱报。
   ★ 一条记录 = **一个科目在一次考试里的得分**（不是一场考试一行）：
     这样「单科趋势 / 单科均分」能直接算，同一场次的汇总在接口里按 (date, exam) 分组。
   ★ 历史数据用 POST { action:'bulk', text } 整段粘贴 TSV / CSV 导入，
     首行若是表头（含「日期 / 科目 / 得分」这类字样）就按表头映射，否则按默认列序。 */

const MAX_ROWS = 5000;
const BULK_MAX = 2000;   /* 单次批量导入上限 */
const CHUNK = 50;        /* D1 batch 一次最多塞多少条 */

/* 默认列序（没有表头时按这个顺序逐列取值） */
const FIELDS = ['date', 'exam', 'kind', 'term', 'subject', 'score', 'full', 'rank_c', 'rank_g', 'note'];
/* 表头别名（小写比对，命中即认这一列） */
const ALIAS = {
  date: ['日期', '时间', 'date', 'day'],
  exam: ['考试', '场次', '考试名', '考试名称', '名称', 'exam'],
  kind: ['类型', '性质', 'kind', 'type'],
  term: ['学期', '阶段', 'term'],
  subject: ['科目', '学科', 'subject'],
  score: ['得分', '分数', '成绩', 'score'],
  full: ['满分', '满分值', 'full', 'fullscore'],
  rank_c: ['班排名', '班级排名', '班次', 'classrank'],
  rank_g: ['年级排名', '年级名次', '校排名', '段排名', 'graderank'],
  note: ['备注', '说明', 'note', 'remark']
};

function json(d, status = 200) {
  return new Response(JSON.stringify(d), {
    status: status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
function clean(s, n) {
  return String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);
}
function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/[^\d.\-]/g, ''));
  return isFinite(n) ? n : null;
}
function uid() {
  return (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
       : (String(Date.now()) + Math.random().toString(16).slice(2));
}
/* 2026.9.12 / 2026年9月12日 / 2026/9/12 → 2026-09-12 */
function normDate(s) {
  const raw = clean(s, 20);
  const t = raw.replace(/[./年月]/g, '-').replace(/日/g, '');
  const m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return raw;
  return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
}

/* 懒建表：一个 isolate 只跑一次 */
let SCHEMA_DONE = false;
async function ensure(D1) {
  if (SCHEMA_DONE) return true;
  try {
    await D1.prepare('CREATE TABLE IF NOT EXISTS study_scores ('
      + 'id TEXT PRIMARY KEY, date TEXT NOT NULL, exam TEXT, kind TEXT, term TEXT, '
      + 'subject TEXT NOT NULL, score REAL, full REAL, rank_c INTEGER, rank_g INTEGER, '
      + 'note TEXT, created_at INTEGER)').run();
    try { await D1.prepare('CREATE INDEX IF NOT EXISTS idx_study_date ON study_scores (date)').run(); } catch (e) {}
    try { await D1.prepare('CREATE INDEX IF NOT EXISTS idx_study_subject ON study_scores (subject)').run(); } catch (e) {}
    SCHEMA_DONE = true;
    return true;
  } catch (e) {
    console.error('study-schema:', e);
    return false;
  }
}

import { adminAuthOk } from '../../src/adminauth.js';

/* 后台令牌：HttpOnly cookie / Bearer <token>（KV admin_token）或 ?pass=<ADMIN_PASS>
   ★ 2026-10-30：令牌校验走 src/adminauth.js（cookie 优先）。
   ★ ?pass 保留给外部脚本，但**优先读 `X-Admin-Pass` 头** —— query string 会进
     浏览器历史、Referer 和 Cloudflare 日志，头上带就不会留痕。建议逐步换掉。 */
async function authOk(env, request, url) {
  if (await adminAuthOk(env, request)) return true;
  const pass = request.headers.get('X-Admin-Pass') || url.searchParams.get('pass') || '';
  return !!(pass && env.ADMIN_PASS && pass === env.ADMIN_PASS);
}

/* 入库前归一化 + 校验 */
function norm(body) {
  return {
    date: normDate(body.date),
    exam: clean(body.exam, 60),
    kind: clean(body.kind, 20),
    term: clean(body.term, 20),
    subject: clean(body.subject, 20),
    score: num(body.score),
    full: num(body.full),
    rank_c: num(body.rank_c),
    rank_g: num(body.rank_g),
    note: clean(body.note, 200)
  };
}
function invalid(o) {
  if (!o.date) return '缺少日期';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) return '日期格式应为 2026-09-12';
  if (!o.subject) return '缺少科目';
  if (o.score === null) return '缺少得分';
  return '';
}
/* ---------- 聚合 ---------- */
function cmpDate(a, b) {
  return String(a.date).localeCompare(String(b.date)) || String(a.exam || '').localeCompare(String(b.exam || ''));
}

/* 场次聚合：总分 / 满分 / 得分率 / 各科明细 */
function buildExams(rows) {
  const map = {}, order = [];
  rows.forEach(function (r) {
    const key = r.date + '|' + (r.exam || '未命名');
    if (!map[key]) {
      map[key] = { key: key, date: r.date, exam: r.exam || '未命名', kind: r.kind || '', term: r.term || '', note: '', subjects: [], score: 0, full: 0, rank_g: null };
      order.push(key);
    }
    const e = map[key];
    e.subjects.push({ id: r.id, subject: r.subject, score: r.score, full: r.full, rank_c: r.rank_c, rank_g: r.rank_g });
    if (typeof r.score === 'number') e.score += r.score;
    if (typeof r.full === 'number') e.full += r.full;
    if (typeof r.rank_g === 'number' && (e.rank_g === null || r.rank_g < e.rank_g)) e.rank_g = r.rank_g;
    if (!e.note && r.note) e.note = r.note;
  });
  return order.map(function (k) {
    const e = map[k];
    e.score = Math.round(e.score * 10) / 10;
    e.full = Math.round(e.full * 10) / 10;
    e.rate = e.full ? Math.round(e.score / e.full * 1000) / 10 : null;
    e.n = e.subjects.length;
    return e;
  }).sort(cmpDate);
}

/* 科目聚合：均分 / 最高 / 最新 / 趋势点 */
function buildSummary(rows) {
  const map = {}, order = [];
  rows.forEach(function (r) {
    if (!map[r.subject]) {
      map[r.subject] = { subject: r.subject, n: 0, sum: 0, sumRate: 0, rateN: 0, best: null, last: null, full: null, points: [] };
      order.push(r.subject);
    }
    const s = map[r.subject];
    const rate = (typeof r.score === 'number' && typeof r.full === 'number' && r.full)
      ? Math.round(r.score / r.full * 1000) / 10 : null;
    const pt = { date: r.date, exam: r.exam || '', score: r.score, full: r.full, rate: rate };
    s.n++;
    if (typeof r.score === 'number') s.sum += r.score;
    if (rate !== null) { s.sumRate += rate; s.rateN++; if (!s.best || rate > s.best.rate) s.best = pt; }
    if (typeof r.full === 'number') s.full = (s.full === null) ? r.full : Math.max(s.full, r.full);
    s.last = pt;
    s.points.push(pt);
  });
  return order.map(function (k) {
    const s = map[k];
    s.avg = s.n ? Math.round(s.sum / s.n * 10) / 10 : null;
    s.avgRate = s.rateN ? Math.round(s.sumRate / s.rateN * 10) / 10 : null;
    return s;
  }).sort(function (a, b) { return b.n - a.n || a.subject.localeCompare(b.subject); });
}

/* 去重取值（科目 / 类型候选） */
function uniq(rows, key) {
  const seen = {}, out = [];
  rows.forEach(function (r) {
    const v = r[key];
    if (v && !seen[v]) { seen[v] = 1; out.push(v); }
  });
  return out;
}

/* ---------- 批量文本解析（TSV / CSV） ---------- */
function splitLine(line, sep) {
  return line.split(sep).map(function (c) { return c.trim().replace(/^"(.*)"$/, '$1'); });
}
function pickField(name) {
  const n = String(name || '').toLowerCase().replace(/[\s_\-（）()]/g, '');
  if (!n) return '';
  for (const f in ALIAS) {
    for (let i = 0; i < ALIAS[f].length; i++) {
      if (n.indexOf(ALIAS[f][i].toLowerCase()) >= 0) return f;
    }
  }
  return '';
}
function parseBulk(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)
    .map(function (l) { return l.replace(/\s+$/, ''); })
    .filter(function (l) { return l.trim() && l.trim().indexOf('#') !== 0; });
  if (!lines.length) return { rows: [], skipped: [], header: null };

  /* 分隔符：优先制表符，其次逗号，最后连续空格 */
  let sep = '\t';
  if (lines[0].indexOf('\t') < 0) sep = lines[0].indexOf(',') >= 0 ? ',' : /\s{2,}/;
  const isRe = sep instanceof RegExp;

  let cols = null, hasHeader = false, hint = '';
  let body = lines;
  const first = isRe ? lines[0].split(sep) : splitLine(lines[0], sep);
  const mapped = first.map(pickField);
  if (mapped.filter(Boolean).length >= 2) {
    cols = mapped;
    hasHeader = true;
    body = lines.slice(1);
  } else {
    cols = FIELDS.slice();
    /* 没表头时按默认列序硬套，列数不够会把「科目 / 得分」错位 —— 明说，不猜 */
    let maxCols = 0;
    body.forEach(function (l) {
      const c = (isRe ? l.split(sep) : splitLine(l, sep)).length;
      if (c > maxCols) maxCols = c;
    });
    if (maxCols < FIELDS.length) {
      hint = '没识别到表头，按默认列序解析，而这批数据只有 ' + maxCols + ' 列；默认列序是 '
        + '日期 / 考试 / 类型 / 学期 / 科目 / 得分 / 满分 / 班排名 / 年级排名 / 备注，'
        + '列数不够会漏掉科目或得分。建议第一行加上表头（如「日期 考试 科目 得分 满分」）。';
    }
  }

  const rows = [], skipped = [];
  body.slice(0, BULK_MAX).forEach(function (line, i) {
    const cells = isRe ? line.split(sep) : splitLine(line, sep);
    const raw = {};
    cells.forEach(function (c, ci) {
      const f = cols[ci];
      if (f) raw[f] = c;
    });
    const o = norm(raw);
    const bad = invalid(o);
    if (bad) { skipped.push({ line: i + 1, text: line.slice(0, 60), reason: bad }); return; }
    rows.push(o);
  });
  return { rows: rows, skipped: skipped, header: hasHeader ? cols : null, hint: hint };
}
/* ---------- 路由 ---------- */
const INSERT_SQL = 'INSERT INTO study_scores (id, date, exam, kind, term, subject, score, full, rank_c, rank_g, note, created_at)'
                 + ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
function bindVals(id, o, ts) {
  return [id, o.date, o.exam, o.kind, o.term, o.subject, o.score, o.full, o.rank_c, o.rank_g, o.note, ts];
}
const EMPTY = { ok: false, ready: false, list: [], exams: [], subjects: [], meta: { count: 0, sessions: 0 } };

export async function onRequest(context) {
  const { env, request } = context;
  const D1 = env.DB;
  if (!D1) return json({ error: '没有绑定 D1' }, 500);
  const url = new URL(request.url);
  const action = clean(url.searchParams.get('action'), 20) || 'all';

  /* ---------- 读（公开） ---------- */
  if (request.method === 'GET') {
    if (!(await ensure(D1))) return json(EMPTY);
    try {
      const where = [], binds = [];
      const subject = clean(url.searchParams.get('subject'), 20);
      const kind = clean(url.searchParams.get('kind'), 20);
      const from = clean(url.searchParams.get('from'), 20);
      const to = clean(url.searchParams.get('to'), 20);
      if (subject) { where.push('subject = ?'); binds.push(subject); }
      if (kind) { where.push('kind = ?'); binds.push(kind); }
      if (from) { where.push('date >= ?'); binds.push(normDate(from)); }
      if (to) { where.push('date <= ?'); binds.push(normDate(to)); }
      const sql = 'SELECT id, date, exam, kind, term, subject, score, full, rank_c, rank_g, note FROM study_scores'
        + (where.length ? ' WHERE ' + where.join(' AND ') : '')
        + ' ORDER BY date ASC, created_at ASC, subject ASC LIMIT ' + MAX_ROWS;
      const res = binds.length ? await D1.prepare(sql).bind(...binds).all() : await D1.prepare(sql).all();
      const list = res.results || [];
      const exams = buildExams(list);
      const subjects = buildSummary(list);
      const meta = {
        count: list.length,
        sessions: exams.length,
        from: list.length ? list[0].date : '',
        to: list.length ? list[list.length - 1].date : '',
        subjectList: uniq(list, 'subject'),
        kindList: uniq(list, 'kind'),
        termList: uniq(list, 'term')
      };
      if (action === 'list') return json({ ok: true, ready: true, list: list });
      if (action === 'exams') return json({ ok: true, ready: true, exams: exams });
      if (action === 'summary') return json({ ok: true, ready: true, subjects: subjects });
      return json({ ok: true, ready: true, list: list, exams: exams, subjects: subjects, meta: meta });
    } catch (e) {
      console.error('study-get:', e);
      return json(EMPTY);
    }
  }
  /* ---------- 写（要后台令牌） ---------- */
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: '无效请求' }, 400); }
    if (!(await authOk(env, request, url))) return json({ error: '未授权' }, 401);
    if (!(await ensure(D1))) return json({ error: '成绩表没建起来（检查 D1 绑定）' }, 500);
    const act = clean(body.action, 20) || 'add';
    const now = Date.now();

    try {
      if (act === 'add') {
        const o = norm(body.data || body);
        const bad = invalid(o);
        if (bad) return json({ error: bad }, 400);
        const id = uid();
        await D1.prepare(INSERT_SQL).bind(...bindVals(id, o, now)).run();
        return json({ ok: true, id: id, item: Object.assign({ id: id }, o) });
      }

      /* 一场考试多科目：共享信息（日期 / 考试 / 类型 / 学期）只填一次，一次请求写多条 */
      if (act === 'addMany') {
        const shared = body.shared || {};
        const inRows = Array.isArray(body.rows) ? body.rows : [];
        if (!inRows.length) return json({ error: '没有要写入的科目' }, 400);
        if (inRows.length > 60) return json({ error: '一次最多 60 条' }, 400);
        const out = [], bad = [];
        inRows.forEach(function (r, i) {
          const o = norm({
            date: r.date || shared.date,
            exam: r.exam || shared.exam,
            kind: r.kind || shared.kind,
            term: r.term || shared.term,
            subject: r.subject, score: r.score, full: r.full,
            rank_c: r.rank_c, rank_g: r.rank_g, note: r.note
          });
          const err = invalid(o);
          if (err) { bad.push({ row: i + 1, subject: o.subject || '', reason: err }); return; }
          out.push(o);
        });
        if (!out.length) return json({ ok: false, error: '这些科目都有问题，一条都没写', skipped: bad }, 400);
        const ids = [];
        for (let i = 0; i < out.length; i += CHUNK) {
          const part = out.slice(i, i + CHUNK);
          const stmts = part.map(function (o, k) {
            const id = uid();
            ids.push(id);
            return D1.prepare(INSERT_SQL).bind(...bindVals(id, o, now + i + k));
          });
          await D1.batch(stmts);
        }
        return json({ ok: true, added: out.length, ids: ids, skipped: bad, skippedCount: bad.length });
      }

      if (act === 'update') {
        const id = clean(body.id, 64);
        if (!id) return json({ error: '缺少 id' }, 400);
        const o = norm(body.data || body);
        const bad = invalid(o);
        if (bad) return json({ error: bad }, 400);
        await D1.prepare('UPDATE study_scores SET date = ?, exam = ?, kind = ?, term = ?, subject = ?, score = ?,'
          + ' full = ?, rank_c = ?, rank_g = ?, note = ? WHERE id = ?')
          .bind(o.date, o.exam, o.kind, o.term, o.subject, o.score, o.full, o.rank_c, o.rank_g, o.note, id).run();
        return json({ ok: true, id: id, item: Object.assign({ id: id }, o) });
      }

      if (act === 'del') {
        const id = clean(body.id, 64);
        if (!id) return json({ error: '缺少 id' }, 400);
        const r = await D1.prepare('DELETE FROM study_scores WHERE id = ?').bind(id).run();
        return json({ ok: true, deleted: (r.meta && r.meta.changes) || 0 });
      }

      if (act === 'delExam') {
        /* 整场删除：按 (date, exam) 一次清掉一场考试的所有科目 */
        const date = normDate(body.date), exam = clean(body.exam, 60);
        if (!date) return json({ error: '缺少日期' }, 400);
        const sql = 'DELETE FROM study_scores WHERE date = ? AND ' + (exam ? 'exam = ?' : "(exam = '' OR exam IS NULL)");
        const r = await D1.prepare(sql).bind(...(exam ? [date, exam] : [date])).run();
        return json({ ok: true, deleted: (r.meta && r.meta.changes) || 0 });
      }
      /* 批量导入：只解析不写库，给后台的「解析预览」用 */
      if (act === 'preview') {
        const p = parseBulk(body.text);
        return json({ ok: true, total: p.rows.length, rows: p.rows.slice(0, 20), skipped: p.skipped.slice(0, 20), skippedCount: p.skipped.length, header: p.header, hint: p.hint });
      }

      if (act === 'bulk') {
        const p = parseBulk(body.text);
        if (!p.rows.length) {
          return json({ ok: false, error: '没有解析出有效记录（检查分隔符 / 列名）', skipped: p.skipped.slice(0, 30), hint: p.hint }, 400);
        }
        let deleted = 0;
        if (body.mode === 'replace') {
          const r = await D1.prepare('DELETE FROM study_scores').run();
          deleted = (r.meta && r.meta.changes) || 0;
        }
        let added = 0;
        /* 分批写：D1.batch 一次别塞太多 */
        for (let i = 0; i < p.rows.length; i += CHUNK) {
          const stmts = p.rows.slice(i, i + CHUNK).map(function (o, k) {
            return D1.prepare(INSERT_SQL).bind(...bindVals(uid(), o, now + i + k));
          });
          await D1.batch(stmts);
          added += stmts.length;
        }
        return json({
          ok: true, ready: true, added: added, deleted: deleted, total: p.rows.length,
          skipped: p.skipped.slice(0, 30), skippedCount: p.skipped.length, header: p.header, hint: p.hint
        });
      }

      if (act === 'wipe') {
        const r = await D1.prepare('DELETE FROM study_scores').run();
        return json({ ok: true, deleted: (r.meta && r.meta.changes) || 0 });
      }

      return json({ error: '未知 action' }, 400);
    } catch (e) {
      console.error('study-post:', e);
      return json({ error: '操作失败：' + (e && e.message ? e.message : '未知错误') }, 500);
    }
  }

  return json({ error: 'method not allowed' }, 405);
}
