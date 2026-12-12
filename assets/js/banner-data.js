/* ===== banner-data.js —— 博客首页横幅的「版面清单」（2026-12-12） =====
   ★ 这就是横幅的内容源。加一个活动 = 往下面数组里复制一段、改文字，不用动逻辑。
     渲染在 assets/js/blog-banner.js；样式在 assets/css/banner.css。

   ---- 三种版面（kind） ----
     'award'   年度博文評選：标题/副标题/CTA 由这里给，六个分区胶囊自动从
               blog-banner.js 的 AWARD.areas 生成，指向 /awards#aw-<id>
     'exam'    考试倒计时：日期读 assets/js/exam-cd.js（跟首页同一份），
               这里只给标题和一句祝词。★ 全站只支持一个倒计时版面（DOM id 固定）
     'custom'  自定义活动：什么都由这里给，用来挂新活动（圣诞、征文、投票……）

   ---- 加一个自定义版面，复制这段改就行 ----
     {
       kind: 'custom',
       year: '2026',                       // 年份徽标，可留空
       kicker: 'CHRISTMAS · 2026',         // 抬头等宽小字
       title: '寫下你對 2027 的期許',       // 大标题（20 字以内最好看）
       line: '平安夜與聖誕節，寫一句給明年。', // 副标题，可以用 <b>…</b>
       red: true,                          // true = 红色版（跟首考版面同一支红）
       chips: [                            // 可选：小的跳转胶囊，最多 6 个
         { label: '期許牆', sub: 'WALL', href: '/xmas' }
       ],
       cta: { label: '去寫一張', href: '/xmas' },   // 可选：主按钮
       art: 'medal'                        // 可选：右侧插画 'medal' | 'calendar' | 不写=没有
     },
   ★ 改完记得把 blog/index.html 里 banner-data.js 的 ?v= 换一个（不然浏览器吃缓存）。
   ★ 加完刷新 /blog 就能看到；不想要某个活动就把那一段删掉或整段注释掉。 */
window.BANNER_SLIDES = [
  {
    kind: 'award',
    year: '2026',
    kicker: 'HANKIKE 年度博文評選',
    title: '2026 年度名單已公布',
    line: '六個分區各一篇 · 評審讀完全文再給分，數據只佔四成',
    cta: { label: '查看年度之選', href: '/awards' },
    art: 'medal'
  },
  {
    kind: 'exam',
    exam: 'sk',
    red: true,
    year: '2027',
    kicker: '浙江首考 · 倒計時',
    title: '祝赵帅 2027 浙江首考大捷',
    cta: { label: '回首页看完整倒计时', href: '/', ghost: true },
    art: 'calendar'
  }
];
