/* ===== assets/js/study-admin.js —— 后台「学习记录」面板 =====
   · **一场考试多科目**：日期 / 考试 / 类型 / 学期 只填一次，科目行随便加减，
     一次提交写多条（POST /api/study `action:addMany`）—— 不用一科一科来、不用重复填场次信息
   · 记住「上次那场」：日期默认今天（北京时间），考试 / 类型 / 学期 / 科目列表 / 每个科目的满分
     自动带出来，下一次基本只填分数（localStorage: `sa:last` / `sa:full`）
   · 列表：编辑单条（走 `update`）、删单条、**删整场**（走 `delExam`）
   · 整段粘贴（`action:bulk`）留给「灌历史数据」，日常录新成绩用上面的表单就够
   ★ 单独一个文件：admin.js 已经 67KB，成绩录入别再往里塞。
   ★ 令牌直接读 localStorage['admin_token']（admin.js 里的 token 是 let，跨脚本取不稳）。 */
(function () {
  'use strict';

  var API = '/api/study';
  var LIST = [];              /* 当前全部记录 */
  var EDIT_ID = '';           /* 正在编辑的单条 id，空 = 新增一场 */
  var ROWS = [];              /* 科目行模型 [{subject,score,full,rank_c,rank_g}] */
  var FULL_MEM = {};          /* {科目: 满分} —— 满分只填一次，下次自动带 */
  var LAST = null;            /* {date,exam,kind,term,subjects:[]} */
  var K_LAST = 'sa:last', K_FULL = 'sa:full';

  /* 快捷科目（只是省打字，点一下加一行；满分会被 sa:full 记忆覆盖） */
  var QUICK = [['语文', 150], ['数学', 150], ['外语', 150], ['物理', 100], ['化学', 100],
               ['生物', 100], ['政治', 100], ['历史', 100], ['地理', 100], ['技术', 100]];

  function id(x) { return document.getElementById(x); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function val(x) { var e = id(x); return e ? String(e.value || '').trim() : ''; }
  function setVal(x, v) { var e = id(x); if (e) e.value = (v === null || v === undefined) ? '' : v; }

  /* 北京时间今天（跟 admin.js 的 clgDate() 同一套算法） */
  function today() { return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10); }
  function lsGet(k, d) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* ★ 2026-10-30：后台令牌已改成 HttpOnly cookie，JS 读不到、也不需要读。
     保留 tk() 只是为了下面拼头的代码不用全改；返回空串时后端会走 cookie。 */
  function tk() { return ''; }
  function say(msg, kind) {
    var m = id('sa-msg');
    if (!m) return;
    m.textContent = msg || '';
    m.style.color = kind === 'err' ? '#f87171' : (kind === 'ok' ? '#10b981' : 'var(--dim)');
  }
  function busy(btn, on, txt) {
    if (!btn) return;
    btn.disabled = !!on;
    btn.style.opacity = on ? '.6' : '';
    if (txt !== undefined) btn.textContent = txt;
  }
  function call(body) {
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tk() },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; });
    }).catch(function () { return { ok: false, error: '请求失败' }; });
  }
  function pull() {
    return fetch(API + '?action=all')
      .then(function (r) { return r.json(); })
      .then(function (d) { LIST = (d && d.list) || []; })
      .catch(function () { LIST = []; });
  }
  function refresh() { return pull().then(function () { render(); }); }
  function find(rid) {
    for (var i = 0; i < LIST.length; i++) if (LIST[i].id === rid) return LIST[i];
    return null;
  }
  function countSame(date, exam) {
    var n = 0;
    LIST.forEach(function (r) { if (r.date === date && (r.exam || '') === (exam || '')) n++; });
    return n;
  }

  /* 面板样式：只加录入区那几行网格（其余全用 admin.html 现成的 .card/.input/.btn/list-item） */
  function styles() {
    if (id('sa-css')) return;
    var s = document.createElement('style');
    s.id = 'sa-css';
    s.textContent = [
      '.sa-rows{display:flex;flex-direction:column;gap:8px}',
      '.sa-srow{display:grid;grid-template-columns:1.5fr 1fr 1fr .8fr .8fr 38px;gap:8px;align-items:center}',
      '.sa-srow .input{padding:8px 10px;font-size:13px}',
      '.sa-x{padding:6px 0!important;font-size:13px;color:var(--dim)}',
      '.sa-x:hover{color:#f87171;border-color:rgba(248,113,113,.5)}',
      '.sa-quick{display:flex;flex-wrap:wrap;gap:6px}',
      '.sa-chip{font-size:12px;padding:5px 10px;border-radius:99px;border:1px solid var(--line);background:transparent;color:var(--dim);cursor:pointer;transition:all .16s}',
      '.sa-chip:hover{color:var(--txt);border-color:var(--dim);transform:translateY(-1px)}',
      '.sa-chip:active{transform:scale(.96)}',
      /* 手机：科目行拆两排，班排 / 年级不能被藏掉（第一排 科目·得分·满分·✕，第二排 班排·年级） */
      '@media(max-width:720px){'
        + '.sa-srow{grid-template-columns:1.4fr 1fr 1fr 34px;grid-template-areas:"sub score full del" "rc rc rg rg";row-gap:6px}'
        + '.sa-srow>:nth-child(1){grid-area:sub}.sa-srow>:nth-child(2){grid-area:score}'
        + '.sa-srow>:nth-child(3){grid-area:full}.sa-srow>:nth-child(4){grid-area:rc}'
        + '.sa-srow>:nth-child(5){grid-area:rg}.sa-srow>:nth-child(6){grid-area:del}'
        + '.sa-srow{padding-bottom:8px;border-bottom:1px dashed var(--line)}'
        + '.sa-srow:last-child{padding-bottom:0;border-bottom:0}'
        + '}',
      '@media(prefers-reduced-motion:reduce){.sa-chip{transition:none!important}}'
    ].join('');
    document.head.appendChild(s);
  }
  /* ================= 面板骨架 ================= */
  function field(fid, label, ph) {
    return '<div class="field"><label>' + label + '</label>'
      + '<input id="' + fid + '" class="input" type="text" placeholder="' + esc(ph) + '"></div>';
  }
  function paint() {
    var P = (typeof panel === 'function') ? panel : function (h) { var e = id('panel'); if (e) e.innerHTML = h; };
    P('<h3 class="text-lg font-semibold mb-1">学习记录</h3>'
    + '<div class="text-xs mb-4" style="color:var(--dim)">一场考试一次写完：日期 / 考试 / 类型 / 学期 填一遍，科目行随便加减，一次提交写多条。数据存 D1（表 study_scores 首次写入自动建）</div>'
    + '<div id="sa-msg" class="text-sm mb-3" style="color:var(--dim)"></div>'

    /* ---- 一场考试（多科目） ---- */
    + '<div class="card p-4 mb-4" style="box-shadow:none">'
    +   '<div class="flex items-center justify-between gap-3 mb-3 flex-wrap">'
    +     '<b class="text-sm" id="sa-formtitle">录入一场考试</b>'
    +     '<span class="text-[11px] font-mono" id="sa-hint" style="color:var(--dim)"></span>'
    +     '<button class="btn btn-ghost" id="sa-cancel" style="display:none;padding:6px 12px">取消编辑</button>'
    +   '</div>'
    +   '<div class="grid gap-3 mb-3" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr))">'
    +     field('sa-date', '日期 *', '2026-09-12')
    +     field('sa-exam', '考试 / 场次', '高三上 月考一')
    +     field('sa-kind', '类型', '月考 / 期中 / 期末 / 模考')
    +     field('sa-term', '学期', '高三上')
    +   '</div>'
    +   '<div class="sa-rows" id="sa-rows"></div>'
    +   '<div class="flex items-center gap-2 flex-wrap mt-3" id="sa-rowtools">'
    +     '<button class="btn btn-ghost" id="sa-add" style="padding:6px 12px">＋ 加一科</button>'
    +     '<button class="btn btn-ghost" id="sa-reuse" style="padding:6px 12px">复用上次科目</button>'
    +     '<span class="text-[11px] font-mono" style="color:var(--dim)">快捷：</span>'
    +     '<div class="sa-quick" id="sa-quick"></div>'
    +   '</div>'
    +   '<div class="flex items-center gap-3 flex-wrap mt-4">'
    +     '<button class="btn btn-primary" id="sa-save">写入</button>'
    +     '<button class="btn btn-ghost" id="sa-clear">清空表单</button>'
    +     '<span class="text-xs" style="color:var(--dim)">日期也认 2026.9.12；满分只填一次，同名科目下次自动带出来</span>'
    +   '</div>'
    + '</div>'

    /* ---- 批量导入（历史数据） ---- */
    + '<div class="card p-4 mb-4" style="box-shadow:none">'
    +   '<div class="flex items-center justify-between gap-3 mb-3 flex-wrap">'
    +     '<b class="text-sm">灌历史成绩（整段粘贴）</b>'
    +     '<span class="text-[11px] font-mono" style="color:var(--dim)">TSV / CSV 都能贴，首行是表头会自动识别列</span>'
    +   '</div>'
    +   '<textarea id="sa-bulk" class="input" spellcheck="false" style="height:130px;font-family:ui-monospace,monospace;font-size:12.5px;line-height:1.7;resize:vertical" placeholder="'
    +     esc('日期\t考试\t类型\t学期\t科目\t得分\t满分\t班排名\t年级排名\n'
        + '2026-04-25\t高二下 期中\t期中\t高二下\t语文\t118\t150\t9\t46\n'
        + '2026-04-25\t高二下 期中\t期中\t高二下\t数学\t131\t150\t3\t12') + '"></textarea>'
    +   '<div class="flex items-center gap-3 flex-wrap mt-3">'
    +     '<button class="btn btn-ghost" id="sa-preview">解析预览</button>'
    +     '<button class="btn btn-primary" id="sa-import">导入（追加）</button>'
    +     '<button class="btn btn-danger" id="sa-replace">导入（替换全部）</button>'
    +     '<button class="btn btn-danger" id="sa-wipe" style="margin-left:auto">清空全部记录</button>'
    +   '</div>'
    +   '<div id="sa-prevout" class="text-xs mt-3 font-mono" style="color:var(--dim)"></div>'
    + '</div>'

    /* ---- 列表 ---- */
    + '<div class="list-tools"><input id="sa-search" class="input" placeholder="搜索科目 / 场次 / 备注…"><span class="tag" id="sa-total">—</span></div>'
    + '<div id="sa-list"></div>');
  }
  /* ================= 科目行 ================= */
  function rowHTML(r, i) {
    return '<div class="sa-srow" data-i="' + i + '">'
      + '<input class="input" id="sa-sub-' + i + '" data-k="subject" placeholder="科目" value="' + esc(r.subject) + '">'
      + '<input class="input" id="sa-score-' + i + '" data-k="score" inputmode="decimal" placeholder="得分" value="' + esc(r.score) + '">'
      + '<input class="input" id="sa-full-' + i + '" data-k="full" inputmode="decimal" placeholder="满分" value="' + esc(r.full) + '">'
      + '<input class="input sa-c" id="sa-rc-' + i + '" data-k="rank_c" inputmode="numeric" title="班级排名" placeholder="班排" value="' + esc(r.rank_c) + '">'
      + '<input class="input sa-g" id="sa-rg-' + i + '" data-k="rank_g" inputmode="numeric" title="年级排名" placeholder="年级" value="' + esc(r.rank_g) + '">'
      + '<button class="btn btn-ghost sa-x" type="button" data-sa-rm="' + i + '" title="删掉这一行">✕</button>'
      + '</div>';
  }
  /* DOM → ROWS：重渲染之前先把已经打的字收回来，别丢 */
  function syncRows() {
    ROWS = ROWS.map(function (r, i) {
      return {
        subject: val('sa-sub-' + i), score: val('sa-score-' + i), full: val('sa-full-' + i),
        rank_c: val('sa-rc-' + i), rank_g: val('sa-rg-' + i)
      };
    });
  }
  function blank() { return { subject: '', score: '', full: '', rank_c: '', rank_g: '' }; }
  function renderRows(focusLast) {
    var box = id('sa-rows');
    if (!box) return;
    box.innerHTML = ROWS.map(rowHTML).join('');
    paintSave();
    if (focusLast) {
      var e = id('sa-sub-' + (ROWS.length - 1));
      if (e && e.focus) e.focus();
    }
  }
  function addRow(sub, full) {
    syncRows();
    ROWS.push({
      subject: sub || '', score: '',
      full: (full != null ? full : (FULL_MEM[sub] || '')),
      rank_c: '', rank_g: ''
    });
    renderRows(true);
    paintQuick();
  }
  function rmRow(i) {
    syncRows();
    ROWS.splice(i, 1);
    if (!ROWS.length) ROWS.push(blank());
    renderRows();
    paintQuick();
  }
  /* 快捷科目：用过的科目（带记忆满分）排前面，已在这一场里的淡掉 */
  function paintQuick() {
    var box = id('sa-quick');
    if (!box) return;
    var have = {}, names = [];
    ROWS.forEach(function (r) { if (r.subject) { have[r.subject] = 1; } });
    Object.keys(FULL_MEM).forEach(function (n) { names.push(n); });
    QUICK.forEach(function (q) { if (names.indexOf(q[0]) < 0) names.push(q[0]); });
    box.innerHTML = names.map(function (n) {
      return '<button type="button" class="sa-chip" data-sa-quick="' + esc(n) + '"'
        + (have[n] ? ' style="opacity:.4"' : '') + '>' + esc(n)
        + (FULL_MEM[n] ? '<span style="opacity:.55"> ' + FULL_MEM[n] + '</span>' : '') + '</button>';
    }).join('');
  }
  function paintSave() {
    var b = id('sa-save');
    if (b) {
      /* 只数「真的能提交」的行 —— 写完一场后科目会留着、分数是空的，别把它们算进去 */
      var n = ROWS.filter(function (r) { return r.subject && r.score !== ''; }).length;
      b.textContent = EDIT_ID ? '保存修改' : ('写入 ' + n + ' 条');
    }
    var h = id('sa-hint');
    if (h) h.textContent = EDIT_ID ? '正在改一条，只改这一条' : ((LAST && LAST.exam) ? ('上次：' + LAST.date + ' · ' + LAST.exam) : '');
  }
  function paintMode() {
    var editing = !!EDIT_ID;
    var rt = id('sa-rowtools');
    if (rt) rt.style.display = editing ? 'none' : '';
    var t = id('sa-formtitle');
    if (t) t.textContent = editing ? '编辑单条记录' : '录入一场考试';
    var c = id('sa-cancel');
    if (c) c.style.display = editing ? '' : 'none';
    paintSave();
  }

  /* 新增模式：日期默认今天（北京时间），场次 / 类型 / 学期 / 科目列表 / 满分 都用上次那套 */
  function resetNew(keepShared) {
    EDIT_ID = '';
    if (!keepShared) {
      setVal('sa-exam', LAST ? LAST.exam : '');
      setVal('sa-kind', LAST ? LAST.kind : '');
      setVal('sa-term', LAST ? LAST.term : '');
    }
    setVal('sa-date', keepShared ? val('sa-date') : today());
    if (!val('sa-date')) setVal('sa-date', today());
    var subs = (LAST && LAST.subjects) || [];
    ROWS = subs.length
      ? subs.map(function (s) { return { subject: s, score: '', full: FULL_MEM[s] || '', rank_c: '', rank_g: '' }; })
      : [blank()];
    renderRows(false);
    paintQuick();
    paintMode();
  }
  function beginEdit(r) {
    EDIT_ID = r.id;
    setVal('sa-date', r.date); setVal('sa-exam', r.exam); setVal('sa-kind', r.kind); setVal('sa-term', r.term);
    ROWS = [{
      subject: r.subject || '',
      score: (r.score === null || r.score === undefined) ? '' : r.score,
      full: (r.full === null || r.full === undefined) ? '' : r.full,
      rank_c: (r.rank_c === null || r.rank_c === undefined) ? '' : r.rank_c,
      rank_g: (r.rank_g === null || r.rank_g === undefined) ? '' : r.rank_g
    }];
    renderRows(false);
    paintQuick();
    paintMode();
    say('改完点「保存修改」，或点「取消编辑」放弃');
  }
  function collect() {
    syncRows();
    return {
      shared: { date: val('sa-date'), exam: val('sa-exam'), kind: val('sa-kind'), term: val('sa-term') },
      rows: ROWS.filter(function (r) { return r.subject || r.score; })
    };
  }
  /* ================= 提交 ================= */
  function save() {
    var c = collect();
    if (!c.shared.date) { say('日期是必填的', 'err'); return; }
    if (!c.rows.length) { say('至少填一科再提交', 'err'); return; }
    var bad = [];
    c.rows.forEach(function (r, i) {
      if (!r.subject) bad.push('第 ' + (i + 1) + ' 行缺科目');
      else if (r.score === '') bad.push('第 ' + (i + 1) + ' 行（' + r.subject + '）缺得分');
    });
    if (bad.length) { say(bad.join('；'), 'err'); return; }

    /* 记住这一场：场次信息 + 科目列表 + 每个科目的满分（下次自动带出来） */
    function remember() {
      c.rows.forEach(function (r) {
        if (r.subject && r.full !== '') {
          var n = Number(String(r.full).replace(/[^\d.]/g, ''));
          FULL_MEM[r.subject] = isFinite(n) && n > 0 ? n : r.full;
        }
      });
      var subs = [];
      c.rows.forEach(function (r) { if (r.subject && subs.indexOf(r.subject) < 0) subs.push(r.subject); });
      LAST = { date: c.shared.date, exam: c.shared.exam, kind: c.shared.kind, term: c.shared.term, subjects: subs };
      lsSet(K_FULL, FULL_MEM);
      lsSet(K_LAST, LAST);
    }

    var btn = id('sa-save');
    busy(btn, true, EDIT_ID ? '保存中…' : '写入中…');
    say(EDIT_ID ? '正在保存修改…' : ('正在写入 ' + c.rows.length + ' 条…'));
    var req = EDIT_ID
      ? call({ action: 'update', id: EDIT_ID, data: Object.assign({}, c.rows[0], c.shared) })
      : call({ action: 'addMany', shared: c.shared, rows: c.rows });

    req.then(function (d) {
      if (!d.ok) {
        busy(btn, false, EDIT_ID ? '保存修改' : '写入');
        var extra = d.skipped && d.skipped.length
          ? '（' + d.skipped.map(function (s) { return '第 ' + (s.row || s.i || '?') + ' 行 ' + s.reason; }).join('；') + '）' : '';
        say((d.error || '写入失败') + extra, 'err');
        return;
      }
      remember();
      if (EDIT_ID) {
        say('已更新这一条', 'ok');
        resetNew(true);                 /* 改完回到「录入一场」模式 */
      } else {
        say('已写入 ' + d.added + ' 条'
          + (d.skippedCount ? '，跳过 ' + d.skippedCount + ' 条' : '')
          + ' —— 场次和科目都留着，接着录下一场吧', 'ok');
        /* 保留场次与科目（含满分），只清掉分数和排名 */
        ROWS = ROWS.map(function (r) {
          return { subject: r.subject, score: '', full: r.full, rank_c: '', rank_g: '' };
        });
        renderRows(false);
        paintQuick();
        paintMode();
      }
      refresh();
    });
  }

  /* ================= 批量导入（历史数据） ================= */
  function preview() {
    var text = val('sa-bulk'), out = id('sa-prevout');
    if (!text) { say('先把数据粘进文本框', 'err'); return; }
    busy(id('sa-preview'), true, '解析中…');
    say('解析中…');
    call({ action: 'preview', text: text }).then(function (d) {
      busy(id('sa-preview'), false, '解析预览');
      if (!d.ok) { say(d.error || '解析失败', 'err'); return; }
      say('解析到 ' + d.total + ' 条' + (d.skippedCount ? '，跳过 ' + d.skippedCount + ' 行' : ''), 'ok');
      if (!out) return;
      var cols = (d.header && d.header.length) ? d.header.join(' · ') : '（按默认列序）';
      out.innerHTML = '<div>列的对应：' + esc(cols) + '</div>'
        + (d.hint ? '<div class="mt-1" style="color:#f59e0b">' + esc(d.hint) + '</div>' : '')
        + d.rows.slice(0, 8).map(function (r) {
          return '<div class="mt-1">' + esc([r.date, r.exam, r.kind, r.term, r.subject, r.score,
            (r.full == null ? '' : '/' + r.full), r.rank_c, r.rank_g]
            .filter(function (x) { return x !== '' && x != null; }).join(' · ')) + '</div>';
        }).join('')
        + (d.total > 8 ? '<div class="mt-1">…还有 ' + (d.total - 8) + ' 条</div>' : '')
        + (d.skippedCount ? '<div class="mt-2" style="color:#f87171">跳过：'
            + esc(d.skipped.map(function (s) { return '第 ' + s.line + ' 行 ' + s.reason; }).join('；')) + '</div>' : '');
    });
  }

  function doImport(mode) {
    var text = val('sa-bulk');
    if (!text) { say('先把数据粘进文本框', 'err'); return; }
    if (mode === 'replace' && !confirm('会先清空库里现有的全部成绩，再导入这批，确定？')) return;
    say(mode === 'replace' ? '替换导入中…' : '导入中…');
    call({ action: 'bulk', text: text, mode: mode }).then(function (d) {
      if (!d.ok) { say(d.error || '导入失败', 'err'); return; }
      say('已导入 ' + d.added + ' 条'
        + (d.deleted ? '（先清空 ' + d.deleted + ' 条）' : '')
        + (d.skippedCount ? '，跳过 ' + d.skippedCount + ' 行' : ''), 'ok');
      refresh();
    });
  }

  function wipe() {
    if (!LIST.length) { say('库里本来就没有记录', 'err'); return; }
    if (!confirm('清空全部 ' + LIST.length + ' 条成绩记录？')) return;
    if (!confirm('再确认一次：这个动作不可撤销。')) return;
    say('清空中…');
    call({ action: 'wipe' }).then(function (d) {
      if (!d.ok) { say(d.error || '清空失败', 'err'); return; }
      say('已清空 ' + (d.deleted || 0) + ' 条', 'ok');
      refresh();
    });
  }
  /* ================= 列表 ================= */
  function render() {
    var box = id('sa-list');
    if (!box) return;
    var q = val('sa-search').toLowerCase();
    var list = LIST.slice().reverse().filter(function (r) {       /* 新的在上面 */
      if (!q) return true;
      return [r.subject, r.exam, r.kind, r.term, r.note, r.date].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    var tot = id('sa-total');
    if (tot) tot.textContent = list.length + ' / ' + LIST.length + ' 条';

    if (!list.length) {
      box.innerHTML = '<div class="text-sm py-8 text-center" style="color:var(--dim)">'
        + (LIST.length ? '没有匹配的记录' : '还没有记录：用上面的表单录一场考试，或把历史成绩粘进「灌历史成绩」') + '</div>';
      return;
    }

    box.innerHTML = list.map(function (r) {
      var rate = (typeof r.score === 'number' && r.full) ? Math.round(r.score / r.full * 1000) / 10 : null;
      var same = countSame(r.date, r.exam);
      var meta = '<b style="color:var(--txt)">' + esc(r.subject) + '</b> '
        + (r.score === null ? '—' : r.score) + (r.full != null ? ' / ' + r.full : '')
        + (rate === null ? '' : ' · ' + rate + '%')
        + (r.rank_c != null ? ' · 班排 ' + r.rank_c : '')
        + (r.rank_g != null ? ' · 年级 ' + r.rank_g : '');
      return '<div class="list-item">'
        + '<div class="min-w-0 flex-1">'
        +   '<div class="flex items-center gap-2 flex-wrap">'
        +     '<span class="text-[11px] font-mono" style="color:var(--dim)">' + esc(r.date) + '</span>'
        +     '<b class="text-sm">' + esc(r.exam || '未命名') + '</b>'
        +     (r.kind ? '<span class="tag">' + esc(r.kind) + '</span>' : '')
        +     (r.term ? '<span class="tag">' + esc(r.term) + '</span>' : '')
        +     (same > 1 ? '<span class="tag">本场 ' + same + ' 科</span>' : '')
        +   '</div>'
        +   '<div class="text-xs mt-1">' + meta + (r.note ? ' · ' + esc(r.note) : '') + '</div>'
        + '</div>'
        + '<div class="flex gap-2 flex-shrink-0 flex-wrap justify-end">'
        +   '<button class="btn btn-ghost" data-sa-edit="' + esc(r.id) + '" style="padding:6px 12px">编辑</button>'
        +   (same > 1 ? '<button class="btn btn-ghost" data-sa-delrow="' + esc(r.date + '|' + (r.exam || '')) + '" style="padding:6px 10px">删整场</button>' : '')
        +   '<button class="btn btn-danger" data-sa-del="' + esc(r.id) + '" style="padding:6px 12px">删除</button>'
        + '</div></div>';
    }).join('');
  }

  function reuseLast() {
    if (!LAST || !LAST.subjects || !LAST.subjects.length) { say('还没有「上次」可以复用', 'err'); return; }
    var have = {};
    ROWS.forEach(function (r) { if (r.subject) have[r.subject] = 1; });
    var added = 0;
    LAST.subjects.forEach(function (s) { if (!have[s]) { addRow(s, null); added++; } });
    setVal('sa-exam', LAST.exam); setVal('sa-kind', LAST.kind); setVal('sa-term', LAST.term);
    say(added ? ('已补上 ' + added + ' 科') : '上次那套科目已经在表里了', 'ok');
  }
  function bind() {
    var b;
    if ((b = id('sa-save'))) b.addEventListener('click', save);
    if ((b = id('sa-clear'))) b.addEventListener('click', function () { resetNew(false); say(''); });
    if ((b = id('sa-cancel'))) b.addEventListener('click', function () { resetNew(false); say('已退出编辑'); });
    if ((b = id('sa-add'))) b.addEventListener('click', function () { addRow(''); });
    if ((b = id('sa-reuse'))) b.addEventListener('click', reuseLast);
    if ((b = id('sa-preview'))) b.addEventListener('click', preview);
    if ((b = id('sa-import'))) b.addEventListener('click', function () { doImport('append'); });
    if ((b = id('sa-replace'))) b.addEventListener('click', function () { doImport('replace'); });
    if ((b = id('sa-wipe'))) b.addEventListener('click', wipe);
    if ((b = id('sa-search'))) b.addEventListener('input', render);

    var rows = id('sa-rows');
    if (rows) {
      rows.addEventListener('click', function (ev) {
        var t = ev.target;
        var i = t && t.getAttribute ? t.getAttribute('data-sa-rm') : null;
        if (i !== null && i !== undefined) rmRow(Number(i));
      });
      /* 科目名填好后自动补满分（sa:full 记忆），顺手刷新「写入 N 条」与快捷区 */
      rows.addEventListener('input', function (ev) {
        var t = ev.target;
        if (!t || !t.getAttribute) return;
        var k = t.getAttribute('data-k');
        var i = t.parentNode ? t.parentNode.getAttribute('data-i') : null;
        if (k === 'subject' && i !== null) {
          var f = id('sa-full-' + i);
          if (f && !f.value && t.value.trim() && FULL_MEM[t.value.trim()]) f.value = FULL_MEM[t.value.trim()];
        }
        syncRows();          /* 打字时就同步模型，按钮上的条数才跟手 */
        paintSave();
        paintQuick();
      });
      /* 最后一行的科目 / 得分按回车 = 加下一科；Ctrl(⌘)+Enter = 直接提交 */
      rows.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter') return;
        var t = ev.target;
        if (!t || !t.getAttribute) return;
        if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); save(); return; }
        var k = t.getAttribute('data-k');
        var i = t.parentNode ? Number(t.parentNode.getAttribute('data-i')) : -1;
        if (i === ROWS.length - 1 && (k === 'score' || k === 'subject')) { ev.preventDefault(); addRow(''); }
      });
    }

    var q = id('sa-quick');
    if (q) q.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target.closest('[data-sa-quick]') : null;
      if (t) addRow(t.getAttribute('data-sa-quick'), null);
    });

    var list = id('sa-list');
    if (list) list.addEventListener('click', function (ev) {
      var t = ev.target;
      var g = function (k) { return t && t.getAttribute ? t.getAttribute(k) : null; };
      var eid = g('data-sa-edit'), did = g('data-sa-del'), rowkey = g('data-sa-delrow');
      if (eid) {
        var r = find(eid);
        if (r) { beginEdit(r); window.scrollTo({ top: 0, behavior: 'smooth' }); }
        return;
      }
      if (did) {
        var rr = find(did);
        if (!rr || !confirm('删除「' + rr.date + ' ' + rr.subject + '」这条记录？')) return;
        call({ action: 'del', id: did }).then(function (d) {
          if (!d.ok) { say(d.error || '删除失败', 'err'); return; }
          say('已删除', 'ok');
          refresh();
        });
        return;
      }
      if (rowkey) {
        var p = String(rowkey).split('|'), date = p[0], exam = p[1] || '';
        var n = countSame(date, exam);
        if (!confirm('把 ' + date + (exam ? ' · ' + exam : '') + ' 这场的 ' + n + ' 条记录全删掉？')) return;
        call({ action: 'delExam', date: date, exam: exam }).then(function (d) {
          if (!d.ok) { say(d.error || '删除失败', 'err'); return; }
          say('已删掉这一场 ' + (d.deleted || 0) + ' 条', 'ok');
          refresh();
        });
      }
    });
  }

  /* admin.js 的 nav() 直接调这个全局函数 */
  window.studyView = function () {
    styles();
    /* 满分表：先铺一遍快捷科目的预设（语文150/选考100…），再用自己记的覆盖 */
    var seed = {};
    QUICK.forEach(function (q) { seed[q[0]] = q[1]; });
    FULL_MEM = Object.assign(seed, lsGet(K_FULL, {}) || {});
    LAST = lsGet(K_LAST, null);
    paint();
    bind();
    resetNew(false);
    say('读取中…');
    refresh().then(function () {
      say(LIST.length ? ('当前共 ' + LIST.length + ' 条记录') : '还没有记录：上面填一场考试就能写进去');
    });
  };





})();
