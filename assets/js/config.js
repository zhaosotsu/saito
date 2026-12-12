// 全局配置
const NOTION_API = '/api/notion';
const daysInMonth = { 1:31, 2:29, 3:31, 4:30, 5:31, 6:30, 7:31, 8:31, 9:30, 10:31, 11:30, 12:31 };

const QUOTES = [
    "現実はずっと想像の上を行く。",
    "偶然性さえ運命さ。",
    "いつ帰れる日が来るなら。",
    "窓側向いたままで微笑う。",
    "わからないことだらけ、でも安心できるの。",
    "触れることもできなくて。"
];

/* ★ 2026-11-11：首页「以当前月份优先顺次排列」。
   以前是 1 月 → 12 月硬排，11 月打开首页要先划过 10 个月的空档。
   现在从**当前月**起循环：11 月打开 = 11, 12, 1, 2 … 10。
   · monthOrder(base)      → 月份数组
   · monthRank(m)          → 该月在循环里的位置（0 = 本月）
   · monthYearOffset(m)    → 0 = 今年，1 = 翌年（跨过 12 月的那几个月）
   日历 / 时间线 / 卡片 / 列表四种视图都吃这一套，口径只此一份。 */
function monthOrder(base) {
    const start = Number(base) >= 1 && Number(base) <= 12
        ? Number(base)
        : (new Date().getMonth() + 1);
    const out = [];
    for (let i = 0; i < 12; i++) out.push((start - 1 + i) % 12 + 1);
    return out;
}
function monthRank(m, base) {
    const start = Number(base) >= 1 && Number(base) <= 12
        ? Number(base)
        : (new Date().getMonth() + 1);
    return (Number(m) - start + 12) % 12;
}
function monthYearOffset(m, base) {
    /* 循环顺序里，排在当前月之后的 1–12 月都是「翌年」 */
    const start = base || (new Date().getMonth() + 1);
    return Number(m) >= Number(start) ? 0 : 1;
}
window.monthOrder = monthOrder;
window.monthRank = monthRank;
window.monthYearOffset = monthYearOffset;
