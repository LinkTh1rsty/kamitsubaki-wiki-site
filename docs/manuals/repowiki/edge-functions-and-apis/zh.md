---
book: repowiki
chapter: edge-functions-and-apis
locale: zh
order: 9
title: "边缘函数与 API 参考"
summary: "解析 Cloudflare Pages Functions 的文章与社区 SSR、动态 Sitemap、Pagefind 分片、Pages 侧预渲染 JSON 端点以及 AI 索引与流式问答的实现和调用契约。"
---

> 本章列出边缘函数、动态 sitemap、Pagefind 分片、Pages JSON 与 AI 接口的路径、参数、响应字段和缓存策略。

## 运行时边界与分层

Astro 静态输出叠加 Cloudflare Pages Functions。`functions/**` 运行期访问 `https://api.kamitsubaki.wiki` 与 `env.ASSETS`；`src/pages/**/*.json.ts` 的 `GET: APIRoute` 构建期产出 JSON 快照。隔离开发环境由 `workspaceBoundary()` 设置 CSP 并将动态路由接到本地 API；`scripts/audit-online-build.mjs` 在构建后检查发布页面中的 API 地址和编辑器配置。Node `>=24.22.1 <25`；下列正则整串匹配，`{locale}` 取 `zh`/`zh-tw`/`zh-hk`/`ja`/`en`。

### 端点总览表

除注明外均为 `GET`。
| 端点/路由 | 方法或触发方式 | 职责 | 关键参数 |
| --- | --- | --- | --- |
| `/{locale}/articles/read/` | GET `onRequestGet` | `id` 合法则 301；否则回退 | `id`，`^[a-z0-9-]{1,120}` |
| `/{locale}/articles/read/{id}/` | GET `onRequestGet` | SSR 文章 HTML | `locale`、`id` |
| `/{locale}/community/activities/{id}/` | GET `onRequestGet` | 活动 SSR；`apply`/`read` 静态 | `locale`、`id`；kind=`activity` |
| `/{locale}/community/series/{id}/` | GET `onRequestGet` | 系列 SSR；`read` 静态 | `locale`、`id`；kind=`series` |
| `/articles-dynamic-sitemap.xml` | GET `onRequestGet` | 文章 sitemap v0.9 | 内部 `offset` |
| `/community-dynamic-sitemap.xml` | GET `onRequestGet` | 活动/系列 sitemap v0.9 | 内部 `offset` |
| `/pagefind/{locale}/fragment/{name}.pf_fragment` | GET / HEAD `onRequest` | 解码包返回分片字节 | `locale`、`name` |
| `/{locale}/search-index.json` | GET 预渲染 | 轻量搜索索引 | `locale` |
| `/{locale}/search-body.json` | GET 预渲染 | 全文折叠键 | `locale` |
| `/{locale}/catalog-index.json` | GET 静态路径 | 目录实体与关系 | `locale` |
| `/{locale}/article-entities.json` | GET 静态路径 | 文章侧栏实体 | `locale` |
| `/{locale}/article-links.json` | GET 静态路径 | 内链解析与降级跳转 | `locale` |
| `/{locale}/missing-data.json` | GET 静态路径 | 内容质量审计清单 | `locale` |
| `/{locale}/home-catalog.json` | GET 预渲染 | 首页封面墙目录 | `locale`，回退 `defaultLocale` |
| `/{locale}/game-index.json` | GET 静态路径 | 游戏专区条目 | `locale` |
| `/{locale}/editor-catalog.json` | GET 预渲染 | 编辑器词条选择器 | `locale`，非法回退 `zh` |
| `/{locale}/editor-source/{collection}/{bucket}.json` | GET 预渲染 | 按桶加载源码 | `collection`、`bucket` 0–7 |
| `/{locale}/dashboard/announcements.json` | GET 预渲染 | 公告列表 | `locale`；dev 含 draft |
| `/{locale}/dashboard/announcements/{id}.json` | GET `getStaticPaths` | 单条公告 | `id`=`translationKey` 或 `entry.id` |
| `/ai-index.json` | GET 预渲染 | AI 索引清单 + v2 兼容条目 | 无 |
| `/ai-index/{locale}/{collection}.json` | GET 预渲染 | 语言 × 知识域分片 | `locale`、`collection` |
| `/ai-index/{locale}/graph.json` | GET 预渲染 | 观测者图谱节点 | `locale` |
| `/chronicle/catalog.json` | GET 预渲染 | 年表公开元数据 | 无 |
| `/{locale}/gallery/` | 前端页，非 JSON 端点 | `data-api` 指向上游画廊 API | `data-gallery`、`data-api`、`data-image-origin`、`data-locale`、`data-copy` |

### 函数与路由职责对照表

| 模块/路径 | 核心职责 | 关键输入输出或依赖 |
| --- | --- | --- |
| `functions/[locale]/articles/read/index.js` | `Response.redirect(..., 301)` 或静态回退 | `{request, env, params}`；`env.ASSETS.fetch(request)` |
| `functions/[locale]/articles/read/[id].js` | `renderArticlePage` → `onRequestGet` | `functions/_shared/articlePage.mjs` |
| `functions/[locale]/community/activities/[id].js` | `apply`/`read` 静态代理；否则 `renderCommunityPage(context, 'activity')` | 同步三元分派，无 IO |
| `functions/[locale]/community/series/[id].js` | `read` 静态代理；否则 `renderCommunityPage(context, 'series')` | `functions/_shared/communityPage.mjs` |
| `functions/pagefind/[locale]/fragment/[name].js` | 方法/正则校验、包定位、Base64 解码 | `onRequest({request, env, params})`；`env.ASSETS.fetch` |
| `functions/_shared/articlePage.mjs` | `renderArticlePage`、`articleSitemap`；`apiBase`、`canonical`、`escape`/`xml`、`noStore`、`errorCopy`、`renderErrorPage` | `src/lib/articleReaderPresentation.mjs`、`src/lib/articleMarkdownRenderer.mjs` |
| `functions/_shared/communityPage.mjs` | `renderCommunityPage`、`communitySitemap`、`unavailablePage` | `micromark`、`micromark-extension-gfm` |
| `src/pages/[locale]/search-index.json.ts`、`search-body.json.ts` | 索引 v1 与全文键 v1 | `src/lib/searchIndex.mjs`、`src/lib/contentSource.mjs` |
| `src/pages/[locale]/catalog-index.json.ts`、`article-entities.json.ts`、`article-links.json.ts`、`missing-data.json.ts` | 四类实体快照 | `getEntityRegistry`、`src/lib/entityRegistry.mjs`、`src/lib/entityLabels.mjs` |
| `src/pages/ai-index.json.ts`、`src/pages/ai-index/[locale]/[collection].json.ts` | AI 清单与分片 | `src/lib/aiIndex.mjs`、`src/lib/searchIndex.mjs` |
| `scripts/pack-pagefind-fragments.mjs` | 聚合分片为包索引并删原目录 | `packPagefindFragments(directory, locales)` → `{fragments, packs}` |


## 调用链路与请求时序

文章阅读请求顺序：

1. `/{locale}/articles/read/?id={slug}` 命中 `functions/[locale]/articles/read/index.js` 的 `onRequestGet`。
2. `id` 匹配 `^[a-z0-9-]{1,120}` → 301，`Location=/{locale}/articles/read/{encodeURIComponent(id)}/`；否则 `env.ASSETS.fetch(request)`。
3. 路径式 URL 命中 `functions/[locale]/articles/read/[id].js` → `renderArticlePage({request, env, params})`。
4. 零 IO 校验 `locale ∈ {'zh','zh-tw','zh-hk','ja','en'}` 与 id 正则，失败 404 错误页。
5. `source = locale.startsWith('zh') ? 'zh' : locale`；请求 `{apiBase}/api/articles/items/{encodeURIComponent(id)}?locale={source}`，`Accept: application/json`、`AbortSignal.timeout(10000)`。
6. 远端 404 → 404 错误页；其他非 2xx、超时、JSON 异常、缺 `article`/`title`/`body` → `catch` → 503 错误页。
7. `env.ASSETS.fetch(new Request(new URL('/{locale}/articles/read/', request.url)))`；`asset.ok` 假或缺 `env.ASSETS` → 503。
8. 函数式回调替换 `<title>`、description、robots、canonical、OG/Twitter、LD+JSON、`data-article-id`、`h1`、`data-article-meta`、`data-article-summary`、`data-article-body` 与 `hreflang` 链接。
9. `200 text/html; charset=utf-8` + `noStore`；`articleHTML`、`articleMetaHTML` 产出正文与元信息。

```text
浏览器 -> functions 入口 -> _shared 渲染器 -> 远端 API -> env.ASSETS 模板 -> meta 与正文注入 -> 浏览器
```


## 文章读取与服务端路由


| 分组 | 字段/参数 | 位置 | 规则与行为 |
| --- | --- | --- | --- |
| 重定向请求 | `id` | query，可选 | 长度 1–120，小写字母/数字/短横线；不接受大写与符号 |
| SSR 请求 | `params.locale` | path | 五种语言白名单；`zh*` 映射 `source='zh'` |
| SSR 请求 | `params.id` | path | `^[a-z0-9-]{1,120}`；失败 404 |
| SSR 请求 | `Accept` / `signal` | 头/选项 | `application/json` / `AbortSignal.timeout(10000)` |
| 远端响应 | `summary` | string，可选 | 缺失时 `body` 去标签与 Markdown 记号、压空白后截前 180 字 |
| 远端响应 | `author` / `publishedAt` / `updatedAt` | 可选 | LD+JSON 的 `author.name` 回退 `Kamitsubaki Wiki` |
| 远端响应 | `fallback` | boolean，可选 | 为真时 canonical 强制 `/zh/articles/read/{id}/` |
| 成功响应 | `Content-Type` / `Cache-Control` | 头 | `text/html; charset=utf-8` / `no-store` |

| 模板锚点 | 注入内容 |
| --- | --- |
| `<link rel="canonical">` | `canonical(fallback ? 'zh' : locale, id)`；站点根 `https://kamitsubaki.wiki` |
| `og:type` / `og:title` / `og:description` / `og:url` | `article` / `displayTitle` / `summary` / url |
| `application/ld+json` | `@type: Article`，`headline`、`description`、`url`、`author`、`datePublished`、`dateModified`、`inLanguage`；`<` 转义为 `\u003c` |
| 旧版 `/{locale}/articles/` 链接 | 仅带 `hreflang` 的锚点改为 `/{locale}/articles/read/{id}/` |
| `<article data-article-body>` | 开标签加 `data-article-ssr="true"`，内部 `articleHTML(article.body, locale)` |

`errorCopy(locale, status)` 仅 404/503，返回 `title`、`body`、`back`；非法语言降级 `zh`；错误页含 `noindex`。

| 语言判定 | 404 标题 / 返回 | 503 标题 / 返回 |
| --- | --- | --- |
| `en` | Article not found / Back to articles | Article temporarily unavailable / Back to articles |
| `ja` | 記事が見つかりません / 記事一覧に戻る | 記事を読み込めませんでした / 記事一覧に戻る |
| `zh-tw` / `zh-hk` | 找不到這篇文章 / 返回文章專欄 | 文章暫時無法載入 / 返回文章專欄 |
| 默认（含 `zh`） | 找不到这篇文章 / 返回文章专栏 | 文章暂时无法加载 / 返回文章专栏 |


## 社区活动与系列 API


| 阶段 | 断言或动作 |
| --- | --- |
| 快速失败 | `languages.includes(locale)` 且 `/^[-a-z0-9]{1,100}/.test(id)`，否则 `404 Not found` + `noStore` |
| 远端请求 | `GET {apiBase}/api/community-activities/{kind==='series'?'series/':'items/'}{encodeURIComponent(id)}`；`Accept: application/json`，`AbortSignal.timeout(10000)` |
| 文档 | `doc = data.series \|\| data.activity` |
| 模板 | `/{locale}/community/{series\|activities}/read/`；失败 `503 Project template unavailable` |
| 本地化 | `doc.sourceLocale === 'zh'` 且繁体目标时 `convertChineseValue`，否则 `String(v \|\| '')` |
| 正文 | `micromark` + `gfm()` + `gfmHtml()`，`allowDangerousHtml:false`、`allowDangerousProtocol:false` |

### 请求/响应字段表（社区详情）

| 分组 | 字段 | 说明与约束 |
| --- | --- | --- |
| 路径输入 | `params.locale` / `params.id` | 五种语言；`[-a-z0-9]` 长度 1–100；`apply`/`read` 保留字 |
| 远端 | `doc.title` / `body` / `summary` | 标题、GFM 正文、摘要，经 `value()` |
| 远端 | `organizer`、`organizerUrl`、`edition`、`updatedAt`、`changeNote`、`originalSchedule`、`locationPrecision`、`status` | facts 条目；`updatedAt` 截前 10 字符 |
| 远端 | `doc.poster` / `doc.media[]` | 封面或 `role==='poster'`；`media` 含 `src`、`alt`、`author`、`sourceTitle`、`sourceUrl` |
| 集合 | `data.points[]` | `label`、`type`、`schedule`；`timed` 生成 `data-community-local-time` |
| 响应标记 | `data-community-document` / `data-community-id` / `data-community-rendered` / `data-community-has-points` | `activity` 或 `series`、转义 id、`true`、是否有有效日程点 |

| 能力 | 活动 | 系列 |
| --- | --- | --- |
| `poster` / `facts` | 位置由 `activityDetailMarkup` 决定；主办者、时区（全天）、地点 | 顶部封面；主办者、时区、精度与地点、期数、更新时间、变更说明、原日程 |
| `schedule` / `points` | 日程面板与「本地时间」行；跳过 points 由详情组件接管 | 时区展示；截止日期时间线与本地时间节点 |
| `editions` 卡片网格 | 无 | 「当前活跃版本」+ 全部版本卡片 |
| 导航与 OG | 参与入口、笔记段、ICS 导出，`og:type=article` | 期号归档与活动卡片，`og:type=website` |

元信息「存在即替换、缺失追加到 `</head>` 前」：OG `og:title`/`og:description`/`og:url`/`og:type`/`og:image`；Twitter `twitter:card`（有封面 `summary_large_image`）、`twitter:title`、`twitter:description`。`hreflang` 把 `zh-Hans-CN`、`zh-Hant-TW`、`zh-Hant-HK` 映射并重写 canonical。正文链：`value(doc.body)` → micromark GFM → `<img>` 匹配 `doc.media` → `galleryPreviewMarkup`（192/480/960）→ 外链补 `target="_blank" rel="noopener noreferrer"` → `safeActivityUrl`/`escape` 过滤，非 HTTP(S) 丢弃。
ICS 需 `data.points` 非空、`doc.schedule.kind !== undated`、有 `<a data-community-export hidden>` 占位，链接 `{apiBase}/api/community-activities/items/{id}/calendar.ics?locale={locale}`。`unavailablePage` 的 404/503 带 `no-store`、`nosniff`、`noindex,nofollow`，503 追加重试链接并隐藏 `data-community-correct`/`data-community-export`，内容区可带 `data-community-unavailable="true"`。

## 动态 Sitemap API


| 字段 / 维度 | 文章 Sitemap | 社区 Sitemap |
| --- | --- | --- |
| 来源 API | `/api/articles/sitemap?offset={n}` | `/api/community-activities/sitemap?offset={n}` |
| `row.id` | `^[a-z0-9-]{1,120}`，非法静默跳过 | `^[-a-z0-9]{1,100}`，非法抛异常 → 503 |
| 分类字段 | `row.locale` ∈ `zh`/`ja`/`en` | `row.kind` ∈ `activity`/`series` |
| 时间字段 | `updatedAt`，前 10 字符匹配 `YYYY-MM-DD` 才写 `<lastmod>` | `updated_at.slice(0,10)`，无格式校验 |
| 语言展开 | `zh` → `zh`/`zh-tw`/`zh-hk` 三条 | 五种语言各一条 |
| URL 规则 | `https://kamitsubaki.wiki/{locale}/articles/read/{id}/` | `series` → `/{locale}/community/series/{id}/`，其余 `/{locale}/community/activities/{id}/` |
| 页面上限 | 100 | 200 |
| 失败正文 | `Sitemap service unavailable` | `Project sitemap unavailable` |
| 成功缓存 | `no-store` + `nosniff` | `public, max-age=30`，无 `nosniff` |


```bash
curl -i https://your-domain/articles-dynamic-sitemap.xml
curl -i https://your-domain/community-dynamic-sitemap.xml
```

期望 200、`application/xml; charset=utf-8`；文章侧 `no-store`、社区侧 `public, max-age=30`。503 时按正文区分来源，检查 `apiBase`、`nextOffset` 严格递增。`sitemap.xml` 由 `scripts/search-index-integration.mjs` 的 `astro:build:done` 钩子生成，每 5000 条切 `sitemap-N.xml`，动态 sitemap 列入 `<sitemapindex>`；`readSearchPage` 抽取 canonical / alternate / og:image，跳过 `noindex`。

## Pagefind 分片 API


| 分组 | 字段 | 要求 / 行为 |
| --- | --- | --- |
| 方法 | `GET` / `HEAD` | 其他（含 `OPTIONS`）立即 `405` + `Allow: GET, HEAD`，不解析路径与 IO |
| 路径 | `params.locale` | `zh`/`zh-tw`/`zh-hk`/`ja`/`en` |
| 路径 | `params.name` | `^(zh\|ja\|en)_([a-f0-9]{7,64})\.pf_fragment`，hex 7–64；拒绝路径穿越与空名 |
| 一致性 | `match[1]` | 等于 `locale.startsWith('zh') ? 'zh' : locale`；`zh-tw`/`zh-hk` 共用 `zh_` |
| 成功头 | `Content-Type` / `Content-Length` | `application/octet-stream` / 十进制字节数；HEAD 保留但正文 `null` |
| 成功头 | `Cache-Control` / `X-Content-Type-Options` | `public, max-age=31536000, immutable` / `nosniff` |
| 404 | `Not found` | 非法 locale/name、语言不一致、包请求 404、包缺失、`Object.hasOwn(pack, name)` 为假或值非字符串、哈希不符 |
| 503 | `Search fragment unavailable` | 包请求非 404 的非成功状态，或顶层 `catch` 的任意异常 |

解码 `Uint8Array.from(atob(encoded), c => c.charCodeAt(0))`，按每字符一字节还原，不适合多字节文本往返。404/503/405 用 `no-store` + `nosniff`；成功一年 `immutable`，刷新须换分片名或部署版本。
`scripts/pack-pagefind-fragments.mjs`：读 `pagefind/{locale}/fragment` → 正则校验文件名 → 按 `hash.slice(0,2)` 分组 → Base64、键为完整分片名 → 写 `pagefind-packs/{locale}/{前缀}.json` → 单包超 1 MiB 抛错 → 全部写完才删原 `fragment` 目录。

| 差异项 | `scripts/local-pagefind-plugin.mjs`（本地） | 生产路由 |
| --- | --- | --- |
| 优先级 | 排除路径穿越 → 读静态分片 → 失败后解码包索引 | 直接 `env.ASSETS.fetch` 包索引并解码 |
| 失败回退 | 回退默认开发服务器处理器 | 404 或 503 |



### 按功能分组的响应字段表

| 分组 / 端点 | 顶层字段 | 关键条目字段 |
| --- | --- | --- |
| 搜索索引 `/{locale}/search-index.json` | `version: 1`、`schema: kamitsubaki-wiki-search-index`、`generatedAt`、`stats`（`total`、`byLocale`、`byKind`）、`entries` | `id`、`title`、`aliases`、`path`、`url`、`entityId`、`translationKey`、`headings`、`locale`、`kind`、`description`，及 `foldCjkSearchText` 生成的 `titleKey`、`aliasKey`、`descriptionKey`、`headingKey`；全文键不在此 |
| 搜索正文 `/{locale}/search-body.json` | `version: 1`、`schema: kamitsubaki-wiki-search-body`、`generatedAt`、`locale`、`bodies` | `kind:id` → 扁平字符串；元数据 + 正文折叠后截断 1100 字符；`flattenIndexMetadata` 忽略 license、theme、officialLinks、featuredEntries |
| 目录 `/{locale}/catalog-index.json` | `version: 2`、`locale`、`entities`、`relations` | `entities` 为 `list(locale)` 映射 `{...data, path}`；`relations` 由 `getOutgoingRelations(id)` 展开 |
| 文章实体 `/{locale}/article-entities.json` | `entities` | `id`、`name`、`aliases`、`type`、`typeLabel`（`entityLabel`）、`image`（`thumbnailUrl(..., 192)`）、`path`；排除 `entityType === 'editorial-article'` |
| 文章链接 `/{locale}/article-links.json` | `entries`、`legacy`、`redirects` | `entries[].data`：`id`、`name`、`title`、`romanizedName`、`romanizedTitle`、`entityType`、`performers`、`primaryArtist`；另有 `url`、空 `body`；`legacy` 仅 `src/data/article-legacy.json` 中 `locale === 'zh'` 且经 `registry.resolveEntity` 回查成功项；`redirects` 来自 `registry.legacyRoutes` |
| 公告 `/{locale}/dashboard/announcements.json` 与 `{id}.json` | 列表为 `dashboardAnnouncementIndex(...)` 数组，单条为 `renderAnnouncement(entry)` 对象 | 列表项 `id`、`title`、`summary`、`updatedAt`；`id` 取 `entry.data.translationKey \|\| entry.id` |
| 编辑器目录 `/{locale}/editor-catalog.json` | 数组（V3 记录 + legacy 组） | V3 记录 `kind`、`id`、`entityType`、`typeLabel`、`title`、`summary`、`image`、`romanized`、`aliases`、`path`、`sourceLocale`、`url`；`kinds` 限定 songs、projects、logs、people、units、isotopes、releases、lives、organizations、lore；legacy 组筛选 `schemaVersion !== 2`，仅有 ID 无公开 url |
| 编辑器源码 `/{locale}/editor-source/{collection}/{bucket}.json` | `files` | 源码相对路径 → 源码文本；`bucket` 0–7 共 8 桶，并发上限 16，按 `src/content/{collection}/` 前缀过滤 |
| AI 清单 `/ai-index.json` | `version: 3`、`schema: kamitsubaki-wiki-ai-index`、`generatedAt`、`layout: locale-collection-shards`、`shardCount`、`locales`、`collections`、`shards`、`compatibility: v2-compact-entries`、`entries` | 兼容条目仅 `title`、`text`（截断 1600）、`url`、`locale`；`shards[]` 为 `{locale, collection}` |
| AI 分片 `/ai-index/{locale}/{collection}.json` | `version: 3`、`schema: kamitsubaki-wiki-ai-index-shard`、`generatedAt`、`manifest: /ai-index.json`、`locale`、`collection`、`kind`、`stats`、`entries` | `kind` 为去尾随 s 的单数形态；`stats` 由 `buildIndexStats(entries)` 生成；条目字段见 AI 能力一节 |
| 观测图谱 `/ai-index/{locale}/graph.json` | `version: 2`、`schema: kamitsubaki-wiki-observer-graph`、`generatedAt`、`locale`、`origin`、`nodeCount`、`stats`（按 kind）、`nodes` | `id`、`entryId`、`url`、`title`、`kind`、`subtitle`、`year`、`image`、`aliases`（≤10）、`artists`（≤4）、`description`（220 字截断）、`sections`（≤6：`title`/`anchor`/`excerpt`）、`related`（≤32） |

`game-index.json` 的 `kind` 映射：`person`/`virtual-avatar`/`unit`/`software-voice` → `artist`，`work-track` → `song`，`work-release` → `album`，`project` → `project`，其余 `null` 过滤。AI 分片校验 `locale ∈ supportedLocales`、`collection ∈ aiIndexCollections`，否则 404；`Symbol.for(kamitsubaki.aiIndex.collectionCache)` 在 `globalThis` 挂 `Map` 缓存集合 Promise。四类 entity 端点共用 `getEntityRegistry`。

发布门禁：`scripts/release-build.mjs` → `scripts/build-online.mjs` → `scripts/audit-online-build.mjs`，另有 `scripts/audit-pages-assets.mjs`（20000 文件、25 MiB 单文件、`PAGES_MAX_FILES` 须正整数；输出 `root`、`maxBytes`、`filesScanned`、`nearFileLimit`、`tooManyFiles`、`byDirectory`、`largest`、`oversized`）。`scripts/audit-online-build.mjs` 逐语言校验 `data-editor-enabled`、`data-editor-local`、`data-editor-api`、`data-article-api`、工作流页 `data-api`（gallery、media、chronicle/submit、community/* 等），`data-*api*` 不得指向 `localhost` / `127.0.0.1`；`zh/index.html` 不含 `src="/_editor/"`，编辑器页加载 `/_editor/workbench.js`；产物 ≤ 20000 文件。

Gallery 非独立 JSON 端点：`src/pages/[locale]/gallery/index.astro` 上游 `PUBLIC_GALLERY_API_URL || PUBLIC_AI_OBSERVER_API_BASE || https://api.kamitsubaki.wiki`，图片源 `PUBLIC_GALLERY_IMAGE_ORIGIN || https://images.kamitsubaki.wiki`；DOM 以 `data-gallery`、`data-api`、`data-image-origin`、`data-locale`、`data-copy` 驱动脚本。

## AI 能力


| 模块 | 职责 | 关键暴露项 |
| --- | --- | --- |
| `src/lib/chatPresentationStore.mjs` | 闭包持有消息列表、运行态、epoch 与订阅快照；`WeakMap` 绑定 DOM 根节点 | `chatPresentationStore(root)`：`append`、`patch`、`addSource`、`remove`、`clear`、`running`、`setDraft`、`subscribe`、`getSnapshot` |
| `src/lib/aiStream.mjs` | SSE 事件解析与跨 TCP 段增量分块，兼容旧适配器 | `createAiStreamParser()`、`parseAiStreamChunk(chunk, previousRemainder)` |
| `src/lib/aiMarkdownRenderer.mjs` | 懒加载 Markdown + GFM + KaTeX + DOMPurify | `loadAiMarkdownRenderer()` |
| `src/lib/aiResponseLocale.mjs` | 地区语言归一化、后端语言契约、繁简转换 | `normalizeAiResponseLocale`、`isTraditionalAiResponseLocale`、`getAiResponseLocaleProfile`、`buildAiLocaleRequest`、`convertAiResponseText`、`loadTraditionalConverters` |
| `src/lib/aiIndex.mjs` | 知识域、分片描述符、条目构造 | `aiIndexCollections`、`buildAiIndexShardDescriptors`、`buildAiIndexEntries` |

`aiIndexCollections` 冻结 `['entities','logs']`；`buildAiIndexShardDescriptors(locales)` 产出 `{locale, collection, kind, path}`，`path=/ai-index/{locale}/{collection}.json`。正文上限 artist 8000、album 4200、song 2200、project 7000、log 5200；并发 32。`buildAiIndexEntries` 对 `entities` 委托 `buildEntityIndex`，`logs` 按 `data.locale === locale` 过滤，合并 `flattenIndexMetadata` 与正文后清洗截断。

| 参数/字段 | 位置 | 说明 |
| --- | --- | --- |
| `locale` | URL 路径段 | 必须属于支持语言集合，否则 404；默认回退 `zh` |
| `collection` | URL 路径段 | `entities` 或 `logs`，非法或为空 404；无查询参数 |
| `version` / `schema` | 顶层 | `3` / `kamitsubaki-wiki-ai-index-shard` |
| `manifest` / `stats` / `entries` | 顶层 | 固定 `/ai-index.json` / `buildIndexStats(entries)` / 条目数组 |
| `title` / `aliases` / `description` / `headings` / `text` | 条目 | 清洗截断后的标题、别名、描述、正文标题列表、合并元数据与正文的全文 |


### 前端流式集成步骤

1. `chatPresentationStore(root)` → `append(user, input)` 拿 handle → `patch(handle, {streaming: true})`、`patch({text})`、`patch(handle, {thinking: false})`、`addSource(handle, {url, title})`、`running(false)`；`clear()` 递增 epoch 触发重建。
2. 每字节块调 `parseAiStreamChunk(chunk, previousRemainder)` 分发 `events`，`remainder` 原样回填；返回 `{events, remainder}`。`createAiStreamParser()` 丢弃无 `event` 或 `[DONE]` 事件，JSON 失败回退 `invalid_stream_event`。
3. `loadAiMarkdownRenderer()` 用单一 `rendererPromise` 初始化一次，按需注入 KaTeX 样式（`body.dataset.katexCss`），并行导入 DOMPurify、KaTeX、micromark 及 gfm/math；顺序 micromark → DOMPurify 净化 → 外链补 `target="_blank" rel="noopener noreferrer"` → `DocumentFragment`；失败清空 `rendererPromise` 重试。
4. `buildAiLocaleRequest(locale)` 生成契约并把 `responseInstruction` 加入系统提示；繁体地区用 `isTraditionalAiResponseLocale` 决定是否转换；流结束 `convertAiResponseText(raw, locale)`。配置覆盖简体中文、繁体中文（台湾）、繁体中文（香港）、日语、英语，含 `languageTag`、`responseLanguage`、`responseVariant`；`normalizeAiResponseLocale` 归约别名并回退 `zh`；opencc-js 懒加载，结果 `Object.freeze`。
5. `aiPageContext.mjs` 提供 `url`、`h1`（≤160）、`description`（≤260）、`headings`（≤18 条）、`sections`、`text`、`kind`（`home`/`article`/`page`）、`data-entity-id` 的 `slug`、FNV-1a `contentHash`、`locale`；跳过 `[data-ai-chat]`、`[data-obs-rail]`、`[data-obs-brief-card]`。

异常与网络：解析失败保留上一条有效回复；网络断开保留 last remainder 并以同一 request id 续拉；不可用展示 `offlineFallback`；认证挑战带 `returnTo`；超时「停止生成」；空内容 `emptyResponse`。实现无偏移量协商字段，续传取决于上游回放。

## 缓存与 CORS/安全策略表
| 接口/场景 | `Cache-Control` | 其他响应头 | 说明 |
| --- | --- | --- | --- |
| 文章 SSR 成功页 | `no-store` | `nosniff`；`robots: index, follow, max-image-preview:large` | 变更即时生效 |
| 文章动态 sitemap | `no-store` | `nosniff`；`application/xml; charset=utf-8` | 每次重新聚合 |
| 社区成功页 | `public, max-age=30` | `nosniff` | CDN 分担热点流量 |
| Pagefind 分片成功 | `public, max-age=31536000, immutable` | `application/octet-stream`、`Content-Length`、`nosniff` | 文件名含哈希；HEAD 同头零正文 |
| Pagefind 404/503/405 | `no-store` | `nosniff`；405 另带 `Allow: GET, HEAD` | 错误与鉴权敏感边界 |
| 搜索索引/正文、首页目录、AI 清单/分片/图谱 | `public, max-age=300, s-maxage=3600` | `application/json; charset=utf-8` | 构建期快照 |
| 公告列表与单条 | dev `no-store`；生产 `public, max-age=60` | `application/json; charset=utf-8` | `import.meta.env.DEV` 决定是否含 draft |

安全加固：输出 `escape` 转义；外链 `target="_blank" rel="noopener noreferrer"`；Markdown `allowDangerousHtml:false`、`allowDangerousProtocol:false`；`safeActivityUrl` 只放行 HTTP(S)；结构化数据 `<` 转义；sitemap 校验 `updatedAt`；分片正则阻止路径穿越；端点无鉴权。

## 环境变量与绑定表

| 变量 / 绑定 | 使用位置 | 优先级与默认值 | 作用 |
| --- | --- | --- | --- |
| `ARTICLE_API_URL` | `functions/_shared/articlePage.mjs` | 文章侧首选 | 文章详情与 sitemap 基址 |
| `PUBLIC_GALLERY_API_URL` | 同上 | 文章侧第三选 | 无独立文章 API 时降级到画廊 API 同源地址 |
| `PUBLIC_ARTICLE_API_URL` | 同上 | 文章侧次选 | 与前端共享的文章 API 地址 |
| `COMMUNITY_API_URL` | `functions/_shared/communityPage.mjs` | 社区侧首选 | 活动/系列详情与社区 sitemap |
| `PUBLIC_COMMUNITY_API_URL` | 同上 | 社区侧次选 | 与前端共享的社区 API |
| `env.ASSETS` | 全部函数入口与共享渲染器 | Cloudflare Pages 注入 | 静态模板、`apply`/`read` 页面、`/pagefind-packs/{locale}/{前缀}.json` |
| `PUBLIC_SITE_URL` | AI 清单/分片/图谱、`site.origin` 回退 | 缺省 `https://kamitsubaki.wiki` | 决定 `origin` 与绝对 URL |
| `PUBLIC_EDITOR_API_BASE`、`PUBLIC_SUPPORT_API_BASE`、`PUBLIC_COLLABORATORS_API_BASE` | `scripts/build-online.mjs` | 统一指向 `https://api.kamitsubaki.wiki` | 编辑器、支持与协作方服务基址 |
| `PUBLIC_EVENTS_API_BASE` | `scripts/build-online.mjs` | `https://kamitsubaki-events-api.apikatsuwiki.workers.dev` | 事件服务基址 |
| `PAGES_MAX_FILES` | `scripts/audit-pages-assets.mjs` | 覆盖 `CLOUDFLARE_PAGES_FREE_MAX_FILES=20000`，须正整数 | 文件数预算 |

## 常见错误与排查表

| 现象 | 可能原因 | 定位与处置 |
| --- | --- | --- |
| 文章页 `503` | 远端非 2xx、10 秒超时、缺 `article`/`title`/`body`、模板不可用 | 检查文章侧变量优先级、上游连通性、`{locale}/articles/read/` 产物；`functions/_shared/articlePage.mjs` |
| 社群页 `503 Project template unavailable` | `/{locale}/community/{kind}/read/` 模板不可用 | 检查对应语言构建产物 |
| 社群页 `404 Not found` | locale 非法或 id 不匹配 `^[-a-z0-9]{1,100}` | 核对大小写与特殊符号 |
| Pagefind 分片 `404` | locale/name 非法、包缺失、`pack[name]` 非字符串、哈希不符 | 确认 `packPagefindFragments` 已执行且产物含 `pagefind-packs` |
| Pagefind 分片 `503` | 包请求非 404 的非成功状态、JSON 损坏、异常 | 单独请求 `/pagefind-packs/{locale}/{hex[:2]}.json` |
| `Sitemap service unavailable` | 文章 sitemap 远端超时/网络错误/JSON 失败 | 检查文章侧变量与上游状态 |

## 维护注意事项与章际导航

契约以 `version` / `schema` 演进；切基址只需调环境变量优先级；`noStore` 与 `public` 语义不可统一。新增 Pages 端点须评估 ≤ 20000 文件与 25 MiB 单文件，分片包上限 1 MiB。Sitemap 上游 `nextOffset` 须严格递增整数；社区 `id`/`kind` 非法是整请求级错误，文章侧静默跳过。验证：`pnpm test`、`pnpm build:online`、`pnpm check:online-build`、`pnpm pages:assets:audit`。


参见：`/zh/docs/repowiki/architecture-overview/`、`/zh/docs/repowiki/reader-and-i18n-pipeline/`、`/zh/docs/repowiki/search-and-index-shards/`、`/zh/docs/repowiki/community-events-and-nearby/`、`/zh/docs/repowiki/editor-and-submission-workflow/`、`/zh/docs/repowiki/build-and-quality-toolchain/`。
