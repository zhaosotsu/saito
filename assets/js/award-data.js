/* ===== award-data.js —— 年度博文評選 名單（示例数据）=====
   ★ 这是**示例数据**，不是真实名单。开源版把原来那份真实评选结果换掉了：
     真实名单里是站内作者的文章标题和昵称，属于第三方信息，不适合随代码公开。
   ★ 页面 /awards 渲染时会去 /api/blog 拉一次实时数据覆盖瀏覽 / 讚 / 評論；
     拉不到就用這裡 baked 的數字（頁面照常可讀，不會空白）。
   ★ 换成自己的名单只改这个文件：slug 是文章地址（/blog/<slug>），
     q 是評審給的質量分（1–10），num 是站內數據。
   ★ 数据结构（award-page.js 按这个渲染，字段缺一个就会渲染错）：
     year / asOf / top / areas[] / special[] / method[]
     area   : { id, name, en, count, note?, winner, picks[] }
     winner : { slug, q, title, author, date, num, blurb }
     picks  : { slug, q, title, author, date, num, line }
     special: { name, en, slug, title, line }
     method : { k, v } */
window.AWARD_2026 = {
  year: 2026,
  asOf: '2026-12-12',

  /* ---------- 年度之選（五個「博文」分區的區冠軍裡綜合分最高的一篇） ---------- */
  top: {
    slug: 'demo-01', q: 8.6, title: '示例：城市漫步手記', author: '示例作者 A', date: '2026-02-23',
    num: { views: 90, likes: 2, comments: 4 },
    blurb: '示例条目。这里放「为什么是它」的一段短评：写法、落点、和同期其他文章的差别。評審分 8.6，數據分 6.1，綜合 7.6。'
  },

  /* ---------- 六個分區 ---------- */
  areas: [
    {
      id: 'life', name: '生活手記', en: 'LIFE', count: 37,
      note: '示例说明：本區共 37 篇，年度之選也出自本區，區獎順延給下一名。',
      winner: {
        slug: 'demo-02', q: 7.0, title: '示例：一路吃過去的流水帳', author: '示例作者 A', date: '2026-10-02',
        num: { views: 61, likes: 0, comments: 1 },
        blurb: '示例短评。六塊錢的糯米飯、十塊錢的豆腐腦這種細節，是這類文章唯一站得住的地方。'
      },
      picks: [
        { slug: 'demo-03', q: 5.0, title: '示例：本區數據最高的一篇', author: '示例作者 B', date: '2026-08-11', num: { views: 115, likes: 0, comments: 10 },
          line: '示例：數據最高但篇幅太短，情緒到了、分量沒到。' },
        { slug: 'demo-04', q: 6.0, title: '示例：信息密度很高的一篇', author: '示例作者 B', date: '2026-09-30', num: { views: 24, likes: 0, comments: 2 },
          line: '示例：資料齊，但引用殘留沒清乾淨，讀起來像代筆。' }
      ]
    },
    {
      id: 'photo', name: '影像手帖', en: 'PHOTO', count: 130,
      note: '示例说明：絕大多數是單圖搬運，成組的原創圖集才算作品。',
      winner: {
        slug: 'demo-05', q: 6.0, title: '示例：一組帶日期的夏天', author: '示例作者 C', date: '2026-08-28',
        num: { views: 59, likes: 0, comments: 10 },
        blurb: '示例短评。這一區比的不是文筆，是誰把一組圖整理成了作品。'
      },
      picks: [
        { slug: 'demo-06', q: 6.0, title: '示例：同一題材的兩種取景', author: '示例作者 C', date: '2026-10-01', num: { views: 20, likes: 0, comments: 0 },
          line: '示例：兩版並列，對照起來最好看。' },
        { slug: 'demo-07', q: 5.0, title: '示例：三張連拍配一句話', author: '示例作者 C', date: '2026-09-13', num: { views: 28, likes: 0, comments: 1 },
          line: '示例：短，但這一區的日常感就是靠這種短篇撐著。' }
      ]
    },
    {
      id: 'fic', name: '文學創作', en: 'FICTION', count: 18,
      note: '示例说明：這一區不看數據，只看文本。',
      winner: {
        slug: 'demo-08', q: 9.3, title: '示例：一篇瀏覽 0 次的小說', author: '示例作者 D', date: '2026-11-28',
        num: { views: 0, likes: 0, comments: 0 },
        blurb: '示例短评。借具體的體感細節寫身體記憶，雙線最後收在同一個動作上。'
      },
      picks: [
        { slug: 'demo-09', q: 9.1, title: '示例：語義柔化與訴求', author: '示例作者 E', date: '2026-11-28', num: { views: 2, likes: 0, comments: 0 },
          line: '示例：把衝突抹平、把訴求也抹掉了。' },
        { slug: 'demo-10', q: 9.0, title: '示例：以經典文本為骨架', author: '示例作者 F', date: '2026-11-28', num: { views: 3, likes: 0, comments: 0 },
          line: '示例：語言質感全批第一。' }
      ]
    },
    {
      id: 'wiki', name: '百科專欄', en: 'WIKI', count: 6,
      note: '示例说明：工具性條目，只評區獎。',
      winner: {
        slug: 'demo-11', q: 10.0, title: '示例：一篇工程量最大的長條目', author: '示例作者 A', date: '2026-11-11',
        num: { views: 169, likes: 0, comments: 2 },
        blurb: '示例短评。信息欄、導航框、逐句來源俱全，評審滿分；按慣例「年度博文」只在五個博文分區裡選，它拿區獎。'
      },
      picks: [
        { slug: 'demo-12', q: 8.0, title: '示例：一個節氣系列的第一篇', author: '示例作者 A', date: '2026-11-11', num: { views: 4, likes: 0, comments: 0 },
          line: '示例：體例最完整的一篇。' },
        { slug: 'demo-13', q: 7.0, title: '示例：一個節氣系列的第二篇', author: '示例作者 A', date: '2026-11-11', num: { views: 15, likes: 0, comments: 0 },
          line: '示例：多媒體最豐富的一篇。' }
      ]
    },
    {
      id: 'sound', name: '聲色現場', en: 'SOUND', count: 10,
      note: '示例说明：十篇裡有六篇是原文或音頻直搬，只有三篇做了二次加工。',
      winner: {
        slug: 'demo-14', q: 6.0, title: '示例：一次被認真討論過的音樂帖', author: '示例作者 G', date: '2026-08-30',
        num: { views: 81, likes: 0, comments: 12 },
        blurb: '示例短评。來源、兩次更新都交代清楚，12 條評論是本區最多的一篇。'
      },
      picks: [
        { slug: 'demo-15', q: 7.0, title: '示例：中日對譯的歌詞整理', author: '示例作者 G', date: '2026-09-26', num: { views: 20, likes: 0, comments: 2 },
          line: '示例：歌詞對譯完整、主題解讀在線。' },
        { slug: 'demo-16', q: 7.0, title: '示例：粉絲自製的網頁企劃', author: '示例作者 H', date: '2026-09-12', num: { views: 21, likes: 0, comments: 2 },
          line: '示例：玩法、曲庫、免責聲明一條不缺。' }
      ]
    },
    {
      id: 'study', name: '學習筆記', en: 'STUDY', count: 8,
      note: '示例说明：看的是能不能直接拿去當範文。',
      winner: {
        slug: 'demo-17', q: 9.0, title: '示例：雙立場同框的英語範文', author: '示例作者 I', date: '2026-09-15',
        num: { views: 31, likes: 0, comments: 0 },
        blurb: '示例短评。句型與語法拆解齊全，是可以直接拿去背的那種。'
      },
      picks: [
        { slug: 'demo-18', q: 8.0, title: '示例：書信體範文＋中英對照', author: '示例作者 I', date: '2026-08-12', num: { views: 26, likes: 0, comments: 2 },
          line: '示例：筆記體系是全區最完整的。' },
        { slug: 'demo-19', q: 8.0, title: '示例：敘事完整的一篇續寫', author: '示例作者 I', date: '2026-09-25', num: { views: 32, likes: 0, comments: 1 },
          line: '示例：個別句有語法瑕疵，但作為續寫範文夠用。' }
      ]
    }
  ],

  /* ---------- 特別獎（不受分區限制） ---------- */
  special: [
    { name: '數據之最', en: 'MOST READ', slug: 'demo-20', title: '示例：全站瀏覽與評論最多的一篇',
      line: '示例：它不是文章，是那天大家真的需要的東西——數據之最就給這種剛需。' },
    { name: '沉默的佳作', en: 'QUIET GEM', slug: 'demo-21', title: '示例：8 次瀏覽但評審 7.0',
      line: '示例：剋制、有畫面，是今年最被錯過的一篇。' },
    { name: '年度企劃', en: 'SERIES', slug: 'demo-22', title: '示例：一個四篇一套的系列',
      line: '示例：全年最像「做出來的一個項目」的東西。' },
    { name: '最多討論', en: 'MOST TALKED', slug: 'demo-23', title: '示例：14 條評論的一篇',
      line: '示例：拿獎的其實是評論區——今年最熱鬧的一次圍觀。' }
  ],

  /* ---------- 評選方式（页面底部那四行） ---------- */
  method: [
    { k: '範圍', v: '示例：當年 1 月 1 日 – 12 月 11 日、站內可見的文章；按標籤歸到六個分區，多標籤的按 FICTION → WIKI → SOUND → STUDY → LIFE → PHOTO 優先歸區。' },
    { k: '評審', v: '示例：每個分區的候選由評審逐篇讀完全文，按語言質感、結構、原創性、完成度打 1–10 分；文學創作一區數據近乎為零，只看文本。' },
    { k: '數據', v: '示例：瀏覽 ×1 ＋ 讚 ×5 ＋ 評論 ×3，再按全站最高值歸一到 10 分。讚在站內極稀缺，所以權重給 5；瀏覽最廉價，只用來區分量級。' },
    { k: '綜合', v: '示例：綜合分 = 評審分 × 60% ＋ 數據分 × 40%，同分先看評審分。六個分區的第一名為「區年度之選」；「年度之選」只在五個博文分區的區冠軍裡選。' }
  ]
};
