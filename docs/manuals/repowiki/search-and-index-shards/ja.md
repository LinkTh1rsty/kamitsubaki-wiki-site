---
book: repowiki
chapter: search-and-index-shards
locale: ja
order: 5
title: "検索インデックスとシャード検索"
summary: "サイト検索を分解する。ビルド時はプリレンダリングされたJSON API、Pagefindシャードインデックス、軽量なアイデンティティインデックスが検索資産を生成し、実行時は統一エントリポイントがアイデンティティインデックス、Pagefind全文、Fuseの表記ゆれ耐性の三層リコールを編成してマージと重複排除を行う。"
---

> 本章はサイトの検索経路を分解する。ビルド時はプリレンダリングされたJSON API、Pagefindシャードインデックス、軽量なアイデンティティインデックスが協調して検索資産を生成し、実行時は`src/lib/pagefindSearch.mjs`が「インメモリのアイデンティティインデックス + Pagefind全文 + Fuseの表記ゆれ耐性」の三層リコールを編成し、idとURLでマージと重複排除を行ってからダイアログ描画に渡す。

## デュアルエンジン構成と責務の境界

サイト検索は三層の能力を重ね合わせたもの。

| 層 | 媒体 | カバー範囲 | 発火条件 | コスト |
|---|---|---|---|---|
| アイデンティティインデックス（主経路） | `/pagefind/{locale}/identity-index.json`、メモリ常駐 | 完全一致、前方一致、複数トークン含有、部分一致、表記ゆれ耐性 | 本番ビルドの既定経路 | 一度fetchした後は純粋なメモリ照合 |
| Pagefind全文 | `dist/pagefind/{locale}/`配下のシャードとWASM | タイトル、エイリアス、小見出し、説明、本文 | アイデンティティインデックスと並列実行 | シャードとfragmentを必要に応じてダウンロード |
| Fuse.js耐性 | 動的インポートされる`fuse.js/basic` | 誤字と近似表記 | アイデンティティインデックスがゼロヒットかつ長さの閾値を満たす場合 | 初めて必要になった時点で読み込み |

境界は三つ。

1. アイデンティティインデックスが完全一致のリコールを担う。本番ビルドでは`pagefindRecord`に`omitIdentityFilter: true`を渡し、identityフィルターを書かない。ソースコメントの理由は、キーを押すたびに約2172個のfilterキー（約315 KB）とCJKの100シャードをダウンロードするのを避けるため。
2. Pagefindは本文の意味的なリコールのみを担当する。クエリは常に正規化したクエリ文字列を明示的に渡し、本番経路では`engine.search(null)`を呼ばない。全シャードのダウンロードを誘発し、WASMメモリが数千件の単字ノイズで汚染されるのを避けるため。
3. Fuseはフォールバック専用。最初の二層がどちらもヒットしなかった場合のみ、アイデンティティキーへあいまい照合を行う。

統一エントリポイントは`src/lib/pagefindSearch.mjs`の`searchPagefind(engine, query, kinds, locale, options)`。UI側では`src/scripts/siteSearch.js`がまず`foldCjkSearchText`でクエリを畳み込んでから呼び出す。

```text
siteSearch.jsがクエリを畳み込む -> searchPagefind -> searchIdentityIndexとengine.searchを並列実行 -> CJK前方一致の保護 -> mergeIdentityAndPagefindResults -> ページング描画
```

## ビルド時のインデックス生成経路

検索資産はすべて`astro:build:done`フェーズで一括生成する。

1. プリレンダリングされたルート`search-index.json.ts`と`search-body.json.ts`が、localeごとにメタデータ項目とサニタイズ済みの本文マップを出力する。
2. `scripts/pagefind-integration.mjs`の`generatePagefind(directory)`が、五言語（`zh`、`zh-tw`、`zh-hk`、`ja`、`en`）の二つのJSONを並列に読み込む。
3. 言語横断の名称を集約する。`entry.id`をキーに、各言語の`title`と`identityAliases`を`crossLocaleNamesByEntity`へ蓄積する。
4. 言語ごとにインデックスを構築する。`createIndex({ forceLanguage, writePlayground: false, includeCharacters: '.' })`（`zh*`は`zh`）を呼び出し、32件ごとに`addHTMLFile(pagefindRecord(...))`を呼び、`result.errors`を一件ずつ確認する。
5. 書き出しと軽量化。`dist/pagefind/{locale}`へ`writeFiles`した後、未使用のバンドルファイル8個（三つのUIパッケージのjs/cssと`pagefind-highlight.js`、`pagefind-worker.js`）を削除し、`identity-index.json`を書き出してから`deleteIndex()`を呼ぶ。すべて完了した後は`finally`で`close()`する。
6. `scripts/pack-pagefind-fragments.mjs`がfragmentディレクトリをbase64 JSONにまとめ、元のディレクトリを削除する。

`scripts/search-index-integration.mjs`は独立した経路（プラグイン名`wiki-search-index`）。`astro:config:done`でoriginを解決し、`astro:build:done`で16並列に`dist`配下のすべての`.html`を読み取り、canonicalとインデックス可否の情報を抽出してsitemapスライスを書き出す。

```text
search-index.jsonとsearch-body.jsonをプリレンダリング -> generatePagefindが言語ごとにインデックスを構築 -> identity-index.jsonを書き出し -> packPagefindFragmentsがシャードをパッキング
```

### pagefindRecordの重みとメタデータ

`pagefindRecord(entry, body, options)`は1件のレコードをPagefindが認識できるHTMLドキュメントに変換する。重みは階層化されている。

| 断片 | 重み | 内容 |
|---|---|---|
| タイトル層（h1） | `data-pagefind-weight="7"` | 元のタイトル。必要に応じて畳み込み済みタイトルを追記 |
| エイリアス層 | `data-pagefind-weight="5"` | 重複排除したエイリアス。畳み込み済みエイリアスとコンパクト形式のエイリアスを追記 |
| 小見出し層 | `data-pagefind-weight="3"` | 重複排除したheadings。`headingKey`を追記 |
| 本文層 | 既定 | 説明（`descriptionKey`を追記）とサニタイズ済みの本文 |
| パストークン層 | `data-pagefind-weight="0.5"` | `path`または`url`から英数字以外の文字を除去したもの |

同時に`title`、`id`、`kind`（`kind`フィルターも兼ねる）、`description`、`subtitle`の五種類の`data-pagefind-meta`フィールドと、`identityPriority`ソートフィールド（artistグループが1、それ以外は0）を書き込む。`options.omitIdentityFilter`が偽の場合のみidentityフィルターの断片を追記し、候補値はタイトルとartistグループの`identityAliases`から取得し、各候補は畳み込み形式とコンパクト形式の両方で書き込む。

### CJK畳み込みと言語横断エイリアス

`src/lib/cjkSearch.mjs`の`foldCjkSearchText(value)`はビルド時と実行時で共用する。パイプラインはNFKC→小文字化→日本語の新字体と異体字のマッピング（内蔵の決定的な文字ペア表）→OpenCCによる繁体から簡体への変換（`opencc-js/t2cn`）→カタカナからひらがなへの変換→空白の畳み込み。`foldCjkChar`はハイライトのマッピング用に1文字版を提供する。ソースコメントによると、この実装によりクライアントのバンドルサイズが`opencc-js/full`の1.15 MiBから103 KBに削減され、中国語テキストに誤って日本語変換を適用して文字が破損する問題も避けられる。

畳み込み結果は元のテキストと異なる場合のみPagefindレコードへ追記し、抜粋の汚染を避ける。言語横断エイリアスは`crossLocaleNamesByEntity`を通じて注入する。同一エンティティの任意の言語におけるタイトルとアイデンティティエイリアスが、現在の言語のレコードの`aliases`と`identityAliases`にマージされるため、日本語や英語のタイトルも任意の言語のサイトから検索できる。

### アイデンティティインデックスのwire format

`buildIdentityIndexPayload(entries, locale, crossLocaleNamesByEntity)`はコンパクトな配列形式を出力する。ファイルヘッダーは`version: 1`、`schema: kamitsubaki-wiki-identity-index`、`locale`、`total`、`items`で、各行は九列。

| 添字 | フィールド | 説明 |
|---|---|---|
| 0 | `id` | 項目id（`entity:{entityId}`または`log:{entryId}`） |
| 1 | `url` | サイト内パス |
| 2 | `title` | 表示タイトル |
| 3 | `kind` | エンティティ種別または`log` |
| 4 | `priority` | 優先度ウェイト |
| 5 | `subtitle` | サブタイトル。100文字で切り詰め |
| 6 | `description` | 説明。220文字で切り詰め |
| 7 | `identityKeys` | 畳み込み済みのアイデンティティキー集合。最大24個 |
| 8 | `aliasBag` | 畳み込み済みエイリアスとサブタイトルを連結した検索バッグ。520文字で切り詰め |

`priority`はkindで決まる。`person`、`virtual-avatar`、`artist`、`unit`、`isotope`が2、`project`、`organization`、`work-release`、`live`が1、それ以外は0。タイトルまたはURLが欠けている項目はスキップする。

## 実行時の検索編成とマージ・重複排除

`searchPagefind`はまず`kinds`を`{ kind: { any: kinds } }`フィルターに変換し、空クエリの場合は空配列をただちに返す。分岐は次のとおり。

| 条件 | 挙動 |
|---|---|
| `options.identityIndex`が存在する、または`options.identityIndexUrl`がダウンロード可能 | `searchIdentityIndex(...)`と`engine.search(normalizedQuery, { filters })`を並列実行し、CJK前方一致の保護とマージ・重複排除を行う |
| アイデンティティインデックスが利用できない（単体テスト用の最小Pagefindインデックスなど） | まず通常の`engine.search`を実行し、`engine.filters()`を読み取る。identityフィルターキーが存在する場合は`engine.search(null, { filters: { ...filters, identity: normalizedQuery }, sort: { identityPriority: 'desc' } })`で厳密に絞り込む。それでも結果が無く、全文でも結果が得られない場合は`legacyFuzzyIdentities`にフォールバックする |

`loadIdentityIndex(identityIndexUrl)`はfetchのPromiseをモジュールレベルの`Map`にキャッシュする（同一オリジンの資格情報を使用し、失敗時は`null`を返す）。`hydrateIdentityIndex(payload)`はレコードを復元し、`recordsByKey`の逆引きテーブルと遅延生成のFuseインスタンス（`includeScore`、`ignoreLocation`、`threshold: 0.5`）を構築し、`titleKey`（最初のアイデンティティキー、欠けている場合は畳み込み済みタイトルにフォールバック）と`haystack`（`titleKey` + すべてのアイデンティティキー + エイリアスバッグ）を導出する。

**CJK前方一致の保護**：アイデンティティインデックスがゼロヒットでPagefindに結果がある場合、`[a-z0-9]{4,}`でラテントークンを抽出し、先頭二つのトークンで引用符付きの再検索を行う。いずれかのトークン検索が空であればPagefindの結果を破棄し、前方一致の切り詰めによって長い語が先頭一字や先頭二文字に退化することによるノイズを防ぐ。

**マージと重複排除**：`mergeIdentityAndPagefindResults(identityResults, pagefindResults, identityByUrl)`は`seenIds`と`seenUrls`を保持する。アイデンティティ結果はidとURLの二重で重複排除して先頭に並べ、Pagefind結果はidのみで即座に重複排除し、URLレベルの重複は遅延評価の`data()`内で判定する。`meta.id`が`seenIds`に既に存在するか、`url`がアイデンティティ結果のURL集合に一致する場合、`__duplicate: true`を持つコピーを返してUI層でスキップさせる。legacy経路では末尾で一度だけidの重複排除を行う。

### アイデンティティインデックスの五段階スコアリング

`searchIdentityIndex(index, foldedQuery, kinds = null, limit = 36)`は各レコードを順に判定し、ヒットした時点で打ち切る。

| 段階 | 条件 | スコア | tier |
|---|---|---|---|
| タイトル完全一致 | `titleKey`がクエリまたはそのコンパクト形式と等しい | 1200 + priority×90 | 3 |
| アイデンティティキー完全一致 | いずれかのアイデンティティキーがクエリまたはそのコンパクト形式と等しい | 1050 + priority×90 | 3 |
| タイトル前方一致 | `titleKey`がクエリで始まる | 760 + priority×60 − min(80, titleKeyの長さ) | 2 |
| アイデンティティキー前方一致 | いずれかのアイデンティティキーがクエリで始まる | 680 + priority×55 | 2 |
| 複数トークン含有 | トークン数が1より大きく、すべてのトークンがタイトル／アイデンティティキーまたは`haystack`に見つかる | 540 + titleHits×70 + priority×35 | 2 |
| タイトル部分一致 | クエリ長≥2かつ`titleKey`がクエリを含む | 460 + priority×40 − min(60, titleKeyの長さ) | 1 |
| アイデンティティキー部分一致 | クエリ長≥2かついずれかのアイデンティティキーがクエリを含む | 400 + priority×30 | 1 |

コンパクト形式は`compactSearchToken`が生成する。文字間および語末のドットを削除し、`V.W.P`と`VWP`を等価にする。

**表記ゆれ耐性**：上記の段階がすべてゼロヒットで、クエリに空白が含まれず、長さの閾値（純粋なCJKは2文字以上、それ以外は4文字以上）を満たす場合のみ、Fuseでアイデンティティキー集合を検索する。閾値は長さに応じて`(文字数 ≥ 9 ? 2 : 1) / 文字数`と厳しくなり、最大12件を取得してidで重複排除し、最終スコアは`300 + round((1 − score) × 120) + priority × 40`、tierは1となる。

並び替えはスコアの降順で、同点の場合はタイトル長の昇順、次に辞書順とし、最後に`limit`で切り詰める。返却される項目は軽量ハンドルで、`id`、`url`、`score`、`matchTier`、`source: 'identity'`を含み、`data()`はキャッシュ済みオブジェクト（`url`、空の`excerpt`、`meta`のid/title/kind/description/subtitle）を返す。Pagefindのシャードに再び触れる必要はない。

## 結果の表示：ハイライト、スニペット、ページング

`src/scripts/siteSearch.js`は統一された結果配列をダイアログの内容として描画する。

- **ハイライト**：`findFoldedHighlightRanges(source, query, foldText, foldChar)`が元の文字列を1文字ずつ畳み込み、各畳み込み文字に対応する元のUTF-16オフセットを記録し、重複排除して長さの降順に並べたトークンを全走査して、ヒット区間を元のスライスへ写し戻して重なりをマージする。`appendHighlightedText`はそれに基づいてテキストノードとmarkノードを挿入し、ヒットが無い場合は`textContent`を直接設定する。
- **スニペット選択**：`chooseResultSnippet`は説明と抜粋のどちらかを選ぶ。片方しかない場合はその値を採用し、両方ある場合はトークンが「タイトル + 説明」にヒットすれば説明、そうでなければ抜粋にヒットすれば抜粋を採用し、最終的に説明へフォールバックする。
- **ページング**：`showNext`は毎回12件を取得して`await result.data()`し、`__duplicate`をスキップし、`renderedUrls`で正規化パスによる重複排除を行ってから追記する。「もっと見る」の文言には表示済み件数と総数が含まれ、表示し終わると非表示になる。
- **件数文言**：`resultCount(copy, count)`は`singular|plural`テンプレートに対応する（英語は`{count} result|{count} results`）。
- **パス正規化**：`searchResultPath(url)`は`https://kamitsubaki.wiki`を基準に`pathname + search + hash`を解決し、失敗時は`#`にフォールバックする。

## ショートカットとダイアログの操作

`src/lib/searchShortcut.mjs`はプラットフォーム差のみを扱い、イベントはバインドしない。`isApplePlatform({ platform, userAgent })`は`/mac|iphone|ipad|ipod/i`で判定し、`getSearchShortcut`は`⌘K`または`Ctrl+K`を返し、`formatShortcut`は非Appleプラットフォームで`⌘`を`Ctrl`に、`⇧`を`Shift`に置き換える。`siteSearch.js`は起動時にすべての`data-search-shortcut`要素へ書き込む。

ダイアログの挙動の要点：

- 開く：`data-search-open`トリガー、`Cmd/Ctrl + K`、または`query`／`kind`の詳細を伴う`wiki:open-search`イベント。
- キーボード：フォーカスが入力欄にある間、`ArrowDown`／`ArrowUp`が`aria-activedescendant`を巡回切り替えし、`Enter`がクリックを発火し、`Escape`が閉じる。IMEの変換中（`isComposing`）は反応しない。
- デバウンス：`input`は70ミリ秒、`compositionend`は50ミリ秒遅延する。検索のたびに`queryGeneration`をインクリメントし、期限切れのバッチと期限切れの記事結果は破棄する。
- カテゴリ絞り込み：`[data-search-kind]`ボタンが`activeKind`を設定し（`all`は絞り込みなしとみなす）、検索時に`searchKindGroups[activeKind]`でkind配列へ展開する。
- ウォームアップとキャッシュ：`warmSearchEngine(locale)`は開く際にアイデンティティインデックス、エンジン、CJKモジュールを並列にプリフェッチする。`loadEngine(locale)`はエンジンのPromiseを`Map`にキャッシュし（失敗時は再試行できるようキャッシュを破棄する）、`loadCjkHelpers()`は畳み込みモジュールを遅延インポートし、失敗時は`normalizeSearchText`と1文字NFKC畳み込みへ降格する。
- 閉じるアニメーションは既定で190ミリ秒、`prefers-reduced-motion`では0で、閉じた後にフォーカスを復元し、スクロールロックを解放する。

`searchKindGroups`は八つのUIグループからkindへのマッピングを定義する。artistは`virtual-avatar`、`software-voice`、`person`、`unit`、`artist`に対応し、songは`work-track`、`song`、albumは`work-release`、`album`、liveは`live-event`に対応し、project、lore（`lore-concept`）、organization、logはそれぞれ同名または近似のkindに対応する。

静的インデックスは実行時に公開されるコラム記事をカバーしていないため、`searchDynamicArticles(query, locale, apiBase, signal)`が補完する。`{apiBase}/api/articles?locale={contentLocale}&q={query}&offset=0`（`zh*`は`zh`）をリクエストし、タイムアウトは`AbortSignal.timeout(3500)`と外部signalを組み合わせて制御し、最大4件を取得して`/{locale}/articles/read/{id}/`のパスと`kind: 'article'`にマッピングする。カテゴリが未選択か`log`を選択した場合にのみ発火し、描画はノンブロッキング。ローカルのヒットが先に出て、記事の結果が後から追記される。ベースURLは`PUBLIC_AI_OBSERVER_API_BASE`から取得し、既定値は`https://api.kamitsubaki.wiki`。

## シャードのパッキングとローカル開発用ミドルウェア

`scripts/pack-pagefind-fragments.mjs`はCloudflare Pagesのファイル数と単一ファイルサイズの制限を解消する。fragment名を`^(?:zh|ja|en)_([a-f0-9]{7,64})\.pf_fragment`（行末アンカー付き）で照合し、一致しない場合はエラーを投げる。ハッシュの先頭2文字をパックのキーとし、生のバイト列をbase64に変換して`dist/pagefind-packs/{locale}/{hash2}.json`に書き込む。単一パックが1 MiBを超える場合はレスポンス予算エラーを投げる。すべての代替パックを書き終えてから元のfragmentディレクトリを削除し、`{ fragments, packs }`の件数を返す。

`scripts/local-pagefind-plugin.mjs`は`wiki-local-pagefind`という名前のViteプラグインを登録し、`configureServer`と`configurePreviewServer`に同一のミドルウェアをマウントする。`/pagefind/`で始まるパスのみを遮断し、`..`セグメントを含む場合は400を返す。まず`dist`の静的ファイルを読み、見つからない場合は`/pagefind/{locale}/fragment/{name}`のパターンに従って対応するパックからbase64のfragmentを復号して返し、それでも見つからない場合はAstroの既定ハンドラへ渡す。Content-Typeは拡張子で設定し（`.js`、`.json`、`.wasm`、それ以外は`application/octet-stream`）、一律で`Cache-Control: no-store`とする。`dist`を直接読むため、ローカルプレビューは完全なビルド成果物に依存する。

## プリレンダリング検索APIのフィールド一覧

`src/pages/[locale]/search-index.json.ts`（`prerender: true`、`supportedLocales`から静的パスを生成）が返す内容：

| フィールド | 型 | 説明 |
|---|---|---|
| `version` | number | 固定で1 |
| `schema` | string | `kamitsubaki-wiki-search-index` |
| `generatedAt` | string | ISOタイムスタンプ |
| `stats` | object | `total`、`byLocale`、`byKind` |
| `entries` | array | 項目の配列 |

項目の本体は`src/lib/entityIndex.mjs`の`buildEntityIndex(locale)`から取得する（レジストリをキーとするWeakMapキャッシュ、`locale::origin`によるメモ化）。ルート側は軽量化のため`text`、`sections`、`relatedIds`を除去し、さらに`logs`コレクションのうち現在のlocaleに属する項目（idは`log:{entryId}`の形式）を追記する。各項目は`id`、`title`、`aliases`、`identityAliases`、`path`、`url`、`entityId`、`translationKey`、`locale`、`kind`、`subtitle`、`year`、`artists`、`description`、`headings`、`image`と、畳み込み済みの`titleKey`、`aliasKey`、`descriptionKey`、`headingKey`を含む。`subtitle`は最大二つの関連アーティスト名と年を連結して構成し、`identityAliases`には複合タイトルの分割、ローマ字、rubyの読みを追加で収録する。

`src/pages/[locale]/search-body.json.ts`は`version`、`schema`（`kamitsubaki-wiki-search-body`）、`generatedAt`、`locale`と`bodies`を返す。エンティティは`entity:{entityId}`をキーとし、値は畳み込み済みの`text`。ログは`log:{entryId}`をキーとし、値は「フラット化したメタデータ + 本文」を`cleanIndexText(..., 1100)`でサニタイズしてから畳み込んだテキスト。両ルートのレスポンスヘッダーは`Content-Type: application/json; charset=utf-8`と`Cache-Control: public, max-age=300, s-maxage=3600`。

`src/lib/searchIndex.mjs`は共用の純粋関数を提供する。`flattenIndexMetadata`（再帰的にフラット化し、`license`、`theme`、`officialLinks`、`featuredEntries`は無視）、`cleanIndexText`（front matter、コードフェンス、テンプレート構文、HTMLタグ、リンクの括弧、タイムスタンプ、表の区切り線を除去、上限7000文字）、`extractIndexSections`（最大16小節、220文字の抜粋）、`extractIndexHeadings`（最大24見出し）、`buildIndexAliases`（名称、複合タイトルの分割、ローマ字、アーティスト、型番、エイリアス、出演者、制作スタッフ、タグ、ジャンル、SEOキーワードを集約、1件あたり上限160文字で小文字化して重複排除）、`buildIndexDescription`（作者の説明を優先し、無ければ24文字以上の最初の段落へフォールバック）、`buildIndexStats`、`slugifyHeading`。`src/lib/searchMetadata.mjs`は`productionOrigin`、`absoluteUrl`、`buildSearchAlternates`、`buildPageStructuredData`、`serializeStructuredData`を提供する。

インデックスの更新はビルド時の全量更新。`wiki-pagefind`は`astro:build:done`で`Pagefind public records`と`Pagefind fragment packs`を出力し、`wiki-search-index`は`Sitemap generated for N canonical, indexable pages.`を出力する。プリレンダリングされた成果物ということは、内容を編集した後に完全な再ビルドを行わないと新しいインデックスは生成されず、キャッシュヘッダーは鮮度だけに影響する。sitemapは5000件ごとに`sitemap-N.xml`へ分割し、`sitemap.xml`のインデックスは二つの動的サイトマップを追加で列挙する。`readSearchPage`は`noindex`／`none`が無く、`refresh`による遷移が無く、canonicalが存在し、そのoriginとパスがページと一致し、クエリ文字列とアンカーが付かないことを要求する。現在、単一ファイルの増分書き込みは無い。増分を導入するには、エンティティインデックス層に変更ハッシュの比較を追加し、影響を受ける`bodies`キーだけを再構築する必要がある。

## コンポーネント責務一覧

| モジュール / パス | 主な責務 | 主な入出力または依存 |
|---|---|---|
| `scripts/pagefind-integration.mjs` | Pagefindインデックスの構築、不要リソースの削減、アイデンティティインデックスの書き出し | 2つのプリレンダリングJSONを読み取る。`pagefind`、`siteSearch.mjs`、`cjkSearch.mjs`、`searchIdentity.mjs`に依存 |
| `scripts/pack-pagefind-fragments.mjs` | fragmentを1 MiB以下のbase64 JSONにパッキングし、元のディレクトリを削除 | `dist/pagefind/{locale}/fragment`を読み取る。`dist/pagefind-packs/{locale}/{hash2}.json`を書き出す |
| `scripts/local-pagefind-plugin.mjs` | 開発とプレビュー用の`/pagefind/`ミドルウェア、fragmentの展開に対応 | `dist`とパックディレクトリを読み取る。レスポンスに`no-store`を付与 |
| `scripts/search-index-integration.mjs` | インデックス可否の判定、sitemapスライスとインデックスの生成 | `dist/**/*.html`を読み取る。`searchMetadata.mjs`に依存 |
| `scripts/eval-search-harness.mjs` | リコール、ゼロ件、シャード予算（≤25）、サイズ回帰 | `pnpm eval:search`。`dist`を読み取る |
| `src/lib/pagefindSearch.mjs` | デュアルエンジンの編成、CJK前方一致の保護、マージと重複排除、アイデンティティインデックスのキャッシュ | `searchPagefind`、`loadIdentityIndex`をエクスポート |
| `src/lib/searchIdentity.mjs` | アイデンティティインデックスの構築とハイドレーション、五段階スコアリング検索 | `buildIdentityIndexPayload`、`hydrateIdentityIndex`、`searchIdentityIndex`、`compactSearchToken`をエクスポート |
| `src/lib/cjkSearch.mjs` | CJK畳み込み：NFKC、日本語異体字、繁体から簡体、カタカナからひらがな | `foldCjkChar`、`foldCjkSearchText`をエクスポート。`opencc-js/t2cn`に依存 |
| `src/lib/searchIndex.mjs` | テキストのサニタイズ、エイリアスと説明の抽出、見出しと小節の抽出、統計 | `flattenIndexMetadata`、`cleanIndexText`、`extractIndexSections`、`extractIndexHeadings`、`buildIndexAliases`、`buildIndexDescription`、`buildIndexStats`をエクスポート |
| `src/lib/searchMetadata.mjs` | origin、絶対URL、代替リンク、構造化データのシリアライズ | `productionOrigin`、`absoluteUrl`、`buildSearchAlternates`、`buildPageStructuredData`、`serializeStructuredData`をエクスポート |
| `src/lib/searchShortcut.mjs` | プラットフォームのショートカット判定と文言のフォーマット | `isApplePlatform`、`getSearchShortcut`、`formatShortcut`をエクスポート |
| `src/lib/siteSearch.mjs` | kindのグループ化、テキストの正規化、結果パスの解決 | `searchKindGroups`、`normalizeSearchText`、`searchResultPath`をエクスポート |
| `src/lib/entityIndex.mjs` | エンティティレジストリから検索項目を生成 | `buildEntityIndex`をエクスポート。`entityRegistry.mjs`に依存 |
| `[locale]/search-index.json.ts`と`search-body.json.ts` | プリレンダリングされたメタデータインデックスと本文マップAPI | それぞれ`entries`と`bodies`を出力 |
| `src/scripts/siteSearch.js` | ダイアログ制御：読み込み、検索、ハイライト、ページング、キーボード、動的記事 | `pagefindSearch.mjs`、`siteSearch.mjs`、`searchShortcut.mjs`、`icons.mjs`、`loadingStatus.mjs`、`modalScroll.mjs`、`articleCopy.mjs`に依存 |
| `src/components/SiteSearch.astro` | ダイアログの構造、多言語文言、結果種別のラベル | `data-copy`経由で`resultCountTemplate`と`resultKinds`を受け取る |

## トラブルシューティング

| 症状 | 考えられる原因 | 切り分け方法 |
|---|---|---|
| 検索結果がまったく出ない | アイデンティティインデックスが404、エンジンの読み込みに失敗 | `loadIdentityIndex`のPromiseと`identityIndexByKey`キャッシュを確認し、`identity-index.json`と`pagefind.js`にアクセスできるか確認する |
| 結果がすべて1文字や短い前方一致のノイズになる | CJKの前方一致切り詰めフォールバックが捕捉されていない | アイデンティティインデックスがゼロヒットのとき、ラテントークンの引用符付き再検索の分岐が効いているか確認する |
| アイデンティティ結果と全文結果が重複する | マージと重複排除が機能していない | `seenIds`、`seenUrls`、`__duplicate`フラグとUI側のスキップ処理を確認する |
| 表記ゆれ耐性が効かない | クエリに空白が含まれる、または長さの閾値を満たしていない | 純粋なCJKは2文字以上、それ以外は4文字以上という閾値と閾値の計算式を照合する |
| ビルドが`Pagefind index unavailable`を投げる | `createIndex`がエラーを返した、またはインデックスオブジェクトが無い | 連結されたエラー出力を確認し、`includeCharacters`と`forceLanguage`を確認する |
| ビルドが`Unexpected Pagefind fragment name`を投げる | fragment名が正規表現に一致しない | 「言語プレフィックス + 7〜64桁の16進ハッシュ + `.pf_fragment`」の命名規則と照合する |
| ビルドが`Pagefind pack exceeds its response budget.`を投げる | 単一パックが1 MiBを超えている | 同一ハッシュプレフィックス配下のfragment数を減らす |
| 開発またはプレビューでfragmentが見つからない | ミドルウェアがマウントされていない、または`dist`がビルドされていない | `localPagefind()`が両方のフックに登録され、`dist/pagefind-packs`が存在するか確認する |
| ショートカットが`⌘`ではなく`Ctrl`と表示される | プラットフォーム判定が一致していない | 渡している`navigator.platform`と`userAgent`を確認する |
| ハイライトが効かない | CJK畳み込みモジュールの読み込みに失敗、またはクエリが空 | `loadCjkHelpers`が`normalizeSearchText`に降格していないか確認する |
| カテゴリ絞り込み後に結果が空になる | 渡したkindが項目の実際のkindと一致していない | `searchKindGroups`と項目の`kind`（エンティティは`entityType`、ログは`log`）を照合する |
| 内容更新後も本番が古い結果のまま | 再ビルドしていない、またはキャッシュが期限切れになっていない | 完全なビルドが完了しているか確認し、キャッシュの有効期限を待つ |
| 評価スクリプトがシャード予算超過を報告する | クエリが広い照合に退化している | `pnpm eval:search`を実行して各ケースの`newShards`を確認する |
