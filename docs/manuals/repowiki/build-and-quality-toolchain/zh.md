---
book: repowiki
chapter: build-and-quality-toolchain
locale: zh
order: 10
title: "构建、部署与质量工具链"
summary: "从本地预检到 Pages 发布，说明运行环境、构建产物、测试、预览和故障定位。"
---

> 构建日志中的阶段名指明了出错的位置。资源清单、静态 HTML 与线上 API 地址各有独立的检查入口。

## 工具链总览

`pnpm build` 触发生命周期钩子 `prebuild`，依次生成依赖资源、校验内容、生成繁中，再调用 Astro。生产入口 `pnpm release:build` 额外检查 Git 基线、运行测试、注入正式服务地址并审计输出。CI 中的普通构建仅覆盖其中一部分。

```text
release-build.mjs
  -> generate-traditional-chinese.mjs -> run-tests.mjs -> check-ui-icons.mjs
  -> build-online.mjs -> pnpm build (prebuild -> astro build) -> dist
                      -> audit-online-build.mjs
```

Astro 使用 `output: 'static'`。动态请求见 [边缘函数](/zh/docs/repowiki/edge-functions-and-apis/)，输入模型见 [实体注册表](/zh/docs/repowiki/content-model-and-registry/)，搜索产物见 [索引分片](/zh/docs/repowiki/search-and-index-shards/)。

## 脚本与工具职责

| 模块 | 职责与接口 |
| --- | --- |
| `package.json` | 生命周期入口（`predev`, `prebuild`, `pretest`, `precheck`） |
| `.github/workflows/ci.yml` | PR 与主干的 14 步验证 |
| `.github/workflows/sync-contributors.yml` | 定时读取 Git 历史和 GitHub 身份 |
| `astro.config.mjs` | 配置静态输出、缓存、端口、Astro 集成与 Vite 插件 |
| `scripts/release-build.mjs` | 编排四个子进程及两次基线检查 |
| `scripts/check-node-version.mjs` | 导出版本与断言: `requiredNodeVersion`, `assertNodeVersion` |
| `scripts/release-baseline.mjs` | 比对分支、远端与本地状态: `assertReleaseHead`, `checkReleaseBaseline` |
| `scripts/generate-traditional-chinese.mjs` | 从简中内容和手册生成台湾、香港繁中版本 |
| `scripts/run-tests.mjs` | 收集并执行测试: `tests/*.test.mjs` |
| `scripts/check-ui-icons.mjs` | 将源码中的引用与图标注册表比对: `siteIcons` |
| `scripts/build-online.mjs` / `scripts/audit-online-build.mjs` | 注入正式配置后构建并检查 HTML 与文件预算 |
| `scripts/workspace-boundary.mjs` | 隔离工作区的开发中间件、CSP 与调试路由 |
| `scripts/thumbnail-integration.mjs` / `scripts/generate-thumbnails.mjs` | Astro 钩子驱动多宽度 WebP 与清单生成 |
| `src/lib/imageAssets.mjs` | 按清单为页面选择缩略图 |
| `scripts/dev-online.mjs` / `scripts/dev-tunnel.mjs` | 线上接口集成预览与 HTTPS 隧道 |
| `scripts/validate-content.mjs` / `scripts/check-docs.mjs` | 校验实体关系、画廊记录、手册与文档链接 |
| `scripts/audit-pages-assets.mjs` | 核算文件数与单文件大小 |
| `scripts/audit-lyrics-timestamps.mjs` / `scripts/fetch-lyrics-timestamps.mjs` | 歌词时间戳审计与采集 |
| `scripts/search-index-integration.mjs` / `scripts/eval-search-harness.mjs` | 打包搜索分片并检验查询结果 |
| `scripts/sync-contributors.mjs` | 解析提交历史、补全贡献者身份并分批同步 |
| `scripts/check-tiptap-compatibility.mjs` | 比较编辑器序列化前后的渲染 |
| `scripts/sync-ui-tokens.mjs` | 同步设计令牌快照、字体与版本参数 |
| `scripts/v3/check-built-links.mjs` | 在构建后的文件树中解析站内链接 |

## prebuild 执行顺序

`package.json` 将前十二个命令以 `&&` 串联。任一步骤失败都会在 Astro 编译前结束进程。可单独重跑日志中第一个失败的命令。

| 顺序 | 命令 | 检查内容与产物 |
| --- | --- | --- |
| 1 | `node scripts/check-node-version.mjs` | 比对运行中的 Node 与固定版本 |
| 2 | `node scripts/sync-support-catalog.mjs` | 同步支持目录，确认目录可写 |
| 3 | `node scripts/generate-support-qr.mjs --check` | 比对二维码尺寸与内容 |
| 4 | `node scripts/sync-traditional-definition.mjs` | 同步简繁转换词表 |
| 5 | `pnpm build:site-components` | 编译共享 UI 组件 |
| 6 | `node scripts/build-game-ui.mjs` | 构建游戏前端资源 |
| 7 | `pnpm build:editor` | 编译编辑器插件与工作台 |
| 8 | `pnpm validate:content` | 检查内容契约并输出报告 |
| 9 | `pnpm i18n:generate` | 生成繁体中文: `zh-tw`, `zh-hk` |
| 10 | `pnpm gallery:entities:check` | 对照画廊实体清单 |
| 11 | `pnpm gallery:imports:check` | 对照导入清单，过期时重新生成 |
| 12 | `pnpm gallery:publication:check` | 对照发布清单，过期时重新生成 |
| 13 | `astro build` | 预检成功后进入 build 正文，写入: `dist` |

## Node 版本校验与工作区边界

`assertNodeVersion(version = process.versions.node)` 比较去空白的 `.node-version`，不匹配时报 `required by .node-version`。`checkNodeVersion()` 通过后打印 `[node-runtime]` 与 `process.execPath`。CI 安装后仍复核版本，在线构建、发布和贡献者同步共用此检查。

`workspace-local-boundary` 通过 Vite 的 `configureServer` 挂载。私有开关为字符串 `true` 时，用 `workspaceAccountRegistry(process.env)` 解析 API、Wiki、Companion。缺失、非法和重复的地址分别报以下错误。

| 约束 | 配置与诊断 |
| --- | --- |
| 双开关 | `WORKSPACE_ISOLATED=true`, `PUBLIC_WORKSPACE_ISOLATED=true` |
| 必填地址 | `PUBLIC_WORKSPACE_API_ORIGIN`, `PUBLIC_WORKSPACE_WIKI_ORIGIN`, `PUBLIC_WORKSPACE_COMPANION_ORIGIN` → `Missing workspace origin` |
| 地址格式 | `http://127.0.0.1:port`，无凭据、额外路径、查询或片段: `Invalid workspace loopback origin` |
| 唯一性 | 三个不同的 origin: `Workspace service origins must be distinct` |
| 端口示例 | Wiki / Companion / API: 18000 / 18001 / 18002（integration: 18440 / 18444 / 18441） |

中间件一次构造 CSP，响应头加 `X-Workspace-Environment: isolated-local`。默认源和基础 URL 限同源，禁用 object。脚本允许本地开发所需的 inline、eval 与 API，样式允许 inline，字体允许 data，图片允许 data、blob 和登记的 origin。媒体和 worker 可用同源与 blob，连接允许服务 origin 与对应的 WebSocket，表单和 frame 使用可信源。测试检查关键指令不含通配或笼统的 `https:`。

海报、仪表盘、版本和公告预览使用内存状态与 `no-store`。向 `/__local__/dashboard/version` POST 时要求 `Origin` 为 `registry.wiki`。五语活动、系列页面的 GET 发往 API 的 `/__local__/render` 加原路径，404 或异常调用 `next()`。

## 发布构建与线上审计

### 双基线与发布元数据

`release-build.mjs` 先检查 Node。若 `CF_PAGES_BRANCH === 'main'` 或指定 `--production`，在四个子任务开始与结束时分别确认基线。每个任务以 `spawnSync(process.execPath, args)` 运行，继承环境与标准流，失败时退出码为 `result.status ?? 1`。

`assertReleaseHead` 比较 HEAD、远端 main、构建提交和分支。Git 命令以 `-c core.fsmonitor=false` 运行。分支优先取 Pages 变量，否则取当前分支；构建提交取 `CF_PAGES_COMMIT_SHA` 或 HEAD。`git ls-remote origin refs/heads/main` 获取即时基准，`git status --porcelain` 必须为空。开始时记录提交，结束时读取并比对，变更时报 `Source changed during build.`，成功后写版本标记。

### build-online.mjs 的配置覆写

脚本复制 `process.env` 并覆写以下键，以 `pnpm build` 生成静态资源，成功后动态导入 `audit-online-build.mjs`。本地 fixture 的服务地址因此不会写入线上产物。

| 变量 | 值 |
| --- | --- |
| `PUBLIC_SITE_URL` | `https://kamitsubaki.wiki` |
| `PUBLIC_EDITOR_ENABLED` / `PUBLIC_EDITOR_LOCAL` | `true` / `false` |
| `PUBLIC_EDITOR_API_BASE`, `PUBLIC_ARTICLE_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_GALLERY_API_URL`, `PUBLIC_COMMUNITY_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_AI_OBSERVER_API_BASE`, `PUBLIC_SUPPORT_API_BASE`, `PUBLIC_COLLABORATORS_API_BASE` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_EVENTS_API_BASE` | `https://kamitsubaki-events-api.apikatsuwiki.workers.dev` |

### 审计断言与预览模式

脚本逐一读取五种语言的编辑器、文章投稿和十个工作流页面。编辑页必须启用投稿、关闭本地模式、指向线上 API，且不出现 `ve-pr-unavailable`；投稿页校验 `data-article-api`。画廊、照片管理、分类、媒体、创作者、编年史投稿、活动列表/申请/阅读和系列阅读的 `data-api` 均须匹配，页面 API 属性不能含回环地址。简中首页不得加载编辑器，简中编辑页须引入 `/_editor/workbench.js`。最后递归统计 `dist`，超过 20000 个文件即失败。

在功能分支运行 `pnpm build:online` 可单独审计。直接运行发布脚本且未请求生产模式时跳过基线；显式生产模式要求干净的 main 与远端一致。

## 环境变量与配置

| 配置 | 使用方与默认值 |
| --- | --- |
| `.node-version`, `engines.node`, `packageManager` | Node 24.22.1（≥24.22.1, <25）, `pnpm@11.1.1` |
| `CF_PAGES_BRANCH`, `CF_PAGES_COMMIT_SHA`, `--production`, `--final` | 判定发布模式、源提交与最后一次基线检查 |
| `PUBLIC_SITE_URL`, `NODE_ENV` | Astro 优先取进程变量中的站点 URL，再取 `loadEnv`（默认 production），最后用 `productionOrigin` |
| `WIKI_ASTRO_CACHE_DIR`, `VITE_CACHE_DIR` | 分别传给 Astro 与 Vite 的 cacheDir，避免并行实例争用 |
| `ONLINE_INTEGRATION`, `PORT`, `allowedHosts` | 在线模式严格使用 4322，隧道脚本默认 4321。Vite 允许开发域名 `dev.kamitsubaki.wiki` |
| `KAMITSUBAKI_DEV_TUNNEL_TOKEN_FILE` | 默认取用户目录下的令牌文件: `.cloudflared/kamitsubaki-local-dev.token` |
| `PAGES_MAX_FILES`, `CLOUDFLARE_PAGES_MAX_ASSET_BYTES` | 资产审计的文件数配置与单文件大小常量，默认 20000 与 25 MiB |
| `WIKI_BACKEND_CHECKOUT` | 可选后端 checkout，否则依次检查相邻的 backend 和 kamitsubaki-wiki-site-backend |
| `CONTRIBUTORS_API_BASE`, `CONTRIBUTORS_COMMIT_BASE_URL`, `CONTRIBUTOR_SYNC_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPOSITORY` | 贡献者同步服务、提交链接、鉴权与身份查询 |
| `PUBLIC_GALLERY_R2_URL` | 相册公共资源基址 |

## 构建产物与输出位置

| 位置 | 内容与读取方 |
| --- | --- |
| `dist` | 五语静态 HTML、CSS、JS 和公开图像，由 Pages 托管 |
| `.local/release-start.json` / `dist/.well-known/wiki-release.json` | 起点 commit 与正式版本标记（version、commit、branch、builtAt、includes） |
| `docs/v3/reports/validation.json` | 内容校验报告与错误、警告 |
| `public/thumbnails/<hash>-<width>.webp` | 原图的多宽度衍生文件 |
| `.cache/image-thumbnails/manifest.json` | 构建与页面共用的图像清单 |
| `node_modules/.astro/kamitsubaki-thumbs/` | 持久缓存: `manifest.json`, `files/` |
| `public/_editor/workbench.js` | 编辑页面专用包 |
| `public/ui-tokens.css` | CSS 的 SHA-256 前 12 位用作两个游戏 HTML 的版本参数 |
| `public/_routes.json`, `public/_headers` | Functions 的请求路由与 Pages 响应头 |
| `node_modules/.vite-online` | 在线集成预览专用 Vite 缓存 |

静态部署没有常驻 SSR 进程。浏览器对象、SSE、WebSocket 与重型交互模块应在客户端入口或交互后初始化，避免构建时依赖浏览器 API，或让阅读页承担编辑器资源开销。

## Cloudflare Pages 与预览部署

Pages 提供静态文件，`public/_routes.json` 将 Pagefind 片段、文章与社区动态 sitemap、文章阅读、活动与系列路由交给 Functions。扩展分支另有 Nearby 与高德地图代理，其路由、运行时绑定和开发代理设置取决于部署版本。当前基线的 Vite 代理为 `visualExplorerProxy()`。

扩展分支中，高德代理从 `AMAP_JS_KEY` 与 `AMAP_SECURITY_CODE` 读取运行时绑定，验证同源请求和公开 key，为许可的上游路径设置 `jscode`。就绪检查成功返回 204，非 GET 返回 405，来源或 key 无效返回 403，未知路径返回 404。上游重定向转为 502，不转发 Location 或 Set-Cookie。部署排查应分别核对页面的 `PUBLIC_AMAP_KEY` 与 Worker 绑定。

| 入口 | 行为 |
| --- | --- |
| `pnpm dev` / `pnpm preview` | 本地开发服务器 / 查看已构建的站点 |
| `pnpm dev:editor` | 使用本地编辑器与独立配置，监听 4358: `astro.editor.config.mjs` |
| `pnpm dev:online` | 正式服务地址、关闭本地编辑器模式，监听 `127.0.0.1:4322`，独立缓存并转发 SIGINT、SIGTERM 及退出码 |
| `pnpm dev:tunnel` / `pnpm dev:https` | 仅运行隧道，或加 `--with-astro` 复用已监听的 Astro 端口或启动服务器 |

隧道脚本依次尝试 Homebrew、/usr/local 与 PATH 中的 cloudflared。令牌文件缺失时打印恢复命令并退出 1。默认映射由 Wiki 的开发域名指向 4321，Companion 的开发域名指向 4322。资产审计 `auditPagesAssets(outputDirectory, options)` 按顶层目录统计，列出最大文件，接近上限警告，超限设置退出码 1。

## 缩略图与 Astro 集成

Astro 在 `integrations` 注册 `thumbnails()`、`searchIndex()`、`pagefind()`。缩略图插件名为 `wiki-static-thumbnails`，其生命周期如下。

| 钩子 | 操作 |
| --- | --- |
| `astro:config:setup` | 用 `fileURLToPath(config.root)` 得到根路径，等待 `generateThumbnails({ root, log })` |
| `astro:server:setup` | 监听 public/images 下的 add、change、unlink，350ms 防抖后串行重建并发送 full-reload，出错写日志 |
| `server.httpServer` → `close` | 清理定时器与三个监听器 |

生成器递归扫描 `public/images` 中普通图片（jpg/jpeg/png/webp/avif/tif/tiff/gif）。无法读取、无尺寸或动画图片跳过。缓存键取 Sharp 版本、生成配方和输入内容的 SHA-256 前 20 位。按 EXIF 自动旋转（方向 5–8 对调宽高），将 96、192、480、960 与原宽取较小值并去重，禁止放大，以 quality 78、effort 4 写 WebP。默认并发 4，先写临时文件再 rename，遇 EPERM/EEXIST 清理临时文件。

清单含 `recipe` 与 `images`，图像项记录 `hash`、`width`、`height`、`bytes`、`variants[]`。键统一正斜杠，监听器使用带平台分隔符的绝对路径前缀。读取器根据 `mtimeMs` 更新内存，仅处理 `/images/`；`thumbnailUrl` 与 `thumbnailCatalog` 无可用变体时回退原图。手动恢复可停止 Astro，清理缩略图输出与缓存后运行 `pnpm images:generate`，保留原始图片。

## 测试体系与质量门禁

| 命令 | 检查范围与失败信息 |
| --- | --- |
| `pnpm test` / `node --test <path>` | 全套或单个 Node 测试；子进程状态写入 `process.exitCode` |
| `pnpm validate:content` | 实体注册表、分类树、事件、画廊与正文完整性。写出 validation.json |
| `pnpm docs:check` | 手册非空、章节顺序与五语一致性、迁移目标及本地链接；解析链接前剥离代码块 |
| `pnpm check:ui-icons` / `pnpm icons:generate` | 比对前端引用与 `src/lib/icons.mjs`，未登记项列路径和名称；后者生成图标 |
| `pnpm lyrics:timestamps:audit -- --strict` | 审计同步歌词，严格模式遇失败即非零退出 |
| `pnpm lyrics:timestamps:fetch` | 采集歌词，支持预演、刷新与按键限量查询: `--dry-run`, `--refresh-all`, `--list-only`, `--key=`, `--limit=` |
| `pnpm pages:assets:audit` / `pnpm check:online-build` | 资产预算 / 五语页面、API 和 workbench 检查 |
| `node scripts/v3/check-built-links.mjs` | 在实际输出中检查链接与资源路径 |
| `pnpm ui:tokens:check` / `pnpm ui:tokens:sync` | 检查或同步令牌快照、共享动效、字体与 OFL 许可 |
| `pnpm check:tiptap` | 比较渲染、受保护源码和领域节点可编辑性，输出 decision；支持 strict 与 JSON 报告 |
| `pnpm eval:search dist` | 验证索引结构、实体可见性与查询结果 |
| `pnpm check:mature-components` | 串联组件、游戏、支持目录等生成物的检查模式 |

`scripts/run-tests.mjs` 对 tests 下的 .test.mjs 排序，交给当前 Node 的 `--test`。后端就绪需存在 `src/editor/domain.js` 以及 0021、0023 两个文章迁移。缺少配套后端时跳过 creator-workflow-integration、article-associations、content-layout、entity-maintenance、community-locations 五项跨仓库测试；最后一项还需位置运行时生成物。网络、音频和搜索依赖可用确定性夹具隔离。

内容校验以 zh 为源执行 Zod schema，并比对分类元数据、角色/流派/标签/歌曲/活动类型词表、实体边、分类节点与 WikiLink 锚点。事件与图片还校验 ID、日期精度、原文语种、来源、上传人与路径；迁移需保持原正文哈希。歌词审计区分污染、时间戳格式、超出时长、日文段时间倒退、同语言容器重复和语言间时间戳不一致。采集按网易云预置编号、LRCLIB、网易云搜索、QQ Music、酷狗的顺序限速重试。

```bash
pnpm check:ui-icons
pnpm docs:check
pnpm lyrics:timestamps:audit -- --strict
pnpm test
pnpm build:online
pnpm pages:assets:audit
```

## CI/CD 与自动化

| 工作流 | 触发条件与执行环境 |
| --- | --- |
| `ci.yml` | 所有 PR，以及推送至 main 或 release/** 时运行；Ubuntu，contents: read |
| `sync-contributors.yml` | UTC 每日 03:17 或手动触发。main 上修改版本文件、版本检查、src/content、同步脚本或工作流本身也触发。完整检出历史 |

`verify` 依次使用 `actions/checkout@v7`、`pnpm/action-setup@v6`、`actions/setup-node@v7`，缓存 pnpm 并验证固定的 Node。以 `pnpm install --frozen-lockfile` 安装，随后检查令牌、图标、测试、Astro 类型、文档、严格歌词时间戳。构建步骤启用编辑器并设置线上 API，最后检查生成链接和 Pages 资产预算。分支的 PR 标签不会改变检查流程。

贡献者同步要求 `CONTRIBUTOR_SYNC_TOKEN`，缺失即输出 `::error::` 并退出。`contributor-history.mjs` 从 git log 提取提交、作者、时间、摘要和路径，按内容/功能分类，以 (commit, contributor, collection, entryId) 去重。`github-contributor-identity.mjs` 查提交和关联 PR，以 Map 缓存结果。无法解析时保留原身份；仅提交 provider 为 github、具有 githubLogin 和 github: 前缀 ID 的事件。`contributor-sync-client.mjs` 负责分批发送。

## 运维、安全与故障排查

`public/_headers` 设置一年 HSTS，不含 includeSubDomains，默认禁用摄像头、麦克风、定位、支付和 USB。管理台需要嵌入页面预览。内容渲染由 `wikiHtmlSchema` 和 `rehype-sanitize` 过滤，浏览器另用 DOMPurify。媒体 shortcode 先变成惰性占位节点，经 schema 清洗后才生成可信 iframe，随后执行 KaTeX、Shiki 和外链增强。

白名单保留 ruby、details、figure 等语义标签、wiki-speech 与媒体自定义节点、受限类名、歌词按钮、图片说明与加载属性、数学代码标记。原文的 script、style、iframe、object、embed、form、事件属性和内联样式会被剥离，id/name 加 wiki-content- 前缀。第三方许可存放在 `licenses/`。

发布前比对基线、五语编辑器、API、文件预算与重型资源的加载位置。若部署出现回归，可在 Pages 历史中恢复上一份通过 CI 与线上审计的部署；需修正源码时撤回问题变更，从一致的 main 重新构建。

### 故障排查表

| 现象 | 检查与处理 |
| --- | --- |
| `required by .node-version` | 用 pnpm node:check 比较版本和 execPath，选择固定版本并重启终端 |
| prebuild 或繁中生成失败 | 单步重跑失败命令，检查 frontmatter、generated 标记、源文件和陈旧清单 |
| 图标未登记或测试不稳定 | 检查 siteIcons；按测试文件复现，核对后端版本并改用确定性夹具 |
| Astro 成功但线上审计失败 | 核对生成 HTML 的 data-*-api、编辑器开关、首页与编辑页的 workbench 脚本，重新生成 dist |
| 文件数超额或最终基线失败 | 按目录统计文件，检查起始提交、远端 main 与未提交改动，纠正原因后重建 |
| Node 或 CI 内存不足 | 区分 Markdown、索引、图片、编辑器步骤的峰值，拆开高内存任务或降低并发 |
| CSP 拦截或 origin 异常 | 检查双开关、三个互异的回环地址，结合响应头与网络面板核对实际目标 |
| 隧道令牌缺失、502 或端口占用 | 核对令牌文件和隧道，直连 127.0.0.1:4321 验证上游是否监听 |
| 缩略图为空或不刷新 | 确认路径属于 public/images、350ms 防抖期已过、文件未锁定；按需重建清单 |
| HTML 被过滤或搜索无结果 | 对照 wikiHtmlSchema 使用 Markdown 或 shortcode；用 pnpm eval:search dist 检查生成索引 |
