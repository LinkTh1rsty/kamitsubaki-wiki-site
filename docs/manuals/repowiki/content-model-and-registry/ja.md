---
book: repowiki
chapter: content-model-and-registry
locale: ja
order: 2
title: "コンテンツモデル・スキーマ・実体レジストリ"
summary: "サイトのコンテンツ層を分解する：`src/content` のディレクトリ規約と `contentLayout.mjs` による配置推論、`entityContract.mjs` の実体契約、`entitySchema.mjs` のスキーマ v2 厳格検証、サイト設定と分類マップという 2 つのルートデータ、そして `entityRegistry.mjs` がディスク上の Markdown を集約して静的ルートを駆動する実体レジストリを構築する仕組み。"
---

> 本章はコンテンツ層を分解する：ディレクトリ規約は `src/lib/contentLayout.mjs` が一元的に推論し、フィールドの妥当性は `src/lib/entitySchema.mjs` がビルド時に強制し、実体のアイデンティティと関係の意味は `src/lib/entityContract.mjs` が統一的に宣言し、`src/lib/entityRegistry.mjs` がディスク上の Markdown を集約して静的ルートと関係グラフを駆動するレジストリを構築する。核心原則は「**ID が実体を記述し、パスは表現手段にすぎない**」。

## コンテンツディレクトリ規約とレイアウト規則

### コレクションとディレクトリ分岐

コレクションは `src/content.config.ts` で `defineCollection` により登録される。9 つの実体コレクション（`people`、`units`、`isotopes`、`songs`、`releases`、`projects`、`lives`、`organizations`、`lore`）は `metadataOnlyGlob` と同一の `createEntitySchema(z)` を共有し、pattern は `**/{zh,zh-tw,zh-hk,ja,en}.md`；`logs`、`announcements`（`retainBody: false`）、`editGuide`（非再帰）はそれぞれ専用のオブジェクトスキーマを使い、`site` は `glob` で `src/content/site/*.json` を読み込む。コレクション内部では分類階層を展開し、最上位には `entityCollections` が宣言したコレクション名だけを残す：

| コレクション | 分岐 |
| --- | --- |
| people | `solo` / `creators` / `staff` / `characters` / `unlisted` 各 `{id}`；`groups/{unit}/members/{id}` |
| songs | `{performer-or-collaborations}/{id}` |
| releases | `studio-albums` / `eps` / `singles` / `soundtracks` / `live-recordings` / `other-releases` |
| projects | `city-project/...`、`girls-revolution`、`isotope-project`、`unknown-projects`、`unlisted` |
| lives | `flagship-lives` / `community-events` / `exhibitions` |
| organizations | `parent-companies` / `creative-studios` / `creative-network` / `record-network` |
| lore | `universe` / `glossary/{existence-forms,relationship-terms,system-terms,geography}` / `characters` |
| units / isotopes | `{id}` |
| articles | `{articleCategory}/{id}`（レイアウト上の分岐名であり、ディスク上にこのディレクトリは存在しない） |

`zh.md`、`ja.md`、`en.md` が原語ファイルであり、`zh-tw.md`、`zh-hk.md` は `pnpm i18n:generate` が `zh` から生成するので手書きしてはならない。両者が同じ分岐になるのは、`entityFolder(data)` の出力に locale が含まれないためである。

### metadataOnlyGlob：frontmatter だけを残す

`src/lib/metadataOnlyGlob.mjs` は Astro 組み込みの `glob` をラップする：

1. `generateId` は `schemaVersion === 2` のとき id と locale でドキュメント ID を組み立て、それ以外は `.md` を除いた相対パスにフォールバックする。
2. `retainBody: false` を固定し、本文は data store に入らず、記事ページは必要に応じてソースファイルを読む。
3. `compactStore` は `store.set` を書き換える：`withoutRenderedContent(entry)` は `id`、`data`、`filePath`、`digest`、`assetImports` だけを残し、`data` に `convertChineseContentValue` を適用する。
4. `.md` entry type の `getRenderFunction` を削除し、ロード後に `filePath` が既に存在しない（`ENOENT`）エントリを削除し、キャッシュ内で `body`、`rendered`、`deferredRender` をまだ持つエントリをコンパクト形式に書き換える。

### collectionByType と entityFolder

`src/lib/contentLayout.mjs` は `collectionByType`、`entityFolder(data)`、`entitySourcePath(data)`、`songFolderArtist(data)` をエクスポートする。型マッピング：`person` と `virtual-avatar` → people、`unit` → units、`software-voice` → isotopes、`work-track` → songs、`work-release` → releases、`project` → projects、`organization` → organizations、`live-event` → lives、`lore-concept` → lore、`editorial-article` → articles。`entityFolder(data)` は順に安全 ID 検証（失敗時は `Invalid entity ID` を送出）、`collectionByType` の照会（不一致時は `Invalid entity type` を送出）、分岐選択、連結を行う。

| コレクション | 分岐判定 | フォールバック |
| --- | --- | --- |
| people | `classification.primary` または `group` がある場合は `memberNavigationGroup` と `primaryNavigationCategory` を使い、グループに当たれば `groups/{group}/members`、そうでなければ分類 id を使う；classification がない場合は `solo.ids`、`member`、`creators.ids`、`staff.ids`、`lore.characters.ids` を順に比較する | `unlisted` |
| songs | `songFolderArtist(data)` | `unassigned` |
| releases | `music.children.releases.children` の中で `releaseType` が同じノード id を探す | `other-releases` |
| articles | `articleCategory` が安全正規表現を通ればそのまま使う | `unclassified` |
| projects / lives / organizations / lore | `branchFor(data.id, 対応するツリーノード.children)` | `unlisted` |

`branchFor` はトップダウンの DFS である：まず `children` を再帰し、当たればその子分岐を返す；そうでなければノードの `ids` または `overviewIds` がその id を含むかを判定し、外れれば `undefined` を返す。`songFolderArtist(data)` は role が `lead-vocal`、`main-vocal`、`primary` の performer（なければ全部）を取り、重複を除いてソートし、1 個ならその id、1 個より多ければ `collaborations`、0 個なら `unassigned` を返す。`entitySourcePath(data)` は locale が 5 言語ホワイトリストに属することを検証し（そうでなければ `Invalid content locale` を送出）、`src/content/` + ディレクトリ + `/{locale}.md` を組み立てる。

## 実体契約と関係モデル

`src/lib/entityContract.mjs` は内部依存を持たずブラウザ側でもインポートできる。`entityTypes`（11 種）、`entityCollections`（9 つのコレクション名。スキャンホワイトリストであり同時にディレクトリ命名規約でもある）、`authorableRelations`、`stableIdPattern`（すべて小文字の英数字とセグメントハイフン。先頭と末尾は英数字でなければならない）をエクスポートする。`editorial-article` は `entityCollections` に含まれず、`src/data/article-legacy.json` と分類マップの `articles` インデックス経由でサイトに入る；`src/lib/entityModel.mjs` はこの 4 つをそのまま再エクスポートする。

### authorableRelations の双方向ペア

| 順方向 | 逆方向 |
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

`entityEdges` は外向きの辺のみを展開し、`getRelations` が入辺を合成する際には `authorableRelations[e.type]` で順方向の関係名に書き換えて `inverse: true` を付与する。片方向のキーしかないと逆引きは元の type に退行するため、関係はペアで宣言しなければならない。`stableIdPattern` はプラットフォームや CDN をまたぐ大文字小文字の曖昧さを避けるために小文字を強制し、スキーマの `id`、`relations[].target`、`classification` および監査スクリプトで再利用される。

### entityEdges：フィールドから辺へのマッピング

関係は明示的な辺テーブルに置かれず、`src/lib/entityModel.mjs` の `entityEdges(data)` がフィールドから動的に抽出する：

| データフィールド | 辺の型 | 付加情報 |
| --- | --- | --- |
| `relations[]` | `type` の元値 | `startDate`、`endDate` |
| `performers[]` | `performed-by` | `role` |
| `credits[]` | `credited-to` | `role` |
| `affiliations[]` | `affiliated-with` | オブジェクト全体 |
| `tracks[]` | `includes-track` | `disc`、`number` |
| `setlist[]` | `performed-track` | `number` |
| `headliners[]` / `guestPerformers[]` | `headlined-by` / `guest-performer` | — |
| `relatedEntities[]` | `discusses` | — |
| `primaryArtist` / `label` / `parentOrg` / `organizer` / `belongToUniverse` | フィールド名そのもの | — |

内部の `add(target, type, extra)` は target が空のとき黙ってスキップするため、リンク切れは監査スクリプトが各辺について `resolveEntity(edge.target)` を呼んで空を判定することでのみ露出する。

## スキーマ v2 のフィールド検証規則

### ファクトリ構造

`createEntitySchema(z)` は 4 ステップで組み立てる：内部型（`id`、`text`、`date`、`url`、`roles`、`lifecycle`、`relations`、`affiliations`、`track`）を定義する；`base` で共通フィールドを集約する；`entity(type, fields)` で `entityType` リテラルと固有フィールドをマージし `.strict()` を付ける（未宣言フィールドは一切拒否）；`z.discriminatedUnion('entityType', 11 分岐)` で組み合わせたうえで `superRefine` を付ける。判別可能なユニオンは `entityType` で一度に分岐を選び、`superRefine` は `addIssue` で問題を累積して解析を中断せず、すべてを `error.issues` に集約する。

### 共通フィールド検証表

| フィールド | 型 | 検証制約 |
| --- | --- | --- |
| `schemaVersion` | リテラル | `2` でなければならず、そうでなければレジストリにスキップされる |
| `id` | string | すべて小文字の英数字とセグメントハイフン |
| `locale` | enum | `zh` / `ja` / `en` / `zh-tw` / `zh-hk` |
| `name` / `title` | string(min 1) | 少なくとも一方が存在すること。なければ `An entity requires a name or title` |
| `romanizedName` / `ruby` / `summary` / `tags` / `aliases` | string / string[] | 任意；`aliases` は `legacyRoutes` に入る |
| `relations` | 配列 | `type` は `authorableRelations` のキーから取り、`target` は id、開始と終了は date |
| `sources` | 厳密オブジェクト配列 | `title` 必須、`url` は url、`publishedAt` は date |
| `presentation` | object | `image` は url；`theme.accentColor` 必須；`morphing` の `group` と `slot` 必須 |
| `officialLinks` / `seo` | 配列 / object | `officialLinks[].url` 必須；`seo` は `titleOverride`、`description`、`image`、`keywords`、`noindex` を含む（`image` は url 検証を行わない） |
| `license` | object | `code` ∈ `CC-BY-NC-SA-4.0` / `CC-BY-NC-SA-3.0-CN` / `rights-reserved` / `authorized-use` |
| `contentStatus` | enum | `stub` / `published`；省略は非 stub と同じ扱い |
| `classification` | 厳密オブジェクト | `primary`、`additional[]`、`group` はいずれも id |

基本バリデータ：`date` は `YYYY`、`YYYY-MM`、`YYYY-MM-DD` の 3 精度のみを受け付ける；`url` は `http` / `https` の絶対アドレスまたは単一スラッシュで始まるサイト内パスを受け付ける；`roles` は 13 項目の enum（`virtual-singer`、`singer-songwriter`、`vocalist`、`composer`、`lyricist`、`arranger`、`producer`、`illustrator`、`visual-director`、`scenario-writer`、`virtual-group`、`software-voice`、`mixer`）で、`src/data/taxonomy/roles.yml` と一致する。複合構造：`lifecycle` は `activity` ∈ `active` / `hiatus` / `ended` / `unknown` を要求し、任意で `archive`（`mode` ∈ `none` / `permanent`）を持つ；`affiliations` の各項目は `organization` と `current` を要求する；`track` は `songId`、`title`、`disc`、`number`、`artist`、`duration`、`legacySongId` を含む；`researchImport` は `source`、`sha256`、`importedAt` がすべて必須。

### 実体型ごとの固有フィールド

- `person` / `virtual-avatar` / `unit`：`name`、`romanizedName`、`roles`（≥1）、`lifecycle` が必須、`affiliations` が任意；三者は同じフィールドオブジェクトを共有し、違いは判別リテラルとナビゲーション上の分類だけである。
- `software-voice`：`name`、`romanizedName`、`voiceEngines`、`relations` が必須、`commercialLicense`、`roles`、`lifecycle` が任意；`relations` を必須にすることで `superRefine` が直接 `.some()` を呼べる。
- `work-track`：`title`、`romanizedTitle`、`performers`、`credits` が必須、`releaseDate`、`duration`、`genres`、`media`、`lyricsSources` が任意；`duration` は `m:ss` 形式で、`credits` は `role` に加えて `entity` と `name` の少なくとも一方を必要とし、なければ `Credit requires entity or name` を報告する。
- `work-release`：`title`、`releaseType`、`tracks` が必須、`releaseDate`、`primaryArtist`、`label`、`catalogNumber`、`editions` が任意；`releaseType` ∈ `album` / `ep` / `single` / `soundtrack` / `live-album`。
- `project`：すべて任意。`status`（`active` / `completed` / `frozen`）、`subProjects`、`releaseDate` を含む。
- `organization`：`orgType`（`parent-company` / `creative-studio` / `creative-network` / `record-label` / `platform`）が必須、`parentOrg` が任意。
- `live-event`：`eventType`（`oneman-live` / `joint-live` / `xr-sinka-live` / `exhibition` / `event`）と `headliners` が必須、`dateRange`（`start` 必須）、`venue`、`guestPerformers`、`organizer`、`setlist` が任意。
- `lore-concept`：`loreCategory`（`glossary-term` / `fictional-resident` / `geography` / `concept`）が必須、`belongToUniverse` が任意。
- `editorial-article`：`title`、`articleCategory`（`business` / `art-philosophy` / `profile` / `infrastructure` / `archival`）が必須、`author`、`publishDate`、`relatedEntities` が任意。

### superRefine のクロスフィールド規則

| 規則 | 発火条件 | message |
| --- | --- | --- |
| 公開状態の必須項目 | `contentStatus !== 'stub'`（省略を含む）のとき、型に応じて `releaseDate` / `status` / `dateRange` / `author` と `publishDate` を検査する | `Required for published entries` |
| 主分類の妥当性 | `classification.primary` は `navigationCategories` に当たり、かつ `types` が現在の `entityType` を含むこと；唯一の緩和は `groups` であって `group` が存在し型が `person` / `virtual-avatar` の場合 | `Unknown or incompatible primary category` |
| 追加分類のホワイトリスト | `additional` の各項目は `classificationNodeIds` に属するか、`group-` プレフィックス + 安全 ID で現れること | `Unknown classification node: <id>` |
| グループの意味 | `group` がある場合、型は `person` / `virtual-avatar` でなければならず、`primary` は省略か `groups` と等しいこと | `A member folder requires a person/avatar and groups primary category` |
| グループにはメンバー関係が必要 | `relations` に `member-of` があり、その `target` がそのグループと等しい項目が存在すること | `Primary group requires an explicit member-of relation` |
| 名称のフォールバック | `name` と `title` の両方が欠落 | `An entity requires a name or title` |
| 音声ソース必須 | `software-voice` の `relations` に `based-on-voice` があること | `Voice source required` |

issue path は順に `[key]`、`['classification','primary']`、`['classification','additional']`、`['classification','group']`（後ろ 2 つ）、`['name']`、`['relations']`。`classificationNodeIds` は静的分類ツリー由来で、実行時に注入される `group-{unitId}` 分岐を含まないため、`additional` は `group-` プレフィックスも別途受け付ける必要がある。

## サイト設定と分類マップ

### site コレクション

`src/content/site/{locale}.json` は言語ごとに 1 つで、最上位は `locale`、`defaultLocale`、`translationKey`、`supportedLocales`（`code`、`label`、`shortLabel`）、`navItems`（`label` と `/` で始まる `href`）、`hero`、`sections`（`about` / `database` / `log` / `songs` / `albums`）、`footer`（`tagline`、`links`、`disclaimer`、`copyright` と入れ子の `license`。`deedHref` は `http` で始まる必要がある）、任意の `socialContact` / `liveEvents`（`weekdays` の長さは 7 固定）/ `aiChat`（`thinkingPhrases` と `quickPrompts` は 1 項目以上）。サイト層の URL バリデータは単一スラッシュで始まるサイト内パス、または `new URL()` で解析できプロトコルが `http` / `https` の絶対アドレスを受け付ける；`site` は `seo` を宣言しておらず、`entitySchema` の `titleOverride` とは別スキーマである。`announcements` の `pinned` と `draft` は既定で `false`、`autoOpen` は既定で `true`；`editGuide.translationKey` はリテラル `edit-guide` で、`tasks` は 4 項目固定、`lessons` は 6 項目固定；`logs` と `announcements` が共有する `contentLicense` は `code` が `CC-BY-NC-SA-3.0-CN` のとき `attribution`、`sourceTitle`、`sourceUrl`、`modifications` をすべて必須とする。

### classification-map.json

`src/data/classification-map.json` はサイト全体で唯一認められる分類の権威データソースで、最上位は `source`、`tree`、`articles`（id、タイトル、分類の三つ組）。ノードの任意フィールド：`id`（すべて小文字の安全セグメントで、完全一致とルート生成に使う）、`labels`（3 言語）、`code`、`category`（ナビゲーション分類 id へのマッピング）、`ids`（直接所属する実体）、`overviewIds`（総覧実体。メンバーをまとめ条目に寄せるために使う）、`children`、`releaseType`、`eventTypes`。

| 最上位 id | code | category | 子ノード |
| --- | --- | --- | --- |
| `people` | 1.1 | — | `solo`（12 個の id）、`groups`、`creators`、`staff` |
| `isotopes` | 1.2 | `isotopes` | — |
| `music` | 1.3 | — | `songs`、`releases`（5 つの `releaseType` 子ノード） |
| `projects` | 1.4 | `projects` | `city-project`、`girls-revolution`、`isotope-project`、`unknown-projects` |
| `lives` | 1.5 | `lives` | `flagship-lives`、`community-events`、`exhibitions` |
| `organizations` | 1.6 | `organizations` | `parent-companies`、`creative-studios`、`creative-network`、`record-network` |
| `lore` | 1.7 | `lore` | `universe`、`glossary`（4 サブカテゴリ）、`characters` |

2 つの橋渡し：`releases` の 5 つの子ノードは `releaseType` で `work-release.releaseType` と接続する（`album`→`studio-albums`、`ep`→`eps`、`single`→`singles`、`soundtrack`→`soundtracks`、`live-album`→`live-recordings`）；`lives` の子ノードは `eventTypes` で `live-event.eventType` と接続する。`groups` 配下の分岐は `group-{unitId}` の形で、`overviewIds` がまとめ総覧を指し、`ids` がメンバーを列挙する。

### navigation-categories.json と classificationRules

11 個の一次ナビゲーションカテゴリがあり、フィールドは `id`、`path`、`labels`、`types`、任意の `roles` と `discover`：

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

`src/lib/classificationRules.mjs` は 2 つの JSON を実行時ルールに合成する：

1. `navigationCategories` はナビゲーション分類の浅いコピーに `featured` を注入したもので、フラット化した分類ツリーの中で `category` がその分類 id と等しいノードを探し、当たればその `ids` を、そうでなければその `children` の `overviewIds` をフラット展開して取る；したがって `solo.featured` は 12 個のアーティスト id になる。
2. `memberNavigationGroup(data)`：`classification.group` があればそれを直接返す；そうでなければ `primary` が存在して `groups` でない場合、またはその id がいずれかの分類の `featured` に現れる場合は `undefined` を返す；それ以外は `groups` 分岐を `ids` で検索し `overviewIds[0]` を返す。
3. `primaryNavigationCategory(data)` は 4 段のフォールバックを持つ：`classification.primary` の完全一致 → `featured` の一致 → `memberNavigationGroup` に値があれば `groups` 分類を返す → `matchesType` の一致。
4. `matchesType` は `types` が `entityType` を含み、かつ分類が `roles` を宣言していないか実体の `roles` がそれと交差することを要求する；`inNavigationCategory` は `classification.additional` がその分類 id を含む場合も受け付ける；`classificationNodeIds` は静的ツリーの全ノード id をエクスポートする。

### classificationTree と動的分岐

`src/lib/classificationTree.mjs` は `classificationTree`、`classificationArticles`、`classificationLabel`、`flattenClassification`、`buildClassificationTree`、`classificationEntries`、`classificationCopy` をエクスポートする。`buildClassificationTree(registry, locale)` は `WeakMap(registry) → Map(locale)` でキャッシュし、まず `structuredClone` で静的ツリーを複製し、次に各 `unit` について `groups` 配下に分岐を補う（既存分岐の `overviewIds` がその unit を含めば再利用し、そうでなければ id が `group-` + unit id の新分岐を追加する）。`groupEntity` を書き込み、`ids` と「`member-of` でその unit を指すすべての実体」の和集合を取る；`flattenClassification` は再帰的にフラット化し、監査スクリプトが `nodeIds` ホワイトリストを構築するために使う。`classificationEntries(registry, node, locale)` は自身の `overviewIds` と `ids`、子ノードの再帰結果、`node.category` の `categoryEntities`（分類の `discover` が真、または実体の `primary` がその category と等しい、または `additional` がそのノード id を含む場合のみ）、`releaseType` が一致するすべての `work-release`、`eventTypes` が一致するすべての `live-event` を集約する；`src/lib/entityNavigation.mjs` の `categoryEntities` は `featured` のインデックス（外れれば 999）→ `presentation.sortOrder`（既定 999）→ 名前の `localeCompare` の 3 段でソートする。

## 実体レジストリの構築とルート生成の連鎖

### モジュール階層

`entityContract.mjs`（リーフノード、ブラウザ安全）→ `entityModel.mjs`（`entityRoute`、`entityEdges` と契約の再エクスポート）→ `entityRegistryCore.mjs`（インデックス、フォールバック解決、双方向の辺、履歴ルート）；`classificationRules.mjs`、`classificationTree.mjs`、`entityNavigation.mjs` が分類判定、分類ツリー、ソートを提供する；`entityRegistry.mjs` が唯一の I/O 境界で、`entityDraftRegistry.mjs` がプレビュー用のオーバーレイである。依存は単方向なので、テストはディスクを経由せず最小の entries 配列を `createEntityRegistry` に直接渡せる。

### getEntityRegistry のスキャン連鎖

1. 本番環境で `cached` があればそのまま返す；`pending` があれば同じ Promise を再利用し、同時実行による重複スキャンを防ぐ。
2. 再帰的に `walk` して `src/content` 配下の全ファイルを列挙する。
3. フィルタ：コレクション接頭辞が `new Set(entityCollections)` に属し、かつパスが `zh.md`、`ja.md`、`en.md` のいずれかで終わること。
4. 署名：本番環境では固定文字列。そうでなければ全ソースファイルと `src/data/entity-redirects.json` に `stat` をかけ、絶対パス、`mtimeMs`、`size` を `|` で連結する；署名が変わらなければ `cached` を返す。
5. 各ファイルを UTF-8 で読み、「省略可能な BOM + `---` で始まり次の `---` で終わる」frontmatter 正規表現でメタデータを抽出する（無ければ `Missing frontmatter <filePath>` を送出）；`YAML.parse` で `data` を得て、その後ろが `body` である；続いてリダイレクトテーブルを解析し、`createEntityRegistry(entries, redirects)` を呼び、`cached` と `signature` を更新し、`finally` で `pending` をクリアする。

```text
getEntityRegistry -> walk(src/content) -> コレクション接頭辞と zh|ja|en フィルタ -> mtime/size 署名 -> YAML frontmatter 解析 -> createEntityRegistry -> entityEdges が outgoing/incoming を構築 -> resolveEntity / list / entityRoute
```

境界条件：レジストリは `zh`、`ja`、`en` のみを読み込み、`zh-tw` と `zh-hk` は `resolveEntity` が要求 locale が `zh-` で始まりソースが `zh` のときに `convertChineseContentValue` を呼んで即時変換し、`entityBody(entry)` が中国語変種の本文に `convertChineseMarkdown` を適用する；パスフィルタはスラッシュで分割するため POSIX 前提が暗黙に含まれる（CI は `ubuntu-latest` で実行されるため、Windows ローカルで直接呼ぶとファイルに一致しない）；キャッシュはプロセス内のみで有効で、ホワイトリスト外の新ディレクトリは黙って取りこぼされる。

### createEntityRegistry のインデックスと API

`createEntityRegistry(entries, redirects)` は `entities`、`incoming`、`outgoing` の 3 つの Map と、リダイレクトテーブルで初期化した `routes` を作る：`schemaVersion !== 2` のエントリをスキップし、`data.id` でグループ化し、グループ内で locale ごとにエントリを保持し、同一 id・同一 locale の重複には `Duplicate entity <id>/<locale>` を送出する；続いて各グループで `zh` エントリ（無ければ先頭）を取り `entityEdges` を呼び、辺を `outgoing` に書き込むとともに `edge.target` ごとに `incoming` へ追加する；履歴ルートは `data.legacy` と `data.aliases` に由来する（`/` で始まればそのまま使い、そうでなければエイリアスを id として `entityRoute` に渡す）。

| メンバー | 挙動 |
| --- | --- |
| `entities` / `legacyRoutes` | id → locale → entry の 2 段 Map；履歴ルート → 現在の id |
| `resolveEntity(id, locale)` / `resolveEntityUrl` | 下記のフォールバック戦略を参照；後者はその `url` を返す |
| `getIncomingRelations` / `getOutgoingRelations` / `getRelations(id)` | 元の辺の配列；`getRelations` は入辺の source と target を入れ替え、type を `authorableRelations` でマッピングし `inverse: true` を付与する |
| `list(locale)` | id ごとに展開したフラットな実体配列 |
| `morphs(id, locale)` | `presentation.morphing.group` が同じ実体を集約し、`order`（既定 999）で、さらに id でソートする |

`resolveEntity` のフォールバック順序：`entities` にその id が無いときは `src/data/article-legacy.json` を引き、まず id + 要求 locale、次に id + `zh` で照合し、当たれば `entityType` を `editorial-article` に強制し `body` が空で URL が `/{locale}/articles/read/{id}/` の形の合成エントリを返し、それでも外れれば `undefined` を返す；グループ内では要求 locale → `zh` → グループ内の先頭の順に取り、要求 locale が `zh-` で始まりソースが `zh` のときは `data` に `convertChineseContentValue` を適用する；最後に `sourceLocale`、`requestedLocale`、`fallback` と、locale 接頭辞を `entityRoute` に連結して得られる `url` を付与する。

### entityRoute の優先順位

`entityRoute(data)` はフロントエンド URL を決める唯一の関数である：`editorial-article` は `/articles/{articleCategory}/{id}/`；`memberNavigationGroup` が当たれば `/database/artists/groups/{group}/members/{id}/`；`primaryNavigationCategory` が当たれば `/database/{category.path}/{id}/`（例：`/database/artists/solo/{id}/`、`/database/music/songs/{id}/`、`/database/studios/{id}/`）；いずれでもなければ `No navigation category for <id>` を送出する。

### プレビューオーバーレイと利用側

`entityDraftRegistry(registry, data, body)` はデコレータパターンでレジストリをラップする：`schemaVersion !== 2`、`id` または `locale` が欠落、`entityRoute` が例外を投げる、のいずれかならそのまま返す；そうでなければ `resolveEntity`、`resolveEntityUrl`、`list` を上書きし、当たった id にはドラフトデータを返し、`list` に既に存在すれば置き換え、無ければ追加する。`EntityCatalog.astro`、`EntityArticle.astro`、`contentSource.mjs`、`[locale]/game-index.json.ts` はいずれも直接 `await getEntityRegistry()` し、`entityLocales` で多言語の静的パスを生成し、`list(locale)` でディレクトリを生成し、`getOutgoingRelations(id)` で関係スナップショットを生成する；`resolveEntity` が `undefined` を返す 3 つのケースは、ID がまだ作られていない、遗留記事が削除済み、リダイレクトテーブルに削除済み URL が残っている、であり、呼び出し側で自行降格しなければならない。

## コンテンツ完全性監査

### 発火点と段階

監査の入口は `pnpm validate:content`（`node scripts/validate-content.mjs`）で、`prebuild` が `astro build` の前に連結する；`src/content.config.ts` が各コレクションに `entitySchema` を付けているため、Astro のコレクション検証もビルド時に有効である。`loadTaxonomy(name)` は `src/data/taxonomy/{name}.yml` の `values` 配列を読み、6 種類の辞書は `genres`、`roles`、`tracks`、`event-types`、`gallery-tags`、`forms`。スクリプトは最後に `docs/v3/reports/validation.json` を書き、`process.exitCode = errors.length ? 1 : 0` を設定する；エラーが非ゼロなら CI を中断し、`warnings` はビルドを止めない。

```text
prebuild -> validate-content -> getEntityRegistry -> buildClassificationTree と flatten -> 6 種類の辞書 Set -> schema.safeParse と実体間チェック -> イベントとギャラリーの検証 -> 本文 SHA-256 監査 -> docs/v3/reports/validation.json -> exitCode
```

### 実体レベルのチェック

| チェック | 判定方法 | エラーメッセージ |
| --- | --- | --- |
| 中国語ソースの存在 | `group.has('zh')` | `<id>: missing zh source` |
| 分類の言語間一貫性 | 各 locale の `classification` をシリアライズして zh の canonical と比較する | `<id>/<locale>: classification must match zh canonical metadata` |
| スキーマ検証 | `schema.safeParse(e.data)`、issue を 1 件ずつ出力 | `<id>/<locale>: <path> <message>` |
| roles / genres 辞書 | 各項目を対応する `Set` で照合 | `<id>: unknown role <role>` / `<id>: unknown genre <genre>` |
| 辺のターゲット存在 | `r.resolveEntity(edge.target)` が空かどうか | `<id>: missing target <target>` |
| 追加分類ノード | `nodeIds.has(category)` | `<id>: missing classification node <category>` |
| グループがまとめを指す | グループ解決結果の `entityType` が `unit` | `<id>: primary group must resolve to a unit` |
| 本文内のリンク | `matchAll` で二重角括弧の内部リンク（`\|` エイリアス可）を走査し、ターゲットが解決できること | `<id>: broken WikiLink <target>` |

分類の言語間一貫性は特に重要で、翻訳稿は `classification` を勝手に変更してはならない。そうしないと同一実体の言語ごとに異なるディレクトリやナビゲーションに落ちてしまう。

### イベント・ギャラリー・本文の監査

イベントは `src/lib/featureData.mjs` の `loadFeatureData().events`（`src/data/chronicle/`）、ギャラリーは `data.gallery`（`src/data/galleries/`）から来る：id は妥当かつ一意；日付は `validDate` を通す必要があり（正規表現で判定したあと `Date.UTC` で構築して UTC の各成分を読み戻し、溢れれば不正とするため `2026-02-30` は拒否される）、`precision` は `date.start` の長さと一致し（day 10、month 7、year 4）、`date.end` は妥当かつ `start` より前であってはならない；`tracks`、`eventTypes`、`tags`、`form` は対応する辞書に当たる必要があり、`related` の実体は存在し、`articles` は `editorial-article` に解決しなければならない；ギャラリーの `source.type` は 7 項目のホワイトリスト（`official-site`、`official-artbook`、`official-x`、`art-exhibition`、`product-packaging`、`game-client-extract`、`bd-bonus-booklet`）に属し、`url` か `title` + `page` を提供する必要があり、ローカルの `image.src` は `access('public' + src)` で検出し、無ければ `Missing local image` を報告する。本文監査は `docs/v3/reports/content-layout.json` の `moves` を読んで現在の実パスを解決し、`docs/v3/reports/migration-report.json` の `V3 RESEARCH SUPPLEMENT` 区切りコメントより前の元本文の SHA-256 と比較し、不一致なら `Original body changed <path>` を報告し、一致すれば `preserved` を 1 増やす；この処理は try/catch で包み、例外はすべて `Migration audit unavailable` として記録する。それにより「追記のみを許可し、履歴本文の黙った書き換えは許さない」ことが保証される。

## 契約テストと新規エントリの手順

`tests/classification-map.test.mjs` と `tests/v3-release-contract.test.mjs` はディレクトリ規約をアサーションとして固定する：最上位がちょうど 7 つの柱であること、すべての `ids` と `overviewIds` が解決可能であること、`solo` がちょうど 12 個の承認済み id であること、`filePath` が `entitySourcePath(data)` で終わること、各言語の id が zh と一致すること、URL が locale 接頭辞で始まり互いに重複しないこと、外向きの辺のターゲットがすべて解決可能であること、`legacyRoutes` が 1000 件を超えすべて解決可能であること、不正な日付と `javascript:` / `data:` リンクが拒否されること、`entityCollections` の全メンバーが `metadataOnlyGlob` を使うこと；分類マップやスキーマを変更する前に `pnpm test` を走らせる。

新規エントリの手順：分類マップに id を登録する → 推論されたディレクトリに `zh.md` を書く（最低 `schemaVersion: 2`、`id`、`entityType`、`locale`、`name` または `title`；人型実体はさらに `romanizedName`、`roles`、`lifecycle` が必要）→ `classification`、`relations`、`contentStatus` と公開状態の必須項目を補う → `ja.md` と `en.md` を補う（繁体字は `pnpm i18n:generate` が生成）→ `node scripts/v3/organize-content.mjs` でプレビューしてから `--apply` でディスクに書き込む → `pnpm validate:content` を実行し `docs/v3/reports/validation.json` の `errors` に従って修正する。

関連ページ：全体の階層は `/ja/docs/repowiki/architecture-overview/`；辞書と年代記データは `/ja/docs/repowiki/taxonomy-and-chronicle-data/`；リーダと多言語レンダリングは `/ja/docs/repowiki/reader-and-i18n-pipeline/`；検索インデックスは `/ja/docs/repowiki/search-and-index-shards/`；ビルドツールチェーンは `/ja/docs/repowiki/build-and-quality-toolchain/`。
