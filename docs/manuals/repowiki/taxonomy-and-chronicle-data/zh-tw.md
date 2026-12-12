---
book: "repowiki"
chapter: "taxonomy-and-chronicle-data"
locale: "zh-tw"
order: 3
title: "分類樹、資料庫門戶與編年史資料"
summary: "解析站點的分類與編年史資料層：分類樹構建與節點條目彙總、資料庫門戶的記錄規範化與分面推導、查詢串與雜湊兩套篩選狀態協議、曲目錄聚合與首頁抽樣、預渲染資料端點，以及編年史時間軸的事件模型、螢幕空間聚類與縮放排程。"
generatedFromHash: "cbd95ccb2192bf0f8ef3"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 本章拆解站點的分類與編年史資料層：分類樹的組合分支注入與條目彙總、資料庫門戶的記錄規範化與分面推導、查詢串與雜湊兩套篩選狀態協議、曲目錄聚合與首頁抽樣，以及編年史時間軸的時間幾何、螢幕空間聚類與縮放排程。登錄檔來源見 `/zh/docs/repowiki/content-model-and-registry/`。

## 分類樹模型與構建鏈路

### 靜態來源與規則縫合

| 路徑 | 職責 |
|---|---|
| `src/data/classification-map.json` | 審批樹 `tree` 與 `articles`；節點含 `id`、三語 `labels`、`code`、`category`、`ids`、`overviewIds`、`children`、`releaseType`、`eventTypes` |
| `src/data/navigation-categories.json` | 導航分類 `id`、`path`、三語 `labels`、實體 `types`、可選 `roles`、`discover` |
| `src/lib/classificationRules.mjs` | 載入時展平審批樹併為每個導航分類算 `featured`；匯出 `navigationCategories`、`inNavigationCategory`、`primaryNavigationCategory`、`memberNavigationGroup`、`classificationNodeIds` |
| `src/lib/entityNavigation.mjs` | `categoryLabel(category, locale)` 取語言標籤；`categoryEntities(registry, category, locale)` 過濾後按 featured 序號、`presentation.sortOrder`、名稱排序 |
| `src/lib/classificationTree.mjs` | 匯出 `classificationTree`、`classificationArticles`、`classificationLabel`、`flattenClassification`、`buildClassificationTree`、`classificationEntries`、`classificationCopy` |

`featured` 取審批樹中 `category` 等於分類 id 的節點的 `ids`，節點缺失時退化為子節點 `overviewIds` 的扁平集合。`primaryNavigationCategory` 依次嘗試 `classification.primary`、被任一 `featured` 收錄、`memberNavigationGroup` 命中的 `groups`、`types` 與 `roles` 匹配，`inNavigationCategory` 再接受 `classification.additional`。`memberNavigationGroup` 僅在實體未宣告 `classification.group`、主分類不是 `groups` 且未被任何 `featured` 收錄時，按 `groups` 分支 `ids` 反查組合。

### 樹構建與條目彙總

`buildClassificationTree(registry, locale = 'zh')` 以 registry 引用為鍵用 `WeakMap` 快取「locale → 樹」，命中即返回。未命中時 `structuredClone` 深複製審批樹，定位 `category === 'groups'` 的節點，遍歷 `registry.list(locale)` 的 `unit` 實體：分支 `overviewIds` 已含該 unit 則複用，否則追加節點（`id` 為 `group-` 加 unit id，三語 `labels` 取 `name`/`title`/`id`，`overviewIds` 只含該 unit，`ids` 為空）；隨後寫 `branch.groupEntity`，把 `relations` 含 `member-of` 且目標為該 unit 的實體 id 去重併入 `branch.ids`，最後寫語言快取；新 registry 引用會新建快取，上層須複用同一例項。

`classificationEntries(registry, node, locale)` 的快取鍵為 `locale + ':' + node.id + ':' + JSON.stringify(node.ids || [])`，彙總順序：併入 `overviewIds` 與 `ids` 並遞迴子節點條目；節點有 `category` 時取 `categoryEntities` 中 `category.discover` 為真、`classification.primary` 等於節點分類或 `classification.additional` 含節點 id 者；有 `releaseType` 時收 `work-release` 中 `releaseType` 相等者；有 `eventTypes` 時收 `live-event` 中 `eventType` 命中者；再全量掃 `registry.list(locale)` 收 `classification.additional` 含節點 id 者；最後逐 id `resolveEntity(id, locale)` 並丟棄 `null`。

### 目錄元件

`ClassificationDirectory.astro` 渲染根分類按鈕（`data-root-choice`）與面板（`data-root-panel`），計數取 `classificationEntries(...).length`，指令碼把選中值寫入 `?section=` 並沿父面板鏈還原深鏈（預設 `initial`，預設 `people`）。`ClassificationBranch.astro` 用 `Astro.self` 遞迴，區分 `own` 與 `entries`，葉子先輸出 8 條，其餘放進 `template[data-directory-overflow]` 由 `ExpandControl` 展開；`ClassificationRecord.astro` 封面走 `thumbnailUrl(presentation.image, 960)`，缺失回退首字 monogram 並打狀態徽標。

## 資料庫門戶路由與記錄裝配

### 路由與裝配

`src/pages/[locale]/database/index.astro` 按 `entityLocales`（五種語言）生成靜態路徑，只把 `locale` 傳給 `src/components/DatabaseCatalog.astro`；`database/[...path].astro` 同時產出實體詳情頁（排除 `editorial-article`）與 `navigationCategories` 的 `path` 分類頁；`database/music/index.astro` 按 `supportedLocales` 生成兩張指向 `music/songs`、`music/albums` 的連結卡。

`DatabaseCatalog.astro` 服務端流程：列舉實體並剔除 `editorial-article`；用四類藝人實體建 `peopleById`、用 `project` 實體建 `projectsById`（值為 `entry.data`）；`relatedProjectIds` 取 `registry.getRelations(id)`（出邊與反向入邊合併）中目標命中 `projectsById` 的邊；調 `toDatabaseRecord` 後丟棄 `null`；把型別標籤、集合文案、流派標籤併入 `searchText` 再摺疊一次；遠端 `placehold.co` 圖片視為缺失，改查 `DATABASE_ARTWORK_FALLBACKS[record.id]` 並用 `imageAttributes` 生成 192/480/960 三檔屬性；按集合序 `people`/`music`/`projects`/`lives`/`organizations`/`lore`/`isotopes`，再按 `presentation.sortOrder`（預設 999）與標題 locale 比較排序；首屏渲染前 24 條；最後把 `{ records, facets, copy }` 序列化並轉義尖括號，以內聯 `application/json` 指令碼（`data-database-record-data`）注入。

```text
registry.list(locale) -> toDatabaseRecord -> collectDatabaseFacets -> 内联 payload -> databaseBrowse.js 读 readDatabaseQuery -> filterDatabaseRecords -> 分批渲染并回写查询串
```

### toDatabaseRecord 規範化契約

`toDatabaseRecord(entity, locale = 'zh', { peopleById, projectsById, relatedProjectIds = [] })` 相容 `entity.data` 與已解包物件；`collectionsByType` 找不到集合或 `entity.url` 為空時返回 `null`。

| 輸出欄位 | 來源與規則 |
|---|---|
| `id` / `title` / `summary` | `data.id`；標題取 `name` 或 `title` 再回退 `id`；摘要取 `summary`、`description`、`profileTagline` |
| `image` / `url` / `type` / `collection` | `presentation.image`；`entity.url` trim 後使用，不允許客戶端拼接；`entityType` 與 `collectionsByType` 對映 |
| `artistIds` | 自身（屬四類藝人型別）、`primaryArtist`、`performers[].entity`、`headliners`、`guestPerformers`、`credits[].entity` 去重後用 `peopleById` 過濾，自身且屬藝人型別時豁免 |
| `projectIds` | 自身（`project`）、`belongToUniverse`、`relations[].target`、`relatedProjectIds` 去重後僅保留 `projectsById` 中型別為 `project` 的目標 |
| `artistNames` / `projectNames` | 逐 id 查表取 `name` 或 `title`，查不到回退為 id，自身回退為標題 |
| `genres` / `year` / `searchText` | `data.genres` 去重；`recordYear(data)`；下列欄位以空格拼接後經 `foldCjkSearchText` 摺疊 |

集合對映：`person`、`virtual-avatar`、`unit` 歸 `people`；`software-voice` 歸 `isotopes`；`work-track`、`work-release` 歸 `music`；`project` 歸 `projects`；`live-event` 歸 `lives`；`organization` 歸 `organizations`；`lore-concept` 歸 `lore`；`editorial-article` 不在表中，天然被排除。`DATABASE_COLLECTIONS` 即對應的凍結白名單。

`recordYear` 依次取 `releaseDate`、`dateRange.start`、`lifecycle.startedAt`，都不可解析時取 `voiceEngines[].releaseDate` 中最早的年份；`dateYear` 只接受四位數字開頭、可選月日。`searchText` 覆蓋 id、標題與羅馬字標題、摘要、別名、標籤、實體型別、集合、年份、候選藝人 id 與名稱及別名、專案名稱與 id 及標題、流派與 `credits[].name`；`foldCjkSearchText` 先做 NFKC 與小寫，再把日文異體字與繁體統一為簡體，最後把片假名轉平假名，檢索側用法見 `/zh/docs/repowiki/search-and-index-shards/`。

### 分面與客戶端分頁

`collectDatabaseFacets(records)` 的選項全部來自實際記錄：`types` 與 `src/lib/entityContract.mjs` 的 `entityTypes` 取交集並保持契約順序；`artists` 與 `projects` 是 id 到 label 的唯一對映（id 與名稱並存時保留名稱），按 label 再按 id 排序；`years` 為非空年份倒序，`hasUnknownYear` 表示存在無年份記錄；`genres` 去重後字典序；`collections` 與 `DATABASE_COLLECTIONS` 取交集並保持其順序。

`src/scripts/databaseBrowse.js` 的 `initDatabaseBrowse(scope = document)` 以 `data-database-ready` 冪等並在 `astro:page-load` 重跑，每批 24 條。初始狀態取 `readDatabaseQuery(location.search, facets)`；集合與型別組合不存在時清空型別；控制元件回填表單值、切換 chip 的 `data-active`、集合連結 `aria-current`、根節點 `data-view` 與計數文案，並停用當前集合下不存在的型別；每次變更整表重渲染並按需寫回 URL；「更多」只追加新批次並把焦點移到首條新記錄；表單 `reset` 阻止預設行為後重置狀態但保留 `view`；`popstate` 觸發恢復，查詢串含 `section` 且命中分類樹按鈕時展開並滾動到位；圖片載入失敗只兜底一次，改用 `DATABASE_PLACEHOLDER_IMAGE`。

## 篩選狀態：查詢串與雜湊兩套協議

資料庫門戶把狀態寫進查詢串，歌曲目錄把狀態寫進 URL 雜湊，兩者語義不同不可混用。

### 資料庫查詢串協議

`src/lib/databaseBrowse.mjs` 的受控鍵為 `type`、`artist`、`year`、`genre`、`project`、`collection`，預設狀態是 `q` 與各篩選鍵為空串、`view` 為 `grid`。`readDatabaseQuery(search, facets)` 先取 `q`，傳入 `facets` 時構造白名單（`hasUnknownYear` 為真時年份追加 `unknown`），只有命中白名單的值才寫入狀態，`view` 僅接受 `list`；`writeDatabaseQuery(state, search)` 複用既有 `URLSearchParams`，對 `q` 與各篩選鍵「有則設定、無則刪除」，`view` 為 `list` 才寫入，其餘引數（如 `section`、`from`）原樣保留並返回 `URLSearchParams`；判定時查詢串只摺疊一次並按空格切 token。

判定語義獨立且累加：每個 token 必須出現在 `searchText` 中；`type` 與 `collection` 要求全等；`artist` 與 `project` 要求 id 在對應陣列中；`genre` 要求在 `genres` 中；`year` 為 `unknown` 只匹配無年份記錄，其它非空值要求全等，空值表示任意年份。

### 歌曲雜湊協議

`src/lib/catalogFilter.mjs` 的狀態鍵為 `q`、`cat`、`year`、`album`、`sort`。

| 匯出 | 說明 |
|---|---|
| `SORT_MODES`、`YEAR_ALL`、`YEAR_UNKNOWN`、`ALBUM_ALL` | 排序白名單 `default`/`date-desc`/`date-asc`/`title-asc`（非法值回退 `default`）；常量 `all`、`unknown`、`all` |
| `extractYearFromDate` / `collectFilterYears` | 前者只接受字串並取前四位數字；後者返回倒序年份與 `hasUnknown` |
| `collectUniqueFilterValues` | 取字串欄位、trim、去重、字典序；`collectFilterAlbums` 與 `collectFilterTypes` 共用 |
| `normalizeCategorySelection(categories, selected)` | `categories` 非陣列或為空返回空 `Set`；`selected` 空值表示全選；陣列只保留白名單內 slug |
| `matchesSongFilter(song, state)` | 依次為 query 命中 `searchText`、`hideAll` 拒絕、非空分類集合判定、年份（`all` 跳過、`unknown` 要求無年份、具體值相等）、專輯精確匹配 |
| `createSongComparator(mode, locale)` | 日期升降序時缺日期方恆在後，都缺或相等時回退 `defaultIndex` 升序；`title-asc` 用 `localeCompare` 後同樣回退；非數值 `defaultIndex` 取正無窮以免 `NaN` |
| `encodeFilterHash(state)` | `q` 去空白後非空才寫；`cat` 逗號連線、空陣列寫 `none`；`year` 與 `album` 跳過 `all`；`sort` 須非 `default`；全空返回空串 |
| `decodeFilterHash(hash, options)` | 去前導 `#` 後由 `parseHashParams` 用 try/catch 兜底為空調引數；`cat=none` 解碼為空陣列，逗號項按 `options.categories` 過濾去重；`year=unknown` 僅在 `options.hasUnknown` 為真時生效，其餘按 `options.years`；`album` 按 `options.albums` |
| `buildSongFilterState(input)` | 輸出 `q`、`query`（經 `queryFold` 摺疊）、`categories`、`selectedCategories`、`year`、`album`、`isAllCategories`、`hideAll`；全選時 `categories` 為空 `Set`（無約束）而 `selectedCategories` 保留全部 slug，顯式空選擇且存在可選分類時 `hideAll` 為真 |

### SongCatalogFilter 執行期流程

`src/components/SongCatalogFilter.astro` 把總數、計數模板、空結果與清除文案、分類 slug、年份、`hasUnknownYear`、專輯與三個常量序列化進 `data-filter-config`，面板初始化後才顯示。執行期掃描 `[data-song-row]` 讀 `searchText`、`title`、`category`、`releaseDate`、`year`、`album`、`defaultIndex` 與所屬 `.catalog-category`，用 `decodeFilterHash` 還原狀態；渲染時先 `buildSongFilterState`（`queryFold` 傳 `foldCjkSearchText`），逐行切換 `hidden` 與 `data-filtered-out`，按分割槽重排 DOM 並隱藏零命中分割槽，最後寫回雜湊（已選分類數等於總數時 `cat` 歸一為 `null`）；關鍵詞輸入 150ms 防抖。該元件與 `src/lib/musicCatalog.mjs` 目前無頁面匯入。

## 曲目錄與首頁歌單

### 曲目分類與聚合

`src/lib/musicCatalog.mjs` 的 `songCategoryDefinitions` 定義六個分類：`originals`（10）、`covers`（20）、`genealogy`（30）、`suites`（40）、`collaborations`（50）、`projects`（60），各含 `order`、三語 `label` 與英文 `subtitle`；`categoryAliases` 把 `original`、`cover`、`genealogy_songs`、`genealogy-songs`、`suite`、`collaboration`、`project`、`project-songs` 歸一到標準鍵。

| 函式 | 行為 |
|---|---|
| `canonicalCategorySlug` / `humanizeCategorySlug` | 前者別名表查不到時原樣返回；後者按 `-` 與 `_` 拆分後首字母大寫並以空格拼接 |
| `parseSongCatalogPath(entryId, artistId)` | 去掉末尾 locale 段得 `songPath`；優先按 `artist/category/song` 取第二段，其次按 `artist-category/song` 去掉 `artistId-` 字首，再次取最後一段目錄，落空為 `uncategorized`；返回 `artistSlug`、歸一 `categorySlug`、`songSlug`（預設 `unknown`）、`songPath` |
| `getSongCategoryMeta(categorySlug, locale, entryData)` | `title` 取定義 `label`、條目 `categoryTitle`、人類可讀 slug 依次回退；`subtitle` 取定義值、條目 `categorySubtitle`、slug 大寫化；`order` 取條目 `categoryOrder`、定義 `order`、正無窮 |
| `assertUniqueSongDocuments(entries)` | 同一 `data.code` 出現在兩個不同路徑時拋錯，提示保留一份文件並把其餘作者寫進 `artistIds` |
| `toArtistSlug` / `toArtistAnchor` / `getSongArtistIds` / `findArtistEntry` | slug 經 NFKC、小寫、非字母數字壓成 `-` 並去首尾，空結果為 `unknown`；錨點加 `artist-` 字首；作者 id 優先 `artistIds`，否則 `artistId` 或 `toArtistSlug(artist)`；作者條目按 `translationKey` 或路徑末段匹配 |
| `groupSongsByCategory` / `groupMusicByArtist` | 前者組內 `order` 取最小值，外層按 `order` 與標題 locale 比較，組內按 `itemOrder`（空值取正無窮）、`releaseDate`、標題排序；後者按作者 slug 建組（`artist`/`slug`/`id`/`artistEntry`/`artistPath`/`cover`/`romanizedName`/`theme`/`order`/`itemOrder`），按 `order`、`itemOrder`、`artist`（`numeric`）排序 |
| `buildArtistSongCatalog` / `buildArtistAlbumCatalog` | 前者先校驗重複 code 再掛 `categories`；後者按專輯路徑首段分組，組內按 `categoryOrder`、`itemOrder`、`releaseDate` 倒序、標題排序，封面缺失回退組內首個帶圖片的專輯 |

### 首頁歌單與隨機取樣

| 路徑 | 入口 | 說明 |
|---|---|---|
| 服務端首屏 | `src/pages/[locale]/index.astro` 調 `buildEntityMusicCatalog(registry, locale)`（`src/lib/entityViews.mjs`） | 按 `work-track` 與 `work-release` 過濾登錄檔；副標題為關聯藝人名以 ` / ` 拼接，圖片取 `presentation.image` 或首個關聯藝人封面，首行資訊取時長或釋出日期，次行僅在有時長時給釋出日期 |
| 客戶端重新整理 | `src/pages/[locale]/home-catalog.json.ts`（預渲染） | 同一構建結果經 `thumbnailCatalog(catalog, 48)` 改寫：補 960 寬背景圖與 `image`、`imageSrcset`、`imageSizes`；locale 非法時回退預設語言；帶 `max-age=300, s-maxage=3600` 快取頭 |

`src/lib/homeMusicCatalog.mjs` 的 `buildHomeMusicCatalog(songEntries, albumEntries, artistEntries, locale)` 是基於內容集合的另一實現（`buildArtistCoverMap` 只收錄帶圖片的作者條目），目前僅 `tests/home-music-randomization.test.mjs` 引用。

`sampleRandom(items, count, random = Math.random)` 是兩處共用的無放回抽樣：取樣量夾到 0 與陣列長度之間，複製池陣列後做部分 Fisher-Yates 洗牌並返回字首切片。`src/scripts/homeMusicRandomizer.js` 以 URL 為鍵快取 fetch Promise（`Accept: application/json`，非 2xx 拋錯），要求列表同時具備 `data-home-music-url`、`data-home-music-kind` 與同級模板，取 `catalog[kind]` 抽樣 5 條，空陣列或異常都保留服務端骨架行；`initializeHomeMusicRandomizer()` 在文件載入中掛 `DOMContentLoaded`，否則立即執行，並在 `pageshow` 的 `persisted` 場景重跑。

## catalog-index.json 與相鄰預渲染資料端點

`src/pages/[locale]/catalog-index.json.ts` 輸出的是完整實體與關係，而非精簡目錄索引：`version` 固定為 2，`locale` 為路由引數，`entities` 是每項展開實體資料並追加 `path`（即 `entry.url`），`relations` 是逐實體調 `registry.getOutgoingRelations` 後的扁平合併。靜態路徑取 `entityLocales`（五種語言），響應頭只設 JSON 內容型別，沒有快取頭。

`src/lib/catalogIndex.mjs` 是另一套本地化精簡索引：`toSongIndexRecord`、`toAlbumIndexRecord`、`toArtistIndexRecord` 產出 `collection` 為 `songs`/`albums`/`artists` 的記錄，共用 `key`（`translationKey` 或內容路徑）、`path`（`/{locale}/{集合}/{contentPath}`）與 `contentPath`，空串降級為 `null`，再各附自身欄位；但它無路由或頁面匯入，僅 `tests/catalogIndex.test.mjs` 覆蓋，`buildCatalogIndex` 缺 `locale` 拋錯。

相鄰端點：`home-catalog.json.ts`（首頁歌單）、`labs-catalog.json.ts`（`buildEntityLabsCatalog` 產出的實驗區節點目錄，圖片改寫為 192 寬縮圖）、`editor-catalog.json.ts`（編輯器後設資料候選，含 `kind`/`id`/`entityType`/`typeLabel`/`title`/`summary`/`image`/`romanized`/`aliases`/`path`/`sourceLocale`/`url`，舊版條目 `url` 為 `null`）、`chronicle/catalog.json.ts`（`schemaVersion: 1`，含 `id`/`date`/`text`/`publicationVersion`/`tracks`/`eventTypes`/`importance`/`year`/`editable`）、`chronicle/manifest.json.ts`（帶 `publicationVersion` 的事件 id 到版本號對映，用於投稿衝突檢測）。它們共享同一份登錄檔或編年史快照，預渲染意味著內容變更後必須重新完整構建；邊緣函式側約定見 `/zh/docs/repowiki/edge-functions-and-apis/`。

## 編年史資料模型與時間軸

### 資料來源與事件欄位

`src/data/chronicle` 按年份存放事件檔案（當前 2018 至 2026），`src/data/taxonomy/eras.yml` 定義四個紀元（最後一個結束於 `2099-12-31`），`src/data/taxonomy/tracks.yml` 定義四條敘事軌道（`music-live`、`project-verse`、`isotope-synth`、`organization-biz`），頁面再追加 `site-updates` 作為第五條，`src/data/taxonomy/event-types.yml` 定義八種事件型別。事件欄位：`id` 全域性唯一併用作 URL 雜湊與篩選鍵（`site-` 字首保留給公告派生事件）；`date.start` 必需（`YYYY-MM-DD`）、`date.end` 可選、`date.precision` 描述精度；`text.zh.title` 與 `text.zh.summary` 可擴充套件其它語言；`tracks` 與 `eventTypes` 為標籤陣列；`importance` 取 `regular` 或 `milestone`（後者在時間軸上被標記）；`related`、`articles`、`sources` 存實體 id、文章 id 與來源條目；另有 `importedCategory`、`eraOverride`（強制指定紀元）與 `publicationVersion`（投稿衝突檢測）。

`src/lib/featureData.mjs` 的 `loadFeatureData()` 遞迴掃描編年史目錄的 YAML，扁平化 `events` 並補上紀元歸屬，再按起始日期、次按 id 排序；相簿目錄缺失時靜默跳過，生產環境快取整份結果，返回 `events`、`gallery`、`eras` 與按實體 id 反查事件的 `footprints`。`src/pages/[locale]/chronicle/index.astro` 在此之上把非草稿公告轉成 `site-` 字首的站點事件（日期把點號替換為連字元、軌道固定 `site-updates`、重要度為 `standard`、連結指向公告錨點），為編年史事件補原文語言、待翻譯標記與關聯連結，最後把事件、紀元、軌道及文案與 locale 序列化進 `data-timeline-data`（轉義尖括號）。

### 幾何、聚類與縮放排程

| 匯出 | 行為 |
|---|---|
| `DAY` | 一天的毫秒數 |
| `dateBounds(value)` | 按連字元拆分年月日，缺日按當月 1 日、缺月按當年 1 月 1 日；返回左閉右開區間，精度不足時終點覆蓋整月或整年 |
| `eventBounds(event)` | 起點取起始日期區間起點，終點取結束日期（預設為起始日期）區間末端 |
| `eventEra(event, eras)` | `eraOverride` 優先，否則取事件起點落在紀元區間內的首個紀元 |
| `timelineBounds(events, eras)` | 起點取最早事件與首個紀元起點的較小者，終點取最晚事件末端與「起點加一天」的較大者，再向整年對齊 |
| `clusterEvents(events, start, end, width, cell = 148)` | 把事件起點對映到畫素座標後按 `cell` 分箱，同箱聚為一簇並返回帶 `x` 與事件陣列的簇列表 |

聚類只在螢幕空間進行，從不修改事即時間或時長。`createChronicleZoomScheduler` 接收 `render`、`commit` 與可注入的幀與定時器函式及延時（預設 300 毫秒），返回 `schedule`、`finish`、`cancel`、`hasPending`：`schedule(anchor)` 記錄錨點並在無待執行幀時請求一幀動畫，同時重置定時器，延時後提交；`finish()` 清除定時器並立即提交；`cancel()` 清理定時器與待執行幀。

### 渲染與互動主控

`src/lib/chronicleTimeline.ts` 的 `initTimeline()` 要點：

1. 解析 `[data-timeline-data]` 並用 `timelineBounds` 求全域性區間，快取視口 `[data-time-scroll]`、畫布 `[data-time-canvas]`、滑塊 `[data-time-zoom]`、表單與刻度尺 `[data-ruler]`；最大縮放 160 倍，滑塊值經指數對映換算，反向夾取到 1 至 160。
2. `draw()` 把畫布寬度設為視口寬度（至少 1）乘倍率，刻度步長按每月畫素密度取 1、3 或 12 個月；逐條 `[data-lane]` 計算可見事件，`site-updates` 軌道在倍率不低於 16 時不聚類。每個簇渲染為按鈕：`kind` 取 `cluster`、`uncertain`（精度非 `day`）、`period`（有結束日期）或 `point`，`data-event-ids` 存空格分隔 id，含 `milestone` 時置標記；跨度塊寬取跨度與 32 的較大者，小於 72 時置緊湊標記；按行尾陣列分配行（每行偏移 12 加行號乘 68），泳道高度取 104 與「24 加行數乘 68」的較大者，未啟用軌道為 36。
3. `preview` 在懸浮或聚焦時臨時替換詳情並保留原節點；`select` 重建詳情（時間、紀元與軌道標籤、標題、待翻譯提示、摘要、連結、來源摺疊塊、上下條、修訂連結）並按 12 條分批填充事件列表；`apply` 讀取表單篩選（軌道勾選與 scope 決定可見性、關鍵詞對標題與摘要做小寫包含、關聯實體、事件型別、起始日期字首匹配年份），按事件起點與 id 排序後更新計數與空結果，指定年份時適配到該年全年；列表檢視按當前紀元過濾排序、倒序時反轉、每次 12 條並提供「更多」與「收起」。
4. 縮放滑塊 `input` 計算錨點交給排程器，`change`、`pointerup` 與 `pagehide` 觸發落盤，提交動作刪除 URL 中的 `era`；指標互動覆蓋刻度尺拖拽定位播放頭、握把拖拽並在貼近視口邊緣時自動平移、視口空白處拖拽平移、雙指捏合縮放、概覽條 `[data-window-marker]` 拖拽與鍵盤步進；`popstate` 與 `hashchange` 觸發 `restore()`，`ResizeObserver` 在寬度變化時重繪並恢復滾動位置。

查詢串承載 `q`、`entity`、`type`、`year`、`tracks`、`view`、`order`、`era`、`scope`，雜湊承載選中事件 id，全部通過 `history.replaceState` 寫入；站點 scope 只顯示 `site-updates` 軌道並用站點事件區間前後各擴 14 天適配檢視。`src/lib/chronicleSourceRows.mjs` 只匯出 `removeChronicleSourceRow(form, row)`：只剩一行來源時保留該行但清空輸入值，否則移除該行。

```text
YAML 事件与纪元 -> loadFeatureData 补纪元并排序 -> index.astro 注入 data-timeline-data -> initTimeline 调 timelineBounds 与 clusterEvents -> draw 绘制刻度与泳道 -> zoomScheduler 合并渲染与 URL 落盘
```

## 模組職責對照表

| 模組 / 路徑 | 核心職責 | 關鍵匯出或依賴 |
|---|---|---|
| `classification-map.json`、`navigation-categories.json` | 審批樹、文章對映與導航分類定義 | 節點與分類欄位定義見「靜態來源與規則縫合」 |
| `classificationRules.mjs`、`entityNavigation.mjs` | 縫合審批樹與導航分類、判定歸屬、取標籤與分類實體 | `inNavigationCategory`、`primaryNavigationCategory`、`memberNavigationGroup`、`categoryLabel`、`categoryEntities` |
| `classificationTree.mjs`、`Classification*.astro` | 樹構建、組合分支注入、條目彙總與目錄渲染 | `buildClassificationTree`、`classificationEntries`、`classificationCopy`；依賴 `entityRegistry.mjs`、`imageAssets.mjs` |
| `databaseBrowse.mjs` | 記錄規範化、分面推導、過濾與查詢串讀寫 | `DATABASE_COLLECTIONS`、`toDatabaseRecord`、`collectDatabaseFacets`、`readDatabaseQuery`、`writeDatabaseQuery` |
| `DatabaseCatalog.astro`、`scripts/databaseBrowse.js` | 門戶裝配與內聯 payload；客戶端過濾、分頁、URL 同步與圖片兜底 | 依賴 `entityRegistry.mjs`、`databaseArtwork.mjs`；每批 24 條 |
| `catalogFilter.mjs`、`SongCatalogFilter.astro` | 歌曲篩選狀態、比較器、雜湊編解碼與篩選面板 | `buildSongFilterState`、`matchesSongFilter`、`createSongComparator`、`encodeFilterHash`、`decodeFilterHash`；元件無頁面引用 |
| `musicCatalog.mjs` | 分類後設資料、路徑解析、重複 code 校驗與聚合 | `parseSongCatalogPath`、`getSongCategoryMeta`、`groupSongsByCategory`、`groupMusicByArtist`；僅測試引用 |
| `homeMusicCatalog.mjs`、`entityViews.mjs`、`homeMusicRandomizer.js` | 集合版與登錄檔版音樂卡片構建、首頁歌單客戶端替換 | `buildHomeMusicCatalog`、`buildEntityMusicCatalog`、`sampleRandom` |
| `[locale]/catalog-index.json.ts`、`catalogIndex.mjs` | 實體與出邊關係的預渲染索引；歌曲、專輯、藝人精簡索引 | 輸出 `version`/`locale`/`entities`/`relations`；`buildCatalogIndex`、`summarizeCatalogIndex` 僅測試引用 |
| `src/data/chronicle`、`src/data/taxonomy`、`featureData.mjs` | 事件、紀元、軌道與事件型別資料及其歸併、紀元補全與快取 | `loadFeatureData`、`loadTaxonomy`；返回 `events`/`gallery`/`eras`/`footprints` |
| `chronicleTimeline.mjs`、`chronicleZoomScheduler.mjs` | 時間幾何、紀元歸屬、螢幕空間聚類與縮放落盤合併 | `dateBounds`、`eventBounds`、`eventEra`、`timelineBounds`、`clusterEvents`、`createChronicleZoomScheduler` |
| `chronicleTimeline.ts`、`chronicleSourceRows.mjs`、`[locale]/chronicle/index.astro` | 時間軸渲染、篩選、縮放、列表檢視與 URL 同步；來源行刪除保底；資料注入 | `initTimeline`、`removeChronicleSourceRow`、`data-timeline-data` |

## 故障排查

| 現象 | 可能原因 | 定位方式 |
|---|---|---|
| 實體在登錄檔裡卻不出現在門戶 | 型別未在集合對映中宣告，或屬於 `editorial-article` | 核對 `entityType` 與對映表，確認 `entity.url` 非空 |
| 藝人或專案顯示為 id | 查詢表缺少目標，或關係目標不是 `project` | 補齊實體，或顯式宣告關係、宇宙歸屬與關聯專案 |
| 分享連結丟失 `section` 等引數 | 業務程式碼直接替換 `location.search` | 必須經 `writeDatabaseQuery` 寫回 |
| 歌曲篩選狀態看似失效 | 狀態在雜湊中而後端按不含雜湊的 URL 快取 | 核對雜湊片段中的 `cat`、`year`、`album`、`sort` |
| 分類全部取消後列表為空 | 顯式空選擇觸發 `hideAll` | 區分空值（全選）與空陣列（顯式空集） |
| 時間軸事件嚴重重疊 | 縮放過低、精度為週期或不確定、分箱寬度被改 | 提高縮放；站點更新軌道需倍率不低於 16 才逐事件繪製 |
| 新增事件未生效 | 檔案未進編年史目錄、日期格式錯誤或 id 重複 | 起始日期用 `YYYY-MM-DD`，id 全域性唯一，重新構建後檢查注入的資料節點 |
