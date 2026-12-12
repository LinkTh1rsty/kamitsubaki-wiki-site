---
book: repowiki
chapter: taxonomy-and-chronicle-data
locale: zh
order: 3
title: "分类树、数据库门户与编年史数据"
summary: "解析站点的分类与编年史数据层：分类树构建与节点条目汇总、数据库门户的记录规范化与分面推导、查询串与哈希两套筛选状态协议、曲目录聚合与首页抽样、预渲染数据端点，以及编年史时间轴的事件模型、屏幕空间聚类与缩放调度。"
---

> 本章拆解站点的分类与编年史数据层：分类树的组合分支注入与条目汇总、数据库门户的记录规范化与分面推导、查询串与哈希两套筛选状态协议、曲目录聚合与首页抽样，以及编年史时间轴的时间几何、屏幕空间聚类与缩放调度。注册表来源见 `/zh/docs/repowiki/content-model-and-registry/`。

## 分类树模型与构建链路

### 静态来源与规则缝合

| 路径 | 职责 |
|---|---|
| `src/data/classification-map.json` | 审批树 `tree` 与 `articles`；节点含 `id`、三语 `labels`、`code`、`category`、`ids`、`overviewIds`、`children`、`releaseType`、`eventTypes` |
| `src/data/navigation-categories.json` | 导航分类 `id`、`path`、三语 `labels`、实体 `types`、可选 `roles`、`discover` |
| `src/lib/classificationRules.mjs` | 加载时展平审批树并为每个导航分类算 `featured`；导出 `navigationCategories`、`inNavigationCategory`、`primaryNavigationCategory`、`memberNavigationGroup`、`classificationNodeIds` |
| `src/lib/entityNavigation.mjs` | `categoryLabel(category, locale)` 取语言标签；`categoryEntities(registry, category, locale)` 过滤后按 featured 序号、`presentation.sortOrder`、名称排序 |
| `src/lib/classificationTree.mjs` | 导出 `classificationTree`、`classificationArticles`、`classificationLabel`、`flattenClassification`、`buildClassificationTree`、`classificationEntries`、`classificationCopy` |

`featured` 取审批树中 `category` 等于分类 id 的节点的 `ids`，节点缺失时退化为子节点 `overviewIds` 的扁平集合。`primaryNavigationCategory` 依次尝试 `classification.primary`、被任一 `featured` 收录、`memberNavigationGroup` 命中的 `groups`、`types` 与 `roles` 匹配，`inNavigationCategory` 再接受 `classification.additional`。`memberNavigationGroup` 仅在实体未声明 `classification.group`、主分类不是 `groups` 且未被任何 `featured` 收录时，按 `groups` 分支 `ids` 反查组合。

### 树构建与条目汇总

`buildClassificationTree(registry, locale = 'zh')` 以 registry 引用为键用 `WeakMap` 缓存「locale → 树」，命中即返回。未命中时 `structuredClone` 深拷贝审批树，定位 `category === 'groups'` 的节点，遍历 `registry.list(locale)` 的 `unit` 实体：分支 `overviewIds` 已含该 unit 则复用，否则追加节点（`id` 为 `group-` 加 unit id，三语 `labels` 取 `name`/`title`/`id`，`overviewIds` 只含该 unit，`ids` 为空）；随后写 `branch.groupEntity`，把 `relations` 含 `member-of` 且目标为该 unit 的实体 id 去重并入 `branch.ids`，最后写语言缓存；新 registry 引用会新建缓存，上层须复用同一实例。

`classificationEntries(registry, node, locale)` 的缓存键为 `locale + ':' + node.id + ':' + JSON.stringify(node.ids || [])`，汇总顺序：并入 `overviewIds` 与 `ids` 并递归子节点条目；节点有 `category` 时取 `categoryEntities` 中 `category.discover` 为真、`classification.primary` 等于节点分类或 `classification.additional` 含节点 id 者；有 `releaseType` 时收 `work-release` 中 `releaseType` 相等者；有 `eventTypes` 时收 `live-event` 中 `eventType` 命中者；再全量扫 `registry.list(locale)` 收 `classification.additional` 含节点 id 者；最后逐 id `resolveEntity(id, locale)` 并丢弃 `null`。

### 目录组件

`ClassificationDirectory.astro` 渲染根分类按钮（`data-root-choice`）与面板（`data-root-panel`），计数取 `classificationEntries(...).length`，脚本把选中值写入 `?section=` 并沿父面板链还原深链（缺省 `initial`，默认 `people`）。`ClassificationBranch.astro` 用 `Astro.self` 递归，区分 `own` 与 `entries`，叶子先输出 8 条，其余放进 `template[data-directory-overflow]` 由 `ExpandControl` 展开；`ClassificationRecord.astro` 封面走 `thumbnailUrl(presentation.image, 960)`，缺失回退首字 monogram 并打状态徽标。

## 数据库门户路由与记录装配

### 路由与装配

`src/pages/[locale]/database/index.astro` 按 `entityLocales`（五种语言）生成静态路径，只把 `locale` 传给 `src/components/DatabaseCatalog.astro`；`database/[...path].astro` 同时产出实体详情页（排除 `editorial-article`）与 `navigationCategories` 的 `path` 分类页；`database/music/index.astro` 按 `supportedLocales` 生成两张指向 `music/songs`、`music/albums` 的链接卡。

`DatabaseCatalog.astro` 服务端流程：列举实体并剔除 `editorial-article`；用四类艺人实体建 `peopleById`、用 `project` 实体建 `projectsById`（值为 `entry.data`）；`relatedProjectIds` 取 `registry.getRelations(id)`（出边与反向入边合并）中目标命中 `projectsById` 的边；调 `toDatabaseRecord` 后丢弃 `null`；把类型标签、集合文案、流派标签并入 `searchText` 再折叠一次；远程 `placehold.co` 图片视为缺失，改查 `DATABASE_ARTWORK_FALLBACKS[record.id]` 并用 `imageAttributes` 生成 192/480/960 三档属性；按集合序 `people`/`music`/`projects`/`lives`/`organizations`/`lore`/`isotopes`，再按 `presentation.sortOrder`（缺省 999）与标题 locale 比较排序；首屏渲染前 24 条；最后把 `{ records, facets, copy }` 序列化并转义尖括号，以内联 `application/json` 脚本（`data-database-record-data`）注入。

```text
registry.list(locale) -> toDatabaseRecord -> collectDatabaseFacets -> 内联 payload -> databaseBrowse.js 读 readDatabaseQuery -> filterDatabaseRecords -> 分批渲染并回写查询串
```

### toDatabaseRecord 规范化契约

`toDatabaseRecord(entity, locale = 'zh', { peopleById, projectsById, relatedProjectIds = [] })` 兼容 `entity.data` 与已解包对象；`collectionsByType` 找不到集合或 `entity.url` 为空时返回 `null`。

| 输出字段 | 来源与规则 |
|---|---|
| `id` / `title` / `summary` | `data.id`；标题取 `name` 或 `title` 再回退 `id`；摘要取 `summary`、`description`、`profileTagline` |
| `image` / `url` / `type` / `collection` | `presentation.image`；`entity.url` trim 后使用，不允许客户端拼接；`entityType` 与 `collectionsByType` 映射 |
| `artistIds` | 自身（属四类艺人类型）、`primaryArtist`、`performers[].entity`、`headliners`、`guestPerformers`、`credits[].entity` 去重后用 `peopleById` 过滤，自身且属艺人类型时豁免 |
| `projectIds` | 自身（`project`）、`belongToUniverse`、`relations[].target`、`relatedProjectIds` 去重后仅保留 `projectsById` 中类型为 `project` 的目标 |
| `artistNames` / `projectNames` | 逐 id 查表取 `name` 或 `title`，查不到回退为 id，自身回退为标题 |
| `genres` / `year` / `searchText` | `data.genres` 去重；`recordYear(data)`；下列字段以空格拼接后经 `foldCjkSearchText` 折叠 |

集合映射：`person`、`virtual-avatar`、`unit` 归 `people`；`software-voice` 归 `isotopes`；`work-track`、`work-release` 归 `music`；`project` 归 `projects`；`live-event` 归 `lives`；`organization` 归 `organizations`；`lore-concept` 归 `lore`；`editorial-article` 不在表中，天然被排除。`DATABASE_COLLECTIONS` 即对应的冻结白名单。

`recordYear` 依次取 `releaseDate`、`dateRange.start`、`lifecycle.startedAt`，都不可解析时取 `voiceEngines[].releaseDate` 中最早的年份；`dateYear` 只接受四位数字开头、可选月日。`searchText` 覆盖 id、标题与罗马字标题、摘要、别名、标签、实体类型、集合、年份、候选艺人 id 与名称及别名、项目名称与 id 及标题、流派与 `credits[].name`；`foldCjkSearchText` 先做 NFKC 与小写，再把日文异体字与繁体统一为简体，最后把片假名转平假名，检索侧用法见 `/zh/docs/repowiki/search-and-index-shards/`。

### 分面与客户端分页

`collectDatabaseFacets(records)` 的选项全部来自实际记录：`types` 与 `src/lib/entityContract.mjs` 的 `entityTypes` 取交集并保持契约顺序；`artists` 与 `projects` 是 id 到 label 的唯一映射（id 与名称并存时保留名称），按 label 再按 id 排序；`years` 为非空年份倒序，`hasUnknownYear` 表示存在无年份记录；`genres` 去重后字典序；`collections` 与 `DATABASE_COLLECTIONS` 取交集并保持其顺序。

`src/scripts/databaseBrowse.js` 的 `initDatabaseBrowse(scope = document)` 以 `data-database-ready` 幂等并在 `astro:page-load` 重跑，每批 24 条。初始状态取 `readDatabaseQuery(location.search, facets)`；集合与类型组合不存在时清空类型；控件回填表单值、切换 chip 的 `data-active`、集合链接 `aria-current`、根节点 `data-view` 与计数文案，并禁用当前集合下不存在的类型；每次变更整表重渲染并按需写回 URL；「更多」只追加新批次并把焦点移到首条新记录；表单 `reset` 阻止默认行为后重置状态但保留 `view`；`popstate` 触发恢复，查询串含 `section` 且命中分类树按钮时展开并滚动到位；图片加载失败只兜底一次，改用 `DATABASE_PLACEHOLDER_IMAGE`。

## 筛选状态：查询串与哈希两套协议

数据库门户把状态写进查询串，歌曲目录把状态写进 URL 哈希，两者语义不同不可混用。

### 数据库查询串协议

`src/lib/databaseBrowse.mjs` 的受控键为 `type`、`artist`、`year`、`genre`、`project`、`collection`，默认状态是 `q` 与各筛选键为空串、`view` 为 `grid`。`readDatabaseQuery(search, facets)` 先取 `q`，传入 `facets` 时构造白名单（`hasUnknownYear` 为真时年份追加 `unknown`），只有命中白名单的值才写入状态，`view` 仅接受 `list`；`writeDatabaseQuery(state, search)` 复用既有 `URLSearchParams`，对 `q` 与各筛选键「有则设置、无则删除」，`view` 为 `list` 才写入，其余参数（如 `section`、`from`）原样保留并返回 `URLSearchParams`；判定时查询串只折叠一次并按空格切 token。

判定语义独立且累加：每个 token 必须出现在 `searchText` 中；`type` 与 `collection` 要求全等；`artist` 与 `project` 要求 id 在对应数组中；`genre` 要求在 `genres` 中；`year` 为 `unknown` 只匹配无年份记录，其它非空值要求全等，空值表示任意年份。

### 歌曲哈希协议

`src/lib/catalogFilter.mjs` 的状态键为 `q`、`cat`、`year`、`album`、`sort`。

| 导出 | 说明 |
|---|---|
| `SORT_MODES`、`YEAR_ALL`、`YEAR_UNKNOWN`、`ALBUM_ALL` | 排序白名单 `default`/`date-desc`/`date-asc`/`title-asc`（非法值回退 `default`）；常量 `all`、`unknown`、`all` |
| `extractYearFromDate` / `collectFilterYears` | 前者只接受字符串并取前四位数字；后者返回倒序年份与 `hasUnknown` |
| `collectUniqueFilterValues` | 取字符串字段、trim、去重、字典序；`collectFilterAlbums` 与 `collectFilterTypes` 共用 |
| `normalizeCategorySelection(categories, selected)` | `categories` 非数组或为空返回空 `Set`；`selected` 空值表示全选；数组只保留白名单内 slug |
| `matchesSongFilter(song, state)` | 依次为 query 命中 `searchText`、`hideAll` 拒绝、非空分类集合判定、年份（`all` 跳过、`unknown` 要求无年份、具体值相等）、专辑精确匹配 |
| `createSongComparator(mode, locale)` | 日期升降序时缺日期方恒在后，都缺或相等时回退 `defaultIndex` 升序；`title-asc` 用 `localeCompare` 后同样回退；非数值 `defaultIndex` 取正无穷以免 `NaN` |
| `encodeFilterHash(state)` | `q` 去空白后非空才写；`cat` 逗号连接、空数组写 `none`；`year` 与 `album` 跳过 `all`；`sort` 须非 `default`；全空返回空串 |
| `decodeFilterHash(hash, options)` | 去前导 `#` 后由 `parseHashParams` 用 try/catch 兜底为空调参数；`cat=none` 解码为空数组，逗号项按 `options.categories` 过滤去重；`year=unknown` 仅在 `options.hasUnknown` 为真时生效，其余按 `options.years`；`album` 按 `options.albums` |
| `buildSongFilterState(input)` | 输出 `q`、`query`（经 `queryFold` 折叠）、`categories`、`selectedCategories`、`year`、`album`、`isAllCategories`、`hideAll`；全选时 `categories` 为空 `Set`（无约束）而 `selectedCategories` 保留全部 slug，显式空选择且存在可选分类时 `hideAll` 为真 |

### SongCatalogFilter 运行期流程

`src/components/SongCatalogFilter.astro` 把总数、计数模板、空结果与清除文案、分类 slug、年份、`hasUnknownYear`、专辑与三个常量序列化进 `data-filter-config`，面板初始化后才显示。运行期扫描 `[data-song-row]` 读 `searchText`、`title`、`category`、`releaseDate`、`year`、`album`、`defaultIndex` 与所属 `.catalog-category`，用 `decodeFilterHash` 还原状态；渲染时先 `buildSongFilterState`（`queryFold` 传 `foldCjkSearchText`），逐行切换 `hidden` 与 `data-filtered-out`，按分区重排 DOM 并隐藏零命中分区，最后写回哈希（已选分类数等于总数时 `cat` 归一为 `null`）；关键词输入 150ms 防抖。该组件与 `src/lib/musicCatalog.mjs` 目前无页面导入。

## 曲目录与首页歌单

### 曲目分类与聚合

`src/lib/musicCatalog.mjs` 的 `songCategoryDefinitions` 定义六个分类：`originals`（10）、`covers`（20）、`genealogy`（30）、`suites`（40）、`collaborations`（50）、`projects`（60），各含 `order`、三语 `label` 与英文 `subtitle`；`categoryAliases` 把 `original`、`cover`、`genealogy_songs`、`genealogy-songs`、`suite`、`collaboration`、`project`、`project-songs` 归一到标准键。

| 函数 | 行为 |
|---|---|
| `canonicalCategorySlug` / `humanizeCategorySlug` | 前者别名表查不到时原样返回；后者按 `-` 与 `_` 拆分后首字母大写并以空格拼接 |
| `parseSongCatalogPath(entryId, artistId)` | 去掉末尾 locale 段得 `songPath`；优先按 `artist/category/song` 取第二段，其次按 `artist-category/song` 去掉 `artistId-` 前缀，再次取最后一段目录，落空为 `uncategorized`；返回 `artistSlug`、归一 `categorySlug`、`songSlug`（缺省 `unknown`）、`songPath` |
| `getSongCategoryMeta(categorySlug, locale, entryData)` | `title` 取定义 `label`、条目 `categoryTitle`、人类可读 slug 依次回退；`subtitle` 取定义值、条目 `categorySubtitle`、slug 大写化；`order` 取条目 `categoryOrder`、定义 `order`、正无穷 |
| `assertUniqueSongDocuments(entries)` | 同一 `data.code` 出现在两个不同路径时抛错，提示保留一份文档并把其余作者写进 `artistIds` |
| `toArtistSlug` / `toArtistAnchor` / `getSongArtistIds` / `findArtistEntry` | slug 经 NFKC、小写、非字母数字压成 `-` 并去首尾，空结果为 `unknown`；锚点加 `artist-` 前缀；作者 id 优先 `artistIds`，否则 `artistId` 或 `toArtistSlug(artist)`；作者条目按 `translationKey` 或路径末段匹配 |
| `groupSongsByCategory` / `groupMusicByArtist` | 前者组内 `order` 取最小值，外层按 `order` 与标题 locale 比较，组内按 `itemOrder`（空值取正无穷）、`releaseDate`、标题排序；后者按作者 slug 建组（`artist`/`slug`/`id`/`artistEntry`/`artistPath`/`cover`/`romanizedName`/`theme`/`order`/`itemOrder`），按 `order`、`itemOrder`、`artist`（`numeric`）排序 |
| `buildArtistSongCatalog` / `buildArtistAlbumCatalog` | 前者先校验重复 code 再挂 `categories`；后者按专辑路径首段分组，组内按 `categoryOrder`、`itemOrder`、`releaseDate` 倒序、标题排序，封面缺失回退组内首个带图片的专辑 |

### 首页歌单与随机采样

| 路径 | 入口 | 说明 |
|---|---|---|
| 服务端首屏 | `src/pages/[locale]/index.astro` 调 `buildEntityMusicCatalog(registry, locale)`（`src/lib/entityViews.mjs`） | 按 `work-track` 与 `work-release` 过滤注册表；副标题为关联艺人名以 ` / ` 拼接，图片取 `presentation.image` 或首个关联艺人封面，首行信息取时长或发布日期，次行仅在有时长时给发布日期 |
| 客户端刷新 | `src/pages/[locale]/home-catalog.json.ts`（预渲染） | 同一构建结果经 `thumbnailCatalog(catalog, 48)` 改写：补 960 宽背景图与 `image`、`imageSrcset`、`imageSizes`；locale 非法时回退默认语言；带 `max-age=300, s-maxage=3600` 缓存头 |

`src/lib/homeMusicCatalog.mjs` 的 `buildHomeMusicCatalog(songEntries, albumEntries, artistEntries, locale)` 是基于内容集合的另一实现（`buildArtistCoverMap` 只收录带图片的作者条目），目前仅 `tests/home-music-randomization.test.mjs` 引用。

`sampleRandom(items, count, random = Math.random)` 是两处共用的无放回抽样：采样量夹到 0 与数组长度之间，复制池数组后做部分 Fisher-Yates 洗牌并返回前缀切片。`src/scripts/homeMusicRandomizer.js` 以 URL 为键缓存 fetch Promise（`Accept: application/json`，非 2xx 抛错），要求列表同时具备 `data-home-music-url`、`data-home-music-kind` 与同级模板，取 `catalog[kind]` 抽样 5 条，空数组或异常都保留服务端骨架行；`initializeHomeMusicRandomizer()` 在文档加载中挂 `DOMContentLoaded`，否则立即执行，并在 `pageshow` 的 `persisted` 场景重跑。

## catalog-index.json 与相邻预渲染数据端点

`src/pages/[locale]/catalog-index.json.ts` 输出的是完整实体与关系，而非精简目录索引：`version` 固定为 2，`locale` 为路由参数，`entities` 是每项展开实体数据并追加 `path`（即 `entry.url`），`relations` 是逐实体调 `registry.getOutgoingRelations` 后的扁平合并。静态路径取 `entityLocales`（五种语言），响应头只设 JSON 内容类型，没有缓存头。

`src/lib/catalogIndex.mjs` 是另一套本地化精简索引：`toSongIndexRecord`、`toAlbumIndexRecord`、`toArtistIndexRecord` 产出 `collection` 为 `songs`/`albums`/`artists` 的记录，共用 `key`（`translationKey` 或内容路径）、`path`（`/{locale}/{集合}/{contentPath}`）与 `contentPath`，空串降级为 `null`，再各附自身字段；但它无路由或页面导入，仅 `tests/catalogIndex.test.mjs` 覆盖，`buildCatalogIndex` 缺 `locale` 抛错。

相邻端点：`home-catalog.json.ts`（首页歌单）、`labs-catalog.json.ts`（`buildEntityLabsCatalog` 产出的实验区节点目录，图片改写为 192 宽缩略图）、`editor-catalog.json.ts`（编辑器元数据候选，含 `kind`/`id`/`entityType`/`typeLabel`/`title`/`summary`/`image`/`romanized`/`aliases`/`path`/`sourceLocale`/`url`，旧版条目 `url` 为 `null`）、`chronicle/catalog.json.ts`（`schemaVersion: 1`，含 `id`/`date`/`text`/`publicationVersion`/`tracks`/`eventTypes`/`importance`/`year`/`editable`）、`chronicle/manifest.json.ts`（带 `publicationVersion` 的事件 id 到版本号映射，用于投稿冲突检测）。它们共享同一份注册表或编年史快照，预渲染意味着内容变更后必须重新完整构建；边缘函数侧约定见 `/zh/docs/repowiki/edge-functions-and-apis/`。

## 编年史数据模型与时间轴

### 数据源与事件字段

`src/data/chronicle` 按年份存放事件文件（当前 2018 至 2026），`src/data/taxonomy/eras.yml` 定义四个纪元（最后一个结束于 `2099-12-31`），`src/data/taxonomy/tracks.yml` 定义四条叙事轨道（`music-live`、`project-verse`、`isotope-synth`、`organization-biz`），页面再追加 `site-updates` 作为第五条，`src/data/taxonomy/event-types.yml` 定义八种事件类型。事件字段：`id` 全局唯一并用作 URL 哈希与筛选键（`site-` 前缀保留给公告派生事件）；`date.start` 必需（`YYYY-MM-DD`）、`date.end` 可选、`date.precision` 描述精度；`text.zh.title` 与 `text.zh.summary` 可扩展其它语言；`tracks` 与 `eventTypes` 为标签数组；`importance` 取 `regular` 或 `milestone`（后者在时间轴上被标记）；`related`、`articles`、`sources` 存实体 id、文章 id 与来源条目；另有 `importedCategory`、`eraOverride`（强制指定纪元）与 `publicationVersion`（投稿冲突检测）。

`src/lib/featureData.mjs` 的 `loadFeatureData()` 递归扫描编年史目录的 YAML，扁平化 `events` 并补上纪元归属，再按起始日期、次按 id 排序；图库目录缺失时静默跳过，生产环境缓存整份结果，返回 `events`、`gallery`、`eras` 与按实体 id 反查事件的 `footprints`。`src/pages/[locale]/chronicle/index.astro` 在此之上把非草稿公告转成 `site-` 前缀的站点事件（日期把点号替换为连字符、轨道固定 `site-updates`、重要度为 `standard`、链接指向公告锚点），为编年史事件补原文语言、待翻译标记与关联链接，最后把事件、纪元、轨道及文案与 locale 序列化进 `data-timeline-data`（转义尖括号）。

### 几何、聚类与缩放调度

| 导出 | 行为 |
|---|---|
| `DAY` | 一天的毫秒数 |
| `dateBounds(value)` | 按连字符拆分年月日，缺日按当月 1 日、缺月按当年 1 月 1 日；返回左闭右开区间，精度不足时终点覆盖整月或整年 |
| `eventBounds(event)` | 起点取起始日期区间起点，终点取结束日期（缺省为起始日期）区间末端 |
| `eventEra(event, eras)` | `eraOverride` 优先，否则取事件起点落在纪元区间内的首个纪元 |
| `timelineBounds(events, eras)` | 起点取最早事件与首个纪元起点的较小者，终点取最晚事件末端与「起点加一天」的较大者，再向整年对齐 |
| `clusterEvents(events, start, end, width, cell = 148)` | 把事件起点映射到像素坐标后按 `cell` 分箱，同箱聚为一簇并返回带 `x` 与事件数组的簇列表 |

聚类只在屏幕空间进行，从不修改事实时间或时长。`createChronicleZoomScheduler` 接收 `render`、`commit` 与可注入的帧与定时器函数及延时（默认 300 毫秒），返回 `schedule`、`finish`、`cancel`、`hasPending`：`schedule(anchor)` 记录锚点并在无待执行帧时请求一帧动画，同时重置定时器，延时后提交；`finish()` 清除定时器并立即提交；`cancel()` 清理定时器与待执行帧。

### 渲染与交互主控

`src/lib/chronicleTimeline.ts` 的 `initTimeline()` 要点：

1. 解析 `[data-timeline-data]` 并用 `timelineBounds` 求全局区间，缓存视口 `[data-time-scroll]`、画布 `[data-time-canvas]`、滑块 `[data-time-zoom]`、表单与刻度尺 `[data-ruler]`；最大缩放 160 倍，滑块值经指数映射换算，反向夹取到 1 至 160。
2. `draw()` 把画布宽度设为视口宽度（至少 1）乘倍率，刻度步长按每月像素密度取 1、3 或 12 个月；逐条 `[data-lane]` 计算可见事件，`site-updates` 轨道在倍率不低于 16 时不聚类。每个簇渲染为按钮：`kind` 取 `cluster`、`uncertain`（精度非 `day`）、`period`（有结束日期）或 `point`，`data-event-ids` 存空格分隔 id，含 `milestone` 时置标记；跨度块宽取跨度与 32 的较大者，小于 72 时置紧凑标记；按行尾数组分配行（每行偏移 12 加行号乘 68），泳道高度取 104 与「24 加行数乘 68」的较大者，未启用轨道为 36。
3. `preview` 在悬浮或聚焦时临时替换详情并保留原节点；`select` 重建详情（时间、纪元与轨道标签、标题、待翻译提示、摘要、链接、来源折叠块、上下条、修订链接）并按 12 条分批填充事件列表；`apply` 读取表单筛选（轨道勾选与 scope 决定可见性、关键词对标题与摘要做小写包含、关联实体、事件类型、起始日期前缀匹配年份），按事件起点与 id 排序后更新计数与空结果，指定年份时适配到该年全年；列表视图按当前纪元过滤排序、倒序时反转、每次 12 条并提供「更多」与「收起」。
4. 缩放滑块 `input` 计算锚点交给调度器，`change`、`pointerup` 与 `pagehide` 触发落盘，提交动作删除 URL 中的 `era`；指针交互覆盖刻度尺拖拽定位播放头、握把拖拽并在贴近视口边缘时自动平移、视口空白处拖拽平移、双指捏合缩放、概览条 `[data-window-marker]` 拖拽与键盘步进；`popstate` 与 `hashchange` 触发 `restore()`，`ResizeObserver` 在宽度变化时重绘并恢复滚动位置。

查询串承载 `q`、`entity`、`type`、`year`、`tracks`、`view`、`order`、`era`、`scope`，哈希承载选中事件 id，全部通过 `history.replaceState` 写入；站点 scope 只显示 `site-updates` 轨道并用站点事件区间前后各扩 14 天适配视图。`src/lib/chronicleSourceRows.mjs` 只导出 `removeChronicleSourceRow(form, row)`：只剩一行来源时保留该行但清空输入值，否则移除该行。

```text
YAML 事件与纪元 -> loadFeatureData 补纪元并排序 -> index.astro 注入 data-timeline-data -> initTimeline 调 timelineBounds 与 clusterEvents -> draw 绘制刻度与泳道 -> zoomScheduler 合并渲染与 URL 落盘
```

## 模块职责对照表

| 模块 / 路径 | 核心职责 | 关键导出或依赖 |
|---|---|---|
| `classification-map.json`、`navigation-categories.json` | 审批树、文章映射与导航分类定义 | 节点与分类字段定义见「静态来源与规则缝合」 |
| `classificationRules.mjs`、`entityNavigation.mjs` | 缝合审批树与导航分类、判定归属、取标签与分类实体 | `inNavigationCategory`、`primaryNavigationCategory`、`memberNavigationGroup`、`categoryLabel`、`categoryEntities` |
| `classificationTree.mjs`、`Classification*.astro` | 树构建、组合分支注入、条目汇总与目录渲染 | `buildClassificationTree`、`classificationEntries`、`classificationCopy`；依赖 `entityRegistry.mjs`、`imageAssets.mjs` |
| `databaseBrowse.mjs` | 记录规范化、分面推导、过滤与查询串读写 | `DATABASE_COLLECTIONS`、`toDatabaseRecord`、`collectDatabaseFacets`、`readDatabaseQuery`、`writeDatabaseQuery` |
| `DatabaseCatalog.astro`、`scripts/databaseBrowse.js` | 门户装配与内联 payload；客户端过滤、分页、URL 同步与图片兜底 | 依赖 `entityRegistry.mjs`、`databaseArtwork.mjs`；每批 24 条 |
| `catalogFilter.mjs`、`SongCatalogFilter.astro` | 歌曲筛选状态、比较器、哈希编解码与筛选面板 | `buildSongFilterState`、`matchesSongFilter`、`createSongComparator`、`encodeFilterHash`、`decodeFilterHash`；组件无页面引用 |
| `musicCatalog.mjs` | 分类元数据、路径解析、重复 code 校验与聚合 | `parseSongCatalogPath`、`getSongCategoryMeta`、`groupSongsByCategory`、`groupMusicByArtist`；仅测试引用 |
| `homeMusicCatalog.mjs`、`entityViews.mjs`、`homeMusicRandomizer.js` | 集合版与注册表版音乐卡片构建、首页歌单客户端替换 | `buildHomeMusicCatalog`、`buildEntityMusicCatalog`、`sampleRandom` |
| `[locale]/catalog-index.json.ts`、`catalogIndex.mjs` | 实体与出边关系的预渲染索引；歌曲、专辑、艺人精简索引 | 输出 `version`/`locale`/`entities`/`relations`；`buildCatalogIndex`、`summarizeCatalogIndex` 仅测试引用 |
| `src/data/chronicle`、`src/data/taxonomy`、`featureData.mjs` | 事件、纪元、轨道与事件类型数据及其归并、纪元补全与缓存 | `loadFeatureData`、`loadTaxonomy`；返回 `events`/`gallery`/`eras`/`footprints` |
| `chronicleTimeline.mjs`、`chronicleZoomScheduler.mjs` | 时间几何、纪元归属、屏幕空间聚类与缩放落盘合并 | `dateBounds`、`eventBounds`、`eventEra`、`timelineBounds`、`clusterEvents`、`createChronicleZoomScheduler` |
| `chronicleTimeline.ts`、`chronicleSourceRows.mjs`、`[locale]/chronicle/index.astro` | 时间轴渲染、筛选、缩放、列表视图与 URL 同步；来源行删除保底；数据注入 | `initTimeline`、`removeChronicleSourceRow`、`data-timeline-data` |

## 故障排查

| 现象 | 可能原因 | 定位方式 |
|---|---|---|
| 实体在注册表里却不出现在门户 | 类型未在集合映射中声明，或属于 `editorial-article` | 核对 `entityType` 与映射表，确认 `entity.url` 非空 |
| 艺人或项目显示为 id | 查找表缺少目标，或关系目标不是 `project` | 补齐实体，或显式声明关系、宇宙归属与关联项目 |
| 分享链接丢失 `section` 等参数 | 业务代码直接替换 `location.search` | 必须经 `writeDatabaseQuery` 写回 |
| 歌曲筛选状态看似失效 | 状态在哈希中而后端按不含哈希的 URL 缓存 | 核对哈希片段中的 `cat`、`year`、`album`、`sort` |
| 分类全部取消后列表为空 | 显式空选择触发 `hideAll` | 区分空值（全选）与空数组（显式空集） |
| 时间轴事件严重重叠 | 缩放过低、精度为周期或不确定、分箱宽度被改 | 提高缩放；站点更新轨道需倍率不低于 16 才逐事件绘制 |
| 新增事件未生效 | 文件未进编年史目录、日期格式错误或 id 重复 | 起始日期用 `YYYY-MM-DD`，id 全局唯一，重新构建后检查注入的数据节点 |
