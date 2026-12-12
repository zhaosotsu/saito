# zhaosotsu.com 项目架构说明

> 更新：2026-11-11
> 用途：给接手的人（或 AI 工具）一份全局地图。改代码前先看「四、已知的坑」。

---

## 一、技术栈

- 前端：静态 HTML/CSS/JS（`assets/`、`blog/`）
- 后端：Cloudflare Pages Functions（`functions/api/`）
- 数据：Notion（文章元数据）+ Cloudflare D1（正文/用户/评论/访问）+ Cloudflare KV（会话/版本/缓存）

---

## 二、项目地图

### 后端 `functions/api/`

| 文件 | 路由 | 职责 |
|---|---|---|
| `blog.js` | `/api/blog` | 文章列表（GET）、详情（GET ?slug=）、发布/编辑/浏览/点赞（POST） |
| `wiki.js` | `/api/wiki` | ★ **站内百科专区**（2026-11-11 新增）：`GET` 只返回 **Tags 含「百科」** 且未下架（D1 `pub≠0`）的文章，字段 `slug / no / title / desc / date / tags / pinned / starred`。首页「百科專區」书架 + 事件名的站内条目匹配都读它。Notion 查询带 `Pin desc, No desc` 排序，isolate 内 5 分钟缓存、浏览器 60 秒；**不写 KV**（配额，见坑 22）。响应失败时若有旧缓存会给 `stale:true` 的旧列表 |
| `checkin.js` | `/api/checkin` | ★ **纪念日事件打卡**（2026-11-11；位置从文章页改到首页事件行）。`GET ?slug=<事件 key>&did=` 汇总（`total / people / today / year / me{days,streak,last,today} / recent`）；`POST {slug,did}` 打一次卡。事件 key = `ev:<月>-<日>:<事件名>`。身份：登录 = cookie `blog_auth` → KV `session:` → `users.uid`（封禁直接 403）；游客 = 前端 `localStorage['ci_did']`（8–40 位字母数字）。**一个身份 + 一个事件 + 一天 = 一条**，靠 D1 唯一索引兜底；`date` 按北京时间切。POST 另有 IP 每分钟 32 次限流（`src/rl.js`） |
| `admin.js` | `/api/admin?action=` | 后台全部操作：登录、文章增删改（`action=del` = 删除：Notion 归档 + 清 D1/KV，评论保留）、下架、置顶、精华、评论管理、用户管理、访问统计、更新日志写入、学习记录面板交给 `assets/js/study-admin.js` 的 `window.studyView()`。★ 2026-11-07 新增 **IP 封禁**：`ipbans`（清单 + 近 7 天最活跃 IP）/ `ipban`（单个 IP 或 CIDR，`days=0` 永久）/ `ipunban`；数据存 KV `ipban:*`，真正执行在 `functions/_middleware.js`（详见下面「IP 封禁」）。★ 2026-11-09 **用户管理重做**：`users`（搜索 / 筛选 / 排序 / 分页 + stats）、`setuser`（昵称 / 用户名 / 邮箱 / 头像 / 背景 / 经验 / 认证，全部查重）、`ban|unban`（访客昵称会建 `n:<昵称>` 行）、`udetail`（不回密码字段 + 虚拟资料）、`upass`（重置密码 + 踢会话）、`udel`（软删除）、`uhard`（硬删除：文章归档 + 评论 / 私信 / 弹幕 / 会话），详见「坑 21」 |
| `user.js` | `/api/user` | 公开用户主页（资料 + 评论 + 文章列表，含自选主页背景图 `profile.bg`）。★ 2026-11-07：**uid 查不到 `users` 行时也会用 `comments` 表反查昵称再查一次** —— 匿名评论的 uid 是 `n:<昵称>` 或早期设备 id（`d...`），`users` 表里根本没有这行；以前只有 `?nick=` 才兜底，于是评论区头像卡片 / 文章作者 / 老分享链接这些人传的是 uid，**绝大多数普通用户的主页直接 404，只有站长这种在 users 表有行的才打得开**。虚拟资料的 `profile.uid` 现在也回填成 `n:<昵称>`（前端据此把地址栏规范化，链接换设备也能打开）。响应统一 `Cache-Control: no-store`（404 一旦被缓存，补好数据访客那边还是打不开）。★ 新字段 **`profile.inbox`**：资料是从 `users` 表查出来的才是 `true`（= 真有私信箱）；评论聚合出来的虚拟资料是 `false`。前端「发消息」按钮**对所有别人的主页都显示**，点下去 inbox=false 时只给一句「TA 是访客身份，收不到私信」，不再出现「有的主页没有私信入口」。评论正文仍截 400 字但带 `truncated` 标记（前端给「…查看全文」，指向原文楼层）；「获赞」改成 `SUM(likes)` **全量**统计（以前只累加评论列表 `LIMIT 120` 那一批，评论多的用户数字偏小） |
| `comment.js` | `/api/comment` | 评论增删改查；另有点赞 / 点踩（`vote`）、绑定头像（`bindavatar`）、更新资料（`updateProfile`）、作者自助改经验（`setexp`）。★ 评论正文要过**敏感词门禁**（见下面 `src/moderation.js`） |
| `message.js` | `/api/message` | ★ **私信**。GET `?action=threads` 会话列表 / `?action=list&with=<uid>` 单人消息（顺手标已读）/ `?action=unread` 未读数；POST `{to,content,ack?}` 发一条、`{action:'read',with}` 标已读、**`{action:'recall',id}`** 撤回单条（只能撤回自己发的、2 分钟内；旧 `del` 兼容同义）、**`{action:'clear',with}`** 仅自己可见地清空会话（★ 2026-11-07 新增，2026-11-09 改为只隐藏自己这边）。**必须登录**（不像评论 / 弹幕允许匿名）；表 `messages` **懒建**；限流走 KV `msgrl:<uid>`（**3 秒 1 条 + 每分钟 15 条**，跟弹幕同一套写法）；发件人与收件人都查 `banned`；命中敏感词先返回 `needAck`，带 `ack=1` 才写库 + 通报站长。★ **图片消息**：content 存 `i:<URL>`（后端不区分类型，前端渲染成 `<img>`，会话预览显示「[图片]」）。★ **2026-11-09 富消息 / 撤回 / 导出**：content 增加 `f:<URL>\|<名字>\|<字节>`（文件）、`v:<URL>\|<秒数>`（语音）、`l:<纬度>,<经度>\|<名字>`（位置）；`action:'recall'` 撤回（只能撤回自己发的、**2 分钟内**，正文清空 + `recalled_at` 占位；旧 `del` 是同义词并同样受限）；`action:'clear'` 改成**仅自己可见**（`from_hidden` / `to_hidden`，不再双方物理删除）；新增 `?action=export[&with=uid]` 导出当前 / 全部会话 |
| `moderation.js` | `/api/moderation` | 敏感词通报的**后台查看口**（要 admin token，跟 `/api/admin` 同一把）：`?action=log&limit=50` 最近通报、`?action=words` 当前生效词库（附自定义词库原始配置给面板编辑）、`POST ?action=savewords` 直接改自定义词库（★ 2026-11-09 起写 D1 表 `modwords`，D1 不可用才退回 KV `mod:words`）、`?action=status` 通报通道自检（只回配没配 + 脱敏收件人，不回密钥）、`POST ?action=test` 真发一条测试通报、`POST {text}` 手动检测（不写库）。★ **通报的发出口不在这里**，在 `src/moderation.js`，由 blog / comment / message 三个业务接口调用。后台侧栏「敏感词通报」面板读的就是 status / log / words / savewords / test |
| `media.js` | `/api/media` | GitHub 媒体库。★ 用 **Git Trees 接口**（`git/trees/main?recursive=1`）列全部文件 —— 以前用 `contents/`，那个接口**单个目录上限 1000 个文件**且超了不报错、只会静默漏文件；响应多带 `branch` / `truncated` 两个字段。★ 2026-10-29 起支持 `?repo=sports`（只列 `GH_REPO_SPORTS`）/ `?repo=all`（合并两个仓库）；**默认仍只列主仓库** —— 图库是一次性渲染，把运动会 500 个文件一起塞进去会明显变卡 |
| `audio-meta.js` | `/api/audio-meta` | ★ 音频封面 / 歌词兜底：歌词**只要带时间轴就优先** —— KASHI 库里存的若就是 LRC（`[mm:ss.xx]`）直接当 `synced` 返回，否则用 LRCLIB 的 `syncedLyrics`，两边都没轴才退到纯文本；封面 **iTunes → Deezer**。**匹配有三层防呆**（缺一层就会「明明有这首歌却查不到」）：① `titleCandidates()` 把「上传器随机前缀 + 文件名」拆成候选（只有首段像时间戳才剥，免得误伤 `Take Kiss Me`）；② 候选里补一份**日文/繁体正字**（`unfoldJa`：简体「以心电信」→ 正字「以心電信」），否则连搜都搜不到；③ 校验用 `similar()`，内含**字形折叠**（`foldJa`：電/电、聲/声…）。KASHI 走「曲名索引（KV 键 `kashi:idx:v1`，24h）+ 同一套 `similar()`」。结果进 KV（key 前缀 **`audmeta:v2:`**，命中 30 天 / 未命中 **6 小时**），单 IP 每分钟 40 次限流。★ 调试用 `&refresh=1` 跳过 KV 强制重查；`&exact=1` 表示「标题是前端手写的原话，别用第三方标题改写」；**未命中的响应不设浏览器缓存**（`Cache-Control: no-store`）—— 以前一律 `max-age=3600`，于是「没查到」被浏览器缓存一小时，补完数据刷新还是老结果，极难排查 |
| `img.js` | `/api/img?u=` | 图片代理（`mzstatic` / `dzcdn` / `coverartarchive` / `jsdelivr` 域名白名单 + 边缘缓存）；音频封面兜底图走这里，用来绕热链 |
| `danmaku.js` | `/api/danmaku` | 视频弹幕。GET `?slug=` 取该文章的弹幕（按 `t` 升序，上限 3000 条）；POST `{slug,t,text,mode,color,nick}` 发一条。★ **表是懒建的**：`CREATE TABLE IF NOT EXISTS danmaku` 每个 isolate 只跑一次，**不用去 D1 控制台手写 SQL**；建不出来就 GET `ready:false` / POST 给人话错误，前端不乱报。身份沿用评论区（cookie `blog_auth` → KV `session:<token>` → `users`，含 `banned` 拦截），允许匿名（退到 `nick`）。限流在 KV（`dmrl:<uid|ip>`）：**3 秒一条 + 每分钟 12 条**。`text` 最多 50 字、`mode` ∈ scroll/top/bottom、`color` 走 9 色白名单 |
| `gh/[[path]].js` | `/api/gh/<文件名>` | ★ **媒体仓库的自家代理**（2026-10-16 新增，替代 jsDelivr）。jsDelivr 有两条硬限制：**单文件 > 20MB 直接 403**、**仓库 > 150MB 就不再服务新文件**（老文件靠它自己的 CDN 缓存还能访问 → 现象就是「上传成功、接口 200，但图出不来」，见坑 15）。本路由上游走 `raw.githubusercontent.com`（**支持 Range**，视频/音频拖进度必需）→ 失败兜底 `cdn.jsdelivr.net`；无 Range 的 GET 进 `caches.default` 边缘缓存，**带 Range 的一律直透传**（否则缓存对象会吐整份文件，拖动就废了）；路径逐段 `encodeURIComponent`（汉字文件名也能回源）。URL 前缀由 **`MEDIA_BASE`** 环境变量统一控制，`upload.js` / `media.js` 各有一份默认值 `/api/gh`。★ 2026-10-29 起支持**仓库别名**：`/api/gh/@sports/<path>` 切到 `GH_REPO_SPORTS`（运动会这类专题单独一个仓库，主仓库就不会顶到 1GB）；**没配 `GH_REPO_SPORTS` 时 `@sports` 只是一个普通文件名，老 URL 行为不变**；响应头 `X-Media-Repo` 回显实际读的仓库 |
| `m/[code].js` | `/m/<短码>.<ext>` | ★ **媒体短链**（2026-10-30）。`/api/upload` 成功后写 KV `m:<6 位 base36>` → **完整目标 URL**，这里只做 302（`Cache-Control: immutable`，浏览器之后连这一跳都不用再问）。**只给新上传的图片发短码**（音频/视频继续用长链，原因见下面「媒体短链」一节），老文章里的长 URL 原样保留（老链接永不失效）。带扩展名是故意的：浏览器兜底 MIME、正文 `s:` 里判成员类型都看后缀。只允许跳本站或 `MEDIA_BASE` 的域（防 KV 被写脏后变成开放跳转）。`SHORT_BASE` 可覆盖前缀，默认 `<站点>/m` |
| `mediaclean.js` | `/api/mediaclean?pass=` | ★ **媒体引用体检**（**只读，不删任何文件**）。扫 D1（`articles.content/meta`、`comments.content`、`messages.content`、`users.avatar/bg/bio`）+ KV（`site_settings`、`users_cache`，以及 D1 缺正文时按 `<slug>` 补扫）+ GitHub tree，按**文件名**比对找出「站内零引用」的孤儿（同一个文件写成 jsDelivr / raw / `/api/gh` 三种 URL 都算命中）。参数：`&days=7`（最近上传的先不算孤儿）、`&show=used`（连引用清单一起返回）、`&kvhist=1&kvlimit=300`（扫 `hist:*` 历史版本，**默认关**：key 多、每个都要 get，容易撞 Workers 的 subrequest 限额）。★ 它只看得见站内引用，站外链接 / 搜索引擎缓存查不到。★ 2026-10-30 起会先把正文里的 `/m/<短码>` **展开成真实文件名再比对**（KV 最多展开 300 个，见 `scanned['短链 /m/']`）—— 不展开的话短链引用的图会被误报成孤儿 |
| `study.js` | `/api/study` | ★ **学习 / 成绩记录**（2026-10-16 新增）。**GET 公开只读**：`?action=all`（一次给齐 `list / exams / subjects / meta`，博客页「学习」板块只调这一个）/ `list`（可带 `subject / kind / from / to`）/ `exams`（按 `date + exam` 聚合总分·满分·得分率·各科明细）/ `summary`（按科目给均分 / 最高 / 最新 / 趋势点）。**POST 要后台令牌**（`Authorization: Bearer <admin token>`，跟 `/api/moderation` 同一把；也认 `?pass=<ADMIN_PASS>`）：`add` / `update` / `del` / `delExam`（整场删）/ `addMany`（★ **一场考试多科目一次写**：`{shared:{date,exam,kind,term}, rows:[…]}`，行内字段可覆盖 shared，无效行只跳它那一行、其余照写，一次最多 60 条）/ `preview`（只解析不写库）/ `bulk`（`{text, mode:'append' 或 'replace'}`）/ `wipe`。★ 一条记录 = **一个科目在一次考试里的得分**（不是一场考试一行），表 `study_scores` 懒建。★ 批量导入吃 TSV / CSV：首行若是表头（认「日期 / 科目 / 得分 / 满分 / 班排名 / 年级排名」等别名，乱序也行）就按表头映射；没表头时按 `日期·考试·类型·学期·科目·得分·满分·班排名·年级排名·备注` **十列硬套**，列数不够时在 `hint` 里**明说**（不猜列）；日期写 `2026.9.12` / `2026年9月12日` 都会归一化成 `2026-09-12` |
| `ai.js` | `/api/ai` | ★ **AI 助手（MiMo）**：评论区「问 AI」（`assets/js/ai-assist.js` 的 `window.MiMoAsk`）和富文本里的 Mermaid 生成（`assets/js/blog-insert.js`）都打这里。**必须登录**（cookie `blog_auth` → KV `session:` → `users`，含 `banned` 拦截）+ 按 uid 限流**每分钟 15 次**（KV `rl:ai:<uid>:<分钟>`）。`{action:'asr'}` 走语音识别（`mimo-v2.5-asr`），其余按 OpenAI 格式转发 `api.xiaomimimo.com/v1/chat/completions`。★ **模型名走候选表** `mimo-v2.5 → mimo-v2.6-flash → mimo-v2.6-pro`（前端可用 `model` 指定白名单内的），**上游换版本时自动降级**，响应头 `X-AI-Model` 写明实际用的模型。★ 默认带 **`max_tokens:4096`**（可被 `body.max_tokens` 覆盖，夹在 256–8192）：不传的话上游默认上限很小，思考一多正式回答就被腰斩。★ **上游非 2xx 一律原样回传** `{error, upstream:{status,model,msg}}`（HTTP 502）；只回思考没回正文时给 `{ok:true,text:'',reason:'…'}`。全文 / 提示词由前端组织（见坑 16） |
| `digest.js` | `/api/digest` | ★ **站点情报**（2026-10-30）：`?action=preview&kind=daily\|weekly\|today` 只看不发、`?action=status` 自动开关 + 通道 + 最近发送、`POST ?action=send&kind=…` 立刻发、`POST ?action=custom {text}` 站长下指令发一条、`POST ?action=auto {daily,weekly,hour}` 存自动开关。鉴权同 `/api/admin`（Bearer token）或 `?pass=<ADMIN_PASS>`（给外部定时器 / curl 用）。★ 真正干活的是 `src/digest.js`；自动发送由 `_middleware.js` 在「每天第一个 HTML 访问」触发（Pages 没有 cron，见坑 20） |

> **共享模块 `src/moderation.js`**（敏感词检测 + 站长通报）—— 2026-10-02 新增
> 它放在 `functions/` **之外**（官方 module support 文档就是这种写法：函数可以 `import` 目录外的模块），
> 好处是既不会被当成一条路由，也不依赖「下划线开头会被忽略」这种没写进文档的约定。
> `blog.js` / `comment.js` / `message.js` 三个入口都写
> `import { scan, report, NEED_ACK_MSG } from '../../src/moderation.js'`。
> · `scan(env, text)`：先**归一化**（全角→半角、去零宽、去标点与空白、转小写），所以
>   「加 微 信」「赌*博」「ＤＵ」这类拆字写法照样命中；词库 = 内置 `BUILTIN` + 自定义词库
>   （★ 2026-11-09 起存 **D1 表 `modwords`**，`{"words":[...],"allow":[...]}`，**60 秒缓存**；
>   D1 不可用时才退回 KV `mod:words`。内置只收违法 / 垃圾广告类，其余走自定义，
>   后台「敏感词通报」面板可直接编辑，`POST ?action=savewords`，见坑 13 / 坑 21）；
> · `report(env, info)`：写 D1 `modlog`（懒建）→ 再走通报通道
>   Resend（`RESEND_API_KEY` + `ADMIN_EMAIL` 或 `MAIL_TO`，可选 `MAIL_FROM`）
>   或 Webhook（`MOD_WEBHOOK_URL`）：按域名自动适配企微 / 飞书 / Slack / 钉钉的机器人格式，
>   其余地址发通用 JSON；★ HTTP 200 但 body 里 `errcode` / `code` 非 0 也算失败（企微、飞书是 HTTP 200 + 业务码）。
>   ★ **一个通道都没配也不会失败**：只写 modlog + console，返回值里 `mail.ok=false`、`errs` 说明原因。
> · **门禁时序**（三个入口一致）：命中且请求没带 `ack=1` → 返回 `{ok:false,needAck:true,hits}`（HTTP 200），
>   前端 `assets/js/moderation.js` 弹「三思而行」；用户点「仍要发布」才带 `ack=1` 重发 → 那时才 `report()`。
>   这样「用户取消」不会误发通报（测试里专门验过：不带 ack 的一次不写 modlog）。

> **共享模块 `src/webhook.js`（发一条消息）+ `src/digest.js`（站点情报）** —— 2026-10-30 新增
> · `webhook.js` 是**唯一**的 Webhook 出口：`sendWebhook(env, text, opts)` → `{ok, channel, errs, format}`。
>   敏感词通报（`moderation.js`）和日报 / 周报 / 站长指令（`digest.js`）都用它。
>   ★ `opts.markdown` 是可选富文本源文：企微 / 钉钉改发 `msgtype:markdown`、Slack 转成 mrkdwn，
>   飞书与通用地址仍发 `text`；**富文本被拒（errcode≠0）会自动降级成纯文本重发一次**
>   （返回 `degraded:true`）—— 宁可样式朴素，也不能让「样式没发出去」变成「消息没收到」。
>   ★ 别在业务文件里再拼一份 payload：企微 / 飞书 / Slack / 钉钉格式互斥，
>   而且企微 `text.content` 有 2048 字节上限、`markdown.content` 是 4096（都走 `clampBytes`）、
>   失败是 HTTP 200 + `errcode≠0`（有负数码，必须 JSON 解析而不是正则）。
> · `digest.js`：`buildDigest(env, kind)` **同时生成 `text`（纯文本）和 `md`（富文本）**、
>   `sendDigest` 发送、`sendCustom` 下指令、`maybeAutoDigest` 给 `_middleware.js` 用。
>   `/api/digest?action=preview` 两个都回，后台预览框显示 `md`（企微里渲染出来的真实样子）。
>   ★ 统计一律按 **北京时间** 切，直接查 `visits.t` 区间（别用 `stats_daily.date`，那是 UTC 日期）。



> 更新日志页（`changelog.html`）的正文**不在仓库里**，存在 Notion 页面 `env.CHANGELOG_PAGE_ID`：
> 读走 `/api/rules?page=changelog`（无缓存，改完立刻生效），写走后台「更新日志」面板 → `/api/admin?action=changelog`。
> 该接口按「`## 日期` + `- 条目`」的 markdown 收稿，把块追加到「最新版本：…」那一行**下面**（日志倒序），同时改版本行；
> 单次最多 200 块，遇到已存在的日期会拦下来（除非勾「允许重复日期」）。

### 前端 `assets/js/`

| 文件 | 作用 |
|---|---|
| `site-meta.js` | ★ 站点设置（`/api/site`）的全站落地：只补各页**缺失**的 description / keywords / robots / og:site_name，**不覆盖**页面自己写的值（admin.html 的 noindex 靠这条保住）；统计代码用 `Range.createContextualFragment` 插入 —— 用 `innerHTML` 塞进 DOM 的 `<script>` **不会执行**。由 `_middleware.js` 全站注入 |
| `moderation.js` | ★ 敏感词「三思而行」提醒浮层（`window.modWarn(hits,{kind})` → `Promise<boolean>`），评论 / 发帖 / 私信共用；样式在本文件里注入，遮罩 `z-index:200`（比「我的资料」弹窗的 130 高一级）。由 `_middleware.js` 全站注入，`messages.html` 里也单独引了一次（内部有 `__modWarnLoaded` 去重） |

| `wiki.js` | ★ **首页百科导链**（2026-11-11 重写）：读 `/api/wiki`，把事件名匹配到站内「百科」文章 —— 命中直接跳 `/blog/<slug>`，没命中才弹「知識卡」（百度 / 维基兜底）；同时渲染首页「百科專區」书架。点击用 **document 委托**（日历重渲染不会丢监听）；`initWikiLinks` / `decorateWikiLinks` / `loadWikiShelf` / `openWikiEntry` 是它对外留的入口 |
| `checkin.js` | ★ **首页纪念日打卡条**（2026-11-11；从文章页改到首页）：渲染 `#memorial-list` 最近的 4 个纪念日，点 `.ev-check[data-ev-key]` 开 `#evc-modal`；样式自己注入（`#evc-css`）；设备 id 存 `localStorage['ci_did']`；打卡成功后按钮改成「已打卡」。详见坑 23 ③ |
| `refs.js` | ★ **站内引用 / 自动标蓝**（2026-11-11）：文章正文、评论区、用户主页简介/评论里把 `av/BV`、`#编号`、`[[…]]`、`@昵称` 变成链接；只改文本节点，跳过 `a/code/pre`；索引按需加载。详见坑 23 ⑤ |
| `blog-list.js` | 列表页：瀑布流 + 卡片渲染 |
| `blog-banner.js` | ★ **博客首页横幅**（`blog/index.html` 的 `<div id="blog-banner">`，样式在 `assets/css/banner.css`）：两个版面轮播 —— ① Hankike 2026 年度博文評選（**跳 `/awards`**）② 2027 浙江首考倒计时。★ **2026-12-12 改版**：原来挂在这里的「分區看板」弹窗（`#hb-award` 那套按 讚×5＋評論×3＋瀏覽×1 自动排名）**已整个删掉** —— 全站几乎没人点讚、文学区 18 篇瀏覽全是 0–5，按公式排等于按运气排。现在名單是人工评出来的，写死在 `assets/js/award-data.js`，展示在整页活动页 `/awards`；横幅只留入口 + 六个分区的锚点链接（`/awards#aw-<id>`），**不再拉 `/api/blog`**（首屏零额外请求）。★ 别把「按公式自动排名」写回来。★ **版面内容在 `assets/js/banner-data.js`**：`window.BANNER_SLIDES` 数组，一项一个版面，`kind` 只认 `award`（自动六个分区胶囊）/ `exam`（四格倒计时，日期读 `exam-cd.js`）/ `custom`（新活动挂这里，标题/副标题/胶囊/CTA/插画全由数据给）。张数、圆点、左右键、aria 全部由数组长度生成，**加活动只改这个文件，不要动 `blog-banner.js`**；只有一个版面时自动隐藏圆点和左右键。★ 倒计时的 DOM id 固定，全站只支持一个 `exam` 版面。★ 样式不依赖 Tailwind 的 preflight：`#blog-banner` 里的元素自己声明 `box-sizing:border-box`，别删（删了横幅会溢出 70px）。★ 版面 ② 的日期来自 `exam-cd.js`，别在两处各写一份 |
| `award-data.js` + `award-page.js` | ★ **2026 年度博文評選名單**（`/awards.html`）。`award-data.js` 只有数据：`top`（年度之選）、`areas[6]`（区冠军 + 2 篇評審推薦，每篇带 `q` 評審分）、`special`（特別獎）、`method`（评选方式四行）。`award-page.js` 渲染，并**再去 `/api/blog` 拉一次实时数据覆盖瀏覽/讚/評論**，拉不到就退回 baked 数字。★ `slug` 是文章地址不是编号：171 那篇的 slug 是 `zhu-zai-shou-ji-li`。★ 改榜只改 `award-data.js`；换年份记得同时改 `year` / `asOf` 和 `blog-banner.js` 里的 `AWARD.year` |
| `xmas-page.js` + `functions/api/wish.js` | ★ **圣诞活动「クリスマス·感謝感激と未来」**（`/xmas.html`）。前端 `xmas-page.js`：对时（北京时间算平安夜/圣诞/已结束）、图案选择、字数、`GET /api/wish` 分页读墙、`POST /api/wish` 写完把新卡插到最前面。后端 `functions/api/wish.js`：表 `wishes` **懒建**（`id/uid/name/text/mood/ip/ua/created_at/hidden`，`hidden=1` 即下架）；`name ≤16`、`text 4–200` 按码点算；同 IP 每小时 5 条（`src/rl.js` 的 `bumpRate`）；蜜罐字段 `hp` 有值就直接返回成功但不入库；命中敏感词直接拒绝。★ 没绑 D1 时读返回空墙、写返回 503，页面会说明「暂时不可用」，本地预览不会白屏 |
| `exam-cd.js` | ★ **首考 / 高考倒计时的唯一配置**（`window.EXAM_CD.sk` / `.gk`：开考时刻 + 文案）。`beijing-time.js`（首页两张倒计时卡）和 `blog-banner.js`（横幅第二版）读的是同一份，改日期只改这里；`beijing-time.js` 里留了兜底常量，`exam-cd.js` 没加载也不会白屏 |
| `blog-compose.js` | 写作页 |
| `blog-publish.js` | ★ 上传 / 发布 / 评论 / AI 的进度浮层（右下角那个）。**由 `_middleware.js` 全站注入**（后台、文章页、用户主页都有），内部用 `window.__pubPanelLoaded` 去重；靠包装 `window.fetch` 工作，认 `/api/upload`、`/api/blog`、`/api/comment`、`/api/ai`，以及 `/api/admin` 的 `action=save\|new`。★ 还给别的脚本留了入口 **`window.__pubPanel.meta(txt)` / `.metaDone(txt)`**（文章页音频查封面 / 歌词时借这块浮层报进度）—— 面板正被上传 / 发布占用时 `meta()` 会**返回 false 主动让位**，别让音频查询把发布进度顶掉 |
| `blog-insert.js` | ★ **发帖页唯一的工具条**（`.cb-bar`）：左边一排动作「图片 / 影片 / 音频 / 画板 / 图库 / B站 + 动态照片（`live-inserter.js` 追加）」，右边蓝色「插入」展开 `.cb-panel`（上传文件 / 嵌入 / 富文本 / 让 AI 写）；再往下是它生成的「语法速查」`.cb-more` 与「预览」。★ 2026-10-30 重排：`blog/index.html` 里旧那排 `.cb-tool`（上传图片 / 画板 / 图库 / 上传影片 / 上传音频）**已删除** —— 以前本文件把它整排 `display:none` 藏掉再另起一排，动作重复、画板直接没了入口。要加动作只改这里，别再往 HTML 里塞第二排。★ **手机（≤640px）是 3 列等宽格子**（`grid-template-columns:repeat(3,…)`，七个动作 = 3 + 3 + 1 行；`live-inserter.js` 追加的 `#lp-open`「动态照片」`grid-column:1/-1` 单独占一行），「插入」`flex-direction:column` 后整条铺满在下面 —— 以前是 flex-wrap + 「插入」钉右上，第二行右边空一大块，像没写完的表格 |

| `comments.js` | ★ 评论区（B 站式两栏卡片 + 楼中楼）；**样式也在本文件里注入**（`__serif` / `__ccStyle` / `__ccPolish` 等 `<style>` 块）。★ 发表评论收到 `needAck` 时调 `window.modWarn()`，用户确认后才带 `ack=1` 重发（`onSubmit` 里的 `post(acked)`）。★ 2026-11-07：顶层卡片 `.cmt` 和楼中楼单条 `.cmt-sub` 都带 **`id="cid-<评论id>"`**，`load()` 渲染完会跑 `gotoHashComment()` —— 用户主页评论的「原文楼层」链接就靠这套定位（目标在折叠的楼中楼里会先自动展开并闪一下） |
| `messages.js` | ★ **私信页**（`messages.html` / `/messages?with=<uid>`）：会话列表 + 聊天区两栏；**窄屏是整屏推入**（`.msg-wrap.open` + `body.msg-chatmode` 用 transform 推入/推出，站点 header 让位）；必须登录（401 时换成「去登录」卡片）；每 12 秒刷新列表与当前会话；发送命中敏感词同样走 `window.modWarn()` → `ack=1` 重发。样式在本文件里注入。★ 2026-10-02 照 iMessage 重做：**气泡旁不显示头像**（1v1 的 iMessage 就是这样，头像在顶部毛玻璃导航栏）、气泡尾巴（只有 `g-last` 长）、连发分组（`g-cont`）、居中时间条、**三档入场动画**（首屏最后 8 条错开淡入 / 点会话切看过的会话整块右移淡入 / 轮询与发送只弹新消息）、骨架屏、发送键有字才从右侧长出来、会话列表内容指纹（`THREAD_SIG`）没变就不重建 DOM；移动端返回键/侧滑走 `popstate`，面板高度跟 `visualViewport`（`--msg-vh`） |
| `blog-ui.js` | ★ 真正在跑的图库渲染器（**不是** blog-gallery.js）。音频格子会显示**文件内嵌 tag 里的封面 + 标题 / 歌手**（懒解析见 `audio-tag.js`）：格子进入视口才拉文件头，同时最多 3 个，结果缓存在 `AUD` 里，搜索时连 tag 的歌名 / 歌手一起匹配 |
| `study.js` | ★ 博客页「**学习**」板块（`blog/index.html` 顶部「文章 / 学习」分段开关 `#blog-seg`）。切到学习视图会隐藏 `#view-post` 与 `#post-tools`（归档 / 瀑布切换是文章专用的）、header 标题换成「学習 / Study」，并且**只有第一次**才 `fetch('/api/study?action=all')`（数据留在内存，来回切不重复请求），**悬停 / 聚焦「学习」按钮就先预取**（`mouseenter` / `focus` / `touchstart`，一次性的懒预取，点下去基本立刻出内容），首次进视图先铺骨架屏（`stShim`）；视图切换走的是跟「归档 / 列表」**完全同一套过渡**（`.st-view-out` 淡出上移 → `hidden` → `.ba-in` 淡入上滑，190ms），首屏不做过场。内容包括：4 张概览卡（场次 · 最近一次 · 平均得分率 · 较上一次）、**手写 SVG 折线图**（每科一条、缺考处**断线**不硬连；纵轴可在「得分率%」与「原始分」之间切，原始分模式会把满分一起纳入纵轴；点上悬停放大 + 竖直参考线 + 自绘 `.st-tip` 浮层（原生 `<title>` 已不用））、科目胶囊（多选，默认取记录最多的 3 科）、按场次分组的成绩表（总分 · 得分率徽章 · 单科 chip 带班排与年级排名），**点一行看明细**（`grid-template-rows` 0fr→1fr 推开，跟 `.cb-more` 同一手法；明细里每科一行：色点 · 得分 · 得分率条 · 排名 · 备注），列表右上还有「全部展开 / 收起」与「刷新」。★ 复用 header 的 `#searchInput`：**只有学习视图下**才拿它过滤成绩（文章视图仍归 `blog-list.js`）。★ 样式在本文件注入（`#study-css`，别再往 `blog/index.html` 的 `<style>` 里加）。★ **动效只准用站内现成那套，别自创语言**：概览卡复用 blog.css 的 `.card-in`（cardIn）+ inline `animation-delay` 45ms 一档；数字用 `requestAnimationFrame` 滚动（`prefers-reduced-motion` 或没有 rAF 时直接落终值）；折线用 `pathLength="1"` + `stroke-dashoffset` 从 0 画出来、点位弹簧弹入（`--e-pop` 同款）、最后一次考试的点挂脉冲光环（`transform-box:fill-box` + scale，不用 CSS `r`）；场次行复用 `.ba-in` 错峰 40ms；胶囊 / 分段按钮 hover `translateY(-1px)`、active `scale(.96)`。★ **动画 class 用完必须摘掉**（`enterView()` 480ms 后摘 `.ba-in`，跟消息页那条约定一样），留着会一直用最终帧的 transform 压住后面的东西。`?view=study` 或 `#study` 可直接进学习板块，选择记在 `localStorage['blog-seg']`（带 `?edit=` 时不恢复，免得从文章页点编辑被顶到学习板块）。★ 2026-10-17 新增「**学情分析**」卡：按科目给均分率横条 + 最近一次涨跌 + 最高 + 波动（总体标准差）+ 最新年级名次（带名次变化），下面自动生成最多 5 条诊断结论（总分走向 / 强项弱项 / 进步退步 / 稳定性 / 年级排名），可按「得分率 / 进步 / 稳定性」排序；**纯前端算，不改接口**，关键词 / 类型筛选会一起作用于分析范围。★ **搜索框 placeholder 只在 `PLACE_ORIG === null` 时记录一次** —— `bindOnce()` 里以前无条件覆盖，会把学习文案记成「原文案」，于是切回文章文案永远不变（2026-10-17 已修，别再改回去）。★ **学科颜色走 `initColors()`**：常见科目由 `FIXED_COLOR` 固定（语文红 / 数学天蓝 / 英语靛蓝 / 物理橙 / 化学薄荷绿 / 生物青 / 历史琥珀 / 政治洋红 / 地理棕 / 日语粉），其余科目按名字排序领 `PALETTE` 里没被占的**多巴胺色**。★ 这 10 个固定色是**按 CIE Lab 色差挑的**（两两 ΔE ≥ 32；语文/政治 123.9、历史/英语 142.6），**换色前先算色差**，别再凭眼睛挑；**不要再回到「科目名哈希取色」**——历史 / 英语会撞同一个绿，同一份数据刷新后颜色也不该变 |
| `study-admin.js` | ★ 后台「学习记录」面板（`admin.html` 左侧 `data-m="study"` → `admin.js` 的 `nav()` 调 `window.studyView()`）。**一场考试多科目**（日常录入就用这块）：日期 / 考试 / 类型 / 学期 填一遍，科目行随便加减（快捷科目 chip、最后一行按回车加一科、`Ctrl/⌘+Enter` 直接提交），一次提交走 `addMany` 写多条 —— 不用一科一科来、不用重复填场次信息。★ **记忆**：`localStorage['sa:last']`（上次的场次 + 那套科目）与 `['sa:full']`（每个科目的满分，先铺一遍快捷预设）—— 写完一场后场次与科目留着、**只清分数**，下次基本只填分数；「写入 N 条」只数「科目 + 得分都齐了」的行（写完后不会虚标）。列表里可「编辑」单条（走 `update`，编辑时收起加行工具）、删单条（`del`）、**删整场**（`delExam`，同一 `(date,exam)` 多于 1 条时才出现）。下面还留着「灌历史成绩（整段粘贴）→ 解析预览 → 导入（追加 / 替换全部）」和「清空全部记录」（走 `preview` / `bulk` / `wipe`）。★ 单独一个文件：`admin.js` 已经 67KB，别再往里塞；★ 令牌直接读 `localStorage['admin_token']`（`admin.js` 里的 `token` 是 `let`，跨脚本取不稳）。★ **手机（≤720px）科目行是两排**：第一排「科目 / 得分 / 满分 / ✕」，第二排「班排 / 年级」（`grid-template-areas`）—— **别再把 `.sa-c` / `.sa-g` 用 `display:none` 藏掉**，以前就是这么干的，手机上根本填不了排名；得分 / 满分用 `inputmode="decimal"`、班排 / 年级用 `inputmode="numeric"`，手机直接弹数字键盘 |
| `article-media.js` | 文章页图片灯箱 + 块级嵌入语法 `iframe:` / `pdf:` / `网易云:` / `music163:`。★ 2026-10-30 起还负责把正文里 B站外链播放器的 `autoplay` 补成 `0`（老文章存下来的地址没有这个参数，一打开页面几个视频会一起自动播）—— `fixBiliAutoplay()`，标了 `#mv` 的块跳过（那块由 `article-audio.js` 整个摘掉）。网易云支持写 ID（`网易云: 186016`）、`类型:ID`（`歌单:24381616`）、分享链接，或**直接粘官方整段 `<iframe>` 代码**；渲染成 86px 播放器条（`class="embed m163"`），**不套 16/9**。★ 2026-10-30 起**不再自己造灯箱**：点正文 / 评论区的图一律调 `window.__stkViewer.open()`（统一走 `article-stack.js` 那套，带缩略图 / 全屏 / 键盘 / 弹幕）；本文件只剩「点图入口 + iframe / pdf / 网易云」。分组时**过滤 `.stk / .lp / .embed / .xa-card`** —— 以前把整篇堆叠照片的封面也拼进相册，点一张普通图会看到 `1 / 91` |
| `article-audio.js` | ★ 文章页音频卡片（**Apple Music 迷你播放条**：毛玻璃胶囊 + 封面取色渐变底；左侧控制组「随机/上一首/播放/下一首/循环」、中间「封面 + 标题/歌手 + 文字下方进度条」、右侧「时间 / 歌词」胶囊按钮）。接管 `.article` 里所有没有容器的 `<audio>`（富文本保存的 / Notion 回退渲染的），也把独立成段的 `音乐: <音频URL>` 纯文本行转成卡片；原生 `controls` 会被隐藏。**封面/歌词三条来源**：① 文件内嵌 tag（ID3v2 / MP4 / FLAC，只 `Range` 拉前 512KB）→ ② 同名文件 `x.lrc` / `x.jpg|png|webp` → ③ `/api/audio-meta` 兜底。**歌词**：展开在胶囊下方，**逐行滚动**（当前行居中平滑滚动 + 高亮那行；★ 2026-10-16 起**取消逐字点亮**，别再加回来）；没有歌词时面板给「正在找 / 暂无」提示。**沉浸式全屏（KTV 版，2026-10-30 改）**：点封面 `.xa-art` → 封面卡 FLIP 到屏幕中间（**尺寸上限 400px，不再铺满整屏 —— 小封面拉满只会更糊**），后面是一层模糊压暗的封面当氛围底；顶部一条信息条（曲名·歌手 + 右上角退出 ×，`.xa-fs-top`）+ 底部一条精简毛玻璃控制条（已播 · 进度 · 剩余 + 随机/上一首/播放/下一首/循环），再下面两组胶囊按钮（左：歌词 / KTV 互斥模式；右：MV / 注音开关）。★ 2026-10-30 重排：标题与退出键从控制条 / dock 里搬走，MV 铺满时一眼能找到出口、控制条也矮一截；全屏三态 **封面 / 逐行歌词 / KTV**（`FS.mode` + `fsSetMode()`；KTV = 纯黑底 + 双行字幕：**当前句**（蓝字白描边、最大）在上、**下一句预告**（白字、更小更淡）在下，自动跳过 LRC 空行，间奏不显示任何占位字符；**MV 背景（2026-10-30 加，同日二次改）**：MV 是**独立背景开关**（不再绑 KTV —— 以前点了 MV 还得再点 KTV 才出画面），开着时封面 / 歌词 / KTV 三种视图都能铺、封面卡自动让位；`mvOf()` 三种来源：同名 `歌.mp4` → 正文标了 `#mv` 的视频 → 标了 `#mv` 的 B站 iframe（**不标 `#mv` 就是正文独立内容**；标了 `#mv` 的块正文里隐藏，只当素材），文件视频静音跟随音频，B站走 `biliUrl()` 的 `autoplay=1&muted=1` 且 `pointer-events:none`（只当背景、不抢点击），dock 上多一颗「MV」开关（只有这首歌有 MV 才出现），卡片封面右下角有 `MV` 角标；KTV 进来默认收控制条），点封面卡回到上次的歌词视图；★ 2026-10-30 修按键：**任何视图点屏幕空白 = 收起 / 呼出控制条（`.hideui`）**，切视图只认封面卡与 dock 两颗模式键（歌词 / K，点亮的那颗再点回封面），**Esc 一律直接收起全屏**（不再「先退视图再关」）；全屏键盘：空格播放 / 暂停、←→ 5 秒（Shift 30 秒）、Home / End 首尾、↑↓ 音量、M 静音、L 歌词、V KTV；★ 全屏层挂在 body 上，**必须显式写 `font-family:var(--reading-font,…)`**，否则用户选了宋体/楷体、全屏还是系统黑体；歌词区是**独立滚动块**（顶部 → 控制条上方，最后一句不会被盖住），当前行更大更亮；**全屏里切歌不关全屏**（`document` 上的 play 捕获句柄把 FS 重绑到新卡片）。**振假名**：歌词头部有「振」按钮（全屏歌词视图的 dock 里是同一颗，共用偏好与 token 缓存，全屏歌词也走同一套 ruby 渲染），复用站内那套 kuromoji（`/api/kd/` 代理 + 边缘缓存，首次约 9MB），给汉字词挂 `<ruby><rt>`；只有歌词里出现假名才加载词典（中文歌不白下 9MB），偏好存 `localStorage['xa-furi']`，下次展开自动带上；★ 开了注音后按词挂 `<ruby>`（日语按词更自然；已经在「逐行」模式，没有逐字高亮这回事了）。**同页多曲**：一篇文章多个卡片时左侧控制组生效（上一首/下一首按 DOM 顺序、随机、循环 off→all→one），只有一首时自动收起（`.solo`）。**歌词对轴**：歌词头部 `− / ＋`（±0.5s，点数值归零）把整份 LRC 往前 / 往后拧，按曲记在 `localStorage['xa-lrc-lag']`；查封面 / 歌词时借站内浮层（`window.__pubPanel.meta`）报进度。**行内关键词**：正文里可以直接写 `音乐: <URL> 歌名 - 歌手`（也认 `歌名 | 歌手 | 专辑`、`title=.. artist=..`、以及挂在 URL 上的 `#title=..|artist=..`）—— 手写关键词**压过内嵌 tag 与文件名**，并给接口带 `exact=1`（后端不再用第三方标题改写你写的那句）。由 `_middleware.js` 全站注入，只在页面存在 `.article` 时生效；★ **内嵌 tag（ID3v2 / MP4 / FLAC）的解析器已抽到 `audio-tag.js`**，本文本不再保留副本 |
| `audio-tag.js` | ★ **共享的音频文件头解析器**：`window.__xaTag.read(url)` → `{title, artist, album, plainLyrics, coverUrl}`，文章页音频卡片和图库都调它。**抓取策略**：先取 16 字节判格式（裸 MPEG / WAV / OGG / webm 到此为止，只花 16 字节）→ ID3v2 按头部声明的 tag 长度**精确取那一段** → MP4 / FLAC 取前 512KB；结果按 URL 缓存（含 in-flight Promise）。★ 全站只有这一份实现，别再抄进别的文件 |
| `article-video.js` | ★ 文章页视频卡片（**跟音频卡片同一套毛玻璃容器** + 自研播放器）：顶部「小图标 + 标题 / 时长 · 分辨率 · 体积」、中间舞台（**首帧封面** + 居中大播放键 + 加载环 + 双击提示）、底部控制条「播放 / 进度 / 时间 / 音量 / 倍速 / 画中画 / 全屏」。接管 `.article` 里所有还没容器的 `<video>`（`视频: <URL>` 经 `blog-md.js` / `admin.js` / `functions/blog/[slug].js` 转出来的 `<figure><video>`）与独立成段的 `视频: <URL> [标题]` 文本行；原生 `controls` 会被摘掉。★ **懒加载**：`preload=none` + `IntersectionObserver`（rootMargin 400px），**进视口之前一个字节都不拉**；进视口才换成 `metadata`，并用一只**带 `crossOrigin` 的探针 video** seek 到 0.3s 画一帧 → 当封面 + 拿它**取色**写进 `--xv-tint`（探针失败就退回「`<video>` 自己显示首帧」，不取色）。体积走 `HEAD` 的 `Content-Length`。首帧封面 / 取色 / 体积按 URL 缓存在 `POSTER` / `LENS` 里。倍速与音量跟着人走（`localStorage['xv-rate']` / `['xv-vol']`） |
| `article-danmaku.js` | ★ 文章页视频弹幕（B 站风格），挂在 `article-video.js` 的卡片上：控制条加「发弹幕」胶囊 + 「弹」开关，舞台底部是发送条（输入框 / 发送 / 颜色 9 色 / 类型滚动·顶·底 / 速度 / 透明度）。★ **位置 = f(当前时间)**：滚动弹幕 `x = 舞台宽 −(当前时间 − 这条的时间)× 速度`，所以暂停自动停住、拖进度自动对齐、切回标签页也不会飞出去；顶部/底部各占一轨 5 秒，滚动分轨（按「尾巴进屏时间」放行，全满就让给最早空出来的那条）。数据走 `/api/danmaku`（见后端表），**按视频分池**：文章 slug 打底，同页第 2 个视频起各加 `#v-<视频地址 hash>`（第 1 个沿用文章 slug，老弹幕不丢）；开关 / 颜色 / 类型 / 速度 / 透明度记在 `localStorage['xv-dm']` / `['xv-dm-set']`。★ 卡片里那个 `<input>` 只走自己的 Enter/Esc，**不许冒泡**（否则空格会把视频播停） |
| `blog-gallery.js` | 历史遗留，改了不生效 |
| `live-inserter.js` | 动态照片插入面板（正文框 id = `compose-content`），插入的是一行 `l: 图片URL \| 视频URL`（旧写法 `live:` 也认）。两条上传路径都走 `/api/upload`：① 顶部「选文件 → 自动拆分并上传」`#lp-up`：手机动态照片/实况照片拆分 + 配对 + 传完**直接写进正文**；②「图片」`#lp-up-img` /「视频」`#lp-up-vid` 两栏各一个「上传」按钮：只传**单个**文件并回填该栏（不拆不配对、不自动插正文，要自己点「插入」），所以不用先去图库/媒体库预传 |
| `article-live.js` | 文章页动态照片渲染 |
| `article-stack.js` | ★ **堆叠照片**（微信那种「一叠照片」）：认独占一行的 `s: 图1 \| 图2 \| …`，收起态只叠 4 张封面 + 数量角标，**点叠卡先展开九宫格**，再点单张进全屏相册（自管手势：双指缩放 / 拖动翻页 / 双击放大；桌面有左右箭头 + 滚轮翻页 + 缩略图条 + 键盘 `←→↑↓ Home End +/- 0 F`，Esc 关闭，实况点封面播放）。看图时可发**图片弹幕**（复用 `/api/danmaku`，`slug` 加 `#stk-<组 hash>`、`t` 记图片序号，偏好与视频弹幕共用）。成员 `图片~视频` = 一枚实况。★ 收起态只加载封面 4 张，相册里只造当前 ±1 张；网格缩略图 `loading="lazy"`，别改成全量预载。★ 事件**委托在 document** 上：`read-mode.js` 重写 innerHTML 会把直接绑定的监听冲掉。★ 组件把成员数据写在自己的 `data-items`（`encodeURIComponent(JSON)`），`htmlToMarkdown` 靠它折回一行 `s:`，别改成从 DOM 反推 |
| `blog-badge.js` | 置顶/精华徽章移动脚本 |

### 节庆套装 `assets/festival/`

节日装饰是「**远程开关 + 一套静态资源**」，页面 HTML 里一个字都不用改：

| 位置 | 作用 |
|---|---|
| `functions/_middleware.js` → `festivalAssets()` | 读 KV `festival:active`（isolate 内 60 秒缓存）。值形如 `{"id":"halloween","until":1793545200000}`：`id` 只认 `[a-z0-9_-]+`，`until`（毫秒时间戳，可省）过期后自动不上。命中就在 `</head>` 前注入「开灯内联脚本 + `<link>` 样式」（先脚本后样式 → 不闪），在 `</body>` 前注入 `<script>` |
| `assets/festival/<id>.css` | **所有规则都挂在 `html.fest-on` 下**。访客点「×」= 移除 `html.fest-on`，装饰和 `padding-top` / `header.fixed top` 这些布局改动一起归零，所以别把规则写到 `html.fest-on` 外面 |
| `assets/festival/<id>.js` | 造装饰 DOM（横幅 / 飘落物 / logo 挂件 / 页脚细线），`window.__festClose()` 是关闭入口；`?fest=on` / `?fest=off` 用来强制开关调试 |

★ **换节日 = 新增 `<id>.css` + `<id>.js`，再改 KV，不发版不动页面**：

```bash
npx wrangler kv key put --namespace-id=<BLOG_KV 的 namespace id> festival:active \
  '{"id":"halloween","until":1793545200000}'
```

（也可以直接在 Cloudflare 控制台 → Workers & Pages → KV → 对应命名空间里加一条同名 key。）

★ **关闭记忆按节庆分开**：键名是 `fest-off:<id>`，`_middleware.js` 的内联脚本和每个 `<id>.js` 的 `OFF_KEY` **必须一致**。以前统一用 `fest-off`，结果国庆点过「×」的人永远看不到下一个节日的装饰。

★ 现有套装：`gq`（国庆，2026-10）、`halloween`（万圣节，2026-10）。

---

### IP 封禁（2026-11-07）

后台「IP 封禁」面板封掉的 IP，**打开整站任何一个地址都会 403**（页面 / 接口 / 静态资源都拦）。
拦截点在 `functions/_middleware.js` 的 `onRequest` 最前面 —— 命中就根本不进 `context.next()`。

| 位置 | 作用 |
|---|---|
| `src/ipban.js` | 唯一实现：单个 IP / IPv4 CIDR / IPv6 CIDR 的解析与匹配、KV 读写、isolate 内 30 秒缓存 |
| `functions/_middleware.js` | 每个请求先 `findBan(env, CF-Connecting-IP)`；命中返回 403（HTML 给拦截页 / `/api/` 给 JSON / 静态资源给纯文本） |
| `/api/admin?action=ipbans\|ipban\|ipunban` | 面板读写口：清单 + 近 7 天最活跃 IP、封禁、解封（**只依赖 KV，不依赖 Notion**） |
| `admin.html` + `assets/js/admin.js` | 侧栏「系统 → IP 封禁」；访客记录每行也有「封禁」按钮（只把 IP 带进面板，不直接提交） |

★ **必须保留的四条**：

1. **管理员 cookie 有效 → 放行**，并且 `/api/admin?action=login|logout|check` 不参与拦截。
   否则「封到自己的出口 IP + 会话过期」就再也没有入口能解封
   （登录本身还有 Turnstile + 同 IP 15 分钟 5 次失败的限制，放行不等于裸奔）。
2. **KV 读失败 / 未绑定 → 放行**。拦截器自己挂了不能把整站带下水。
3. **`banIp` / `unbanIp` 里必须 `clearCache()`**：拦截器有 30 秒 isolate 缓存，
   不清就会出现「面板显示已解封、实际还在拦」。
4. **值里的 `until` 才是权威**：KV 的 `expirationTtl` 只是回收手段（KV 最低 60 秒），
   过期判断在 `listBans()` 里做；给一个已经过去的 `until` 会**拒绝写入**，
   绝不当成「永久」—— 那是最危险的误解。

★ **生效有延迟**：KV 最终一致 + isolate 30 秒缓存，最坏约 1 分钟，面板上已写明，别当 bug。
★ **IPv6 要封 /64**：单个 IPv6 地址换个后缀就绕开了。
★ **不要改成 D1**：这是每请求都要判的逻辑，D1 查询又慢又按行计费；
   KV 清单很小，一次 `list` + 逐条 `get` 再缓存 30 秒足够。

---


## 三、数据存在哪

### Notion —— 文章元数据

`BLOG_DATABASE_ID`，一行一篇。

| 属性 | 类型 | 说明 |
|---|---|---|
| Title | title | 标题 |
| Slug | rich_text | URL 编号，如 "52" |
| No | number | 显示编号 |
| Desc | rich_text | 摘要 |
| Tags | multi_select | 标签 |
| Date | date | 发布日期 |
| Location | rich_text | 发布地 |
| Author | rich_text | 作者 |
| Cover | rich_text | 封面图 URL |
| Pin | checkbox | 置顶 ← **前端列表按它排序** |
| Star | checkbox | 精华 |
| Views | number | 浏览量 |
| Likes / Dislikes | number | 点赞/点踩 |

**没有 Pub 字段。**

`COMMENT_DATABASE_ID`（评论库）：**只剩 `backup` 和 `stats` 在用**，实际评论已迁到 D1。

### D1 —— 正文和业务数据

**表 `articles`（实际结构）：**

| 列 | 类型 | 默认 | 实际用途 |
|---|---|---|---|
| `slug` | TEXT | PK | 主键，对应 Notion 的 Slug |
| `id` | TEXT | | Notion page id（`admin.js` 新建时写成空串） |
| `no` | INTEGER | | 编号（**可能为 NULL**） |
| `title` | TEXT | | 标题副本（多为旧值） |
| `date` | TEXT | | 日期副本 |
| `author` | TEXT | | ★ **已损坏**：有 null、空串、缺行 |
| `author_uid` | TEXT | | ★ **文章归属账号**（2026-11-09 加，懒建）。同名昵称靠它区分；老文章为空 → 按昵称兜底（重名取最早注册的那个），见「坑 21」 |
| `content` | TEXT | | ★ 正文（Markdown），真正在用 |
| `meta` | TEXT | | ★ JSON `{desc, cover, tags, comments}`，后台编辑用 |
| `top` | INTEGER | 0 | ★ 后台「置顶」；**同时**写 Notion 的 `Pin`（前台列表按 `Pin` 排序，2026-10-02 起两边一起写） |
| `starred` | INTEGER | 0 | 写了但没人读 |
| `pub` | INTEGER | 1 | ★ 后台「下架」；前台列表 / 详情页 / 用户主页已按它过滤（`COALESCE(pub,1)=0` 即隐藏） |
| `views` | INTEGER | 0 | **从没写过** |
| `created_at` | TEXT | | |
| `updated_at` | TEXT | | |

**其他表：**
- `users` —— ★ 2026-10-02 起多一列 **`bg`**（用户自选的主页背景图 URL）：由 `/api/auth?action=profile` 第一次保存时**懒建列**（
  `PRAGMA table_info(users)` 先查有没有这列，没有才 `ALTER TABLE … ADD COLUMN bg TEXT`；建不出来就退回旧 SQL，只是不存 bg）。
  ★ 同一套懒建写法在 `auth.js` 里还有 `ensureUserColumns()`：注册 / 登录 / 恢复码用到的列
  （`username / email / pass_hash / salt / rec_hash / rec_salt / nick / avatar / bio / count / exp_override /
  exp_bonus / verified / banned / first_login / created_at`）**缺哪列补哪列**。
  手动体检 / 补列入口：`/api/migrate4?pass=<ADMIN_PASS>`（加 `&dry=1` 只体检不写库）。
  ★ 踩过的坑：这些列代码一直在写、迁移里却从没建过（缺列时那句 D1 报错 `table users has no column named rec_hash`
  会直接把注册打挂）；不过 2026-10-02 那次「注册 500」的真凶不是缺列，而是 `const` 的暂时性死区，见「坑 14」。
- `comments`、`visits`、`stats_daily`
- `danmaku`（★ 弹幕表由 `/api/danmaku` **懒建**，结构：`id / slug / t / text / mode / color / uid / nick / date / created_at`，索引 `(slug, t)`）
- `messages`（★ 私信，由 `/api/message` **懒建**：`id / from_uid / to_uid / from_nick / to_nick / content / date / read_at / created_at`，索引 `(to_uid, created_at)`、`(from_uid, created_at)`）
- `modlog`（★ 敏感词通报记录，由 `src/moderation.js` **懒建**：`id / kind / slug / uid / nick / words / excerpt / ip / date / created_at / mailed / notify_err`；`mailed=1` 表示邮件 / Webhook 至少发出去一处；`notify_err` 存**没发出去的原因**（懒建列：先 `PRAGMA table_info` 再 `ALTER`），后台「敏感词通报」面板直接显示）
- `modwords`（★ **自定义敏感词库**，2026-11-09 从 KV 搬来，由 `src/moderation.js` **懒建**：`id / json / updated_at`，固定只有 `id=1` 一行，`json` 是 `{"words":[...],"allow":[...]}`。后台「敏感词通报 → 自定义词库」读写的就是它；不占 KV 额度，详见「坑 21」）
- `study_scores`（★ 学习 / 成绩记录，由 `/api/study` **懒建**：`id / date / exam / kind / term / subject / score / full / rank_c / rank_g / note / created_at`，索引 `(date)`、`(subject)`。★ **一条 = 一个科目在一次考试里的得分**，同一场次靠 `(date, exam)` 分组聚合，故意没有 `exam_id` 这种冗余列；改结构时记得 `exams` / `summary` 两处聚合（后端 `buildExams` / `buildSummary`，前端 `study.js` 里的 `sessions()` 是同一套口径的副本）也要跟着改）
- `checkins`（★ **文章页打卡**，由 `/api/checkin` **懒建**：`id / slug / who / nick / date / created_at`，唯一索引 `ux_checkins(slug, who, date)` + 普通索引 `ix_checkins(slug, date)`。`who` = `u:<uid>`（登录）或 `d:<设备id>`（游客）；`date` 是**北京日期** `YYYY-MM-DD`。★ 重复打卡用 `INSERT OR IGNORE`，靠唯一索引挡，**不要改成「先查再写」**（并发会写出两条）；命中唯一索引时 `changes=0` 就是「今天已经打过」）

### KV —— 临时数据

| Key | 存什么 | 谁写 | 谁读 |
|---|---|---|---|
| `<slug>` | 正文副本 | blog.js 发布/编辑 | articleContent 第二层 |
| `rev:<slug>` | 版本号 | blog.js、admin.js | ?action=history |
| `hist:<slug>` | 历史（**数组**） | blog.js | blog.js ?action=history |
| `hist:<slug>:<rev>` | 历史（**单条**） | admin.js | admin.js action=hist |
| `trans:<slug>:<rev>:en/ja` | 翻译缓存 | 翻译页 | 翻译页 |
| `post:seq` | 编号计数器 | blog.js 发布 | blog.js 发布 |
| `session:<token>` | 登录会话 | 登录接口 | blog.js 鉴权 |
| `admin_token` / `admin_exp` | 后台令牌 | admin.js login | admin.js authOk |
| `admlock:<ip>` | 登录失败计数 | admin.js | admin.js |
| `ipban:index` | ★ **2026-11-11 改版**：整份封禁清单存**一个键**（数组，每项 `{"ip":"1.2.3.4","rule":"1.2.3.4","reason":"刷屏","at":<毫秒>,"until":<毫秒，0=永久>,"by":"admin"}`）。以前是每规则一个 `ipban:<规则>` 键 + 每 30 秒 `KV.list`，list 额度（1000/天）远不够，见坑 22；旧键在首次读不到索引时自动迁移 | `src/ipban.js`（banIp / unbanIp） | `functions/_middleware.js`（30 秒 isolate 缓存） |
| `users_cache` | ★ **已弃用（2026-11-09）**：用户管理改为后台每次实时查 D1（60 秒缓存正是「改了像没改」的来源之一），不再写也不再读。`mediaclean.js` 的 KV 扫描里还留着这个 key，读不到不影响 | ~~admin.js~~ | 不再使用 |
| `site_settings` | 站点设置 | admin.js | admin.js |
| `dmrl:<uid 或 IP>` | 弹幕限流计数（3 秒 1 条 / 每分钟 12 条） | danmaku.js | danmaku.js |
| `msgrl:<uid>` | 私信限流计数（3 秒 1 条 / 每分钟 15 条） | message.js | message.js |
| `mod:words` | ★ **已弃用（2026-11-09）**：自定义词库改存 D1 表 `modwords`。只有在 D1 建表失败 / 没绑定时才退回读这个 key；后台保存会写 D1 并删掉这个 key | 旧后台 / 站长手动写 | src/moderation.js（兜底） |
| `festival:active` | 节庆套装开关 `{"id":"halloween","until":<毫秒时间戳>}`（`until` 可省；`id` 只认 `[a-z0-9_-]+`） | 站长手动写 | functions/_middleware.js |
| `digest:auto` | 站点情报自动开关 `{"daily":true,"weekly":true,"hour":9}`（`hour` 是**北京时间**钟点，默认 9） | 后台「站点情报」面板 | src/digest.js |
| `digest:sent:daily:<北京日期>` / `digest:sent:weekly:<上周一>` | 当天 / 当周**已尝试发送**的占位（`sending` / `ok` / `fail`，TTL 40 天）。★ 失败也写，避免每个访问都重试 | src/digest.js | src/digest.js |
| `digest:log` | 最近 10 次情报发送记录 `[{at,kind,ok,channel,format,errs}]` | src/digest.js | 后台「站点情报」面板 |

---

## 四、已知的坑

### 坑 1 ★ 下架按钮无效（两个原因）—— 2026-09-30 已修

原来的两个原因：

1. **前台根本不看这个字段。** 列表（`blog.js` GET，数据来自 Notion）、详情页（`functions/blog/[slug].js`）、用户主页（`user.js`）都没读 D1 的 `pub`，后台把 `pub` 改成 0，文章照样在列表里、照样能直接打开。
2. **状态存不下来 / 显示是反的。** `admin.js` 的 `action=pub` 只做 `UPDATE articles SET pub=? WHERE slug=?`，文章在 D1 里没有行时影响 0 行，等于没存；后台列表又把查不到行的文章默认显示成 `pub=0`，于是按钮永远停在「上架」。

修法（同上日期的改动）：

- `functions/api/blog.js`：列表先用 `SELECT slug FROM articles WHERE COALESCE(pub,1)=0` 取隐藏集合再过滤；`GET ?slug=` 对 `pub=0` 返回 404（已登录且已认证的用户除外，写作页编辑要用）。
- `functions/blog/[slug].js`：详情页对 `pub=0` 返回 404 页面（作者本人登录后可预览）。
- `functions/api/user.js`：用户主页的 Notion 文章列表也按 `pub=0` 过滤（D1 分支原本就带 `COALESCE(pub,1)=1`）。
- `functions/api/admin.js`：列表默认值改为 `pub=1`（D1 没行 = 没下架过）；`action=pub` 在 UPDATE 影响 0 行时，从 Notion 取标题等字段补插一行，保证状态存得下。
- `assets/js/admin.js`：下架文章在后台列表里显示红色「下架」小标；`togglePub` 失败时 alert 报错。

判定口径：**D1 里有行且 `COALESCE(pub,1)=0` 才算下架**；D1 没行一律视为已发布。

### 坑 2 ★ 小画板：图太大发不出去 + 撤销点了没反应 —— 2026-10-01 已修

都在 `assets/js/draw-pad.js`（发帖页 `blog-compose.js`、评论区 `comments.js` 共用）。

1. **导出的图太大。** `exportBlob()` 原来按 `canvas.width`（= 逻辑宽 720 × devicePixelRatio）直接导 PNG：
   手机 dpr 常是 3 → 2160×1338 的 24 位 PNG，动辄几 MB。超过 `/api/upload` 的 8MB 上限直接 413 上传失败；
   就算传上去，jsDelivr 那头加载也慢（现象就是「画板上传完图出不来」）。
   修法：导出时限**最长边 1280**（顺带降采样），格式优先 **WebP → JPEG → PNG**，
   体积超 900KB 自动降质重编（0.9 → 0.75 → 0.6），并把**真实扩展名**作为 `onDone(blob, ext)` 第二参回传。
2. **撤销无效。** 快照原来绑在 canvas 的 `pointerdown` 上，且把 `st.pad.toData()` 的返回值直接压栈；
   库交出来的可能是内部数组/浅拷贝，落笔后库继续往同一数组写点，**已入栈的「快照」被后续笔画改写**，
   撤销时 `fromData(pop())` 恢复的其实就是当前画面 → 表现为"点了没反应"。
   修法：改用官方 `onEnd`（抬笔）拍快照 + `cloneGroups()` 只复制容器；
   撤销 = 丢掉最后一笔，先 `clear()` 再 `fromData(上一状态, { clear:false })`，出错用 `tip()` 报出来不再静默吞。

★ **两个调用方上传时的文件名必须写 `'doodle.' + (ext || 'png')`，不能写死 `.png`**：
WebP 内容配 `.png` 后缀，jsDelivr 按后缀给的 Content-Type 会是错的。

### 坑 3 ★ 评论区正文的 class 不能随便改 —— 2026-10-01 起

评论区（`assets/js/comments.js`）的正文元素上必须同时挂 `text-sm text-gray-600`，
因为三个脚本的「阅读字体 / 字体切换 / 朗读」都靠这条选择器生效：

- `assets/js/font-switch.js`
- `assets/js/read-mode.js`
- `assets/js/tts.js`

```css
.article,.ai-out,#comment-list .text-sm.text-gray-600{font-family:var(--reading-font, …)}
```

评论区的排版是 B 站那种两栏（左头像 + 右内容）、子回复平铺在一个浅色内嵌块里（`.cmt-subs`），
但**卡片外观必须跟站内 `.pc-card` 保持同一套规格**（14px 圆角 / `#e8eaed` 边框 / hover 上浮 1px + 阴影，
暗色 `#171717` + `#262626`）。这三条老规则也只认 `.text-sm.text-gray-600`，
哪天要给正文换 class，记得把选择器一起改，不然「字体切换 / 朗读」在评论区会悄无声息地失效。

下面几条别乱动：

- **排序 / 筛选栏（`.cf-bar` / `.cf-sort` / `.cf-so`）保持分段滑块**，别改成一个个独立胶囊——
  暗色下那排胶囊边框会很跳，已经被否过两次了。
- 空状态一律走 `emptyBox()`（圆底图标 + 主副文案 + 入场动画），不要再往 `#comment-list` 里塞裸 `<p>` 文案。
- ★ **评论区配色走「低饱和 + 无光效」（2026-10-17）**：强调色只用 `--cc-a` / `--cc-fill`（低饱和钢蓝），
  实心按钮 / 选中的筛选块用 `--cc-fill`；hover 一律中性灰 + 位移，输入框聚焦只换 1px 描边。
  不要在评论区的按钮 / 输入框 / 徽章上叠彩色 `box-shadow` 发光或彩色 `drop-shadow`；
  动画（入场、上浮、按下、菜单展开/收起、录音脉冲）必须保留。样式集中在 `comments.js` 的 `__ccTone` 块。

### 坑 4 ★ 音频卡片的三条约定 —— 2026-10-02 起

1. **封面图不能进灯箱相册。** `article-media.js` 的灯箱靠 `EXCLUDE` 选择器 + `groupOf()` 收集图片，
   这两处必须留着 `.xa-card`（沉浸式全屏那层 `.xa-fs` 也一并列进去了），否则音频卡片的封面会被当成文章配图，点一下弹全屏相册。
2. **封面 / 歌词是三层来源，别在别处重复实现**：① 文件内嵌 tag（ID3v2 / MP4 / FLAC，`Range` 只拉前 512KB）
   → ② 同名文件 `x.lrc` / `x.jpg|png|webp`（`.lrc` 的 `[ti:]` `[ar:]` 会当曲名/歌手用）
   → ③ `/api/audio-meta`（歌词：**带时间轴的 LRCLIB 优先**，KASHI 纯文本兜底；封面 iTunes → Deezer；结果进 KV）。
   要给某首歌补封面/歌词，**优先丢同名文件**，最省事也最准；自动抓来的第三方歌词有版权风险，
   建议只对自己有权限的内容用。
   ★ KASHI / Notion 那条线：库只存**纯文本**歌词（没有时间轴），所以只有 LRCLIB 也查不到时它才上场
   —— 否则歌词会退回「不滚动、不逐字」的静态文本。它按曲名模糊匹配（`similar` + 字形折叠），
   **改完 Notion 想立刻生效要删 KV 键 `kashi:idx:v1`**，否则最多等 24 小时。
   ★ **第三方那条线的三层防呆不能拆**：`titleCandidates()`（把「随机前缀 + 文件名」拆成候选）
   → `unfoldJa()`（再补一份日文/繁体正字搜索词）→ `similar()`（校验，内含 `foldJa` 字形折叠）。
   少任何一步，简体输入的日文歌都会「明明有这首歌却查不到封面/歌词」——
   典型例子：「以心电信」（上传器把它存成 `muqfm04g fjjk 以心电信 ORANGE RANGE`）
   对上库里的正字「以心電信」。命中后曲名会被纠正成正字返回（前端也会用 `d.title` 覆盖）。
   前端同理：`titleOf()` 会剥掉上传器那串「时间戳 + 随机 4 位」前缀（# 353 起），
   但**只在首段确实像时间戳时才剥**，别把 `Take Kiss Me` 的首词吃掉。
   ★ 另一个更容易踩的坑：写作页「上传音频」走 `/api/upload`，文件名会被加上「时间戳 + 随机串」前缀，
   安全化又只保留汉字 / 字母 / 数字 / `_` / `-`（**日文假名一律变成 `-`**）。
   所以想靠文件名匹配第三方或曲库基本靠不住，要稳定命中就用**同名文件**或**内嵌 tag**。
3. **卡片可能在 `<p>` 里**（正文里 `<p><audio></p>`），所以卡片内部一律用 `<span>` + CSS 控制 display，
   别往卡片里塞 `<div>`。另外卡片被 `read-mode.js` / `article-history.js` 整块重写 `innerHTML` 之后，
   靠 `MutationObserver` + `data-xa` 标记重新接管，改这块逻辑时别依赖任何一次性状态。
4. **卡片内部是「胶囊 + 歌词」上下两块，别合并回单层 grid** —— 结构固定为
   `.xa-card > .xa-shell > (.xa-row 播放条 + .xa-lyr 歌词面板)`：播放键在 `.xa-row` 里，
   歌词展开只是把 `.xa-lyr` 显示出来，所以它不会移位、也不会盖住按钮。
   （2026-10-02 之前是单层 grid，歌词展开时改 `grid-template-areas`，而播放键写着 `grid-row:1/-1`，
   一展开就被拉到歌词底下且点不动。）
   进度条同理：**拖动中 rAF 的 `tick()` 必须跳过绘制**，抬手时以 `dragRatio` 提交，
   不能回头去读 `style.width`（读到的常是被覆盖后的旧值 → 表现为「推不动」）。
5. **歌词是「逐行」：只有 `.cur` 那一行变色加粗，没有逐字高亮**（★ 2026-10-16 改的，
   以前整行会拆成 `.xa-w` 逐个点亮，观感不好已去掉；`paintWords()` / `wordMarks()` / `data-o`
   这些为逐字服务的东西都删干净了，**别再加回来**）。
   ★ 全屏 KTV 模式不算在这一条里：它既不滚动、也不逐字，只显示「当前句 / 下一句」两行（见第 10 条），
   别把 `.xa-w` 拿去给它上色。
   滚动靠 `scrollLrc()`（`scrollTop` 到「当前行居中」），只在 `.lrc-open` 时执行；
   用户手动滚过会先让位 4 秒（`card.__xaUserScroll`）。
   ★ `.xa-w` 现在**只服务振假名**（连字符换行的外壳），CSS 里是 `color:inherit` ——
   别再给 `.xa-w` 单独上色，否则当前行会被拆成深浅两截。
   振假名走 `ensureKuro()`（kuromoji，`/api/kd/`）→ `rubyTokens()`，**当 `tokenize` 结果拼不回原文时
   必须回退成按普通分词拆**（结构得统一，否则半行是 ruby 半行不是）；
   开注音要**整份歌词都重建 token**（只处理当前行的话，没有时间轴的歌词一个 ruby 都看不到）。
   ★ **双语 LRC（日文原文和中文译文写在同一行）必须在 `parseLrc()` 里先拆开**：这种 `.lrc` 很常见，
   `splitBilingual()` 把行尾那段「≥4 个连续汉字、后面再没有假名」的块认成中译，
   拆出独立的 `.xa-lyr-trans` 行（小一号 / 灰 / 缩进，不参与当前行的加粗高亮，也不注音）。
   不拆的话两个症状一起出现：长行折行后像原文被拦腰截断（「儚く散った… 短暫飄」+「散的淡淡…」），
   而且这行含假名 → 「振」把中译也送进 kuromoji，中文词被标上日语音读（「那些」→「にっし」）。
   纯文本（无时间轴）那条分支走同一套 `splitBilingual()`。
6. **封面上不要任何动画**。扫光（`xaGlare` 2.9s）、播放键脉冲环（`xaPulse` 2.2s）、
   跳动的声波柱（`xa-bars`）都已经被否掉删干净了；`article-audio.js` 的 CSS 里
   **不该出现任何 `animation: … infinite`**（只留入场用的 `xaIn` 这类一次性动画）。
   播放状态靠「封面静态描边 + 播放键变暂停图标」表达就够了。
7. **歌词面板的展开 / 收起必须走 height 过渡**：`display:none → block` 是没有任何动画的，
   子元素那点淡入也看不出来。`setLrc()` 里按「`0px` → `scrollHeight` → `auto`」走，收起时反过来
   （动画结束才摘掉 `.lrc-open`），并且**动画期间不滚歌词**（`card.__xaClosing`），
   等动画结束再 `syncLrc(force)` 定位 —— 动画中量到的偏移是错的。
   另外「纯文本但行首带 `[mm:ss.xx]`」的歌词（KASHI 库最常见）会被前端 `plainToLines()`
   自动升级成带轴歌词，别再当纯文本渲染：否则既不高亮、也不滚动，连注音都看不到。
8. **配色 / 反馈 / 对轴的几条硬约定**（都是被否过的坑）：
   - 进度条**只用单色**（亮色填充 `#1c1c1e`、暗色 `#f5f5f7`，轨道 4px、hover 6px）。
     **高饱和系统蓝（`#0a84ff` / `#5ac8fa`）和 `linear-gradient` 渐变都被明确否过** ——
     按钮按下态、对轴高亮、循环开关一律走黑白灰（亮 `#1c1c1e` / 暗 `rgba(245,245,247,.9)`）。
   - 壳的底色要**跟页面融**：暗色页面底是 `#121212` → 只用「极淡白 + 极淡封面色」叠上去、
     `box-shadow:none`、边框 `rgba(255,255,255,.07)`；亮色页面底是 gray-50 → 半透明白 + 封面色，
     不做成一整块纯白卡片。（早期那套 `rgba(34,34,38,.92)` 深灰块 + 大外阴影已被否。）
   - 歌词的「渐隐」**用颜色深浅做，不要用整体 `opacity`**：亮色下 `opacity:.3` 等于看不见
     （这就是「light 模式歌词看不清」的根因）。现在非当前行 `rgba(28,28,30,.45)` /
     暗色 `rgba(245,245,247,.5)`，当前行 `#101013` / `#fff` 加粗（**逐字未点亮段那档灰已随逐字高亮一起删掉**）。
   - 查封面 / 歌词要走站内浮层 **`window.__pubPanel.meta(txt)` / `.metaDone(txt)`**（在 `blog-publish.js` 里），
     别再自己写一套提示；`meta()` 返回 `false` 表示面板正被上传 / 发布占用，安静让位就好。
   - 歌词对轴（`localStorage['xa-lrc-lag']`）是「整份 LRC 偏了几秒」的兜底：
     `syncLrc()` 里 `t -= card.__xaLag`（正数 = 那句往后推），
     **拖动进度条的预览时间（`tExtra`）也必须一起减**，否则拖的时候高亮会跳。
   - 后端查音频信息时：**未命中别设浏览器缓存**（`no-store`），并把 KV key 命名空间随手升版本
     （现在是 `audmeta:v2:`）—— 改了匹配逻辑后，旧记录可比你想象的顽固得多。
9. **正文里可以直接写关键词，别再让程序猜文件名**（这是最可靠的匹配方式）：
   ```
   音乐: https://x/a.mp3                            文件名推断（老写法）
   音乐: https://x/a.mp3 以心電信                    歌名
   音乐: https://x/a.mp3 以心電信 - ORANGE RANGE     歌名 - 歌手
   音乐: https://x/a.mp3 以心電信 | ORANGE RANGE | musiQ
   音乐: https://x/a.mp3 title=以心電信 artist=ORANGE RANGE
   音乐: https://x/a.mp3#title=以心電信|artist=ORANGE RANGE     （挂在 URL 上也认）
   ```
   - 解析在 `parseKeywords()` / `kwPairs()`；`AUDIO_LINE_RE`（URL 后面允许跟文字）
     在 **`wrapTextLines()` 和 `needsWork()` 两处都要用**，改一边必须改另一边，
     否则会出现「能渲染但 MutationObserver 扫不到」或反过来。
   - 手写关键词写进 `<audio data-title / data-artist / data-album>`，`givenOf()` 读出来后
     **压过内嵌 tag 和文件名**，并给 `/api/audio-meta` 带 `exact=1`（后端据此**不改写标题**）。
     副标题会显示成「歌手 · 专辑」，缺歌手的旧写法仍然显示域名。
   - ★ 分隔符坚持用 `|` 和 ` - `，**别用 `&`**：正文可能被富文本 / markdown 转义成 `&amp;`
     （网易云播放器就栽过这个坑）。URL 上的参数记得 URL 编码（`urlDec()` 会解回来）。
   - 富文本模式插入的是 `<audio>` 标签，没有行内文字 → 直接给标签加 `data-title` / `data-artist`
     属性也一样认（同样不必改后端）。
   - ★ **挂在 URL 上的关键词，只在正文「还是文本行」时才会被解析**：
     `音乐: <URL>#title=以心電信|artist=ORANGE RANGE` 这种写法发帖时就被 `markdownToHtml`
     转成了 `<figure><audio src="...#title=以心電信|artist=ORANGE RANGE">`，关键词从此只活在
     src 的 hash 里、属性上一个字都没有；而 `parseKeywords()` 原来只在 `wrapTextLines()`
     （处理纯文本行）里调用 → 关键词被整段丢掉。所以 `givenOf()` 现在除了读 `data-*` 属性，
     **还会用 `parseKeywords(srcOf(a), '')` 从 src 的 hash / query 再兜一层（属性优先）**。
     少了这层兜底，卡片只显示文件名推断、`/api/audio-meta` 拿不到 `title` 直接 **400**，
     封面和歌词一个都拿不到。
   - ★ `/api/audio-meta` **必须有 `title` 或 `artist`**，两个都空就是 400（后端没有搜索词可用）。
     所以 `resolveMeta()` 在 `info.title` 为空时会退到 `titleOf()`（文件名推断）再问一次 ——
     别删这个兜底，否则「文件名还能看、但既没内嵌 tag 也没同名文件」的歌会静默 400；
     也别反过来让它覆盖手写关键词（手写的早就写进 `info.title` 了）。

10. **沉浸式全屏（`.xa-fs`，2026-10-16 加；2026-10-30 改造成 KTV 版、统一按键）**：点封面 `.xa-art` 进入，
    布局 = 氛围底 + 中间封面卡 + 底部控制条；全屏有三态 **`cover` / `lyr` / `ktv`**（`FS.mode`，
    统一走 `fsSetMode()`，别再自己 toggle `.lyr`），由 dock 上的「歌词」「K」两颗圆钮切换；
    ★ **Esc 一律直接收起全屏**（2026-10-30 改，以前是「先退视图再关」，用户抱怨要按好几次）。
    整层挂在 `<body>` 上、全站只有一份 DOM（`FS` 状态对象，`FS.card` 指向当前卡片），
    `z-index:1200`（压过灯箱的 900）；`article-media.js` 的 `EXCLUDE` 里也补了 `.xa-fs`。
    - 结构（DOM 顺序即层级，别打乱）：
      `.xa-fs-art`（**氛围底**：封面铺满 + `blur(26px)` + 压暗；没有封面时中间放音符）
      → `.xa-fs-scrim`（上下渐变，保字看得清）→ `.xa-fs-coverwrap > .xa-fs-cover`（**给人看的清晰封面卡**）
      → `.xa-fs-mv`（**MV 背景层**：`<video>` 铺满 + `<iframe>` 给 B站，默认 display:none，只在 `.xa-fs.mv-on` 时显示）
      → `.xa-fs-lyrwrap`（歌词视图，默认 `display:none`；`lyr` / `ktv` 共用这一份 DOM）
      → `.xa-fs-top`（**顶部信息条**：左 = 曲名 / 歌手，右 = 退出全屏 ×；整条 `pointer-events:none`，
        只有 × 可点 —— 点标题附近仍然算「点屏幕」，照常收起 / 呼出控制条）
      → `.xa-fs-sheet`（底部毛玻璃条：只剩 已播 · 进度 · 剩余 + 一排控制键；标题已搬到顶部条）
      → `.xa-fs-dock`（两组胶囊：左 `.xa-fs-modes` = 歌词 / KTV 两个互斥模式键；右 `.xa-fs-acts` = MV 开关（只有这首歌有 MV 才出现）+ 注音开关。
        ★ 2026-10-30 重排：退出键搬到顶部条，dock 只剩四颗；模式激活 = 白底黑字（唯一选中态），开关激活只描边，
        两组之间一条细线 —— 以前四个圆钮同款外观、还会同时亮两个，分不清「当前视图」和「开关」）。
    - ★ **全屏层必须显式带上 `var(--reading-font, …)`**：它挂在 `<body>` 上，
      不吃 `.article` 的阅读字体。不写这句，用户把站内字体切成宋体 / 楷体，全屏歌词还是系统黑体
      （`font-switch.js` 只给 `.article` 设 `font-family`）。
    - ★ **封面不许再铺满整屏**：300~600px 的封面拉到 1080p 只会更糊（以前「越放大越丑」就是这个）。
      封面卡 `--xa-cover:min(80vw,clamp(120px,calc(var(--xa-vh) - 254px),400px))`，`img{object-fit:contain}`
      （非方形封面也整张看全），糊的那张只做背景。
      ★ **尺寸必须扣掉顶部信息条与底部控制区**：`.xa-fs-coverwrap` 的 `top`（+54px）/ `bottom:200px`（矮屏 168px）
      + 上面那个公式是成对的。以前是「整屏居中 + 控制条浮在上面」，窗口一矮封面下半截就被控制条盖住
      —— 三个值改一个就会重新压上。
      `--xa-vh` 默认 `100vh`，有 `dvh` 时切 `100dvh`（手机地址栏收起/展开时 100vh 不变）。
    - 交互（2026-10-30 统一）：**点封面卡 = 封面 ↔ 上次看的歌词视图**（iOS 就是这个操作，`FS.lastMode` 记住 `lyr` / `ktv`）；
      **点屏幕其它空白 = 收起 / 呼出控制条**（`.hideui`，三种视图同一套；KTV 进来默认收起）；
      dock 上的「歌词」「KTV」是互斥的两个模式键，点已激活的那颗 = 回封面；Esc 直接收起全屏；
      注音是独立开关（描边态），固定显示在最右组，不再随视图增减；
      歌词里点某行 = 跳到那一句。切歌不关全屏（见下）。
      ★ 全屏键盘（`fsBindEvents` 里的 document 监听，不用先点中进度条）：空格播放 / 暂停、
        ← → 5 秒（Shift 30 秒）、Home / End 首尾、↑ ↓ 音量、M 静音、L 歌词、V KTV、Esc 收起。
    - 放大 / 收回是 **FLIP**：`openFs()` 用 `translate + scale` 把**封面卡 `.xa-fs-cover`** 压到卡片里那个小封面的位置，
      顺便把 `border-radius` 从 14px 收到 4px，下一帧再还原
      —— 所以 `.xa-fs-cover` 必须 `transform-origin:top left`，且**不能挂 CSS 入场动画**
      （动画里的 transform 优先级高于内联样式，会把位置带跑偏；控制条的上浮淡入挂在
      `.xa-fs.show .xa-fs-sheet` 的 keyframes 上，就是为了避开这一点）。
      量坐标前先 `void el.offsetWidth` **强制回流**，否则拿到的是过渡途中的中间值，会「跳一下」。
      ★ 从歌词视图收起时封面卡本来是 `display:none`，`closeFs()` 里要先摘 `.lyr` 再 `void offsetWidth` 才能量到起点。
    - ★ **歌词区是一块独立的滚动区，别改回「居中 + max-height」**：`.xa-fs-lyrwrap` 用
      `top:64px / bottom:200px` 定位（矮屏走 `@media(max-height:560px)`：50px / 168px），永远进不了控制条的地盘；
      以前是 `inset:0 + align-items:center + max-height:calc(100% - 250px)`，最后几句正好被控制条盖住。
      列表首尾各有一块 `.xa-fs-lyrpad` 占位（34% / 50%），所以第一句不贴边、最后一句也能滚到中间。
    - ★ **KTV 模式（`.xa-fs.ktv`）是独立的两行字幕，跟 `lyr` 的列表无关**：
      结构固定为 `.xa-fs-kv > (.xa-fs-kv-cur / .xa-fs-kv-trans / .xa-fs-kv-next)`，
      由 `fsKvPaint(card, force)` 在**换句时**才写一次 DOM（`FS.kvRef` / `FS.kvIdx` 做缓存），
      所以它每帧零成本，别改成每帧 `textContent`。
      - ★ 2026-10-30 改：**第一行 = 当前句、第二行 = 下一句**（以前是「上一句 + 当前句」，
        用户反馈「下一句不显示、只看到上一句」）。`next` 会跳过 LRC 里的空行（间奏常是只有时间轴的空文本），
        最后一句没有下一句时 `.xa-fs-kv-next:empty{display:none}` 不占位。
      - 间奏 / 空行**不显示任何占位字符**（2026-10-30 用户明确要求：`parseLrc` 继续过滤空行，
        不要音符 / 圆圈占位，也不要按字数「推算间奏」——估不准反而更乱）。
        `next` 仍会跳过空行，保证第二行永远是真正的下一句。
      - **纯黑底**（`.xa-fs.ktv .xa-fs-art{background:#000}` + 藏掉 `.xa-fs-bg` / `.xa-fs-scrim`）；
        当前句蓝字（`#49a6ff`）+ 白描边、居中、最大（`clamp(21px,5.4vw,34px)` / 700），
        下一句白字 `.5` 透明度、更小（`clamp(15px,3.9vw,22px)`）；白描边是 8 向 `text-shadow`
        （不是 `-webkit-text-stroke`，后者会吃掉字形内部）。
      - KTV 里 **控制条 / dock 默认收起**（进入 KTV 时 `fsSetMode` 加 `.hideui`），点屏幕切 `.hideui` 呼出；
        唤出时字幕整体上移到 `bottom:240px`，不跟控制条叠。★ 收起那条必须带 `animation:none!important`，
        否则 `.xa-fs.show .xa-fs-sheet` 的入场 keyframes 会把 `opacity:0` 盖回去。
      - 前奏（`idx < 0`）时把**第一句**当当前句亮出来；没有带轴歌词就显示「正在找歌词… / 暂无歌词」。
      - 字号别再往上顶：13 字的长句在 430px 宽的手机上会折行，`clamp` 的上限就是为此设的。
        上下位置也不要点到控制条上（收起时 `bottom:88px`，矮屏 62px；控制条呼出时抬到 196 / 160px，
        `bottom` 带 `.3s` 过渡，字幕是"滑"上去而不是跳上去）；字幕块 `width:min(92vw,1040px)` 居中限宽，
        宽屏上不会一句铺满整屏。
    - ★ **MV 背景（2026-10-30 加，同日二次改）**：`.xa-fs.mv-on` 就显示 `.xa-fs-mv` ——
      **不再绑 KTV 视图**（用户反馈「点了 MV 还得再点 KTV 才有画面」）。MV 是独立背景层：
      封面 / 歌词 / KTV 三种视图都能铺，切视图不关它；MV 开着时 `.xa-fs-coverwrap` 自动隐藏
      （一张大封面糊在 MV 中间会让人以为「没反应」）。dock 上的「MV」是纯开关，只有这首歌有 MV 才出现。
      来源由 `mvOf(card)` 决定，优先级从高到低：
      ① `card.__xaMv` —— **同名视频**（`siblingsOf()` 额外探 `x.mp4` / `x.webm`，HEAD 命中就 `setMv()`）；
      ② 正文里**显式标了 `#mv`** 的 `<video>`（渲染成 `<figure data-mv="1">`）；
      ③ 正文里**显式标了 `#mv`** 的 B站 iframe（渲染成 `<div data-mv="1">`）。
      ★ **没标 `#mv` 的视频 / B站嵌入一律是正文独立内容，不会进全屏**（2026-10-30 用户要求可区分）。
        `#mv` 必须写在那一行末尾、**前面留一个空格**（`v: URL #mv` / `bili: BVxxx #mv`）。
        三个渲染入口 `blog-md.js` / `admin.js` / `functions/blog/[slug].js` 都把它写成 `data-mv="1"`；
        反向（富文本 → 文本）读 `[data-mv]` 还原 ` #mv`。★ `article-video.js` 的 `wrapVideo()` 会把
        `<figure>` 换成 `.xv-card`，**必须把 `data-mv` 搬到新卡片上**，否则标记在接管后就丢了。
      ②③ 按「这篇文章里第 n 首音频 ↔ 第 n 个标记过的视频 / B站」配对，**必须排除 `.lp` / `.stk` / `.embed` 里的 video**
      （实况照片、堆叠相册都会带 video，混进来就会配错）。卡片上的 `MV` 角标由 `markMv()` 标，
      延迟到 `initCard()` 之后 `setTimeout(0)` 执行 —— 提前跑 `cardsOf()` 还没收集完，序号会错位。
      ★ **标了 `#mv` 的块在正文里不显示**（2026-10-30 用户反馈「设为 MV 的 iframe 还在外面显示」）：
      它是 MV 素材，不是正文内容。CSS `.article [data-mv="1"]` / `.xa-mv-src` 直接藏；
      B站 iframe 还必须把 `src` 换成 `about:blank`（原地址存进 `data-mv-src`，`mvOf()` 从这里取）——
      `display:none` 的 iframe **照样会加载并自动播放**，一篇文章几个 MV 就会一起响。
      这一步由 `hideMvBlocks()` 做，脚本执行时先跑一次、`boot()` 与 `markMv()` 各再补一次（幂等）。
      - 文件视频：`muted` + `preload="none"`，`fsMvTick()` 每帧只在**漂移 > 0.45s** 时 seek（否则会抖），
        音频暂停就暂停；视频比音频短时停在末帧，别让它从头循环。
      - B站 iframe：跨域拿不到 `currentTime`，**不做同步**；地址统一走 `biliUrl(src, {autoplay:1, muted:1})`：
        `autoplay=1` 让画面动、`muted=1` 静音（B站外链播放器官方支持的 QueryString；
        跨域 iframe 没法用 JS 调音量）。
        ★ **B站 MV 必须保留可点的控件（2026-10-30 晚第二次改）**：用户反馈「完全碰不到 B站控件，
        暂停 / 播放点不了」。现在父层 `.xa-fs-mv` 仍是 `pointer-events:none`（16:9 之外那圈黑边
        依然算「点屏幕」= 收起 / 呼出控制条），**只把 `.xa-fs-mvbili` 单独放开成 auto** ——
        子元素可以 opt-in，父层 none 不会连坐。别再把它整层关掉。
        同时把压在上面的两层压暗减淡（`.xa-fs.mv-on … .xa-fs-scrim` 与 `.xa-fs-mv.bili::after`，
        以前底部到 .78，B站控制条整条糊在黑里），否则「能点但看不见」。
        `allowfullscreen` 仍然摘掉（`buildFs`）：B站自己的全屏键会把整页顶掉，退出全屏的安全区就没了；
        暂停 / 播放 / 拖进度这些常规控件不受影响。
        另外 `.xa-fs.mv-on .xa-fs-top` 常驻（压过 `.hideui`）—— iframe 吃掉点击以后，
        顶部那条「退出全屏 ×」就是唯一稳定出口，别再跟着 hideui 一起藏。
      - 切歌 / 关全屏都会 `fsMvShow(false)` 暂停并摘掉 `mv-on`；B站 iframe 的 `src` 只在真正显示时赋值，不提前加载。
      - ★ **正文里的 B站嵌入默认不自动播**：四个渲染口输出 `&autoplay=0`（`blog-md.js` / `admin.js` /
        `blog-insert.js` / `functions/blog/[slug].js`），老正文由 `article-media.js` 的 `fixBiliAutoplay()`
        在启动时补参数 —— 以前一篇文章几个 B站 视频，打开页面就「群魔乱舞」全部自动播放。
    - ★ **全屏歌词跟卡片歌词共用一套注音链**：`fsBuildLyr()` 走 `fsLineText()` → `tokensFor()` / `markLine()`
      （以前直接 `textContent`，于是卡片上有振假名、全屏里一个都没有）。全屏 dock 的「振」和卡片歌词头的
      `.xa-furi` 共用 `furiPref()` / `card.__xaFuri` / `card.__xaRuby` 缓存；`applyFuri()` 在全屏开着时会重建全屏那份歌词。
      `hasJaLyric()` 读的是**卡片**的 `.xa-lyr-list`，所以两份 DOM 都得有内容。
      没开注音时全屏歌词保持纯文本（不为每行拆成几十个 `.xa-w`）。
    - ★ **别在歌词层上加 `backdrop-filter`**：整屏模糊 + 滚动歌词在中低端机上直接掉帧。
      现在只用静态渐变压暗（`.xa-fs.lyr .xa-fs-scrim`）；封面底图的 `blur` 也是静态的。
      另外全屏开着时 `tick()` / `timeupdate` **不再重绘被盖住的卡片**（只算 `card.__xaLrcIdx` 喂全屏），
      收起时 `closeFs()` 里调 `cardSync()` 一次补齐 —— 所以「卡片和全屏显示的不是同一句」这类问题，
      要查的就是这两处有没有成对出现。
    - ★ `.xa-fs-sheet` / `.xa-fs-dock` 显式写了 `box-sizing:border-box`：站点没有全局 box-sizing，
      不写的话 `width:min(92vw,520px)` 会被 padding / border 再撑宽（肉眼看不出，但居中和「92vw」就不准了）。
    - ★ **暂停状态下自己跳进度后，卡片那边要手动刷**：点歌词行 / 拖全屏进度条时要调 `cardSync(card, a)`
      （内部就是 `setRatio + paintTimes + syncLrc`）—— 播放中有 `tick()` 顶着，暂停时没有 timeupdate，
      不刷就会出现「卡片还停在第 3 句、全屏已经跳到第 8 句」。
    - 全屏里按上一首 / 下一首 / 列表循环自动下一首时**不关全屏**：`document` 上那个 play 捕获句柄
      发现播的换成了别的卡片就 `fsBindCard()` 重绑，封面走 `.xa-fs-cover img` / `.xa-fs-bg` 的 opacity 淡入淡出。
      只有一首歌时（`cardsOf().length < 2`）切歌 / 循环键收起，`.xa-fs.solo` 让播放键居中。
    - 循环键跟卡片上那排**共用 `REPEAT` + `syncRepeatUI()`**：选择器是 `.xa-card .xa-rpt, .xa-fs-rpt`，
      改的时候别只改一半，否则全屏里点了循环、退回卡片看还是没亮。
    - 卡片被 `read-mode.js` / `article-history.js` 重建后 old card 会失联 → `fsSync()` 检测 `card.isConnected`
      自己收起；所以 `fsSync()` 不能只挂在 rAF 的 `tick()` 里（暂停时就没人调它了），
      play / pause / timeupdate / 封面歌词到位那几个事件里也各补了一处。
    - `fsSync()` 在播放中是**每帧**调用，所有 DOM 写入都先跟缓存比对
      （`FS.title / FS.pct / FS.cur / FS.dur / FS.playing`…）；标题 / 副标题 / 封面元素在 `fsBindCard()` 里
      存进 `FS.dom`，别在 rAF 里反复 `querySelector`。全屏那份歌词只在 `card.__xaLines` 换引用时才重建
      （靠 `FS.lyrRef` 哨兵，注意哨兵初值不能用 `null`，否则「没有带轴歌词」的卡片永远建不出提示行）。
    - `syncLrc()` 现在**先算行号、没变就直接返回**（以前每帧都 `querySelectorAll` 一遍卡片歌词）。
    - 进出全屏锁页滚动靠 `document.documentElement.style.overflow = 'hidden'`（跟灯箱同一套），
      关掉时必须还原成 `''`。


### 坑 4 ★ 上传 / 发布进度浮层只在发帖页有 —— 2026-10-02 已修

现象：文章页发评论、评论区传图 / 画板 / 语音、后台上传图片、后台保存文章、用户主页换头像，
全都没有右下角那个进度浮层。

原因两层：

1. `assets/js/blog-publish.js` 只在 `blog/index.html` 里引了一次；
2. 它开头写着 `if (!isCompose && !isArticle) return;`，后台 / 用户主页直接不初始化。

修法：

- `functions/_middleware.js` 的注入列表里 **第一个** 加 `blog-publish.js`（要早于其它脚本把 `window.fetch` 包起来）；
- `blog-publish.js` 开头加 `window.__pubPanelLoaded` 去重 —— **页面自带的那次引用 + 全站注入会执行两遍**，
  不去重会出两个浮层、`fetch` 被包两层、进度重复计数；
- 守卫放宽成「有 body 就跑」，失败卡片回显仍然只在发帖页；
- `fetch` 包装里补上 `/api/admin`，但 **只认 `action=save|new`**（登录、删评论、封禁、置顶这些点一下就完的不弹）。

### 坑 5 ★ 网易云播放器出不来 —— 2026-10-02 已修

同一个功能有四条链路，以前只有「文章页 `article-media.js`」这一条是全的：

| 链路 | 原来的问题 |
|---|---|
| `blog-md.js` `markdownToHtml`（发帖页 → HTML） | 把 `网易云: xxx` 当普通文字，全指望前端再转一次 |
| `admin.js` `markdownToHtml`（后台 → HTML） | 同上 |
| `blog-md.js` / `admin.js` 的 `htmlToMarkdown` | `<iframe>` 走 `inlineMarkdown()` 返回空串，**整段被丢掉**（富文本切回文本模式就没了） |
| `functions/blog/[slug].js` `mdBlock`（Notion 回退） | 只认 `bili:`，网易云那行原样显示成文字 |

另外两个解析 bug：

- 官方嵌入代码是 `type=0`（歌单 / 专辑 / 电台）但 URL 里没有 `song` / `playlist` 字样时，被当成单曲（type=2）；
- `&` 被转义成 `&amp;` 之后 `[?&]id=` 匹配不上 → 直接放弃。

修法：

- `markdownToHtml` **直接产出成品** `.embed.m163`（内联高度 86px，不依赖前端脚本的执行时机）；
- `htmlToMarkdown` 把 iframe 还原成 `网易云: <type>:<id>` / `bili:` / `iframe:`（不再丢）；
- `[slug].js` 加 `m163Block()` 服务端渲染；
- 四处解析统一成「`type=` 优先 → `song/playlist/...` 关键词 → 默认 2」，并先做 `&amp;` → `&`，
  另外支持路径式链接 `music.163.com/song/186016`。

★ **富文本（wangEditor）会过滤掉 `<iframe>`**，而网易云官方「嵌入代码」正好就是一段 iframe。
所以 `blog-compose.js` / `admin.js` 各加了一个 paste 拦截：剪贴板里出现 `music.163.com` 就在粘贴那一刻
转成「网易云: ID」文本语法，其它内容一律放行。

★ 再改这块时记住：**解析逻辑有四处**（`blog-md.js` / `admin.js` / `functions/blog/[slug].js` / `article-media.js`），
改一处要四处一起改，否则不同入口表现会不一样。

### 坑 6 ★ 手机上（Android Chrome）网易云播放器整块空白 —— 2026-10-02 已修

现象：电脑上正常，**手机上显示不出来**；手机 Chrome 切「电脑版网页」又正常了。

根因（实测响应头，不是猜的）：网易云**按 UA 分流**，而且跳转目标是 **http 明文**：

| 请求地址 | 桌面 UA | 移动 UA |
|---|---|---|
| `https://music.163.com/outchain/player?...` | **200 直出** | 302 → `http://music.163.com/m/outchain/player...` |
| `https://music.163.com/m/outchain/player?...` | 302 → `http://music.163.com/outchain/player...` | **200 直出** |

站点是 https，Chrome 会把「https 页面里的 iframe 重定向到 http」当**混合内容拦掉** → 手机上就是一块空白。
（同域资源劫持、CSP 都不是原因；两个地址返回的播放器 HTML 字节数完全一样，是同一套模板。）

修法：`article-media.js` 加 `m163MobileUA()` + `fixM163Src()`，
**移动 UA 时把 `.embed.m163 iframe` 的 src 从 `/outchain/player` 换成 `/m/outchain/player`**，
并在 `boot()` 里跑一次、再用 MutationObserver 兜住历史预览等动态插入的内容；
换过的 iframe 打 `data-m163-m="1"` 标记，避免重复触发加载。

★ 为什么必须在**运行时**改，而不是发帖时就按 UA 写死：D1 里存的是发布那一刻的 HTML，
在电脑上发布 → 存的就是桌面版地址，手机打开照样挂。所以纠正只能放在客户端。

### 坑 7 ★ markdown 渲染有六个入口，改一处要一起改 —— 2026-10-02

现象：文章正文里的**表格**、评论区里的 `***` 之类会原样显示成源码。
根因不在「文章页」，而在**发布时的那个转换器**：正文存进 D1 的是 **HTML**，
`markdownToHtml` 不认的语法，保存时就已经变成 `<p>| 姓名 | 年龄 |</p>` 了。

| 入口 | 谁在跑 | 什么时候 |
|---|---|---|
| 发帖页 文本模式 → HTML | `assets/js/blog-md.js` `markdownToHtml` | 前台 `/blog` 投稿、编辑 |
| 后台 文本模式 → HTML | `assets/js/admin.js` `markdownToHtml` | 后台写 / 改文章 |
| 富文本 → 文本（反向） | 上面两个文件的 `htmlToMarkdown` | 「富文本 ⇄ 文本」来回切 |
| 文章页评论区 | `assets/js/comments.js` `renderContent` | `/blog/<slug>` 评论 + 楼中楼 |
| 用户主页评论列表 | `assets/js/user.js` `mdText` | `/user` 的「评论」页签 |
| Notion 回退渲染 | `functions/blog/[slug].js` `md` / `mdBlock` / `renderBlocks` | D1 里没正文的老文章 |

这次（2026-10-02）补上的语法，五个客户端渲染器保持一致：

- **表格**：表头行 + `|---|---|` 分隔行；**分隔行列数必须与表头一致**才认
  （否则 `a | b` 后面跟一行 `----` 会把用户想要的分隔线吃掉）。
  `:---` / `:---:` / `---:` 对齐只在正文转换器（`blog-md.js` / `admin.js`）里生效，评论区表格统一左对齐；
  生成的 HTML 用内联样式（格子 `border:1px solid currentColor` + 表头底色 `rgba(59,130,246,.08)`），
  暗色模式自动适配；外层套 `overflow-x:auto` 的 div，手机上横滑。
- **围栏代码块** ` ``` ` → `<pre><code>`（转义 `& < >`）。
- 独占一行的 `***` / `---` / `___` → `<hr>`；`***文字***` → `<strong><em>`。
  ★ 正则**顺序**很关键：三连星必须先于 `**`，否则会产出 `<strong><em>…</strong></em>` 交叉标签。
- 「富文本 → 文本」以前会**整块丢掉** `<table>` / `<pre>` / `<hr>` / `h4~h6`，现在都能还原成 markdown。

★ 已经发出去的文章不会自己变好：D1 里存的是旧 HTML。
后台打开那篇 →（编辑器默认就是文本模式，内容此时被 `htmlToMarkdown` 还原成 markdown）→
直接点保存，`markdownToHtml` 就会把表格重新生成。写新文章则直接生效。

★ 顺带记住：`assets/js/blog-md.js` 和 `assets/js/admin.js` 是**两份副本**（前后台各一份），
改其中一个必须同步另一个，否则「前台发帖」和「后台编辑」表现会不一样（和坑 5 同理）。

### 坑 7·补 ★ 媒体行短语法 + live 编辑不散架 —— 2026-10-17

**短语法**（长写继续兼容，旧文章不用改）：

| 短写 | 旧写法 | 含义 |
|---|---|---|
| `i: URL` | `图: URL` | 图片 |
| `v: URL [标题]` | `视频: URL` | 视频 |
| `a: URL [歌名 - 歌手]` | `音乐: URL` | 音频 |
| `l: 图片URL \| 视频URL` | `live: 图片URL \| 视频URL` | 实况照片 |

自动插入（图库 / 上传 / 实况面板 / 媒体库 / 后台提示）统一输出短写。

★ **MV 标记 `#mv`**（2026-10-30 加）：`v: URL #mv` / `bili: BVxxx #mv` 表示「这个视频当歌曲全屏的 MV」。
三个渲染口（`blog-md.js` / `admin.js` / `functions/blog/[slug].js`）输出 `data-mv="1"`；
反向（`htmlToMarkdown` / `mdNode`）读 `[data-mv]` 还原 ` #mv`。`article-audio.js` 的 `mvOf()` **只认 `[data-mv]`**，
没标记的视频 / B站永远只是正文内容（2026-10-30 用户要求能区分「独立」和「MV」）。
★ 标了 `#mv` 的块**正文里不显示**（它只是 MV 素材）：CSS 隐藏 + B站 iframe 把 `src` 换成 `about:blank`
（原地址存在 `data-mv-src`，进全屏才按 `muted=1` 加载）。细节见第十节「MV 背景」。
发帖区：`blog-insert.js` 顶层「B站」按钮弹窗（粘链接 / 分享文本自动认 BV/av，可勾「作为 MV」），
「插入 → 影片当MV」上传的视频直接写 `v: URL #mv`（`blog-compose.js` 的 `uploadMedia()` 读 `window.__cbiVideoMv`）。
改语法时这些解析口要一起改：`blog-md.js`、`admin.js`（前后台两份 markdown 转换）、
`blog-insert.js`、`blog-ui.js`、`live-inserter.js`、`article-live.js`、`article-video.js`、
`article-audio.js`、`comments.js`、`functions/api/blog.js`、`functions/api/media.js`、
`functions/api/repair.js`、`functions/blog/[slug].js`。

**★ live 行不许转成 `<figure>`**：wangEditor 会把 figure 拆成
「`i:` + `v:` + LIVE + 悬停播放实况」，保存后结构就散了（2026-10-17 用户截图反馈）。

- `markdownToHtml`（前后台两份）：live 行永远输出 `<p>l: 图片 | 视频</p>`，交给 `article-live.js`；
- `htmlToMarkdown`：`figure.lp`（或同时含 img + video 的实况容器）折回一行 `l:`，
  `.lp-tag` / `.lp-hint` 装饰文字直接丢掉；已经被拆平的「`i:` + `v:` + LIVE/悬停提示」也会重新拼回一行；
- `blog-compose.js` 的 `loadEdit()` 在载入编辑器前先跑 `foldLiveHtml()`（完整的 `figure.lp`、
  以及已经被拆平的「img 块 + video 块 + LIVE/提示块」都会折回一行），不会再进 wangEditor。

### 坑 8 ★ 两处「数量上限」（图库文件数 / 文章列表条数）—— 2026-10-02 已消除

这两个上限都是**第三方接口的默认行为**，不是站点自己写的限制：

| 现象 | 根因 | 现在的做法 |
|---|---|---|
| 图库文件数撑不到 1000 | `functions/api/media.js` 用 GitHub `contents/` 接口，官方文档：**"This API has an upper limit of 1,000 files for a directory"**，超了**不报错、静默漏文件**（图库莫名少东西，极难排查） | 改 `git/trees/main?recursive=1`，一次拿整棵树的 blob（官方上限约 10 万个条目），顺带支持以后按年月分子目录；响应多了 `branch` / `truncated`（`truncated=true` = 列表不全） |
| 第 101 篇文章在列表里看不到 | Notion 查询**单次最多返回 100 条**，而 `blog.js` / `stats.js` / `admin.js`（列表 + 备份）/ `user.js` 都只查一次（写了 `page_size:100` 却没配 `has_more` 翻页） | 全部改成 `do { … } while (cursor)` 翻页拉全，和评论数统计早就在用的写法一致 |

★ 容易踩回来的几条：

- 文章**详情页从来不受影响**（按 slug `page_size:1` 精确查），所以症状只是「列表里少一篇」，不要往别处排。
- `assets/js/blog-list.js` 的 `PAGE_SIZE = 10` 只是**每页显示 10 条**，不是总量上限，别再当成上限排查。
- 翻页拉全的代价：文章**上千篇**时 `/api/blog` 要连打十几次 Notion（限 3 req/s）。真到那个量级再考虑 KV 缓存或服务端分页
  （服务端分页要连前端的标签 / 关键词过滤一起动，目前过滤是本地 `getFiltered()`，能不动就不动）。
- `functions/api/user.js` 的 D1 兜底分支仍有 `LIMIT 60`（作者主页最多 60 篇）—— 那是 **D1 分支**的老限制，不是 Notion 的 100，这次没动。
- 前端图库 `assets/js/blog-ui.js` 仍是**一次性 `innerHTML` 全部格子**（视频格子还会取首帧）。237 个文件毫无压力；
  涨到四位数时先加「先渲染 200 个 + 滚动加载更多」，不必再改接口。
- ★ 别把这两件事混进来：`/api/upload` 的**单文件 8MB**（前后端同值，产品限制）、
  jsDelivr 的**单文件 20MB / 仓库 150MB**（官方 README：`Packages larger than 150 MB or single files larger than 20 MB (in the case of GitHub) are not supported by default`）。
  仓库体积现在已约 190MB（文件内容 213MB / 237 个），随时可能被 jsDelivr 拒服新文件 —— 要扩容得先清旧文件或换源。

### 坑 9 ★ 图库里音频「自带封面 / 信息」显示不出来 —— 2026-10-02 已修

现象：媒体库里有些 mp3 明明带着封面、歌名、歌手（ID3v2 的 `APIC` / `TIT2` / `TPE1`），
但图库里永远只有「一个音符图标 + MP3」三个字。

根因**不是解析器不行，而是它压根没被加载**：

- 解析器原先长在 `assets/js/article-audio.js` 里，而那个文件开头是
  `var ARTICLE = document.querySelector('.article'); if (!ARTICLE) return;`；
- 图库在发帖页 / 后台，**页面上没有 `.article`** → 整个文件立刻 return，解析器根本不存在；
- `_middleware.js` 虽然全站注入了它，「注入了」不等于「执行到了那一行」。

修法：

- 解析器抽成 **`assets/js/audio-tag.js`**（对外 `window.__xaTag.read(url)`），
  `article-audio.js` 改成调它（文章页行为不变，仍走「内嵌 tag → 同名文件 → /api/audio-meta」三层）；
  `_middleware.js` 里把 `audio-tag.js` 排在 `article-audio.js` **之前**注入；
- `blog-ui.js` 的音频格子：封面 `<img class="gm-art">` + 底部「标题 / 歌手」条（`.gm-info`）；
  解析不出东西的（评论语音 webm、无 tag 的老 mp3）**保持原来的图标样子**，不硬塞一条空信息条。

★ 三条别改回去的约定：

1. **解析器只有一份**（`audio-tag.js`）。图库和文章页共用同一套，改一处两边都对；
   再抄一份到别处，就会出现「文章页能显示、图库不能」这种一半好一半坏的状态。
2. **抓取策略是「16 字节探针 → 按需取」，不是「一律拉前 512KB」**：
   `Range: bytes=0-15` 判容器格式，ID3v2 直接读头部声明的 tag 长度再精确取那一段；
   裸 MPEG / WAV / webm 只花 16 字节。实测仓库里 13 个音频合计 **0.68MB**
   （旧做法 13 × 512KB ≈ 6.6MB），无 tag 的文件一个字节都不浪费。
   例：`muqk4fi3_8yiw_以心电信---ORANGE-RANGE.mp3` 取 400KB → 标题「以心電信」/ 歌手「ORANGE RANGE」/ 封面 ✓。
3. **图库是懒加载**（IntersectionObserver + 并发 3 + `AUD` 缓存）。
   搜索框每敲一个字都会 `render()` 重建整个 grid —— 没有这层缓存就会把同样的文件反复重拉；
   `AUD` 同时也是搜索的命中范围（可以直接搜歌名 / 歌手）。

★ 还没接的一层：`/api/audio-meta`（iTunes / Deezer 兜底封面）。图库目前只用
「文件内嵌 tag，解析不出就显示图标」—— 那个接口单 IP 每分钟 40 次限流，而图库一屏可能有十几个音频；
要接的话必须**只对可见格子**发起、并带上限。

### 坑 10 ★ 后台一批「点了没反应」的功能 —— 2026-10-02 已修

根因是同一个：**后台写 D1，前台读的却是 Notion（或者压根没人读）**。

| 功能 | 以前（坏的） | 现在 |
|---|---|---|
| 文章置顶 | 只写 D1 `articles.top` | 改为 PATCH Notion `Pin`（前台按它排序），D1 同步一份给后台小标用 |
| 评论置顶 | 只写 D1 `comments.pinned` | `comment.js` GET 输出 `pinned`；`comments.js` 置顶优先排序 + 橙色「置顶」小标 |
| 编辑器「简介 / 封面 / 标签」 | 只进 D1 `articles.meta` | 保存时写回 Notion 的 `Desc` / `Cover` / `Tags`（前台卡片、详情页读的就是它） |
| 编辑器「开放评论区」 | 没有任何消费者（关了照样能评论） | `comment.js` GET 带 `allowComments`、POST 直接拒绝；`comments.js` 收起输入框 |
| 数据统计 | Notion 只查前 100 条；评论数取 Notion 备份库 | Notion 翻页拉全；评论数与排行改查 D1 `comments` |
| 备份导出 | 只有 Notion 那两份 | 追加 D1 的 `users` / `comments` / `stats_daily` / `visits`（最多 2 万条） |
| 编辑历史 | 只列 rev + 标题，点不开也回不去 | `&rev=` 返回该版正文 →「查看 / 放回编辑器」；前台发帖写的数组版本也列出来 |
| 用户经验值 | `auto` 模式下填的数字被后端静默丢弃 | `auto` 不再提交 exp（输入框置灰并提示）；保存时按评论数重算 `count` |
| 站点设置 | 只有首页读，且统计代码用 `innerHTML` 拼（`<script>` 不执行） | 新增 `assets/js/site-meta.js` 全站落地，统计代码改用 `createContextualFragment` |

★ 三条别改回去：

1. **`articles` 的写入一律用 UPSERT**（`INSERT … ON CONFLICT(slug) DO UPDATE SET …`），
   不要写回 `INSERT OR REPLACE` —— REPLACE 是「先删后插」，会把 `created_at` 刷成当前时间、
   把列清单里没写的 `views` 重置成 0。
2. **统计代码必须走 `Range.createContextualFragment`**：`innerHTML` 解析出来的 `<script>`
   是「已启动」状态，之后就算 append 进文档也永远不执行。
3. **`site-meta.js` 只补缺、不覆盖**：admin.html 的 `noindex` 和各页自己的 title 靠这条才不会被站点设置冲掉。

★ 顺带修掉的：`admin.js` 里没人调用的死接口 `action=setexp` 已删（评论区作者自助改经验走的是
`comment.js` 的同名 action，那个还在）；后台文章列表加了每页 50 篇的分页；`/api/site` 的缓存从
300 秒降到 60 秒（否则改完站点设置要等 5 分钟才生效，很像「设置了没用」）。

★ 后台「删除文章」= Notion 页面**归档**（可在 Notion 回收站恢复）+ 清 D1 正文行 + 清 KV
（正文 / `rev:` / `hist:` 单条与数组 / `trans:`）；该文**评论保留**（要一起删去评论管理里操作）。

### 坑 11 ★ 视频卡片（`article-video.js`）—— 2026-10-02 新增

音频卡片那套容器（毛玻璃壳 + 取色 + 自研控件）在视频上重做了一份，**同一个视觉语言、互不干扰**。
踩过 / 容易踩的几条：

1. **别碰实况照片**：`article-live.js` 造的 `<figure class="lp">` 里那个 `<video class="lp-vid">`
   是动态照片的马达，不是普通视频。`isLive()` 这条判断必须留着（`article-live.js` 排在
   `article-video.js` **之后**执行，它的视频是后插进来的，只靠 `scan()` 的时机躲不掉，
   必须靠 `MutationObserver` + `isLive()` 兜住）。
2. **暂停时必须摘掉 `.playing`**：壳上的「正在播」状态全靠这一个类（暂停图标 / 大播放键 / 封面显隐 /
   控制条自动收起都看它）。只在 `play` 里加、不在 `pause` 里摘，就会出现「暂停了还显示暂停图标」
   —— 这个 bug 第一次跑测试就抓到了，别再删。
3. **进视口之前不许拉文件**：`preload="none"`，`IntersectionObserver`（400px 提前量）到了才换成
   `metadata`。首帧封面 / 取色 / 体积一律挂在 `onVisible()` 里，别挪回 `initCard()`。
   ★ 首帧要用**带 `crossOrigin` 的探针 video** 画（jsDelivr 会给 CORS 头），没有 CORS 的来源探针会直接
   加载失败 → 退回「让 `<video>` 自己显示首帧」。探针取到的色写进卡片上的 `--xv-tint`。
   ★ 同理，块里的 `var POSTER / WAIT / LENS / SEE` 必须在 `boot()` **之前**执行到（`boot()` 在文件末尾
   同步跑），把它们挪到末尾就会出现「一进视口 `Cannot read properties of undefined`」。
4. **原生 `controls` 一定摘掉**（连内联 `style` / `width` / `height` 一起清），否则会和自研控制条叠成两排。
5. **分层靠 z-index，不靠 DOM 顺序**：舞台里 DOM 顺序是「封面 → 大播放键 → 加载环 → 提示 → **video（最后 append）**」，
   所以 `.xv-video{z-index:1}`、封面 z2、大播放键 z3、加载环 z4、提示 z5；
   封面还得 `pointer-events:none`，不然点不到播放键。
6. **卡片状态类由 JS 全权负责**：`playing` / `ended` / `started`（播过一帧）/ `loading`（缓冲）/
   `dragging` / `error` / `muted` / `fs` / `hide-ui` / `has-poster`。被 `read-mode.js` 重写
   `innerHTML` 之后类名会跟着快照一起回来，所以 `initCard()` 里要跑一次 `stateSync()` 按**元素真实状态**纠正。
7. **一次只播一个**：视频起播时把别的 `<video>` 和 `.xa-card audio` 一起按住（反向没有 ——
   音频脚本不动视频，别去改它）。
8. 进度条拖动沿用音频那套：拖动中以 `dragRatio` 提交，**不要回头读 `style.width`**；
   音量条拖动时给 `.xv-vol` 加 `on-drag`，免得指针稍微偏出去滑条就塌回 0 宽（音量会被算成 0）。

### 坑 12 ★ 播放器的「B 站手感」+ 弹幕（`article-danmaku.js`）—— 2026-10-02 新增

**一、控制条显隐**
- **非全屏控制条常驻**，只有**全屏**才自动隐藏（`hide-ui` 的规则写成 `.xv-card:fullscreen.playing.hide-ui .xv-bar`，
  非全屏时控制条在视频**下面**，收起来只会留一条空白）。
- 全屏隐藏时间约 2.6 秒无 `pointermove`；隐藏时控制条、**顶部标题栏**（`.xv-fsbar`）、鼠标指针一起收走。
- ★ **`uiShow()` 里绝对不要用「焦点在卡片里」当不收的条件**：点过「全屏」按钮后焦点会一直留在那个按钮上，
  一旦这么写，全屏里的控制条就**永远**收不掉（这个 bug 被用户当场发现）。
  键盘用户改用 `card.__xvKb` 标志（keydown 置 true、pointerdown 清掉）。
- 全屏里**双击 = 播放/暂停**，非全屏双击才是进全屏；手机双击左右两侧仍是 ±10 秒。

**二、菜单/面板的过渡**
- 倍速菜单（`.xv-menu`）、弹幕设置面板（`.xd-set`）、发送条（`.xd-input`）**都不能靠 `display:none` 开关** ——
  那是瞬间消失、关闭时没有任何动画。统一用 `opacity + visibility + transform` 过渡（`visibility` 也要写进 transition）；
  内容高度会变的（`.xd-set`）再把 `max-height / margin / padding` 一起过渡，否则展开时输入行会「跳」一下。
- ★ **点击选项后不要重建面板 DOM**（不要 `set.innerHTML = setHtml()`）——
  重建会把正在跑的过渡打断，表现就是「有的地方动画缺失」。要改选中态就原地 `classList.toggle('on', ...)`（见 `paintSet()`）。
- 弹幕设置面板放在输入行**上面**（`wrap.appendChild(set)` 在 `row` 之前）：发送条是贴底边的，这样展开时输入行不会位移。
- 进全屏时顶部标题栏是**淡入**（`animation:xvFsIn`），★ 千万别给它加 `both/forwards` 填充 ——
  动画的填充值会盖住 `.hide-ui` 的 `opacity:0`，控制条就再也收不掉了。

**二·补、观感：平 + 低饱和（明确被否过的一套）**
- **不要拟物风**：图标不许用「渐变 + 内高光」（`linear-gradient(160deg,…)` + `inset 0 0 0 1px rgba(255,255,255,…)`）
  —— 那是十年前的塑料质感，用户明确否掉。现在是平的浅底 + 1px 描边 + 灰色图标（`.xv-badge`）。
- `backdrop-filter` 别写 `saturate(150%)`：那等于把背后的颜色**调艳**，跟低饱和相反（现在是 108%）。
- 首帧取色 `tintOf()` 会**先往灰度拉 45% 再提亮**，tint 的用量也压到 `.2 / .06`（暗色 `.09 / .025`）；外壳不加投影。

**二·再补、手机控制条 = 两排**
- 一排挤不下（B 站手机版也是两排）。做法：`@media(max-width:520px)` 里 `.xv-bar{flex-wrap:wrap}` +
  一个满宽占位块 `.xv-brk{flex:0 0 100%}`（桌面 `display:none`）强制换行，再用 `order` 排位：
  第一排 `时间(1) 进度条(2)`，第二排 `播放(4) 音量(5) 倍速(6) 发弹幕(7) 弹(8) 全屏(10)`（画中画 9 直接隐藏）。
  ★ 占位块**必须写 `flex:0 0 100%`** —— 只给 `order` 不给宽度的话它是个 0 宽元素，换行不会发生（踩过）。
  ★ 弹幕那两个按钮的 order 写在本文件，`.xd-write/.xd-btn` 的尺寸写在 `article-danmaku.js` 的手机区块里，改排位要对齐。
  ★ **第二排必须两端对齐**：左「播放 / 音量 / 倍速」靠左、右「弹 / 全屏」贴右，中间用「发弹幕」胶囊撑满
  （`.xd-write{flex:1 1 auto;justify-content:center}`，高度调到跟按钮齐平 28px），`.xv-fs{margin-left:auto}` 兜底
  （页面没有 slug、弹幕脚本没上时，全屏按钮也能顶到右边）。
  别让第二排所有按钮都 `flex:0 0 auto` —— 那样会全挤在左边、右边空一大片（用户当场指出来过）。

**二·三补、发送条 = 悬浮胶囊 + 让开控制条（`--xv-barh`）—— 2026-10-02 用户反馈后改的**
- ★ **发送条不要再铺整条的黑色渐变**（原来是 `linear-gradient(to top,rgba(0,0,0,.72),…)`）：
  那会把画面底部压成一整块黑蒙版，用户原话「好 low」。现在整行是**一颗悬浮毛玻璃胶囊** ——
  `.xd-row` 自己给半透底 + `backdrop-filter` + 1px 描边 + 圆角 999px，
  输入框 `.xd-in`**不画底、不画边框**，聚焦时亮的是胶囊（`.xd-row:focus-within`）。
  胶囊以外一点都不遮 → 画面 / 控制条都不受影响。
- ★ **全屏时发送条必须让开控制条，而且不许写死偏移**：控制条是浮在画面上的，
  所以 `.xv-card:fullscreen .xd-input{bottom:calc(var(--xv-barh,74px) + 12px)}`。
  `--xv-barh` 由 `article-video.js` 的 **`measureBar()`** 实测写进卡片：**全屏记 `.xv-bar` 的 `offsetHeight`，
  非全屏记 0**（那时控制条在视频下面、不占画面）。调用点两处：`syncFs()`（进出全屏；顺手再 rAF 补量一帧）
  和 `window.resize`（520px 断点会让控制条在「一排 / 两排」之间切）。
  ★ 以前写死 `bottom:74px`，而手机全屏控制条是**两排**（≈114px）→ 发送条正好压在「时间 / 进度」那一排上（用户截图指出）。
  提示气泡 `.xd-tip` 同理走 `bottom:calc(var(--xv-barh,0px) + 96px + var(--xd-kb,0px))`，别再给全屏另写一个死值。
  ★ 96px = 发送条顶边（全屏：12px 让位 + 14 + 42 + 14 = 82）再留 14px 呼吸；
  以前是 72px（对应旧胶囊 40px 高），胶囊长高后会被压住一截。
- **输入条 = B 站网页版那种小圆角工具条（2026-10-17 用户两次反馈「不专业 / 不协调」后重做的）**：
  `.xd-row` **圆角 10px，不是 999px 大胶囊**；控件 30px + 上下各 5px + 1px 描边 ≈ **42px**
  （手机控件 32px + 上下 4px，同为 42px）。外层 `.xd-input` 桌面 `padding:14px 16px`、手机 `padding:12px 10px`。
  ★ **「发送」是无底文字按钮**（`#a3b8ca` 低饱和钢蓝、13px、字重 500，hover 才浮 `rgba(163,184,202,.14)`）：
  别再改回白底胶囊或白底圆形图标键 —— 用户原话「太壮」「不协调」，B 站网页版就是蓝色「发送」两个字。
  `aria-label="发送弹幕"` / `title="发送（回车）"` 保留。
  ★ **齿轮 / 关闭**：30px、圆角 8px、透明底 + `.58` 灰图标，hover / 展开设置（`.on`）才浮淡底（展开时用钢蓝 `.16`）。
  ★ **设置面板是右侧浮层，不是和输入条同宽的第二块**：`width:min(320px,100%)` + `margin-left:auto`（手机 `width:100%`）、
  圆角 10px、`background:rgba(24,25,28,.94)`（比输入条实，保证文字可读）、与输入条间距 8px。
  面板内 `pill` 选中态用 `rgba(163,184,202,.2)` + 浅蓝字（**不要纯白底**），色点 18px、选中为「深色间隔 + 白细环」。
  输入条底色 `rgba(23,24,27,.72)`、`saturate(100%)`、极轻投影 —— 整体只用中性灰白 + 这一支钢蓝，别再加第二个强调色。
  输入框固定 `.xd-in:focus,:focus-visible{outline:none}`，免得浏览器补一圈蓝色焦点环（跟工具条描边形成「双框」）。
- 手机端尺寸在 `article-danmaku.js` 的 `@media(max-width:520px)` 里同步（`.xd-row{gap:2px;padding:4px 4px 4px 12px}`），
  改动时两处必须一起看，否则桌面和手机会出现两种高度。

**二·四补、手机全屏里输入法挡住输入框（`--xd-kb`）—— 2026-10-02 用户反馈后改的**
- ★ 现象：全屏里点发送条，输入法一弹起来就把输入框整个盖住，看不见自己在打什么。
  **根因**：全屏元素铺满整屏，而发送条是 `position:absolute;bottom:(--xv-barh + 10px)` ——
  键盘是**浮在画面上**的（默认 `interactive-widget:resizes-visual`，布局视口不变矮），
  所以发送条还钉在屏幕最底下，正好在键盘后面。
- **解法**：`article-danmaku.js` 里的 `syncKb()` 用 `visualViewport` 实测「屏幕底部被挡住的高度」，
  写进卡片上的 **`--xd-kb`**；CSS 里 `bottom` 加上它即可升到键盘上方。
  只在**全屏**里算（非全屏时页面能滚，浏览器会把聚焦的输入框滚进视野）。
  ★ 量法用**舞台矩形**和视觉视口比：`kb = stageRect.bottom - (vv.offsetTop + vv.height)`。
  别用 `window.innerHeight` 减 —— 布局视口真跟着键盘变矮（resizes-content）时，
  这个写法算出来正好是 0（不重复让位），innerHeight 那种写法会算错。
  ★ `kb < 24` 视为 0（量出来的零头、桌面全屏）；再用 `cap = 舞台高 - 发送条高 - 8` 夹住，别把发送条顶出舞台。
- ★ 键盘开着时（卡片带 **`.xd-kb`** 类）发送条**不再叠加 `--xv-barh`**（`.xv-card:fullscreen.xd-kb .xd-input`）：
  控制条这时已经压在键盘底下，再给它让位会把发送条顶到画面中间。
- 调用点：`openInput()` / `closeInput()` / 输入框 `blur`（走 `syncKbSoon()`：键盘是动画弹出的，
  0 / 100 / 280 / 560 / 900ms 各量一次）、`window.resize`、`orientationchange`、
  `visualViewport` 的 `resize` / `scroll`（rAF 合并）、进 / 出全屏。
  提示气泡 `.xd-tip` 也加了 `--xd-kb`，否则「弹幕已发送」同样藏在键盘后面。
- 触屏上 `openInput()` 的 `input.focus()` **不要**再传 `preventScroll:true`（那会阻止浏览器把输入框滚进视野）；
  桌面保持 `preventScroll`，免得点一下「发弹幕」页面就跳。输入框还加了 `enterkeyhint="send"`。

**二·五补、弹幕设置面板「位置不对」（`.xd-set` 是行内盒）—— 2026-10-02 用户反馈后改的**
- ★ 面板是 `document.createElement('span')` 造的，CSS 里**必须显式写 `display:block`**：
  不写就是行内盒 —— `max-height` / `overflow` / `transform` 全都**不生效**，背景和边框还会被
  「行内盒被块级子元素切开」拆成几段，表现就是「元素位置怪怪的、展开动画缺一截」（用户原话「说不清楚」）。
  同文件的 `.xd-layer` / `.xd-tip` / `.xd-input` 都是 `position:absolute`（absolute 会顺带块化）才没这个问题，
  别照抄它们省掉 `display`。
- 行标签列 `.xd-srow em` 一律**固定宽度**（桌面 42px / 手机 38px）：以前手机上写的是 `width:auto`，
  「颜色」2 个字、「透明度」3 个字 → 同一块面板里各行选项的起点差一个字的宽度，看着就是歪的。
- 手机端顺手收紧：`gap/padding` 变小、`.xd-dot` 18px、`.xd-pill` 26px，让最挤的「9 个颜色点」那行
  在 320px 小屏上也不换行；`.xd-set.on{max-height:300px}`（内容实际 ≈180px，留足余量不会切掉）。
  输入框字号在手机上给到 **16px**（看得清，也躲开 iOS「聚焦 <16px 输入框就放大整页」）。
- 「弹幕数」那行的数字走 `.xd-count{margin-left:auto}` 贴右，当统计脚注用。

**三、弹幕**
- **位置 = f(当前时间)**，不是自己累计的动画：`x = 舞台宽 − (当前时间 − t) × px/秒`。
  这样暂停自动停住、拖进度自动对齐、切回标签页也不会「整屏弹幕飞出去」。
- ★ **`resync()` 必须两种寿命都补**：滚动 9 秒、顶部/底部 5 秒。
  只补滚动的话，「切回标签页」或一次 >2.5 秒的跳转会让顶部/底部弹幕凭空消失（已修）。
- 弹幕层 `z-index:3` 排在 `video(1)` 之上、大播放键(4)/加载环(5)/提示(6) 之下，且 `pointer-events:none`；
  发送条 `.xd-input` 是 z-index 8。用户发的弹幕带 `me` 类（多一圈白色外发光）。
- ★ **输入框不许把键盘事件冒泡给播放器**：卡片上的播放器快捷键（空格 / ←→ / m / f）必须排除
  `INPUT/TEXTAREA/isContentEditable` 和 `.xd-input`，否则在弹幕框里打空格会把视频播停；
  舞台的单击（播放/暂停）判定里也要排除 `.xd-input`，不然点输入框会误触播放。
- 弹幕数据：`GET /api/danmaku?slug=`（前端按 slug 取），`POST` 发一条，**允许匿名**（带 `blog_nick`），
  限流 3 秒 1 条 / 每分钟 12 条（KV `dmrl:`）。表由后端懒建；`ready:false` 时前端发送会提示「弹幕服务还没准备好」而不是静默失败。
- ★ **一篇多视频必须分池**（2026-11-07 改）：文章 slug 取自 `#comments-root[data-slug]`，但同一篇文章里
  **第 1 个视频沿用文章 slug**（老弹幕一条不丢、单视频文章行为完全不变），**第 2 个起**用
  `文章 slug + '#v-' + hash(视频地址)`（`dmSlugOf()`）—— 以前所有卡片共用一个**全局** `LIST`，
  于是同一篇帖子内几个视频的弹幕完全一样。前端缓存现在也按 slug 分池（`POOLS` / `poolOf()`），
  别再改回全局 `LIST / LOADING / READY`；`st.slug` 只在 `init()` 里算一次，读和发都用它。
  视频地址优先读卡片上的 `__xvSrc`（`article-video.js` 写的），卡片被 `read-mode` 重建过就退回 `src` / `<source>`；
  连地址都拿不到时退回序号 `#v-i<n>`。代价：多视频文章删到只剩一个视频时，那个视频会改用文章级 slug 池
  （老文章里文章级的弹幕本来就是几个视频混着的，不做迁移）。`#stk-` 那套图片弹幕不受影响（前缀不同）。
- 设置项（颜色 / 类型 / 速度 / 透明度）与开关存在 `localStorage['xv-dm-set']` / `['xv-dm']`，
  改完要 `measure()` 重算字号与划过时长。
- 弹幕脚本只认**第一个 `.article`**（`ROOT.querySelectorAll('.xv-card')`），
  历史版本预览 / 其它页面的视频不会被挂上弹幕。

### 坑 13 ★ 敏感词门禁 / 私信 / 主页背景图 —— 2026-10-02 新增

**一、共享模块的位置**
- `src/moderation.js` 是**唯一**一份敏感词 / 通报实现，`blog.js`、`comment.js`、`message.js` 三处 import 它。
  ★ 它必须待在 `functions/` **目录之外**：放进 `functions/api/` 会变成一条真路由
  （`/api/moderation` 那条是**故意**建的查看口，另一回事）；靠「下划线开头会被 Pages 忽略」这种
  没写进官方文档的约定也不保险。官方 module support 文档给的就是 `import … from "../src/…"` 这种跨目录写法。
- `scan()` 的词库有 **60 秒 isolate 缓存**：刚保存完自定义词库最多 60 秒生效；
  同一 isolate 内第二次调用**不会**再读存储 —— 自测时别把这个当成「没保存成功」。
  ★ 2026-11-09 起自定义词库读的是 D1 表 `modwords`（KV `mod:words` 只在 D1 不可用时兜底），
  见「坑 21」。
- `POST ?action=savewords` 存完后会调 `clearWordCache()`：**当前实例立即生效**，其它实例仍等最多 60 秒。
  传空数组保存 = 只清掉自定义部分，内置 `BUILTIN` 永远在、清不掉。
  白名单（`allow`）只对「该词本身命中」时生效，不做整段文本的短路。

**二、门禁的时序不能改**
- 第一次请求（不带 `ack=1`）命中 → **只返回** `needAck`，**不写 modlog、不发通报**；
  用户点「仍要发布」后带 `ack=1` 重发，才 `report()`。
  ★ 反过来写（第一次就通报）会让「用户看到提醒后取消」也发一封邮件给站长。
  自测已覆盖：不带 ack 的请求跑完，`modlog` 仍是 0 行。
- 前端 `window.modWarn()` 只能在**用户交互之后**调用。`moderation.js` 由 `_middleware.js` 注入
  （在 `</body>` 前，比页面自己的脚本**晚**执行），页面脚本顶层同步调用它会拿到 `undefined`。
- `blog-publish.js` 的进度浮层认 `/api/blog`、`/api/comment` 的 POST —— 带 ack 的重发会再显示一次进度，
  这是预期行为，不要去「去重」。

**三、私信**
- `messages.read_at`：**已读 = 时间戳，未读 = 0**；老行可能是 NULL，
  所以查询一律写 `(read_at IS NULL OR read_at = 0)`，只写 `read_at = 0` 会漏。
- 私信**必须登录**（`/api/message` 没 session 直接 401 + `login:false`）；
  前端 `account.js` 也只对已登录用户查未读，游客不会每页多打一个 401。
- 会话列表是 `SELECT … LIMIT 800` 之后在 JS 里按对手分组（不写 GROUP BY 那种复杂 SQL），
  对方昵称 / 头像再补一次 `users`；库里没有行就退回消息里存着的 `from_nick` / `to_nick`。
- ★ **红点（未读私信）2026-10-16 修过一次，改之前先看**：`account.js` 的 `.acc-dot` 只认
  「`Number(count) > 0`」，并且 **count 为 0 时要主动熄掉**（以前只在有未读时 `add('on')`、
  没有任何清除路径 → 「读完私信、回到帖子页红点还挂着」）。另外监听 `pageshow(e.persisted)`
  （从 `/messages` 返回命中 bfcache 时脚本不重跑），私信页 `messages.js` 的 `loadThreads()`
  未读总数一变就调 `window.accSyncUnread()`。★ 前端判定（`threads` 里的 `unread`）必须跟
  `?action=unread` 那条 SQL **同口径**（`read_at IS NULL OR read_at = 0`）：写 `!m.read_at`
  这种真值判断，read_at 存成 `'0'` / 空串时两边结论相反，会出现「红点亮着、会话列表里却
  没有未读角标」，用户根本不知道点哪个会话才能把红点清掉。
- ★ **红点清不掉时的出口**：`POST /api/message {action:'readall'}` 按 `to_uid` 一把标已读
  （私信页头部「全部已读」按钮）。**为什么会需要它**：红点走 `messages` 全表计数，而会话列表
  `threads` 是按对手分组的 —— `from_uid` 为空的孤儿行会被 `if (!other) return;` 跳过、
  消息超 800 条时老会话又在 `LIMIT 800` 之外，这两种未读在界面上**没有任何入口**可点开标已读，
  红点就永远亮着。哪天顺手修根因，就从这两个地方下手。
- `messages.html` 用 `/messages`（Pages 自动把 `x.html` 映射到 `/x`）打开，`?with=<uid>` 直接进某个会话；
  入口有两个：右上角账户菜单「我的私信」（带未读红点）和用户主页资料卡的「私信」按钮。
- ★ **2026-11-09 撤回 / 清空 / 导出（改之前先看）**：
  · 撤回时限 **2 分钟**，前后端各有一份常量（`RECALL_MS`），改一边必须改另一边；
    后端只认 `from_uid = 我`，收件人撤回不了别人发的消息。撤回把 `content` 清空、写 `recalled_at`，
    **不是物理删除** —— 前端渲染成「你 / 对方撤回了一条消息」占位。
  · `clear` 只影响自己：发出去的置 `from_hidden=1`、收到的置 `to_hidden=1`，对方记录不动。
    所有查询都必须用 `COALESCE(from_hidden,0)` / `COALESCE(to_hidden,0)`（老行是 NULL，写 `=0` 会漏）。
  · 会话列表判断「最新一条」用 `hasLast`，**不能再用 `if (!t.last)`** —— 撤回消息的正文是空串，
    会被误判成「还没取到」，预览就退回到更早一条。
  · 撤回的消息不计未读：`?action=unread` 与 `threads` 里的统计都要带 `COALESCE(recalled_at,0)=0`，口径必须一致。
  · 导出走 `?action=export`（`with` 可省），只返回自己可见的行；前端生成带 BOM 的 `.txt`。
    单次上限 `EXPORT_MAX = 5000`，按 `created_at DESC` 取**最近** 5000 条、再翻回正序，超了在响应里带 `truncated:true`。
  · 富消息解析集中在 `assets/js/messages.js` 的 `contentHtml()` / `previewOf()` / `msgKind()`，
    新增类型只改这三处 + CSS，别在渲染循环里另写正则。
  · 语音 / 定位要用浏览器权限：`_headers` 里的 `Permissions-Policy` 必须是
    `microphone=(self)` 与 **`geolocation=(self)`**（以前 geolocation 是 `()`，位置消息会永远失败）。
  · 文件消息走 `/api/upload`，登录用户的白名单在 `functions/api/upload.js` 的 `USER_ALLOW`：
    2026-11-09 补了 `doc/docx/ppt/pptx/zip/rar/7z`；**仍然不放行 html / svg / exe**，别为了发文件把这条拆掉。
- ★ **iMessage 化（2026-10-02）之后的几条约定，改之前先看**：
  · 气泡尾巴是「同色方块 + 背景色切刀」两块伪元素拼出来的：`.msg-row.g-last.* .msg-b::after` 用的颜色是
    `--msg-bg`，**它必须等于聊天区 `#msg-list` 的实际背景** —— 只改聊天区背景不改这个变量，尾巴旁边会露出色斑。
    尾巴只长在 `g-last`（连发的最后一条）上，这是 iMessage 的行为，别「顺手」让每条都长。
  · 分组（`g-cont`：同一个人、5 分钟内）与时间条（`needSep`：跨天或隔 15 分钟以上）只在
    `renderMessages()` 里算一次；发送成功后也是 `LIST.push()` 再整体重渲染，**别在别处另拼气泡 HTML**，
    否则尾巴 / 分组会出现两套逻辑。
  · `renderMessages()` 是整体替换 innerHTML，靠「渲染前记 `scrollTop`、渲染后还原」保住滚动位置：
    原来贴底的继续贴底，正在上翻的不会被新消息顶走（这时右下角浮出「回到最新」）。
  · **气泡旁边不放头像**（1v1 的 iMessage 就是这样，对方头像在顶部导航栏）。这不只是审美：
    尾巴的「切刀」方块要伸到气泡外侧 20px，而头像离气泡只有 8px —— 放头像就会被盖出一块色斑
    （深色下是黑块，2026-10-02 踩过）。要加回头像，先把尾巴改小或把间隙放大到 24px 以上。
  · 入场动画分三档，在 `renderMessages(list, mode)` 的 `mode` 里选：
    `'first'`（第一次进这个会话）只有最后 8 条错开淡入；`'swap'`（点列表切到看过的会话，
    由 `SWAP_NEXT` 标志触发）整块右移淡入；`'update'`（轮询 / 自己发送）只给不在 `SEEN` 里的新 id
    播弹簧弹出。★ 轮询千万别用 `'swap'` —— 每 12 秒整块动一下非常吵。
  · ★ **动画 class 用完必须摘掉**（`.msg-wrap.enter` / `#msg-list.swap` / `.msg-th.in`）：
    动画带 `fill-mode:both`，留着会一直用最终帧的 `transform` 压掉后面的东西 ——
    `enter` 留在 `.msg-main` 上会吃掉手机端推入转场的 `transform`（两个面板叠着显示），
    `.in` 留在列表项上会吃掉 `:active` 的按压缩放。
  · 会话列表也是整块重建：先比 `THREAD_SIG` 指纹，一样就直接 return。不然 12 秒一次的重建会打断点击、
    把侧栏滚回顶部、让未读角标反复弹（角标动画挂 `.msg-th-un.anim`，只有未读数变了才加；
    整块错开淡入的 `.msg-th.in` 只在第一次铺列表时加，靠 `THREAD_ANIMATED` 记住）。
  · 移动端的返回键 / 侧滑走 `popstate`：从列表进会话用 `pushState({msg:1})`，已经是会话态再切会话用
    `replaceState`（否则连开几个会话要按好几次返回才出得去）；会话头部的「返回」按钮 → 看
    `history.state.msg`，为真 `history.back()`，否则 `replaceState('/messages')` 并就地切回列表。
  · 面板高度全看 `--msg-vh`（`visualViewport.height`）：键盘弹起时它变小，输入框就自动贴着键盘。
    `--msg-headh` **只在 `#msg-head` 有高度时才写** —— 聊天模式下 header 是 `display:none`（读到 0），
    写进去会把退出聊天后的列表压到 header 底下。
  · Enter 发送要放过中文输入法选词：`e.isComposing || e.keyCode === 229` 直接 return，不然选字那下就发出去了。
  · 自己发出的消息先记进 `PENDING` 再进列表：慢网下 `action=list` 的响应可能是「发消息之前」发出的，
    `mergePending()` 会把这种消息补回列表末尾（服务器那份带上了才从 `PENDING` 摘掉）。
  · 输入框字号固定 **16px**：低于 16 会让 iOS 聚焦时把整页放大。

**四、主页背景图**
- `users.bg` 是**懒建列**：必须先用 `PRAGMA table_info(users)` 判断再 `ALTER`。
  直接 `ALTER` 一个已存在的列会抛错，会被误判成「这库不支持这列」，于是保存了也存不上。
- `/api/auth?action=profile` 的 POST 里 `bg` 是**可选字段**：
  请求里没有 `bg` 这个 key 时保留原值（老调用方不带 bg，别把用户的背景图清空）。
- 前端横幅拿不到背景图时**保持原来的渐变**（`user.js` 里 `bg ? 内联 style : ''`），别改成黑底。

**五、部署前要给 Cloudflare 配的环境变量（一个都不配也能跑，只是通报只进 D1）**

| 变量 | 用途 |
|---|---|
| `RESEND_API_KEY` | Resend 发信密钥（邮件通报） |
| `ADMIN_EMAIL`（或 `MAIL_TO`） | 站长的收件地址，多个用逗号分隔 |
| `MAIL_FROM` | 可选，发件人；不填用 `onboarding@resend.dev` |
| `MOD_WEBHOOK_URL` | 可选，机器人 Webhook：企微 / 飞书 / Slack / 钉钉按域名自动适配格式，其余地址发通用 JSON（企微的取法与限制见下面「七」） |
| `MEDIA_BASE` | 可选。**媒体 URL 前缀**，默认 `<当前域名>/api/gh`（本站代理，绕开 jsDelivr 的 20MB / 150MB 限制，见坑 15）。要整体换源就只改它：退回 jsDelivr 填 `https://cdn.jsdelivr.net/gh/<GH_OWNER>/<GH_REPO>@main`，以后上 R2 填 `https://media.zhaosotsu.com`。★ **本地调试也要配上线上域名**，否则插进正文的 URL 会被写死成 `localhost` |
| `SHORT_BASE` | 可选。**媒体短链前缀**，默认 `<MEDIA_BASE 的站点>/m`。只在你想把短链放到别的域名时才需要配（例如 `https://s.zhaosotsu.com`，记得同时给域名接上 Pages） |

★ 这四个变量都在 **Cloudflare 控制台 → Workers & Pages → 选本项目 → Settings → Variables and Secrets**
里加（Production / Preview 各配一次），**保存后要重新部署（Retry deployment）才会生效**；
本地开发写进 `.dev.vars`（不要提交）。什么都不配也能跑，通报只落 D1 `modlog`。

**六、通报没收到时怎么查 —— 2026-10-30 补**

进后台侧栏「敏感词通报」（`assets/js/admin.js` 的 `moderationView()`）：

1. 顶部两张卡直接显示通道配没配：Resend 密钥 / 脱敏收件人 / 发件人、Webhook 主机名、D1 有没有绑定；
   配错时下面会出现黄条提示（人话，不用去猜变量名）。
2. 点「发送测试通报」= `POST /api/moderation?action=test`，**真的走一遍邮件 / Webhook**，
   并写一条 `kind='test'` 的 modlog；成功与否、失败原文都直接显示在页面上。
   收不到邮件先点它，别猜。
3. 列表里每条记录都带 `mailed` 和 `notify_err`：`未发出` 那一行下面直接写着原因。

★ 以前为什么「看起来完全没反应」：`report()` 只在**库也没写、信也没发**时才 `console.error` 一行；
配了 D1 却没配通道（最常见）时 `saved=true`，于是日志里什么都没有，也没有任何界面入口。
现在：`notify_err` 写进 D1 + 后台面板显示 + 只要没发出去就写 Worker 日志
（`wrangler pages deployment tail` 里搜 `moderation-notify 未发出:`）。

★ 三个最容易踩的坑：
- **变量配了没重新部署**：Cloudflare 的环境变量要 Retry deployment 才会进新的 isolate。
- **只配了一半**：`RESEND_API_KEY` 和 `ADMIN_EMAIL`（或 `MAIL_TO`）必须成对出现；只配 Webhook 也可以。
- **发件人用默认的 `onboarding@resend.dev`**：Resend 只允许它发给**账号本人的邮箱**，
  其它地址会 403（`You can only send testing emails to your own email address`）。
  正式用请配 `MAIL_FROM`（Resend 里已验证的域名邮箱）。

**七、只想发到企业微信 / 微信群（企微群机器人）**

1. 企微里建一个群（只有自己也行）→ **群设置 → 群机器人 → 添加** → 起名 → 复制 Webhook：
   `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxxxxxxx`
   ★ 必须是**群机器人**。企微「应用消息」是另一个接口（`/cgi-bin/message/send?access_token=`，
   要 `touser` / `agentid`），本站这套 payload 不适用，填进去会一直失败。
2. Cloudflare → 本项目 → Settings → Variables and Secrets → 新增 `MOD_WEBHOOK_URL` = 上面的地址
   （存成 Secret）。**不配 `RESEND_API_KEY` 也能只走企微**；两边都配就两边都发。
3. **保存后 Retry deployment**，否则老 isolate 读不到新变量（这一步漏了最像「配了没用」）。
4. 后台「敏感词通报」→ Webhook 卡显示「已配 · qyapi.weixin.qq.com」→ 点「发送测试通报」，
   群里应立刻收到一条。失败原因会直接显示在按钮下面，并存进 `modlog.notify_err`。

企微的三条硬限制（代码里已处理，改之前别拆掉）：
- `text.content` 上限 **2048 字节**（UTF-8，中文 3 字节/字）：`clampBytes()` 截到 2000 字节 + `…`。
  不截的话命中词 200 字 + 节选 300 字很容易越界，企微会回 errcode `40058` 并**整条拒收**。
- 群机器人**每分钟最多 20 条**（超了 errcode `45009`）；本站一次命中只发一条，正常用不到。
- 业务失败是 **HTTP 200 + errcode≠0**，所以判定走 JSON 解析而不是正则
  （正则会漏掉企微的负数错误码，例如 `-1` 系统繁忙 → 以前会被误判成「已通报」）。



---

### 坑 14 ★ 注册（/api/auth?action=signup）500 —— 2026-10-02 已修

**现象**：注册页提交后控制台只有 `POST /api/auth?action=signup 500`，页面上没有有用的报错。

**根因（真凶）：`const` 的「暂时性死区」（TDZ）。**
`auth.js` 里的 `const REC_CHARS` + `newRecovery()` 被写在 `if (action === 'signup') { … }` 分支**后面**。
Pages Functions 的模块是「请求进来、从上往下一路执行到底」的：
注册请求执行到 `newRecovery()` 时，那行 `const` **还没被求值到**，读 `REC_CHARS` 直接抛
`ReferenceError: Cannot access 'REC_CHARS' before initialization`。
它又发生在 INSERT 外围的 try/catch **之外** → 只能回一版空白 500（前端 `r.json()` 解析不了，只提示「网络好像不太好」）。
★ 2026-09-24 那次提交（把恢复码代码挪到这个位置）之后，**注册就一直是坏的**；
`signin` / `resetpass` / `mkrecovery` 不受影响（执行点在 `const` 之后）—— 所以只有「注册」这一个功能 500。

**复现 / 回归验证（都真跑过，不是只看语法）**：
`node:sqlite` 造一张 `users` 真表，直接 import `auth.js` 的真处理器发注册请求：
- git HEAD 那版 → 抛 `ReferenceError: Cannot access 'REC_CHARS' before initialization`（线上就是那一版空白 500）；
- 修完后 → 注册 200（返回恢复码）、大小写同名 409、邮箱注册 / 邮箱登录 200、恢复码重置密码 200。
★ `node --check` **只查语法**，TDZ 这类运行期错误抓不到 —— 验证这类 bug 必须真跑一遍。

**老库列名对不上（不是本次病根，但迟早会炸，顺手一起修）**：
- **真凶的修法**：把 `const REC_CHARS` + `newRecovery()` 从 `if (action === 'signup')` 后面
  **搬到模块顶部**（紧挨 `pbkdf2` / `safeEq` 这些 helper）。
  ★ 通用教训：`functions/api/*.js` 都是「一个 `if` 一个 action」的写法，
  **模块级 `const` / `let` 必须写在第一个 `if` 之前**；写在使用点之后就会踩 TDZ，
  而且只有「先执行到那个分支」的那条路由会炸，特别难猜。
- `functions/api/auth.js` 新增 `ensureUserColumns(DB)`（**跟 `bg` 列同一套懒建写法**，isolate 内缓存）：
  `PRAGMA table_info(users)` 先查，缺哪列补哪列；signup / signin / resetpass / mkrecovery 四个入口开头都调它。
  万一补不出来（权限等），signup 会返回人话：**「注册暂不可用：users 表缺少字段 …」**，
  提示去 `/api/migrate4?pass=<ADMIN_PASS>` 补列 —— 而不是抛一版空白 500。
- 注册的 INSERT **把 `email` 写回去了**（`ensureUserColumns` 已保证列存在）。
- 查重从 `username=? OR email=?` 改成 **`lower(username)=? OR lower(email)=?`**：
  以前精确匹配，而登录走 `lower()`，于是「老账号叫 `Zhaosotsu`，用 `zhaosotsu` 注册」能过掉查重，
  库里会出现两个只差大小写的账号，登录时 `lower()` 谁先匹配到谁 → 密码对也可能报「用户名或密码不对」。
  现在跟登录同一套口径。（`users.username` 的唯一索引默认是 BINARY 排序，所以这一步**不会**抛 500，
  纯粹是「注册 / 登录两套口径」的历史问题，顺手一起对齐。）
  ★ 非邮箱注册时第二个参数传 **`null`**（别传 `''`，否则会误命中 `email` 为空串的老行）。
- `functions/api/migrate4.js` 扩成**体检 + 修复口**：除原有四列，再补 `email` / `rec_hash` / `rec_salt` / `bg`；
  返回值多出 **`missing`**（代码要用但表里还缺的列）和 `columns`（当前全部列）。
  `&dry=1` 时**只体检不写库**（连唯一索引也不建），排查时先跑这个。
- `assets/js/login.js` 的响应解析从 `r.json()` 改成**先 `r.text()` 再自己 parse**：
  万一服务端返的不是 JSON（Pages 错误页），也能在页面上显示原文，
  不会被 `r.json()` 的异常吞成「网络好像不太好」——这条让以后这类 500 **一眼能看见真错因**。
- **前端补上恢复码相关的两处 UI**（`login.html` + `assets/js/login.js`，同一天加）：
  ① **注册成功后先展示恢复码**（大字 + 「复制恢复码」+ 「我已保存，进入」）再进站 ——
  此前 `signup` 返回的 `recovery` **没有任何地方显示**，用户根本拿不到这把唯一的找回凭证；
  ② 登录表单下面加「忘记密码？用恢复码重置」入口 → 重置面板（账号 / 恢复码 / 新密码）→
  `resetpass` 成功后展示**新的**恢复码（旧的作废）并回登录面板，账号自动带进登录框。
  ★ 三个面板 `form / reset / done` 的显隐统一由 `showPanel()` 管：非 form 面板必须把
  `.lg-tabs`、`.lg-or`、GitHub 按钮、「忘记密码」入口**一起隐藏**，否则会出现「重置面板上还压着一个注册 tab」的怪状态。
  ★ 新加的元素引用都做了 `if (el)` 判空：这个脚本目前只被 `login.html` 引用（已核对），
  将来万一被别的页面引到，缺元素也不会抛错。
  ★ 顺手删掉了 `var subEl = getElementById('lg-sub')`：`#lg-sub` 在 HTML 里根本不存在，是从来没被用过的死引用。

**下次再遇到同类 500 的排查顺序**：① 看页面那行红字（现在一定会显示原文）；
② 要是注册 / 登录这类接口，先怀疑**模块级 `const` 写在使用点之后**（TDZ，只在特定 action 炸）；
③ `/api/migrate4?pass=<ADMIN_PASS>&dry=1` 看 `missing`；④ 本地 `node:sqlite` + 真处理器跑一遍这条请求。

---

### 坑 15 ★ jsDelivr 的 20MB / 150MB 限制 →「上传成功但图出不来」 —— 2026-10-16 已改走本站代理

**现象**：`/api/upload` 返回 `{ok:true, url:...}`，前端进度浮层也显示成功，
但图片 / 视频加载不出来（图裂、一直转圈）。

**根因**：媒体仓库 `<GH_OWNER>/<GH_REPO>` 的体积早就越过了 jsDelivr 的硬限制（官方 README 明写）：
**单文件 > 20MB 直接 403**；**仓库 > 150MB 就不再服务新文件**。
★ 最阴的地方是：**老文件靠 jsDelivr 自己的 CDN 缓存还能访问**，
所以"以前传的图都好好的"，只有新上传的出事 —— 特别容易把锅甩给上传接口。

**实测（2026-10-16，都在生产上真跑过）**：

| 测试 | 结果 |
|---|---|
| `GET /api/media` | 430 个文件 / **378.6MB**（GitHub 记的仓库体积 339MB） |
| jsDelivr 取 276KB 的 png | 200 ✅（老文件，有缓存） |
| jsDelivr 取 `msshxv8r_pm2pfl.mp4`（20.15MB） | **403** ❌（踩的是单文件限制） |
| `raw.githubusercontent.com` 取同一张 png | 200 ✅（字节数一致） |
| `cdn.statically.io` | 本机连不上，不可用（所以没走这家） |

**改法**：前端拿到的媒体 URL 不再直接指 jsDelivr，改走本站代理 `functions/api/gh/[[path]].js`：

- 上游 `raw.githubusercontent.com`（**支持 Range**，视频拖进度必需）→ 失败兜底 `cdn.jsdelivr.net`；
- 无 Range 的 GET 进 `caches.default` 边缘缓存（命中就不再打 GitHub）；
  **带 Range 的一律直透传** —— 缓存对象不支持 Range 时会吐整份文件，视频就拖不动了；
- 302/404 不缓存；上游两个源都挂就把最后一个状态原样透传；
- 「按扩展名 catch-all」这个模式不是新东西：`functions/api/lib/[[path]].js`（前端库 CDN 代理）一直这么跑；
- URL 前缀统一由环境变量 **`MEDIA_BASE`** 控制，`upload.js` / `media.js` 各有一份，默认 `/api/gh`。

★ **旧文章里的 jsDelivr URL 不会自动改**（正文早就存进 D1 了）。
它们现在靠 jsDelivr 的缓存撑着，缓存被清就会失效 —— 要彻底解决得再做一次正文 URL 重写。

### 媒体短链（2026-10-30）

长这样：`https://zhaosotsu.com/api/gh/@sports/sports/26-27-autumn-canon/mvtm3unf6nn_IMG_0001.jpg`（100 字符）
→ 新上传的资源改发 `https://zhaosotsu.com/m/a1b2c3.jpg`（36 字符）。

- `functions/m/[code].js`：读 KV `m:<6 位 base36>` → **302** 到真实 URL。用 302 而不是自己代理文件，
  是因为 Range / 边缘缓存 / MIME 纠正已经在 `/api/gh` 里做过了，抄一份必然走样；302 带一年缓存，
  浏览器之后连这一跳都不用再问服务器。
- `functions/api/upload.js`：**只给图片**（jpg/jpeg/png/gif/webp/avif/svg/bmp）生成短码，
  **`url` 字段直接返回短链**（`full` 保留长链），所以发帖框 / 后台 / 图库 / 实况插入全部自动变短。
  ★ 音频 / 视频**不缩短**：`article-audio.js` 的 `siblingsOf()` 靠替换扩展名找同名 `.lrc` / `.jpg`，
  `article-audio.js` / `article-video.js` 的 `titleOf()` 还要拿文件名当标题 —— 短码会把这些全打坏。
  KV 没绑或写失败会**静默退回长链** —— 短链是锦上添花，不允许把上传搞失败。
- **必须带扩展名**：`s:` 行判视频（`VID_RE`）、`audio-tag` 判音频格式、浏览器兜底 MIME 都看后缀。
- **只给新上传发短码**，老文章里的长 URL 原样保留（老链接永不失效）。
  想让老文章也变短，需要额外跑一次「回填」：遍历 GitHub tree → 给每个文件写 `m:<code>` →
  再把 D1 / Notion 正文里的长 URL 替换成短链。**这一步会改正文，做之前先备份**（目前没做）。
- `mediaclean` 已经会展开 `/m/<短码>` 再比对文件名，否则短链引用的图会被误报成孤儿。
- ★ **从「图库 / 媒体库」里挑老文件插入正文时仍是长 URL** —— 那边的地址来自 `/api/media`
  （按仓库路径拼的），没做回填就不会有短码。想让这条也变短，要么加一个「按需发短码」的接口，
  要么跑一次下面的回填。
- 目标地址必须是本站或 `MEDIA_BASE` 的域（防 KV 被写脏后变成开放跳转）。
- `MEDIA_VER` 的 `?v=2` 只加在 `/api/gh/` 上，短链不带：短码指向的是全新文件，没有旧的坏缓存；
  真需要再 bust 一次时，换一个字**新**短码即可（不要改老短码的 KV 值，那是长缓存）。

★ **体积这条线不解决还会复发**：仓库 378.6MB 仍远超 150MB。
用 `/api/mediaclean?pass=<ADMIN_PASS>`（只读）体检出「站内零引用」的文件，清掉约 230MB
才算回到"jsDelivr 肯服务"的范围；或者拆成多个仓库 / 换 Cloudflare R2。
另外还有 1 个文件 >20MB、3 个在 8–20MB，这几个无论换不换源都得单独留意。

**下次再遇到「上传成功但图不出来」的排查顺序**：
① 直接 curl 接口返回的那个 URL，看是 403 还是 200；
② 如果还是 jsDelivr → 查文件是否 >20MB、仓库是否 >150MB（`/api/media` 的响应里就有 size）；
③ `curl -I 'https://<域名>/api/gh/<文件名>'` 看代理是否正常（应有 `Accept-Ranges: bytes` + 正确 Content-Type）；
④ 本地 `node` 直接 import `functions/api/gh/[[path]].js`，mock `caches` / `env` 跑一遍真处理器。
⑤ ★ 如果「**纯 ASCII 文件名的图正常、汉字文件名的图全裂**」→ 先把坑 17 看一遍
   （代理把 `%E4…` 又编码了一次，跟体积/限制无关）。
⑥ ★ 如果「**同一个 URL 随手加个 `?x=1` 就能出图、不加却 404**」→ 是**缓存**不是代码：
   看响应头 `cf-cache-status: HIT` / `Age: 36750`，按坑 17 结尾那节 purge + 强刷。

---

### 坑 16 ★ 评论区 AI「读不了全文 / 答得很少 / 不让聊别的」—— 2026-10-16 已修

**现象**（用户原话）：评论区点「问 AI」，AI 像没读全文，回答很短，
而且问点跟文章无关的东西就被挡回去，还像「没联网」。

**根因有三个，各管一段**：

1. **上游错误被整条吞掉**（`functions/api/ai.js` 老代码）：
   `body.stream` 为真时**根本不看 `r.ok`**，直接把 `r.body` 当 200 的 SSE 透传；
   非流式分支也一样不看 `r.ok`，`grab()` 拿不到内容就把空串当成功返回。
   → 上游报 404（模型下线）/ 401（key 失效）/ 402（余额）/ 429（限流）时，
   前端**只会看到「未取到内容」或一片空白，完全不知道该修哪个**。
   **现在**：逐个模型试，全失败就回 `502 {error:'AI 上游返回 <status>（<model>）：<上游原文>', upstream:{...}}`，
   前端把这段直接显示出来 + `console.error` 进 Worker 日志（`wrangler pages deployment tail` 能看）。

2. **模型名写死一个**：老代码白名单只有 `mimo-v2.5`（2026-09 定的），
   而平台现在已是 **MiMo-V2.6-Pro / V2.6-Flash / V2.6-Pro-UltraSpeed**（V2.5 系列还在）。
   上游一旦下线旧版本，整站 AI 当场「掉线」且看不出原因。
   **现在**改成候选表 + 自动降级（响应头 `X-AI-Model` 告诉你实际用了哪个）。

3. **不传 `max_tokens`**：上游默认输出上限小，MiMo 会先吐一大段 `reasoning_content`（思考），
   配额被思考吃掉后正式回答只剩两三句 —— 用户看到的就是「能回答的太少了」。
   **现在**默认 `max_tokens:4096`；前端还把「思考过程」改成**默认折叠**（`<details>` 不带 `open`），
   回答不再被思考淹没。

**「不让聊别的」是提示词的问题**（`assets/js/ai-assist.js`）：
老的 system 是「你是博客文章的智能助手 MiMo，输出简洁清楚的中文」，
user 模板还写着「**依据这篇文章回答**」—— 等于明确叫它只聊文章、而且要简洁。
现在 system 明说「文章正文只是背景参考；与文章无关的问题也要正常完整地回答，
不许用『我只负责回答本文相关问题』推脱；回答要完整、有细节」。

**「读不了全文」还有一个前端细节**：正文原来用 `document.querySelector('.article').innerText` 抓。
`innerText` 受 CSS 影响，**会跳过被隐藏的内容**（注音 `<rt>`、译文块、0 宽折叠块…），
正文会莫名少一截。现在改用 `textContent`（再压掉多余空白），并**顺带把标题也传给模型**
（原来只传正文，短文章光看正文根本不知道在讲什么）。
正文超过 30000 字时只送前 30000 字并在末尾注明（避免上游 context 超限直接报错）。

**★ 联网**：MiMo 平台有「**联网服务插件（webSearch）**」——在控制台的**插件管理**里单独开通，
按插件计费 / 限流，不是默认能力；API 侧怎么传参必须以平台 API 文档为准（别照抄别的厂商的 `tools` 写法）。
现阶段 AI 在需要实时信息时只会如实说「我不确定 / 没有联网能力」，不会编。
要真的联网，先确认插件开通 + 拿到官方传参写法，再在 `api/ai.js` 里透传参数。

**下次再遇到「AI 不好使」的排查顺序**：
① 登录后开 DevTools，看 `/api/ai` 的响应体 —— 新版会写明上游状态码与原文；
② 未登录时 `POST /api/ai` 应回 `401 needLogin`；如果回 `500 MIMO_API_KEY 未配置`，是环境变量掉了；
③ 建一个假 fetch 的 node 脚本直接 import `functions/api/ai.js`，能离线验证降级 / 报错路径
   （改完这次就是这么验的：全 404 → 502 带原文、V2.5 挂掉自动切 V2.6-flash、只回思考 → `reason`）。

---

### 坑 17 ★ 汉字文件名的图全裂（`/api/gh` 双重编码）—— 2026-10-16 已修

**现象**：新发的文章里，上传接口 200、`/api/media` 也能列出这些文件，
但**只有中文文件名的图 / 视频裂**，纯 ASCII 文件名的（`mso8o01v_n14ws3.png`）一切正常。
正文里存下来的 URL 长这样：
`https://zhaosotsu.com/api/gh/mvb2wh44_jr15_image_%E4%BB%8E…jpg`

**★ 先说清「不是问题」的那一半**：URL 里出现 `%E4%BB%8E` 是**正常且必须的**
（URL 的路径里不能放裸汉字，`upload.js` 用 `encodeURIComponent(key)` 拼出来就是这个样子）。
**别去改 `upload.js` 的编码**，改了反而会把 URL 弄坏。

**根因**（`functions/api/gh/[[path]].js`）：
Cloudflare Pages 给的 **`params.path` 是 URL 里的原始片段，没有解码** ——
浏览器发的是 `…_%E4%BB%8E…jpg`，`params.path` 拿到的就是**带 `%` 的这一串**。
老代码又对它做了一次 `encodeURIComponent` → `%` 变成 `%25` →
上游 URL 成了 `…_%25E4%25BB%258E…jpg`，GitHub 上没有这种文件名 → 两个源全 404。
★ ASCII 文件名不含 `%`，编不编都一样 → 所以「只有中文名的图出事」，
看着特别像上传接口 / 图库的锅。

**铁证（2026-10-16 生产实测）**：

| 请求 | 结果 |
|---|---|
| `/api/gh/<编码过的中文名>` | **404**，body 是 jsDelivr 的 `Couldn't find the requested file /…_%E4%BB%8E…jpg`（★ 报错里的路径**还带着 `%`**，正说明它收到的是 `%25…` —— 被编了两次） |
| `cdn.jsdelivr.net/gh/<GH_OWNER>/<GH_REPO>@main/<只编一次的同一个名字>` | **200** ✅ 文件明明在仓库里 |
| `/api/gh/mso8o01v_n14ws3.png`（ASCII） | 200 ✅ 代理本身是好的 |

**改法**（只动 `gh/[[path]].js` 两处，业务逻辑没变）：
1. 先把 `params.path` **逐段 `decodeURIComponent` 回真名**（畸形转义失败就原样用，别 500）；
   ★ **路径安全校验（`..` / `:` / 长度）必须挪到解码之后** ——
   否则 `%2e%2e` / `%3A` 解码前看着人畜无害，能绕过检查；
2. 再逐段 `encodeURIComponent`，**只编这一次**，得到回源该有的 `%E4%BB%8E…`。

**验证方式**（不依赖部署，改完就这么跑）：
写个 node 脚本 mock 掉 `globalThis.caches` / `env`，直接 `import` 这个文件，
用 `params:{path:['…_%E4%BB%8E…jpg']}` 调 `onRequest`，再包一层 `globalThis.fetch` 打印真实上游 URL。
应看到**单层**编码 + 200，`%2e%2e` 应 400，畸形转义（`bad%zz.jpg`）应正常 404 而不是 500。

★ `api/mediaclean.js` **不受这个坑影响**：它比对引用时同时看「原始名 / 解码名」。
★ 老文章里**直接写 jsDelivr 的 URL** 不走这个代理，也不受影响。

**★ 认知纠偏：URL 里的 `%E5%B9%B8%E7%A6%8F` 不是「另一个名字」**

它是「幸福」两个字的 **UTF-8 逐字节百分号编码**（幸 = `E5 B9 B8`，福 = `E7 A6 8F`）。
HTTP 路径只能是 ASCII，所以浏览器请求中文文件名时**本来就这么发**，GitHub 上也存的是真中文名，
两边是同一个文件。**别为了「看着是中文」去关掉编码** —— 一关 URL 就是坏的。

一条命令就能证明「编码 URL ↔ GitHub 中文名」是同一个文件（2026-10-17 实测）：

```
GET /api/media            → items[].name = mvb33ck5_5lar_image_幸福有两块蛋糕一块和我一块185-_2.jpg   （GitHub 真名）
                            items[].url  = …/api/gh/mvb33ck5_5lar_image_%E5%B9%B8%E7%A6%8F…-_2.jpg     （站点 URL）
GET /api/gh/<items[].url 里那一串> → 200，184321 字节，头 4 字节 ff d8 ff e0（真 JPEG）
                                   ★ 字节数与 items[].size 的 184321 **完全一致**
```

**下次再有人（包括自己）说「URL 里是 % 所以读不到文件」，就按上面两步回一遍。**

★ 修好后正文里的 URL **不用改**（还是那串 `%E4…`，浏览器照样这么请求），
  真正错的是代理端，改完立刻生效（404 也没进 `caches.default`，不用 purge）。

**★ 补：光修代码还不够 —— 那个 404 会被 Cloudflare 边缘缓存一年（踩过）**

老代码给**所有**响应（含 404）无条件加了
`Cache-Control: public, max-age=31536000, immutable`，
于是修好、部署完，去线上看**还是裂图**：

```
curl -D - -o NUL 'https://zhaosotsu.com/api/gh/<编码中文名>'
   HTTP/1.1 404 Not Found
   Cache-Control: public, max-age=31536000, immutable
   Age: 36750            ← 10 小时前那次 404 的缓存
   cf-cache-status: HIT
```

★ 判别方法（一眼定性）：**同一个 URL 随手加个 query 就能出图** →
`/api/gh/<名>?x=1` 是 **200**，不带 query 还是 **404** → 100% 是缓存，不是代码。
（缓存 key 含 query，所以加了 query 就绕过去了；`caches.default` 里也没存 404，
 但 **CDN 边缘那层按响应头存了** —— 命中时 Functions 根本不会执行，
 所以在代码里再加什么兜底都没用，必须把缓存清掉。）

**改法**（`gh/[[path]].js`）：缓存头改成只有「真拿到文件」才给 immutable，
`4xx / 5xx` 一律 `Cache-Control: no-store`：

```js
if (upstream.ok || upstream.status === 206) {
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
} else {
  headers.set('Cache-Control', 'no-store');      /* 404 不许被缓存 */
}
```

**已经积下来的那批 404 缓存**要手动清一次（代码管不到）：
1. Cloudflare 后台 → **Caching → Configuration → Purge Everything**
   （或按 URL 单独 purge 那几个图片地址）；
2. **浏览器自己那份也要清**：那批 404 浏览器也按 `immutable` 存了一年，
   普通 F5 不会重新去验证 —— 要 **Ctrl+Shift+R 强制刷新** / 手机清一次站点数据；
3. 之后再访问，图片立刻正常（首次会回源，稍慢，随后走 31536000 的缓存）。

以后要彻底免疫这种「缓存挡着修不好」，可以再加一条
**Cache Rule：`/api/gh/*` → Bypass cache**（不是必须，代码侧已经不会再缓存错误响应了）。

**★ 最终解法：媒体 URL 统一加 `?v=2`（`functions/_middleware.js`，2026-10-17）**

`Clear-Site-Data` 只能清**浏览器**那份。**Cloudflare 边缘缓存是各节点独立的**，
旧 404/403 照样会吐给不同地区的访客 —— 实证：我 curl（LAX 节点）全是 200，
站长那边**无痕窗口也一样 404/403**（无痕只清浏览器缓存，清不到边缘）。
所以中间件里做了两层：

1. **服务端**：把 HTML 里所有 `/api/gh/...`（`img` / `video` / `audio` 的 `src`、
   `video` 的 `poster`）统一补 `?v=2`；
2. **客户端兜底**：注入一段小脚本 + `MutationObserver`，给 JS 动态插入的
   `img/video/audio/source` 也补 `?v=2`（评论、用户主页这些服务端替换够不到）。

- `?v=2` 让缓存 key 变新 → 浏览器和**每个**边缘节点都重新回源，旧错误缓存彻底绕开；
- 已有 query 的 URL 不动；已带 `v=2` 的不重复加；jsDelivr 老链接不动；
- 实测带 `?v=2` 请求那三张图：200 / 188783 / 168299 / 184321 字节，`image/jpeg`，与仓库一致；
- ★ 以后再遇到「所有人都缓存了坏结果」，把 `MEDIA_VER` 改成 `v=3` 再发一次即可。

**★ 辅助兜底：`functions/_middleware.js` 给访客自动清一次浏览器缓存（2026-10-17）**


光靠「让访客自己强刷」不现实（他们不知道，且 `immutable` 下普通 F5 也不会重新验证）。
所以在中间件里加了一段（只在 **HTML 导航响应** 上生效）：

```js
const ck = context.request.headers.get('Cookie') || '';
if (ck.indexOf('csd1=1') < 0) {
  headers.set('Clear-Site-Data', '"cache"');            // 让浏览器把本站缓存清掉
  headers.append('Set-Cookie', 'csd1=1; Path=/; Max-Age=31536000; SameSite=Lax');
}
```

- 每个访客**只清一次**（记号 cookie 门控），之后完全无感；
- 只清 `cache`，**不动** cookie / localStorage / IndexedDB（那是 `"storage"` / `"cookies"`）；
- 代价：本域名的 CSS / JS / 图片下次重新下载一遍（一次性）；
- ★ 收到这个头的**那一次页面**里，图片可能还是旧缓存（请求已经在途），
  **再刷新一次**页面就正常了；老 Safari 不支持这个头，那些访客只能手动强刷；
- ★ 以后再需要「强制所有人丢弃旧缓存」，把 cookie 名换成 `csd2`（或改个值）即可再发一次。

---

### 坑 18 ★ 「上传太频繁」与绿色「上传完成」同时出现 —— 2026-10-17 已修

**现象**：发帖页传图，右下浮层红字「上传失败 / 上传太频繁，请稍后再试」，
编辑框下面同时是绿色的「上传完成，已插入正文」，而正文里根本没有 `i:` 那一行。

**根因（两件事叠在一起）**：
1. `functions/api/upload.js` 有限流：**已认证 300 次/小时，普通登录 20 次/小时，未登录 3 次/小时**
   （键 `up:<uid>:<bucket>` / `up:ip:<ip>:<bucket>`，`bucket = floor(Date.now()/3600000)`，
   即 **UTC 整点换桶**，到点自动恢复）。★ **多选图片 = 一个文件一次请求**
   （`#compose-img-file` 带 `multiple`），一次选 20+ 张（普通登录）时后面的必然 429。
   老文案只说「稍后再试」，用户不知道要等 1 分钟还是 59 分钟。
2. `assets/js/blog-compose.js` 的 `uploadMedia()` 在 `finally` 里**无条件**写
   「上传完成，已插入正文」—— 不管这批里有没有失败，只要请求都跑完就覆盖成绿色成功。
   于是 429 被这行假成功盖住（浮层是 `blog-publish.js` 按响应里的 `error` 如实报的，
   两处说法打架，截图里就是这个状态）。

**改法**：
- `upload.js` 429 时把「哪一档 / 每小时 N 次 / 约 M 分钟后恢复」写进 `error`（`M` 由整点分桶算出），
  所有调用方（发帖页 / 后台 / 评论 / 主页）都自动受益；
- 限额分三档：**已认证 300 / 普通登录 20 / 未登录 3**。
  ★ 判断认证用 `session.verified`；因为后台勾选「已认证」只写 D1、不会刷新已签发的 session，
  普通登录用户在**用掉 20 次之后**会再查一次 `users.verified` 兜底（20 次以内不查，省一次 D1 往返）；
  **KV 键格式没变**（`up:<uid>:<bucket>` / `up:ip:<ip>:<bucket>`），已有计数继续沿用；
- `auth.js` 两处配套（否则「已认证」根本立不住）：
  ① GitHub 登录不再拿 `0` 覆盖 D1 里后台勾选的 `verified`（以前非站长一登录蓝勾就没了）；
  ② `?action=me` 返回 `verified` 时以 D1 为准 —— 后台勾选 / 取消后**即时**生效，不用重新登录；
- `blog-compose.js` 的 `uploadMedia()` 自己记 `okCount / failCount / lastErr`，
  全部跑完再判：全成功才绿；全失败显示真实原因；部分失败显示
  「已上传 X 个，失败 Y 个：…」（橙色）。

**注意**：限流计数在**写 GitHub 之前** +1，所以 413（超 8MB）、403（类型不允许）也占额度；
批量传大图时容易不知不觉打满。真要放宽改 `upload.js` 的 `LIMIT`（登录那档）即可，
**别动 KV 键格式**，否则新旧计数会分叉。







---

### 坑 19 ★ 大型专题（运动会）：堆叠照片 + 几百个大文件入库 —— 2026-10-29 新增

**背景**：26-27 学年秋季运动会，约 400–500 个原始文件（含 Live Photo 与 AVI），
要发成一篇帖子。现有链路直接放不下：

| 限制 | 值 | 后果 |
|---|---|---|
| `/api/upload` 单文件 | 8MB | 手机原图 3–6MB 勉强，视频基本超 |
| `/api/upload` 限流 | 普通登录 20 次/小时、已认证 300 次/小时（坑 18） | 500 个文件要传一天 |
| 媒体仓库 | 已约 380MB / 430 个文件（坑 15） | 再塞 1–2GB 会收到 GitHub 的 1GB 体积警告 |
| 格式 | AVI 浏览器全不认；HEIC 只有 Safari 认 | 不转码就是「上传成功、播不出来 / 图裂」 |

**存储结论**（没有 R2 / 海外信用卡时）：继续用 GitHub 媒体仓库，但**先在本地转码再传**，
而且放进 **`sports/<专题>/` 子目录** —— `/api/media` 用的是 Git Trees 递归接口，子目录能列出；
`/api/gh/<子路径>` 也能回源（`params.path` 是数组，坑 17 的逐段解码同样适用）。

- 照片：长边 1800、JPEG q3 → 约 200–400KB/张；
- Live Photo 视频：720p H.264、≤8MB；
- AVI / MKV / HEVC：一律转 H.264 MP4 + `-movflags +faststart`；
- HEIC / HEIF：一律转 JPG（`upload.js` 的白名单里本来就没有 heic，`live-inserter.js` 的提示是前端自己的）；
- 想换 R2 / 图床时：只改 `MEDIA_BASE`（`upload.js` / `media.js` 各一份）和落盘分支，**正文里的 URL 不用动**。

**批量工具 `tools/sports-import.mjs`**（详见 `tools/README.md`）：

- 同名「图 + 视频」= 一枚 Live Photo（`IMG_1234.HEIC` + `IMG_1234.MOV`）；
- 直传 GitHub Contents API，**不走 `/api/upload`**，所以不吃每小时限流；
- 断点续传 `tools/out/<album>.state.json`；转码缓存 `tools/out/tmp/`（都在 `.gitignore` 里）；
- 输出 `tools/out/<album>.md`：每 `--group` 张一行 `s:`，实况成员写 `图~视频`，纯视频写 `v:`。

**新语法 `s:`（堆叠照片）**：

| 写法 | 含义 |
|---|---|
| `s: 图1 \| 图2 \| 图3` | 一组堆叠，收起态叠 4 张 + 数量角标 |
| `s: 图1 \| 封面~视频 \| 图3` | 组里有实况，点开相册点封面播放 |

★ 必须**独占一行**，成员用 `\|` 分隔；`~` 在成员内表示「封面图~实况视频」。
★ 和 `l:` 同一套铁律：`markdownToHtml` **只输出 `<p>s: …</p>` 纯文本**，
绝不提前造 `<figure>` / `<div>`，否则 wangEditor 保存时会把结构拆散（坑 7·补）。

解析口一共四处，改语法要一起改：

| 入口 | 文件 | 干什么 |
|---|---|---|
| 前台发帖 / 编辑 | `assets/js/blog-md.js` | `markdownToHtml` 输出 `<p>s: …</p>`；`htmlToMarkdown` 把 `.stk` 折回一行 |
| 后台编辑 | `assets/js/admin.js` | 同上（第二份副本，坑 7 的教训） |
| Notion 回退 | `functions/blog/[slug].js` | `mdBlock` 把 `s:` 行原样留在 `<p>` 里 |
| 文章页渲染 | `assets/js/article-stack.js` | 真正组装组件（`_middleware.js` 注入，排在 `article-live.js` 之前） |

**专题入口**：文章打 tag（如 `运动会`）→ `/blog?tag=运动会` 直接筛出该专题。
`blog-list.js` 的 `initQuery()` 在 `loadPosts()` 里读 `?tag=` / `?q=`，
`toggleTag()` / `clearTag()` 再用 `syncQuery()` 把筛选写回地址栏，方便把专题链接直接发出去。
★ 筛选仍是**前端内存过滤**（`getFiltered()`），没有动接口。

**别踩**：

- 这套堆叠只给**文章页**用：发帖框/后台里必须保持文本行，别想着「所见即所得地插一个相册」；
- 收起态只加载 4 张封面；如果哪天改成「全部预加载」，500 张的专题会瞬间打爆流量；
- 事件委托不能改成节点级 `addEventListener`（`read-mode.js` 会重写 innerHTML，监听会丢）；
- GitHub 仓库 >1GB 只是警告、>5GB 才硬拒；但 clone / push 会越来越慢，
  到 800MB 就该跑 `/api/mediaclean?pass=…` 清孤儿，或者另开一个媒体仓库（`--owner/--repo/--base` 可覆盖）。

**2026-10-30 补：查看器升级（展开/收起 + 双指缩放 + 图片弹幕）**

`assets/js/article-stack.js` 的交互从「点叠卡直接开大图」改成微信那套：

1. **收起态 → 九宫格 → 大图**：点 `.stk-deck` 先展开 `.stk-grid`（`data-open="1"`，
   高度用 `grid-template-rows: 0fr → 1fr` 过渡），点单格按 `data-i` 定位打开灯箱；
   再点叠卡 / 点「收起」/ Esc 收起。**格子里只放缩略图（`loading="lazy"`）**，
   收起时容器高度 0，浏览器不会预载。
2. **灯箱结构**（`.stk-lb`）：顶部工具（原图 / 全屏 / 关闭）、`.stk-lb-stage`、
   左右箭头、底部缩略图条 + 状态行 + 弹幕开关。
   ★ **两套 transform 必须分开**：`.stk-slide` 只负责翻页位移，`.stk-zoom` 只负责缩放/平移，
     混在一层会出现「越缩越偏 / 翻页把缩放带跑」。
   ★ `stkIn` 入场动画**只许动 opacity** —— 动画的 `transform` 会盖住缩放用的内联 `transform`。
3. **手势**（全部 `pointer` 事件，绑在 stage 上，`touch-action:none`）：
   单指拖动翻页（带跟手 + 视差）、双指捏合 1–6 倍、放大后单指平移、双击 250% / 还原。
   `video`（原生控制条）和输入条要跳过，别抢指针。
4. **电脑端**：左右箭头、滚轮翻页（Ctrl/⌘ + 滚轮才是缩放）、缩略图跳转、
   `←/→/↑/↓/PgUp/PgDn`、`Home/End`、`+/-`、`0` 复位、`F` 全屏、Esc 关闭。
5. **图片弹幕**：直接复用 `/api/danmaku`（**没有改表、没有新接口**），
   - `slug = <文章 slug> + '#stk-' + hash(首图 URL + 张数)` —— 每组堆叠独立，不与视频弹幕串；
   - `t` 存**图片序号**（第几张），不是秒；
   - 颜色 / 类型 / 速度 / 透明度读写 `xv-dm-set`（**和视频弹幕共用同一份偏好**），
     总开关单独存 `stk-dm`（关图片弹幕不会顺带关掉视频的）；
   - 图片没有时间轴 → 自驱时钟：每 760ms 发一条，**每条在一张图里只出现一次，放完就停**：
     `DM.pos` 记当前图放到第几条，`dmLoop()` 把 `src[pos++]` 交给 `dmPost()`；到末尾就
     置 `DM.seen[idx] = true` 并**直接 return（连 rAF 一起停掉，不空转）**。
     ★ **绝对不要加回「一轮放完再循环」**：2026-11-07 用户反馈「同一条弹幕一直弹，过于诡异」——
     以前是放完歇 2.6 秒再 `src.slice()` 从头来一遍。
     ★ 翻页回到**已经放过**的图（`DM.seen[idx]`）：`dmSeed()` 只把最近 `DM_SEED = 8` 条
     静默铺成「聊天记录」（`.stk-dm-msg.quiet` 关掉进入动画），`DM.pos` 直接置到末尾，不再逐条重播。
     换组时 `DM.seen = {}` / `DM.pos = 0` 必须一起清（见 `openItems()`）。
     ★ 自己发的（`__mine`）在发送时就已经 `dmPost()` 过了，`dmLoop()` 里用 `while` 跳过，
     否则「发完立刻显示 → 轮到队列时又来一次」。
     `DM.load()` 的响应回来时也会**立刻**把 `nextAt` 提前并 `dmStart()`，不用等下一次轮询。
   - ★ **弹幕是左下角的「直播聊天」气泡**（2026-11-07 换掉横向飞行 —— 用户嫌飞过的弹幕太乱）：
     容器 `.stk-dm-layer` 钉在舞台左下角（`left:12px; bottom:calc(var(--stk-kb,0px) + 12px)`，
     宽 `min(74%,330px)`、`max-height:calc(100% - 96px)`），`justify-content:flex-end` +
     `overflow:hidden` + 顶部 `mask-image` 渐隐 —— 消息一多就从**顶部**淡掉，最新的永远在底部。
     ★ 一条弹幕是**两层**：外层 `.stk-dm-msg` 只给 FLIP 的 transform，内层 `.stk-dm-bubble`
     跑进入动画 `stkDmIn`（`translate(-10px,12px) scale(.9)` → 原位，带一点回弹）。
     别把两层合成一层 —— 动画的 transform 会把 FLIP 的位移直接盖掉。
     `dmPost()` 在插入前先量旧条 `offsetTop`，插到末尾后把旧条 `translateY(旧-新)` 拉回原位、
     再过渡到 0（`.34s`）→ 整列是「滑」上去的，不是瞬间跳。
     DOM 只留最近 `DM_KEEP = 24` 条，多出来的都在 overflow 之外，直接删看不出。
     昵称（`nick`；`匿名` 不显示）在左、文字在右，文字色走偏好里的颜色；自己发的加 `.me` 底色。
     ★ 输入条展开时给容器加 `.up`（抬到输入条上方）、设置面板展开时加 `.hide` 让位，
     两处都在 `openInput()` / `closeInput()` / 齿轮点击里**成对**处理，别只加一边。
     ★ 宽高全交给 CSS，**不要再在 JS 里写 left/top/width/height**（以前那套「贴合图片显示区域」
     的 `dmBox()` 已经删掉 —— 气泡是悬浮层，不跟图片比例走）。
   - 只加载当前图该有的弹幕，翻页时清空气泡（`dmSwitch()`）；输入条用 `visualViewport` 让开键盘。
   - ★ **自己发的弹幕必须「马上看得见」**（用户反馈过「发出去没显示」）：
     ① 发送成功后直接 `dmPost(it)`，不等队列；
     ② 打开输入条 / 发送成功后如果弹幕是关的，**自动打开**（和视频弹幕一致）；
     ③ `DM.load()` 的响应可能比 POST 抢先取到，重建 buckets 时要**保留本地 `__mine`**，
        否则「发出去了、过一会儿又没了」。
   - ★ **原比例显示**：`.stk-zoom` 必须写 `width:100%;height:100%`，图片写
     `width:100%;height:100%;object-fit:contain`（实况卡 `.stk-livecard` 同理）。
     以前 `.stk-zoom` 的高度由图片撑开，图片的 `max-height:100%` 相对「不定高」父级会退化成
     `none` —— 竖图只按宽度缩放（900×1600 渲染成 480×853，塞进 653 高的舞台），
     上下各被裁掉一大块，看起来像「莫名剪掉一截」。
     放大后的平移边界用 `shownSize()`（按 naturalWidth/Height 算 contain 后的真实尺寸），
     否则 `.stk-zoom` 铺满舞台后能拖出大片空白。
   - ★ `.stk-lb` 的 `visibility` **不要**和 `opacity` 一起做 `.26s` 过渡（写
     `transition:opacity .26s ease,visibility 0s linear .26s`，`.on` 里延迟归 0）：
     过渡时钟没推进时元素会一直停在 `visibility:hidden`，表现就是「灯箱打开了却什么都看不见」。

6. **普通图片也走同一套灯箱**（2026-10-30）：`article-media.js` 不再自己造 `.lb`，
   点正文 / 评论区的 `<img>` 一律调 `window.__stkViewer.open(items, i, { closeOnBlank: true })`；
   堆叠组件自己走 `open(deck)`。两者最终都进 `openItems()` —— **唯一入口**。
   ★ 别再各写一套：以前普通图灯箱没有缩略图 / 弹幕，还会把整篇堆叠封面拼成一个相册（`1 / 91`）。
   ★ 堆叠相册**不开** `closeOnBlank`（看图时手指滑一下就会误关）；普通图保留「点空白关闭」。
     拖动结束时 `onUp()` 会把 `suppressClick` 往后压 350ms，否则翻完页松手那一下会把灯箱关掉。

★ 打开一组后 `DM.__gid` 记住当前组；**换组必须把 `DM.loading / list / buckets` 清掉**，
  否则会拿着上一组的弹幕往新图上画。
★ 大图只造当前一张 + 松手时的临时 slide，相邻图只 `new Image()` 预取；
  缩略图条是 `loading="lazy"`，**别改成进灯箱就全部预载**（500 张专题会被打爆）。

**独立仓库（2026-10-29 补）**：运动会这种一次几百个文件的专题，**建议单独开一个公开仓库**
（如 `<媒体仓库>-sports`），主媒体仓库就不会被顶到 1GB：

- Cloudflare Pages → Settings → Variables 加 **`GH_REPO_SPORTS = 仓库名`**，重新部署；
- 读：`/api/gh/@sports/<path>` 切到新仓库（响应头 `X-Media-Repo` 回显实际仓库）；
- 列：`/api/media?repo=sports` 只列新仓库、`?repo=all` 合并，**默认仍只列主仓库**；
- 写：`POST /api/upload` 的 FormData 多带一个 `repo=sports` 就落到新仓库；
- **没配 `GH_REPO_SPORTS` 时一切照旧**（`@sports` 只当普通文件名，老 URL 不受影响）；
- 仓库必须是 **public** —— `/api/gh` 回源 `raw.githubusercontent.com` 不带 token；
- fine-grained token 记得把新仓库加进 Repository access（classic token 有 `repo` scope 即可）。

### 坑 20 ★ 站点情报（日报 / 周报 / 下指令）—— 2026-10-30 新增

**是什么**：把「访客数据 + 内容动静」按天 / 周推到你自己的企微（或飞书 / Slack / 钉钉 / 任意 Webhook），
也能在后台随时手动发一条。

| 文件 | 作用 |
|---|---|
| `src/webhook.js` | 唯一的发消息出口 `sendWebhook(env, text, opts)`；敏感词通报与情报共用。`opts.markdown` 让企微 / 钉钉 / Slack 发富文本，失败自动降级纯文本 |
| `src/digest.js` | `buildDigest` 生成 `text` + `md` / `sendDigest` 发送 / `sendCustom` 下指令 / `maybeAutoDigest` 给中间件 |
| `functions/api/digest.js` | `/api/digest` 的 preview / status / send / custom / auto |
| `assets/js/admin.js` | 后台「站点情报」面板（`digestView()`，侧栏「系统」下面） |
| `functions/_middleware.js` | 每天第一个 HTML 访问 → `waitUntil(maybeAutoDigest(env))` |

**一、统计口径（最容易算错的地方）**
- 一律按 **北京时间（UTC+8）** 切天：直接查 `visits.t BETWEEN 北京 0 点 ~ 24 点` 的毫秒区间。
  ★ **不要用 `stats_daily.date`**：那一列是 `track.js` 用 `toISOString()` 写的 **UTC 日期**，
  跟北京时间的今天差 8 小时 —— 北京时间 0–8 点的访问会被算进「昨天」，日报会莫名少一截。
- PV = `visits` 行数，UV = `COUNT(DISTINCT ip)`（与 `/api/track` 一致）。
- 评论按 `comments.date`（ISO 字符串）区间比较；新用户优先 `users.created_at`，
  整列为空时退回 `first_login`（老库两种都存在，别只查一个）。
- `daily` 默认报**昨天**（早上发，数据已定稿）；`today` 报今天 0 点到现在；`weekly` 是过去 7 天，对比再前 7 天。
- 加厚版新增口径（2026-11-07）：
  - **人均页数** = 当期 PV ÷ 当期 UV（UV 为 0 时不显示）。
  - **回访** = 当期里同一个 `ip` 出现超过 1 次的人数（`GROUP BY ip HAVING COUNT(*)>1`）。
  - **活跃时段** = 按北京时间小时分组，取访问最多那一个小时（`strftime('%H', CAST(t/1000 AS INTEGER), 'unixepoch', '+8 hours')`；
    一定要 `CAST`，D1 里 `t/1000` 可能是浮点，`strftime` 不认）。
  - **近 7 天逐日** = 同一套 `strftime('%Y-%m-%d', …)` 分组，缺的日期补 0（`weekTrend()` 按 7 个日期循环取）。
  - **文章榜** = `page LIKE '/blog/%'`，去掉 `#hash` / `?query` / 尾斜杠后按 slug 合并计数，再回查 `articles.title`；
    文章已删就用 slug 兜底。**别直接显示 `/blog/...` 原串**（会出现 `/blog/x#comments` 这种脏数据）。
  - **最新评论** = `comments` 当期倒序 2 条，`nickname` + `content`（图片标记统一显示为「[图片]」，截 24 字）。
  - 周报的前一期（`rangeStats(..., false)`）**不查**这些扩展指标，否则一次周报要跑两倍查询。
- 敏感词那行会带「M 条通报没发出去」，跳转去「敏感词通报」面板看 `notify_err`。

**二、自动发送 = 惰性触发（Pages 没有 cron）**
- Cloudflare **Pages Functions 不支持 Cron Trigger**（那是 Workers 的功能）。所以：
  当天（北京）到设定钟点后，**第一个 HTML 页面访问**触发一次日报；周一再加发周报。
- 去重靠 KV `digest:sent:daily:<北京今天>` / `digest:sent:weekly:<上周一>`：
  先写 `sending` 占位再发，发完改 `ok` / `fail`。**失败也写**，
  否则每个访问都会重试，很容易撞企微「每分钟 20 条」。
- 节流：`src/digest.js` 模块级 `AUTO.t` 5 分钟，中间件每页都调它也不会每次读 KV。
- 想要**精确到分钟**的推送，就用外部定时器打接口（二选一，权限都一样）：
  ```bash
  # 每天 9:00（UTC+8）发日报；把 <ADMIN_PASS> 换成 env.ADMIN_PASS
  curl -X POST "https://zhaosotsu.com/api/digest?action=send&kind=daily&pass=<ADMIN_PASS>"
  ```
  · Cloudflare Worker + Cron Trigger（免费 10 万请求/天）：`crons = ["0 1 * * *"]`（UTC 1 点 = 北京 9 点），
    在 `scheduled()` 里 `fetch(...)` 上面那条 URL；
  · GitHub Actions：`on.schedule.cron: '0 1 * * *'` + `curl`，密码放仓库 Secrets。
  ★ 惰性触发的语义要记住：**整天没人访问就不会发**（那天也没有数据，通常无所谓）；
    发失败后当天不会自动重试，去后台点「发送日报」补发。

**三、额度（2026-10-30 实测口径）**
| 资源 | 用量 | 免费额度 | 结论 |
|---|---|---|---|
| 企微群机器人 | 日报 1 条/天 + 周报 1 条/周 + 偶发指令 | 每机器人 **20 条/分钟** | 完全够；超了回 `errcode 45009` |
| Pages Functions | 惰性触发**复用**已有页面请求（`waitUntil`），不新增请求 | 10 万请求/天 | 0 额外 |
| D1 | 每次情报约 15 条查询（日报：当期 9 条 + 上一期 6 条；周报再多一组前 7 天对比）。新增的是「活跃小时 / 回访 / 页面总数 / 最新评论 / 逐日 / 7 天 UV / 文章榜 + 标题」 | 5M 行读 / 10 万行写 / 天 | 有 `visits(t)` 索引后只读当期那几百行 |
| KV | 每天 2~6 次读写（去重 + 日志） | 10 万读 / 1000 写 / 天 | 0 压力 |
| Resend（若同时配了邮件） | 1 封/天 | 100 封/天 | 够 |

★ 第一次跑会 `CREATE INDEX IF NOT EXISTS idx_visits_t ON visits (t)`（懒建，isolate 内缓存一次）。
`visits` 很大时这一下会花点写额度；之后每次日报只扫当天区间，别把这条索引删了。

**四、改之前别拆掉的三条**
1. **发消息只有 `src/webhook.js` 一份实现**：`moderation.js` 和 `digest.js` 都调它。
   再抄一份就会出现「敏感词能收到、日报收不到」。
2. **企微 / 钉钉必须走 `clampBytes(plain, 2000)`**：`text.content` 上限 2048 **字节**，
   超了整条拒收（`errcode 40058`），不是截断显示。
3. **业务失败判定必须 JSON 解析**：`errcode / code / StatusCode !== 0` 或 `ok === false`；
   正则 `[1-9]` 会漏掉企微的负数错误码（`-1` 系统繁忙），把失败当成成功。



---

### 坑 21 ★ 同名昵称串号 + 敏感词词库搬出 KV —— 2026-11-09

**一、昵称不是身份（同名账号）**

- 症状：两个账号昵称相同后，用户主页把两人的文章 / 评论混在一起；文章页头像和「作者」
  链接会随机指向其中一个号（有时是刚注册的那个）。
- 原因是所有归属都按昵称查：`/api/user` 的 `SELECT * FROM users WHERE nick=?`、
  `functions/blog/[slug].js` 的 `WHERE nick=? OR username=? LIMIT 1`。SQLite 在多条命中时
  不保证顺序，所以看起来「时好时坏」。
- 现在的口径（改之前先看 `src/articleowner.js`）：
  1. `articles` 多一列 **`author_uid`**（懒建）。发新文章时写入：
     作者名 = 当前登录账号昵称 → 就是当前 uid；作者名留空 → 当前 uid；
     否则按昵称查（唯一 → 它，重名 → 最早注册的那个）。
  2. 读文章时先认 `author_uid`；老文章没有这一列值才退回昵称，并且重名时固定取
     `first_login` 最早的那个账号（`ownersOfNick()`），**不许裸 `LIMIT 1`**。
  3. `/api/user` 的文章列表按 `author_uid` 收窄；没有归属的老文章只归「最早注册」的
     那个同名账号，另一个同名账号看不到。评论同理：真实账号按 uid，昵称只兜底
     「没写 uid 的老评论」，且排除同名账号的 uid。
  4. 注册 / 改资料 / 后台改昵称都会查重（注册自动加序号，改昵称直接 409）。
     后台「用户管理 → 用户详情」有「改昵称」按钮（`action=unick`）。
- 已经手滑注册出来的同名账号：在后台用户详情里改个名即可；实在要动库就
  `UPDATE users SET nick='同名-误注册' WHERE uid='<新账号 uid>' AND nick='原昵称';`
  （文章归属已经挂在 `author_uid` 上，改昵称不会丢文章。）
- ★ 旧文章的 `author_uid` 是空的，第一次有人编辑它（且编辑者昵称 = 作者名）时才会补上；
  在那之前按上面的「最早注册」规则解析，结论是稳定的。

**二、自定义词库从 KV 搬到 D1**

- 起因：KV 免费额度只有 **1000 次写 / 天**，本站每次文章浏览都要写一次（`pv:*` 限流），
  评论 / 私信 / 弹幕限流也都是 KV。敏感词检测本身只是「每 isolate 每 60 秒读一次
  `mod:words`」，**不是**额度爆掉的原因；把词库删掉并不能省额度。
- 现在词库存 D1 表 `modwords`（懒建，单行 `id=1` 的 JSON），`src/moderation.js` 的
  `wordStoreRead()` / `saveWordStore()` 是唯一出口：
  · 后台「敏感词通报 → 自定义词库」照旧编辑，保存写 D1；
  · D1 建表失败 / 没绑定时才退回 KV `mod:words`（老部署兼容；首次读到 KV 里的旧词库会
    自动搬进 D1 并删掉 KV 那个 key）。
- ★ 真正该省的 KV 写法（**2026-11-11 已改，见坑 22**）：
  `functions/api/blog.js` 的 view 限流 `pv:view:<ip>:<分钟>` 和 `functions/api/track.js`
  的打点原来是**每个访客每次浏览各一次 get + 一次 put**（一篇阅读 2 写），现在都走
  D1 表 `rl`（`src/rl.js`）。评论限流 `cmrl:*` 仍是 KV，但量小，暂不动。

**三、后台「用户管理」重做（2026-11-09）**

旧版的问题是「很多按钮看着有、点了没反应」，根因不止 UI：

| 旧问题 | 现在 |
|---|---|
| `Date.parse(first_login)`（毫秒数字）→ NaN，「加入时间」永远未知 | `msOf()` 统一兼容毫秒 / 秒 / ISO 字符串 |
| 列表经验漏算 `exp_bonus`，和详情 / 前台三个数 | `expOfUser()` 统一公式，列表 / 详情同一口径 |
| 保存 / 封禁后只重绘内存里的旧数组 | 成功后重新请求列表 / 详情 |
| `setuser` 改昵称不查重，能绕过 `unick` | 保存也查重（409，并提示占用 uid） |
| 访客昵称（`n:xxx`）点封禁 → `UPDATE` 0 行却回 ok | `ban` 会给 `n:<昵称>` **建一行**再置 banned（匿名评论 / 弹幕查的就是这行） |
| 用户详情 `SELECT *` 把 `pass_hash / salt / rec_hash` 回给浏览器 | 只回 `publicUser()` 白名单字段 |
| 详情里 `p.firstLogin` 后端根本没返回 | 列表 / 详情统一返回 `firstLogin`（毫秒） |
| 虚拟用户详情基本是空的 | `isVirtual` 资料按昵称聚合评论，只读 + 可封禁 |
| 每页渲染最多 2000 套表单 | 服务端搜索 / 筛选 / 排序 / 分页（默认 30 条），紧凑列表 |
| 只能改昵称 / 简介 / 经验 | 用户名、邮箱、头像 URL、主页背景、认证、经验、封禁全可改，头像有实时预览 |
| 没有删除账号、没有密码管理 | 软删除 + **硬删除** + 重置密码（会踢掉该账号已有会话） |
| 列表 / 详情切换没有过渡，加载只有一行字 | 骨架屏 + 只改 `opacity / translateY` 的轻量进入动画（`prefers-reduced-motion` 自动关闭） |

接口（`functions/api/admin.js`）：

- `GET action=users&q=&filter=all|real|virtual|verified|banned&sort=exp|new|comments|nick&page=1&size=30`
  → `{ ok,list,total,page,pages,size,stats }`；`stats = {all,real,virtual,verified,banned}`。
  `q` 同时搜昵称 / uid / 用户名 / 邮箱。**不再写 `users_cache`**。
- `POST action=setuser {uid,nick?,username?,email?,bio?,avatar?,bg?,verified?,banned?,mode?,exp?}` → `{ok,user,bg}`；
  只接受真实 uid（`n:` 开头拒绝）；昵称 / 用户名 / 邮箱都查重，用户名和邮箱是登录凭据，
  不允许同时清空。`bg` 返回 `false` 表示老库没有 `bg` 列（懒建失败，背景没写入）。
- `POST action=ban|unban {uid}` → `{ok,banned,user}`；`n:<昵称>` 会建行。
- `GET action=udetail&uid=&nick=` → `{profile,comments,articles,commentCount,articleCount,msgCount,danmakuCount}`；
  `profile.isVirtual` / `profile.firstLogin` / `profile.level` / `profile.hasPass` 都已归一化。
- `POST action=upass {uid,password?}` → `{ok,password,loginable,sessions}`；密码留空生成随机 12 位，
  PBKDF2 参数和 `auth.js` 一致；顺手清 `rp:/lf:` 计数并踢掉该 uid 的 session。
- `POST action=udel {uid}` → **软删除**：改名 `已注销-<uid 后 6 位>` + 封禁 + 清空头像 / 简介 /
  背景 / 认证，**不删 users 行**（文章 / 评论 / 私信都引用 uid）。
- `POST action=uhard {uid,confirm}` → **硬删除**（`confirm` 必须是 uid 或当前昵称）：
  删除该 uid 名下文章（**Notion 归档 → D1 行 → KV 正文 / 版本 / 历史 / 翻译**）、
  该 uid 的评论（D1 + `cl:<slug>` 缓存）、私信、弹幕、users 行，并尽力清掉该 uid 的所有
  `session:*`（KV list，上限 3000 条，返回 `sessionScan.truncated`）。
  **文章或评论没删干净会中止**、不删 users 行，方便重试。Notion 评论备份不在这里删
  （跟 `cdel` 一致，站点读的是 D1）。
  ★ 硬删除后即使还有没扫到的旧 session，评论 / 弹幕 / 私信 / 发文也会因为
  `users` 行不存在而直接 403（2026-11-09 加的防「复活」检查），不会再自动创建空用户行。
- `POST action=unick {uid,nick}` 保留给脚本 / 老页面；详情页现在走 `setuser`（同样查重）。

前端 `assets/js/admin.js` 对应 `userView / umLoad / umRenderList / userDetail / renderUserDetail`；
旧的 `renderUsers / setUser / toggleBan / expMode*` 已删除（不要再按旧名字找）。
动画 / 骨架屏样式在 `admin.html` 的 `.um-*`（`umIn` / `umShimmer`），只动 opacity 和 translateY。
详情页里评论可直接改（`cedit`）/ 删（`cdel`）。

### 坑 22 ★ KV 免费配额爆掉（list / 写各 1000 次 / 天）—— 2026-11-11 已改

> 起因：Cloudflare 发来「KV 操作数接近每日上限」邮件（已用 90%）。
> 免费版 KV 是 **读 10 万 / 写 1000 / 删 1000 / list 1000（每天 00:00 UTC = 北京 08:00 重置）**，
> 超出的**只有那一类操作**返回 429，其它照常 —— 所以「KV 爆了」多半不是整站挂，
> 而是某一条链路静默失效。

两个真凶（都已改掉）：

| 位置 | 以前 | 现在 |
|---|---|---|
| `src/ipban.js`（`_middleware.js` **每个请求**都调） | 每 30 秒 `KV.list` 一次清单；一个持续有流量的 isolate 一天约 2880 次 → **list 额度最先被超限**，之后 `listBans` 静默返回 `[]`，**IP 封禁每天很早就等于失效** | 整份清单一个键 `ipban:index`，热路径只 `get`（读 10 万 / 天，够用）；旧 `ipban:<规则>` 在首次读不到索引时自动迁移（迁移只在 list **成功**时写索引，避免 429 时写空把记录抹掉） |
| `functions/api/track.js` + `functions/api/blog.js`（每看一篇文章各一次） | 各一次 KV `get` + `put` → 2 写 / 阅读，1000 写只够 500 次阅读 | 计数走 D1（`src/rl.js` 的 `bumpRate()`，表 `rl` 懒建，免费 10 万行写 / 天）；没绑 D1 自动退回 KV，阈值 / 窗口不变 |

- 附带：`functions/api/site.js` 的 `site_settings` 加 60 秒 isolate 缓存（每个页面都会拉一次的读）。
- 实测（本地 `wrangler pages dev` + 真 D1 / KV 绑定）：`/api/track` 同 IP 连打 8 次 →
  D1 `rl` 里 `tk:…` = 8，本地 KV **没有** `tk:` / `pv:` 键；`/api/blog` `action=view`
  第 21 次起回 `{ok:true,throttled:true}`；封禁 → 访问 403 拦截页 → 解封 → 200 全通。
- ★ 以后再加「按 IP / 按分钟」的限流，一律用 `src/rl.js` 的 `bumpRate()`，**别再写 KV**。
- ★ 如果哪天连 D1 的量级也不够了（评论 / 登录 / 会话一起涨上来），
  **升级 Workers Paid（$5/月）** 是最省事的解法：读 1000 万 / 月、写 100 万 / 月。

---

### 坑 23 ★ 首页改版：月序 / 百科专区 / 打卡（2026-11-11）

四个需求一起做的，改动集中在首页，但有几条约定以后别再踩：

**① 月序从当前月起（`11 → 12 → 1 … 10`）**
- 唯一实现：`assets/js/config.js` 的 `monthOrder() / monthRank() / monthYearOffset()`。
  月历、時間線、卡片、列表**四种视图共用**，排序函数是 `calendar-views.js` 的 `sortCyclic()`。
- `calendar.js` 以前先手搓 12 个月块、`initViews()` 又整块重渲染一遍（同一份 DOM 造两次），
  现在只保留后者；**不要**再把月块生成逻辑写回 `calendar.js`。
- `monthYearOffset(m)`：循环顺序里排在当前月之后的 1–12 月是**翌年**，月块 / 時間線 / 卡片 / 列表都会标「翌年」。
- 倒计时面板 `locateEvent()` 仍然靠 `.month-block[data-month]` 定位，月块顺序变了也不影响。
- **搜索框**：`search.js` 的 input 监听发现 `window.renderCurrentView` 存在就直接 return，交给
  `calendar-views.js` 里 120ms 防抖的那一份；别再写成 `addEventListener('input', window.runFilters)` ——
  那样绑的是旧的逐行显示 / 隐藏实现（会把新版 `display:grid` 的事件行强行改成 flex，闪一下再重渲染）。

**② 百科导链改站内（`/api/wiki` + `assets/js/wiki.js`）**
- 约定：**博客文章 Tags 里带「百科」= 百科条目**，不新增 Notion 属性；博客页 `/blog?tag=百科` 就是专区。
- 首页行为：事件名有站内条目 → **直接进 `/blog/<slug>`**；没有 → 才弹「知識卡」，站外（百度 / 维基）当兜底。
  `decorateWikiLinks()` 会给命中的事件名加 `.wiki-hit`（实线下划线 + 小蓝点）。
- ★ **匹配的坑（踩过）**：判断「标题以关键字结尾」不能写成
  `nt.lastIndexOf(nk) === nt.length - nk.length` —— 当 `nk` 比 `nt` 长时两边都是 `-1`，会误判成命中
  （「大晦日」匹配到「七夕」就是这么来的）。必须先判 `nk.length <= nt.length`。
- 标签匹配要**排除「百科」本身**：每篇条目都有这个标签，不排除的话任何名字里带「百科」的事件都会命中。
- ★ **Notion 的 multi_select 过滤要求选项已经存在**：还没有任何文章用过「百科」标签时，
  `filter: { multi_select: { contains: '百科' } }` 会直接 400（`multi_select option "百科" not found`）。
  这不是故障，`/api/wiki` 按「专区还空着」处理（`ok:true, items:[], note:'notag'`）；
  在博客里发第一篇带「百科」标签的文章时，Notion 会自动建出这个选项，接口随后恢复正常。
- ★ **这个接口别返回 5xx**：2026-11-11 实测，Pages 会把 Functions 的 5xx 换成平台自己的
  `error code: 502` 纯文本页（Content-Type: text/plain），前端根本拿不到 JSON，看起来就像接口挂了。
  所有「可预期的失败」一律 HTTP 200 + `ok:false`。
- `/api/wiki` 只做 isolate 缓存（5 分钟）+ 浏览器缓存（60 秒），**不要改成写 KV**（配额，见坑 22）。

**②.5 百科编辑器（发帖页第三种模式）的排版陷阱（2026-11-11 修）**
- `.wiki-ed-split` 必须是**固定高度 + `grid-template-rows: minmax(0, 1fr)`**，不能只写 `max-height`：
  行高按预览内容算，预览一长就把源码框一起撑高（失去内部滚动），再被 `.wiki-editor{overflow:hidden}`
  裁掉 —— 表现就是「滚不动」，连字统计 / 语法帮助 / 全屏那一条也一起看不见。
  窄屏（≤760px）才把高度交还给内容，源码框 `min-height: 360px`。
- 百科模式下 `#compose-content` 是**隐藏**的：所有插入入口（上传图片 / 视频 / 音频、图库、语法快插、
  站外粘贴、预览按钮）都必须走 `window.WikiEditor.insertAtCursor()`；写进隐藏框等于白传、发布还会丢。
- `i: / v: / a:` 这类媒体行由 `wiki-parser.js` 直接渲染成 `img / video / audio`，
  预览与文章页共用同一份实现，别再在页面侧另写一套解析。
- **右侧信息栏（`.wiki-rail`）必须自带滚动区**：它是 sticky，信息栏又经常比一屏高。
  三件套缺一不可 —— `max-height: calc(100vh - 140px)` + `overflow-y: auto` + `.wiki-rail > * { flex: 0 0 auto }`。
  少了最后一条，flex 列会把卡片压进 max-height，再被 `.wiki-rail-card{overflow:hidden}` 裁掉下半截
  （编舞 / 视觉 / 代表作品就是这么「消失」的，2026-11-11 修）。窄屏 ≤900px 要把三项都还原成 none/visible。
- **模板参数切分必须把 `<ref>…</ref>` 当整块**（`splitTopLevel`）：来源里常出现「レーベル | Polydor」
  或 `[url 标题 | 站点]` 这种竖线，按裸 `|` 切会把信息栏的值截断、后半截变成新参数 ——
  页面上就是半截 URL、裸 `[1]`、字段串行（2026-11-11 修）。外链标签里也允许成对 `[ ]`。
- 站徽用 `assets/img/hankike-avatar.jpg`（开源版里换成了占位图，自备一张正方形图替换即可），品牌名 **Hankike 百科**；
  版式来源声明写在 `.wiki-license` 里（`.wiki-disclaimer`），说明整体模仿萌娘百科、与其无隶属关系。
  这三处（站名 / 头像 / 声明）在 `functions/blog/[slug].js` 与 `wiki-preview.html` 各有一份，改要一起改。

**③ 纪念日打卡（`/api/checkin` + `assets/js/checkin.js`）**
- 首页独立一条「紀念日打卡 / CHECK-IN」（`#memorial-section` → `#memorial-list`），
  列**最近的 4 个**纪念日事件（标签含 `記念 / 纪念`，所以 `記念日` 与 `Perfume配信記念` 都算），
  点 `.ev-check` 开 `#evc-modal`：今日 / 累计 / 今年 / 我的天数 + 最近打卡 + 连续天数。
  ★ 不要改成「每个事件行都放一颗按钮」：Perfume 记念有几十条，会把整个日历铺满。
  **文章页不再有打卡**（2026-11-11 按要求挪到首页）。
- 事件身份 key = `ev:<月>-<日>:<事件名>`（写进 `checkins.slug`，和文章 slug 不会撞）；
  一天一条、按北京时间，靠唯一索引兜底；打卡成功后条上的按钮变「已打卡」。
- 每个事件行有锚点 `#ev-<月>-<日>-<evHash(事件名)>`：
  `evHash()` 在 `calendar-views.js` 和 `refs.js` **各有一份，必须保持一致**；
  `jumpToHash()` 负责滚过去闪一下，带 `#ev-` 进来会强制月历视图（别的视图没有这个锚点）。
- 游客身份是 `localStorage['ci_did']`；登录用户被封禁时 403；POST 另有 IP 限流。

**④ 版式（与 blog 对齐）**
- `index.html` 只留外壳；`assets/css/home.css`（导航 / 北京时间 / 百科书架 / 知識卡 / 私密卡 / 传送门）、
  `assets/css/calendar-views.css`（视图切换 / 月块 / 事件行 / 時間線 / 卡片 / 列表 / 筛选栏）。
  看板娘已于 2026-11-16 撤掉。
- **这些 id / class 是对外契约，别改名**：`#searchInput` `#themeToggle` `#filterState>#fs-pills`
  `#portals-container` `#beijing-time` `#authSection>#authInput`（验证按钮 id = `#vault-btn`）
  `#notion-loading` `#calendar-flow` `#no-results` `#event-count` `#view-seg`
  `.month-block[data-month]` `.month-list` `.event-item` `.day-label` `.event-name` `.empty-hint`
  `.day-btn` `.wiki-link[data-k]` `#site-footer`。
- 看板娘已于 2026-11-16 撤掉，`#mascot-container` / `#social-menu` / `#events-panel`
  不再是首页契约；相关脚本保留但不再加载，别再往首页加回来。
- **首页进场动画**：`assets/js/home-motion.js` 提供 `window.hmEnter(选择器, 间隔, 最多几项, 起始延迟)`，
  节奏跟 blog 的 `cardIn` / motion.js 的 `--e-out` 一致。首屏、切视图、百科书架 / 传送门加载完才调用；
  **搜索 / 标签筛选的重渲染不要调**（否则每敲一个字整页都在动）。动画结束后会摘掉 `.hm-enter` 并清掉
  `animation-delay`，否则 `animation-fill-mode:both` 的终帧会压住卡片 hover 的 transform。
- `.shake`（保险柜密码错误的抖动）必须挂在 **`#authInput`** 上：`vault.js` 给 input 加的类，
  以前 CSS 写成 `#authSection.shake`，所以从来没抖过。
- **顶部切换框**：基础项（首页 / 博客 / 百科 / KASHI）写死在 `index.html` 的 `#site-nav`；
  额外项由 `/api/teleport` 返回的 `nav` 字段决定（传送门库里的 `Nav` checkbox，勾上才加，按 URL 去重）。
  以后加子站页面不用改代码：传送门库加一行 + 勾 `Nav`。没建这个属性时全部 `nav:false`，顶栏保持原样。
  `.hm-nav` 在窄屏是横向可滚动的（`min-width:0` + `overflow-x:auto`），多加几项也不会把头部挤爆。
- **博客页顶部**（2026-11-11 重排）：导航做成和首页一样的 `.site-nav`（首页 / 博客 / 百科 / KASHI），
  原来的「百科」工具按钮已删除（进专区走顶栏或标签）；右侧工具条只剩
  `#view-seg-blog`（列表 / 瀑布分段）+ `#archive-btn`，统一 `.bt-tools/.bt-seg/.bt-btn` 样式。
  别再把 `#view-toggle` 那种「显示目标视图」的单按钮加回来（文案会跟当前状态打架）。

**⑤ 站内引用 / 自动标蓝（`assets/js/refs.js`）**
- 扫描范围：文章正文 `.article`、文章评论区 `.cmt-body` / `.cmt-sub-body`、
  用户主页的 `.u-bio` / `.u-cmt-body` / `.u-reply-body`（动态内容用 MutationObserver + `data-ref` 打标）。
- 写法：`av10088` / `BV…`（B 站）、`#41`（文章编号）、`[[标题]]`（文章 → 事件 → 用户依次解析）、
  `[[文章:…]]` / `[[事件:…]]` / `[[用户:…]]`、`@昵称`（用户主页）。
- 只改**文本节点**，`<a>` / `<code>` / `<pre>` 里一律跳过；不改 D1 里存的原文。
  文章 / 事件索引**按需加载**（正文没有 `[[` 或 `#数字` 就一个请求都不发）。
- 事件链接指向 `/#ev-<月>-<日>-<hash>`，hash 算法必须和 `calendar-views.js` 的 `evHash()` 一致。
- ★ 替换文本节点时，**链接之间的普通文字必须用 `text.slice(last, m.index)` 补回去**：
  漏掉这一句会出现「标蓝之后正文少了一截」（2026-11-11 实测踩过）。
- 语法速查在 `assets/js/blog-insert.js` 的 `SYNTAX` 数组里，加新语法记得同步那一份。

### 坑 24 ★ 百科批量写作：四个静默失败 + 静态缓存（2026-11-12）

批量写条目的流水线：`content/wiki/<slug>.wiki`（+ 同名 `.json`）→ `tools/wiki-batch.mjs` 体检
→ `--push` 走 `/api/blog` → `/wiki-preview.html?slug=<slug>` 或线上抽查。骨架和规范在
`content/wiki/README.md`，别再手写一份新模板。

- ★ 四个**静默失败**（页面看起来正常，内容其实丢了）：
  1. `<ref name="x" />` 出现在完整定义之前 → 角标直接不渲染（`renderInline` 里 `if (!nm || !ctx.refMap[nm]) return ''`）；
  2. 同一具名来源定义两次 → `addRef` 只认第一次，第二处的完整引文被丢弃（177 的 `president-manabe` 踩过）；
  3. 模板名拼错（`{{导航}}`）→ 只渲染成一枚 `.wiki-tpl-unknown` 黄色小标；
  4. `{{` / `<ref>` 没闭合 → 后面整段被当成参数或引文吞掉。
- 空章节（`== 专题 ==` 紧跟 `== 专题：… ==`）和缺引言段，渲染不报错、读者会懵；lint 会报 `H-EMPTY-SECTION` / `LEAD`。
- 批量推送要点：新建走 `POST /api/blog`（不带 `action`），覆盖走 `action:'edit'`；
  `loadTime` 必须比当前时间早 >1500ms，否则回「请稍候再提交」；命中敏感词返回 `needAck`，要带 `ack:'1'` 重发。
- ★ **静态资源是 `max-age=14400`（4 小时）**：改了 `assets/js/wiki-article.js` / `wiki.css` / 百科图片，
  引用处必须带版本号（`?v=`），否则用户浏览器继续跑旧脚本 —— 「百科里一点图片都没有」就是这么来的。
  页面本身（`functions/blog/[slug].js` 输出）是动态的，会立刻更新。
- 加新模板时必须同步 `tools/wiki-lint.mjs` 的 `KNOWN_TEMPLATES`，否则条目会被自己判成未知模板而挡住推送。

---

### 坑 25 ★ 写作台（2026-11-13）：发帖改成整屏，别再按老内联卡片改

发帖区现在默认进「专注模式」：`.cb-card.wr-focus` 固定铺满视口，三栏是
**目录 / 正文 / 发布设置**，参考知乎写文章、B站创作中心、百度百科编辑器。
内联卡片只是收起后的兜底，HTML 没有第二套编辑器。

- 版式在 `assets/css/write.css`，交互在 `assets/js/write-mode.js`；
  编辑器本体仍是 `blog-compose.js` / `blog-insert.js` / `wiki-editor.js`，**不要再复制一套**。
- ★ **滚动容器是 `.cb-body`，必须用 `.cb-card.wr-focus #compose-box > .cb-body` 这条选择器**
  （id + 3 class）压住基础样式 `#compose-box > * { overflow:hidden }` 的 id 权重；
  只写 `.cb-card.wr-focus .cb-body` 会被盖掉，整块内容在视口里被裁掉、滚不动。
  另外 `#compose-box` 在专注模式下要 `transition:none`，否则 `0fr → 1fr` 的展开动画
  可能停在行高 0。验收先量 `clientHeight`，再试 `scrollTop`。
- ★ **专注模式卡片 `z-index:90`**，不能随手改回 1000：动态照片面板是 400、
  B 站弹窗 1400、图库 100、预览 1500，压到 1000 会把动态照片 / 图库挡在写作台后面，
  表现就是「点了没反应」。站内 header 是 50、看板娘 40，90 仍能盖住它们。
- 关键 id 是对外契约：`#compose-title` `#compose-content` `#editor-container` `#wiki-editor`
  `#wiki-source` `#cb-more` `#cb-syntax` `#compose-err` `#tg-send` `#compose-cover`。
  工具条仍由 `blog-insert.js` 往 `.cb-tools` 里塞；**语法速查 / 预览要留在 `.wr-main`**，
  不能再按「最后一个 `.cb-more` 后面」插 —— 文章信息已经搬到右侧 `.wr-side` 了。
  `.cb-tools` 现在在 `.cb-editorwrap` 里、正文框上方（媒体 / 插入动作不再被底部折叠区挡住）。
- 切模式后刷新字数 / 目录 / Markdown 工具条，走 `blog-compose.js` 里
  `applyEditorMode()` 末尾的 `window.wrAfterMode`。**别改回给 `window.switchEditorMode` 套函数**：
  函数声明和 window 属性在部分浏览器里不是同一个绑定，实测会时灵时不灵。
- Markdown 工具条 `#md-bar` 只在文本模式显示；富文本用 wangEditor 自带工具条，百科用 WikiEditor。
  文本模式除了原有 H2/H3、粗斜体、引用、列表、链接，还下放了 H1 / 表格 / 代码块。
- 背景主题 `wr-theme-dog|chii|sanrio|perfume` 加在 `.cb-card` 上，变量与墙纸在 `write.css`；
  选择存在 `localStorage['wr:theme']`，默认线条小狗。四张图在 `assets/img/write/`：
  `bg-dog.jpg` / `bg-perfume.jpg` 来自千叶网，`bg-chiikawa.jpg` 来自 WallpaperAccess，
  `bg-sanrio.jpg` 来自 Sweezy Wallpapers；都只作个人站背景，别再压缩成更糊的版本。
  改主题时四套变量都要补齐，深色模式靠 `.dark .cb-card.wr-theme-*` 覆盖。
- ★ 主题名统一英文：Line Dog / Chiikawa / Sanrio / Perfume。切主题的交叉淡出用
  `.cb-card.wr-focus::after` 铺「上一张墙纸」再 `wrWallFade` 淡出（只动 opacity），
  `applyTheme()` 里写 `--wr-wall-prev`。初始化不播动画；`prefers-reduced-motion` 直接关掉。
- 发布格式 `#wr-tpl-list`（`write-mode.js` 的 `collectFormats()`）：自动扫描
  `window.allPosts` 里所有「前缀 #数字」摘要，按前缀分组；编号取该前缀最大值 +1，
  标签 / 投稿者取该前缀最新一篇。当前会认出「示例前缀 #104」、「另一个前缀 #005」、
  一生Perfume宣言 #010、心是冰冰的 #002。**不要硬编码人名**；以后发一篇
  「新前缀 #001」就会自动多一个按钮。编辑旧文章时整块隐藏，避免误改元数据。
- 自动草稿只写本机 `localStorage['wr:draft:<slug|new>']`，键在 `write-mode.js` 的 `draftKey()`。
  发布成功会先 `wrClearDraft()` 再 800ms 跳转；`skipNextSave` 用来防 `beforeunload` 把刚清的草稿写回来。
  草稿不参与发布，也不进 D1 / KV。
- 全屏预览 `#wr-pv-modal` 放在 `<main>` 里（不是 body）：`article-live.js` / `article-stack.js`
  的 MutationObserver 观察的是 `main`，放外面实况照片和堆叠相册不会渲染。
  文本模式预览已改成走 `markdownToHtml`（以前逐行套 `<p>`，markdown 全成裸文本）。
- 手动封面字段 `#compose-cover` 会随发帖请求发 `cover`；`functions/api/blog.js`
  的 `cleanCoverUrl()` 只收 `http(s)://` 或 `/` 开头，新建时优先于「正文第一张图」，
  编辑时留空则不覆盖原封面。详情 GET 也回 `cover`，供 `loadEdit()` 回填。
- 静态资源有 4 小时缓存：改 `write.css` / `write-mode.js` / `blog-compose.js` 必须同时升
  `blog/index.html` 里对应的 `?v=`，否则用户看到的还是旧版。
- ★ 性能（2026-11-14）：wangEditor 260KB 不再放 `<head>`，第一次切「富文本」时由
  `ensureWangEditor()` 加载站内 `assets/vendor/wangEditor.min.js`；`loadEdit()` 的 HTML 先存
  `setRichHtml()`，库到位再灌进编辑器，避免正文变空。二维码同样按需加载，
  `share.js` 不再预加载 Font Awesome（改用文字 / SVG 图标）。
  `study.js` 由 `blog.js` 的 `loadStudy()` 在点「学习」/ 悬停 / `?view=study` 时加载。
- ★ 博客列表 `GET /api/blog` 有 60 秒边缘缓存（`LIST_CACHE_KEY`，Cache API），
  评论计数和下架名单与文章列表并行查；发布 / 编辑 / 原位保存成功后 `purgeListCache()`，
  新文章不会等缓存过期。缓存响应是 `max-age=0, s-maxage=60`，浏览器不存旧列表。
- ★ 列表缩略图走 `wsrv.nl` 的 `w=480&h=720&fit=inside`（原图常 3–7MB，卡片只显示 112px），
  保留真实宽高比；`onerror` 回退原图。**不要改回固定 `480×320&fit=cover`**：
  瀑布流靠真实比例撑高卡片，全部裁成 3:2 后每张一样高，看起来就像普通三列网格。

### 坑 26 ★ 外观回归「墙纸 + 可读性」（2026-11-16）

- 2026-11-15 的全站液态玻璃 / 动态看板娘已全部撤掉：`liquid.css`、`liquid.js`、
  `mascot-live.css`、`mascot-live.js` 删除，`_middleware.js` 不再注入。
  原因：运行时扫描 + 大面积 `backdrop-filter` 在低配电脑上明显卡顿，半透明卡片
  叠墙纸后正文对比度不够；「自动适配」本身也制造了更多难排查的样式冲突。
- 现在只保留墙纸：`_middleware.js` 在公开页 `<head>` 注入内联脚本落 `data-wr-wall`
  + `appearance.css`，`</body>` 前加 `appearance.js`。入口在右上角账号胶囊菜单
  「外观 / 墙纸」；未登录点胶囊也先出菜单（登录 / 注册 + 外观）。
  `/admin`、`/messages` 不注入，菜单里也不会出现外观项。
- `wr:wall` 仍是唯一键，值 `none | dog | chii | sanrio | perfume |
  media-dawn | media-blue | media-dongzhi | media-lotus`。`wr:glass` 不再读取，
  旧值会被清掉；`wr:theme` 仍作为写作台兼容值同步。
- 墙纸画在 `body::before`，上面加 70%–82% 纸色遮罩；正文整篇 `main > article`
  用不透明 `--wr-paper` 纸张（含作者行、投票、评论），不再让文字直接压在墙纸上。
  百科页 `body.wiki-page` 保留自己的纸面。
- **列表页的纸要露出上沿（2026-12-12）**：`/blog` 这类「没有 `<article>`」的页面，
  纸就是 `main` 自己，而 `main` 从 `y=0` 起，上沿整块被 fixed 页头压住 →
  页头下面直接是一整片白，横幅悬在空白里，用户报「像是有 bug」。
  `appearance.css` 里用 `main:has(> #blog-banner)` 单独给 /blog 一条规则：
  `margin-top + padding-top` 之和仍是原来的 `pt-32`(128px)（内容一像素不动），
  只是把「页头留白」和「纸内留白」重新分配，纸的圆角/描边就露出来了。
  ★ 改 `pt-32` 或这两条数值时要一起改，否则 /blog 内容会上下跑；
  ★ 别把这条规则扩大成全局（其他列表页的 `main` 上边距各不相同，会顶到页头）。
- 写作台的 `applyTheme()` 与全站共用 `wr:wall`：四套文字配色按基础墙纸映射
  （Media 映射到最接近的一套），选 Media / Classic 时写作台也会换墙纸；跨切页
  用 `window.WR_APPEARANCE.apply()` 和 `wr:wallchange` 事件同步。
- 移动端外观面板是底部抽屉；桌面是右上角 368px 弹层；都不使用 `backdrop-filter`。
  缩略图在空闲时预加载，打开面板不会再先看到一片灰块。
- **缓存**：`appearance.css` / `appearance.js` / `account.js` 版本在 `_middleware.js`；
  `theme.js` / `share.js` 版本在各页 HTML 与 `functions/blog/[slug].js`。
- 不要再把看板娘 / 玻璃加回来；如确需视觉效果，先证明低配机器不掉帧、正文对比度达标。

---

## 十一、安全加固（2026-10-30）

> 起因：一次「访客能不能在 console 里搞事」的排查。
> 结论：**console 本身提不了权**（前端代码里没有任何秘密，能做的只是替你发请求），
> 但有三个问题的本质是**服务端主动把东西交出去**，已全部修掉。
> 前端只动了评论区的链接 / 图片渲染和两行提示文案，其余都在 `functions/`。

### 1. 删掉的端点（别再建回来）

| 端点 | 原来的问题 |
|---|---|
| `/api/debug` | **无任何鉴权**，明文返回 `TENCENT_LBS_KEY`，还拿你的 key 免费帮别人查 IP 归属地 |
| `/api/config` | **无任何鉴权**，把 Notion `CONFIG_DATABASE_ID` 整个库的 `Key → Value` 打平返回（存过密钥就是公开的） |
| `/api/migrate`、`migrate2`、`migrate3` | 鉴权是 `key !== (env.ADMIN_PASS \|\| '')`：**环境变量一旦缺失，`?key=` 空值直接放行**（已本地实测），能重跑 `INSERT OR REPLACE` 刷掉 `created_at` / 正文。都是一次性脚本，跑完就该删 |

★ `migrate4` **保留**：它是体检 + 补列口，线上还要用，而且它写的是正确的
`if (!env.ADMIN_PASS) return json({error}, 500)`。

### 2. 修掉的关键链路：匿名 SVG → 同源 XSS → 偷 `admin_token`

这条链原来四环全通，**不需要任何账号**：

1. `upload.js` 的 `GUEST_ALLOW` 里有 `svg` → 未登录也能传（3 次/小时/IP）；
2. 文件落到 GitHub 仓库，URL 是本站的 `/api/gh/<文件>.svg`；
3. `gh/[[path]].js` 按 `image/svg+xml` **同源直出**，直接在地址栏打开会执行里面内嵌的 `<script>`；
4. `_middleware.js` 的 CSP 是 **Report-Only**（只报告不拦截）+ 允许 `unsafe-inline`；
5. `admin.js` 的令牌存在 `localStorage['admin_token']`，JS 可读，12 小时内就是后台钥匙。

修法（双层）：

- `upload.js` 的 `GUEST_ALLOW` / `USER_ALLOW` **都不再有 `svg`**（站内所有 svg 都是仓库里的静态资源，
  不走上传）；MIME 映射里留着 `image/svg+xml` 也无害，白名单会挡掉；
- `gh/[[path]].js` 对 `.svg` 强制 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`
  —— 管的是**仓库里已有的历史 svg**，不影响 `<img src="...svg">` 的正常显示（子资源本来就不执行脚本）。

### 3. 逐个端点补的校验

| 文件 | 改动 |
|---|---|
| `tts.js` | 原来**只验 Referer**（客户端随便写），等于 `MIMO_API_KEY` 对外开放 → 改成必须登录 + 按 uid 每分钟 6 次；Referer 检查保留作纵深 |
| `track.js` | 原来无鉴权无限流，每次 GET 写一行 `visits` 并更新 `stats_daily`（D1 按行计费）→ 按「IP + 分钟」限 6 次，超了**静默返回 ok**（前端不关心返回值） |
| `blog.js` | `view` / `postvote` 是 `PUBLIC_ACTIONS`，但每次要「先 query 再 PATCH Notion」（Notion 限 3 req/s）→ 按 IP 分钟桶限流（view 20 / postvote 10），超了回 `{ok:true, throttled:true}` |
| `comment.js` | `bindavatar` 原来未登录会写 `n:<昵称>`，**任何人都能改别人那一行的头像** → 未登录回 `{ok:false, needLogin:true}`（200，不写库），并校验头像 URL 只收 http(s) / 站内路径 |
| `secret.js` | 原来完全没有限流，密码可以一直猜 → 同 IP 15 分钟错 10 次锁定；`SECRET_PASSWORD` 未配置时直接 500（不让「没配」变成「空密码可进」） |
| `user.js` | 公开主页原来把 `debug`（D1 报错原文 / Notion 状态码）一起返回 → 现在要 `?debug=1` **且**带有效 admin token 才回 |
| `comments.js` / `user.js` | 评论链接的协议过滤从**黑名单**（只挡 `^\s*javascript:`）改成**白名单**：只放行 `http(s)://` / 站内路径 / `#` / `mailto:`。黑名单能被 `java\tscript:` 绕过（浏览器解析 URL 会剥掉 tab，已实测）|
| `comments.js` | 评论图片行排掉 `//evil.com/x.png` 这种协议相对写法，并加 `referrerpolicy="no-referrer"`（图照常显示，但不把访客的 Referer 交给第三方图床）|
| `_headers` | 补全站 `X-Content-Type-Options` / `Referrer-Policy` / `X-Frame-Options` / `Permissions-Policy`（HTML 那条在 `_middleware.js` 里已有，这里是给静态资源兜底）|

★ 两条别改回去：
1. **`upload.js` 的白名单不要加回 `svg`**。要恢复必须同时满足「上传要鉴权」+「代理层强制 sandbox」；
2. **评论 / 资料页的链接协议必须是白名单**，黑名单挡不住 `java\tscript:` 这类变形。

### 4. 第二轮：后台令牌从 localStorage 搬进 HttpOnly cookie（2026-10-30）

> 这是第一轮之后**剩下最大的一块**：只要有任何一处 XSS，`localStorage['admin_token']`
> 就能被 JS 直接读走，而它 12 小时内等同于后台钥匙。

**新增 `src/adminauth.js`（共享模块，跟 `src/moderation.js` 同一套写法，不会被当成路由）**

| 导出 | 作用 |
|---|---|
| `ADMIN_COOKIE` | cookie 名：`admin_auth` |
| `adminTokenOf(request)` | 取令牌：**cookie 优先**，其次 `Authorization: Bearer`（兼容老的 curl / 没刷新的页面） |
| `adminAuthOk(env, request)` | 校验：对比 KV `admin_token` + `admin_exp` |
| `adminCookieHeader(request, token, maxAge)` | 下发 cookie：`HttpOnly; SameSite=Strict; Max-Age=43200`，https 下自动加 `Secure` |
| `clearAdminCookie(request)` | 退出登录时清掉（`Max-Age=0`） |

**改了哪些地方**

- `functions/api/admin.js`：登录成功**不再返回 `{token}`**，改成 `Set-Cookie`；新增 `?action=logout`（清 cookie + 删 KV 里的令牌）；
- `moderation.js` / `study.js` / `digest.js` / `user.js`：各自的 `authOk` 全部换成 `adminAuthOk`（不再各抄一份）；
- `assets/js/admin.js`：`token` 变量固定为空串（下面几十处 `'Bearer ' + token` 不用全改），
  加载时**主动 `localStorage.removeItem('admin_token')`**（老浏览器里那把钥匙 12 小时内还有效）；登录成功后只 refresh；退出改成先打 `?action=logout`；
- `assets/js/study-admin.js`：`tk()` 直接返回 `''`（后端看到空令牌就走 cookie）。

**本地实测结果**（mock KV 跑的，全部符合预期）

```
1 登录: 200 响应体: {"ok":true}                      ← 不再回 token
2 Set-Cookie: admin_auth=…; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure
3 响应体是否包含 token: false
4 带 cookie check:      {"ok":true}
5 旧 Bearer check:      {"ok":true}                  ← 兼容老调用方式
6 空 Bearer + 无 cookie: {"ok":false}
7 退出: 200 | admin_auth=; …; Max-Age=0; Secure
8 退出后旧 cookie check: {"ok":false}                ← KV 里的令牌也删了
```

★ 三条别改回去：
1. **登录接口绝对不要再把 token 写进响应体 / localStorage** —— 那样 cookie 就白做了；
2. `SameSite` 别放宽成 `None`（放宽就必须加 `Secure`，而且跨站请求会重新带上它，等于把 CSRF 口子打开）；
3. `logout` 除了清 cookie，**必须删 KV 里的 `admin_token`**，否则旧 cookie 还是能用到过期。

### 5. 顺带做的两件小事

- **CSP 先强制「零风险三条」**（`_middleware.js` 第 150 行附近，跟 Report-Only 那份并存）：
  `object-src 'none'; base-uri 'self'; frame-ancestors 'self'`。
  整份策略**还不能转正**：页面里大量内联 `<script>` / `onclick=`，而 `script-src` 还带着
  `'unsafe-inline'` / `'unsafe-eval'`（Tailwind CDN 依赖 eval），直接强制要么白屏、要么等于没拦。
- **`?pass=` 支持 `X-Admin-Pass` 头**（`study.js` / `digest.js` / `mediaclean.js` / `migrate4.js`）：
  头**优先**，query 作为兼容保留。理由是 query string 会进浏览器历史、Referer、Cloudflare 访问日志，
  请求头不会。外部脚本建议改成：
  ```bash
  curl -X POST -H "X-Admin-Pass: $ADMIN_PASS" "https://zhaosotsu.com/api/digest?action=send&kind=daily"
  ```

### 6. 第三轮：登录 / 注册 / 评论 / 翻译的限流（2026-10-30）

第一轮只补了「会被白嫖额度 / 会被刷库」的那几个接口，这一轮把审计中剩下的也补上：

| 文件 | 原来的问题 | 现在 |
|---|---|---|
| `auth.js` `action=signup` | **完全不限流**，一个 for 循环就能无限建号（每次都跑 PBKDF2 10000 轮 + 写 D1） | 每 IP 每小时最多 5 次注册请求 |
| `auth.js` `action=signin` | 只按**用户名**锁 10 次，换着用户名撞库完全不受影响 | 用户名锁（10 次/15 分钟）**+ IP 锁（20 次/15 分钟）**，任一超限就拦 |
| `comment.js` | 只有「蜜罐 + 页面加载满 1.5 秒」，脚本可绕 | 每 IP **3 秒 1 条 + 每分钟 8 条**（跟弹幕 / 私信同一套写法） |
| `translate.js` | 直接用 `DEEPL_API_KEY` 花钱，**完全对外开放、不限长度** | 每 IP 每分钟 30 次；单次 ≤ 50 段、≤ 2 万字符 |
| `repair.js` | 「登录且 verified」就能创建 Notion 页面 + 覆盖 D1 文章 | 改成只认 `adminAuthOk`（后台令牌） |
| `auth.js` 的 `blog_auth` cookie | 只有 `HttpOnly; SameSite=Lax`，缺 `Secure` | https 下自动加 `Secure`（本地 http 调试不加） |

实测（mock D1 / KV）：

```
注册：第 1–5 次 200，第 6 次起 429「注册太频繁」
登录（每次换一个用户名、密码全错）：第 1–20 次 401，第 21 次起 429   ← IP 锁生效，换名字也绕不过
```

★ 别改回去：**限流要按「用户名」和「IP」两道锁**。只按用户名锁，攻击者换用户名就绕过；只按 IP 锁，
同一个（学校 / 公司 NAT）出口下的所有用户会被一起误伤 —— 两道一起才是对的。

### 7. 还没做的（优先级从高到低）

1. **整份 CSP 转强制**：给内联脚本加 nonce（`_middleware.js` 注入时顺手替换 `<script>` → `<script nonce=…>`），
   再把 `'unsafe-inline'` / `'unsafe-eval'` 收掉。工作量大，但这是最后一道 XSS 兜底。
2. **`/api/repair.js`** 仍是「登录且 `verified` 就能创建 Notion 页面 + 覆盖 D1 文章」的一次性工具，
   建议跑完删掉，或改成只认 `adminAuthOk`。
3. **后台写操作的二次校验**（可选）：cookie 认证下，同站 XSS 仍然能代你操作后台。
    SameSite=Strict 已经挡住跨站，剩下只能靠「先消灭 XSS」—— 跟第 1 条是同一件事。



### 8. 第四轮：前端遗留密文 / 开放重定向 / 上传魔数（2026-11-11）

> 起因：一份**只读前端**的外部安全审查（只看得到 `assets/js/*.js`）。
> 它猜的六条服务端问题里，四条其实 10-30 那轮已经修过（见下面的复核表），
> 但前端确实还留了两处真问题；另外几条是「上一轮只做了半套」，这一轮补齐。

**真问题（已修）**

| 位置 | 问题 | 现在 |
|---|---|---|
| `assets/js/vault.js` | 顶部还留着整段 `ENCRYPTED_VAULT`（base64 密文）+ `decryptVault()` + **硬编码盐** `vault_salt_v1`（PBKDF2 10 万轮）。新版早就是 `POST /api/secret` 服务端校验，这段是死代码 —— 但被打包进前端 = 把「离线爆破场」公开 | 整段删除。另：`sessionStorage['vault_cache']` 存明文私密日历（任何 XSS / 共用电脑都能读）→ 只放内存（`window.__vaultItems`），刷新回锁；并在 DOMContentLoaded 里顺手 `removeItem` 清掉老访客残留 |
| `auth.js` 的 `back` | `login` / `callback` / `logout` 都把 `?back=` 原样拼进 302 的 `Location` → `back=//evil.com` 是**开放重定向**（钓鱼时地址栏还是自己域名） | 新增 `safeBack()`：只收以单个 `/` 开头的站内路径，拒 `//`、`/\`、反斜杠、控制字符；login 存 KV 前洗一次，callback / logout 再洗一次 |
| `auth.js` `action=logout` | GET 登出 —— 任意网页一句 `<img src="…?action=logout">` 就能把人登出（CSRF） | 改成**只认 POST**（GET 回 405），前端 `account.js` 新增 `window.accLogout()`：POST 完自己跳回原页并补 `authout=1`（评论区的「またね！」提示还在） |
| `secret.js` | 口令用 `!==` 比较（JS 字符串比较遇首个不同字符就返回，理论上可按时延逐位猜） | 新增 `safeEqual()`：两边先 SHA-256 再按字节异或累加；响应统一带 `Cache-Control: no-store`，429 带 `Retry-After: 900` |
| `upload.js` | 扩展名 / MIME 都是**客户端说了算**，`index.html` 改名 `a.png` 就能过白名单（上一轮只挡了 svg） | 新增文件头（魔数）校验 `magicOf()` / `sniffProblem()`：先拒「内容像 HTML/SVG/XML/脚本」的，再按图片 / 音视频 / PDF / 压缩包分别核对魔数。判据故意宽松一档（图片只要像任意一种图片就过），避免误杀「手机把 png 存成 jpg」 |
| `api/lib/[[path]].js` | 白名单只锚定前缀，`katex@0.16.9/dist/../../某包` 在正则里照样合法；到 jsDelivr / unpkg 会被规范化成上游根 → 等于**能拉 npm 任意包的开放代理** | 正则之前先做路径检查（`..` / 反斜杠 / 冒号 / 开头斜杠 / 编码的 `%2e %2f %5c %00` 一律 400），只允许 GET / HEAD，响应补 `nosniff` |
| `ai.js` | 只有「每 uid 每分钟 15 次」，挡不住「一天慢慢烧」；ASR 收 base64 音频、输入不设上限 | 加**每 uid 每日 300 次**（KV `rl:aid:<uid>:<UTC 日>`，TTL 2 天）；ASR base64 ≤ 14MB；对话 ≤ 100 条、正文合计 ≤ 6 万字符 |

**复核：审查里「需要服务端确认」的六条**

| 审查猜的 | 实际 |
|---|---|
| `/api/upload` 匿名可写、不验登录 | 有登录态判断（`isGuest`）、三档限流（未登录 3 次/小时、登录 20、已认证 300）、白名单里**没有 svg / html**；本轮再补魔数 |
| `/api/secret` 无限重试 | 早就有：同 IP 15 分钟错 10 次锁定；本轮补恒定时间比较 |
| `comment.js` 信 body 里的 uid | `updateProfile` / `bindavatar` 都只用 `session.uid`，未登录 `bindavatar` 回 `needLogin` 不写库 |
| `admin.js` 未登录回 200 | `if(!(await authOk())) return json({error:'未授权'},401)`，除 `login/logout/check` 外全要令牌 |
| `lib` 代理任意包 | 有 `ALLOW` 白名单（katex / mermaid / xlsx / highlight.js / @highlightjs）；本轮补穿越检查 |
| `gh` 会吐 GitHub token | `gh/[[path]].js` 走 `raw.githubusercontent.com` **匿名读**，不碰 `GH_TOKEN`；只有 `upload.js` 写仓库时才用，且不下发 |

**还没做的（本轮明确不碰）**

1. **CSP 收口**：仍是「Report-Only 一份 + 强制 `object-src/base-uri/frame-ancestors`」。
   全站大量内联 `onclick` / `<script>`，直接强制会白屏；要按第 7 节第 1 条走 nonce 改造。
2. **评论归属地公开展示**（「来自 浙江 / 新加坡」）：审查建议只对站主可见。
   **保留公开显示** —— 站长 2026-11-11 明确表态：内地网民早已习惯「IP 属地」展示，这是社区惯例、不是漏洞（privacy.html 已写明会收集 IP）。以后别再按「隐私建议」把它删掉、也别改成「仅站主可见」。
3. **`/api/secret` 改「只发短期 token、内容每次现取」**：本轮不需要 —— 明文已经不再落盘（只活在内存），
   再加 token 反而要前端多一次请求。等以后真要做「刷新保持解锁」时再一起上。
