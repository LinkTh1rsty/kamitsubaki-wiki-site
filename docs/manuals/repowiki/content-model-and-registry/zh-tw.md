---
book: "repowiki"
chapter: "content-model-and-registry"
locale: "zh-tw"
order: 2
title: "內容模型、Schema 與實體登錄檔"
summary: "解析站點內容層：`src/content` 目錄約定與 `contentLayout.mjs` 的落位推導、`entityContract.mjs` 的實體契約、`entitySchema.mjs` 的 Schema v2 強校驗、站點配置與分類地圖兩套根資料，以及 `entityRegistry.mjs` 如何把磁碟 Markdown 聚合成驅動靜態路由的實體登錄檔。"
generatedFromHash: "c4357607fc57cc2f2177"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 本章拆解內容層：目錄約定由 `src/lib/contentLayout.mjs` 單點推導，欄位合法性由 `src/lib/entitySchema.mjs` 在構建期強制，實體身份與關係語義由 `src/lib/entityContract.mjs` 統一宣告，`src/lib/entityRegistry.mjs` 把磁碟 Markdown 聚合成驅動靜態路由與關係圖的登錄檔。核心原則：**ID 描述實體，路徑只是表示方式**。

## 內容目錄約定與佈局規則

### 集合與目錄分支

集合在 `src/content.config.ts` 中以 `defineCollection` 註冊。九個實體集合（`people`、`units`、`isotopes`、`songs`、`releases`、`projects`、`lives`、`organizations`、`lore`）共用 `metadataOnlyGlob` 與同一個 `createEntitySchema(z)`，pattern 為 `**/{zh,zh-tw,zh-hk,ja,en}.md`；`logs`、`announcements`（`retainBody: false`）、`editGuide`（非遞迴）各用專用物件 schema；`site` 用 `glob` 載入 `src/content/site/*.json`。集合內展開分類層級，頂層只保留 `entityCollections` 宣告的集合名：

| 集合 | 分支 |
| --- | --- |
| people | `solo` / `creators` / `staff` / `characters` / `unlisted` 各 `{id}`；`groups/{unit}/members/{id}` |
| songs | `{performer-or-collaborations}/{id}` |
| releases | `studio-albums` / `eps` / `singles` / `soundtracks` / `live-recordings` / `other-releases` |
| projects | `city-project/...`、`girls-revolution`、`isotope-project`、`unknown-projects`、`unlisted` |
| lives | `flagship-lives` / `community-events` / `exhibitions` |
| organizations | `parent-companies` / `creative-studios` / `creative-network` / `record-network` |
| lore | `universe` / `glossary/{existence-forms,relationship-terms,system-terms,geography}` / `characters` |
| units / isotopes | `{id}` |
| articles | `{articleCategory}/{id}`（佈局分支名，磁碟上無該目錄） |

`zh.md`、`ja.md`、`en.md` 為原始語言檔案；`zh-tw.md`、`zh-hk.md` 由 `pnpm i18n:generate` 從 `zh` 生成，不得手寫；二者同分支，因為 `entityFolder(data)` 的輸出不含 locale。

### metadataOnlyGlob：只保留 frontmatter

`src/lib/metadataOnlyGlob.mjs` 包裝 Astro 內建 `glob`：

1. `generateId` 在 `schemaVersion === 2` 時用 id 與 locale 拼文件 ID，否則回退為去 `.md` 的相對路徑。
2. 固定 `retainBody: false`，正文不進 data store，文章頁按需讀原始檔。
3. `compactStore` 重寫 `store.set`：`withoutRenderedContent(entry)` 只保留 `id`、`data`、`filePath`、`digest`、`assetImports`，並對 `data` 執行 `convertChineseContentValue`。
4. 移除 `.md` entry type 的 `getRenderFunction`；載入後刪除 `filePath` 已不存在（`ENOENT`）的條目，並把仍帶 `body`、`rendered`、`deferredRender` 的快取條目重寫為緊湊形式。

### collectionByType 與 entityFolder

`src/lib/contentLayout.mjs` 匯出 `collectionByType`、`entityFolder(data)`、`entitySourcePath(data)`、`songFolderArtist(data)`。型別對映：`person` 與 `virtual-avatar` → people、`unit` → units、`software-voice` → isotopes、`work-track` → songs、`work-release` → releases、`project` → projects、`organization` → organizations、`live-event` → lives、`lore-concept` → lore、`editorial-article` → articles。`entityFolder(data)` 依次做安全 ID 校驗（失敗拋 `Invalid entity ID`）、查 `collectionByType`（未命中拋 `Invalid entity type`）、選分支、拼接。

| 集合 | 分支判定 | 兜底 |
| --- | --- | --- |
| people | 有 `classification.primary` 或 `group` 時用 `memberNavigationGroup` 與 `primaryNavigationCategory`，命中分組走 `groups/{group}/members`，否則走分類 id；無 classification 時依次比對 `solo.ids`、`member`、`creators.ids`、`staff.ids`、`lore.characters.ids` | `unlisted` |
| songs | `songFolderArtist(data)` | `unassigned` |
| releases | 在 `music.children.releases.children` 中找 `releaseType` 相同的節點 id | `other-releases` |
| articles | `articleCategory` 通過安全正則則直接使用 | `unclassified` |
| projects / lives / organizations / lore | `branchFor(data.id, 对应树节点.children)` | `unlisted` |

`branchFor` 是自頂向下 DFS：先遞迴 `children`，命中即返回子分支；否則判斷節點 `ids` 或 `overviewIds` 是否含該 id；未命中返回 `undefined`。`songFolderArtist(data)` 取 role 為 `lead-vocal`、`main-vocal`、`primary` 的 performer（無則用全部），去重排序後 1 個返回該 id、大於 1 返回 `collaborations`、0 個返回 `unassigned`。`entitySourcePath(data)` 校驗 locale 屬五語白名單（否則拋 `Invalid content locale`），拼出 `src/content/` + 目錄 + `/{locale}.md`。

## 實體契約與關係模型

`src/lib/entityContract.mjs` 無內部依賴、可在瀏覽器端匯入，匯出 `entityTypes`（11 種）、`entityCollections`（9 個集合名，既是掃描白名單也是目錄命名約定）、`authorableRelations`、`stableIdPattern`（全小寫字母、數字與分段連字元，首尾必須是字母數字）。`editorial-article` 不在 `entityCollections` 中，通過 `src/data/article-legacy.json` 與分類地圖的 `articles` 索引進入站點；`src/lib/entityModel.mjs` 把這四項原樣再匯出。

### authorableRelations 雙向配對

| 正向 | 反向 |
| --- | --- |
| `member-of` | `has-member` |
| `based-on-voice` | `voice-source-of` |
| `voice-source-of` | `based-on-voice` |
| `fictional-counterpart` | `fictional-counterpart` |
| `persona-related` | `persona-related` |
| `character-designed-by` | `designed-character` |
| `affiliated-with` | `has-affiliated-entity` |
| `related-project` | `has-related-entity` |
| `related-release` | `related-to-event` |
| `derived-from` | `derivative-work` |
| `soundtrack-for` | `has-soundtrack` |
| `theme-song-for` | `has-theme-song` |

`entityEdges` 只向外展開邊，`getRelations` 合成入邊時用 `authorableRelations[e.type]` 改寫成正向關係名並標記 `inverse: true`；只有單向鍵時逆向查詢會退化成原始 type，故關係必須成對宣告。`stableIdPattern` 強制小寫以避免跨平臺與 CDN 的大小寫歧義，並在 schema 的 `id`、`relations[].target`、`classification` 與審計指令碼中複用。

### entityEdges：欄位到邊的對映

關係不落顯式邊表，而由 `src/lib/entityModel.mjs` 的 `entityEdges(data)` 從欄位動態抽取：

| 資料欄位 | 邊型別 | 附加資訊 |
| --- | --- | --- |
| `relations[]` | `type` 原值 | `startDate`、`endDate` |
| `performers[]` | `performed-by` | `role` |
| `credits[]` | `credited-to` | `role` |
| `affiliations[]` | `affiliated-with` | 整個物件 |
| `tracks[]` | `includes-track` | `disc`、`number` |
| `setlist[]` | `performed-track` | `number` |
| `headliners[]` / `guestPerformers[]` | `headlined-by` / `guest-performer` | — |
| `relatedEntities[]` | `discusses` | — |
| `primaryArtist` / `label` / `parentOrg` / `organizer` / `belongToUniverse` | 欄位名本身 | — |

內部 `add(target, type, extra)` 在 target 為空時靜默跳過，斷鏈只能靠審計指令碼對每條邊執行 `resolveEntity(edge.target)` 判空來暴露。

## Schema v2 欄位校驗規則

### 工廠結構

`createEntitySchema(z)` 分四步組裝：定義內部型別（`id`、`text`、`date`、`url`、`roles`、`lifecycle`、`relations`、`affiliations`、`track`）；用 `base` 聚合公共欄位；用 `entity(type, fields)` 合併 `entityType` 字面量與專有欄位並 `.strict()`（未宣告欄位一律拒絕）；以 `z.discriminatedUnion('entityType', 11 个分支)` 組合後掛 `superRefine`。判別聯合以 `entityType` 一次性選分支；`superRefine` 用 `addIssue` 累積問題、不中斷解析，全部彙總到 `error.issues`。

### 通用欄位校驗表

| 欄位 | 型別 | 校驗約束 |
| --- | --- | --- |
| `schemaVersion` | 字面量 | 必須為 `2`，否則被登錄檔跳過 |
| `id` | string | 全小寫字母數字與分段連字元 |
| `locale` | enum | `zh` / `ja` / `en` / `zh-tw` / `zh-hk` |
| `name` / `title` | string(min 1) | 至少存在其一，否則 `An entity requires a name or title` |
| `romanizedName` / `ruby` / `summary` / `tags` / `aliases` | string / string[] | 可選；`aliases` 進入 `legacyRoutes` |
| `relations` | 陣列 | `type` 取自 `authorableRelations` 鍵，`target` 為 id，起止為 date |
| `sources` | 嚴格物件陣列 | `title` 必填，`url` 為 url，`publishedAt` 為 date |
| `presentation` | object | `image` 為 url；`theme.accentColor` 必填；`morphing` 的 `group` 與 `slot` 必填 |
| `officialLinks` / `seo` | 陣列 / object | `officialLinks[].url` 必填；`seo` 含 `titleOverride`、`description`、`image`、`keywords`、`noindex`（`image` 不做 url 校驗） |
| `license` | object | `code` ∈ `CC-BY-NC-SA-4.0` / `CC-BY-NC-SA-3.0-CN` / `rights-reserved` / `authorized-use` |
| `contentStatus` | enum | `stub` / `published`；預設等同非 stub |
| `classification` | 嚴格物件 | `primary`、`additional[]`、`group` 均為 id |

基礎校驗器：`date` 只接受 `YYYY`、`YYYY-MM`、`YYYY-MM-DD` 三種精度；`url` 接受 `http` / `https` 絕對地址或單斜槓開頭的站內路徑；`roles` 是 13 項列舉（`virtual-singer`、`singer-songwriter`、`vocalist`、`composer`、`lyricist`、`arranger`、`producer`、`illustrator`、`visual-director`、`scenario-writer`、`virtual-group`、`software-voice`、`mixer`），與 `src/data/taxonomy/roles.yml` 一致。複合結構：`lifecycle` 要求 `activity` ∈ `active` / `hiatus` / `ended` / `unknown`，可選 `archive`（`mode` ∈ `none` / `permanent`）；`affiliations` 每項要求 `organization` 與 `current`；`track` 含 `songId`、`title`、`disc`、`number`、`artist`、`duration`、`legacySongId`；`researchImport` 的 `source`、`sha256`、`importedAt` 全必填。

### 各實體型別專有欄位

- `person` / `virtual-avatar` / `unit`：必填 `name`、`romanizedName`、`roles`（≥1）、`lifecycle`，可選 `affiliations`；三者共用同一欄位物件，區別只在判別字面量與導航歸類。
- `software-voice`：必填 `name`、`romanizedName`、`voiceEngines`、`relations`，可選 `commercialLicense`、`roles`、`lifecycle`；`relations` 必填使 `superRefine` 可直接 `.some()`。
- `work-track`：必填 `title`、`romanizedTitle`、`performers`、`credits`，可選 `releaseDate`、`duration`、`genres`、`media`、`lyricsSources`；`duration` 形如 `m:ss`，`credits` 需 `role` 且 `entity` 與 `name` 至少其一，否則報 `Credit requires entity or name`。
- `work-release`：必填 `title`、`releaseType`、`tracks`，可選 `releaseDate`、`primaryArtist`、`label`、`catalogNumber`、`editions`；`releaseType` ∈ `album` / `ep` / `single` / `soundtrack` / `live-album`。
- `project`：全部可選，含 `status`（`active` / `completed` / `frozen`）、`subProjects`、`releaseDate`。
- `organization`：必填 `orgType`（`parent-company` / `creative-studio` / `creative-network` / `record-label` / `platform`），可選 `parentOrg`。
- `live-event`：必填 `eventType`（`oneman-live` / `joint-live` / `xr-sinka-live` / `exhibition` / `event`）與 `headliners`，可選 `dateRange`（`start` 必填）、`venue`、`guestPerformers`、`organizer`、`setlist`。
- `lore-concept`：必填 `loreCategory`（`glossary-term` / `fictional-resident` / `geography` / `concept`），可選 `belongToUniverse`。
- `editorial-article`：必填 `title`、`articleCategory`（`business` / `art-philosophy` / `profile` / `infrastructure` / `archival`），可選 `author`、`publishDate`、`relatedEntities`。

### superRefine 跨欄位規則

| 規則 | 觸發條件 | message |
| --- | --- | --- |
| 釋出態必填 | `contentStatus !== 'stub'`（含預設）時按型別檢查 `releaseDate` / `status` / `dateRange` / `author` 加 `publishDate` | `Required for published entries` |
| 主分類合法 | `classification.primary` 須命中 `navigationCategories` 且 `types` 含當前 `entityType`；唯一放寬是 `groups` 且 `group` 存在且型別為 `person` / `virtual-avatar` | `Unknown or incompatible primary category` |
| 附加分類白名單 | `additional` 每項須屬於 `classificationNodeIds`，或以 `group-` 字首加安全 ID 出現 | `Unknown classification node: <id>` |
| 分組語義 | 存在 `group` 時型別須為 `person` / `virtual-avatar`，且 `primary` 預設或等於 `groups` | `A member folder requires a person/avatar and groups primary category` |
| 分組需成員關係 | `relations` 中須有 `member-of` 且 `target` 等於該分組的項 | `Primary group requires an explicit member-of relation` |
| 名稱兜底 | `name` 與 `title` 同時缺失 | `An entity requires a name or title` |
| 語音源必填 | `software-voice` 的 `relations` 中須有 `based-on-voice` | `Voice source required` |

issue path 依次為 `[key]`、`['classification','primary']`、`['classification','additional']`、`['classification','group']`（後兩條）、`['name']`、`['relations']`。`classificationNodeIds` 來自靜態分類樹，不含執行時注入的 `group-{unitId}` 分支，故 `additional` 需額外接受 `group-` 字首。

## 站點配置與分類地圖

### site 集合

`src/content/site/{locale}.json` 每語言一份，頂層為 `locale`、`defaultLocale`、`translationKey`、`supportedLocales`（`code`、`label`、`shortLabel`）、`navItems`（`label` 加以 `/` 開頭的 `href`）、`hero`、`sections`（`about` / `database` / `log` / `songs` / `albums`）、`footer`（`tagline`、`links`、`disclaimer`、`copyright` 與巢狀 `license`，`deedHref` 須以 `http` 開頭）、可選 `socialContact` / `liveEvents`（`weekdays` 長度固定為 7）/ `aiChat`（`thinkingPhrases` 與 `quickPrompts` 至少 1 項）。站點層 URL 校驗器接受單斜槓開頭的站內路徑，或 `new URL()` 可解析且協議為 `http` / `https` 的絕對地址；`site` 未宣告 `seo`，與 `entitySchema` 的 `titleOverride` 不是同一份 schema。`announcements` 的 `pinned` 與 `draft` 預設 `false`、`autoOpen` 預設 `true`；`editGuide.translationKey` 為字面量 `edit-guide`，`tasks` 固定 4 項、`lessons` 固定 6 項；`logs` 與 `announcements` 共用的 `contentLicense` 在 `code` 為 `CC-BY-NC-SA-3.0-CN` 時要求 `attribution`、`sourceTitle`、`sourceUrl`、`modifications` 全必填。

### classification-map.json

`src/data/classification-map.json` 是全站唯一認可的分類權威資料來源，頂層為 `source`、`tree`、`articles`（id、標題、分類三元組）。節點可選欄位：`id`（全小寫安全片段，參與精確匹配與路由生成）、`labels`（三語）、`code`、`category`（對映到導航分類 id）、`ids`（直接歸屬的實體）、`overviewIds`（總覽實體，用於把成員歸到組合條目）、`children`、`releaseType`、`eventTypes`。

| 頂層 id | code | category | 子節點 |
| --- | --- | --- | --- |
| `people` | 1.1 | — | `solo`（12 個 id）、`groups`、`creators`、`staff` |
| `isotopes` | 1.2 | `isotopes` | — |
| `music` | 1.3 | — | `songs`、`releases`（5 個 `releaseType` 子節點） |
| `projects` | 1.4 | `projects` | `city-project`、`girls-revolution`、`isotope-project`、`unknown-projects` |
| `lives` | 1.5 | `lives` | `flagship-lives`、`community-events`、`exhibitions` |
| `organizations` | 1.6 | `organizations` | `parent-companies`、`creative-studios`、`creative-network`、`record-network` |
| `lore` | 1.7 | `lore` | `universe`、`glossary`（4 個子類）、`characters` |

兩處橋接：`releases` 的五個子節點以 `releaseType` 對接 `work-release.releaseType`（`album`→`studio-albums`、`ep`→`eps`、`single`→`singles`、`soundtrack`→`soundtracks`、`live-album`→`live-recordings`）；`lives` 子節點以 `eventTypes` 對接 `live-event.eventType`。`groups` 下的分支形如 `group-{unitId}`，`overviewIds` 指向組合總覽、`ids` 列出成員。

### navigation-categories.json 與 classificationRules

11 個一級導航類別，欄位為 `id`、`path`、`labels`、`types`、可選 `roles` 與 `discover`：

| id | path | types | roles |
| --- | --- | --- | --- |
| `solo` | `artists/solo` | person、virtual-avatar | virtual-singer、singer-songwriter、vocalist |
| `groups` | `artists/groups` | unit | — |
| `creators` | `creators` | person、virtual-avatar | composer、lyricist、arranger |
| `staff` | `staff` | person | producer、illustrator、visual-director、scenario-writer |
| `isotopes` | `isotopes` | software-voice | — |
| `songs` | `music/songs` | work-track | —（`discover: true`） |
| `releases` | `music/albums` | work-release | — |
| `projects` | `projects` | project | — |
| `lives` | `lives` | live-event | — |
| `organizations` | `studios` | organization | — |
| `lore` | `lore` | lore-concept | — |

`src/lib/classificationRules.mjs` 把兩份 JSON 合成執行時規則：

1. `navigationCategories` 是導航分類的淺複製並注入 `featured`：在扁平化分類樹中找 `category` 等於該分類 id 的節點，命中取其 `ids`，否則取其 `children` 的 `overviewIds` 扁平展開；故 `solo.featured` 是 12 個藝人 id。
2. `memberNavigationGroup(data)`：`classification.group` 存在直接返回；否則 `primary` 存在且不是 `groups`、或該 id 出現在任一分類 `featured` 中返回 `undefined`；否則在 `groups` 分支按 `ids` 查詢並返回 `overviewIds[0]`。
3. `primaryNavigationCategory(data)` 四級回退：`classification.primary` 精確命中 → `featured` 命中 → `memberNavigationGroup` 有值則返回 `groups` 分類 → `matchesType` 命中。
4. `matchesType` 要求 `types` 含 `entityType`，且分類未宣告 `roles` 或實體 `roles` 與之有交集；`inNavigationCategory` 還接受 `classification.additional` 含該分類 id；`classificationNodeIds` 匯出靜態樹全部節點 id。

### classificationTree 與動態分支

`src/lib/classificationTree.mjs` 匯出 `classificationTree`、`classificationArticles`、`classificationLabel`、`flattenClassification`、`buildClassificationTree`、`classificationEntries`、`classificationCopy`。`buildClassificationTree(registry, locale)` 以 `WeakMap(registry) → Map(locale)` 快取，先 `structuredClone` 靜態樹，再為每個 `unit` 在 `groups` 下補齊分支（已有分支的 `overviewIds` 含該 unit 則複用，否則追加 id 為 `group-` 加 unit id 的新分支），寫入 `groupEntity` 並把 `ids` 與「所有以 `member-of` 指向該 unit 的實體」取並集；`flattenClassification` 遞迴展平後供審計指令碼構造 `nodeIds` 白名單。`classificationEntries(registry, node, locale)` 聚合自身 `overviewIds` 與 `ids`、子節點遞迴結果、`node.category` 的 `categoryEntities`（僅當分類 `discover` 為真、或實體 `primary` 等於該 category、或 `additional` 含該節點 id）、`releaseType` 匹配的全部 `work-release`、`eventTypes` 匹配的全部 `live-event`；`src/lib/entityNavigation.mjs` 的 `categoryEntities` 按 `featured` 索引（未命中 999）→ `presentation.sortOrder`（預設 999）→ 名稱 `localeCompare` 三級排序。

## 實體登錄檔構建與路由生成鏈路

### 模組分層

`entityContract.mjs`（葉節點，瀏覽器安全）→ `entityModel.mjs`（`entityRoute`、`entityEdges` 並再匯出契約）→ `entityRegistryCore.mjs`（索引、回退解析、雙向邊、歷史路由）；`classificationRules.mjs`、`classificationTree.mjs`、`entityNavigation.mjs` 提供分類判定、分類樹與排序；`entityRegistry.mjs` 是唯一 I/O 邊界，`entityDraftRegistry.mjs` 是預覽覆蓋層。依賴單向，測試可直接把最小 entries 陣列餵給 `createEntityRegistry`。

### getEntityRegistry 掃描鏈路

1. 生產環境且已有 `cached` 時直接返回；`pending` 存在則複用同一 Promise，防止併發重複掃描。
2. 遞迴 `walk` 列出 `src/content` 下全部檔案。
3. 過濾：集合字首屬於 `new Set(entityCollections)`，且路徑以 `zh.md`、`ja.md` 或 `en.md` 結尾。
4. 簽名：生產環境恆為固定字串；否則對全部原始檔與 `src/data/entity-redirects.json` 做 `stat`，把絕對路徑、`mtimeMs` 與 `size` 以 `|` 連線；簽名未變則返回 `cached`。
5. 逐檔案以 UTF-8 讀取，用「可選 BOM + `---` 起始、到下一個 `---` 結束」的前言正則提取後設資料（缺失拋 `Missing frontmatter <filePath>`），`YAML.parse` 得 `data`，其後為 `body`；隨後解析重定向表、呼叫 `createEntityRegistry(entries, redirects)`、更新 `cached` 與 `signature`，並在 `finally` 中清空 `pending`。

```text
getEntityRegistry -> walk(src/content) -> 集合前缀与 zh|ja|en 过滤 -> mtime/size 签名 -> YAML frontmatter 解析 -> createEntityRegistry -> entityEdges 建立 outgoing/incoming -> resolveEntity / list / entityRoute
```

邊界條件：登錄檔只加載 `zh`、`ja`、`en`，`zh-tw` 與 `zh-hk` 由 `resolveEntity` 在請求 locale 以 `zh-` 開頭且源為 `zh` 時呼叫 `convertChineseContentValue` 即時轉換，`entityBody(entry)` 對中文變體正文執行 `convertChineseMarkdown`；路徑過濾按正斜槓分割，隱含 POSIX 假設（CI 在 `ubuntu-latest` 執行，Windows 本地直接呼叫會匹配不到檔案）；快取僅程序內有效，白名單外的新目錄被靜默遺漏。

### createEntityRegistry 的索引與 API

`createEntityRegistry(entries, redirects)` 建立 `entities`、`incoming`、`outgoing` 三張 Map 與以重定向表初始化的 `routes`：跳過 `schemaVersion !== 2` 的條目，按 `data.id` 分組、組內按 locale 存條目，同 id 同 locale 重複拋 `Duplicate entity <id>/<locale>`；隨後對每組取 `zh` 條目（無則首個）呼叫 `entityEdges`，邊寫入 `outgoing` 並按 `edge.target` 追加到 `incoming`；歷史路由來自 `data.legacy` 與 `data.aliases`（以 `/` 開頭直接使用，否則以別名為 id 走 `entityRoute`）。

| 成員 | 行為 |
| --- | --- |
| `entities` / `legacyRoutes` | id → locale → entry 的兩級 Map；歷史路由 → 當前 id |
| `resolveEntity(id, locale)` / `resolveEntityUrl` | 見下方回退策略；後者取其 `url` |
| `getIncomingRelations` / `getOutgoingRelations` / `getRelations(id)` | 原始邊陣列；`getRelations` 把入邊 source 與 target 互換、type 經 `authorableRelations` 對映並標記 `inverse: true` |
| `list(locale)` | 按 id 展開的扁平實體陣列 |
| `morphs(id, locale)` | 聚合 `presentation.morphing.group` 相同的實體，按 `order`（預設 999）再按 id 排序 |

`resolveEntity` 回退順序：`entities` 無該 id 時查 `src/data/article-legacy.json`，先匹配 id 加請求 locale、再匹配 id 加 `zh`，命中則返回 `entityType` 強制為 `editorial-article`、`body` 為空、URL 形如 `/{locale}/articles/read/{id}/` 的合成條目，仍未命中返回 `undefined`；組內依次取請求 locale → `zh` → 組內首個，請求 locale 以 `zh-` 開頭且源為 `zh` 時對 `data` 執行 `convertChineseContentValue`；最後附加 `sourceLocale`、`requestedLocale`、`fallback` 與 locale 字首拼接 `entityRoute` 得到的 `url`。

### entityRoute 的優先順序

`entityRoute(data)` 是唯一決定前端 URL 的函式：`editorial-article` 走 `/articles/{articleCategory}/{id}/`；`memberNavigationGroup` 命中走 `/database/artists/groups/{group}/members/{id}/`；`primaryNavigationCategory` 命中走 `/database/{category.path}/{id}/`（如 `/database/artists/solo/{id}/`、`/database/music/songs/{id}/`、`/database/studios/{id}/`）；都沒有則拋 `No navigation category for <id>`。

### 預覽覆蓋層與消費方

`entityDraftRegistry(registry, data, body)` 用裝飾模式包裝登錄檔：`schemaVersion !== 2`、缺 `id` 或 `locale`、或 `entityRoute` 拋錯時原樣返回；否則覆蓋 `resolveEntity`、`resolveEntityUrl` 與 `list`，命中 id 返回草稿資料，`list` 中已存在則替換、不存在則追加。`EntityCatalog.astro`、`EntityArticle.astro`、`contentSource.mjs` 與 `[locale]/game-index.json.ts` 都直接 `await getEntityRegistry()`，用 `entityLocales` 生成多語言靜態路徑、`list(locale)` 生成目錄、`getOutgoingRelations(id)` 生成關係快照；`resolveEntity` 返回 `undefined` 的三種情形是 ID 尚未建立、遺留文章已刪除、重定向表仍保留已刪除的 URL，呼叫點必須自行降級。

## 內容完整性審計

### 觸發點與階段

審計入口 `pnpm validate:content`（`node scripts/validate-content.mjs`），被 `prebuild` 串在 `astro build` 之前；`src/content.config.ts` 給各集合掛了 `entitySchema`，Astro 集合校驗同樣在構建期生效。`loadTaxonomy(name)` 讀 `src/data/taxonomy/{name}.yml` 的 `values` 陣列，六類詞典為 `genres`、`roles`、`tracks`、`event-types`、`gallery-tags`、`forms`。指令碼最終寫 `docs/v3/reports/validation.json` 並設 `process.exitCode = errors.length ? 1 : 0`；錯誤非零即中斷 CI，`warnings` 不阻塞構建。

```text
prebuild -> validate-content -> getEntityRegistry -> buildClassificationTree 与 flatten -> 六类词典 Set -> schema.safeParse 与跨实体检查 -> 事件与画廊校验 -> 正文 SHA-256 审计 -> docs/v3/reports/validation.json -> exitCode
```

### 實體級檢查

| 檢查 | 判定方式 | 錯誤資訊 |
| --- | --- | --- |
| 中文源存在 | `group.has('zh')` | `<id>: missing zh source` |
| 分類跨語言一致 | 各 locale 的 `classification` 序列化後與 zh canonical 比較 | `<id>/<locale>: classification must match zh canonical metadata` |
| Schema 校驗 | `schema.safeParse(e.data)`，逐條 issue 輸出 | `<id>/<locale>: <path> <message>` |
| roles / genres 詞典 | 逐項查對應 `Set` | `<id>: unknown role <role>` / `<id>: unknown genre <genre>` |
| 邊目標存在 | `r.resolveEntity(edge.target)` 判空 | `<id>: missing target <target>` |
| 附加分類節點 | `nodeIds.has(category)` | `<id>: missing classification node <category>` |
| 分組指向組合 | 分組解析結果的 `entityType` 為 `unit` | `<id>: primary group must resolve to a unit` |
| 正文內鏈 | `matchAll` 掃描雙方括號內鏈（可帶 `\|` 別名），目標須可解析 | `<id>: broken WikiLink <target>` |

分類跨語言一致尤其重要：翻譯稿不得擅自改動 `classification`，否則同一實體的不同語言會落入不同目錄或導航。

### 事件、畫廊與正文審計

事件來自 `src/lib/featureData.mjs` 的 `loadFeatureData().events`（`src/data/chronicle/`）、畫廊來自 `data.gallery`（`src/data/galleries/`），與實體共用同一套 id 去重集合：id 合法且唯一；日期須通過 `validDate`（正則判定後用 `Date.UTC` 構造並回讀 UTC 分量，溢位即非法，故拒絕 `2026-02-30`），`precision` 與 `date.start` 長度一致（day 10、month 7、year 4），`date.end` 有效且不早於 `start`；`tracks`、`eventTypes`、`tags`、`form` 命中對應詞典，`related` 的實體須存在，`articles` 須解析為 `editorial-article`；畫廊 `source.type` 屬七項白名單（`official-site`、`official-artbook`、`official-x`、`art-exhibition`、`product-packaging`、`game-client-extract`、`bd-bonus-booklet`）並提供 `url` 或 `title` 加 `page`，`image.src` 本地路徑用 `access('public' + src)` 探測，缺失報 `Missing local image`。正文審計讀 `docs/v3/reports/content-layout.json` 的 `moves` 解析當前真實路徑，再比對 `docs/v3/reports/migration-report.json` 中 `V3 RESEARCH SUPPLEMENT` 分隔註釋之前的原始正文 SHA-256，不一致報 `Original body changed <path>`，通過則 `preserved` 加一；整套邏輯包在 try/catch 中，異常一律記 `Migration audit unavailable`，從而保證「只允許追加、不允許靜默改寫歷史正文」。

## 契約測試與新增條目流程

`tests/classification-map.test.mjs` 與 `tests/v3-release-contract.test.mjs` 把目錄約定固化為斷言：頂層恰好 7 個支柱、所有 `ids` 與 `overviewIds` 可解析、`solo` 恰好 12 個獲批 id、`filePath` 以 `entitySourcePath(data)` 結尾、各語言 id 與 zh 一致、URL 以 locale 字首開頭且互不重複、出邊目標全部可解析、`legacyRoutes` 超 1000 條且全部可解析、非法日期與 `javascript:` / `data:` 連結被拒、每個 `entityCollections` 成員都用 `metadataOnlyGlob`；改動分類地圖或 schema 前先跑 `pnpm test`。

新增條目順序：分類地圖登記 id → 在推導目錄寫 `zh.md`（至少 `schemaVersion: 2`、`id`、`entityType`、`locale`、`name` 或 `title`，人形實體另需 `romanizedName`、`roles`、`lifecycle`）→ 補 `classification`、`relations`、`contentStatus` 與釋出態必填項 → 補 `ja.md` 與 `en.md`（繁體由 `pnpm i18n:generate` 生成）→ `node scripts/v3/organize-content.mjs` 預覽後加 `--apply` 落盤 → `pnpm validate:content` 按 `docs/v3/reports/validation.json` 的 `errors` 修復。

延伸閱讀：整體分層見 `/zh/docs/repowiki/architecture-overview/`；詞典與編年史資料見 `/zh/docs/repowiki/taxonomy-and-chronicle-data/`；閱讀器與多語言渲染見 `/zh/docs/repowiki/reader-and-i18n-pipeline/`；檢索索引見 `/zh/docs/repowiki/search-and-index-shards/`；構建工具鏈見 `/zh/docs/repowiki/build-and-quality-toolchain/`。
