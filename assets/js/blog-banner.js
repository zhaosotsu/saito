/* ===== blog-banner.js — 博客首页横幅（2026-12-12） =====
   两个版面：
     ① Hankike 2026 年度博文評選 → 跳 /awards（名單在那边，评出来的，不是自动算的）
     ② 2027 浙江首考倒计时（读 assets/js/exam-cd.js，跟首页 beijing-time.js 同一份配置）

   ★ 2026-12-12 改版：原来横幅里挂一个「分区看板」弹窗，按讚×5＋評論×3＋瀏覽×1 自动排名。
     那套算法不成立（全站几乎没人点讚，文学区数据全是 0-5 浏览），已经废掉：
       · 名單改由评審读完正文后人工定，写成 assets/js/award-data.js；
       · 展示改成一整页活动页 /awards；
       · 横幅这里只留入口 + 六个分区的跳转链接，不再拉 /api/blog —— 首屏零额外请求。
     改榜请改 award-data.js，别把这里再写回「按公式算」。 */
(function () {
  'use strict';

  var MOUNT = '#blog-banner';

  /* ===== ① 评选配置（只留横幅要用的：年份 + 六个分区的名字与锚点） ===== */
  var AWARD = {
    year: 2026,
    /* 分区（展示顺序）。锚点 #aw-<id> 对应 /awards 页里那一段 */
    areas: [
      { id: 'life',  name: '生活手記', en: 'LIFE' },
      { id: 'photo', name: '影像手帖', en: 'PHOTO' },
      { id: 'fic',   name: '文學創作', en: 'FICTION' },
      { id: 'wiki',  name: '百科專欄', en: 'WIKI' },
      { id: 'sound', name: '聲色現場', en: 'SOUND' },
      { id: 'study', name: '學習筆記', en: 'STUDY' }
    ]
  };

  /* ===== 小工具 ===== */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ts(s) { return new Date(s).getTime(); }
  function RM() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  /* 倒计时配置：key 是 EXAM_CD 里的 sk / gk，默认 sk（首考） */
  var examKey = 'sk';
  function skCfg(key) {
    var c = (window.EXAM_CD && window.EXAM_CD[key || 'sk']) || {};
    return {
      start: c.start || '2027-01-06T09:00:00+08:00',
      span: c.span || '2027.01.06 – 01.08',
      detail: c.detail || '政史地 100 分 · 英语 150 分'
    };
  }
  /* 2027-01-06T09:00:00+08:00 → 01.06 09:00 */
  function startText(iso) {
    var s = String(iso || '');
    return s.slice(5, 10).replace('-', '.') + ' ' + s.slice(11, 16);
  }

  /* ===== ② 插画（纯 SVG，配色在 banner.css 里按亮/暗、蓝/红分别给） ===== */
  var ART_A =
    '<svg class="hb-svg" viewBox="11 9 137 98" fill="none" aria-hidden="true" focusable="false">' +
      '<circle class="a-glow" cx="86" cy="58" r="47"/>' +
      '<circle class="a-ring" cx="86" cy="58" r="38"/>' +
      '<path class="a-rib" d="M72 68 L62 104 L78 96 L86 106 L86 68 Z"/>' +
      '<path class="a-rib" d="M100 68 L110 104 L94 96 L86 106 L86 68 Z"/>' +
      '<circle class="a-medal" cx="86" cy="54" r="25"/>' +
      '<circle class="a-medal-in" cx="86" cy="54" r="18"/>' +
      '<path class="a-star" d="M86 43 L88.7 50.3 L96.5 50.6 L90.4 55.4 L92.5 62.9 L86 58.6 ' +
        'L79.5 62.9 L81.6 55.4 L75.5 50.6 L83.3 50.3 Z"/>' +
      '<rect class="a-tix-b" x="14" y="66" width="36" height="23" rx="5"/>' +
      '<circle class="a-tix-d" cx="21.5" cy="77.5" r="2"/>' +
      '<line class="a-tix-l" x1="30" y1="73" x2="43" y2="73"/>' +
      '<line class="a-tix-l" x1="30" y1="82" x2="39" y2="82"/>' +
      '<path class="a-spark" d="M138 34l1.7 3.8 3.8 1.7-3.8 1.7-1.7 3.8-1.7-3.8-3.8-1.7 3.8-1.7z"/>' +
      '<path class="a-spark" d="M134 86l1.2 2.8 2.8 1.2-2.8 1.2-1.2 2.8-1.2-2.8-2.8-1.2 2.8-1.2z"/>' +
      '<path class="a-spark" d="M30 32l1.2 2.8 2.8 1.2-2.8 1.2-1.2 2.8-1.2-2.8-2.8-1.2 2.8-1.2z"/>' +
    '</svg>';

  var ART_B =
    '<svg class="hb-svg" viewBox="35 10 118 96" fill="none" aria-hidden="true" focusable="false">' +
      '<circle class="a-glow" cx="84" cy="58" r="47"/>' +
      '<circle class="a-ring" cx="84" cy="58" r="38"/>' +
      '<rect class="a-cal" x="36" y="18" width="86" height="78" rx="10"/>' +
      '<path class="a-cal-line" d="M36 38h86"/>' +
      '<line class="a-cal-pin" x1="56" y1="11" x2="56" y2="25"/>' +
      '<line class="a-cal-pin" x1="102" y1="11" x2="102" y2="25"/>' +
      '<text class="a-cal-mo" x="79" y="32" text-anchor="middle" font-size="8" letter-spacing="1.1">2027.01</text>' +
      '<text class="a-cal-num" x="79" y="80" text-anchor="middle" font-size="19">06–08</text>' +
      '<g transform="rotate(20 138 60)">' +
        '<rect class="a-pen" x="132" y="22" width="12" height="52" rx="3"/>' +
        '<path class="a-pen" d="M132 74h12l-6 12z"/>' +
      '</g>' +
    '</svg>';

  /* ===== ③ 版面（内容来自 assets/js/banner-data.js，加活动只改那个文件） ===== */
  var ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M12 5l7 7-7 7"/></svg>';

  /* 没取到 banner-data.js（老缓存 / 文件挂了）时的兜底，内容跟它里面那两版一致 */
  var FALLBACK = [
    { kind: 'award', year: '2026', kicker: 'HANKIKE 年度博文評選', title: '2026 年度名單已公布',
      line: '六個分區各一篇 · 評審讀完全文再給分，數據只佔四成',
      cta: { label: '查看年度之選', href: '/awards' }, art: 'medal' },
    { kind: 'exam', exam: 'sk', red: true, year: '2027', kicker: '浙江首考 · 倒計時',
      title: '祝赵帅 2027 浙江首考大捷',
      cta: { label: '回首页看完整倒计时', href: '/', ghost: true }, art: 'calendar' }
  ];

  /* 版面清单：只认 award / exam / custom 三种，缺字段的直接跳过，别让一条写错整块横幅白掉 */
  function slideList() {
    var raw = window.BANNER_SLIDES;
    if (!raw || !raw.length) return FALLBACK;
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var s = raw[i];
      if (!s || !s.title) continue;
      if (s.kind !== 'award' && s.kind !== 'exam' && s.kind !== 'custom') continue;
      out.push(s);
    }
    return out.length ? out : FALLBACK;
  }

  function artOf(s) {
    if (s.art === 'medal') return ART_A;
    if (s.art === 'calendar') return ART_B;
    return '';
  }
  function kickHTML(s) {
    return '<div class="hb-kick">' +
      (s.year ? '<span class="hb-yr">' + esc(s.year) + '</span>' : '') +
      esc(s.kicker || '') + '</div>';
  }
  function ctaHTML(s) {
    if (!s.cta || !s.cta.label) return '';
    return '<a class="hb-cta' + (s.cta.ghost ? ' ghost' : '') + '" href="' +
      esc(s.cta.href || '#') + '">' + esc(s.cta.label) + ARROW + '</a>';
  }
  function chipsHTML(list) {
    if (!list || !list.length) return '';
    var out = '';
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || !c.label) continue;
      out += '<a class="hb-chip" href="' + esc(c.href || '#') + '">' + esc(c.label) +
        (c.sub ? '<i>' + esc(c.sub) + '</i>' : '') + '</a>';
    }
    return out ? '<div class="hb-chips">' + out + '</div>' : '';
  }

  /* 'award'：六个分区胶囊自动生成，指向 /awards 里对应那一段 */
  function slideAward(s) {
    var chips = AWARD.areas.map(function (a) {
      return { label: a.name, sub: a.en, href: '/awards#aw-' + a.id };
    });
    return '<div class="hb-txt">' + kickHTML(s) +
        '<h2 class="hb-h">' + esc(s.title) + '</h2>' +
        (s.line ? '<p class="hb-p">' + s.line + '</p>' : '') +
        chipsHTML(chips) + ctaHTML(s) +
      '</div><div class="hb-art">' + artOf(s) + '</div>';
  }

  /* 'exam'：四格倒计时，日期读 assets/js/exam-cd.js（跟首页同一份） */
  function slideExam(s) {
    examKey = s.exam || 'sk';
    var sk = skCfg(examKey);
    var labs = ['日', '時', '分', '秒'], cells = '';
    for (var i = 0; i < 4; i++) {
      cells += '<div class="hb-cd-c">' +
        '<div class="hb-cd-n" id="hbcd' + i + '">00</div>' +
        '<div class="hb-cd-l">' + labs[i] + '</div></div>';
    }
    return '<div class="hb-txt">' + kickHTML(s) +
        '<h2 class="hb-h">' + esc(s.title) + '</h2>' +
        '<p class="hb-p"><span class="hb-p1">' + esc(sk.span) + '</span>' +
          '<span class="hb-pd"> · </span>' +
          '<span class="hb-p2">' + esc(sk.detail) + '</span></p>' +
        '<div class="hb-cd">' + cells + '</div>' +
        '<div class="hb-brow">' +
          '<span class="hb-cd-note" id="hb-cd-note">距 ' + esc(startText(sk.start)) + ' 開考 · 北京時間</span>' +
          ctaHTML(s) +
        '</div>' +
      '</div><div class="hb-art">' + artOf(s) + '</div>';
  }

  /* 'custom'：新活动都走这里，什么都不写就只有一个标题 */
  function slideCustom(s) {
    var art = artOf(s);
    return '<div class="hb-txt">' + kickHTML(s) +
        '<h2 class="hb-h">' + esc(s.title) + '</h2>' +
        (s.line ? '<p class="hb-p">' + s.line + '</p>' : '') +
        chipsHTML(s.chips) + ctaHTML(s) +
      '</div>' + (art ? '<div class="hb-art">' + art + '</div>' : '');
  }

  function slideHTML(s, idx, total) {
    var body = s.kind === 'exam' ? slideExam(s) : (s.kind === 'award' ? slideAward(s) : slideCustom(s));
    return '<article class="hb-slide ' + (s.red ? 'hb-b' : 'hb-a') + '" role="group" ' +
        'aria-roledescription="幻灯片" aria-label="第 ' + (idx + 1) + ' 版，共 ' + total +
        ' 版：' + esc(s.title) + '">' + body + '</article>';
  }

  /* ===== ⑤ 轮播 ===== */
  var root, track, slides = [], dots = [], cur = 0, timer = null, hovered = false;
  var AUTO = 6500;

  function paint(i) {
    if (!slides.length) return;
    cur = (i + slides.length) % slides.length;
    track.style.transform = 'translateX(' + (-cur * 100) + '%)';
    for (var k = 0; k < slides.length; k++) {
      var on = k === cur;
      slides[k].setAttribute('aria-hidden', on ? 'false' : 'true');
      /* inert：非当前版面里的按钮不再被 Tab 摸到（老浏览器忽略即可） */
      try { slides[k].inert = !on; } catch (e) {}
    }
    for (var d = 0; d < dots.length; d++) {
      dots[d].classList.toggle('on', d === cur);
      dots[d].setAttribute('aria-selected', d === cur ? 'true' : 'false');
    }
    root.classList.toggle('hb-b-on', slides[cur].className.indexOf('hb-b') >= 0);
  }
  function autoNext() {
    if (RM() || hovered || document.hidden) return;
    paint(cur + 1);
  }
  function restart() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (RM()) return;
    timer = setTimeout(function () { autoNext(); restart(); }, AUTO);
  }
  function goto(i) { paint(i); restart(); }

  function initCarousel() {
    track = root.querySelector('.hb-track');
    slides = Array.prototype.slice.call(root.querySelectorAll('.hb-slide'));
    dots = Array.prototype.slice.call(root.querySelectorAll('.hb-dot'));

    root.addEventListener('click', function (e) {
      var t = e.target;
      var dot = t.closest ? t.closest('[data-go]') : null;
      if (dot) { goto(Number(dot.getAttribute('data-go')) || 0); return; }
      var nb = t.closest ? t.closest('[data-step]') : null;
      if (nb) { goto(cur + (Number(nb.getAttribute('data-step')) || 1)); return; }
    });

    /* 悬停 / 聚焦时暂停自动轮播（别在人看的时候自己翻页） */
    root.addEventListener('mouseenter', function () { hovered = true; });
    root.addEventListener('mouseleave', function () { hovered = false; restart(); });
    root.addEventListener('focusin', function () { hovered = true; });
    root.addEventListener('focusout', function () {
      setTimeout(function () {
        if (!root.contains(document.activeElement)) { hovered = false; restart(); }
      }, 0);
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) restart(); });

    /* 手机上左右滑 */
    var sx = 0, sy = 0, down = false;
    var vp = root.querySelector('.hb-vp');
    vp.addEventListener('pointerdown', function (e) {
      down = true; sx = e.clientX; sy = e.clientY;
    });
    vp.addEventListener('pointerup', function (e) {
      if (!down) return;
      down = false;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy)) goto(cur + (dx < 0 ? 1 : -1));
    });
    vp.addEventListener('pointercancel', function () { down = false; });

    /* 键盘：整个横幅拿到焦点时 ← → 翻页 */
    root.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); goto(cur + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); goto(cur - 1); }
    });

    paint(0);
    if (slides.length > 1) restart();   /* 只有一个版面就不用自己翻页 */
  }

  /* ===== ⑥ 首考倒计时（跟首页 beijing-time.js 同一个时间源） ===== */
  function tickCd() {
    var sk = skCfg(examKey);
    var left = ts(sk.start) - Date.now();
    var over = left <= 0;
    if (over) left = 0;
    var d = Math.floor(left / 86400000);
    var h = Math.floor(left % 86400000 / 3600000);
    var m = Math.floor(left % 3600000 / 60000);
    var s = Math.floor(left % 60000 / 1000);
    var v = [d, h, m, s];
    for (var i = 0; i < 4; i++) {
      var el = document.getElementById('hbcd' + i);
      if (el) el.textContent = pad2(v[i]);
    }
    var note = document.getElementById('hb-cd-note');
    if (note) {
      note.textContent = over ? '已开考 · 祝一切顺利' : '距 ' + startText(sk.start) + ' 開考 · 北京時間';
    }
  }
  function cdLoop() {
    tickCd();
    setTimeout(cdLoop, 1000 - (Date.now() % 1000) + 15);
  }

  /* ===== ⑤ 启动 ===== */
  function init() {
    root = document.querySelector(MOUNT);
    if (!root) return;

    /* 版面数量、点、aria 文案全部由 banner-data.js 的数组决定 */
    var list = slideList(), i, bodyHTML = '', dotHTML = '';
    for (i = 0; i < list.length; i++) bodyHTML += slideHTML(list[i], i, list.length);
    for (i = 0; i < list.length; i++) {
      dotHTML += '<button type="button" class="hb-dot" data-go="' + i + '" role="tab" ' +
        'aria-label="第 ' + (i + 1) + ' 版" aria-selected="' + (i === 0) + '"></button>';
    }
    root.innerHTML =
      '<div class="hb' + (list.length < 2 ? ' hb-single' : '') + '" role="region" ' +
          'aria-roledescription="轮播" aria-label="站内公告">' +
        '<div class="hb-vp"><div class="hb-track">' + bodyHTML + '</div></div>' +
        '<div class="hb-dots" role="tablist" aria-label="横幅版面">' + dotHTML + '</div>' +
        '<div class="hb-nav">' +
          '<button type="button" class="hb-nb" data-step="-1" aria-label="上一版">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
              'stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
          '<button type="button" class="hb-nb" data-step="1" aria-label="下一版">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
              'stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>' +
        '</div>' +
      '</div>';

    initCarousel();
    if (examKey && window.EXAM_CD) cdLoop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
