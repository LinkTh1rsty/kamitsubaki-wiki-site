---
book: "repowiki"
chapter: "edge-functions-and-apis"
locale: "zh-tw"
order: 9
title: "邊緣函式與 API 參考"
summary: "解析 Cloudflare Pages Functions 的文章與社群 SSR、動態 Sitemap、Pagefind 分片、Pages 側預渲染 JSON 端點以及 AI 索引與流式問答的實現和呼叫契約。"
generatedFromHash: "3efd336ee1ca2d11ac68"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 本章列出邊緣函式、動態 sitemap、Pagefind 分片、Pages JSON 與 AI 介面的路徑、引數、響應欄位和快取策略。

## 執行時邊界與分層

Astro 靜態輸出疊加 Cloudflare Pages Functions。`functions/**` 執行期訪問 `https://api.kamitsubaki.wiki` 與 `env.ASSETS`；`src/pages/**/*.json.ts` 的 `GET: APIRoute` 構建期產出 JSON 快照。隔離開發環境由 `workspaceBoundary()` 設定 CSP 並將動態路由接到本地 API；`scripts/audit-online-build.mjs` 在構建後檢查釋出頁面中的 API 地址和編輯器配置。Node `>=24.22.1 <25`；下列正則整串匹配，`{locale}` 取 `zh`/`zh-tw`/`zh-hk`/`ja`/`en`。

### 端點總覽表

除註明外均為 `GET`。
| 端點/路由 | 方法或觸發方式 | 職責 | 關鍵引數 |
| --- | --- | --- | --- |
| `/{locale}/articles/read/` | GET `onRequestGet` | `id` 合法則 301；否則回退 | `id`，`^[a-z0-9-]{1,120}` |
| `/{locale}/articles/read/{id}/` | GET `onRequestGet` | SSR 文章 HTML | `locale`、`id` |
| `/{locale}/community/activities/{id}/` | GET `onRequestGet` | 活動 SSR；`apply`/`read` 靜態 | `locale`、`id`；kind=`activity` |
| `/{locale}/community/series/{id}/` | GET `onRequestGet` | 系列 SSR；`read` 靜態 | `locale`、`id`；kind=`series` |
| `/articles-dynamic-sitemap.xml` | GET `onRequestGet` | 文章 sitemap v0.9 | 內部 `offset` |
| `/community-dynamic-sitemap.xml` | GET `onRequestGet` | 活動/系列 sitemap v0.9 | 內部 `offset` |
| `/pagefind/{locale}/fragment/{name}.pf_fragment` | GET / HEAD `onRequest` | 解碼包返回分片位元組 | `locale`、`name` |
| `/{locale}/search-index.json` | GET 預渲染 | 輕量搜尋索引 | `locale` |
| `/{locale}/search-body.json` | GET 預渲染 | 全文摺疊鍵 | `locale` |
| `/{locale}/catalog-index.json` | GET 靜態路徑 | 目錄實體與關係 | `locale` |
| `/{locale}/article-entities.json` | GET 靜態路徑 | 文章側欄實體 | `locale` |
| `/{locale}/article-links.json` | GET 靜態路徑 | 內鏈解析與降級跳轉 | `locale` |
| `/{locale}/missing-data.json` | GET 靜態路徑 | 內容質量審計清單 | `locale` |
| `/{locale}/home-catalog.json` | GET 預渲染 | 首頁封面牆目錄 | `locale`，回退 `defaultLocale` |
| `/{locale}/game-index.json` | GET 靜態路徑 | 遊戲專區條目 | `locale` |
| `/{locale}/editor-catalog.json` | GET 預渲染 | 編輯器詞條選擇器 | `locale`，非法回退 `zh` |
| `/{locale}/editor-source/{collection}/{bucket}.json` | GET 預渲染 | 按桶載入原始碼 | `collection`、`bucket` 0–7 |
| `/{locale}/dashboard/announcements.json` | GET 預渲染 | 公告列表 | `locale`；dev 含 draft |
| `/{locale}/dashboard/announcements/{id}.json` | GET `getStaticPaths` | 單條公告 | `id`=`translationKey` 或 `entry.id` |
| `/ai-index.json` | GET 預渲染 | AI 索引清單 + v2 相容條目 | 無 |
| `/ai-index/{locale}/{collection}.json` | GET 預渲染 | 語言 × 知識域分片 | `locale`、`collection` |
| `/ai-index/{locale}/graph.json` | GET 預渲染 | 觀測者圖譜節點 | `locale` |
| `/chronicle/catalog.json` | GET 預渲染 | 年表公開後設資料 | 無 |
| `/{locale}/gallery/` | 前端頁，非 JSON 端點 | `data-api` 指向上游畫廊 API | `data-gallery`、`data-api`、`data-image-origin`、`data-locale`、`data-copy` |

### 函式與路由職責對照表

| 模組/路徑 | 核心職責 | 關鍵輸入輸出或依賴 |
| --- | --- | --- |
| `functions/[locale]/articles/read/index.js` | `Response.redirect(..., 301)` 或靜態回退 | `{request, env, params}`；`env.ASSETS.fetch(request)` |
| `functions/[locale]/articles/read/[id].js` | `renderArticlePage` → `onRequestGet` | `functions/_shared/articlePage.mjs` |
| `functions/[locale]/community/activities/[id].js` | `apply`/`read` 靜態代理；否則 `renderCommunityPage(context, 'activity')` | 同步三元分派，無 IO |
| `functions/[locale]/community/series/[id].js` | `read` 靜態代理；否則 `renderCommunityPage(context, 'series')` | `functions/_shared/communityPage.mjs` |
| `functions/pagefind/[locale]/fragment/[name].js` | 方法/正則校驗、包定位、Base64 解碼 | `onRequest({request, env, params})`；`env.ASSETS.fetch` |
| `functions/_shared/articlePage.mjs` | `renderArticlePage`、`articleSitemap`；`apiBase`、`canonical`、`escape`/`xml`、`noStore`、`errorCopy`、`renderErrorPage` | `src/lib/articleReaderPresentation.mjs`、`src/lib/articleMarkdownRenderer.mjs` |
| `functions/_shared/communityPage.mjs` | `renderCommunityPage`、`communitySitemap`、`unavailablePage` | `micromark`、`micromark-extension-gfm` |
| `src/pages/[locale]/search-index.json.ts`、`search-body.json.ts` | 索引 v1 與全文鍵 v1 | `src/lib/searchIndex.mjs`、`src/lib/contentSource.mjs` |
| `src/pages/[locale]/catalog-index.json.ts`、`article-entities.json.ts`、`article-links.json.ts`、`missing-data.json.ts` | 四類實體快照 | `getEntityRegistry`、`src/lib/entityRegistry.mjs`、`src/lib/entityLabels.mjs` |
| `src/pages/ai-index.json.ts`、`src/pages/ai-index/[locale]/[collection].json.ts` | AI 清單與分片 | `src/lib/aiIndex.mjs`、`src/lib/searchIndex.mjs` |
| `scripts/pack-pagefind-fragments.mjs` | 聚合分片為包索引並刪原目錄 | `packPagefindFragments(directory, locales)` → `{fragments, packs}` |


## 呼叫鏈路與請求時序

文章閱讀請求順序：

1. `/{locale}/articles/read/?id={slug}` 命中 `functions/[locale]/articles/read/index.js` 的 `onRequestGet`。
2. `id` 匹配 `^[a-z0-9-]{1,120}` → 301，`Location=/{locale}/articles/read/{encodeURIComponent(id)}/`；否則 `env.ASSETS.fetch(request)`。
3. 路徑式 URL 命中 `functions/[locale]/articles/read/[id].js` → `renderArticlePage({request, env, params})`。
4. 零 IO 校驗 `locale ∈ {'zh','zh-tw','zh-hk','ja','en'}` 與 id 正則，失敗 404 錯誤頁。
5. `source = locale.startsWith('zh') ? 'zh' : locale`；請求 `{apiBase}/api/articles/items/{encodeURIComponent(id)}?locale={source}`，`Accept: application/json`、`AbortSignal.timeout(10000)`。
6. 遠端 404 → 404 錯誤頁；其他非 2xx、超時、JSON 異常、缺 `article`/`title`/`body` → `catch` → 503 錯誤頁。
7. `env.ASSETS.fetch(new Request(new URL('/{locale}/articles/read/', request.url)))`；`asset.ok` 假或缺 `env.ASSETS` → 503。
8. 函式式回撥替換 `<title>`、description、robots、canonical、OG/Twitter、LD+JSON、`data-article-id`、`h1`、`data-article-meta`、`data-article-summary`、`data-article-body` 與 `hreflang` 連結。
9. `200 text/html; charset=utf-8` + `noStore`；`articleHTML`、`articleMetaHTML` 產出正文與元資訊。

```text
浏览器 -> functions 入口 -> _shared 渲染器 -> 远端 API -> env.ASSETS 模板 -> meta 与正文注入 -> 浏览器
```


## 文章讀取與服務端路由


| 分組 | 欄位/引數 | 位置 | 規則與行為 |
| --- | --- | --- | --- |
| 重定向請求 | `id` | query，可選 | 長度 1–120，小寫字母/數字/短橫線；不接受大寫與符號 |
| SSR 請求 | `params.locale` | path | 五種語言白名單；`zh*` 對映 `source='zh'` |
| SSR 請求 | `params.id` | path | `^[a-z0-9-]{1,120}`；失敗 404 |
| SSR 請求 | `Accept` / `signal` | 頭/選項 | `application/json` / `AbortSignal.timeout(10000)` |
| 遠端響應 | `summary` | string，可選 | 缺失時 `body` 去標籤與 Markdown 記號、壓空白後截前 180 字 |
| 遠端響應 | `author` / `publishedAt` / `updatedAt` | 可選 | LD+JSON 的 `author.name` 回退 `Kamitsubaki Wiki` |
| 遠端響應 | `fallback` | boolean，可選 | 為真時 canonical 強制 `/zh/articles/read/{id}/` |
| 成功響應 | `Content-Type` / `Cache-Control` | 頭 | `text/html; charset=utf-8` / `no-store` |

| 模板錨點 | 注入內容 |
| --- | --- |
| `<link rel="canonical">` | `canonical(fallback ? 'zh' : locale, id)`；站點根 `https://kamitsubaki.wiki` |
| `og:type` / `og:title` / `og:description` / `og:url` | `article` / `displayTitle` / `summary` / url |
| `application/ld+json` | `@type: Article`，`headline`、`description`、`url`、`author`、`datePublished`、`dateModified`、`inLanguage`；`<` 轉義為 `\u003c` |
| 舊版 `/{locale}/articles/` 連結 | 僅帶 `hreflang` 的錨點改為 `/{locale}/articles/read/{id}/` |
| `<article data-article-body>` | 開標籤加 `data-article-ssr="true"`，內部 `articleHTML(article.body, locale)` |

`errorCopy(locale, status)` 僅 404/503，返回 `title`、`body`、`back`；非法語言降級 `zh`；錯誤頁含 `noindex`。

| 語言判定 | 404 標題 / 返回 | 503 標題 / 返回 |
| --- | --- | --- |
| `en` | Article not found / Back to articles | Article temporarily unavailable / Back to articles |
| `ja` | 記事が見つかりません / 記事一覧に戻る | 記事を読み込めませんでした / 記事一覧に戻る |
| `zh-tw` / `zh-hk` | 找不到這篇文章 / 返回文章專欄 | 文章暫時無法載入 / 返回文章專欄 |
| 預設（含 `zh`） | 找不到這篇文章 / 返回文章專欄 | 文章暫時無法載入 / 返回文章專欄 |


## 社群活動與系列 API


| 階段 | 斷言或動作 |
| --- | --- |
| 快速失敗 | `languages.includes(locale)` 且 `/^[-a-z0-9]{1,100}/.test(id)`，否則 `404 Not found` + `noStore` |
| 遠端請求 | `GET {apiBase}/api/community-activities/{kind==='series'?'series/':'items/'}{encodeURIComponent(id)}`；`Accept: application/json`，`AbortSignal.timeout(10000)` |
| 文件 | `doc = data.series \|\| data.activity` |
| 模板 | `/{locale}/community/{series\|activities}/read/`；失敗 `503 Project template unavailable` |
| 本地化 | `doc.sourceLocale === 'zh'` 且繁體目標時 `convertChineseValue`，否則 `String(v \|\| '')` |
| 正文 | `micromark` + `gfm()` + `gfmHtml()`，`allowDangerousHtml:false`、`allowDangerousProtocol:false` |

### 請求/響應欄位表（社群詳情）

| 分組 | 欄位 | 說明與約束 |
| --- | --- | --- |
| 路徑輸入 | `params.locale` / `params.id` | 五種語言；`[-a-z0-9]` 長度 1–100；`apply`/`read` 保留字 |
| 遠端 | `doc.title` / `body` / `summary` | 標題、GFM 正文、摘要，經 `value()` |
| 遠端 | `organizer`、`organizerUrl`、`edition`、`updatedAt`、`changeNote`、`originalSchedule`、`locationPrecision`、`status` | facts 條目；`updatedAt` 截前 10 字元 |
| 遠端 | `doc.poster` / `doc.media[]` | 封面或 `role==='poster'`；`media` 含 `src`、`alt`、`author`、`sourceTitle`、`sourceUrl` |
| 集合 | `data.points[]` | `label`、`type`、`schedule`；`timed` 生成 `data-community-local-time` |
| 響應標記 | `data-community-document` / `data-community-id` / `data-community-rendered` / `data-community-has-points` | `activity` 或 `series`、轉義 id、`true`、是否有有效日程點 |

| 能力 | 活動 | 系列 |
| --- | --- | --- |
| `poster` / `facts` | 位置由 `activityDetailMarkup` 決定；主辦者、時區（全天）、地點 | 頂部封面；主辦者、時區、精度與地點、期數、更新時間、變更說明、原日程 |
| `schedule` / `points` | 日程面板與「本地時間」行；跳過 points 由詳情元件接管 | 時區展示；截止日期時間線與本地時間節點 |
| `editions` 卡片網格 | 無 | 「當前活躍版本」+ 全部版本卡片 |
| 導航與 OG | 參與入口、筆記段、ICS 匯出，`og:type=article` | 期號歸檔與活動卡片，`og:type=website` |

元資訊「存在即替換、缺失追加到 `</head>` 前」：OG `og:title`/`og:description`/`og:url`/`og:type`/`og:image`；Twitter `twitter:card`（有封面 `summary_large_image`）、`twitter:title`、`twitter:description`。`hreflang` 把 `zh-Hans-CN`、`zh-Hant-TW`、`zh-Hant-HK` 對映並重寫 canonical。正文鏈：`value(doc.body)` → micromark GFM → `<img>` 匹配 `doc.media` → `galleryPreviewMarkup`（192/480/960）→ 外鏈補 `target="_blank" rel="noopener noreferrer"` → `safeActivityUrl`/`escape` 過濾，非 HTTP(S) 丟棄。
ICS 需 `data.points` 非空、`doc.schedule.kind !== undated`、有 `<a data-community-export hidden>` 佔位，連結 `{apiBase}/api/community-activities/items/{id}/calendar.ics?locale={locale}`。`unavailablePage` 的 404/503 帶 `no-store`、`nosniff`、`noindex,nofollow`，503 追加重試連結並隱藏 `data-community-correct`/`data-community-export`，內容區可帶 `data-community-unavailable="true"`。

## 動態 Sitemap API


| 欄位 / 維度 | 文章 Sitemap | 社群 Sitemap |
| --- | --- | --- |
| 來源 API | `/api/articles/sitemap?offset={n}` | `/api/community-activities/sitemap?offset={n}` |
| `row.id` | `^[a-z0-9-]{1,120}`，非法靜默跳過 | `^[-a-z0-9]{1,100}`，非法拋異常 → 503 |
| 分類欄位 | `row.locale` ∈ `zh`/`ja`/`en` | `row.kind` ∈ `activity`/`series` |
| 時間欄位 | `updatedAt`，前 10 字元匹配 `YYYY-MM-DD` 才寫 `<lastmod>` | `updated_at.slice(0,10)`，無格式校驗 |
| 語言展開 | `zh` → `zh`/`zh-tw`/`zh-hk` 三條 | 五種語言各一條 |
| URL 規則 | `https://kamitsubaki.wiki/{locale}/articles/read/{id}/` | `series` → `/{locale}/community/series/{id}/`，其餘 `/{locale}/community/activities/{id}/` |
| 頁面上限 | 100 | 200 |
| 失敗正文 | `Sitemap service unavailable` | `Project sitemap unavailable` |
| 成功快取 | `no-store` + `nosniff` | `public, max-age=30`，無 `nosniff` |


```bash
curl -i https://your-domain/articles-dynamic-sitemap.xml
curl -i https://your-domain/community-dynamic-sitemap.xml
```

期望 200、`application/xml; charset=utf-8`；文章側 `no-store`、社群側 `public, max-age=30`。503 時按正文區分來源，檢查 `apiBase`、`nextOffset` 嚴格遞增。`sitemap.xml` 由 `scripts/search-index-integration.mjs` 的 `astro:build:done` 鉤子生成，每 5000 條切 `sitemap-N.xml`，動態 sitemap 列入 `<sitemapindex>`；`readSearchPage` 抽取 canonical / alternate / og:image，跳過 `noindex`。

## Pagefind 分片 API


| 分組 | 欄位 | 要求 / 行為 |
| --- | --- | --- |
| 方法 | `GET` / `HEAD` | 其他（含 `OPTIONS`）立即 `405` + `Allow: GET, HEAD`，不解析路徑與 IO |
| 路徑 | `params.locale` | `zh`/`zh-tw`/`zh-hk`/`ja`/`en` |
| 路徑 | `params.name` | `^(zh\|ja\|en)_([a-f0-9]{7,64})\.pf_fragment`，hex 7–64；拒絕路徑穿越與空名 |
| 一致性 | `match[1]` | 等於 `locale.startsWith('zh') ? 'zh' : locale`；`zh-tw`/`zh-hk` 共用 `zh_` |
| 成功頭 | `Content-Type` / `Content-Length` | `application/octet-stream` / 十進位制位元組數；HEAD 保留但正文 `null` |
| 成功頭 | `Cache-Control` / `X-Content-Type-Options` | `public, max-age=31536000, immutable` / `nosniff` |
| 404 | `Not found` | 非法 locale/name、語言不一致、包請求 404、包缺失、`Object.hasOwn(pack, name)` 為假或值非字串、雜湊不符 |
| 503 | `Search fragment unavailable` | 包請求非 404 的非成功狀態，或頂層 `catch` 的任意異常 |

解碼 `Uint8Array.from(atob(encoded), c => c.charCodeAt(0))`，按每字元一位元組還原，不適合多位元組文本往返。404/503/405 用 `no-store` + `nosniff`；成功一年 `immutable`，重新整理須換分片名或部署版本。
`scripts/pack-pagefind-fragments.mjs`：讀 `pagefind/{locale}/fragment` → 正則校驗檔名 → 按 `hash.slice(0,2)` 分組 → Base64、鍵為完整分片名 → 寫 `pagefind-packs/{locale}/{前缀}.json` → 單包超 1 MiB 拋錯 → 全部寫完才刪原 `fragment` 目錄。

| 差異項 | `scripts/local-pagefind-plugin.mjs`（本地） | 生產路由 |
| --- | --- | --- |
| 優先順序 | 排除路徑穿越 → 讀靜態分片 → 失敗後解碼包索引 | 直接 `env.ASSETS.fetch` 包索引並解碼 |
| 失敗回退 | 回退預設開發伺服器處理器 | 404 或 503 |



### 按功能分組的響應欄位表

| 分組 / 端點 | 頂層欄位 | 關鍵條目欄位 |
| --- | --- | --- |
| 搜尋索引 `/{locale}/search-index.json` | `version: 1`、`schema: kamitsubaki-wiki-search-index`、`generatedAt`、`stats`（`total`、`byLocale`、`byKind`）、`entries` | `id`、`title`、`aliases`、`path`、`url`、`entityId`、`translationKey`、`headings`、`locale`、`kind`、`description`，及 `foldCjkSearchText` 生成的 `titleKey`、`aliasKey`、`descriptionKey`、`headingKey`；全文鍵不在此 |
| 搜尋正文 `/{locale}/search-body.json` | `version: 1`、`schema: kamitsubaki-wiki-search-body`、`generatedAt`、`locale`、`bodies` | `kind:id` → 扁平字串；後設資料 + 正文摺疊後截斷 1100 字元；`flattenIndexMetadata` 忽略 license、theme、officialLinks、featuredEntries |
| 目錄 `/{locale}/catalog-index.json` | `version: 2`、`locale`、`entities`、`relations` | `entities` 為 `list(locale)` 對映 `{...data, path}`；`relations` 由 `getOutgoingRelations(id)` 展開 |
| 文章實體 `/{locale}/article-entities.json` | `entities` | `id`、`name`、`aliases`、`type`、`typeLabel`（`entityLabel`）、`image`（`thumbnailUrl(..., 192)`）、`path`；排除 `entityType === 'editorial-article'` |
| 文章連結 `/{locale}/article-links.json` | `entries`、`legacy`、`redirects` | `entries[].data`：`id`、`name`、`title`、`romanizedName`、`romanizedTitle`、`entityType`、`performers`、`primaryArtist`；另有 `url`、空 `body`；`legacy` 僅 `src/data/article-legacy.json` 中 `locale === 'zh'` 且經 `registry.resolveEntity` 回查成功項；`redirects` 來自 `registry.legacyRoutes` |
| 公告 `/{locale}/dashboard/announcements.json` 與 `{id}.json` | 列表為 `dashboardAnnouncementIndex(...)` 陣列，單條為 `renderAnnouncement(entry)` 物件 | 列表項 `id`、`title`、`summary`、`updatedAt`；`id` 取 `entry.data.translationKey \|\| entry.id` |
| 編輯器目錄 `/{locale}/editor-catalog.json` | 陣列（V3 記錄 + legacy 組） | V3 記錄 `kind`、`id`、`entityType`、`typeLabel`、`title`、`summary`、`image`、`romanized`、`aliases`、`path`、`sourceLocale`、`url`；`kinds` 限定 songs、projects、logs、people、units、isotopes、releases、lives、organizations、lore；legacy 組篩選 `schemaVersion !== 2`，僅有 ID 無公開 url |
| 編輯器原始碼 `/{locale}/editor-source/{collection}/{bucket}.json` | `files` | 原始碼相對路徑 → 原始碼文本；`bucket` 0–7 共 8 桶，併發上限 16，按 `src/content/{collection}/` 字首過濾 |
| AI 清單 `/ai-index.json` | `version: 3`、`schema: kamitsubaki-wiki-ai-index`、`generatedAt`、`layout: locale-collection-shards`、`shardCount`、`locales`、`collections`、`shards`、`compatibility: v2-compact-entries`、`entries` | 相容條目僅 `title`、`text`（截斷 1600）、`url`、`locale`；`shards[]` 為 `{locale, collection}` |
| AI 分片 `/ai-index/{locale}/{collection}.json` | `version: 3`、`schema: kamitsubaki-wiki-ai-index-shard`、`generatedAt`、`manifest: /ai-index.json`、`locale`、`collection`、`kind`、`stats`、`entries` | `kind` 為去尾隨 s 的單數形態；`stats` 由 `buildIndexStats(entries)` 生成；條目欄位見 AI 能力一節 |
| 觀測圖譜 `/ai-index/{locale}/graph.json` | `version: 2`、`schema: kamitsubaki-wiki-observer-graph`、`generatedAt`、`locale`、`origin`、`nodeCount`、`stats`（按 kind）、`nodes` | `id`、`entryId`、`url`、`title`、`kind`、`subtitle`、`year`、`image`、`aliases`（≤10）、`artists`（≤4）、`description`（220 字截斷）、`sections`（≤6：`title`/`anchor`/`excerpt`）、`related`（≤32） |

`game-index.json` 的 `kind` 對映：`person`/`virtual-avatar`/`unit`/`software-voice` → `artist`，`work-track` → `song`，`work-release` → `album`，`project` → `project`，其餘 `null` 過濾。AI 分片校驗 `locale ∈ supportedLocales`、`collection ∈ aiIndexCollections`，否則 404；`Symbol.for(kamitsubaki.aiIndex.collectionCache)` 在 `globalThis` 掛 `Map` 快取集合 Promise。四類 entity 端點共用 `getEntityRegistry`。

釋出門禁：`scripts/release-build.mjs` → `scripts/build-online.mjs` → `scripts/audit-online-build.mjs`，另有 `scripts/audit-pages-assets.mjs`（20000 檔案、25 MiB 單檔案、`PAGES_MAX_FILES` 須正整數；輸出 `root`、`maxBytes`、`filesScanned`、`nearFileLimit`、`tooManyFiles`、`byDirectory`、`largest`、`oversized`）。`scripts/audit-online-build.mjs` 逐語言校驗 `data-editor-enabled`、`data-editor-local`、`data-editor-api`、`data-article-api`、工作流頁 `data-api`（gallery、media、chronicle/submit、community/* 等），`data-*api*` 不得指向 `localhost` / `127.0.0.1`；`zh/index.html` 不含 `src="/_editor/"`，編輯器頁載入 `/_editor/workbench.js`；產物 ≤ 20000 檔案。

Gallery 非獨立 JSON 端點：`src/pages/[locale]/gallery/index.astro` 上游 `PUBLIC_GALLERY_API_URL || PUBLIC_AI_OBSERVER_API_BASE || https://api.kamitsubaki.wiki`，圖片源 `PUBLIC_GALLERY_IMAGE_ORIGIN || https://images.kamitsubaki.wiki`；DOM 以 `data-gallery`、`data-api`、`data-image-origin`、`data-locale`、`data-copy` 驅動指令碼。

## AI 能力


| 模組 | 職責 | 關鍵暴露項 |
| --- | --- | --- |
| `src/lib/chatPresentationStore.mjs` | 閉包持有訊息列表、執行態、epoch 與訂閱快照；`WeakMap` 繫結 DOM 根節點 | `chatPresentationStore(root)`：`append`、`patch`、`addSource`、`remove`、`clear`、`running`、`setDraft`、`subscribe`、`getSnapshot` |
| `src/lib/aiStream.mjs` | SSE 事件解析與跨 TCP 段增量分塊，相容舊介面卡 | `createAiStreamParser()`、`parseAiStreamChunk(chunk, previousRemainder)` |
| `src/lib/aiMarkdownRenderer.mjs` | 懶載入 Markdown + GFM + KaTeX + DOMPurify | `loadAiMarkdownRenderer()` |
| `src/lib/aiResponseLocale.mjs` | 地區語言歸一化、後端語言契約、繁簡轉換 | `normalizeAiResponseLocale`、`isTraditionalAiResponseLocale`、`getAiResponseLocaleProfile`、`buildAiLocaleRequest`、`convertAiResponseText`、`loadTraditionalConverters` |
| `src/lib/aiIndex.mjs` | 知識域、分片描述符、條目構造 | `aiIndexCollections`、`buildAiIndexShardDescriptors`、`buildAiIndexEntries` |

`aiIndexCollections` 凍結 `['entities','logs']`；`buildAiIndexShardDescriptors(locales)` 產出 `{locale, collection, kind, path}`，`path=/ai-index/{locale}/{collection}.json`。正文上限 artist 8000、album 4200、song 2200、project 7000、log 5200；併發 32。`buildAiIndexEntries` 對 `entities` 委託 `buildEntityIndex`，`logs` 按 `data.locale === locale` 過濾，合併 `flattenIndexMetadata` 與正文後清洗截斷。

| 引數/欄位 | 位置 | 說明 |
| --- | --- | --- |
| `locale` | URL 路徑段 | 必須屬於支援語言集合，否則 404；預設回退 `zh` |
| `collection` | URL 路徑段 | `entities` 或 `logs`，非法或為空 404；無查詢引數 |
| `version` / `schema` | 頂層 | `3` / `kamitsubaki-wiki-ai-index-shard` |
| `manifest` / `stats` / `entries` | 頂層 | 固定 `/ai-index.json` / `buildIndexStats(entries)` / 條目陣列 |
| `title` / `aliases` / `description` / `headings` / `text` | 條目 | 清洗截斷後的標題、別名、描述、正文標題列表、合併後設資料與正文的全文 |


### 前端流式整合步驟

1. `chatPresentationStore(root)` → `append(user, input)` 拿 handle → `patch(handle, {streaming: true})`、`patch({text})`、`patch(handle, {thinking: false})`、`addSource(handle, {url, title})`、`running(false)`；`clear()` 遞增 epoch 觸發重建。
2. 每位元組塊調 `parseAiStreamChunk(chunk, previousRemainder)` 分發 `events`，`remainder` 原樣回填；返回 `{events, remainder}`。`createAiStreamParser()` 丟棄無 `event` 或 `[DONE]` 事件，JSON 失敗回退 `invalid_stream_event`。
3. `loadAiMarkdownRenderer()` 用單一 `rendererPromise` 初始化一次，按需注入 KaTeX 樣式（`body.dataset.katexCss`），並行匯入 DOMPurify、KaTeX、micromark 及 gfm/math；順序 micromark → DOMPurify 淨化 → 外鏈補 `target="_blank" rel="noopener noreferrer"` → `DocumentFragment`；失敗清空 `rendererPromise` 重試。
4. `buildAiLocaleRequest(locale)` 生成契約並把 `responseInstruction` 加入系統提示；繁體地區用 `isTraditionalAiResponseLocale` 決定是否轉換；流結束 `convertAiResponseText(raw, locale)`。配置覆蓋簡體中文、繁體中文（臺灣）、繁體中文（香港）、日語、英語，含 `languageTag`、`responseLanguage`、`responseVariant`；`normalizeAiResponseLocale` 歸約別名並回退 `zh`；opencc-js 懶載入，結果 `Object.freeze`。
5. `aiPageContext.mjs` 提供 `url`、`h1`（≤160）、`description`（≤260）、`headings`（≤18 條）、`sections`、`text`、`kind`（`home`/`article`/`page`）、`data-entity-id` 的 `slug`、FNV-1a `contentHash`、`locale`；跳過 `[data-ai-chat]`、`[data-obs-rail]`、`[data-obs-brief-card]`。

異常與網路：解析失敗保留上一條有效回覆；網路斷開保留 last remainder 並以同一 request id 續拉；不可用展示 `offlineFallback`；認證挑戰帶 `returnTo`；超時「停止生成」；空內容 `emptyResponse`。實現無偏移量協商欄位，續傳取決於上游回放。

## 快取與 CORS/安全策略表
| 介面/場景 | `Cache-Control` | 其他響應頭 | 說明 |
| --- | --- | --- | --- |
| 文章 SSR 成功頁 | `no-store` | `nosniff`；`robots: index, follow, max-image-preview:large` | 變更即時生效 |
| 文章動態 sitemap | `no-store` | `nosniff`；`application/xml; charset=utf-8` | 每次重新聚合 |
| 社群成功頁 | `public, max-age=30` | `nosniff` | CDN 分擔熱點流量 |
| Pagefind 分片成功 | `public, max-age=31536000, immutable` | `application/octet-stream`、`Content-Length`、`nosniff` | 檔名含雜湊；HEAD 同頭零正文 |
| Pagefind 404/503/405 | `no-store` | `nosniff`；405 另帶 `Allow: GET, HEAD` | 錯誤與鑑權敏感邊界 |
| 搜尋索引/正文、首頁目錄、AI 清單/分片/圖譜 | `public, max-age=300, s-maxage=3600` | `application/json; charset=utf-8` | 構建期快照 |
| 公告列表與單條 | dev `no-store`；生產 `public, max-age=60` | `application/json; charset=utf-8` | `import.meta.env.DEV` 決定是否含 draft |

安全加固：輸出 `escape` 轉義；外鏈 `target="_blank" rel="noopener noreferrer"`；Markdown `allowDangerousHtml:false`、`allowDangerousProtocol:false`；`safeActivityUrl` 只放行 HTTP(S)；結構化資料 `<` 轉義；sitemap 校驗 `updatedAt`；分片正則阻止路徑穿越；端點無鑑權。

## 環境變數與繫結表

| 變數 / 繫結 | 使用位置 | 優先順序與預設值 | 作用 |
| --- | --- | --- | --- |
| `ARTICLE_API_URL` | `functions/_shared/articlePage.mjs` | 文章側首選 | 文章詳情與 sitemap 基址 |
| `PUBLIC_GALLERY_API_URL` | 同上 | 文章側第三選 | 無獨立文章 API 時降級到畫廊 API 同源地址 |
| `PUBLIC_ARTICLE_API_URL` | 同上 | 文章側次選 | 與前端共享的文章 API 地址 |
| `COMMUNITY_API_URL` | `functions/_shared/communityPage.mjs` | 社群側首選 | 活動/系列詳情與社群 sitemap |
| `PUBLIC_COMMUNITY_API_URL` | 同上 | 社群側次選 | 與前端共享的社群 API |
| `env.ASSETS` | 全部函式入口與共享渲染器 | Cloudflare Pages 注入 | 靜態模板、`apply`/`read` 頁面、`/pagefind-packs/{locale}/{前缀}.json` |
| `PUBLIC_SITE_URL` | AI 清單/分片/圖譜、`site.origin` 回退 | 預設 `https://kamitsubaki.wiki` | 決定 `origin` 與絕對 URL |
| `PUBLIC_EDITOR_API_BASE`、`PUBLIC_SUPPORT_API_BASE`、`PUBLIC_COLLABORATORS_API_BASE` | `scripts/build-online.mjs` | 統一指向 `https://api.kamitsubaki.wiki` | 編輯器、支援與協作方服務基址 |
| `PUBLIC_EVENTS_API_BASE` | `scripts/build-online.mjs` | `https://kamitsubaki-events-api.apikatsuwiki.workers.dev` | 事件服務基址 |
| `PAGES_MAX_FILES` | `scripts/audit-pages-assets.mjs` | 覆蓋 `CLOUDFLARE_PAGES_FREE_MAX_FILES=20000`，須正整數 | 檔案數預算 |

## 常見錯誤與排查表

| 現象 | 可能原因 | 定位與處置 |
| --- | --- | --- |
| 文章頁 `503` | 遠端非 2xx、10 秒超時、缺 `article`/`title`/`body`、模板不可用 | 檢查文章側變數優先順序、上游連通性、`{locale}/articles/read/` 產物；`functions/_shared/articlePage.mjs` |
| 社群頁 `503 Project template unavailable` | `/{locale}/community/{kind}/read/` 模板不可用 | 檢查對應語言構建產物 |
| 社群頁 `404 Not found` | locale 非法或 id 不匹配 `^[-a-z0-9]{1,100}` | 核對大小寫與特殊符號 |
| Pagefind 分片 `404` | locale/name 非法、包缺失、`pack[name]` 非字串、雜湊不符 | 確認 `packPagefindFragments` 已執行且產物含 `pagefind-packs` |
| Pagefind 分片 `503` | 包請求非 404 的非成功狀態、JSON 損壞、異常 | 單獨請求 `/pagefind-packs/{locale}/{hex[:2]}.json` |
| `Sitemap service unavailable` | 文章 sitemap 遠端超時/網路錯誤/JSON 失敗 | 檢查文章側變數與上游狀態 |

## 維護注意事項與章際導航

契約以 `version` / `schema` 演進；切基址只需調環境變數優先順序；`noStore` 與 `public` 語義不可統一。新增 Pages 端點須評估 ≤ 20000 檔案與 25 MiB 單檔案，分片包上限 1 MiB。Sitemap 上游 `nextOffset` 須嚴格遞增整數；社群 `id`/`kind` 非法是整請求級錯誤，文章側靜默跳過。驗證：`pnpm test`、`pnpm build:online`、`pnpm check:online-build`、`pnpm pages:assets:audit`。


參見：`/zh/docs/repowiki/architecture-overview/`、`/zh/docs/repowiki/reader-and-i18n-pipeline/`、`/zh/docs/repowiki/search-and-index-shards/`、`/zh/docs/repowiki/community-events-and-nearby/`、`/zh/docs/repowiki/editor-and-submission-workflow/`、`/zh/docs/repowiki/build-and-quality-toolchain/`。
