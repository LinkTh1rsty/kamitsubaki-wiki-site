---
book: "repowiki"
chapter: "build-and-quality-toolchain"
locale: "zh-hk"
order: 10
title: "構建、部署與質量工具鏈"
summary: "從本地預檢到 Pages 發佈，説明運行環境、構建產物、測試、預覽和故障定位。"
generatedFromHash: "417cc759857e79bc9b2d"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 構建日誌中的階段名指明瞭出錯的位置。資源清單、靜態 HTML 與線上 API 地址各有獨立的檢查入口。

## 工具鏈總覽

`pnpm build` 觸發生命週期鈎子 `prebuild`，依次生成依賴資源、校驗內容、生成繁中，再調用 Astro。生產入口 `pnpm release:build` 額外檢查 Git 基線、運行測試、注入正式服務地址並審計輸出。CI 中的普通構建僅覆蓋其中一部分。

```text
release-build.mjs
  -> generate-traditional-chinese.mjs -> run-tests.mjs -> check-ui-icons.mjs
  -> build-online.mjs -> pnpm build (prebuild -> astro build) -> dist
                      -> audit-online-build.mjs
```

Astro 使用 `output: 'static'`。動態請求見 [邊緣函數](/zh-hk/docs/repowiki/edge-functions-and-apis/)，輸入模型見 [實體註冊表](/zh-hk/docs/repowiki/content-model-and-registry/)，搜尋產物見 [索引分片](/zh-hk/docs/repowiki/search-and-index-shards/)。

## 腳本與工具職責

| 模塊 | 職責與接口 |
| --- | --- |
| `package.json` | 生命週期入口（`predev`, `prebuild`, `pretest`, `precheck`） |
| `.github/workflows/ci.yml` | PR 與主幹的 14 步驗證 |
| `.github/workflows/sync-contributors.yml` | 定時讀取 Git 歷史和 GitHub 身份 |
| `astro.config.mjs` | 配置靜態輸出、緩存、端口、Astro 集成與 Vite 插件 |
| `scripts/release-build.mjs` | 編排四個子進程及兩次基線檢查 |
| `scripts/check-node-version.mjs` | 導出版本與斷言: `requiredNodeVersion`, `assertNodeVersion` |
| `scripts/release-baseline.mjs` | 比對分支、遠端與本地狀態: `assertReleaseHead`, `checkReleaseBaseline` |
| `scripts/generate-traditional-chinese.mjs` | 從簡中內容和手冊生成台灣、香港繁中版本 |
| `scripts/run-tests.mjs` | 收集並執行測試: `tests/*.test.mjs` |
| `scripts/check-ui-icons.mjs` | 將源碼中的引用與圖標註冊表比對: `siteIcons` |
| `scripts/build-online.mjs` / `scripts/audit-online-build.mjs` | 注入正式配置後構建並檢查 HTML 與文件預算 |
| `scripts/workspace-boundary.mjs` | 隔離工作區的開發中間件、CSP 與調試路由 |
| `scripts/thumbnail-integration.mjs` / `scripts/generate-thumbnails.mjs` | Astro 鈎子驅動多寬度 WebP 與清單生成 |
| `src/lib/imageAssets.mjs` | 按清單為頁面選擇縮略圖 |
| `scripts/dev-online.mjs` / `scripts/dev-tunnel.mjs` | 線上接口集成預覽與 HTTPS 隧道 |
| `scripts/validate-content.mjs` / `scripts/check-docs.mjs` | 校驗實體關係、畫廊記錄、手冊與文檔鏈接 |
| `scripts/audit-pages-assets.mjs` | 核算文件數與單文件大小 |
| `scripts/audit-lyrics-timestamps.mjs` / `scripts/fetch-lyrics-timestamps.mjs` | 歌詞時間戳審計與採集 |
| `scripts/search-index-integration.mjs` / `scripts/eval-search-harness.mjs` | 打包搜尋分片並檢驗查詢結果 |
| `scripts/sync-contributors.mjs` | 解析提交歷史、補全貢獻者身份並分批同步 |
| `scripts/check-tiptap-compatibility.mjs` | 比較編輯器序列化前後的渲染 |
| `scripts/sync-ui-tokens.mjs` | 同步設計令牌快照、字體與版本參數 |
| `scripts/v3/check-built-links.mjs` | 在構建後的文件樹中解析站內鏈接 |

## prebuild 執行順序

`package.json` 將前十二個命令以 `&&` 串聯。任一步驟失敗都會在 Astro 編譯前結束進程。可單獨重跑日誌中第一個失敗的命令。

| 順序 | 命令 | 檢查內容與產物 |
| --- | --- | --- |
| 1 | `node scripts/check-node-version.mjs` | 比對運行中的 Node 與固定版本 |
| 2 | `node scripts/sync-support-catalog.mjs` | 同步支持目錄，確認目錄可寫 |
| 3 | `node scripts/generate-support-qr.mjs --check` | 比對二維碼尺寸與內容 |
| 4 | `node scripts/sync-traditional-definition.mjs` | 同步簡繁轉換詞表 |
| 5 | `pnpm build:site-components` | 編譯共享 UI 組件 |
| 6 | `node scripts/build-game-ui.mjs` | 構建遊戲前端資源 |
| 7 | `pnpm build:editor` | 編譯編輯器插件與工作台 |
| 8 | `pnpm validate:content` | 檢查內容契約並輸出報告 |
| 9 | `pnpm i18n:generate` | 生成繁體中文: `zh-tw`, `zh-hk` |
| 10 | `pnpm gallery:entities:check` | 對照畫廊實體清單 |
| 11 | `pnpm gallery:imports:check` | 對照導入清單，過期時重新生成 |
| 12 | `pnpm gallery:publication:check` | 對照發布清單，過期時重新生成 |
| 13 | `astro build` | 預檢成功後進入 build 正文，寫入: `dist` |

## Node 版本校驗與工作區邊界

`assertNodeVersion(version = process.versions.node)` 比較去空白的 `.node-version`，不匹配時報 `required by .node-version`。`checkNodeVersion()` 通過後打印 `[node-runtime]` 與 `process.execPath`。CI 安裝後仍復核版本，在線構建、發佈和貢獻者同步共用此檢查。

`workspace-local-boundary` 通過 Vite 的 `configureServer` 掛載。私有開關為字符串 `true` 時，用 `workspaceAccountRegistry(process.env)` 解析 API、Wiki、Companion。缺失、非法和重複的地址分別報以下錯誤。

| 約束 | 配置與診斷 |
| --- | --- |
| 雙開關 | `WORKSPACE_ISOLATED=true`, `PUBLIC_WORKSPACE_ISOLATED=true` |
| 必填地址 | `PUBLIC_WORKSPACE_API_ORIGIN`, `PUBLIC_WORKSPACE_WIKI_ORIGIN`, `PUBLIC_WORKSPACE_COMPANION_ORIGIN` → `Missing workspace origin` |
| 地址格式 | `http://127.0.0.1:port`，無憑據、額外路徑、查詢或片段: `Invalid workspace loopback origin` |
| 唯一性 | 三個不同的 origin: `Workspace service origins must be distinct` |
| 端口示例 | Wiki / Companion / API: 18000 / 18001 / 18002（integration: 18440 / 18444 / 18441） |

中間件一次構造 CSP，響應頭加 `X-Workspace-Environment: isolated-local`。默認源和基礎 URL 限同源，禁用 object。腳本允許本地開發所需的 inline、eval 與 API，樣式允許 inline，字體允許 data，圖片允許 data、blob 和登記的 origin。媒體和 worker 可用同源與 blob，連接允許服務 origin 與對應的 WebSocket，表單和 frame 使用可信源。測試檢查關鍵指令不含通配或籠統的 `https:`。

海報、儀表盤、版本和公告預覽使用內存狀態與 `no-store`。向 `/__local__/dashboard/version` POST 時要求 `Origin` 為 `registry.wiki`。五語活動、系列頁面的 GET 發往 API 的 `/__local__/render` 加原路徑，404 或異常調用 `next()`。

## 發佈構建與線上審計

### 雙基線與發佈元數據

`release-build.mjs` 先檢查 Node。若 `CF_PAGES_BRANCH === 'main'` 或指定 `--production`，在四個子任務開始與結束時分別確認基線。每個任務以 `spawnSync(process.execPath, args)` 運行，繼承環境與標準流，失敗時退出碼為 `result.status ?? 1`。

`assertReleaseHead` 比較 HEAD、遠端 main、構建提交和分支。Git 命令以 `-c core.fsmonitor=false` 運行。分支優先取 Pages 變量，否則取當前分支；構建提交取 `CF_PAGES_COMMIT_SHA` 或 HEAD。`git ls-remote origin refs/heads/main` 獲取即時基準，`git status --porcelain` 必須為空。開始時記錄提交，結束時讀取並比對，變更時報 `Source changed during build.`，成功後寫版本標記。

### build-online.mjs 的配置覆寫

腳本複製 `process.env` 並覆寫以下鍵，以 `pnpm build` 生成靜態資源，成功後動態導入 `audit-online-build.mjs`。本地 fixture 的服務地址因此不會寫入線上產物。

| 變量 | 值 |
| --- | --- |
| `PUBLIC_SITE_URL` | `https://kamitsubaki.wiki` |
| `PUBLIC_EDITOR_ENABLED` / `PUBLIC_EDITOR_LOCAL` | `true` / `false` |
| `PUBLIC_EDITOR_API_BASE`, `PUBLIC_ARTICLE_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_GALLERY_API_URL`, `PUBLIC_COMMUNITY_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_AI_OBSERVER_API_BASE`, `PUBLIC_SUPPORT_API_BASE`, `PUBLIC_COLLABORATORS_API_BASE` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_EVENTS_API_BASE` | `https://kamitsubaki-events-api.apikatsuwiki.workers.dev` |

### 審計斷言與預覽模式

腳本逐一讀取五種語言的編輯器、文章投稿和十個工作流頁面。編輯頁必須啓用投稿、關閉本地模式、指向線上 API，且不出現 `ve-pr-unavailable`；投稿頁校驗 `data-article-api`。畫廊、照片管理、分類、媒體、創作者、編年史投稿、活動列表/申請/閲讀和系列閲讀的 `data-api` 均須匹配，頁面 API 屬性不能含迴環地址。簡中首頁不得加載編輯器，簡中編輯頁須引入 `/_editor/workbench.js`。最後遞歸統計 `dist`，超過 20000 個文件即失敗。

在功能分支運行 `pnpm build:online` 可單獨審計。直接運行發佈腳本且未請求生產模式時跳過基線；顯式生產模式要求乾淨的 main 與遠端一致。

## 環境變量與配置

| 配置 | 使用方與默認值 |
| --- | --- |
| `.node-version`, `engines.node`, `packageManager` | Node 24.22.1（≥24.22.1, <25）, `pnpm@11.1.1` |
| `CF_PAGES_BRANCH`, `CF_PAGES_COMMIT_SHA`, `--production`, `--final` | 判定發佈模式、源提交與最後一次基線檢查 |
| `PUBLIC_SITE_URL`, `NODE_ENV` | Astro 優先取進程變量中的站點 URL，再取 `loadEnv`（默認 production），最後用 `productionOrigin` |
| `WIKI_ASTRO_CACHE_DIR`, `VITE_CACHE_DIR` | 分別傳給 Astro 與 Vite 的 cacheDir，避免並行實例爭用 |
| `ONLINE_INTEGRATION`, `PORT`, `allowedHosts` | 在線模式嚴格使用 4322，隧道腳本默認 4321。Vite 允許開發域名 `dev.kamitsubaki.wiki` |
| `KAMITSUBAKI_DEV_TUNNEL_TOKEN_FILE` | 默認取用户目錄下的令牌文件: `.cloudflared/kamitsubaki-local-dev.token` |
| `PAGES_MAX_FILES`, `CLOUDFLARE_PAGES_MAX_ASSET_BYTES` | 資產審計的文件數配置與單文件大小常量，默認 20000 與 25 MiB |
| `WIKI_BACKEND_CHECKOUT` | 可選後端 checkout，否則依次檢查相鄰的 backend 和 kamitsubaki-wiki-site-backend |
| `CONTRIBUTORS_API_BASE`, `CONTRIBUTORS_COMMIT_BASE_URL`, `CONTRIBUTOR_SYNC_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPOSITORY` | 貢獻者同步服務、提交鏈接、鑑權與身份查詢 |
| `PUBLIC_GALLERY_R2_URL` | 相冊公共資源基址 |

## 構建產物與輸出位置

| 位置 | 內容與讀取方 |
| --- | --- |
| `dist` | 五語靜態 HTML、CSS、JS 和公開圖像，由 Pages 託管 |
| `.local/release-start.json` / `dist/.well-known/wiki-release.json` | 起點 commit 與正式版本標記（version、commit、branch、builtAt、includes） |
| `docs/v3/reports/validation.json` | 內容校驗報告與錯誤、警告 |
| `public/thumbnails/<hash>-<width>.webp` | 原圖的多寬度衍生文件 |
| `.cache/image-thumbnails/manifest.json` | 構建與頁面共用的圖像清單 |
| `node_modules/.astro/kamitsubaki-thumbs/` | 持久緩存: `manifest.json`, `files/` |
| `public/_editor/workbench.js` | 編輯頁面專用包 |
| `public/ui-tokens.css` | CSS 的 SHA-256 前 12 位用作兩個遊戲 HTML 的版本參數 |
| `public/_routes.json`, `public/_headers` | Functions 的請求路由與 Pages 響應頭 |
| `node_modules/.vite-online` | 在線集成預覽專用 Vite 緩存 |

靜態部署沒有常駐 SSR 進程。瀏覽器對象、SSE、WebSocket 與重型交互模塊應在客户端入口或交互後初始化，避免構建時依賴瀏覽器 API，或讓閲讀頁承擔編輯器資源開銷。

## Cloudflare Pages 與預覽部署

Pages 提供靜態文件，`public/_routes.json` 將 Pagefind 片段、文章與社區動態 sitemap、文章閲讀、活動與系列路由交給 Functions。擴展分支另有 Nearby 與高德地圖代理，其路由、運行時綁定和開發代理設置取決於部署版本。當前基線的 Vite 代理為 `visualExplorerProxy()`。

擴展分支中，高德代理從 `AMAP_JS_KEY` 與 `AMAP_SECURITY_CODE` 讀取運行時綁定，驗證同源請求和公開 key，為許可的上游路徑設置 `jscode`。就緒檢查成功返回 204，非 GET 返回 405，來源或 key 無效返回 403，未知路徑返回 404。上游重定向轉為 502，不轉發 Location 或 Set-Cookie。部署排查應分別核對頁面的 `PUBLIC_AMAP_KEY` 與 Worker 綁定。

| 入口 | 行為 |
| --- | --- |
| `pnpm dev` / `pnpm preview` | 本地開發伺服器 / 查看已構建的站點 |
| `pnpm dev:editor` | 使用本地編輯器與獨立配置，監聽 4358: `astro.editor.config.mjs` |
| `pnpm dev:online` | 正式服務地址、關閉本地編輯器模式，監聽 `127.0.0.1:4322`，獨立緩存並轉發 SIGINT、SIGTERM 及退出碼 |
| `pnpm dev:tunnel` / `pnpm dev:https` | 僅運行隧道，或加 `--with-astro` 複用已監聽的 Astro 端口或啓動伺服器 |

隧道腳本依次嘗試 Homebrew、/usr/local 與 PATH 中的 cloudflared。令牌文件缺失時打印恢復命令並退出 1。默認映射由 Wiki 的開發域名指向 4321，Companion 的開發域名指向 4322。資產審計 `auditPagesAssets(outputDirectory, options)` 按頂層目錄統計，列出最大文件，接近上限警告，超限設置退出碼 1。

## 縮略圖與 Astro 集成

Astro 在 `integrations` 註冊 `thumbnails()`、`searchIndex()`、`pagefind()`。縮略圖插件名為 `wiki-static-thumbnails`，其生命週期如下。

| 鈎子 | 操作 |
| --- | --- |
| `astro:config:setup` | 用 `fileURLToPath(config.root)` 得到根路徑，等待 `generateThumbnails({ root, log })` |
| `astro:server:setup` | 監聽 public/images 下的 add、change、unlink，350ms 防抖後串行重建併發送 full-reload，出錯寫日誌 |
| `server.httpServer` → `close` | 清理定時器與三個監聽器 |

生成器遞歸掃描 `public/images` 中普通圖片（jpg/jpeg/png/webp/avif/tif/tiff/gif）。無法讀取、無尺寸或動畫圖片跳過。緩存鍵取 Sharp 版本、生成配方和輸入內容的 SHA-256 前 20 位。按 EXIF 自動旋轉（方向 5–8 對調寬高），將 96、192、480、960 與原寬取較小值並去重，禁止放大，以 quality 78、effort 4 寫 WebP。默認併發 4，先寫臨時文件再 rename，遇 EPERM/EEXIST 清理臨時文件。

清單含 `recipe` 與 `images`，圖像項記錄 `hash`、`width`、`height`、`bytes`、`variants[]`。鍵統一正斜槓，監聽器使用帶平台分隔符的絕對路徑前綴。讀取器根據 `mtimeMs` 更新內存，僅處理 `/images/`；`thumbnailUrl` 與 `thumbnailCatalog` 無可用變體時回退原圖。手動恢復可停止 Astro，清理縮略圖輸出與緩存後運行 `pnpm images:generate`，保留原始圖片。

## 測試體系與質量門禁

| 命令 | 檢查範圍與失敗信息 |
| --- | --- |
| `pnpm test` / `node --test <path>` | 全套或單個 Node 測試；子進程狀態寫入 `process.exitCode` |
| `pnpm validate:content` | 實體註冊表、分類樹、事件、畫廊與正文完整性。寫出 validation.json |
| `pnpm docs:check` | 手冊非空、章節順序與五語一致性、遷移目標及本地鏈接；解析鏈接前剝離代碼塊 |
| `pnpm check:ui-icons` / `pnpm icons:generate` | 比對前端引用與 `src/lib/icons.mjs`，未登記項列路徑和名稱；後者生成圖標 |
| `pnpm lyrics:timestamps:audit -- --strict` | 審計同步歌詞，嚴格模式遇失敗即非零退出 |
| `pnpm lyrics:timestamps:fetch` | 採集歌詞，支持預演、刷新與按鍵限量查詢: `--dry-run`, `--refresh-all`, `--list-only`, `--key=`, `--limit=` |
| `pnpm pages:assets:audit` / `pnpm check:online-build` | 資產預算 / 五語頁面、API 和 workbench 檢查 |
| `node scripts/v3/check-built-links.mjs` | 在實際輸出中檢查鏈接與資源路徑 |
| `pnpm ui:tokens:check` / `pnpm ui:tokens:sync` | 檢查或同步令牌快照、共享動效、字體與 OFL 許可 |
| `pnpm check:tiptap` | 比較渲染、受保護源碼和領域節點可編輯性，輸出 decision；支持 strict 與 JSON 報告 |
| `pnpm eval:search dist` | 驗證索引結構、實體可見性與查詢結果 |
| `pnpm check:mature-components` | 串聯組件、遊戲、支持目錄等生成物的檢查模式 |

`scripts/run-tests.mjs` 對 tests 下的 .test.mjs 排序，交給當前 Node 的 `--test`。後端就緒需存在 `src/editor/domain.js` 以及 0021、0023 兩個文章遷移。缺少配套後端時跳過 creator-workflow-integration、article-associations、content-layout、entity-maintenance、community-locations 五項跨倉庫測試；最後一項還需位置運行時生成物。網絡、音頻和搜尋依賴可用確定性夾具隔離。

內容校驗以 zh 為源執行 Zod schema，並比對分類元數據、角色/流派/標籤/歌曲/活動類型詞表、實體邊、分類節點與 WikiLink 錨點。事件與圖片還校驗 ID、日期精度、原文語種、來源、上傳人與路徑；遷移需保持原正文哈希。歌詞審計區分污染、時間戳格式、超出時長、日文段時間倒退、同語言容器重複和語言間時間戳不一致。採集按網易雲預置編號、LRCLIB、網易雲搜尋、QQ Music、酷狗的順序限速重試。

```bash
pnpm check:ui-icons
pnpm docs:check
pnpm lyrics:timestamps:audit -- --strict
pnpm test
pnpm build:online
pnpm pages:assets:audit
```

## CI/CD 與自動化

| 工作流 | 觸發條件與執行環境 |
| --- | --- |
| `ci.yml` | 所有 PR，以及推送至 main 或 release/** 時運行；Ubuntu，contents: read |
| `sync-contributors.yml` | UTC 每日 03:17 或手動觸發。main 上修改版本文件、版本檢查、src/content、同步腳本或工作流本身也觸發。完整檢出歷史 |

`verify` 依次使用 `actions/checkout@v7`、`pnpm/action-setup@v6`、`actions/setup-node@v7`，緩存 pnpm 並驗證固定的 Node。以 `pnpm install --frozen-lockfile` 安裝，隨後檢查令牌、圖標、測試、Astro 類型、文檔、嚴格歌詞時間戳。構建步驟啓用編輯器並設置線上 API，最後檢查生成鏈接和 Pages 資產預算。分支的 PR 標籤不會改變檢查流程。

貢獻者同步要求 `CONTRIBUTOR_SYNC_TOKEN`，缺失即輸出 `::error::` 並退出。`contributor-history.mjs` 從 git log 提取提交、作者、時間、摘要和路徑，按內容/功能分類，以 (commit, contributor, collection, entryId) 去重。`github-contributor-identity.mjs` 查提交和關聯 PR，以 Map 緩存結果。無法解析時保留原身份；僅提交 provider 為 github、具有 githubLogin 和 github: 前綴 ID 的事件。`contributor-sync-client.mjs` 負責分批發送。

## 運維、安全與故障排查

`public/_headers` 設置一年 HSTS，不含 includeSubDomains，默認禁用攝像頭、麥克風、定位、支付和 USB。管理台需要嵌入頁面預覽。內容渲染由 `wikiHtmlSchema` 和 `rehype-sanitize` 過濾，瀏覽器另用 DOMPurify。媒體 shortcode 先變成惰性佔位節點，經 schema 清洗後才生成可信 iframe，隨後執行 KaTeX、Shiki 和外鏈增強。

白名單保留 ruby、details、figure 等語義標籤、wiki-speech 與媒體自定義節點、受限類名、歌詞按鈕、圖片説明與加載屬性、數學代碼標記。原文的 script、style、iframe、object、embed、form、事件屬性和內聯樣式會被剝離，id/name 加 wiki-content- 前綴。第三方許可存放在 `licenses/`。

發佈前比對基線、五語編輯器、API、文件預算與重型資源的加載位置。若部署出現迴歸，可在 Pages 歷史中恢復上一份通過 CI 與線上審計的部署；需修正源碼時撤回問題變更，從一致的 main 重新構建。

### 故障排查表

| 現象 | 檢查與處理 |
| --- | --- |
| `required by .node-version` | 用 pnpm node:check 比較版本和 execPath，選擇固定版本並重啓終端 |
| prebuild 或繁中生成失敗 | 單步重跑失敗命令，檢查 frontmatter、generated 標記、源文件和陳舊清單 |
| 圖標未登記或測試不穩定 | 檢查 siteIcons；按測試文件復現，核對後端版本並改用確定性夾具 |
| Astro 成功但線上審計失敗 | 核對生成 HTML 的 data-*-api、編輯器開關、首頁與編輯頁的 workbench 腳本，重新生成 dist |
| 文件數超額或最終基線失敗 | 按目錄統計文件，檢查起始提交、遠端 main 與未提交改動，糾正原因後重建 |
| Node 或 CI 內存不足 | 區分 Markdown、索引、圖片、編輯器步驟的峯值，拆開高內存任務或降低併發 |
| CSP 攔截或 origin 異常 | 檢查雙開關、三個互異的迴環地址，結合響應頭與網絡面板核對實際目標 |
| 隧道令牌缺失、502 或端口占用 | 核對令牌文件和隧道，直連 127.0.0.1:4321 驗證上游是否監聽 |
| 縮略圖為空或不刷新 | 確認路徑屬於 public/images、350ms 防抖期已過、文件未鎖定；按需重建清單 |
| HTML 被過濾或搜尋無結果 | 對照 wikiHtmlSchema 使用 Markdown 或 shortcode；用 pnpm eval:search dist 檢查生成索引 |
