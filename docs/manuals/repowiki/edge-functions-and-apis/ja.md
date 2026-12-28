---
book: repowiki
chapter: edge-functions-and-apis
locale: ja
order: 9
title: "エッジ関数とAPIリファレンス"
summary: "Cloudflare Pages Functionsによる記事とコミュニティのSSR、動的サイトマップ、Pagefindフラグメント、Pages側のプリレンダリングJSONエンドポイント、そしてAIインデックスとストリーミング問答の実装と呼び出し契約を分解する。"
---

> 本章はリファレンスマニュアルの体裁で、エッジ関数のフック、動的サイトマップ、Pagefindフラグメント、PagesのJSONエンドポイント、AI機能のそれぞれについて、パス、引数、レスポンスフィールド、キャッシュ安全ポリシーを列挙する。フロントエンドはJSONのみを消費する。

## 実行時の境界とレイヤー

Astroの静的出力にCloudflare Pages Functionsを重ねた構成。実行時に`functions/**`は`https://api.kamitsubaki.wiki`と`env.ASSETS`にアクセスし、`src/pages/**/*.json.ts`の`GET: APIRoute`はビルド時にJSONスナップショットを出力する。隔離された開発環境では、`workspaceBoundary()` が CSP を設定し、動的ルートをローカル API に接続する。`scripts/audit-online-build.mjs` はビルド後に公開ページの API 接続先とエディター設定を検証する。Nodeは`>=24.22.1 <25`。以下の正規表現は文字列全体にマッチし、`{locale}`は`zh`/`zh-tw`/`zh-hk`/`ja`/`en`のいずれか。

### エンドポイント一覧表

注記がない限りすべて`GET`。
| エンドポイント/ルート | メソッドまたは発火方式 | 責務 | 主要な引数 |
| --- | --- | --- | --- |
| `/{locale}/articles/read/` | GET `onRequestGet` | `id`が正当なら301、そうでなければフォールバック | `id`、`^[a-z0-9-]{1,120}` |
| `/{locale}/articles/read/{id}/` | GET `onRequestGet` | 記事のSSR HTML | `locale`、`id` |
| `/{locale}/community/activities/{id}/` | GET `onRequestGet` | アクティビティのSSR。`apply`/`read`は静的 | `locale`、`id`；kind=`activity` |
| `/{locale}/community/series/{id}/` | GET `onRequestGet` | シリーズのSSR。`read`は静的 | `locale`、`id`；kind=`series` |
| `/articles-dynamic-sitemap.xml` | GET `onRequestGet` | 記事sitemap v0.9 | 内部`offset` |
| `/community-dynamic-sitemap.xml` | GET `onRequestGet` | アクティビティ/シリーズのsitemap v0.9 | 内部`offset` |
| `/pagefind/{locale}/fragment/{name}.pf_fragment` | GET / HEAD `onRequest` | パックをデコードしてフラグメントのバイト列を返す | `locale`、`name` |
| `/{locale}/search-index.json` | GET プリレンダリング | 軽量検索インデックス | `locale` |
| `/{locale}/search-body.json` | GET プリレンダリング | 全文畳み込みキー | `locale` |
| `/{locale}/catalog-index.json` | GET 静的パス | カタログのエンティティと関係 | `locale` |
| `/{locale}/article-entities.json` | GET 静的パス | 記事サイドバーのエンティティ | `locale` |
| `/{locale}/article-links.json` | GET 静的パス | 内部リンクの解決と降格リダイレクト | `locale` |
| `/{locale}/missing-data.json` | GET 静的パス | コンテンツ品質監査のチェックリスト | `locale` |
| `/{locale}/home-catalog.json` | GET プリレンダリング | トップページ表紙ウォールのカタログ | `locale`、`defaultLocale`へフォールバック |
| `/{locale}/game-index.json` | GET 静的パス | ゲーム専用エリアの項目 | `locale` |
| `/{locale}/editor-catalog.json` | GET プリレンダリング | エディターの項目ピッカー | `locale`、不正時は`zh`へフォールバック |
| `/{locale}/editor-source/{collection}/{bucket}.json` | GET プリレンダリング | バケット単位でソースを読み込む | `collection`、`bucket` 0–7 |
| `/{locale}/dashboard/announcements.json` | GET プリレンダリング | お知らせ一覧 | `locale`；devではdraftを含む |
| `/{locale}/dashboard/announcements/{id}.json` | GET `getStaticPaths` | お知らせ単体 | `id`=`translationKey`または`entry.id` |
| `/ai-index.json` | GET プリレンダリング | AIインデックスのマニフェスト + v2互換エントリ | なし |
| `/ai-index/{locale}/{collection}.json` | GET プリレンダリング | 言語 × 知識ドメインのシャード | `locale`、`collection` |
| `/ai-index/{locale}/graph.json` | GET プリレンダリング | 観測者グラフのノード | `locale` |
| `/chronicle/catalog.json` | GET プリレンダリング | 年表の公開メタデータ | なし |
| `/{locale}/gallery/` | フロントエンドページ、JSONエンドポイントではない | `data-api`が上流のギャラリーAPIを指す | `data-gallery`、`data-api`、`data-image-origin`、`data-locale`、`data-copy` |

### 関数とルートの責務対応表

| モジュール/パス | 中核の責務 | 主要な入出力または依存 |
| --- | --- | --- |
| `functions/[locale]/articles/read/index.js` | `Response.redirect(..., 301)`または静的フォールバック | `{request, env, params}`；`env.ASSETS.fetch(request)` |
| `functions/[locale]/articles/read/[id].js` | `renderArticlePage` → `onRequestGet` | `functions/_shared/articlePage.mjs` |
| `functions/[locale]/community/activities/[id].js` | `apply`/`read`は静的プロキシ、それ以外は`renderCommunityPage(context, 'activity')` | 同期的な三分岐、IOなし |
| `functions/[locale]/community/series/[id].js` | `read`は静的プロキシ、それ以外は`renderCommunityPage(context, 'series')` | `functions/_shared/communityPage.mjs` |
| `functions/pagefind/[locale]/fragment/[name].js` | メソッド/正規表現の検証、パックの特定、Base64デコード | `onRequest({request, env, params})`；`env.ASSETS.fetch` |
| `functions/_shared/articlePage.mjs` | `renderArticlePage`、`articleSitemap`；`apiBase`、`canonical`、`escape`/`xml`、`noStore`、`errorCopy`、`renderErrorPage` | `src/lib/articleReaderPresentation.mjs`、`src/lib/articleMarkdownRenderer.mjs` |
| `functions/_shared/communityPage.mjs` | `renderCommunityPage`、`communitySitemap`、`unavailablePage` | `micromark`、`micromark-extension-gfm` |
| `src/pages/[locale]/search-index.json.ts`、`search-body.json.ts` | インデックスv1と全文キーv1 | `src/lib/searchIndex.mjs`、`src/lib/contentSource.mjs` |
| `src/pages/[locale]/catalog-index.json.ts`、`article-entities.json.ts`、`article-links.json.ts`、`missing-data.json.ts` | 四種類のエンティティスナップショット | `getEntityRegistry`、`src/lib/entityRegistry.mjs`、`src/lib/entityLabels.mjs` |
| `src/pages/ai-index.json.ts`、`src/pages/ai-index/[locale]/[collection].json.ts` | AIマニフェストとシャード | `src/lib/aiIndex.mjs`、`src/lib/searchIndex.mjs` |
| `scripts/pack-pagefind-fragments.mjs` | フラグメントをパックインデックスに集約し元ディレクトリを削除する | `packPagefindFragments(directory, locales)` → `{fragments, packs}` |


## 呼び出し経路とリクエスト順序

記事閲覧リクエストの順序：

1. `/{locale}/articles/read/?id={slug}`が`functions/[locale]/articles/read/index.js`の`onRequestGet`にヒットする。
2. `id`が`^[a-z0-9-]{1,120}`にマッチ → 301、`Location=/{locale}/articles/read/{encodeURIComponent(id)}/`。そうでなければ`env.ASSETS.fetch(request)`。
3. パス形式のURLが`functions/[locale]/articles/read/[id].js`にヒット → `renderArticlePage({request, env, params})`。
4. IOなしの検証で`locale ∈ {'zh','zh-tw','zh-hk','ja','en'}`とidの正規表現を確認し、失敗すれば404エラーページ。
5. `source = locale.startsWith('zh') ? 'zh' : locale`；`{apiBase}/api/articles/items/{encodeURIComponent(id)}?locale={source}`へリクエスト、`Accept: application/json`、`AbortSignal.timeout(10000)`。
6. リモートが404 → 404エラーページ。それ以外の非2xx、タイムアウト、JSON例外、`article`/`title`/`body`の欠落 → `catch` → 503エラーページ。
7. `env.ASSETS.fetch(new Request(new URL('/{locale}/articles/read/', request.url)))`；`asset.ok`が偽、または`env.ASSETS`が無い → 503。
8. 関数型のコールバックが`<title>`、description、robots、canonical、OG/Twitter、LD+JSON、`data-article-id`、`h1`、`data-article-meta`、`data-article-summary`、`data-article-body`、および`hreflang`リンクを置き換える。
9. `200 text/html; charset=utf-8` + `noStore`；`articleHTML`と`articleMetaHTML`が本文とメタ情報を出力する。

```text
ブラウザ -> functionsエントリ -> _sharedレンダラー -> リモートAPI -> env.ASSETSテンプレート -> metaと本文の注入 -> ブラウザ
```


## 記事の読み取りとサーバーサイドルーティング


| グループ | フィールド/引数 | 位置 | 規則と挙動 |
| --- | --- | --- | --- |
| リダイレクトリクエスト | `id` | query、任意 | 長さ1–120、小文字英数字とハイフンのみ。大文字と記号は不可 |
| SSRリクエスト | `params.locale` | path | 五言語のホワイトリスト；`zh*`は`source='zh'`へ写像 |
| SSRリクエスト | `params.id` | path | `^[a-z0-9-]{1,120}`；失敗時は404 |
| SSRリクエスト | `Accept` / `signal` | ヘッダー/オプション | `application/json` / `AbortSignal.timeout(10000)` |
| リモートレスポンス | `summary` | string、任意 | 欠落時は`body`からタグとMarkdown記号を除去し、空白を圧縮して先頭180字で切る |
| リモートレスポンス | `author` / `publishedAt` / `updatedAt` | 任意 | LD+JSONの`author.name`は`Kamitsubaki Wiki`へフォールバック |
| リモートレスポンス | `fallback` | boolean、任意 | 真の場合、canonicalは`zh`ロケール（`canonical('zh', id)`）に強制される |
| 成功レスポンス | `Content-Type` / `Cache-Control` | ヘッダー | `text/html; charset=utf-8` / `no-store` |

| テンプレートアンカー | 注入する内容 |
| --- | --- |
| `<link rel="canonical">` | `canonical(fallback ? 'zh' : locale, id)`；サイトルートは`https://kamitsubaki.wiki` |
| `og:type` / `og:title` / `og:description` / `og:url` | `article` / `displayTitle` / `summary` / url |
| `application/ld+json` | `@type: Article`、`headline`、`description`、`url`、`author`、`datePublished`、`dateModified`、`inLanguage`；`<`は`\u003c`へエスケープ |
| 旧版の`/{locale}/articles/`リンク | `hreflang`のみを持つアンカーを`/{locale}/articles/read/{id}/`へ書き換える |
| `<article data-article-body>` | 開始タグに`data-article-ssr="true"`を付与し、内部は`articleHTML(article.body, locale)` |

`errorCopy(locale, status)`は404/503のみを対象とし、`title`、`body`、`back`を返す。不正な言語は`zh`へ降格し、エラーページは`noindex`を含む。

| 言語判定 | 404タイトル / 戻り先 | 503タイトル / 戻り先 |
| --- | --- | --- |
| `en` | Article not found / Back to articles | Article temporarily unavailable / Back to articles |
| `ja` | 記事が見つかりません / 記事一覧に戻る | 記事を読み込めませんでした / 記事一覧に戻る |
| `zh-tw` / `zh-hk` | 找不到這篇文章 / 返回文章專欄 | 文章暫時無法載入 / 返回文章專欄 |
| 既定（`zh`を含む） | 找不到这篇文章 / 返回文章专栏 | 文章暂时无法加载 / 返回文章专栏 |


## コミュニティのアクティビティとシリーズAPI


| 段階 | 表明または動作 |
| --- | --- |
| 早期失敗 | `languages.includes(locale)`かつ`/^[-a-z0-9]{1,100}/.test(id)`、そうでなければ`404 Not found` + `noStore` |
| リモートリクエスト | `GET {apiBase}/api/community-activities/{kind==='series'?'series/':'items/'}{encodeURIComponent(id)}`；`Accept: application/json`、`AbortSignal.timeout(10000)` |
| ドキュメント | `doc = data.series \|\| data.activity` |
| テンプレート | `/{locale}/community/{series\|activities}/read/`；失敗時は`503 Project template unavailable` |
| ローカライズ | `doc.sourceLocale === 'zh'`かつ繁体ターゲットの場合は`convertChineseValue`、それ以外は`String(v \|\| '')` |
| 本文 | `micromark` + `gfm()` + `gfmHtml()`、`allowDangerousHtml:false`、`allowDangerousProtocol:false` |

### リクエスト/レスポンスのフィールド表（コミュニティ詳細）

| グループ | フィールド | 説明と制約 |
| --- | --- | --- |
| パス入力 | `params.locale` / `params.id` | 五言語；`[-a-z0-9]`で長さ1–100；`apply`/`read`は予約語 |
| リモート | `doc.title` / `body` / `summary` | タイトル、GFM本文、要約。`value()`を経由 |
| リモート | `organizer`、`organizerUrl`、`edition`、`updatedAt`、`changeNote`、`originalSchedule`、`locationPrecision`、`status` | factsの項目；`updatedAt`は先頭10文字で切る |
| リモート | `doc.poster` / `doc.media[]` | 表紙または`role==='poster'`；`media`は`src`、`alt`、`author`、`sourceTitle`、`sourceUrl`を含む |
| コレクション | `data.points[]` | `label`、`type`、`schedule`；`timed`は`data-community-local-time`を生成する |
| レスポンスマーカー | `data-community-document` / `data-community-id` / `data-community-rendered` / `data-community-has-points` | `activity`または`series`、エスケープ済みid、`true`、有効な日程ポイントの有無 |

| 能力 | アクティビティ | シリーズ |
| --- | --- | --- |
| `poster` / `facts` | 位置は`activityDetailMarkup`が決める；主催者、タイムゾーン（終日）、場所 | トップの表紙；主催者、タイムゾーン、精度と場所、回数、更新日時、変更説明、元の日程 |
| `schedule` / `points` | 日程パネルと「現地時間」の行；ポイントをスキップした場合は詳細コンポーネントが引き継ぐ | タイムゾーン表示；締切日時のタイムラインと現地時間のノード |
| `editions`カードグリッド | なし | 「現在有効な版」+ すべての版のカード |
| ナビゲーションとOG | 参加エントリ、ノート節、ICSエクスポート、`og:type=article` | 号のアーカイブとアクティビティカード、`og:type=website` |

メタ情報は「存在すれば置換、欠落していれば`</head>`の前に追加」：OGは`og:title`/`og:description`/`og:url`/`og:type`/`og:image`；Twitterは`twitter:card`（表紙があれば`summary_large_image`）、`twitter:title`、`twitter:description`。`hreflang`は`zh-Hans-CN`、`zh-Hant-TW`、`zh-Hant-HK`を写像してcanonicalを書き換える。本文の経路：`value(doc.body)` → micromark GFM → `<img>`を`doc.media`と照合 → `galleryPreviewMarkup`（192/480/960） → 外部リンクに`target="_blank" rel="noopener noreferrer"`を補完 → `safeActivityUrl`/`escape`でフィルタし、非HTTP(S)は破棄。
ICSには空でない`data.points`、`doc.schedule.kind !== undated`、`<a data-community-export hidden>`のプレースホルダーが必要で、リンクは`{apiBase}/api/community-activities/items/{id}/calendar.ics?locale={locale}`。`unavailablePage`の404/503は`no-store`、`nosniff`、`noindex,nofollow`を伴い、503はリトライリンクを追加して`data-community-correct`/`data-community-export`を隠し、コンテンツ領域は`data-community-unavailable="true"`を持てる。

## 動的Sitemap API


| フィールド / 次元 | 記事Sitemap | コミュニティSitemap |
| --- | --- | --- |
| 取得元API | `/api/articles/sitemap?offset={n}` | `/api/community-activities/sitemap?offset={n}` |
| `row.id` | `^[a-z0-9-]{1,120}`、不正なものは黙ってスキップ | `^[-a-z0-9]{1,100}`、不正なものは例外 → 503 |
| 分類フィールド | `row.locale` ∈ `zh`/`ja`/`en` | `row.kind` ∈ `activity`/`series` |
| 日時フィールド | `updatedAt`、先頭10文字が`YYYY-MM-DD`にマッチした場合のみ`<lastmod>`を書く | `updated_at.slice(0,10)`、形式検証なし |
| 言語展開 | `zh` → `zh`/`zh-tw`/`zh-hk`の三件 | 五言語それぞれ一件 |
| URL規則 | `https://kamitsubaki.wiki/{locale}/articles/read/{id}/` | `series` → `/{locale}/community/series/{id}/`、それ以外は`/{locale}/community/activities/{id}/` |
| ページ上限 | 100 | 200 |
| 失敗時の本文 | `Sitemap service unavailable` | `Project sitemap unavailable` |
| 成功時のキャッシュ | `no-store` + `nosniff` | `public, max-age=30`、`nosniff`なし |


```bash
curl -i https://your-domain/articles-dynamic-sitemap.xml
curl -i https://your-domain/community-dynamic-sitemap.xml
```

期待されるのは200と`application/xml; charset=utf-8`。記事側は`no-store`、コミュニティ側は`public, max-age=30`。503の場合は本文で取得元を見分け、`apiBase`と`nextOffset`が厳密に増加していることを確認する。`sitemap.xml`は`scripts/search-index-integration.mjs`の`astro:build:done`フックが生成し、5000件ごとに`sitemap-N.xml`へ分割し、動的sitemapは`<sitemapindex>`に列挙する。`readSearchPage`はcanonical / alternate / og:imageを抽出し、`noindex`をスキップする。

## PagefindフラグメントAPI


| グループ | フィールド | 要件 / 挙動 |
| --- | --- | --- |
| メソッド | `GET` / `HEAD` | それ以外（`OPTIONS`を含む）は直ちに`405` + `Allow: GET, HEAD`を返し、パスの解析もIOも行わない |
| パス | `params.locale` | `zh`/`zh-tw`/`zh-hk`/`ja`/`en` |
| パス | `params.name` | `^(zh\|ja\|en)_([a-f0-9]{7,64})\.pf_fragment`、hex 7–64。パストラバーサルと空名は拒否 |
| 一貫性 | `match[1]` | `locale.startsWith('zh') ? 'zh' : locale`と等しい；`zh-tw`/`zh-hk`は`zh_`を共有 |
| 成功ヘッダー | `Content-Type` / `Content-Length` | `application/octet-stream` / 10進のバイト数；HEADは保持するが本文は`null` |
| 成功ヘッダー | `Cache-Control` / `X-Content-Type-Options` | `public, max-age=31536000, immutable` / `nosniff` |
| 404 | `Not found` | 不正なlocale/name、言語の不一致、パックリクエストの404、パックの欠落、`Object.hasOwn(pack, name)`が偽または値が文字列でない、ハッシュの不一致 |
| 503 | `Search fragment unavailable` | パックリクエストが404以外の非成功ステータスを返した、またはトップレベルの`catch`での任意の例外 |

デコードは`Uint8Array.from(atob(encoded), c => c.charCodeAt(0))`で、1文字1バイトとして復元するため、マルチバイトテキストの往復には向かない。404/503/405は`no-store` + `nosniff`、成功は一年間の`immutable`なので、更新するにはフラグメント名かデプロイバージョンを変える必要がある。
`scripts/pack-pagefind-fragments.mjs`：`pagefind/{locale}/fragment`を読む → 正規表現でファイル名を検証 → `hash.slice(0,2)`でグループ化 → Base64、キーは完全なフラグメント名 → `pagefind-packs/{locale}/{接頭辞}.json`を書く → 単一パックが1 MiBを超えたら例外 → すべて書き終えてから元の`fragment`ディレクトリを削除する。

| 差異項目 | `scripts/local-pagefind-plugin.mjs`（ローカル） | 本番ルート |
| --- | --- | --- |
| 優先順位 | パストラバーサルを除外 → 静的フラグメントを読む → 失敗したらパックインデックスをデコード | 直接`env.ASSETS.fetch`でパックインデックスを取得してデコード |
| 失敗時のフォールバック | 既定の開発サーバーハンドラーへフォールバック | 404または503 |



### 機能別にグループ化したレスポンスフィールド表

| グループ / エンドポイント | トップレベルフィールド | 主要なエントリフィールド |
| --- | --- | --- |
| 検索インデックス `/{locale}/search-index.json` | `version: 1`、`schema: kamitsubaki-wiki-search-index`、`generatedAt`、`stats`（`total`、`byLocale`、`byKind`）、`entries` | `id`、`title`、`aliases`、`path`、`url`、`entityId`、`translationKey`、`headings`、`locale`、`kind`、`description`、および`foldCjkSearchText`が生成する`titleKey`、`aliasKey`、`descriptionKey`、`headingKey`；全文キーはここには無い |
| 検索本文 `/{locale}/search-body.json` | `version: 1`、`schema: kamitsubaki-wiki-search-body`、`generatedAt`、`locale`、`bodies` | `kind:id` → フラットな文字列；メタデータ + 本文を畳み込んだ後1100文字で切る；`flattenIndexMetadata`はlicense、theme、officialLinks、featuredEntriesを無視する |
| カタログ `/{locale}/catalog-index.json` | `version: 2`、`locale`、`entities`、`relations` | `entities`は`list(locale)`を`{...data, path}`へ写像したもの；`relations`は`getOutgoingRelations(id)`で展開する |
| 記事エンティティ `/{locale}/article-entities.json` | `entities` | `id`、`name`、`aliases`、`type`、`typeLabel`（`entityLabel`）、`image`（`thumbnailUrl(..., 192)`）、`path`；`entityType === 'editorial-article'`は除外 |
| 記事リンク `/{locale}/article-links.json` | `entries`、`legacy`、`redirects` | `entries[].data`：`id`、`name`、`title`、`romanizedName`、`romanizedTitle`、`entityType`、`performers`、`primaryArtist`；ほかに`url`と空の`body`；`legacy`は`src/data/article-legacy.json`のうち`locale === 'zh'`かつ`registry.resolveEntity`での逆引きが成功した項目のみ；`redirects`は`registry.legacyRoutes`由来 |
| お知らせ `/{locale}/dashboard/announcements.json`と`{id}.json` | 一覧は`dashboardAnnouncementIndex(...)`の配列、単体は`renderAnnouncement(entry)`のオブジェクト | 一覧項目は`id`、`title`、`summary`、`updatedAt`；`id`は`entry.data.translationKey \|\| entry.id` |
| エディターカタログ `/{locale}/editor-catalog.json` | 配列（V3レコード + legacyグループ） | V3レコードは`kind`、`id`、`entityType`、`typeLabel`、`title`、`summary`、`image`、`romanized`、`aliases`、`path`、`sourceLocale`、`url`；`kinds`はsongs、projects、logs、people、units、isotopes、releases、lives、organizations、loreに限定；legacyグループは`schemaVersion !== 2`で絞り込み、IDのみで公開urlは無い |
| エディターソース `/{locale}/editor-source/{collection}/{bucket}.json` | `files` | ソースの相対パス → ソーステキスト；`bucket`は0–7の計8バケット、並行上限16、`src/content/{collection}/`の接頭辞でフィルタ |
| AIマニフェスト `/ai-index.json` | `version: 3`、`schema: kamitsubaki-wiki-ai-index`、`generatedAt`、`layout: locale-collection-shards`、`shardCount`、`locales`、`collections`、`shards`、`compatibility: v2-compact-entries`、`entries` | 互換エントリは`title`、`text`（1600で切る）、`url`、`locale`のみ；`shards[]`は`{locale, collection}` |
| AIシャード `/ai-index/{locale}/{collection}.json` | `version: 3`、`schema: kamitsubaki-wiki-ai-index-shard`、`generatedAt`、`manifest: /ai-index.json`、`locale`、`collection`、`kind`、`stats`、`entries` | `kind`は末尾のsを除いた単数形；`stats`は`buildIndexStats(entries)`が生成；エントリのフィールドはAI機能の節を参照 |
| 観測者グラフ `/ai-index/{locale}/graph.json` | `version: 2`、`schema: kamitsubaki-wiki-observer-graph`、`generatedAt`、`locale`、`origin`、`nodeCount`、`stats`（kind別）、`nodes` | `id`、`entryId`、`url`、`title`、`kind`、`subtitle`、`year`、`image`、`aliases`（≤10）、`artists`（≤4）、`description`（220字で切る）、`sections`（≤6：`title`/`anchor`/`excerpt`）、`related`（≤32） |

`game-index.json`の`kind`写像：`person`/`virtual-avatar`/`unit`/`software-voice` → `artist`、`work-track` → `song`、`work-release` → `album`、`project` → `project`、それ以外は`null`としてフィルタ。AIシャードは`locale ∈ supportedLocales`と`collection ∈ aiIndexCollections`を検証し、そうでなければ404。`Symbol.for(kamitsubaki.aiIndex.collectionCache)`が`globalThis`にコレクションPromiseの`Map`キャッシュを載せる。四種類のentityエンドポイントは`getEntityRegistry`を共有する。

リリースゲート：`scripts/release-build.mjs` → `scripts/build-online.mjs` → `scripts/audit-online-build.mjs`、さらに`scripts/audit-pages-assets.mjs`（20000ファイル、単一ファイル25 MiB、`PAGES_MAX_FILES`は正の整数が必要；出力は`root`、`maxBytes`、`filesScanned`、`nearFileLimit`、`tooManyFiles`、`byDirectory`、`largest`、`oversized`）。`scripts/audit-online-build.mjs`は言語ごとに`data-editor-enabled`、`data-editor-local`、`data-editor-api`、`data-article-api`、およびワークフローページの`data-api`（gallery、media、chronicle/submit、community/*など）を検証する。`data-*api*`は`localhost` / `127.0.0.1`を指してはならず、`zh/index.html`は`src="/_editor/"`を含まず、エディターページは`/_editor/workbench.js`を読み込み、成果物は20000ファイル以下。

Galleryは独立したJSONエンドポイントではない：`src/pages/[locale]/gallery/index.astro`の上流は`PUBLIC_GALLERY_API_URL || PUBLIC_AI_OBSERVER_API_BASE || https://api.kamitsubaki.wiki`、画像オリジンは`PUBLIC_GALLERY_IMAGE_ORIGIN || https://images.kamitsubaki.wiki`。DOMは`data-gallery`、`data-api`、`data-image-origin`、`data-locale`、`data-copy`でスクリプトを駆動する。

## AI機能


| モジュール | 責務 | 主要な公開項目 |
| --- | --- | --- |
| `src/lib/chatPresentationStore.mjs` | クロージャがメッセージ一覧、実行状態、epoch、サブスクリプションのスナップショットを保持；`WeakMap`でDOMルートノードを束縛 | `chatPresentationStore(root)`：`append`、`patch`、`addSource`、`remove`、`clear`、`running`、`setDraft`、`subscribe`、`getSnapshot` |
| `src/lib/aiStream.mjs` | SSEイベントの解析とTCPセグメントをまたぐ増分チャンク分割、旧アダプターとの互換 | `createAiStreamParser()`、`parseAiStreamChunk(chunk, previousRemainder)` |
| `src/lib/aiMarkdownRenderer.mjs` | Markdown + GFM + KaTeX + DOMPurifyの遅延読み込み | `loadAiMarkdownRenderer()` |
| `src/lib/aiResponseLocale.mjs` | 地域言語の正規化、バックエンドの言語契約、繁簡変換 | `normalizeAiResponseLocale`、`isTraditionalAiResponseLocale`、`getAiResponseLocaleProfile`、`buildAiLocaleRequest`、`convertAiResponseText`、`loadTraditionalConverters` |
| `src/lib/aiIndex.mjs` | 知識ドメイン、シャード記述子、エントリ構築 | `aiIndexCollections`、`buildAiIndexShardDescriptors`、`buildAiIndexEntries` |

`aiIndexCollections`は`['entities','logs']`で凍結されている；`buildAiIndexShardDescriptors(locales)`は`{locale, collection, kind, path}`を出力し、`path=/ai-index/{locale}/{collection}.json`。本文の上限はartist 8000、album 4200、song 2200、project 7000、log 5200；並行度は32。`buildAiIndexEntries`は`entities`を`buildEntityIndex`に委譲し、`logs`は`data.locale === locale`で絞り込み、`flattenIndexMetadata`と本文を結合してからサニタイズと切り詰めを行う。

| 引数/フィールド | 位置 | 説明 |
| --- | --- | --- |
| `locale` | URLパスセグメント | サポート言語集合に属している必要があり、そうでなければ404；既定では`zh`へフォールバック |
| `collection` | URLパスセグメント | `entities`または`logs`。不正または空なら404；クエリ引数なし |
| `version` / `schema` | トップレベル | `3` / `kamitsubaki-wiki-ai-index-shard` |
| `manifest` / `stats` / `entries` | トップレベル | 固定の`/ai-index.json` / `buildIndexStats(entries)` / エントリ配列 |
| `title` / `aliases` / `description` / `headings` / `text` | エントリ | サニタイズと切り詰めを経たタイトル、エイリアス、説明、本文の見出し一覧、メタデータと本文を結合した全文 |


### フロントエンドのストリーミング統合手順

1. `chatPresentationStore(root)` → `append(user, input)`でハンドルを取得 → `patch(handle, {streaming: true})`、`patch({text})`、`patch(handle, {thinking: false})`、`addSource(handle, {url, title})`、`running(false)`；`clear()`はepochをインクリメントして再構築を起こす。
2. バイトチャンクごとに`parseAiStreamChunk(chunk, previousRemainder)`を呼んで`events`を配信し、`remainder`はそのまま書き戻す；戻り値は`{events, remainder}`。`createAiStreamParser()`は`event`の無いイベントと`[DONE]`イベントを破棄し、JSONの失敗時は`invalid_stream_event`へフォールバックする。
3. `loadAiMarkdownRenderer()`は単一の`rendererPromise`で一度だけ初期化し、必要に応じてKaTeXのスタイルを注入し（`body.dataset.katexCss`）、DOMPurify、KaTeX、micromark、gfm/mathを並列にインポートする；順序はmicromark → DOMPurifyでサニタイズ → 外部リンクに`target="_blank" rel="noopener noreferrer"`を補完 → `DocumentFragment`；失敗時は`rendererPromise`を空にして再試行する。
4. `buildAiLocaleRequest(locale)`が契約を生成し、`responseInstruction`をシステムプロンプトへ加える；繁体地域では`isTraditionalAiResponseLocale`で変換するかを決め、ストリーム終了時に`convertAiResponseText(raw, locale)`を呼ぶ。設定は簡体字中国語、繁体字中国語（台湾）、繁体字中国語（香港）、日本語、英語をカバーし、`languageTag`、`responseLanguage`、`responseVariant`を含む；`normalizeAiResponseLocale`は別名を畳み込んで`zh`へフォールバックする；opencc-jsは遅延読み込みで、結果は`Object.freeze`する。
5. `aiPageContext.mjs`は`url`、`h1`（≤160）、`description`（≤260）、`headings`（≤18件）、`sections`、`text`、`kind`（`home`/`article`/`page`）、`data-entity-id`の`slug`、FNV-1aの`contentHash`、`locale`を提供する；`[data-ai-chat]`、`[data-obs-rail]`、`[data-obs-brief-card]`はスキップする。

例外とネットワーク：解析失敗時は直前の有効な応答を保持する；ネットワーク切断時は最後のremainderを保持し、同じrequest idで継続取得する；利用不可の場合は`offlineFallback`を表示する；認証チャレンジは`returnTo`を伴う；タイムアウト時は「生成を停止」；空の内容は`emptyResponse`。実装にはオフセットのネゴシエーション用フィールドが無く、再開は上流のリプレイに依存する。

## キャッシュとCORS/セキュリティポリシー表
| インターフェース/シナリオ | `Cache-Control` | その他のレスポンスヘッダー | 説明 |
| --- | --- | --- | --- |
| 記事SSRの成功ページ | `no-store` | `nosniff`；`robots: index, follow, max-image-preview:large` | 変更が即座に反映される |
| 記事の動的sitemap | `no-store` | `nosniff`；`application/xml; charset=utf-8` | 毎回再集約する |
| コミュニティの成功ページ | `public, max-age=30` | `nosniff` | CDNがホットなトラフィックを分散する |
| Pagefindフラグメントの成功 | `public, max-age=31536000, immutable` | `application/octet-stream`、`Content-Length`、`nosniff` | ファイル名にハッシュを含む；HEADは同じヘッダーで本文は空 |
| Pagefindの404/503/405 | `no-store` | `nosniff`；405はさらに`Allow: GET, HEAD`を伴う | エラーと認証に敏感な境界 |
| 検索インデックス/本文、トップページカタログ、AIマニフェスト/シャード/グラフ | `public, max-age=300, s-maxage=3600` | `application/json; charset=utf-8` | ビルド時のスナップショット |
| お知らせの一覧と単体 | devは`no-store`；本番は`public, max-age=60` | `application/json; charset=utf-8` | `import.meta.env.DEV`がdraftを含むかを決める |

セキュリティ強化：出力は`escape`でエスケープ；外部リンクには`target="_blank" rel="noopener noreferrer"`；Markdownは`allowDangerousHtml:false`、`allowDangerousProtocol:false`；`safeActivityUrl`はHTTP(S)のみ許可；構造化データは`<`をエスケープ；sitemapは`updatedAt`を検証；フラグメントの正規表現がパストラバーサルを阻止；エンドポイントに認証は無い。

## 環境変数とバインディング表

| 変数 / バインディング | 使用箇所 | 優先順位と既定値 | 役割 |
| --- | --- | --- | --- |
| `ARTICLE_API_URL` | `functions/_shared/articlePage.mjs` | 記事側の第一候補 | 記事詳細とsitemapのベースURL |
| `PUBLIC_GALLERY_API_URL` | 同上 | 記事側の第三候補 | 独立した記事APIが無い場合、ギャラリーAPIの同一オリジンアドレスへ降格する |
| `PUBLIC_ARTICLE_API_URL` | 同上 | 記事側の第二候補 | フロントエンドと共有する記事APIアドレス |
| `COMMUNITY_API_URL` | `functions/_shared/communityPage.mjs` | コミュニティ側の第一候補 | アクティビティ/シリーズ詳細とコミュニティsitemap |
| `PUBLIC_COMMUNITY_API_URL` | 同上 | コミュニティ側の第二候補 | フロントエンドと共有するコミュニティAPI |
| `env.ASSETS` | すべての関数エントリと共有レンダラー | Cloudflare Pagesが注入 | 静的テンプレート、`apply`/`read`ページ、`/pagefind-packs/{locale}/{接頭辞}.json` |
| `PUBLIC_SITE_URL` | AIマニフェスト/シャード/グラフ、`site.origin`のフォールバック | 既定は`https://kamitsubaki.wiki` | `origin`と絶対URLを決める |
| `PUBLIC_EDITOR_API_BASE`、`PUBLIC_SUPPORT_API_BASE`、`PUBLIC_COLLABORATORS_API_BASE` | `scripts/build-online.mjs` | 一律に`https://api.kamitsubaki.wiki`を指す | エディター、サポート、協働者サービスのベースURL |
| `PUBLIC_EVENTS_API_BASE` | `scripts/build-online.mjs` | `https://api.kamitsubaki-events-api.apikatsuwiki.workers.dev` | イベントサービスのベースURL |
| `PAGES_MAX_FILES` | `scripts/audit-pages-assets.mjs` | `CLOUDFLARE_PAGES_FREE_MAX_FILES=20000`を上書き、正の整数が必要 | ファイル数バジェット |

## よくあるエラーと切り分け表

| 現象 | 考えられる原因 | 切り分けと対処 |
| --- | --- | --- |
| 記事ページが`503` | リモートが非2xx、10秒タイムアウト、`article`/`title`/`body`の欠落、テンプレートが利用不可 | 記事側の変数優先順位、上流の疎通、`{locale}/articles/read/`の成果物を確認；`functions/_shared/articlePage.mjs` |
| コミュニティページが`503 Project template unavailable` | `/{locale}/community/{kind}/read/`テンプレートが利用不可 | 該当言語のビルド成果物を確認する |
| コミュニティページが`404 Not found` | localeが不正、またはidが`^[-a-z0-9]{1,100}`にマッチしない | 大文字小文字と特殊記号を照合する |
| Pagefindフラグメントが`404` | locale/nameが不正、パックの欠落、`pack[name]`が文字列でない、ハッシュの不一致 | `packPagefindFragments`を実行済みで、成果物に`pagefind-packs`が含まれるか確認する |
| Pagefindフラグメントが`503` | パックリクエストが404以外の非成功ステータス、JSONの破損、例外 | `/pagefind-packs/{locale}/{hex[:2]}.json`を単独でリクエストする |
| `Sitemap service unavailable` | 記事sitemapのリモートがタイムアウト/ネットワークエラー/JSON失敗 | 記事側の変数と上流の状態を確認する |

## 保守上の注意点と章間ナビゲーション

契約は`version` / `schema`で進化させる；ベースURLの切り替えは環境変数の優先順位を調整するだけでよい；`noStore`と`public`の意味は統一してはならない。新しいPagesエンドポイントを追加する際は、20000ファイル以下と単一ファイル25 MiBを評価し、フラグメントパックの上限は1 MiB。sitemap上流の`nextOffset`は厳密に増加する整数でなければならず、コミュニティの`id`/`kind`不正はリクエスト全体のエラーとなるが、記事側は黙ってスキップする。検証：`pnpm test`、`pnpm build:online`、`pnpm check:online-build`、`pnpm pages:assets:audit`。


参照：`/ja/docs/repowiki/architecture-overview/`、`/ja/docs/repowiki/reader-and-i18n-pipeline/`、`/ja/docs/repowiki/search-and-index-shards/`、`/ja/docs/repowiki/community-events-and-nearby/`、`/ja/docs/repowiki/editor-and-submission-workflow/`、`/ja/docs/repowiki/build-and-quality-toolchain/`。
