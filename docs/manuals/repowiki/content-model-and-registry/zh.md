---
book: repowiki
chapter: content-model-and-registry
locale: zh
order: 2
title: "内容模型、Schema 与实体注册表"
summary: "解析站点内容层：`src/content` 目录约定与 `contentLayout.mjs` 的落位推导、`entityContract.mjs` 的实体契约、`entitySchema.mjs` 的 Schema v2 强校验、站点配置与分类地图两套根数据，以及 `entityRegistry.mjs` 如何把磁盘 Markdown 聚合成驱动静态路由的实体注册表。"
---

> 本章拆解内容层：目录约定由 `src/lib/contentLayout.mjs` 单点推导，字段合法性由 `src/lib/entitySchema.mjs` 在构建期强制，实体身份与关系语义由 `src/lib/entityContract.mjs` 统一声明，`src/lib/entityRegistry.mjs` 把磁盘 Markdown 聚合成驱动静态路由与关系图的注册表。核心原则：**ID 描述实体，路径只是表示方式**。

## 内容目录约定与布局规则

### 集合与目录分支

集合在 `src/content.config.ts` 中以 `defineCollection` 注册。九个实体集合（`people`、`units`、`isotopes`、`songs`、`releases`、`projects`、`lives`、`organizations`、`lore`）共用 `metadataOnlyGlob` 与同一个 `createEntitySchema(z)`，pattern 为 `**/{zh,zh-tw,zh-hk,ja,en}.md`；`logs`、`announcements`（`retainBody: false`）、`editGuide`（非递归）各用专用对象 schema；`site` 用 `glob` 加载 `src/content/site/*.json`。集合内展开分类层级，顶层只保留 `entityCollections` 声明的集合名：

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
| articles | `{articleCategory}/{id}`（布局分支名，磁盘上无该目录） |

`zh.md`、`ja.md`、`en.md` 为原始语言文件；`zh-tw.md`、`zh-hk.md` 由 `pnpm i18n:generate` 从 `zh` 生成，不得手写；二者同分支，因为 `entityFolder(data)` 的输出不含 locale。

### metadataOnlyGlob：只保留 frontmatter

`src/lib/metadataOnlyGlob.mjs` 包装 Astro 内置 `glob`：

1. `generateId` 在 `schemaVersion === 2` 时用 id 与 locale 拼文档 ID，否则回退为去 `.md` 的相对路径。
2. 固定 `retainBody: false`，正文不进 data store，文章页按需读源文件。
3. `compactStore` 重写 `store.set`：`withoutRenderedContent(entry)` 只保留 `id`、`data`、`filePath`、`digest`、`assetImports`，并对 `data` 执行 `convertChineseContentValue`。
4. 移除 `.md` entry type 的 `getRenderFunction`；加载后删除 `filePath` 已不存在（`ENOENT`）的条目，并把仍带 `body`、`rendered`、`deferredRender` 的缓存条目重写为紧凑形式。

### collectionByType 与 entityFolder

`src/lib/contentLayout.mjs` 导出 `collectionByType`、`entityFolder(data)`、`entitySourcePath(data)`、`songFolderArtist(data)`。类型映射：`person` 与 `virtual-avatar` → people、`unit` → units、`software-voice` → isotopes、`work-track` → songs、`work-release` → releases、`project` → projects、`organization` → organizations、`live-event` → lives、`lore-concept` → lore、`editorial-article` → articles。`entityFolder(data)` 依次做安全 ID 校验（失败抛 `Invalid entity ID`）、查 `collectionByType`（未命中抛 `Invalid entity type`）、选分支、拼接。

| 集合 | 分支判定 | 兜底 |
| --- | --- | --- |
| people | 有 `classification.primary` 或 `group` 时用 `memberNavigationGroup` 与 `primaryNavigationCategory`，命中分组走 `groups/{group}/members`，否则走分类 id；无 classification 时依次比对 `solo.ids`、`member`、`creators.ids`、`staff.ids`、`lore.characters.ids` | `unlisted` |
| songs | `songFolderArtist(data)` | `unassigned` |
| releases | 在 `music.children.releases.children` 中找 `releaseType` 相同的节点 id | `other-releases` |
| articles | `articleCategory` 通过安全正则则直接使用 | `unclassified` |
| projects / lives / organizations / lore | `branchFor(data.id, 对应树节点.children)` | `unlisted` |

`branchFor` 是自顶向下 DFS：先递归 `children`，命中即返回子分支；否则判断节点 `ids` 或 `overviewIds` 是否含该 id；未命中返回 `undefined`。`songFolderArtist(data)` 取 role 为 `lead-vocal`、`main-vocal`、`primary` 的 performer（无则用全部），去重排序后 1 个返回该 id、大于 1 返回 `collaborations`、0 个返回 `unassigned`。`entitySourcePath(data)` 校验 locale 属五语白名单（否则抛 `Invalid content locale`），拼出 `src/content/` + 目录 + `/{locale}.md`。

## 实体契约与关系模型

`src/lib/entityContract.mjs` 无内部依赖、可在浏览器端导入，导出 `entityTypes`（11 种）、`entityCollections`（9 个集合名，既是扫描白名单也是目录命名约定）、`authorableRelations`、`stableIdPattern`（全小写字母、数字与分段连字符，首尾必须是字母数字）。`editorial-article` 不在 `entityCollections` 中，通过 `src/data/article-legacy.json` 与分类地图的 `articles` 索引进入站点；`src/lib/entityModel.mjs` 把这四项原样再导出。

### authorableRelations 双向配对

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

`entityEdges` 只向外展开边，`getRelations` 合成入边时用 `authorableRelations[e.type]` 改写成正向关系名并标记 `inverse: true`；只有单向键时逆向查询会退化成原始 type，故关系必须成对声明。`stableIdPattern` 强制小写以避免跨平台与 CDN 的大小写歧义，并在 schema 的 `id`、`relations[].target`、`classification` 与审计脚本中复用。

### entityEdges：字段到边的映射

关系不落显式边表，而由 `src/lib/entityModel.mjs` 的 `entityEdges(data)` 从字段动态抽取：

| 数据字段 | 边类型 | 附加信息 |
| --- | --- | --- |
| `relations[]` | `type` 原值 | `startDate`、`endDate` |
| `performers[]` | `performed-by` | `role` |
| `credits[]` | `credited-to` | `role` |
| `affiliations[]` | `affiliated-with` | 整个对象 |
| `tracks[]` | `includes-track` | `disc`、`number` |
| `setlist[]` | `performed-track` | `number` |
| `headliners[]` / `guestPerformers[]` | `headlined-by` / `guest-performer` | — |
| `relatedEntities[]` | `discusses` | — |
| `primaryArtist` / `label` / `parentOrg` / `organizer` / `belongToUniverse` | 字段名本身 | — |

内部 `add(target, type, extra)` 在 target 为空时静默跳过，断链只能靠审计脚本对每条边执行 `resolveEntity(edge.target)` 判空来暴露。

## Schema v2 字段校验规则

### 工厂结构

`createEntitySchema(z)` 分四步组装：定义内部类型（`id`、`text`、`date`、`url`、`roles`、`lifecycle`、`relations`、`affiliations`、`track`）；用 `base` 聚合公共字段；用 `entity(type, fields)` 合并 `entityType` 字面量与专有字段并 `.strict()`（未声明字段一律拒绝）；以 `z.discriminatedUnion('entityType', 11 个分支)` 组合后挂 `superRefine`。判别联合以 `entityType` 一次性选分支；`superRefine` 用 `addIssue` 累积问题、不中断解析，全部汇总到 `error.issues`。

### 通用字段校验表

| 字段 | 类型 | 校验约束 |
| --- | --- | --- |
| `schemaVersion` | 字面量 | 必须为 `2`，否则被注册表跳过 |
| `id` | string | 全小写字母数字与分段连字符 |
| `locale` | enum | `zh` / `ja` / `en` / `zh-tw` / `zh-hk` |
| `name` / `title` | string(min 1) | 至少存在其一，否则 `An entity requires a name or title` |
| `romanizedName` / `ruby` / `summary` / `tags` / `aliases` | string / string[] | 可选；`aliases` 进入 `legacyRoutes` |
| `relations` | 数组 | `type` 取自 `authorableRelations` 键，`target` 为 id，起止为 date |
| `sources` | 严格对象数组 | `title` 必填，`url` 为 url，`publishedAt` 为 date |
| `presentation` | object | `image` 为 url；`theme.accentColor` 必填；`morphing` 的 `group` 与 `slot` 必填 |
| `officialLinks` / `seo` | 数组 / object | `officialLinks[].url` 必填；`seo` 含 `titleOverride`、`description`、`image`、`keywords`、`noindex`（`image` 不做 url 校验） |
| `license` | object | `code` ∈ `CC-BY-NC-SA-4.0` / `CC-BY-NC-SA-3.0-CN` / `rights-reserved` / `authorized-use` |
| `contentStatus` | enum | `stub` / `published`；缺省等同非 stub |
| `classification` | 严格对象 | `primary`、`additional[]`、`group` 均为 id |

基础校验器：`date` 只接受 `YYYY`、`YYYY-MM`、`YYYY-MM-DD` 三种精度；`url` 接受 `http` / `https` 绝对地址或单斜杠开头的站内路径；`roles` 是 13 项枚举（`virtual-singer`、`singer-songwriter`、`vocalist`、`composer`、`lyricist`、`arranger`、`producer`、`illustrator`、`visual-director`、`scenario-writer`、`virtual-group`、`software-voice`、`mixer`），与 `src/data/taxonomy/roles.yml` 一致。复合结构：`lifecycle` 要求 `activity` ∈ `active` / `hiatus` / `ended` / `unknown`，可选 `archive`（`mode` ∈ `none` / `permanent`）；`affiliations` 每项要求 `organization` 与 `current`；`track` 含 `songId`、`title`、`disc`、`number`、`artist`、`duration`、`legacySongId`；`researchImport` 的 `source`、`sha256`、`importedAt` 全必填。

### 各实体类型专有字段

- `person` / `virtual-avatar` / `unit`：必填 `name`、`romanizedName`、`roles`（≥1）、`lifecycle`，可选 `affiliations`；三者共用同一字段对象，区别只在判别字面量与导航归类。
- `software-voice`：必填 `name`、`romanizedName`、`voiceEngines`、`relations`，可选 `commercialLicense`、`roles`、`lifecycle`；`relations` 必填使 `superRefine` 可直接 `.some()`。
- `work-track`：必填 `title`、`romanizedTitle`、`performers`、`credits`，可选 `releaseDate`、`duration`、`genres`、`media`、`lyricsSources`；`duration` 形如 `m:ss`，`credits` 需 `role` 且 `entity` 与 `name` 至少其一，否则报 `Credit requires entity or name`。
- `work-release`：必填 `title`、`releaseType`、`tracks`，可选 `releaseDate`、`primaryArtist`、`label`、`catalogNumber`、`editions`；`releaseType` ∈ `album` / `ep` / `single` / `soundtrack` / `live-album`。
- `project`：全部可选，含 `status`（`active` / `completed` / `frozen`）、`subProjects`、`releaseDate`。
- `organization`：必填 `orgType`（`parent-company` / `creative-studio` / `creative-network` / `record-label` / `platform`），可选 `parentOrg`。
- `live-event`：必填 `eventType`（`oneman-live` / `joint-live` / `xr-sinka-live` / `exhibition` / `event`）与 `headliners`，可选 `dateRange`（`start` 必填）、`venue`、`guestPerformers`、`organizer`、`setlist`。
- `lore-concept`：必填 `loreCategory`（`glossary-term` / `fictional-resident` / `geography` / `concept`），可选 `belongToUniverse`。
- `editorial-article`：必填 `title`、`articleCategory`（`business` / `art-philosophy` / `profile` / `infrastructure` / `archival`），可选 `author`、`publishDate`、`relatedEntities`。

### superRefine 跨字段规则

| 规则 | 触发条件 | message |
| --- | --- | --- |
| 发布态必填 | `contentStatus !== 'stub'`（含缺省）时按类型检查 `releaseDate` / `status` / `dateRange` / `author` 加 `publishDate` | `Required for published entries` |
| 主分类合法 | `classification.primary` 须命中 `navigationCategories` 且 `types` 含当前 `entityType`；唯一放宽是 `groups` 且 `group` 存在且类型为 `person` / `virtual-avatar` | `Unknown or incompatible primary category` |
| 附加分类白名单 | `additional` 每项须属于 `classificationNodeIds`，或以 `group-` 前缀加安全 ID 出现 | `Unknown classification node: <id>` |
| 分组语义 | 存在 `group` 时类型须为 `person` / `virtual-avatar`，且 `primary` 缺省或等于 `groups` | `A member folder requires a person/avatar and groups primary category` |
| 分组需成员关系 | `relations` 中须有 `member-of` 且 `target` 等于该分组的项 | `Primary group requires an explicit member-of relation` |
| 名称兜底 | `name` 与 `title` 同时缺失 | `An entity requires a name or title` |
| 语音源必填 | `software-voice` 的 `relations` 中须有 `based-on-voice` | `Voice source required` |

issue path 依次为 `[key]`、`['classification','primary']`、`['classification','additional']`、`['classification','group']`（后两条）、`['name']`、`['relations']`。`classificationNodeIds` 来自静态分类树，不含运行时注入的 `group-{unitId}` 分支，故 `additional` 需额外接受 `group-` 前缀。

## 站点配置与分类地图

### site 集合

`src/content/site/{locale}.json` 每语言一份，顶层为 `locale`、`defaultLocale`、`translationKey`、`supportedLocales`（`code`、`label`、`shortLabel`）、`navItems`（`label` 加以 `/` 开头的 `href`）、`hero`、`sections`（`about` / `database` / `log` / `songs` / `albums`）、`footer`（`tagline`、`links`、`disclaimer`、`copyright` 与嵌套 `license`，`deedHref` 须以 `http` 开头）、可选 `socialContact` / `liveEvents`（`weekdays` 长度固定为 7）/ `aiChat`（`thinkingPhrases` 与 `quickPrompts` 至少 1 项）。站点层 URL 校验器接受单斜杠开头的站内路径，或 `new URL()` 可解析且协议为 `http` / `https` 的绝对地址；`site` 未声明 `seo`，与 `entitySchema` 的 `titleOverride` 不是同一份 schema。`announcements` 的 `pinned` 与 `draft` 默认 `false`、`autoOpen` 默认 `true`；`editGuide.translationKey` 为字面量 `edit-guide`，`tasks` 固定 4 项、`lessons` 固定 6 项；`logs` 与 `announcements` 共用的 `contentLicense` 在 `code` 为 `CC-BY-NC-SA-3.0-CN` 时要求 `attribution`、`sourceTitle`、`sourceUrl`、`modifications` 全必填。

### classification-map.json

`src/data/classification-map.json` 是全站唯一认可的分类权威数据源，顶层为 `source`、`tree`、`articles`（id、标题、分类三元组）。节点可选字段：`id`（全小写安全片段，参与精确匹配与路由生成）、`labels`（三语）、`code`、`category`（映射到导航分类 id）、`ids`（直接归属的实体）、`overviewIds`（总览实体，用于把成员归到组合条目）、`children`、`releaseType`、`eventTypes`。

| 顶层 id | code | category | 子节点 |
| --- | --- | --- | --- |
| `people` | 1.1 | — | `solo`（12 个 id）、`groups`、`creators`、`staff` |
| `isotopes` | 1.2 | `isotopes` | — |
| `music` | 1.3 | — | `songs`、`releases`（5 个 `releaseType` 子节点） |
| `projects` | 1.4 | `projects` | `city-project`、`girls-revolution`、`isotope-project`、`unknown-projects` |
| `lives` | 1.5 | `lives` | `flagship-lives`、`community-events`、`exhibitions` |
| `organizations` | 1.6 | `organizations` | `parent-companies`、`creative-studios`、`creative-network`、`record-network` |
| `lore` | 1.7 | `lore` | `universe`、`glossary`（4 个子类）、`characters` |

两处桥接：`releases` 的五个子节点以 `releaseType` 对接 `work-release.releaseType`（`album`→`studio-albums`、`ep`→`eps`、`single`→`singles`、`soundtrack`→`soundtracks`、`live-album`→`live-recordings`）；`lives` 子节点以 `eventTypes` 对接 `live-event.eventType`。`groups` 下的分支形如 `group-{unitId}`，`overviewIds` 指向组合总览、`ids` 列出成员。

### navigation-categories.json 与 classificationRules

11 个一级导航类别，字段为 `id`、`path`、`labels`、`types`、可选 `roles` 与 `discover`：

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

`src/lib/classificationRules.mjs` 把两份 JSON 合成运行时规则：

1. `navigationCategories` 是导航分类的浅拷贝并注入 `featured`：在扁平化分类树中找 `category` 等于该分类 id 的节点，命中取其 `ids`，否则取其 `children` 的 `overviewIds` 扁平展开；故 `solo.featured` 是 12 个艺人 id。
2. `memberNavigationGroup(data)`：`classification.group` 存在直接返回；否则 `primary` 存在且不是 `groups`、或该 id 出现在任一分类 `featured` 中返回 `undefined`；否则在 `groups` 分支按 `ids` 查找并返回 `overviewIds[0]`。
3. `primaryNavigationCategory(data)` 四级回退：`classification.primary` 精确命中 → `featured` 命中 → `memberNavigationGroup` 有值则返回 `groups` 分类 → `matchesType` 命中。
4. `matchesType` 要求 `types` 含 `entityType`，且分类未声明 `roles` 或实体 `roles` 与之有交集；`inNavigationCategory` 还接受 `classification.additional` 含该分类 id；`classificationNodeIds` 导出静态树全部节点 id。

### classificationTree 与动态分支

`src/lib/classificationTree.mjs` 导出 `classificationTree`、`classificationArticles`、`classificationLabel`、`flattenClassification`、`buildClassificationTree`、`classificationEntries`、`classificationCopy`。`buildClassificationTree(registry, locale)` 以 `WeakMap(registry) → Map(locale)` 缓存，先 `structuredClone` 静态树，再为每个 `unit` 在 `groups` 下补齐分支（已有分支的 `overviewIds` 含该 unit 则复用，否则追加 id 为 `group-` 加 unit id 的新分支），写入 `groupEntity` 并把 `ids` 与「所有以 `member-of` 指向该 unit 的实体」取并集；`flattenClassification` 递归展平后供审计脚本构造 `nodeIds` 白名单。`classificationEntries(registry, node, locale)` 聚合自身 `overviewIds` 与 `ids`、子节点递归结果、`node.category` 的 `categoryEntities`（仅当分类 `discover` 为真、或实体 `primary` 等于该 category、或 `additional` 含该节点 id）、`releaseType` 匹配的全部 `work-release`、`eventTypes` 匹配的全部 `live-event`；`src/lib/entityNavigation.mjs` 的 `categoryEntities` 按 `featured` 索引（未命中 999）→ `presentation.sortOrder`（缺省 999）→ 名称 `localeCompare` 三级排序。

## 实体注册表构建与路由生成链路

### 模块分层

`entityContract.mjs`（叶节点，浏览器安全）→ `entityModel.mjs`（`entityRoute`、`entityEdges` 并再导出契约）→ `entityRegistryCore.mjs`（索引、回退解析、双向边、历史路由）；`classificationRules.mjs`、`classificationTree.mjs`、`entityNavigation.mjs` 提供分类判定、分类树与排序；`entityRegistry.mjs` 是唯一 I/O 边界，`entityDraftRegistry.mjs` 是预览覆盖层。依赖单向，测试可直接把最小 entries 数组喂给 `createEntityRegistry`。

### getEntityRegistry 扫描链路

1. 生产环境且已有 `cached` 时直接返回；`pending` 存在则复用同一 Promise，防止并发重复扫描。
2. 递归 `walk` 列出 `src/content` 下全部文件。
3. 过滤：集合前缀属于 `new Set(entityCollections)`，且路径以 `zh.md`、`ja.md` 或 `en.md` 结尾。
4. 签名：生产环境恒为固定字符串；否则对全部源文件与 `src/data/entity-redirects.json` 做 `stat`，把绝对路径、`mtimeMs` 与 `size` 以 `|` 连接；签名未变则返回 `cached`。
5. 逐文件以 UTF-8 读取，用「可选 BOM + `---` 起始、到下一个 `---` 结束」的前言正则提取元数据（缺失抛 `Missing frontmatter <filePath>`），`YAML.parse` 得 `data`，其后为 `body`；随后解析重定向表、调用 `createEntityRegistry(entries, redirects)`、更新 `cached` 与 `signature`，并在 `finally` 中清空 `pending`。

```text
getEntityRegistry -> walk(src/content) -> 集合前缀与 zh|ja|en 过滤 -> mtime/size 签名 -> YAML frontmatter 解析 -> createEntityRegistry -> entityEdges 建立 outgoing/incoming -> resolveEntity / list / entityRoute
```

边界条件：注册表只加载 `zh`、`ja`、`en`，`zh-tw` 与 `zh-hk` 由 `resolveEntity` 在请求 locale 以 `zh-` 开头且源为 `zh` 时调用 `convertChineseContentValue` 即时转换，`entityBody(entry)` 对中文变体正文执行 `convertChineseMarkdown`；路径过滤按正斜杠分割，隐含 POSIX 假设（CI 在 `ubuntu-latest` 执行，Windows 本地直接调用会匹配不到文件）；缓存仅进程内有效，白名单外的新目录被静默遗漏。

### createEntityRegistry 的索引与 API

`createEntityRegistry(entries, redirects)` 建立 `entities`、`incoming`、`outgoing` 三张 Map 与以重定向表初始化的 `routes`：跳过 `schemaVersion !== 2` 的条目，按 `data.id` 分组、组内按 locale 存条目，同 id 同 locale 重复抛 `Duplicate entity <id>/<locale>`；随后对每组取 `zh` 条目（无则首个）调用 `entityEdges`，边写入 `outgoing` 并按 `edge.target` 追加到 `incoming`；历史路由来自 `data.legacy` 与 `data.aliases`（以 `/` 开头直接使用，否则以别名为 id 走 `entityRoute`）。

| 成员 | 行为 |
| --- | --- |
| `entities` / `legacyRoutes` | id → locale → entry 的两级 Map；历史路由 → 当前 id |
| `resolveEntity(id, locale)` / `resolveEntityUrl` | 见下方回退策略；后者取其 `url` |
| `getIncomingRelations` / `getOutgoingRelations` / `getRelations(id)` | 原始边数组；`getRelations` 把入边 source 与 target 互换、type 经 `authorableRelations` 映射并标记 `inverse: true` |
| `list(locale)` | 按 id 展开的扁平实体数组 |
| `morphs(id, locale)` | 聚合 `presentation.morphing.group` 相同的实体，按 `order`（缺省 999）再按 id 排序 |

`resolveEntity` 回退顺序：`entities` 无该 id 时查 `src/data/article-legacy.json`，先匹配 id 加请求 locale、再匹配 id 加 `zh`，命中则返回 `entityType` 强制为 `editorial-article`、`body` 为空、URL 形如 `/{locale}/articles/read/{id}/` 的合成条目，仍未命中返回 `undefined`；组内依次取请求 locale → `zh` → 组内首个，请求 locale 以 `zh-` 开头且源为 `zh` 时对 `data` 执行 `convertChineseContentValue`；最后附加 `sourceLocale`、`requestedLocale`、`fallback` 与 locale 前缀拼接 `entityRoute` 得到的 `url`。

### entityRoute 的优先级

`entityRoute(data)` 是唯一决定前端 URL 的函数：`editorial-article` 走 `/articles/{articleCategory}/{id}/`；`memberNavigationGroup` 命中走 `/database/artists/groups/{group}/members/{id}/`；`primaryNavigationCategory` 命中走 `/database/{category.path}/{id}/`（如 `/database/artists/solo/{id}/`、`/database/music/songs/{id}/`、`/database/studios/{id}/`）；都没有则抛 `No navigation category for <id>`。

### 预览覆盖层与消费方

`entityDraftRegistry(registry, data, body)` 用装饰模式包装注册表：`schemaVersion !== 2`、缺 `id` 或 `locale`、或 `entityRoute` 抛错时原样返回；否则覆盖 `resolveEntity`、`resolveEntityUrl` 与 `list`，命中 id 返回草稿数据，`list` 中已存在则替换、不存在则追加。`EntityCatalog.astro`、`EntityArticle.astro`、`contentSource.mjs` 与 `[locale]/game-index.json.ts` 都直接 `await getEntityRegistry()`，用 `entityLocales` 生成多语言静态路径、`list(locale)` 生成目录、`getOutgoingRelations(id)` 生成关系快照；`resolveEntity` 返回 `undefined` 的三种情形是 ID 尚未创建、遗留文章已删除、重定向表仍保留已删除的 URL，调用点必须自行降级。

## 内容完整性审计

### 触发点与阶段

审计入口 `pnpm validate:content`（`node scripts/validate-content.mjs`），被 `prebuild` 串在 `astro build` 之前；`src/content.config.ts` 给各集合挂了 `entitySchema`，Astro 集合校验同样在构建期生效。`loadTaxonomy(name)` 读 `src/data/taxonomy/{name}.yml` 的 `values` 数组，六类词典为 `genres`、`roles`、`tracks`、`event-types`、`gallery-tags`、`forms`。脚本最终写 `docs/v3/reports/validation.json` 并设 `process.exitCode = errors.length ? 1 : 0`；错误非零即中断 CI，`warnings` 不阻塞构建。

```text
prebuild -> validate-content -> getEntityRegistry -> buildClassificationTree 与 flatten -> 六类词典 Set -> schema.safeParse 与跨实体检查 -> 事件与画廊校验 -> 正文 SHA-256 审计 -> docs/v3/reports/validation.json -> exitCode
```

### 实体级检查

| 检查 | 判定方式 | 错误信息 |
| --- | --- | --- |
| 中文源存在 | `group.has('zh')` | `<id>: missing zh source` |
| 分类跨语言一致 | 各 locale 的 `classification` 序列化后与 zh canonical 比较 | `<id>/<locale>: classification must match zh canonical metadata` |
| Schema 校验 | `schema.safeParse(e.data)`，逐条 issue 输出 | `<id>/<locale>: <path> <message>` |
| roles / genres 词典 | 逐项查对应 `Set` | `<id>: unknown role <role>` / `<id>: unknown genre <genre>` |
| 边目标存在 | `r.resolveEntity(edge.target)` 判空 | `<id>: missing target <target>` |
| 附加分类节点 | `nodeIds.has(category)` | `<id>: missing classification node <category>` |
| 分组指向组合 | 分组解析结果的 `entityType` 为 `unit` | `<id>: primary group must resolve to a unit` |
| 正文内链 | `matchAll` 扫描双方括号内链（可带 `\|` 别名），目标须可解析 | `<id>: broken WikiLink <target>` |

分类跨语言一致尤其重要：翻译稿不得擅自改动 `classification`，否则同一实体的不同语言会落入不同目录或导航。

### 事件、画廊与正文审计

事件来自 `src/lib/featureData.mjs` 的 `loadFeatureData().events`（`src/data/chronicle/`）、画廊来自 `data.gallery`（`src/data/galleries/`），与实体共用同一套 id 去重集合：id 合法且唯一；日期须通过 `validDate`（正则判定后用 `Date.UTC` 构造并回读 UTC 分量，溢出即非法，故拒绝 `2026-02-30`），`precision` 与 `date.start` 长度一致（day 10、month 7、year 4），`date.end` 有效且不早于 `start`；`tracks`、`eventTypes`、`tags`、`form` 命中对应词典，`related` 的实体须存在，`articles` 须解析为 `editorial-article`；画廊 `source.type` 属七项白名单（`official-site`、`official-artbook`、`official-x`、`art-exhibition`、`product-packaging`、`game-client-extract`、`bd-bonus-booklet`）并提供 `url` 或 `title` 加 `page`，`image.src` 本地路径用 `access('public' + src)` 探测，缺失报 `Missing local image`。正文审计读 `docs/v3/reports/content-layout.json` 的 `moves` 解析当前真实路径，再比对 `docs/v3/reports/migration-report.json` 中 `V3 RESEARCH SUPPLEMENT` 分隔注释之前的原始正文 SHA-256，不一致报 `Original body changed <path>`，通过则 `preserved` 加一；整套逻辑包在 try/catch 中，异常一律记 `Migration audit unavailable`，从而保证「只允许追加、不允许静默改写历史正文」。

## 契约测试与新增条目流程

`tests/classification-map.test.mjs` 与 `tests/v3-release-contract.test.mjs` 把目录约定固化为断言：顶层恰好 7 个支柱、所有 `ids` 与 `overviewIds` 可解析、`solo` 恰好 12 个获批 id、`filePath` 以 `entitySourcePath(data)` 结尾、各语言 id 与 zh 一致、URL 以 locale 前缀开头且互不重复、出边目标全部可解析、`legacyRoutes` 超 1000 条且全部可解析、非法日期与 `javascript:` / `data:` 链接被拒、每个 `entityCollections` 成员都用 `metadataOnlyGlob`；改动分类地图或 schema 前先跑 `pnpm test`。

新增条目顺序：分类地图登记 id → 在推导目录写 `zh.md`（至少 `schemaVersion: 2`、`id`、`entityType`、`locale`、`name` 或 `title`，人形实体另需 `romanizedName`、`roles`、`lifecycle`）→ 补 `classification`、`relations`、`contentStatus` 与发布态必填项 → 补 `ja.md` 与 `en.md`（繁体由 `pnpm i18n:generate` 生成）→ `node scripts/v3/organize-content.mjs` 预览后加 `--apply` 落盘 → `pnpm validate:content` 按 `docs/v3/reports/validation.json` 的 `errors` 修复。

延伸阅读：整体分层见 `/zh/docs/repowiki/architecture-overview/`；词典与编年史数据见 `/zh/docs/repowiki/taxonomy-and-chronicle-data/`；阅读器与多语言渲染见 `/zh/docs/repowiki/reader-and-i18n-pipeline/`；检索索引见 `/zh/docs/repowiki/search-and-index-shards/`；构建工具链见 `/zh/docs/repowiki/build-and-quality-toolchain/`。
