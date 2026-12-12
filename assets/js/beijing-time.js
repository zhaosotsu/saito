/* ===== beijing-time.js — 北京時間 + 倒計時（2026-11-11 跟 blog 版式对齐） ===== */
(function () {
  'use strict';

  /* ===== 配置 =====
     ★ 2026-12-12：日期 / 文案搬到 assets/js/exam-cd.js（window.EXAM_CD），
       博客首页横幅（assets/js/blog-banner.js）读的是同一份，改一处两处一起变。
       下面保留兜底值：万一 exam-cd.js 没加载（老的静态快照 / 缓存），卡片照样渲染。 */
  var CFG = window.EXAM_CD || {};
  var CD_SK = (CFG.sk && CFG.sk.start) || '2027-01-06T09:00:00+08:00'; // 浙江首考 开考时刻
  var CD_GK = (CFG.gk && CFG.gk.start) || '2027-06-07T09:00:00+08:00'; // 浙江高考 开考时刻
  var MOUNT = '#beijing-time';             // 挂载点

  var WEEK_JP = ['日', '月', '火', '水', '木', '金', '土'];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function set(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }

  /* 北京时间：UTC+8，读 getUTC* 字段，与设备时区无关 */
  function bjNow() { return new Date(Date.now() + 8 * 3600000); }

  /* 倒计时卡片 */
  function countdownCard(id, tone, title, sub, dateLabel) {
    var labels = ['日', '時', '分', '秒'];
    var suffix = ['Days', 'Hours', 'Mins', 'Secs'];
    var cells = '';
    for (var i = 0; i < 4; i++) {
      cells += '<div class="hm-cd-cell ' + tone + '">' +
        '<div id="' + id + suffix[i] + '" class="hm-cd-num">00</div>' +
        '<div class="hm-cd-lab">' + labels[i] + '</div></div>';
    }
    return '<div class="hm-cd">' +
      '<div class="hm-cd-head">' +
        '<span class="hm-dot ' + tone + '"></span>' +
        '<span class="hm-cd-name">' + title + '</span>' +
        '<span class="hm-cd-sub">' + sub + '</span>' +
        '<span class="hm-cd-date">' + dateLabel + '</span>' +
      '</div>' +
      '<div class="hm-cd-nums">' + cells + '</div>' +
    '</div>';
  }

  /* 生成模块 HTML */
  function render() {
    var sk = CFG.sk || {}, gk = CFG.gk || {};
    return '<section class="hm-hero">' +
      '<div class="hm-clock-card">' +
        '<div class="hm-kicker">BEIJING TIME · UTC+8 · 北京時間</div>' +
        '<div id="bjBig" class="hm-clock">00:00:00</div>' +
        '<div id="bjDate" class="hm-date"></div>' +
        '<div class="hm-tz">Asia/Shanghai</div>' +
      '</div>' +
      '<div class="hm-cd-grid">' +
        countdownCard('cd1', 'red', sk.label || '浙江 2027 首考', sk.sub || '学考・選考', sk.dateLabel || '2027/01/06') +
        countdownCard('cd2', 'blue', gk.label || '浙江 2027 高考', gk.sub || '語数外・選考', gk.dateLabel || '2027/06/07') +
      '</div>' +
    '</section>';
  }

  function setCountdown(prefix, ms) {
    if (ms < 0) ms = 0;
    var d = Math.floor(ms / 86400000);
    var h = Math.floor(ms % 86400000 / 3600000);
    var m = Math.floor(ms % 3600000 / 60000);
    var s = Math.floor(ms % 60000 / 1000);
    set(prefix + 'Days', pad2(d));
    set(prefix + 'Hours', pad2(h));
    set(prefix + 'Mins', pad2(m));
    set(prefix + 'Secs', pad2(s));
  }

  function tick() {
    var now = bjNow();
    set('bjBig', pad2(now.getUTCHours()) + ':' + pad2(now.getUTCMinutes()) + ':' + pad2(now.getUTCSeconds()));
    set('bjDate', now.getUTCFullYear() + ' 年 ' + (now.getUTCMonth() + 1) + ' 月 ' + now.getUTCDate() + ' 日 · ' + WEEK_JP[now.getUTCDay()] + '曜日');
    setCountdown('cd1', new Date(CD_SK).getTime() - Date.now());
    setCountdown('cd2', new Date(CD_GK).getTime() - Date.now());
  }

  /* 对齐整秒，抗漂移 */
  function loop() {
    tick();
    setTimeout(loop, 1000 - (Date.now() % 1000) + 15);
  }

  function init() {
    var mount = document.querySelector(MOUNT);
    if (!mount) return;
    mount.innerHTML = render();
    tick();
    loop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
