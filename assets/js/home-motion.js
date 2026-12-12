/* ===== home-motion.js — 首页进场动画（2026-11-11） =====
   为什么单独一个文件：blog 的列表卡片有 `.card-in` 交错淡入，首页新版式一开始没跟过来，
   看起来「动静对不上」。这里用**同一套节奏**（0.5s / cubic-bezier(.22,1,.36,1)，
   跟 motion.js 的 --e-out、blog.css 的 cardIn 一致）给首页补上入场。

   用法：
     window.hmEnter(选择器或节点, 每项间隔 ms, 最多几项, 起始延迟 ms)
   —— 只加一次（节点上有 data-hm-in 标记），动画结束会自己摘掉 class，
      所以之后的 hover 位移（transform）不会被 animation 的终帧压住。
   搜索 / 标签筛选的「重渲染」不会调用它，避免每敲一个字整页都在动；
   只有首屏、切视图、百科书架 / 传送门加载完才动。 */
(function () {
  'use strict';

  var reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  function toList(target) {
    if (!target) return [];
    if (typeof target === 'string') {
      return Array.prototype.slice.call(document.querySelectorAll(target));
    }
    if (target.nodeType === 1) return [target];
    if (typeof target.length === 'number') return Array.prototype.slice.call(target);
    return [];
  }

  function enter(target, step, max, base) {
    if (reduce) return;
    var els = toList(target);
    var gap = step == null ? 40 : step;
    var limit = max == null ? 12 : max;
    var delay0 = base || 0;

    for (var i = 0; i < els.length && i < limit; i++) {
      (function (el) {
        if (!el || el.nodeType !== 1) return;
        if (el.getAttribute('data-hm-in') === '1') return;
        el.setAttribute('data-hm-in', '1');
        el.classList.add('hm-enter');
        el.style.animationDelay = (delay0 + i * gap) + 'ms';
        el.addEventListener('animationend', function () {
          el.classList.remove('hm-enter');
          el.style.animationDelay = '';
          el.removeAttribute('data-hm-in');
        }, { once: true });
      })(els[i]);
    }
  }

  window.hmEnter = enter;

  /* 首屏静态区块：北京时间 / 倒计时 / 各区块抬头 / 私密事件卡
     （beijing-time.js 在 DOMContentLoaded 里才渲染，所以延后一点再取节点） */
  function initStatic() {
    enter('#beijing-time .hm-clock-card', 0, 1, 0);
    enter('#beijing-time .hm-cd', 70, 2, 90);
    enter('.hm-sec-head', 60, 8, 60);
    enter('#authSection', 0, 1, 200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(initStatic, 60); });
  } else {
    setTimeout(initStatic, 60);
  }
})();
