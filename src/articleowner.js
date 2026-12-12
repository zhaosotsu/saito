/* ===== src/articleowner.js —— 文章归属（author_uid）=====
   ★ 2026-11-09：昵称不是身份。
     站里出现两个同名昵称（比如手滑多注册了一个同名账号）之后，所有「按昵称找作者」
     的链路都会串号：用户主页把两个人的文章混在一起、文章页头像 / 链接指向另一个号。
     身份的权威字段是 `users.uid`，所以给 `articles` 补一列 `author_uid`：
       · 新发布文章时写入（见 functions/api/blog.js）；
       · 老数据没有这一列值时，按「昵称唯一 → 就是它；重名 → 最早注册的那个」兜底，
         保证同一篇文章每次解析到的都是同一个账号（不会这次指向 A、下次指向 B）。

   为什么用新列而不是塞进 articles.meta：
     admin.js 保存文章时会整份覆盖 meta（{desc,cover,tags,comments}），
     塞进去的 author_uid 会被下一次后台编辑冲掉。

   ★ 懒建列：先 PRAGMA 看列在不在再 ALTER。直接 ALTER 已存在的列会抛错，
     会被误判成「这库不支持这一列」（跟 users.bg / modlog.notify_err 同一套写法）。
     多个 isolate 同时 ALTER 时后到的会报 duplicate column，吞掉即可。
*/
let COL_OK = false;

export async function ensureAuthorUidCol(D1) {
  if (!D1) return false;
  if (COL_OK) return true;
  try {
    const info = await D1.prepare('PRAGMA table_info(articles)').all();
    const cols = ((info && info.results) || []).map(function (r) { return String(r.name); });
    if (cols.indexOf('author_uid') < 0) {
      try {
        await D1.prepare('ALTER TABLE articles ADD COLUMN author_uid TEXT').run();
      } catch (e) {
        /* 并发 ALTER 时另一个 isolate 已经加好了，不算失败 */
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
    }
    COL_OK = true;
    return true;
  } catch (e) {
    console.error('articles-author_uid:', e);
    return false;
  }
}

/* 按昵称找「主账号」：重名时取最早注册的那个（老文章都是它写的）。
   返回 { list, uid, dup } —— list 是全部同名账号，dup 是数量。
   ★ 不要用裸 `LIMIT 1`：SQLite 不保证顺序，同一篇文章会出现
     一会儿归 A、一会儿归 B（这正是同名账号串号看起来「时好时坏」的原因）。
   ★ 排序口径：first_login 优先（注册时就写了），没有再用 created_at / uid，保证结果稳定。 */
export async function ownersOfNick(D1, nick) {
  const out = { list: [], uid: '', dup: 0 };
  const n = String(nick == null ? '' : nick).trim();
  if (!D1 || !n) return out;
  try {
    const r = await D1.prepare(
      'SELECT uid, nick, first_login, created_at FROM users WHERE nick=? ' +
      'ORDER BY COALESCE(first_login,0) ASC, COALESCE(created_at,0) ASC, uid ASC'
    ).bind(n).all();
    out.list = (r && r.results) || [];
    out.dup = out.list.length;
    out.uid = out.dup ? String(out.list[0].uid || '') : '';
  } catch (e) { console.error('ownersOfNick:', e); }
  return out;
}

/* 发文章时决定 author_uid：
   1) 作者名和当前登录账号的昵称一致 → 就是当前账号（哪怕重名也不会记到另一个号上）；
   2) 作者名留空 → 认当前登录账号（发布必须登录且已认证）；
   3) 否则按昵称查：唯一 → 它；重名 → 最早注册的那个（跟读接口同一套兜底）；
   4) 都查不到 → 留空（不猜，读的时候再按昵称兜底）。
   参数 sessNick 是当前登录账号在 users 表里的昵称（调用方查好传进来）。 */
export async function pickAuthorUid(D1, authorText, sessUid, sessNick) {
  const a = String(authorText == null ? '' : authorText).trim();
  const su = String(sessUid || '');
  const sn = String(sessNick || '').trim();
  if (su && (!a || (sn && a === sn))) return su;
  if (!a) return '';
  const o = await ownersOfNick(D1, a);
  return o.uid || '';
}
