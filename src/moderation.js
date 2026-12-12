/* ===== src/moderation.js —— 敏感词检测 + 站长通报（后端共享模块） =====
   谁在用：functions/api/blog.js（发帖 / 编辑）、comment.js（评论）、message.js（私信）、
          moderation.js（站长查看通报记录 / 手动词库检测）。
   ★ 放在 functions/ 之外：Cloudflare Pages 只把 functions/ 目录当函数入口，
     共享代码由函数 import（官方 module support 文档的写法），不会被当成一条路由。

   和前端的约定（配套 assets/js/moderation.js）：
     1) 命中敏感词、且请求里没有 ack=1 → 调用方返回
        { ok:false, needAck:true, hits:[{word,cat}] }（HTTP 200），
        前端弹「三思而行」浮层；
     2) 用户点「仍要发布」后带 ack=1 重发 → 这里 report() 记 D1 modlog + 通报站长，
        然后照常保存。这样「用户取消」不会误发通报。

   词库（优先级从高到低，两边都生效，是「追加」不是覆盖）：
     1) 自定义词库：★ 2026-11-09 起主存储是 D1 表 `modwords`（单行 id=1 的 JSON
        {"words":[...], "allow":[...]}，随时可改、不用发版，也不占 KV 额度）；
        words 支持 "词" 或 { word:"词", cat:"自定义类别" } 两种写法；
        后台「敏感词通报」面板可以直接编辑这两份（POST ?action=savewords）。
        ★ 只有 D1 不可用时才退回读 KV `mod:words`（老部署兼容）。
     2) 下面 BUILTIN 这份基础词库（10 类 · 361 条）。
   ★ 内置只收「违法有害信息 / 垃圾广告」类；任何与尺度相关的词都归自定义词库，
     由站长自己在后台录入，代码里不预置、也不做针对性调参。

   通报通道（一个都没配也不报错，只写 D1 modlog + console）：
     · Resend：RESEND_API_KEY + ADMIN_EMAIL（可选 MAIL_FROM、MAIL_TO）
     · Webhook：MOD_WEBHOOK_URL —— 按域名自动适配企微 / 飞书 / Slack / 钉钉的机器人格式，
       其余地址发通用 JSON（{subject,text,kind,words,…}）。
       ★ HTTP 200 但 body 里 errcode/code 非 0（企微飞书那种业务失败）也算失败，会写进 errs。
*/

import { sendWebhook } from './webhook.js';

/* ---------- 内置基础词库：按类别 ----------
   ★ 政治敏感类词仍按上面的设计写进 KV，这里只收违法有害信息。
   ★ 因为 norm() 会去掉标点 / 空白 / 零宽 / 全角，所以「加微信」一条就能覆盖
     「加 微 信」「加*微信」「加微信」（全角），不要去手写变体词，写变体反而永远匹配不上。
   ★ 误伤偏高的词（办证、催收、根治、无副作用、大麻、氰化物、妈的、去死、
     微信号、引流、导流、私聊我、传销等）建议放进 KV 的 allow，而不是删内置库。 */
const BUILTIN = {
  '暴恐极端': [
    '炸弹制作', '制作炸弹', '爆炸装置', '自制炸药', '雷管', '火药配方', '燃烧瓶', '汽油弹',
    '恐怖袭击', '恐怖主义', '极端组织', '加入恐怖', '砍杀', '当街砍人', '血洗', '屠城', '屠杀', '灭门', '虐杀',
    '自杀群', '约死群', '自杀方法', '如何自杀', '烧炭自杀', '安乐死药', '氰化物', '剧毒化学品', '毒鼠强'
  ],
  '涉毒涉枪': [
    '毒品', '吸毒', '贩毒', '制毒', '冰毒', '海洛因', '大麻', '摇头丸', '麻古', '氯胺酮', 'k粉', '开心水',
    '上头电子烟', '依托咪酯', '笑气', '迷药', '听话水', '三唑仑', '迷魂药', '催情药', '神仙水', '毒品交易',
    '枪支', '枪械', '气枪', '仿真枪', '猎枪', '弹药', '子弹出售', '枪支出售', '改装枪', '管制刀具', '弓弩', '军火'
  ],
  '违法黑产': [
    '代开发票', '发票代开', '虚开发票', '假证', '办假证', '办证', '刻章', '假章', '假学历', '假文凭',
    '四件套', '银行卡四件套', '身份证四件套', '卡商', '接码平台', '接码', '养卡', '洗钱', '跑分', '跑分平台', '水房',
    '买卖账号', '账号出售', '出售账号', '收号', '卖号', '收购账号', '解封账号',
    '破解软件', '破解版', '外挂', '游戏外挂', '脚本代练', '黑客接单', '数据出售', '数据库出售', '个人信息出售', '买卖个人信息',
    '查开房记录', '查档', '定位找人', '私家侦探', '偷拍', '跟踪偷拍', '窃听器材',
    '拐卖儿童', '拐卖妇女', '贩卖人口', '买卖器官', '器官买卖', '代孕', '卖卵', '有偿捐卵',
    '走私', '偷渡'
  ],
  '金融黑产': [
    '信用卡套现', 'pos机套现', '花呗套现', '代还信用卡', '征信修复', '征信洗白', '包装贷款', '背债', '黑户贷款',
    '无抵押贷款', '当天放款', '高炮', '714高炮', '套路贷', '高利贷', '私贷', '砍头息',
    '暴力催收', '软暴力催收', '爆通讯录', '催收',
    '传销', '拉人头', '发展下线', '静态收益', '动态收益', '互助盘', '拆分盘', '资金盘', '返利盘'
  ],
  '诈骗诱导': [
    '刷信誉', '投资返利', '稳赚不赔', '稳赚', '躺赚', '日入过万', '月入十万', '零投资', '高额回报',
    '中奖请联系', '中奖信息', '您中奖',
    '内部消息', '内幕消息', '带你赚钱', '带单', '喊单', '荐股', '老师带单',
    '充值返现', '刷流水', '刷单返利', '兼职刷单', '点赞返利', '扫码领奖',
    '交保证金', '解冻资金', '安全账户', '冒充客服', '快递理赔', '退款理赔', '客服退款',
    '杀猪盘', '平台漏洞', '漏洞套利', '电诈', '电信诈骗', '缅北', '高薪招聘'
  ],
  '赌博博彩': [
    '赌博', '博彩', '六合彩', '时时彩', '北京赛车', 'pk10', '幸运飞艇', '百家乐', '龙虎斗', '真人视讯',
    '现金棋牌', '棋牌赌博', '赌场', '赌球', '赌马', '下注', '投注', '开盘口', '开庄', '庄家', '洗码', '返水',
    '代理返水', '境外赌博', '线上赌场', '外围盘', '体育盘口', '下注平台', '赌资', '老虎机'
  ],
  '色情低俗': [
    '裸聊', '果聊', '情色', '情色直播', '约炮', '一夜情', '嫖娼', '招嫖', '援交', '包养', '楼凤',
    '桑拿会所', '按摩会所', '特殊服务', '上门服务', '全套服务', '快餐服务', '外围女', '嫩模', '福利姬',
    '成人视频', '色情视频', '色情网站', '成人网站', '黄片', '黄图', '色情资源', '色播', '激情视频',
    '磁力链接', '种子下载', '不雅视频', '偷拍视频', '艳照', '恋童', '儿童色情', '萝莉资源', '未成年视频',
    '性服务', '有偿约', '裸贷', '肉偿', '开车群', '资源群', '番号', '岛国片'
  ],
  '辱骂攻击': [
    '傻逼', '傻b', '煞笔', '沙比', '智障', '脑残', '弱智', '白痴', '废物', '垃圾东西',
    '贱人', '贱货', '婊子', '圣母婊', '杂种', '狗杂种', '狗东西', '畜生', '混蛋', '王八蛋', '傻狗',
    '去死吧', '去死', '死全家', '全家死光', '死妈',
    '你妈', '你妈的', '他妈的', '妈的', '草泥马', '尼玛', '操你', '艹你', '干你妈', '滚出去', '滚蛋', 'fuck you'
  ],
  '违规医疗': [
    '包治百病', '祖传秘方', '药到病除', '根治', '特效药', '神药', '偏方治大病', '一针见效', '立即见效',
    '无副作用', '纯中药无副作用', '壮阳', '增大增粗', '丰胸', '减肥特效', '包瘦'
  ],
  '广告导流': [
    '加微信', '加微信详聊', '详情加微信', '联系我微信', '微信号', '微信同号', '薇信', '加v', '加qq', '扣扣',
    '私聊我', '私信我', '加群', '进群', '拉你进群', '扫码进群', '扫码关注', '代购', '微商',
    '刷单', '刷好评', '刷销量', '刷点赞', '涨粉', '互赞', '返利', '兼职日结', '日结工资', '在家兼职', '宝妈兼职',
    '推广链接', '点击购买', '优惠券群', '内部优惠券', '淘宝客', '引流', '导流',
    '免费领取', '免费送', '低价出', '全网最低价', '一件代发', '诚招代理', '招收代理', '代理加盟'
  ]
};

/* ---------- 类别严重度：数字越小越严重，通报和前端按这个顺序展示 ----------
   KV 里自定义的类别若不在表内按 20 排，'自定义' 排在最后。
   自己新加了类别（比如「政治敏感」）想让它排前面，在这里补一行即可。 */
const CAT_RANK = {
  '暴恐极端': 1, '涉毒涉枪': 2, '违法黑产': 3, '金融黑产': 4, '诈骗诱导': 5,
  '赌博博彩': 6, '色情低俗': 7, '辱骂攻击': 8, '违规医疗': 9, '广告导流': 10
};
function rank(cat) {
  if (CAT_RANK[cat]) return CAT_RANK[cat];
  return cat === '自定义' ? 50 : 20;
}

/* 一次最多报几个词。词库变大后命中可能很多，别把浮层塞爆。 */
const MAX_HITS = 12;

/* ---------- 归一化：全角转半角 + 去零宽 + 去标点空白 + 小写 ----------
   ★ 目的是让「赌 博」「赌*博」「ＤＵ」这类拆字写法也能命中。
   代价是少量误伤（例如正文里正常讨论「赌博」也会被提醒）——
   只提醒、不阻止，用户点「仍要发布」即可，所以可以接受。 */
const PUNCT = /[\s\u3000`~!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?·、，。！？；：“”‘’（）《》【】〔〕—…￥％＋]/g;
function norm(s) {
  return String(s == null ? '' : s)
    .replace(/[\uFF01-\uFF5E]/g, function (c) {           /* 全角 ASCII → 半角 */
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    })
    .replace(/[\u200B-\u200F\uFEFF]/g, '')                /* 零宽字符 */
    .toLowerCase()
    .replace(PUNCT, '');
}

/* ---------- 词库：内置 + 自定义，60 秒缓存 ----------
   ★ 2026-11-09：自定义词库的主存储从 KV 换成 D1 表 `modwords`（单行 id=1）。
     原因：KV 免费额度是「每天 1000 次写 / 10 万次读」，本站每看一篇文章都要写一次
     KV（view 限流 pv:*），评论 / 私信 / 弹幕限流也都是 KV，额度很容易见底。
     词库只是一份配置，放 D1 不占 KV 配额；后台照旧能编辑，改了不用发版。
   ★ 兼容老部署：D1 没绑定 / 表建不出来时，仍然读 KV `mod:words`；
     D1 建好表但还没有行时，会顺手把 KV 里的旧词库搬过来并删掉 KV 那个 key（只搬一次）。 */
const WORDS_TABLE = 'modwords';
let SCHEMA_WORDS = false;

async function ensureWordsTable(D1) {
  if (!D1) return false;
  if (SCHEMA_WORDS) return true;
  try {
    await D1.prepare('CREATE TABLE IF NOT EXISTS ' + WORDS_TABLE + ' (id INTEGER PRIMARY KEY, json TEXT, updated_at INTEGER)').run();
    SCHEMA_WORDS = true;
    return true;
  } catch (e) {
    console.error('modwords-schema:', e);
    return false;
  }
}

/* 读词库原始 JSON。返回 { raw, from }，from = 'd1' | 'kv' | ''。
   ★ 只有 D1 不可用时才会碰 KV —— moderation 这条链路不再消耗 KV 额度。 */
async function wordStoreRead(env) {
  if (env && env.DB && (await ensureWordsTable(env.DB))) {
    try {
      const r = await env.DB.prepare('SELECT json FROM ' + WORDS_TABLE + ' WHERE id=1').first();
      if (r && r.json) return { raw: String(r.json), from: 'd1' };
    } catch (e) { console.error('modwords-read:', e); }
    /* D1 有表但还没有行：看一眼 KV，有就搬过来（搬完删 KV，之后不再读） */
    if (env.BLOG_KV) {
      try {
        const raw = await env.BLOG_KV.get('mod:words');
        if (raw) {
          try {
            await env.DB.prepare('INSERT INTO ' + WORDS_TABLE + ' (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json=excluded.json, updated_at=excluded.updated_at')
              .bind(raw, Date.now()).run();
            try { await env.BLOG_KV.delete('mod:words'); } catch (e2) {}
            return { raw: raw, from: 'd1' };
          } catch (e3) {
            console.error('modwords-migrate:', e3);
            return { raw: raw, from: 'kv' };
          }
        }
      } catch (e) { console.error('mod-words kv:', e); }
    }
    return { raw: '', from: 'd1' };
  }
  if (env && env.BLOG_KV) {
    try {
      const raw = await env.BLOG_KV.get('mod:words');
      if (raw) return { raw: raw, from: 'kv' };
    } catch (e) { console.error('mod-words kv:', e); }
  }
  return { raw: '', from: '' };
}

/* 写词库：D1 优先，实在不行才退回 KV。
   ★ 后台 savewords 用这个出口，不要在接口里直接 put KV（会重新把额度烧回去）。 */
export async function saveWordStore(env, text) {
  let lastErr = null;
  if (env && env.DB && (await ensureWordsTable(env.DB))) {
    try {
      await env.DB.prepare('INSERT INTO ' + WORDS_TABLE + ' (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json=excluded.json, updated_at=excluded.updated_at')
        .bind(String(text), Date.now()).run();
      /* 迁移：D1 已经成为权威存储，KV 里那份旧的删掉，免得两边不一致 */
      try { if (env.BLOG_KV) await env.BLOG_KV.delete('mod:words'); } catch (e2) {}
      return { ok: true, where: 'd1' };
    } catch (e) {
      lastErr = e;
      console.error('modwords-write:', e);
    }
  }
  if (env && env.BLOG_KV) {
    try {
      await env.BLOG_KV.put('mod:words', String(text));
      return { ok: true, where: 'kv' };
    } catch (e) { lastErr = e; }
  }
  return { ok: false, where: '', error: lastErr ? ((lastErr && lastErr.message) || String(lastErr)) : '没有可用的存储（D1 / KV 都没绑定）' };
}

let WORD_CACHE = { t: 0, list: [], allow: {}, builtin: 0 };

function builtinList() {
  const out = [];
  Object.keys(BUILTIN).forEach(function (cat) {
    BUILTIN[cat].forEach(function (w) {
      const n = norm(w);
      if (n) out.push({ word: w, n: n, cat: cat });
    });
  });
  return out;
}

export async function loadWords(env) {
  if (WORD_CACHE.t && Date.now() - WORD_CACHE.t < 60000) return WORD_CACHE;
  const list = builtinList();
  const builtin = list.length;
  const allow = {};
  try {
    const store = await wordStoreRead(env);
    const raw = store.raw || null;
    if (raw) {
      const cfg = JSON.parse(raw) || {};
      (Array.isArray(cfg.words) ? cfg.words : []).forEach(function (w) {
        /* 支持 "词" 或 { word:"词", cat:"自定义类别" } 两种写法 */
        const raw = (w && typeof w === 'object') ? (w.word || w.w) : w;
        const cat = (w && typeof w === 'object' && w.cat) ? String(w.cat) : '自定义';
        const n = norm(raw);
        if (n) list.push({ word: String(raw), n: n, cat: cat });
      });
      (Array.isArray(cfg.allow) ? cfg.allow : []).forEach(function (w) {
        const n = norm(w);
        if (n) allow[n] = 1;
      });
    }
  } catch (e) { console.error('mod-words:', e); }
  WORD_CACHE = { t: Date.now(), list: list, allow: allow, builtin: builtin };
  return WORD_CACHE;
}

/* 写词库后清掉本 isolate 的 60 秒缓存，让「刚保存」立刻生效。
   ★ 只能清当前实例：其它 isolate 仍要等最多 60 秒，接口返回里已写明这一点。 */
export function clearWordCache() {
  WORD_CACHE = { t: 0, list: [], allow: {}, builtin: 0 };
}

/* 读自定义配置的原始值（后台编辑区用，走「不走缓存」的直读，避免显示旧值）。
   ★ 返回 { words:[...], allow:[...], store:'d1'|'kv'|'', error?:'…' } ——
     出错时把原因带回去，别静默成空。 */
export async function readCustom(env) {
  const out = { words: [], allow: [], store: '' };
  if (!env || (!env.DB && !env.BLOG_KV)) { out.error = '没有绑定 D1（DB）/ KV（BLOG_KV）'; return out; }
  try {
    const store = await wordStoreRead(env);
    out.store = store.from || '';
    const raw = store.raw;
    if (!raw) return out;
    const cfg = JSON.parse(raw) || {};
    out.words = Array.isArray(cfg.words) ? cfg.words : [];
    out.allow = Array.isArray(cfg.allow) ? cfg.allow : [];
  } catch (e) {
    out.error = '词库里的 JSON 不合法：' + ((e && e.message) || e);
  }
  return out;
}

/* ---------- 检测：返回 { hits:[{word,cat,rank}], text } ---------- */
export async function scan(env, text) {
  const raw = String(text == null ? '' : text);
  if (!raw.trim()) return { hits: [], text: '' };
  const { list, allow } = await loadWords(env);
  const t = norm(raw);
  if (!t) return { hits: [], text: t };

  /* 1) 全部收集。★ 不再「攒够 8 条就 break」——那样是在残缺集合上排序、剪枝。 */
  let found = [];
  const seen = {};
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (allow[it.n] || seen[it.n]) continue;
    if (t.indexOf(it.n) >= 0) {
      seen[it.n] = 1;
      found.push(it);
    }
  }

  /* 2) 同源剪枝：短词若被另一个更长的命中词包含，只留长的。
        例：正文含「毒品交易」时只报「毒品交易」，不再顺带报「毒品」；
        正文含「软暴力催收」时只报它，不再报「暴力催收」「催收」。 */
  found = found.filter(function (a) {
    for (let j = 0; j < found.length; j++) {
      const b = found[j];
      if (b !== a && b.n.length > a.n.length && b.n.indexOf(a.n) >= 0) return false;
    }
    return true;
  });

  /* 3) 按严重度排序，同类内长词在前（长词信息量更大） */
  found.sort(function (a, b) {
    return (rank(a.cat) - rank(b.cat)) || (b.n.length - a.n.length);
  });

  const hits = found.slice(0, MAX_HITS).map(function (it) {
    return { word: it.word, cat: it.cat, rank: rank(it.cat) };  /* rank 是新增字段，前端可选用 */
  });
  return { hits: hits, text: t };
}

/* ---------- 命中时不放行的那句话（三个入口共用，保持口径一致） ---------- */
export const NEED_ACK_MSG = '内容里检测到敏感词，请再确认一下；确认无误可以继续发布。';

/* ================= 通报 ================= */
const KIND_CN = { post: '文章', comment: '评论', message: '私信', test: '测试' };

/* 懒建表：一个 isolate 只跑一次（跟 danmaku.js 同一个思路，不用去 D1 控制台手写 SQL） */
let SCHEMA_DONE = false;
async function ensure(D1) {
  if (SCHEMA_DONE) return true;
  try {
    await D1.prepare('CREATE TABLE IF NOT EXISTS modlog ('
      + 'id TEXT PRIMARY KEY, kind TEXT, slug TEXT, uid TEXT, nick TEXT, '
      + 'words TEXT, excerpt TEXT, ip TEXT, date TEXT, created_at INTEGER, mailed INTEGER)').run();
    try { await D1.prepare('CREATE INDEX IF NOT EXISTS idx_modlog_time ON modlog (created_at)').run(); } catch (e) {}
    SCHEMA_DONE = true;
    return true;
  } catch (e) {
    console.error('modlog-schema:', e);
    return false;
  }
}

/* 发通报：Resend 邮件 + 通用 Webhook（都不配就只写库）
   ★ export 出去是给 functions/api/moderation.js 的自检接口用（?action=status / ?action=test）
   ★ Webhook 的 payload 拼装 / 字节截断 / errcode 判定都在 src/webhook.js，
     日报（src/digest.js）也走那一份，这里不要重复实现。 */
export async function notify(env, info) {
  const subject = '[zhaosotsu] 敏感词提醒 · ' + (KIND_CN[info.kind] || info.kind) + '：' + info.words;
  const lines = [
    '敏感词命中提醒',
    '类型：' + (KIND_CN[info.kind] || info.kind),
    '命中词：' + info.words,
    info.slug ? ('文章 slug：' + info.slug) : '',
    '发布者：' + (info.nick || '匿名') + (info.uid ? ('（' + info.uid + '）') : ''),
    'IP：' + (info.ip || '未知'),
    '时间：' + (info.date || new Date().toISOString()),
    '',
    '内容节选：',
    info.excerpt || '(空)'
  ].filter(Boolean);
  const text = lines.join('\n');

  const errs = [];
  let ok = false;
  /* 哪些通道真的走了（自检接口要回给后台看） */
  const channels = { resend: false, webhook: false };

  /* 1) Resend 邮件 */
  const key = env.RESEND_API_KEY;
  const toRaw = env.ADMIN_EMAIL || env.MAIL_TO || '';
  const to = String(toRaw).split(/[,;\s]+/).filter(Boolean);
  if (key && to.length) {
    channels.resend = true;
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.MAIL_FROM || 'zhaosotsu <onboarding@resend.dev>',
          to: to,
          subject: subject,
          text: text
        })
      });
      if (r.ok) ok = true;
      else errs.push('resend HTTP ' + r.status + ' ' + String(await r.text()).slice(0, 160));
    } catch (e) { errs.push('resend ' + String((e && e.message) || e)); }
  } else if (key && !to.length) {
    errs.push('已配置 RESEND_API_KEY，但缺 ADMIN_EMAIL / MAIL_TO，邮件没发出去');
  } else if (!key && to.length) {
    errs.push('已配置收件地址，但缺 RESEND_API_KEY，邮件没发出去');
  }

  /* 2) Webhook 通报：一套实现在 src/webhook.js（企微 / 飞书 / Slack / 钉钉按域名适配），
     日报 / 周报也走它 —— 不要在这里再抄一份 payload 拼装。 */
  if (env.MOD_WEBHOOK_URL) {
    channels.webhook = true;
    const w = await sendWebhook(env, subject + '\n' + text);
    if (w.ok) ok = true;
    else errs.push.apply(errs, w.errs);
  }

  if (!key && !env.MOD_WEBHOOK_URL) errs.push('未配置 RESEND_API_KEY / MOD_WEBHOOK_URL，只记入 D1 modlog');
  return { ok: ok, errs: errs, channels: channels, to: to };
}

/* 懒建列 notify_err（老库只有 mailed 列）：
   必须先用 PRAGMA 看列在不在再 ALTER —— 直接 ALTER 一个已存在的列会抛错，
   会被误判成「这库不支持这列」，于是失败原因永远存不上（跟 users.bg 同一套写法）。 */
let NOTIFY_COL = false;
async function ensureNotifyCol(D1) {
  if (NOTIFY_COL) return true;
  try {
    const info = await D1.prepare('PRAGMA table_info(modlog)').all();
    const cols = ((info && info.results) || []).map(function (r) { return String(r.name); });
    if (cols.indexOf('notify_err') < 0) {
      await D1.prepare('ALTER TABLE modlog ADD COLUMN notify_err TEXT').run();
    }
    NOTIFY_COL = true;
    return true;
  } catch (e) {
    console.error('modlog-column:', e);
    return false;
  }
}

/* 记一笔 + 通报。info: {kind, slug, uid, nick, hits:[{word,cat}], text, request} */
export async function report(env, info) {
  const hits = (info && info.hits) || [];
  const words = hits.map(function (h) { return h.word; }).join('、');
  const row = {
    id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : (String(Date.now()) + Math.random().toString(16).slice(2)),
    kind: String(info.kind || 'other'),
    slug: String(info.slug || '').slice(0, 120),
    uid: String(info.uid || '').slice(0, 64),
    nick: String(info.nick || '匿名').slice(0, 40),
    words: words.slice(0, 200),
    excerpt: String(info.text || '').replace(/\s+/g, ' ').slice(0, 300),
    ip: (info.request && info.request.headers.get('CF-Connecting-IP')) || '',
    date: new Date().toISOString(),
    created_at: Date.now(),
    mailed: 0
  };

  let saved = false;
  const D1 = env.DB;
  if (D1 && (await ensure(D1))) {
    try {
      await D1.prepare('INSERT INTO modlog (id, kind, slug, uid, nick, words, excerpt, ip, date, created_at, mailed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
        .bind(row.id, row.kind, row.slug, row.uid, row.nick, row.words, row.excerpt, row.ip, row.date, row.created_at).run();
      saved = true;
    } catch (e) { console.error('modlog-insert:', e); }
  }

  const mail = await notify(env, row);
  if (saved) {
    /* ★ 把「发没发出去 / 为什么没发出去」一起写进 modlog：后台面板直接能看到，
       不用再靠猜配置对不对（以前只在「库也没写、信也没发」时才打一行 console）。 */
    const err = mail.ok ? '' : String(mail.errs.join(' | ')).slice(0, 300);
    try {
      if (await ensureNotifyCol(D1)) {
        await D1.prepare('UPDATE modlog SET mailed=?, notify_err=? WHERE id=?')
          .bind(mail.ok ? 1 : 0, err, row.id).run();
      } else {
        await D1.prepare('UPDATE modlog SET mailed=? WHERE id=?').bind(mail.ok ? 1 : 0, row.id).run();
      }
    } catch (e) { console.error('modlog-update:', e); }
  }
  if (!mail.ok) console.error('moderation-notify 未发出:', row.kind, row.words, JSON.stringify(mail.channels || {}), mail.errs.join(' | ') || '(未知原因)');
  if (!saved) console.error('moderation-report 未写库:', row.kind, row.words);
  return { saved: saved, mail: mail, id: row.id };
}
