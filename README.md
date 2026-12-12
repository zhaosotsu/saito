# zhaosotsu.com

个人站 [zhaosotsu.com](https://zhaosotsu.com) 的完整前端与后端源码。纯 HTML / CSS / JS，无框架无构建，
后端是 Cloudflare Pages Functions，数据走 Notion（文章元数据）+ D1（正文 / 用户 / 评论 / 访问）+ KV（会话 / 缓存）。

> 这是**一个真实站点的源码**，不是通用脚手架。站点处于「コールドスリープ中」，日常是日历 + 博客 + 百科 + 若干小工具的合体。

## 这个仓库里有什么

| 模块 | 说明 |
|---|---|
| 首页 `/` | 日历（事件从当前月起顺次排）、四种视图、搜索、标签筛选、打卡、倒计时、看板娘 |
| 博客 `/blog` | 发文、文章列表（置顶 / 标签云 / 搜索 / 归档）、评论楼中楼、点赞踩、浏览量去重 |
| 文章页 `/blog/<slug>` | 服务端渲染，正文三层取（D1 → KV → Notion blocks），支持代码 / 数学 / 视频 / 音频 / 弹幕 |
| 百科专区 | 打「百科」标签的文章自动套用复刻百科版式，自带 wiki 语法解析器与双栏编辑器 |
| 后台 `/admin` | 发文、文章管理、评论审核、敏感词、IP 封禁、站点设置、日报 |
| 活动页 | `/awards` 年度评选、`/xmas` 期许墙（写入 D1，无需登录） |
| 工具页 | 八字排盘、CSV→XLSX、MP3→Base64、Mermaid 思维导图 |
| 用户系统 | 注册 / 登录 / 私信 / 主页，cookie 会话存 KV |

后端约 1.1 万行（51 个文件），前端脚本约 2.9 万行（73 个文件），样式 3.6 千行（10 个文件）。

## 目录

```
functions/          Pages Functions（路径即接口）
  _middleware.js    全站前置：IP 封禁、鉴权、注入脚本与样式、活动素材
  api/*.js          各接口
  blog/[slug].js    文章详情页（服务端渲染）
src/                跨路由共享模块（不被当成路由）
  moderation.js     敏感词 / 审核
  ipban.js          IP 封禁（KV 单键清单）
  rl.js             限流
  digest.js         日报 / 周报
  webhook.js        通报推送（企微 / 飞书 / Slack / 钉钉 / 通用 JSON）
  adminauth.js      后台令牌（HttpOnly cookie）
assets/
  js/               70+ 前端模块，按页面拆
  css/              设计体系与各页面样式
  vendor/           第三方库（wangEditor、qrcode，含 LICENSE）
  img/ img/wall/ img/write/  占位图（见「脱敏说明」）
content/wiki/       百科条目写作规范与模板
tools/              本地批处理脚本（wiki 推送 / 体检 / 出图）
ARCHITECTURE.md     站点架构与「已知的坑」，2,200 行，改代码前先读
```

## 本地开发

没有构建步骤，`wrangler` 直接起服务。D1 / KV 用本地模拟，不给绑定也能跑（涉及数据的功能会降级）。
仓库根的 `wrangler.toml` 只声明了 `name` / `compatibility_date` / 输出目录，**fork 后把 `name` 改成你自己的项目名**。

```bash
# 1) 起服务
npx wrangler pages dev . --port 8788 --ip 127.0.0.1 --d1=DB=homepage-local

# 2) 首次想带一行本地数据的话，另开一个终端
npx wrangler d1 execute DB --local --command "SELECT 1"
```

打开 `http://127.0.0.1:8788`。Tailwind 走 CDN，**断网时页面会退化成无样式**，这是预期行为，不是 bug。

## 环境变量

全部配在 Cloudflare 控制台 → Workers & Pages → 选本项目 → Settings → Variables and Secrets
（Production / Preview 各配一次，**保存后必须 Retry deployment 才生效**）。
本地调试写进项目根目录 `.dev.vars`（已 gitignore）。

**一个都不配也能跑**，只是对应功能不可用。

| 变量 | 必需 | 用途 |
|---|---|---|
| `IKEMEN_NOTION_TOKEN` / `NOTION_TOKEN` | 是 | Notion Integration Token，全站共用 |
| `BLOG_DATABASE_ID` | 是 | 文章元数据库 |
| `COMMENT_DATABASE_ID` | 建议 | 评论库 |
| `FOOTER_DATABASE_ID` | 可选 | 页脚 |
| `IKEMEN_DATABASE_ID` / `TELEPORT_DATABASE_ID` / `CALENDAR_SECRET_DATABASE_ID` | 可选 | 语录 / 传送门 / 保险柜 |
| `CALENDAR_DATABASE_ID` | 可选 | 首页日历事件库（开源版从代码里挪出来的） |
| `QUOTES_DATABASE_ID` / `SOCIAL_DATABASE_ID` | 可选 | 语录库 / 社交链接库（开源版从代码里挪出来的；不配则返回空） |
| `KASHI_DB_ID` | 可选 | 歌词库 |
| `ABOUT_PAGE_ID` / `RULES_PAGE_ID` / `PRIVACY_PAGE_ID` / `TERMS_PAGE_ID` / `DISCLAIMER_PAGE_ID` / `CHANGELOG_PAGE_ID` | 可选 | 条款类页面存 Notion Page，不配则读本地兜底 |
| `GH_TOKEN` | 是 | 媒体上传用 GitHub 令牌（fine-grained，需 Contents 读写） |
| `GH_OWNER` / `GH_REPO` | 是 | 媒体仓库 |
| `GH_REPO_SPORTS` | 可选 | 运动会专用仓库 |
| `MEDIA_BASE` | 可选 | 媒体 URL 前缀，默认 `<当前域名>/api/gh`；**本地调试也建议配上线上域名**，否则插进正文的 URL 会写死 localhost |
| `SHORT_BASE` | 可选 | 媒体短链前缀，默认 `<MEDIA_BASE 站点>/m` |
| `ADMIN_PASS` | 是 | 后台密码 |
| `ADMIN_SECRET` | 建议 | 后台令牌签名盐 |
| `SECRET_PASSWORD` | 可选 | 首页「保险柜」口令 |
| `AUTHOR_NICK` / `AUTHOR_GITHUB` | 可选 | 站长身份（文章归属、认证徽章） |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 可选 | GitHub OAuth 登录 |
| `RESEND_API_KEY` + `ADMIN_EMAIL`（或 `MAIL_TO`） | 可选 | 敏感词通报邮件，**必须成对**；`MAIL_FROM` 不填则用 `onboarding@resend.dev`（只能发给账号本人） |
| `MOD_WEBHOOK_URL` | 可选 | 通报机器人 Webhook（企微 / 飞书 / Slack / 钉钉自动适配格式） |
| `TENCENT_LBS_KEY` | 可选 | IP 归属地（ip2region 兜底） |
| `TIANDITU_KEY` | 可选 | 天地图 Key |
| `DEEPL_API_KEY` | 可选 | 翻译 |
| `MIMO_API_KEY` | 可选 | AI 助手 / TTS |
| `TURNSTILE_SECRET` | 可选 | 后台登录人机验证 |

绑定：`DB`（D1）、`BLOG_KV`（KV）。

## 数据

- **文章元数据在 Notion**，正文在 D1，正文读不到时回落到 KV 副本，再回落到 Notion blocks。
- **D1 表大多是懒建的**：`checkins` / `danmaku` / `messages` / `modlog` / `rl` / `study_scores` / `wishes`
  都是首次请求时 `CREATE TABLE IF NOT EXISTS`，不用去控制台手写 SQL。
- ⚠️ `articles` / `users` / `comments` / `visits` 四张核心表是**历史上手工建的**，仓库里没有迁移文件。
  列名从 `functions/api/blog.js`、`auth.js`、`comment.js`、`functions/blog/[slug].js` 里的 SQL 反推。
- KV 键位见 `ARCHITECTURE.md` 的「KV 键位」表（会话 `session:`、缓存 `post:`、媒体短链 `m:` 等）。

## 部署

1. Cloudflare Pages 关联本仓库，构建命令留空、输出目录 `/`。
2. 按上表配环境变量，绑定 D1 与 KV。
3. 推 `main` 即自动构建部署。
4. 首次部署后访问 `/admin`，用 `ADMIN_PASS` 登录。

## 脱敏说明

这个仓库是从私有仓库**新建的干净历史**（没有从原仓库克隆），并做了以下处理：

| 处理 | 内容 |
|---|---|
| 第三方版权素材**未收录** | 所有壁纸、头像、站徽、编辑页背景原图（含他人摄影作品与角色形象）替换为纯渐变占位图（`assets/img/wall/`、`assets/img/write/`、`assets/img/*.jpg`、`og.png`，共 24 张、113 KB） |
| 商用授权不明的字体**未收录** | `assets/fonts/*.ttf` 已移除，`read-mode.js` / `tts.js` 里的 `@font-face` 一并删掉，阅读字体回落到系统字体 |
| 第三方文章与引用**未收录** | `content/wiki/177.*`（12 万字的百科长条目）只保留了写作规范 `content/wiki/README.md` 与模板 |
| 第三方个人信息**已替换** | 年度评选名单（`award-data.js`）与「合格男朋友养成计划」人物卡（`kareshi.js`）里其他作者 / 公众人物的姓名与简介，换成了示例数据 |
| 个人邮箱**已清空** | 百科反馈邮箱置空（`FEEDBACK_MAIL` 为空时自动退回 `/messages`）；社交菜单里那个 Cloudflare 混淆链接（`/cdn-cgi/l/email-protection#…`，一步可解）解出来也是同一个邮箱，一并换成站内私信页 |
| 个人昵称**已从代码与文档里去掉** | 示例性注释、`/api/repair` 的默认作者参数、`ARCHITECTURE.md` 里的案例 |
| 媒体仓库名**参数化** | `live-inserter.js` 的 `LP_CDN` 改为 `OWNER/MEDIA_REPO` 占位 |
| 硬编码的 Notion 库 ID**参数化** | 原来写在 `api/notion.js` / `api/site-config.js` 里的三个库 ID，改成 `CALENDAR_DATABASE_ID` / `QUOTES_DATABASE_ID` / `SOCIAL_DATABASE_ID` 环境变量 |
| Android 壳**未收录** | `android-app/`（Kotlin + Compose 原生壳）不在本仓库，需要的话可另开一个仓库 |
| 密钥**从未进入本仓库** | 原私有仓库的历史里有过一个 Notion Token，本仓库是全新历史，不含任何密钥；`.dev.vars` 一直在 gitignore 里 |

站点品牌（域名、站名、`AUTHOR_NICK` 之类）保留原样——这是这个站点的身份，不是需要脱敏的数据。

## 已知限制

- 没有自动化测试，改动靠本地起服务 + 真机浏览器验证。
- 核心四张 D1 表没有迁移文件（见上）。
- 百科条目内容不在仓库里（正文在 D1 / Notion），只有写作规范和模板。
- `assets/js/blog-gallery.js` 一类历史遗留文件仍在，实际生效的是 `blog-ui.js`。

## 文档

- [`ARCHITECTURE.md`](ARCHITECTURE.md) —— 站点架构、数据归属、**已知的坑**。改代码前先读，能省很多时间。
- [`content/wiki/README.md`](content/wiki/README.md) —— 百科条目写作与准确性规范。
- [`tools/README.md`](tools/README.md) —— 本地批处理脚本。

## 贡献者

| 贡献者 | 参与 |
|---|---|
| **zhaosotsu** | 站长。设计、前端、后端、内容与运维 |
| **Gemini** | AI 助手，参与代码撰写与方案讨论 |
| **Qwen** | AI 助手，参与代码撰写与方案讨论 |
| **DeepSeek** | AI 助手，参与代码撰写、重构与文档整理 |

站点的代码、设计与内容，是站长和上面几个 AI 助手在 2026 年多轮迭代中一起做出来的。
欢迎通过 issue / PR 参与。

## 许可

- 代码：MIT，见 [LICENSE](LICENSE)。
- 站点上的原创文章、图片等内容版权归作者所有，**不在本仓库的许可范围内**。
