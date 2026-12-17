---
book: repowiki
chapter: taxonomy-and-chronicle-data
locale: ja
order: 3
title: "分類ツリー、データベースポータル、年代記データ"
summary: "サイトの分類と年代記のデータ層を分解する。分類ツリーの構築とノード項目の集約、データベースポータルのレコード正規化とファセット導出、クエリ文字列とハッシュの二系統のフィルタ状態プロトコル、楽曲カタログの集約とトップページのサンプリング、プリレンダリングされたデータエンドポイント、そして年代記タイムラインのイベントモデル、画面空間クラスタリング、ズームスケジューリングを扱う。"
---

> 本章はサイトの分類と年代記のデータ層を分解する。分類ツリーへの合成ブランチ注入と項目集約、データベースポータルのレコード正規化とファセット導出、クエリ文字列とハッシュの二系統のフィルタ状態プロトコル、楽曲カタログの集約とトップページのサンプリング、そして年代記タイムラインの時間幾何・画面空間クラスタリング・ズームスケジューリングを扱う。レジストリの出どころは`/ja/docs/repowiki/content-model-and-registry/`を参照。

## 分類ツリーモデルと構築経路

### 静的ソースと規則の縫い合わせ

| パス | 責務 |
|---|---|
| `src/data/classification-map.json` | 承認ツリーの`tree`と`articles`。ノードは`id`、三言語の`labels`、`code`、`category`、`ids`、`overviewIds`、`children`、`releaseType`、`eventTypes`を持つ |
| `src/data/navigation-categories.json` | ナビゲーション分類の`id`、`path`、三言語の`labels`、エンティティの`types`、任意の`roles`、`discover` |
| `src/lib/classificationRules.mjs` | 読み込み時に承認ツリーを平坦化し、各ナビゲーション分類の`featured`を算出する。`navigationCategories`、`inNavigationCategory`、`primaryNavigationCategory`、`memberNavigationGroup`、`classificationNodeIds`をエクスポート |
| `src/lib/entityNavigation.mjs` | `categoryLabel(category, locale)`が言語ラベルを取得する。`categoryEntities(registry, category, locale)`はフィルタ後、featuredの序号・`presentation.sortOrder`・名称の順に並べ替える |
| `src/lib/classificationTree.mjs` | `classificationTree`、`classificationArticles`、`classificationLabel`、`flattenClassification`、`buildClassificationTree`、`classificationEntries`、`classificationCopy`をエクスポート |

`featured`は承認ツリーの中で`category`が分類idと等しいノードの`ids`を取り、そのノードが存在しない場合は子ノードの`overviewIds`の平坦な集合に退避する。`primaryNavigationCategory`は`classification.primary`、いずれかの`featured`への収録、`memberNavigationGroup`がヒットした`groups`・`types`・`roles`の一致、の順に試行し、`inNavigationCategory`はさらに`classification.additional`を受け入れる。`memberNavigationGroup`はエンティティが`classification.group`を宣言しておらず、主分類が`groups`ではなく、いずれの`featured`にも収録されていない場合にのみ、`groups`ブランチの`ids`で合成を逆引きする。

### ツリー構築と項目集約

`buildClassificationTree(registry, locale = 'zh')`はregistry参照をキーとする`WeakMap`で「locale → ツリー」をキャッシュし、ヒットすれば即座に返す。ミスの場合は`structuredClone`で承認ツリーを深くコピーし、`category === 'groups'`のノードを特定して`registry.list(locale)`の`unit`エンティティを走査する。ブランチの`overviewIds`がそのunitを含んでいれば再利用し、そうでなければノードを追加する（`id`は`group-`にunit idを連結したもの、三言語の`labels`は`name`/`title`/`id`を取り、`overviewIds`はそのunitのみを含み、`ids`は空）。その後`branch.groupEntity`を書き、`relations`に`member-of`を含み対象がそのunitであるエンティティのidを重複排除して`branch.ids`に統合し、最後に言語キャッシュを書く。新しいregistry参照は新しいキャッシュを作るため、上位は同一インスタンスを再利用しなければならない。

`classificationEntries(registry, node, locale)`のキャッシュキーは`locale + ':' + node.id + ':' + JSON.stringify(node.ids || [])`で、集約順序は次のとおり。`overviewIds`と`ids`を統合し子ノードの項目を再帰的に統合する。ノードに`category`がある場合は`categoryEntities`のうち`category.discover`が真で、`classification.primary`がノードの分類と等しいか`classification.additional`がノードidを含むものを取る。`releaseType`がある場合は`work-release`のうち`releaseType`が等しいものを収める。`eventTypes`がある場合は`live-event`のうち`eventType`がヒットするものを収める。さらに`registry.list(locale)`を全件走査して`classification.additional`がノードidを含むものを収める。最後にidごとに`resolveEntity(id, locale)`し、`null`を破棄する。

### ディレクトリコンポーネント

`ClassificationDirectory.astro`はルート分類ボタン（`data-root-choice`）とパネル（`data-root-panel`）を描画し、件数は`classificationEntries(...).length`から取る。スクリプトは選択値を`?section=`に書き込み、親パネル連鎖に沿ってディープリンクを復元する（既定は`initial`、デフォルトは`people`）。`ClassificationBranch.astro`は`Astro.self`で再帰し、`own`と`entries`を区別する。葉はまず8件を出力し、残りは`template[data-directory-overflow]`に入れて`ExpandControl`に展開させる。`ClassificationRecord.astro`の表紙は`thumbnailUrl(presentation.image, 960)`を通し、欠落時は先頭文字のモノグラムにフォールバックしてステータスバッジを付ける。

## データベースポータルのルートとレコード組み立て

### ルートと組み立て

`src/pages/[locale]/database/index.astro`は`entityLocales`（五言語）から静的パスを生成し、`locale`だけを`src/components/DatabaseCatalog.astro`に渡す。`database/[...path].astro`はエンティティ詳細ページ（`editorial-article`を除く）と`navigationCategories`の`path`分類ページの両方を生成する。`database/music/index.astro`は`supportedLocales`から`music/songs`と`music/albums`を指す二枚のリンクカードを生成する。

`DatabaseCatalog.astro`のサーバー側フロー。エンティティを列挙して`editorial-article`を除外する。四種類の芸人エンティティで`peopleById`を、`project`エンティティで`projectsById`（値は`entry.data`）を構築する。`relatedProjectIds`は`registry.getRelations(id)`（出辺と逆向きの入辺を統合）のうち対象が`projectsById`にヒットする辺から取る。`toDatabaseRecord`を呼んで`null`を破棄する。型ラベル・コレクション文言・ジャンルラベルを`searchText`に統合してもう一度畳み込む。リモートの`placehold.co`画像は欠落として扱い、代わりに`DATABASE_ARTWORK_FALLBACKS[record.id]`を引き、`imageAttributes`で192/480/960の三段階の属性を生成する。コレクション順`people`/`music`/`projects`/`lives`/`organizations`/`lore`/`isotopes`、次に`presentation.sortOrder`（既定999）、最後にタイトルのlocale比較で並べ替え、初回表示は先頭24件のみ描画する。最後に`{ records, facets, copy }`をシリアライズして山括弧をエスケープし、インラインの`application/json`スクリプト（`data-database-record-data`）として注入する。

```text
registry.list(locale) -> toDatabaseRecord -> collectDatabaseFacets -> インラインpayload -> databaseBrowse.jsがreadDatabaseQueryを読む -> filterDatabaseRecords -> バッチ描画とクエリ文字列の書き戻し
```

### toDatabaseRecordの正規化契約

`toDatabaseRecord(entity, locale = 'zh', { peopleById, projectsById, relatedProjectIds = [] })`は`entity.data`と展開済みオブジェクトの両方を受け付ける。`collectionsByType`がコレクションを見つけられないか`entity.url`が空の場合は`null`を返す。

| 出力フィールド | 來源と規則 |
|---|---|
| `id` / `title` / `summary` | `data.id`。タイトルは`name`または`title`を取り、さらに`id`へフォールバックする。要約は`summary`、`description`、`profileTagline`から取る |
| `image` / `url` / `type` / `collection` | `presentation.image`。`entity.url`はtrimしてそのまま使い、クライアント側での連結は許さない。`entityType`と`collectionsByType`の対応付け |
| `artistIds` | 自分自身（四種類の芸人型に属する場合）、`primaryArtist`、`performers[].entity`、`headliners`、`guestPerformers`、`credits[].entity`を重複排除してから`peopleById`でフィルタし、自分自身が芸人型の場合は除外しない |
| `projectIds` | 自分自身（`project`）、`belongToUniverse`、`relations[].target`、`relatedProjectIds`を重複排除し、`projectsById`の中で型が`project`の対象のみを残す |
| `artistNames` / `projectNames` | idごとにテーブルを引き`name`または`title`を取り、引けなければidにフォールバックし、自分自身はタイトルにフォールバックする |
| `genres` / `year` / `searchText` | `data.genres`を重複排除。`recordYear(data)`。下記のフィールドを空白で連結してから`foldCjkSearchText`で畳み込む |

コレクションの対応付け。`person`、`virtual-avatar`、`unit`は`people`、`software-voice`は`isotopes`、`work-track`、`work-release`は`music`、`project`は`projects`、`live-event`は`lives`、`organization`は`organizations`、`lore-concept`は`lore`に属する。`editorial-article`は表に無いため自然に除外される。`DATABASE_COLLECTIONS`が対応する凍結ホワイトリストである。

`recordYear`は`releaseDate`、`dateRange.start`、`lifecycle.startedAt`の順に取り、いずれも解析できなければ`voiceEngines[].releaseDate`の中で最も古い年を取る。`dateYear`は先頭4桁の数字に任意の月日を付けた形式のみを受け付ける。`searchText`はid、タイトルとローマ字タイトル、要約、エイリアス、タグ、エンティティ型、コレクション、年、候補芸人のidと名称およびエイリアス、プロジェクトの名称とidとタイトル、ジャンル、`credits[].name`を網羅する。`foldCjkSearchText`はまずNFKCと小文字化を行い、次に日本語の異体字と繁体字を簡体字に統一し、最後にカタカナをヒラガナに変換する。検索側の用法は`/ja/docs/repowiki/search-and-index-shards/`を参照。

### ファセットとクライアント側ページング

`collectDatabaseFacets(records)`の選択肢はすべて実際のレコードから導出する。`types`は`src/lib/entityContract.mjs`の`entityTypes`との積集合を取り契約順を保つ。`artists`と`projects`はidからlabelへの一意な対応表で（idのみ解決された場合と名称まで解決された場合が并存するときは名称を残す）、label順、次にid順で並べる。`years`は空でない年の降順で、`hasUnknownYear`は年を持たないレコードが存在することを示す。`genres`は重複排除して辞書順にする。`collections`は`DATABASE_COLLECTIONS`との積集合を取り、その順序を保つ。

`src/scripts/databaseBrowse.js`の`initDatabaseBrowse(scope = document)`は`data-database-ready`で冪等性を保ち、`astro:page-load`で再実行し、1バッチ24件で動く。初期状態は`readDatabaseQuery(location.search, facets)`から取る。コレクションと型の組み合わせが存在しない場合は型をクリアする。コントロールはフォーム値を書き戻し、chipの`data-active`、コレクションリンクの`aria-current`、ルートノードの`data-view`、件数文言を切り替え、現在のコレクション下に存在しない型を無効化する。変更のたびに表全体を再描画し、必要に応じてURLを書き戻す。「もっと見る」は新しいバッチを追加してフォーカスを最初の新規レコードに移す。フォームの`reset`は既定動作を抑止してから状態をリセットするが`view`は保持する。`popstate`で復元し、クエリ文字列に`section`が含まれ分類ツリーのボタンにヒットした場合は展開してスクロール位置を合わせる。画像の読み込み失敗は一度だけフォールバックし、`DATABASE_PLACEHOLDER_IMAGE`に切り替える。

## フィルタ状態：クエリ文字列とハッシュの二系統

データベースポータルは状態をクエリ文字列に、楽曲カタログは状態をURLハッシュに書き込む。両者の意味は異なり混用できない。

### データベースのクエリ文字列プロトコル

`src/lib/databaseBrowse.mjs`の制御対象キーは`type`、`artist`、`year`、`genre`、`project`、`collection`で、既定状態は`q`と各フィルタキーが空文字列、`view`が`grid`である。`readDatabaseQuery(search, facets)`はまず`q`を取り、`facets`を渡すとホワイトリストを構築し（`hasUnknownYear`が真のときは年に`unknown`を追加する）、ホワイトリストにヒットした値だけを状態に書き込む。`view`は`list`のみを受け付ける。`writeDatabaseQuery(state, search)`は既存の`URLSearchParams`を再利用し、`q`と各フィルタキーについて「あれば設定、無ければ削除」を行い、`view`は`list`のときだけ書き込み、残りのパラメータ（`section`、`from`など）はそのまま保持して`URLSearchParams`を返す。判定時はクエリ文字列を一度だけ畳み込み、空白でトークンに分割する。

判定の意味は独立かつ累積的である。各トークンは`searchText`に現れる必要がある。`type`と`collection`は完全一致を要求する。`artist`と`project`はidが対応する配列に含まれることを要求する。`genre`は`genres`に含まれることを要求する。`year`が`unknown`の場合は年を持たないレコードのみにマッチし，ほかの空でない値は完全一致を要求し、空値は任意の年を意味する。

### 楽曲ハッシュプロトコル

`src/lib/catalogFilter.mjs`の状態キーは`q`、`cat`、`year`、`album`、`sort`である。

| エクスポート | 説明 |
|---|---|
| `SORT_MODES`、`YEAR_ALL`、`YEAR_UNKNOWN`、`ALBUM_ALL` | ソートのホワイトリスト`default`/`date-desc`/`date-asc`/`title-asc`（不正値は`default`へフォールバック）。定数`all`、`unknown`、`all` |
| `extractYearFromDate` / `collectFilterYears` | 前者は文字列のみを受け付け先頭4桁の数字を取る。後者は降順の年と`hasUnknown`を返す |
| `collectUniqueFilterValues` | 文字列フィールドを取り、trimし、重複排除して辞書順に並べる。`collectFilterAlbums`と`collectFilterTypes`が共用する |
| `normalizeCategorySelection(categories, selected)` | `categories`が配列でないか空の場合は空の`Set`を返す。`selected`が空値は全選択を意味する。配列はホワイトリスト内のslugのみを残す |
| `matchesSongFilter(song, state)` | 順に、queryが`searchText`にヒット、`hideAll`による即時拒否、空でない分類集合の判定、年（`all`はスキップ、`unknown`は年なしを要求、具体的な値は一致）、アルバムの完全一致 |
| `createSongComparator(mode, locale)` | 日付の昇順・降順では日付の無い側が常に後ろになり、双方欠落または同値なら`defaultIndex`昇順へフォールバックする。`title-asc`は`localeCompare`の後に同じくフォールバックする。数値でない`defaultIndex`は`NaN`を避けるため正の無限大として解析する |
| `encodeFilterHash(state)` | `q`は空白除去後に空でなければ書き込む。`cat`はカンマ連結で空配列は`none`と書く。`year`と`album`は`all`をスキップする。`sort`は`default`以外でなければならない。すべて空なら空文字列を返す |
| `decodeFilterHash(hash, options)` | 先頭の`#`を外してから`parseHashParams`がtry/catchで空のハッシュパラメータへフォールバックする。`cat=none`は空配列にデコードし、カンマ区切りの項目は`options.categories`でフィルタして重複排除する。`year=unknown`は`options.hasUnknown`が真のときのみ有効で、それ以外は`options.years`に従う。`album`は`options.albums`に従う |
| `buildSongFilterState(input)` | `q`、`query`（`queryFold`で畳み込み済み）、`categories`、`selectedCategories`、`year`、`album`、`isAllCategories`、`hideAll`を出力する。全選択時は`categories`が空の`Set`（制約なし）になり`selectedCategories`は全slugを保持し、明示的な空選択かつ選択可能な分類が存在する場合は`hideAll`が真になる |

### SongCatalogFilterの実行時フロー

`src/components/SongCatalogFilter.astro`は総数、件数テンプレート、空結果とクリアの文言、分類slug、年、`hasUnknownYear`、アルバム、三つの定数を`data-filter-config`にシリアライズし、パネルの初期化後にのみ表示する。実行時は`[data-song-row]`を走査して`searchText`、`title`、`category`、`releaseDate`、`year`、`album`、`defaultIndex`と所属する`.catalog-category`を読み取り、`decodeFilterHash`で状態を復元する。描画時はまず`buildSongFilterState`（`queryFold`には`foldCjkSearchText`を渡す）を呼び、行ごとに`hidden`と`data-filtered-out`を切り替え、セクション単位でDOMを並べ替えてヒットゼロのセクションを隠し、最後にハッシュを書き戻す（選択された分類数が総数と等しいときは`cat`を`null`に正規化する）。キーワード入力は150msでデバウンスする。このコンポーネントと`src/lib/musicCatalog.mjs`は現在ページからのインポートが無い。

## 楽曲カタログとトップページのプレイリスト

### 楽曲分類と集約

`src/lib/musicCatalog.mjs`の`songCategoryDefinitions`は六つの分類を定義する。`originals`（10）、`covers`（20）、`genealogy`（30）、`suites`（40）、`collaborations`（50）、`projects`（60）で、それぞれ`order`、三言語の`label`、英語の`subtitle`を持つ。`categoryAliases`は`original`、`cover`、`genealogy_songs`、`genealogy-songs`、`suite`、`collaboration`、`project`、`project-songs`を標準キーに正規化する。

| 関数 | 挙動 |
|---|---|
| `canonicalCategorySlug` / `humanizeCategorySlug` | 前者はエイリアス表に無い場合そのまま返す。後者は`-`と`_`で分割し先頭文字を大文字にして空白で連結する |
| `parseSongCatalogPath(entryId, artistId)` | 末尾のlocaleセグメントを除いて`songPath`を得る。まず`artist/category/song`の第二セグメントを取り、次に`artist-category/song`から`artistId-`接頭辞を除き、次に最後のディレクトリセグメントを取り、無ければ`uncategorized`とする。`artistSlug`、正規化済みの`categorySlug`、`songSlug`（既定`unknown`）、`songPath`を返す |
| `getSongCategoryMeta(categorySlug, locale, entryData)` | `title`は定義の`label`、項目の`categoryTitle`、人間が読めるslugの順にフォールバックする。`subtitle`は定義値、項目の`categorySubtitle`、slugの大文字化の順に取る。`order`は項目の`categoryOrder`、定義の`order`、正の無限大の順に取る |
| `assertUniqueSongDocuments(entries)` | 同じ`data.code`が二つの異なるパスに現れた場合はエラーを投げ、ドキュメントを一つ残して残りの著者を`artistIds`に書くよう促す |
| `toArtistSlug` / `toArtistAnchor` / `getSongArtistIds` / `findArtistEntry` | slugはNFKC、小文字化、非英数字の`-`への圧縮と前後除去を通し、空の結果は`unknown`になる。アンカーは`artist-`接頭辞を付ける。著者idは`artistIds`を優先し、無ければ`artistId`または`toArtistSlug(artist)`を使う。著者項目は`translationKey`またはパス末尾セグメントで照合する |
| `groupSongsByCategory` / `groupMusicByArtist` | 前者はグループ内の`order`の最小値を取り、外側は`order`とタイトルのlocale比較で並べ、グループ内は`itemOrder`（空値は正の無限大）、`releaseDate`、タイトルの順で並べる。後者は著者slugでグループを作り（`artist`/`slug`/`id`/`artistEntry`/`artistPath`/`cover`/`romanizedName`/`theme`/`order`/`itemOrder`）、`order`、`itemOrder`、`artist`（`numeric`指定）の順に並べる |
| `buildArtistSongCatalog` / `buildArtistAlbumCatalog` | 前者は重複codeを検証してから`categories`を付ける。後者はアルバムパスの先頭セグメントでグループ化し、グループ内を`categoryOrder`、`itemOrder`、`releaseDate`の降順、タイトルの順で並べ、表紙が欠落している場合はグループ内で最初に画像を持つアルバムへフォールバックする |

### トップページのプレイリストとランダムサンプリング

| 経路 | エントリ | 説明 |
|---|---|---|
| サーバー側初回表示 | `src/pages/[locale]/index.astro`が`buildEntityMusicCatalog(registry, locale)`（`src/lib/entityViews.mjs`）を呼ぶ | `work-track`と`work-release`でレジストリをフィルタする。サブタイトルは関連芸人の名称を` / `で連結し、画像は`presentation.image`または最初の関連芸人の表紙を取り、1行目の情報は時間またはリリース日、2行目は時間があるときのみリリース日を出す |
| クライアント側更新 | `src/pages/[locale]/home-catalog.json.ts`（プリレンダリング） | 同一のビルド結果を`thumbnailCatalog(catalog, 48)`で書き換える。960幅の背景画像と`image`、`imageSrcset`、`imageSizes`を補い、localeが不正な場合は既定言語へフォールバックし、`max-age=300, s-maxage=3600`のキャッシュヘッダーを付ける |

`src/lib/homeMusicCatalog.mjs`の`buildHomeMusicCatalog(songEntries, albumEntries, artistEntries, locale)`はコンテンツコレクションに基づく別実装で（`buildArtistCoverMap`は画像を持つ著者項目のみを収録する）、現在は`tests/home-music-randomization.test.mjs`のみが参照している。

`sampleRandom(items, count, random = Math.random)`は両者が共用する重複なしサンプリングである。サンプル数は0と配列長の間に丸め、プール配列を複製してから部分的なFisher-Yatesシャッフルを行い、先頭スライスを返す。`src/scripts/homeMusicRandomizer.js`はURLをキーとしてfetchのPromiseをキャッシュし（`Accept: application/json`、非2xxは例外）、リストが`data-home-music-url`、`data-home-music-kind`と同階層のテンプレートをすべて備えていることを要求し、`catalog[kind]`から5件をサンプルし、空配列または例外時はサーバー側の骨格行を保持する。`initializeHomeMusicRandomizer()`はドキュメント読み込み中なら`DOMContentLoaded`にフックし、そうでなければ即時実行し、`pageshow`の`persisted`ケースで再実行する。

## catalog-index.jsonと隣接するプリレンダリングデータエンドポイント

`src/pages/[locale]/catalog-index.json.ts`が出力するのは簡略化されたカタログインデックスではなく完全なエンティティと関係である。`version`は2固定、`locale`はルートパラメータ、`entities`は各項目でエンティティデータを展開して`path`（すなわち`entry.url`）を追加したもの、`relations`はエンティティごとに`registry.getOutgoingRelations`を呼んだ結果を平坦に統合したものである。静的パスは`entityLocales`（五言語）から取り、レスポンスヘッダーはJSONのコンテンツタイプのみを設定しキャッシュヘッダーは無い。

`src/lib/catalogIndex.mjs`は別系統のローカライズ済み簡略インデックスである。`toSongIndexRecord`、`toAlbumIndexRecord`、`toArtistIndexRecord`が`collection`が`songs`/`albums`/`artists`となるレコードを生成し、`key`（`translationKey`またはコンテンツパス）、`path`（`/{locale}/{集合}/{contentPath}`）、`contentPath`を共用し、空文字列は`null`へ降格させ、そのうえで各レコードが自身のフィールドを持つ。ただしルートやページからのインポートは無く、`tests/catalogIndex.test.mjs`のみがカバーし、`buildCatalogIndex`は`locale`が欠けると例外を投げる。

隣接エンドポイント。`home-catalog.json.ts`（トップページのプレイリスト）、`labs-catalog.json.ts`（`buildEntityLabsCatalog`が生成する実験区画のノードカタログで、画像は192幅のサムネイルへ書き換えられる）、`editor-catalog.json.ts`（エディタのメタデータ候補で、`kind`/`id`/`entityType`/`typeLabel`/`title`/`summary`/`image`/`romanized`/`aliases`/`path`/`sourceLocale`/`url`を含み、旧版項目では`url`が`null`）、`chronicle/catalog.json.ts`（`schemaVersion: 1`で、`id`/`date`/`text`/`publicationVersion`/`tracks`/`eventTypes`/`importance`/`year`/`editable`を含む）、`chronicle/manifest.json.ts`（`publicationVersion`を持つイベントidからバージョン番号への対応表で、投稿の競合検出に使う）。これらは同一のレジストリまたは年代記スナップショットを共有し、プリレンダリングであるがゆえに内容変更後は完全な再ビルドが必要となる。エッジ関数側の取り決めは`/ja/docs/repowiki/edge-functions-and-apis/`を参照。

## 年代記データモデルとタイムライン

### データソースとイベントフィールド

`src/data/chronicle`は年ごとにイベントファイルを格納し（現在2018年から2026年）、`src/data/taxonomy/eras.yml`は四つの紀元を定義し（最後の終了日は`2099-12-31`）、`src/data/taxonomy/tracks.yml`は四本の物語トラック（`music-live`、`project-verse`、`isotope-synth`、`organization-biz`）を定義し、ページがさらに`site-updates`を五本目として追加し、`src/data/taxonomy/event-types.yml`は八種類のイベント型を定義する。イベントフィールド。`id`はグローバルに一意でURLハッシュとフィルタキーとして使う（`site-`接頭辞は公告派生イベントのために予約されている）。`date.start`は必須（`YYYY-MM-DD`）、`date.end`は任意、`date.precision`は精度を表す。`text.zh.title`と`text.zh.summary`は他言語へ拡張できる。`tracks`と`eventTypes`はタグ配列である。`importance`は`regular`または`milestone`を取り（後者はタイムライン上で印が付く）、`related`、`articles`、`sources`はエンティティid、記事id、出典項目を格納する。ほかに`importedCategory`、`eraOverride`（紀元を強制指定）、`publicationVersion`（投稿の競合検出）がある。

`src/lib/featureData.mjs`の`loadFeatureData()`は年代記ディレクトリのYAMLを再帰的に走査し、`events`を平坦化して紀元の帰属を補い、開始日順、次にid順で並べ替える。ギャラリーディレクトリが欠落している場合は静かにスキップし、本番環境では結果全体をキャッシュし、`events`、`gallery`、`eras`、エンティティidからイベントを逆引きする`footprints`を返す。そのうえで`src/pages/[locale]/chronicle/index.astro`が非下書きの公告を`site-`接頭辞付きのサイトイベントへ変換し（日付はドットをハイフンに置換、トラックは`site-updates`固定、重要度は`standard`、リンクは公告アンカーへ）、年代記イベントに原文の言語、未翻訳マーカー、関連リンクを補い、最後にイベント、紀元、トラック、文言、localeを`data-timeline-data`へシリアライズする（山括弧はエスケープする）。

### 幾何、クラスタリング、ズームスケジューリング

| エクスポート | 挙動 |
|---|---|
| `DAY` | 一日のミリ秒数 |
| `dateBounds(value)` | ハイフンで年月日を分割し、日が欠けていればその月の1日、月が欠けていればその年の1月1日とする。左閉右開の区間を返し、精度が足りない場合は終点が月全体または年全体を覆う |
| `eventBounds(event)` | 起点は開始日区間の始点を取り、終点は終了日（既定は開始日）区間の末端を取る |
| `eventEra(event, eras)` | `eraOverride`を優先し、無ければイベント起点が紀元区間に入る最初の紀元を取る |
| `timelineBounds(events, eras)` | 起点は最も古いイベントと最初の紀元の起点の小さい方、終点は最も遅いイベントの末端と「起点に一日加えた値」の大きい方を取り、さらに整年へ揃える |
| `clusterEvents(events, start, end, width, cell = 148)` | イベント起点をピクセル座標へ写像してから`cell`でビン分割し、同じビンのイベントを一つのクラスタにまとめて`x`とイベント配列を持つクラスタ一覧を返す |

クラスタリングは画面空間でのみ行われ、事実上の時刻や_durationは一切変更しない。`createChronicleZoomScheduler`は`render`、`commit`、注入可能なフレーム関数とタイマー関数、および遅延（既定300ミリ秒）を受け取り、`schedule`、`finish`、`cancel`、`hasPending`を返す。`schedule(anchor)`はアンカーを記録し、待機中のフレームが無ければアニメーションフレームを要求すると同時にタイマーをリセットして遅延後にコミットする。`finish()`はタイマーを消して即座にコミットする。`cancel()`はタイマーと待機中のフレームを片付ける。

### 描画とインタラクション制御

`src/lib/chronicleTimeline.ts`の`initTimeline()`の要点。

1. `[data-timeline-data]`を解析し、`timelineBounds`で全体の区間を求め、ビューポート`[data-time-scroll]`、キャンバス`[data-time-canvas]`、スライダー`[data-time-zoom]`、フォームと目盛り`[data-ruler]`をキャッシュする。最大ズームは160倍で、スライダー値は指数マッピングで換算し、逆向きに1から160へクランプする。
2. `draw()`はキャンバス幅をビューポート幅（最低1）に倍率を掛けた値にし、目盛りの刻みは月あたりのピクセル密度に応じて1、3、12か月のいずれかを取る。`[data-lane]`ごとに可視イベントを計算し、`site-updates`トラックは倍率が16以上のときクラスタリングしない。各クラスタはボタンとして描画し、`kind`は`cluster`、`uncertain`（精度が`day`以外）、`period`（終了日あり）、`point`のいずれかを取り、`data-event-ids`に空白区切りのidを格納し、`milestone`を含む場合は印を付ける。スパン要素の幅はスパンと32の大きい方を取り、72未満ならコンパクトの印を付ける。行末配列で行を割り当て（各行のオフセットは12に行番号×68を加えた値）、レーンの高さは104と「24に行数×68を加えた値」の大きい方を取り、無効なトラックは36とする。
3. `preview`はホバーまたはフォーカス時に詳細を一時的に差し替えつつ元ノードを保持する。`select`は詳細（時刻、紀元とトラックのラベル、タイトル、未翻訳ヒント、要約、リンク、出典の折りたたみブロック、前後の項目、改訂リンク）を再構築し、12件ずつイベント一覧を埋める。`apply`はフォームのフィルタを読み取り（トラックのチェックとscopeが可視性を決め、キーワードはタイトルと要約に対する小文字包含、関連エンティティ、イベント型、開始日の接頭辞による年の照合）、イベント起点とidで並べ替えてから件数と空結果を更新し、年が指定された場合はその年の全年へ合わせる。リストビューは現在の紀元でフィルタして並べ替え、降順なら反転し、毎回12件で「もっと見る」と「折りたたむ」を提供する。
4. ズームスライダーの`input`はアンカーを計算してスケジューラーに渡し、`change`、`pointerup`、`pagehide`がコミットを引き起こし、コミット動作はURLから`era`を削除する。ポインタ操作は目盛りのドラッグによる再生ヘッド位置決め、グリップのドラッグとビューポート端付近での自動パン、ビューポートの空白部分のドラッグによるパン、二本指ピンチズーム、概要バー`[data-window-marker]`のドラッグとキーボードのステップ操作を網羅する。`popstate`と`hashchange`が`restore()`を呼び、`ResizeObserver`が幅の変化時に再描画してスクロール位置を復元する。

クエリ文字列は`q`、`entity`、`type`、`year`、`tracks`、`view`、`order`、`era`、`scope`を保持し、ハッシュは選択中のイベントidを保持し、すべて`history.replaceState`で書き込む。サイトscopeは`site-updates`トラックのみを表示し、サイトイベントの区間を前後14日ずつ広げてビューへ合わせる。`src/lib/chronicleSourceRows.mjs`は`removeChronicleSourceRow(form, row)`のみをエクスポートし、出典行が一行しか残っていない場合はその行を残して入力値を消し、そうでなければその行を削除する。

```text
YAMLのイベントと紀元 -> loadFeatureDataが紀元を補って並べ替え -> index.astroがdata-timeline-dataを注入 -> initTimelineがtimelineBoundsとclusterEventsを呼ぶ -> drawが目盛りとレーンを描画 -> zoomSchedulerが描画とURLコミットを統合
```

## モジュール責務对照表

| モジュール / パス | 中核の責務 | 主要なエクスポートまたは依存 |
|---|---|---|
| `classification-map.json`、`navigation-categories.json` | 承認分類ツリー、記事マッピング、ナビゲーション分類の定義 | ノードと分類のフィールド定義は「静的ソースと規則の縫い合わせ」を参照 |
| `classificationRules.mjs`、`entityNavigation.mjs` | 承認ツリーとナビゲーション分類の縫い合わせ、帰属の判定、ラベルと分類エンティティの取得 | `inNavigationCategory`、`primaryNavigationCategory`、`memberNavigationGroup`、`categoryLabel`、`categoryEntities` |
| `classificationTree.mjs`、`Classification*.astro` | ツリー構築、合成ブランチ注入、項目集約、ディレクトリ描画 | `buildClassificationTree`、`classificationEntries`、`classificationCopy`。`entityRegistry.mjs`、`imageAssets.mjs`に依存 |
| `databaseBrowse.mjs` | レコード正規化、ファセット導出、フィルタ、クエリ文字列の読み書き | `DATABASE_COLLECTIONS`、`toDatabaseRecord`、`collectDatabaseFacets`、`readDatabaseQuery`、`writeDatabaseQuery` |
| `DatabaseCatalog.astro`、`scripts/databaseBrowse.js` | ポータルの組み立てとインラインpayload。クライアント側のフィルタ、ページング、URL同期、画像フォールバック | `entityRegistry.mjs`、`databaseArtwork.mjs`に依存。1バッチ24件 |
| `catalogFilter.mjs`、`SongCatalogFilter.astro` | 楽曲フィルタ状態、コンパレータ、ハッシュのエンコードとデコード、フィルタパネル | `buildSongFilterState`、`matchesSongFilter`、`createSongComparator`、`encodeFilterHash`、`decodeFilterHash`。コンポーネントにページ参照は無い |
| `musicCatalog.mjs` | 分類メタデータ、パス解析、重複code検証、集約 | `parseSongCatalogPath`、`getSongCategoryMeta`、`groupSongsByCategory`、`groupMusicByArtist`。テストのみが参照 |
| `homeMusicCatalog.mjs`、`entityViews.mjs`、`homeMusicRandomizer.js` | コレクション版とレジストリ版の音楽カード構築、トップページのプレイリストのクライアント側差し替え | `buildHomeMusicCatalog`、`buildEntityMusicCatalog`、`sampleRandom` |
| `[locale]/catalog-index.json.ts`、`catalogIndex.mjs` | エンティティと出辺関係のプリレンダリングインデックス。楽曲、アルバム、芸人の簡略インデックス | `version`/`locale`/`entities`/`relations`を出力。`buildCatalogIndex`、`summarizeCatalogIndex`はテストのみが参照 |
| `src/data/chronicle`、`src/data/taxonomy`、`featureData.mjs` | イベント、紀元、トラック、イベント型のデータとその統合、紀元の補完、キャッシュ | `loadFeatureData`、`loadTaxonomy`。`events`/`gallery`/`eras`/`footprints`を返す |
| `chronicleTimeline.mjs`、`chronicleZoomScheduler.mjs` | 時間幾何、紀元の帰属、画面空間クラスタリング、ズームコミットの統合 | `dateBounds`、`eventBounds`、`eventEra`、`timelineBounds`、`clusterEvents`、`createChronicleZoomScheduler` |
| `chronicleTimeline.ts`、`chronicleSourceRows.mjs`、`[locale]/chronicle/index.astro` | タイムラインの描画、フィルタ、ズーム、リストビュー、URL同期。出典行削除の保険。データ注入 | `initTimeline`、`removeChronicleSourceRow`、`data-timeline-data` |

## トラブルシューティング

| 現象 | 考えられる原因 | 切り分け方 |
|---|---|---|
| エンティティがレジストリにあるのにポータルに出ない | 型がコレクション対応表に宣言されていない、または`editorial-article`に属する | `entityType`と対応表を突き合わせ、`entity.url`が空でないことを確認する |
| 芸人やプロジェクトがidで表示される | 参照テーブルに対象が欠けている、または関係の対象が`project`ではない | エンティティを補い、関係・宇宙の帰属・関連プロジェクトを明示的に宣言する |
| 共有リンクから`section`などのパラメータが消える | 業務コードが`location.search`を直接置き換えている | 必ず`writeDatabaseQuery`経由で書き戻す |
| 楽曲フィルタ状態が失われたように見える | 状態がハッシュにあり、バックエンドがハッシュを含まないURLでキャッシュしている | ハッシュフラグメントの`cat`、`year`、`album`、`sort`を確認する |
| 分類をすべて解除すると一覧が空になる | 明示的な空選択が`hideAll`を引き起こす | 空値（全選択）と空配列（明示的な空集合）を区別する |
| タイムラインのイベントが著しく重なる | ズームが低すぎる、精度が期間または不確定、ビン幅が変更された | ズームを上げる。サイト更新トラックは倍率16以上でなければイベント単位に描画されない |
| 追加したイベントが反映されない | ファイルが年代記ディレクトリに入っていない、日付形式が誤っている、idが重複している | 開始日は`YYYY-MM-DD`とし、idはグローバルに一意にし、再ビルド後に注入されたデータノードを確認する |
