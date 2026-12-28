---
book: repowiki
chapter: search-and-index-shards
locale: zh
order: 5
title: "搜索索引与分片检索"
summary: "解析站点检索体系：构建期由预渲染 JSON API、Pagefind 分片索引与身份索引产出检索资产，运行时由统一入口编排身份索引、Pagefind 全文与 Fuse 容错三层召回并合并去重。"
---

> 本章拆解站点的检索链路：构建期由预渲染 JSON API、Pagefind 分片索引与轻量身份索引共同产出检索资产，运行时由 `src/lib/pagefindSearch.mjs` 编排「内存身份索引 + Pagefind 全文 + Fuse 拼写容错」三层召回，按 id 与 URL 合并去重后交给对话框渲染。

## 双引擎架构与职责边界

站点检索由三层能力叠加而成：

| 层 | 载体 | 覆盖能力 | 触发条件 | 代价 |
|---|---|---|---|---|
| 身份索引（主路径） | `/pagefind/{locale}/identity-index.json`，内存常驻 | 精确、前缀、多词包含、子串、拼写容错 | 生产构建默认路径 | 一次 fetch 后纯内存匹配 |
| Pagefind 全文 | `dist/pagefind/{locale}/` 分片与 WASM | 标题、别名、小节标题、描述与正文 | 与身份索引并行执行 | 按需下载分片与 fragment |
| Fuse.js 容错 | 动态导入的 `fuse.js/basic` | 拼写错误与近似写法 | 身份索引零命中且达长度门槛 | 首次需要时才加载 |

边界有三条：

1. 身份索引承担精确召回；生产构建在 `pagefindRecord` 中传 `omitIdentityFilter: true`，不再写 identity 过滤器，源码注释的理由是避免每次按键下载约 2172 个 filter 键（约 315 KB）与 CJK 的 100 分片下载。
2. Pagefind 只负责正文语义召回，查询始终显式传入归一化查询串，生产路径不调用 `engine.search(null)`，以免触发全分片下载并让 WASM 内存被上千条单字噪声污染。
3. Fuse 仅作兜底：前两层都未命中时才对身份键做模糊匹配。

统一入口是 `src/lib/pagefindSearch.mjs` 的 `searchPagefind(engine, query, kinds, locale, options)`；UI 侧 `src/scripts/siteSearch.js` 先用 `foldCjkSearchText` 折叠查询再调用。

```text
siteSearch.js 折叠查询 -> searchPagefind -> searchIdentityIndex 与 engine.search 并行 -> CJK 前缀保护 -> mergeIdentityAndPagefindResults -> 分页渲染
```

## 构建期索引生成链路

检索资产全部在 `astro:build:done` 阶段一次性生成：

1. 预渲染路由 `search-index.json.ts` 与 `search-body.json.ts` 为每个 locale 产出元数据条目与清洗后的正文映射。
2. `scripts/pagefind-integration.mjs` 的 `generatePagefind(directory)` 并行读取五种语言（`zh`、`zh-tw`、`zh-hk`、`ja`、`en`）的两份 JSON。
3. 聚合跨语言名称：以 `entry.id` 为键把各语言的 `title` 与 `identityAliases` 累积进 `crossLocaleNamesByEntity`。
4. 逐语言建索引：`createIndex({ forceLanguage, writePlayground: false, includeCharacters: '.' })`（`zh*` 取 `zh`），每批 32 条调用 `addHTMLFile(pagefindRecord(...))` 并逐条检查 `result.errors`。
5. 写盘与瘦身：`writeFiles` 到 `dist/pagefind/{locale}` 后删除 8 个未用捆绑文件（三个 UI 包的 js/css 与 `pagefind-highlight.js`、`pagefind-worker.js`），写出 `identity-index.json`，再 `deleteIndex()`；全部结束后在 `finally` 中 `close()`。
6. `scripts/pack-pagefind-fragments.mjs` 把 fragment 目录打包为 base64 JSON 并删除源目录。

`scripts/search-index-integration.mjs` 是独立链路（插件名 `wiki-search-index`）：`astro:config:done` 解析 origin，`astro:build:done` 以 16 路并发读取 `dist` 下所有 `.html`，抽取 canonical 与可索引性信息并写出 sitemap 切片。

```text
预渲染 search-index.json 与 search-body.json -> generatePagefind 逐语言建索引 -> 写出 identity-index.json -> packPagefindFragments 打包分片
```

### pagefindRecord 的权重与元数据

`pagefindRecord(entry, body, options)` 把一条记录转换成 Pagefind 可识别的 HTML 文档，权重分层：

| 片段 | 权重 | 内容 |
|---|---|---|
| 标题层（h1） | `data-pagefind-weight="7"` | 原始标题，必要时追加折叠标题 |
| 别名层 | `data-pagefind-weight="5"` | 去重别名，追加折叠别名与紧凑别名 |
| 小节标题层 | `data-pagefind-weight="3"` | 去重 headings，追加 `headingKey` |
| 正文层 | 默认 | 描述（追加 `descriptionKey`）与清洗后的正文 |
| 路径 token 层 | `data-pagefind-weight="0.5"` | `path` 或 `url` 剥离非字母数字字符 |

同时写入 `title`、`id`、`kind`（兼作 `kind` 过滤器）、`description`、`subtitle` 五类 `data-pagefind-meta` 字段与 `identityPriority` 排序字段（artist 分组为 1，其余 0）。仅当 `options.omitIdentityFilter` 为假时才追加 identity 过滤器片段，候选值取自标题与 artist 分组的 `identityAliases`，每个候选同时写入折叠与紧凑形式。

### CJK 折叠与跨语言别名

`src/lib/cjkSearch.mjs` 的 `foldCjkSearchText(value)` 为构建期与运行期共用，流水线是 NFKC → 转小写 → 日文新字体与异体字映射（内置确定性字符对表）→ OpenCC 繁转简（`opencc-js/t2cn`）→ 片假名转平假名 → 空白折叠；`foldCjkChar` 提供单字符版本供高亮映射使用。源码注释说明该实现把客户端包体从 `opencc-js/full` 的 1.15 MiB 降到 103 KB，并避免对中文文本误跑日文转换造成的字符损坏。

折叠结果仅在与原文不同才追加进 Pagefind 记录，避免摘录被污染。跨语言别名通过 `crossLocaleNamesByEntity` 注入：同一实体在任意语言下的标题与身份别名都会合并进当前语言记录的 `aliases` 与 `identityAliases`，因此日文或英文标题在任意语言站点都能被检索到。

### 身份索引 wire format

`buildIdentityIndexPayload(entries, locale, crossLocaleNamesByEntity)` 产出紧凑数组格式，文件头为 `version: 1`、`schema: kamitsubaki-wiki-identity-index`、`locale`、`total`、`items`，每行九列：

| 下标 | 字段 | 说明 |
|---|---|---|
| 0 | `id` | 条目 id（`entity:{entityId}` 或 `log:{entryId}`） |
| 1 | `url` | 站内路径 |
| 2 | `title` | 展示标题 |
| 3 | `kind` | 实体类型或 `log` |
| 4 | `priority` | 优先级权重 |
| 5 | `subtitle` | 副标题，截断 100 字符 |
| 6 | `description` | 描述，截断 220 字符 |
| 7 | `identityKeys` | 折叠身份键集合，最多 24 个 |
| 8 | `aliasBag` | 折叠别名与副标题拼接的检索袋，截断 520 字符 |

`priority` 由 kind 决定：`person`、`virtual-avatar`、`artist`、`unit`、`isotope` 为 2；`project`、`organization`、`work-release`、`live` 为 1；其余 0。缺标题或 URL 的条目跳过。

## 运行时检索编排与合并去重

`searchPagefind` 先把 `kinds` 转成 `{ kind: { any: kinds } }` 过滤器，空查询直接返回空数组。分支如下：

| 条件 | 行为 |
|---|---|
| `options.identityIndex` 存在，或 `options.identityIndexUrl` 可下载 | 并行执行 `searchIdentityIndex(...)` 与 `engine.search(normalizedQuery, { filters })`，再做 CJK 前缀保护与合并去重 |
| 身份索引不可用（如独立测试用的最小 Pagefind 索引） | 先跑普通 `engine.search`，再读 `engine.filters()`；若有 identity 过滤键，用 `engine.search(null, { filters: { ...filters, identity: normalizedQuery }, sort: { identityPriority: 'desc' } })` 精确筛选；仍无结果且全文也无结果时走 `legacyFuzzyIdentities` |

`loadIdentityIndex(identityIndexUrl)` 以模块级 `Map` 缓存 fetch 的 Promise（同源凭证、失败返回 `null`）；`hydrateIdentityIndex(payload)` 还原记录、建立 `recordsByKey` 反查表与懒加载的 Fuse 实例（`includeScore`、`ignoreLocation`、`threshold: 0.5`），并派生 `titleKey`（首个身份键，缺失时回退为折叠标题）与 `haystack`（`titleKey` + 全部身份键 + 别名袋）。

**CJK 前缀保护**：身份索引零命中而 Pagefind 有结果时，用 `[a-z0-9]{4,}` 提取拉丁 token，取前两个做带引号的二次检索；任一 token 检索为空即清空 Pagefind 结果，防止前缀截断把长词退化成首字母或前两字造成的噪声。

**合并去重**：`mergeIdentityAndPagefindResults(identityResults, pagefindResults, identityByUrl)` 维护 `seenIds` 与 `seenUrls`。身份结果按 id 与 URL 双重去重并排前；Pagefind 结果仅按 id 立即去重，URL 级重复在惰性 `data()` 中判定——`meta.id` 已见于 `seenIds` 或 `url` 命中身份结果 URL 集合时，返回带 `__duplicate: true` 的副本由 UI 层跳过。legacy 路径在末尾做一次 id 去重。

### 身份索引五级打分

`searchIdentityIndex(index, foldedQuery, kinds = null, limit = 36)` 对每条记录按顺序判定，命中即停：

| 阶段 | 条件 | 分数 | tier |
|---|---|---|---|
| 标题精确 | `titleKey` 等于查询或其紧凑形式 | 1200 + priority×90 | 3 |
| 身份键精确 | 任一身份键等于查询或其紧凑形式 | 1050 + priority×90 | 3 |
| 标题前缀 | `titleKey` 以查询开头 | 760 + priority×60 − min(80, titleKey 长度) | 2 |
| 身份键前缀 | 任一身份键以查询开头 | 680 + priority×55 | 2 |
| 多词包含 | token 数大于 1，且每个 token 都能在标题/身份键或 `haystack` 中找到 | 540 + titleHits×70 + priority×35 | 2 |
| 标题子串 | 查询长度 ≥ 2 且 `titleKey` 包含查询 | 460 + priority×40 − min(60, titleKey 长度) | 1 |
| 身份键子串 | 查询长度 ≥ 2 且任一身份键包含查询 | 400 + priority×30 | 1 |

紧凑形式由 `compactSearchToken` 生成：删除字母之间与词尾的点号，使 `V.W.P` 与 `VWP` 等价。

**拼写容错**：仅当上述阶段全部零命中、查询不含空格且达长度门槛（纯 CJK 至少 2 字符，其他至少 4 字符）时，才用 Fuse 对身份键集合检索；阈值随长度收紧为 `(字符数 ≥ 9 ? 2 : 1) / 字符数`，最多取 12 条并按 id 去重，最终分 `300 + round((1 − score) × 120) + priority × 40`，tier 记为 1。

排序为分数降序，同分时标题长度升序再按字典序，最后按 `limit` 截断。返回项是轻量句柄：含 `id`、`url`、`score`、`matchTier`、`source: 'identity'`，`data()` 返回缓存对象（`url`、空 `excerpt` 与 `meta` 的 id/title/kind/description/subtitle），无需再触碰 Pagefind 分片。

## 结果呈现：高亮、片段与分页

`src/scripts/siteSearch.js` 负责把统一结果数组渲染成对话框内容：

- **高亮**：`findFoldedHighlightRanges(source, query, foldText, foldChar)` 逐字符折叠源串并记录每个折叠字符对应的原始 UTF-16 偏移，对去重后按长度降序的 token 全量扫描，把命中区间映射回原始切片并合并重叠；`appendHighlightedText` 据此插入文本节点与 mark 节点，无命中时直接设置 `textContent`。
- **片段择优**：`chooseResultSnippet` 在描述与摘录间选择——只有其一时取该值；两者都有时，token 命中「标题 + 描述」用描述，否则命中摘录用摘录，兜底回描述。
- **分页**：`showNext` 每次取 12 条并 `await result.data()`，跳过 `__duplicate`，用 `renderedUrls` 按归一化路径去重后追加；「继续查看」文案含已展示数与总数，展示完即隐藏。
- **计数文案**：`resultCount(copy, count)` 支持 `singular|plural` 模板（英文为 `{count} result|{count} results`）。
- **路径归一**：`searchResultPath(url)` 以 `https://kamitsubaki.wiki` 为基准解析 `pathname + search + hash`，失败回退 `#`。

## 快捷键与对话框交互

`src/lib/searchShortcut.mjs` 只处理平台差异、不绑定事件：`isApplePlatform({ platform, userAgent })` 用 `/mac|iphone|ipad|ipod/i` 判型，`getSearchShortcut` 返回 `⌘K` 或 `Ctrl+K`，`formatShortcut` 在非 Apple 平台把 `⌘` 换成 `Ctrl`、`⇧` 换成 `Shift`；`siteSearch.js` 启动时写入所有 `data-search-shortcut` 元素。

对话框行为要点：

- 打开：`data-search-open` 触发器、`Cmd/Ctrl + K`，或带 `query`/`kind` 详情的 `wiki:open-search` 事件。
- 键盘：焦点在输入框时 `ArrowDown`/`ArrowUp` 以 `aria-activedescendant` 循环切换，`Enter` 触发点击，`Escape` 关闭；输入法组合期间（`isComposing`）不响应。
- 防抖：`input` 延迟 70 毫秒、`compositionend` 延迟 50 毫秒；每次检索递增 `queryGeneration`，过期批次与过期文章结果丢弃。
- 分类过滤：`[data-search-kind]` 按钮设置 `activeKind`（`all` 视为不过滤），检索时用 `searchKindGroups[activeKind]` 展开为 kind 数组。
- 预热与缓存：`warmSearchEngine(locale)` 打开时并行预取身份索引、引擎与 CJK 模块；`loadEngine(locale)` 用 `Map` 缓存引擎 Promise（失败时清除以便重试），`loadCjkHelpers()` 惰性导入折叠模块，失败时降级到 `normalizeSearchText` 与单字符 NFKC 折叠。
- 关闭动画默认 190 毫秒，`prefers-reduced-motion` 下为 0，关闭后恢复焦点并释放滚动锁。

`searchKindGroups` 定义八个 UI 分组到 kind 的映射：artist 对应 `virtual-avatar`、`software-voice`、`person`、`unit`、`artist`；song 对应 `work-track`、`song`；album 对应 `work-release`、`album`；live 对应 `live-event`；project、lore（`lore-concept`）、organization、log 各自对应同名或近似 kind。

静态索引不覆盖运行时发布的专栏文章，由 `searchDynamicArticles(query, locale, apiBase, signal)` 补充：请求 `{apiBase}/api/articles?locale={contentLocale}&q={query}&offset=0`（`zh*` 取 `zh`），超时由 `AbortSignal.timeout(3500)` 控制并与外部 signal 合并，最多取 4 条，映射为 `/{locale}/articles/read/{id}/` 路径与 `kind: 'article'`。仅在未选分类或选了 `log` 时触发，渲染非阻塞——本地命中先出，文章结果随后追加。基址来自 `PUBLIC_AI_OBSERVER_API_BASE`，缺省 `https://api.kamitsubaki.wiki`。

## 分片打包与本地开发中间件

`scripts/pack-pagefind-fragments.mjs` 解决 Cloudflare Pages 的文件数量与单文件体积限制：按 `^(?:zh|ja|en)_([a-f0-9]{7,64})\.pf_fragment`（带行尾锚点）匹配片段名，不匹配即抛错；以哈希前两位为分包键，把原始字节转 base64 写入 `dist/pagefind-packs/{locale}/{hash2}.json`；单包超过 1 MiB 抛出响应预算错误；所有替换包写完后才删除原 fragment 目录，并返回 `{ fragments, packs }` 计数。

`scripts/local-pagefind-plugin.mjs` 注册名为 `wiki-local-pagefind` 的 Vite 插件，在 `configureServer` 与 `configurePreviewServer` 挂载同一份中间件：只拦截 `/pagefind/` 开头的路径，含 `..` 段返回 400；优先读 `dist` 静态文件，未命中时按 `/pagefind/{locale}/fragment/{name}` 模式从对应分包解出 base64 片段返回，仍未命中则交给 Astro 默认处理器；Content-Type 按后缀设置（`.js`、`.json`、`.wasm`、其余为 `application/octet-stream`），统一 `Cache-Control: no-store`。由于直接读 `dist`，本地预览依赖一次完整构建产物。

## 预渲染检索 API 字段表

`src/pages/[locale]/search-index.json.ts`（`prerender: true`，按 `supportedLocales` 生成静态路径）返回：

| 字段 | 类型 | 说明 |
|---|---|---|
| `version` | number | 固定为 1 |
| `schema` | string | `kamitsubaki-wiki-search-index` |
| `generatedAt` | string | ISO 时间戳 |
| `stats` | object | `total`、`byLocale`、`byKind` |
| `entries` | array | 条目数组 |

条目主体来自 `src/lib/entityIndex.mjs` 的 `buildEntityIndex(locale)`（以注册表为键做 WeakMap 缓存、按 `locale::origin` 记忆），路由剔除 `text`、`sections`、`relatedIds` 以保持轻量，再追加 `logs` 集合中属于当前 locale 的条目（id 形如 `log:{entryId}`）。每条含 `id`、`title`、`aliases`、`identityAliases`、`path`、`url`、`entityId`、`translationKey`、`locale`、`kind`、`subtitle`、`year`、`artists`、`description`、`headings`、`image` 及折叠后的 `titleKey`、`aliasKey`、`descriptionKey`、`headingKey`；`subtitle` 由最多两个关联艺人名与年份拼接，`identityAliases` 额外收录复合标题拆分、罗马字与 ruby 读音。

`src/pages/[locale]/search-body.json.ts` 返回 `version`、`schema`（`kamitsubaki-wiki-search-body`）、`generatedAt`、`locale` 与 `bodies`：实体以 `entity:{entityId}` 为键、值为折叠后的 `text`；日志以 `log:{entryId}` 为键、值为「扁平化元数据 + 正文」经 `cleanIndexText(..., 1100)` 清洗再折叠的文本。两个路由响应头均为 `Content-Type: application/json; charset=utf-8` 与 `Cache-Control: public, max-age=300, s-maxage=3600`。

`src/lib/searchIndex.mjs` 提供共用纯函数：`flattenIndexMetadata`（递归摊平，忽略 `license`、`theme`、`officialLinks`、`featuredEntries`）、`cleanIndexText`（剥离 front matter、代码围栏、模板语法、HTML 标签、链接括号、时间戳与表格分隔线，上限 7000 字符）、`extractIndexSections`（最多 16 个小节、220 字符摘录）、`extractIndexHeadings`（最多 24 个标题）、`buildIndexAliases`（聚合名称、复合标题拆分、罗马字、艺人、编号、别名、表演者、制作人员、标签、流派与 SEO 关键词，单条上限 160 字符并按小写去重）、`buildIndexDescription`（优先作者描述，否则回退到首个不短于 24 字符的段落）、`buildIndexStats`、`slugifyHeading`；`src/lib/searchMetadata.mjs` 提供 `productionOrigin`、`absoluteUrl`、`buildSearchAlternates`、`buildPageStructuredData` 与 `serializeStructuredData`。

索引刷新是构建期全量的：`wiki-pagefind` 在 `astro:build:done` 打印 `Pagefind public records` 与 `Pagefind fragment packs`，`wiki-search-index` 打印 `Sitemap generated for N canonical, indexable pages.`。预渲染产物意味着编辑内容后必须重新完整构建才会产出新索引，缓存头只影响新鲜度。sitemap 按每 5000 条切分为 `sitemap-N.xml`，`sitemap.xml` 索引额外列出两个动态站点地图；`readSearchPage` 要求无 `noindex`/`none`、无 `refresh` 跳转、存在 canonical 且其 origin 与路径与页面一致、不带查询串与锚点。当前没有单文件增量写入；引入增量需在实体索引层加改动哈希比对并只重建受影响的 `bodies` 键。

## 组件职责对照表

| 模块 / 路径 | 核心职责 | 关键输入输出或依赖 |
|---|---|---|
| `scripts/pagefind-integration.mjs` | 建 Pagefind 索引、裁剪无用资源、写出身份索引 | 读两份预渲染 JSON；依赖 `pagefind`、`siteSearch.mjs`、`cjkSearch.mjs`、`searchIdentity.mjs` |
| `scripts/pack-pagefind-fragments.mjs` | fragment 打包为不超过 1 MiB 的 base64 JSON 并删除源目录 | 读 `dist/pagefind/{locale}/fragment`；写 `dist/pagefind-packs/{locale}/{hash2}.json` |
| `scripts/local-pagefind-plugin.mjs` | 开发与预览的 `/pagefind/` 中间件，支持解包 fragment | 读 `dist` 与分包目录；响应带 `no-store` |
| `scripts/search-index-integration.mjs` | 判定可索引性、生成 sitemap 切片与索引 | 读 `dist/**/*.html`；依赖 `searchMetadata.mjs` |
| `scripts/eval-search-harness.mjs` | 召回、零结果、分片预算（≤25）与体积回归 | `pnpm eval:search`；读 `dist` |
| `src/lib/pagefindSearch.mjs` | 双引擎编排、CJK 前缀保护、合并去重、身份索引缓存 | 导出 `searchPagefind`、`loadIdentityIndex` |
| `src/lib/searchIdentity.mjs` | 身份索引构建、水合与五级打分检索 | 导出 `buildIdentityIndexPayload`、`hydrateIdentityIndex`、`searchIdentityIndex`、`compactSearchToken` |
| `src/lib/cjkSearch.mjs` | CJK 折叠：NFKC、日文异体字、繁转简、片假名转平假名 | 导出 `foldCjkChar`、`foldCjkSearchText`；依赖 `opencc-js/t2cn` |
| `src/lib/searchIndex.mjs` | 文本清洗、别名与描述提取、标题与小节抽取、统计 | 导出 `flattenIndexMetadata`、`cleanIndexText`、`extractIndexSections`、`extractIndexHeadings`、`buildIndexAliases`、`buildIndexDescription`、`buildIndexStats` |
| `src/lib/searchMetadata.mjs` | origin、绝对 URL、备用链接与结构化数据序列化 | 导出 `productionOrigin`、`absoluteUrl`、`buildSearchAlternates`、`buildPageStructuredData`、`serializeStructuredData` |
| `src/lib/searchShortcut.mjs` | 平台快捷键判定与文案格式化 | 导出 `isApplePlatform`、`getSearchShortcut`、`formatShortcut` |
| `src/lib/siteSearch.mjs` | kind 分组、文本归一化、结果路径解析 | 导出 `searchKindGroups`、`normalizeSearchText`、`searchResultPath` |
| `src/lib/entityIndex.mjs` | 由实体注册表生成检索条目 | 导出 `buildEntityIndex`；依赖 `entityRegistry.mjs` |
| `[locale]/search-index.json.ts` 与 `search-body.json.ts` | 预渲染元数据索引与正文映射 API | 分别输出 `entries` 与 `bodies` |
| `src/scripts/siteSearch.js` | 对话框控制：加载、检索、高亮、分页、键盘、动态文章 | 依赖 `pagefindSearch.mjs`、`siteSearch.mjs`、`searchShortcut.mjs`、`icons.mjs`、`loadingStatus.mjs`、`modalScroll.mjs`、`articleCopy.mjs` |
| `src/components/SiteSearch.astro` | 对话框结构、多语言文案与结果类型标签 | 经 `data-copy` 传入 `resultCountTemplate` 与 `resultKinds` |

## 故障排查

| 现象 | 可能原因 | 定位方式 |
|---|---|---|
| 搜索无任何结果 | 身份索引 404、引擎加载失败 | 查 `loadIdentityIndex` 的 Promise 与 `identityIndexByKey` 缓存，确认 `identity-index.json` 与 `pagefind.js` 可访问 |
| 结果全是单字母或短前缀噪声 | CJK 前缀截断回退未被拦截 | 确认身份索引零命中时拉丁 token 的带引号二次检索分支生效 |
| 身份结果与全文结果重复 | 合并去重未生效 | 查 `seenIds`、`seenUrls`、`__duplicate` 标记与 UI 层跳过逻辑 |
| 拼写容错不生效 | 查询含空格或未达长度门槛 | 对照纯 CJK 至少 2 字符、其他至少 4 字符的门槛与阈值公式 |
| 构建抛出 `Pagefind index unavailable` | `createIndex` 返回错误或无索引对象 | 查看拼接后的错误输出，确认 `includeCharacters` 与 `forceLanguage` |
| 构建抛出 `Unexpected Pagefind fragment name` | fragment 命名不匹配正则 | 对照「语言前缀 + 7–64 位十六进制哈希 + `.pf_fragment`」命名规则 |
| 构建抛出 `Pagefind pack exceeds its response budget.` | 单个分包超过 1 MiB | 减少同一哈希前缀下的 fragment 数量 |
| 开发或预览找不到 fragment | 中间件未挂载，或 `dist` 未构建 | 确认 `localPagefind()` 同时注册在两个钩子，且存在 `dist/pagefind-packs` |
| 快捷键显示 `Ctrl` 而非 `⌘` | 平台判定未命中 | 检查传入的 `navigator.platform` 与 `userAgent` |
| 高亮未生效 | CJK 折叠模块加载失败或查询为空 | 查 `loadCjkHelpers` 是否降级到 `normalizeSearchText` |
| 分类过滤后结果为空 | 传入 kind 与条目实际 kind 不匹配 | 对照 `searchKindGroups` 与条目 `kind`（实体为 `entityType`，日志为 `log`） |
| 内容更新后线上仍是旧结果 | 未重新构建或缓存未过期 | 确认完整构建已完成并等待缓存窗口 |
| 评估脚本报分片预算超限 | 查询退化为宽泛匹配 | 运行 `pnpm eval:search` 查看各用例的 `newShards` |
