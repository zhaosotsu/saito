# tools —— 本地批处理脚本（不进 Pages 运行时）

这些脚本只在本地跑，靠 HTTP 调站点接口，不会被部署。

## 配置

```powershell
Copy-Item tools/env.example .dev.vars   # 填 GH_TOKEN / 仓库名
```

`.dev.vars` 已在 `.gitignore` 里，不会被提交。脚本按
「命令行参数 → 环境变量 → `.dev.vars`」的顺序取配置。

## wiki-batch.mjs —— 百科条目批量体检 + 推送

条目源文件在 `content/wiki/`，正式正文在 D1。这个脚本把「检查 → 推送」串成一条命令：
先跑 lint，有错误就整条不推。

```powershell
node tools/wiki-batch.mjs                     # 只体检（不需要登录）
node tools/wiki-batch.mjs --only 179 --full   # 单条 + 全部提示
node tools/wiki-batch.mjs --push --dry        # 预演，不发请求
$env:BLOG_COOKIE="<blog_auth 的值>"
node tools/wiki-batch.mjs --push --limit 2    # 先小批量
```

| 参数 | 说明 |
|---|---|
| `--only a,b` | 只处理这几条 |
| `--limit N` | 最多推 N 条 |
| `--changed` | 只推内容有变化的（比对 `tools/out/wiki-pushed.json`） |
| `--ack` | 命中站内敏感词时自动带 `ack=1` 重发 |
| `--force` | 有 lint 错误也推（不建议） |
| `--delay 1500` | 每条间隔毫秒 |
| `--state` / `--base` / `--cookie` | 覆盖默认路径 / 站点 / 凭据 |

- 已存在的 slug 走 `edit`（覆盖正文），不存在走新建（Notion + KV + D1 一次写完）。
- 报告写 `tools/out/wiki-push-report.json`，指纹写 `tools/out/wiki-pushed.json`，两者都在 `.gitignore`。
- 条目写法和准确性规范见 [`content/wiki/README.md`](../content/wiki/README.md)。

### 为什么必须带 Cookie

`/api/blog` 的发文 / 编辑动作要求「已登录且已认证」的会话（`sess.verified`），
脚本拿不到服务端签发的会话，只能复用你浏览器里的 `blog_auth`。
登录站点 → DevTools → Application → Cookies → 复制 `blog_auth` 的值。
token 就是登录态，别贴进聊天、别提交。

## wiki-lint.mjs —— 百科 wikitext 体检

被 `wiki-batch.mjs` 引用，也可以单独跑：

```powershell
node tools/wiki-lint.mjs --slug 177 --full
```

抓的都是「页面上看不出来」的失败：模板没闭合、`<ref>` 没配对、具名引用写在定义之前
（角标静默消失）、模板名拼错（变成黄色小标）、表格列数错位、空章节、缺引言段、
`.json` 与文件名不符、本地图片 404。规则表见 `content/wiki/README.md`。

## wiki-push.mjs —— 单条推送

`wiki-batch.mjs` 的早期版本，单条 `--slug` 推送；批量请用 `wiki-batch.mjs`。

## make-icons.ps1 / install-to-phone.ps1

- `make-icons.ps1`：从一张源图生成 PWA 需要的四种尺寸图标（`icons/`）。
- `install-to-phone.ps1`：把打好的 APK 装到通过 adb 连接的手机上（配合另一个仓库里的 Android 壳）。
