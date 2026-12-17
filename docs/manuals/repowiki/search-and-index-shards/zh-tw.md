---
book: "repowiki"
chapter: "search-and-index-shards"
locale: "zh-tw"
order: 5
title: "搜尋索引與分片檢索"
summary: "解析站點檢索體系：構建期由預渲染 JSON API、Pagefind 分片索引與身份索引產出檢索資產，執行時由統一入口編排身份索引、Pagefind 全文與 Fuse 容錯三層召回併合並去重。"
generatedFromHash: "2e499040e4404c13fe52"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 本章拆解站點的檢索鏈路：構建期由預渲染 JSON API、Pagefind 分片索引與輕量身份索引共同產出檢索資產，執行時由 `src/lib/pagefindSearch.mjs` 編排「記憶體身份索引 + Pagefind 全文 + Fuse 拼寫容錯」三層召回，按 id 與 URL 合併去重後交給對話方塊渲染。

## 雙引擎架構與職責邊界

站點檢索由三層能力疊加而成：

| 層 | 載體 | 覆蓋能力 | 觸發條件 | 代價 |
|---|---|---|---|---|
| 身份索引（主路徑） | `/pagefind/{locale}/identity-index.json`，記憶體常駐 | 精確、字首、多詞包含、子串、拼寫容錯 | 生產構建預設路徑 | 一次 fetch 後純記憶體匹配 |
| Pagefind 全文 | `dist/pagefind/{locale}/` 分片與 WASM | 標題、別名、小節標題、描述與正文 | 與身份索引並行執行 | 按需下載分片與 fragment |
| Fuse.js 容錯 | 動態匯入的 `fuse.js/basic` | 拼寫錯誤與近似寫法 | 身份索引零命中且達長度門檻 | 首次需要時才載入 |

邊界有三條：

1. 身份索引承擔精確召回；生產構建在 `pagefindRecord` 中傳 `omitIdentityFilter: true`，不再寫 identity 過濾器，原始碼註釋的理由是避免每次按鍵下載約 2172 個 filter 鍵（約 315 KB）與 CJK 的 100 分片下載。
2. Pagefind 只負責正文語義召回，查詢始終顯式傳入歸一化查詢串，生產路徑不呼叫 `engine.search(null)`，以免觸發全分片下載並讓 WASM 記憶體被上千條單字噪聲汙染。
3. Fuse 僅作兜底：前兩層都未命中時才對身份鍵做模糊匹配。

統一入口是 `src/lib/pagefindSearch.mjs` 的 `searchPagefind(engine, query, kinds, locale, options)`；UI 側 `src/scripts/siteSearch.js` 先用 `foldCjkSearchText` 摺疊查詢再呼叫。

```text
siteSearch.js 折叠查询 -> searchPagefind -> searchIdentityIndex 与 engine.search 并行 -> CJK 前缀保护 -> mergeIdentityAndPagefindResults -> 分页渲染
```

## 構建期索引生成鏈路

檢索資產全部在 `astro:build:done` 階段一次性生成：

1. 預渲染路由 `search-index.json.ts` 與 `search-body.json.ts` 為每個 locale 產出後設資料條目與清洗後的正文對映。
2. `scripts/pagefind-integration.mjs` 的 `generatePagefind(directory)` 並行讀取五種語言（`zh`、`zh-tw`、`zh-hk`、`ja`、`en`）的兩份 JSON。
3. 聚合跨語言名稱：以 `entry.id` 為鍵把各語言的 `title` 與 `identityAliases` 累積進 `crossLocaleNamesByEntity`。
4. 逐語言建索引：`createIndex({ forceLanguage, writePlayground: false, includeCharacters: '.' })`（`zh*` 取 `zh`），每批 32 條呼叫 `addHTMLFile(pagefindRecord(...))` 並逐條檢查 `result.errors`。
5. 寫盤與瘦身：`writeFiles` 到 `dist/pagefind/{locale}` 後刪除 8 個未用捆綁檔案（三個 UI 包的 js/css 與 `pagefind-highlight.js`、`pagefind-worker.js`），寫出 `identity-index.json`，再 `deleteIndex()`；全部結束後在 `finally` 中 `close()`。
6. `scripts/pack-pagefind-fragments.mjs` 把 fragment 目錄打包為 base64 JSON 並刪除源目錄。

`scripts/search-index-integration.mjs` 是獨立鏈路（外掛名 `wiki-search-index`）：`astro:config:done` 解析 origin，`astro:build:done` 以 16 路併發讀取 `dist` 下所有 `.html`，抽取 canonical 與可索引性資訊並寫出 sitemap 切片。

```text
预渲染 search-index.json 与 search-body.json -> generatePagefind 逐语言建索引 -> 写出 identity-index.json -> packPagefindFragments 打包分片
```

### pagefindRecord 的權重與後設資料

`pagefindRecord(entry, body, options)` 把一條記錄轉換成 Pagefind 可識別的 HTML 文件，權重分層：

| 片段 | 權重 | 內容 |
|---|---|---|
| 標題層（h1） | `data-pagefind-weight="7"` | 原始標題，必要時追加摺疊標題 |
| 別名層 | `data-pagefind-weight="5"` | 去重別名，追加摺疊別名與緊湊別名 |
| 小節標題層 | `data-pagefind-weight="3"` | 去重 headings，追加 `headingKey` |
| 正文層 | 預設 | 描述（追加 `descriptionKey`）與清洗後的正文 |
| 路徑 token 層 | `data-pagefind-weight="0.5"` | `path` 或 `url` 剝離非字母數字字元 |

同時寫入 `title`、`id`、`kind`（兼作 `kind` 過濾器）、`description`、`subtitle` 五類 `data-pagefind-meta` 欄位與 `identityPriority` 排序欄位（artist 分組為 1，其餘 0）。僅當 `options.omitIdentityFilter` 為假時才追加 identity 過濾器片段，候選值取自標題與 artist 分組的 `identityAliases`，每個候選同時寫入摺疊與緊湊形式。

### CJK 摺疊與跨語言別名

`src/lib/cjkSearch.mjs` 的 `foldCjkSearchText(value)` 為構建期與執行期共用，流水線是 NFKC → 轉小寫 → 日文新字型與異體字對映（內建確定性字元對錶）→ OpenCC 繁轉簡（`opencc-js/t2cn`）→ 片假名轉平假名 → 空白摺疊；`foldCjkChar` 提供單字元版本供高亮對映使用。原始碼註釋說明該實現把客戶端包體從 `opencc-js/full` 的 1.15 MiB 降到 103 KB，並避免對中文文本誤跑日文轉換造成的字元損壞。

摺疊結果僅在與原文不同才追加進 Pagefind 記錄，避免摘錄被汙染。跨語言別名通過 `crossLocaleNamesByEntity` 注入：同一實體在任意語言下的標題與身份別名都會合並進當前語言記錄的 `aliases` 與 `identityAliases`，因此日文或英文標題在任意語言站點都能被檢索到。

### 身份索引 wire format

`buildIdentityIndexPayload(entries, locale, crossLocaleNamesByEntity)` 產出緊湊陣列格式，檔案頭為 `version: 1`、`schema: kamitsubaki-wiki-identity-index`、`locale`、`total`、`items`，每行九列：

| 下標 | 欄位 | 說明 |
|---|---|---|
| 0 | `id` | 條目 id（`entity:{entityId}` 或 `log:{entryId}`） |
| 1 | `url` | 站內路徑 |
| 2 | `title` | 展示標題 |
| 3 | `kind` | 實體型別或 `log` |
| 4 | `priority` | 優先順序權重 |
| 5 | `subtitle` | 副標題，截斷 100 字元 |
| 6 | `description` | 描述，截斷 220 字元 |
| 7 | `identityKeys` | 摺疊身份鍵集合，最多 24 個 |
| 8 | `aliasBag` | 摺疊別名與副標題拼接的檢索袋，截斷 520 字元 |

`priority` 由 kind 決定：`person`、`virtual-avatar`、`artist`、`unit`、`isotope` 為 2；`project`、`organization`、`work-release`、`live` 為 1；其餘 0。缺標題或 URL 的條目跳過。

## 執行時檢索編排與合併去重

`searchPagefind` 先把 `kinds` 轉成 `{ kind: { any: kinds } }` 過濾器，空查詢直接返回空陣列。分支如下：

| 條件 | 行為 |
|---|---|
| `options.identityIndex` 存在，或 `options.identityIndexUrl` 可下載 | 並行執行 `searchIdentityIndex(...)` 與 `engine.search(normalizedQuery, { filters })`，再做 CJK 字首保護與合併去重 |
| 身份索引不可用（如獨立測試用的最小 Pagefind 索引） | 先跑普通 `engine.search`，再讀 `engine.filters()`；若有 identity 過濾鍵，用 `engine.search(null, { filters: { ...filters, identity: normalizedQuery }, sort: { identityPriority: 'desc' } })` 精確篩選；仍無結果且全文也無結果時走 `legacyFuzzyIdentities` |

`loadIdentityIndex(identityIndexUrl)` 以模組級 `Map` 快取 fetch 的 Promise（同源憑證、失敗返回 `null`）；`hydrateIdentityIndex(payload)` 還原記錄、建立 `recordsByKey` 反查表與懶載入的 Fuse 例項（`includeScore`、`ignoreLocation`、`threshold: 0.5`），並派生 `titleKey`（首個身份鍵，缺失時回退為摺疊標題）與 `haystack`（`titleKey` + 全部身份鍵 + 別名袋）。

**CJK 字首保護**：身份索引零命中而 Pagefind 有結果時，用 `[a-z0-9]{4,}` 提取拉丁 token，取前兩個做帶引號的二次檢索；任一 token 檢索為空即清空 Pagefind 結果，防止字首截斷把長詞退化成首字母或前兩字造成的噪聲。

**合併去重**：`mergeIdentityAndPagefindResults(identityResults, pagefindResults, identityByUrl)` 維護 `seenIds` 與 `seenUrls`。身份結果按 id 與 URL 雙重去重並排前；Pagefind 結果僅按 id 立即去重，URL 級重複在惰性 `data()` 中判定——`meta.id` 已見於 `seenIds` 或 `url` 命中身份結果 URL 集合時，返回帶 `__duplicate: true` 的副本由 UI 層跳過。legacy 路徑在末尾做一次 id 去重。

### 身份索引五級打分

`searchIdentityIndex(index, foldedQuery, kinds = null, limit = 36)` 對每條記錄按順序判定，命中即停：

| 階段 | 條件 | 分數 | tier |
|---|---|---|---|
| 標題精確 | `titleKey` 等於查詢或其緊湊形式 | 1200 + priority×90 | 3 |
| 身份鍵精確 | 任一身份鍵等於查詢或其緊湊形式 | 1050 + priority×90 | 3 |
| 標題字首 | `titleKey` 以查詢開頭 | 760 + priority×60 − min(80, titleKey 長度) | 2 |
| 身份鍵字首 | 任一身份鍵以查詢開頭 | 680 + priority×55 | 2 |
| 多詞包含 | token 數大於 1，且每個 token 都能在標題/身份鍵或 `haystack` 中找到 | 540 + titleHits×70 + priority×35 | 2 |
| 標題子串 | 查詢長度 ≥ 2 且 `titleKey` 包含查詢 | 460 + priority×40 − min(60, titleKey 長度) | 1 |
| 身份鍵子串 | 查詢長度 ≥ 2 且任一身份鍵包含查詢 | 400 + priority×30 | 1 |

緊湊形式由 `compactSearchToken` 生成：刪除字母之間與詞尾的點號，使 `V.W.P` 與 `VWP` 等價。

**拼寫容錯**：僅當上述階段全部零命中、查詢不含空格且達長度門檻（純 CJK 至少 2 字元，其他至少 4 字元）時，才用 Fuse 對身份鍵集合檢索；閾值隨長度收緊為 `(字符数 ≥ 9 ? 2 : 1) / 字符数`，最多取 12 條並按 id 去重，最終分 `300 + round((1 − score) × 120) + priority × 40`，tier 記為 1。

排序為分數降序，同分時標題長度升序再按字典序，最後按 `limit` 截斷。返回項是輕量控制代碼：含 `id`、`url`、`score`、`matchTier`、`source: 'identity'`，`data()` 返回快取物件（`url`、空 `excerpt` 與 `meta` 的 id/title/kind/description/subtitle），無需再觸碰 Pagefind 分片。

## 結果呈現：高亮、片段與分頁

`src/scripts/siteSearch.js` 負責把統一結果陣列渲染成對話方塊內容：

- **高亮**：`findFoldedHighlightRanges(source, query, foldText, foldChar)` 逐字元摺疊源串並記錄每個摺疊字元對應的原始 UTF-16 偏移，對去重後按長度降序的 token 全量掃描，把命中區間映射回原始切片併合並重疊；`appendHighlightedText` 據此插入文本節點與 mark 節點，無命中時直接設定 `textContent`。
- **片段擇優**：`chooseResultSnippet` 在描述與摘錄間選擇——只有其一時取該值；兩者都有時，token 命中「標題 + 描述」用描述，否則命中摘錄用摘錄，兜底回描述。
- **分頁**：`showNext` 每次取 12 條並 `await result.data()`，跳過 `__duplicate`，用 `renderedUrls` 按歸一化路徑去重後追加；「繼續檢視」文案含已展示數與總數，展示完即隱藏。
- **計數文案**：`resultCount(copy, count)` 支援 `singular|plural` 模板（英文為 `{count} result|{count} results`）。
- **路徑歸一**：`searchResultPath(url)` 以 `https://kamitsubaki.wiki` 為基準解析 `pathname + search + hash`，失敗回退 `#`。

## 快捷鍵與對話方塊互動

`src/lib/searchShortcut.mjs` 只處理平臺差異、不繫結事件：`isApplePlatform({ platform, userAgent })` 用 `/mac|iphone|ipad|ipod/i` 判型，`getSearchShortcut` 返回 `⌘K` 或 `Ctrl+K`，`formatShortcut` 在非 Apple 平臺把 `⌘` 換成 `Ctrl`、`⇧` 換成 `Shift`；`siteSearch.js` 啟動時寫入所有 `data-search-shortcut` 元素。

對話方塊行為要點：

- 開啟：`data-search-open` 觸發器、`Cmd/Ctrl + K`，或帶 `query`/`kind` 詳情的 `wiki:open-search` 事件。
- 鍵盤：焦點在輸入框時 `ArrowDown`/`ArrowUp` 以 `aria-activedescendant` 迴圈切換，`Enter` 觸發點選，`Escape` 關閉；輸入法組合期間（`isComposing`）不響應。
- 防抖：`input` 延遲 70 毫秒、`compositionend` 延遲 50 毫秒；每次檢索遞增 `queryGeneration`，過期批次與過期文章結果丟棄。
- 分類過濾：`[data-search-kind]` 按鈕設定 `activeKind`（`all` 視為不過濾），檢索時用 `searchKindGroups[activeKind]` 展開為 kind 陣列。
- 預熱與快取：`warmSearchEngine(locale)` 開啟時並行預取身份索引、引擎與 CJK 模組；`loadEngine(locale)` 用 `Map` 快取引擎 Promise（失敗時清除以便重試），`loadCjkHelpers()` 惰性匯入摺疊模組，失敗時降級到 `normalizeSearchText` 與單字元 NFKC 摺疊。
- 關閉動畫預設 190 毫秒，`prefers-reduced-motion` 下為 0，關閉後恢復焦點並釋放滾動鎖。

`searchKindGroups` 定義八個 UI 分組到 kind 的對映：artist 對應 `virtual-avatar`、`software-voice`、`person`、`unit`、`artist`；song 對應 `work-track`、`song`；album 對應 `work-release`、`album`；live 對應 `live-event`；project、lore（`lore-concept`）、organization、log 各自對應同名或近似 kind。

靜態索引不覆蓋執行時釋出的專欄文章，由 `searchDynamicArticles(query, locale, apiBase, signal)` 補充：請求 `{apiBase}/api/articles?locale={contentLocale}&q={query}&offset=0`（`zh*` 取 `zh`），超時由 `AbortSignal.timeout(3500)` 控制並與外部 signal 合併，最多取 4 條，對映為 `/{locale}/articles/read/{id}/` 路徑與 `kind: 'article'`。僅在未選分類或選了 `log` 時觸發，渲染非阻塞——本地命中先出，文章結果隨後追加。基址來自 `PUBLIC_AI_OBSERVER_API_BASE`，預設 `https://api.kamitsubaki.wiki`。

## 分片打包與本地開發中間件

`scripts/pack-pagefind-fragments.mjs` 解決 Cloudflare Pages 的檔案數量與單檔案體積限制：按 `^(?:zh|ja|en)_([a-f0-9]{7,64})\.pf_fragment`（帶行尾錨點）匹配片段名，不匹配即拋錯；以雜湊前兩位為分包鍵，把原始位元組轉 base64 寫入 `dist/pagefind-packs/{locale}/{hash2}.json`；單包超過 1 MiB 丟擲響應預算錯誤；所有替換包寫完後才刪除原 fragment 目錄，並返回 `{ fragments, packs }` 計數。

`scripts/local-pagefind-plugin.mjs` 註冊名為 `wiki-local-pagefind` 的 Vite 外掛，在 `configureServer` 與 `configurePreviewServer` 掛載同一份中介軟體：只攔截 `/pagefind/` 開頭的路徑，含 `..` 段返回 400；優先讀 `dist` 靜態檔案，未命中時按 `/pagefind/{locale}/fragment/{name}` 模式從對應分包解出 base64 片段返回，仍未命中則交給 Astro 預設處理器；Content-Type 按字尾設定（`.js`、`.json`、`.wasm`、其餘為 `application/octet-stream`），統一 `Cache-Control: no-store`。由於直接讀 `dist`，本地預覽依賴一次完整構建產物。

## 預渲染檢索 API 欄位表

`src/pages/[locale]/search-index.json.ts`（`prerender: true`，按 `supportedLocales` 生成靜態路徑）返回：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `version` | number | 固定為 1 |
| `schema` | string | `kamitsubaki-wiki-search-index` |
| `generatedAt` | string | ISO 時間戳 |
| `stats` | object | `total`、`byLocale`、`byKind` |
| `entries` | array | 條目陣列 |

條目主體來自 `src/lib/entityIndex.mjs` 的 `buildEntityIndex(locale)`（以登錄檔為鍵做 WeakMap 快取、按 `locale::origin` 記憶），路由剔除 `text`、`sections`、`relatedIds` 以保持輕量，再追加 `logs` 集合中屬於當前 locale 的條目（id 形如 `log:{entryId}`）。每條含 `id`、`title`、`aliases`、`identityAliases`、`path`、`url`、`entityId`、`translationKey`、`locale`、`kind`、`subtitle`、`year`、`artists`、`description`、`headings`、`image` 及摺疊後的 `titleKey`、`aliasKey`、`descriptionKey`、`headingKey`；`subtitle` 由最多兩個關聯藝人名與年份拼接，`identityAliases` 額外收錄複合標題拆分、羅馬字與 ruby 讀音。

`src/pages/[locale]/search-body.json.ts` 返回 `version`、`schema`（`kamitsubaki-wiki-search-body`）、`generatedAt`、`locale` 與 `bodies`：實體以 `entity:{entityId}` 為鍵、值為摺疊後的 `text`；日誌以 `log:{entryId}` 為鍵、值為「扁平化後設資料 + 正文」經 `cleanIndexText(..., 1100)` 清洗再摺疊的文本。兩個路由響應頭均為 `Content-Type: application/json; charset=utf-8` 與 `Cache-Control: public, max-age=300, s-maxage=3600`。

`src/lib/searchIndex.mjs` 提供共用純函式：`flattenIndexMetadata`（遞迴攤平，忽略 `license`、`theme`、`officialLinks`、`featuredEntries`）、`cleanIndexText`（剝離 front matter、程式碼圍欄、模板語法、HTML 標籤、連結括號、時間戳與表格分隔線，上限 7000 字元）、`extractIndexSections`（最多 16 個小節、220 字元摘錄）、`extractIndexHeadings`（最多 24 個標題）、`buildIndexAliases`（聚合名稱、複合標題拆分、羅馬字、藝人、編號、別名、表演者、製作人員、標籤、流派與 SEO 關鍵詞，單條上限 160 字元並按小寫去重）、`buildIndexDescription`（優先作者描述，否則回退到首個不短於 24 字元的段落）、`buildIndexStats`、`slugifyHeading`；`src/lib/searchMetadata.mjs` 提供 `productionOrigin`、`absoluteUrl`、`buildSearchAlternates`、`buildPageStructuredData` 與 `serializeStructuredData`。

索引重新整理是構建期全量的：`wiki-pagefind` 在 `astro:build:done` 列印 `Pagefind public records` 與 `Pagefind fragment packs`，`wiki-search-index` 列印 `Sitemap generated for N canonical, indexable pages.`。預渲染產物意味著編輯內容後必須重新完整構建才會產出新索引，快取頭隻影響新鮮度。sitemap 按每 5000 條切分為 `sitemap-N.xml`，`sitemap.xml` 索引額外列出兩個動態站點地圖；`readSearchPage` 要求無 `noindex`/`none`、無 `refresh` 跳轉、存在 canonical 且其 origin 與路徑與頁面一致、不帶查詢串與錨點。當前沒有單檔案增量寫入；引入增量需在實體索引層加改動雜湊比對並只重建受影響的 `bodies` 鍵。

## 元件職責對照表

| 模組 / 路徑 | 核心職責 | 關鍵輸入輸出或依賴 |
|---|---|---|
| `scripts/pagefind-integration.mjs` | 建 Pagefind 索引、裁剪無用資源、寫出身份索引 | 讀兩份預渲染 JSON；依賴 `pagefind`、`siteSearch.mjs`、`cjkSearch.mjs`、`searchIdentity.mjs` |
| `scripts/pack-pagefind-fragments.mjs` | fragment 打包為不超過 1 MiB 的 base64 JSON 並刪除源目錄 | 讀 `dist/pagefind/{locale}/fragment`；寫 `dist/pagefind-packs/{locale}/{hash2}.json` |
| `scripts/local-pagefind-plugin.mjs` | 開發與預覽的 `/pagefind/` 中介軟體，支援解包 fragment | 讀 `dist` 與分包目錄；響應帶 `no-store` |
| `scripts/search-index-integration.mjs` | 判定可索引性、生成 sitemap 切片與索引 | 讀 `dist/**/*.html`；依賴 `searchMetadata.mjs` |
| `scripts/eval-search-harness.mjs` | 召回、零結果、分片預算（≤25）與體積迴歸 | `pnpm eval:search`；讀 `dist` |
| `src/lib/pagefindSearch.mjs` | 雙引擎編排、CJK 字首保護、合併去重、身份索引快取 | 匯出 `searchPagefind`、`loadIdentityIndex` |
| `src/lib/searchIdentity.mjs` | 身份索引構建、水合與五級打分檢索 | 匯出 `buildIdentityIndexPayload`、`hydrateIdentityIndex`、`searchIdentityIndex`、`compactSearchToken` |
| `src/lib/cjkSearch.mjs` | CJK 摺疊：NFKC、日文異體字、繁轉簡、片假名轉平假名 | 匯出 `foldCjkChar`、`foldCjkSearchText`；依賴 `opencc-js/t2cn` |
| `src/lib/searchIndex.mjs` | 文本清洗、別名與描述提取、標題與小節抽取、統計 | 匯出 `flattenIndexMetadata`、`cleanIndexText`、`extractIndexSections`、`extractIndexHeadings`、`buildIndexAliases`、`buildIndexDescription`、`buildIndexStats` |
| `src/lib/searchMetadata.mjs` | origin、絕對 URL、備用連結與結構化資料序列化 | 匯出 `productionOrigin`、`absoluteUrl`、`buildSearchAlternates`、`buildPageStructuredData`、`serializeStructuredData` |
| `src/lib/searchShortcut.mjs` | 平臺快捷鍵判定與文案格式化 | 匯出 `isApplePlatform`、`getSearchShortcut`、`formatShortcut` |
| `src/lib/siteSearch.mjs` | kind 分組、文本歸一化、結果路徑解析 | 匯出 `searchKindGroups`、`normalizeSearchText`、`searchResultPath` |
| `src/lib/entityIndex.mjs` | 由實體登錄檔生成檢索條目 | 匯出 `buildEntityIndex`；依賴 `entityRegistry.mjs` |
| `[locale]/search-index.json.ts` 與 `search-body.json.ts` | 預渲染後設資料索引與正文對映 API | 分別輸出 `entries` 與 `bodies` |
| `src/scripts/siteSearch.js` | 對話方塊控制：載入、檢索、高亮、分頁、鍵盤、動態文章 | 依賴 `pagefindSearch.mjs`、`siteSearch.mjs`、`searchShortcut.mjs`、`icons.mjs`、`loadingStatus.mjs`、`modalScroll.mjs`、`articleCopy.mjs` |
| `src/components/SiteSearch.astro` | 對話方塊結構、多語言文案與結果型別標籤 | 經 `data-copy` 傳入 `resultCountTemplate` 與 `resultKinds` |

## 故障排查

| 現象 | 可能原因 | 定位方式 |
|---|---|---|
| 搜尋無任何結果 | 身份索引 404、引擎載入失敗 | 查 `loadIdentityIndex` 的 Promise 與 `identityIndexByKey` 快取，確認 `identity-index.json` 與 `pagefind.js` 可訪問 |
| 結果全是單字母或短字首噪聲 | CJK 字首截斷回退未被攔截 | 確認身份索引零命中時拉丁 token 的帶引號二次檢索分支生效 |
| 身份結果與全文結果重複 | 合併去重未生效 | 查 `seenIds`、`seenUrls`、`__duplicate` 標記與 UI 層跳過邏輯 |
| 拼寫容錯不生效 | 查詢含空格或未達長度門檻 | 對照純 CJK 至少 2 字元、其他至少 4 字元的門檻與閾值公式 |
| 構建丟擲 `Pagefind index unavailable` | `createIndex` 返回錯誤或無索引物件 | 檢視拼接後的錯誤輸出，確認 `includeCharacters` 與 `forceLanguage` |
| 構建丟擲 `Unexpected Pagefind fragment name` | fragment 命名不匹配正則 | 對照「語言字首 + 7–64 位十六進位制雜湊 + `.pf_fragment`」命名規則 |
| 構建丟擲 `Pagefind pack exceeds its response budget.` | 單個分包超過 1 MiB | 減少同一雜湊字首下的 fragment 數量 |
| 開發或預覽找不到 fragment | 中介軟體未掛載，或 `dist` 未構建 | 確認 `localPagefind()` 同時註冊在兩個鉤子，且存在 `dist/pagefind-packs` |
| 快捷鍵顯示 `Ctrl` 而非 `⌘` | 平臺判定未命中 | 檢查傳入的 `navigator.platform` 與 `userAgent` |
| 高亮未生效 | CJK 摺疊模組載入失敗或查詢為空 | 查 `loadCjkHelpers` 是否降級到 `normalizeSearchText` |
| 分類過濾後結果為空 | 傳入 kind 與條目實際 kind 不匹配 | 對照 `searchKindGroups` 與條目 `kind`（實體為 `entityType`，日誌為 `log`） |
| 內容更新後線上仍是舊結果 | 未重新構建或快取未過期 | 確認完整構建已完成並等待快取視窗 |
| 評估指令碼報分片預算超限 | 查詢退化為寬泛匹配 | 執行 `pnpm eval:search` 檢視各用例的 `newShards` |
