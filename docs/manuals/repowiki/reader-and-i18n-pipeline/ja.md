---
book: repowiki
chapter: reader-and-i18n-pipeline
locale: ja
order: 4
title: "リーダー体系と多言語パイプライン"
summary: "エントリリーダーの Markdown 描画パイプラインとセキュリティ許可リスト、関連ジャンプと参照解決、目次のアンカーとネタバレ・記録展開のインタラクション、そして 5 言語の locale ルーティング、繁体字生成パイプライン、テーマ・モーション・アクセシビリティの規範を解説する。"
---

> 本章は、百科の本文が Markdown ソーステキストから、読み取り・ジャンプ・言語切り替えができるページへどう変わるかを説明する。描画時は unified/remark/rehype のプラグイン連鎖がショートコード解析、サニタイズ、アンカー強化を行い、マウント後はブラウザ側のリンクインデックスがエンティティ参照を安定したサイト内アドレスへ書き換え、実行時はリーダースクリプトが目次ジャンプ、ネタバレマスク、記録展開をマウントし、言語レイヤーは `[locale]` ルーティングと簡繁変換パイプラインが簡体字コンテンツから台湾繁体字・香港繁体字の分岐を派生させる。

## リーダー層のレイヤー構成と主経路

リーダー層はエディタのソーステキストを操作せず、描画済みまたはサニタイズ済みの DOM を強化するのみである。4 つの段階はデータ契約で連結されている（モジュールのパスは末尾の対照表を参照）：

| 段階 | 入力 → 出力 |
|---|---|
| 描画時 | Markdown ソーステキスト → 安全な HTML、`headings`、メタデータ |
| マウント後 | 本文 DOM と `article-links.json` → 安定したアンカー、プレビューデータ、欠落 ID |
| 実行時インタラクション | 描画済み DOM → コピーボタン、スクロール領域、ネタバレ状態、展開パネル、目次ハイライト |
| 言語レイヤー | 簡体字コンテンツと locale → 5 言語ページと繁体字成果物 |

```text
Markdown ソーステキスト -> 描画パイプライン（ショートコード / サニタイズ / アンカー接頭辞 / 外部リンク属性） -> 安全な HTML
エンティティレジストリ -> article-links.json -> renderWikiLinks -> data-wiki-id を持つ本文アンカー
安全な HTML と本文 DOM -> リーダー拡張と目次コンポーネント -> 読者に表示されるページ
```

パイプラインは可読な HTML のみを産出し、スクリプトはマウント後に公開済み DOM を強化するだけで、編集状態には踏み込まない。

## Markdown 描画パイプライン

### 2 系統のプロセッサとオンデマンド有効化

`markdown.mjs` は `siteMarkdownOptions`、`renderMarkdownDocument(markdown, options)`、`renderMarkdownFragment(markdown)` をエクスポートし、コンテンツの特徴に応じてプロセッサを選択する：

| 観点 | 軽量プロセッサ | フルプロセッサ |
|---|---|---|
| エントリ | `renderMarkdownDocument` / `renderMarkdownFragment` | `siteMarkdownOptions`。同期経路は `articleHTML(body, locale)` |
| Remark | `wikiRemarkPlugins` のみ | `remarkMath` + `wikiRemarkPlugins`（Astro プロセッサは GFM を内蔵） |
| Rehype | `wikiRehypePlugins`、レスポンシブ画像、外部リンク処理 | さらに `rehype-katex` と Shiki（テーマ `github-dark`）を追加 |
| 用途 | 純粋な Wiki 要素、歌詞コントロール、短い断片 | 本文、エンティティページ、エディタプレビュー、テストのアサーション |

`needsFullMarkdownPipeline(source)` は以下のシグナルに命中した場合にのみ重いエンジンを有効化する：3 連続バッククォートまたはチルダのフェンス、行頭の 4 スペースまたはタブによるインデントコード、ブロック級の二重ドル記号数式とインラインの単一ドル記号数式、LaTeX 環境の開始マーカー、そして code 要素上の `math-inline`、`math-display`、`language-math` クラス名。2 系統のプロセッサはそれぞれ 1 つの Promise をキャッシュする。`renderMarkdownDocument` はまず `String(...).trim()` を行い、空文字列なら空の HTML、空の見出し配列、空のメタデータを返し、そうでなければ `{ html, headings, metadata }` を返す。`headings` は目次コンポーネントが消費する。`articleHTML(body, locale)` は同期描画を提供し、locale コードごとにプロセッサをキャッシュして脚注をローカライズする：`zh` は「参考注釈／本文へ戻る」、`ja` は「脚注／本文に戻る」に対応し、不正な locale は `zh` にフォールバックする。

### フルパイプラインの段階

`wikiMarkdownPolicy.mjs` はプラグイン登録の唯一の境界であり、`wikiRemarkPlugins`、`wikiRehypePlugins`、`wikiExternalLinks` をエクスポートする。2 つの経路が同じポリシーを共有する。

| 段階 | プラグインまたはモジュール | 入力 → 出力 | 主な挙動 |
|---|---|---|---|
| 解析 | `remark-parse`、`remark-gfm`、`remark-math` | Markdown → mdast | テーブル、打ち消し線、タスクリスト、生の HTML と数式ノード |
| Wiki Remark | `remarkSpeech`、`remarkWikiShortcodes`、`remarkMediaEmbed`、`remarkImageCaptions` | mdast | 発話注記、ショートコード、メディア埋め込み、画像キャプション |
| 変換 | `remark-rehype`、危険な HTML を許可 | mdast → hast | 後続のサニタイズのために著者の生 HTML を保持 |
| 生 HTML | `rehypeRawHtmlMarkdownLinks`、`rehype-raw` | hast | 生 HTML 内の Markdown リンクを復元し、制御された HTML を通す |
| サニタイズ | `rehype-sanitize` + `wikiHtmlSchema` | hast | 未許可の要素、イベント属性、インラインスタイル、危険なプロトコルを除去 |
| アンカーと実体化 | `rehypeDocumentAnchors`、`rehypeDetailsSummary`、`rehypeMaterializeMediaEmbeds`、`rehypeSpeech` | hast | `id`、`name`、フロントエンド参照に接頭辞を付与し、折りたたみ構造を正規化し、許可リストに従って iframe を生成し、発話ノードを描画 |
| 重いエンジン | `responsiveMarkdownImages`、`rehype-katex`（`trust: false`、`throwOnError: false`）、Shiki | hast | 画像属性、制御された MathML 出力、ハイライト。フルプロセッサのみが有効化 |
| 仕上げ | `wikiExternalLinks`、`rehype-stringify` | hast → 文字列 | 新しいウィンドウで開く外部リンクに `noopener`、`noreferrer` を付与 |

順序そのものがセキュリティ上の約束である：**先にサニタイズ、後から実体化**。KaTeX とメディア埋め込みは Sanitize の後でしか拡張できない。

### セキュリティポリシーと許可リスト

`htmlPolicy.mjs` は `wikiHtmlSchema` と `clobberPrefix`（現在の値は `wiki-content-`）をエクスポートする。

| 項目 | 値または措置 |
|---|---|
| 許可リストスキーマ | 保持できる要素、属性、クラス名、データフィールドを決定する |
| `clobberPrefix` | 著者が与えた `id`、`name` に接頭辞を付け、DOM Clobbering を防ぐ |
| 許可される拡張タグ | `abbr`、`button`、`cite`、`figcaption`、`figure`、`mark`、`small`、`time`、`u`、`wiki-speech`、`wiki-media-embed`、`wiki-media-switcher` |
| 除去される項目 | `style`、`iframe`、`object`、`embed`、`form` とすべてのイベント属性。iframe はメディア実体化段階が許可リストに従って再構築するのみ |
| リンクと数式 | `javascript:` を拒否し、新しいウィンドウの外部リンクに `noopener`、`noreferrer` を付与。Sanitize は KaTeX より優先され、`trust` は無効 |

テーブルの表示用属性（`width`、`colspan`、`align`）は実行可能ではない能力なので保持する。

### Wiki ショートコード

ショートコードは Markdown → AST の段階で展開される。記述法は二重波括弧で包み、名前と引数の間、および引数同士を二重コロンで区切る。ブロック級は `wikiShortcodes.mjs` が Remark ノード変換で処理し（入れ子可能な折りたたみブロック、歌詞コントロール、歌詞タイムスタンプ）、インラインは `wikiInlineShortcodes.mjs` がテキスト子ノードを走査して処理し（ルビ、ネタバレ、略語、キー、日時、上付き・下付き、地域別語形）、引数は一律に `shortcodeArguments.mjs` に渡す。

折りたたみブロックは段落テキスト抽出関数で開始マーカーと、名前の前にスラッシュを付けた終了マーカーを照合し、`depth` のカウントで入れ子に対応する。終了マーカーが見つからない場合はブロック全体をそのまま保持し、開きっぱなしのタグを生成しない。引数を解析した後は子コンテンツを再帰的に処理し、`details` と `summary` で包んで見出しをエスケープする。歌詞コントロールは locale ごとに文言とボタンを生成する：`zh` は「歌詞表示」に相当するラベルに翻訳トグルとローマ字・かな切り替えを備え、`ja` は「歌詞表示」で翻訳キーを持たず、`en` は “Lyric display” となる。3 つとも一文字単位の歌詞に対応する。本文に `[mm:ss.mmm]` タイムスタンプが存在する場合は再生・一時停止・リセットボタンを追加し、タイムスタンプは非表示の `lrc-tag` に置き換えられ、`data-time` は換算後の秒数となる。`hasLrcTimeline` はまずコードノードを除外する。

| 名前 | 引数の要件 | 出力の意味 |
|---|---|---|
| `ruby` | 空でない値が 2 つまたは 3 つ | ルビ要素。ローマ字は任意 |
| `spoiler` | 空でない値が 1 つ | `tabindex` を持つ `.wiki-spoiler` 要素 |
| `mark`、`kbd`、`small`、`sub`、`sup` | 空でない値が 1 つ | 対応する意味的タグ |
| `abbr` | 空でない値が 2 つ | `title` を持つ略語 |
| `time` | 空でない値が 2 つ | `datetime` を持つ意味的な日時 |
| `ja` | 空でない値が 1 つ | `lang` が `ja` のインライン要素 |
| `zh-variant` | 空でない値が 3 つ | 分岐に応じて簡体字、台湾繁体字、香港繁体字の語形を選択 |

インラインの名前は小文字アルファベットとハイフンに限定される。ユーザー入力は一律に `escapeHtml`（`&`、`<`、`>`、二重引用符、単一引用符を網羅）を通す。未知の名前や引数不足は `null` を返して原文を保持し、例外を投げず、著者の記述を黙って飲み込むこともしない。コードフェンスとインラインコード内のショートコードは展開しない。`splitShortcodeArguments` は先頭の二重コロン接頭辞を捨て、円マークによるエスケープを処理し、隣接する 2 つのコロンを区切り文字として扱い、末尾に残った円マークはそのままの文字として保持し、各引数を最後に trim する。

拡張の順序：インラインを優先し、`renderInlineShortcode(name, args)` に分岐を追加する（名前の判定、引数の個数の判定、エスケープ、文字列またはノードの返却、`null` のフォールバック維持）。段落をまたぐ場合や入れ子が必要な場合にのみブロック級の変換を書く（`node.children` を線形に走査し、部分木を再帰し、タイムライン分岐とは独立させる）。クラス名やデータ属性を注入するだけなら Rehype プラグインを優先して書き、その出力は `wikiHtmlSchema` が許可する範囲に収まるか、Sanitize より前に配置しなければならない。

## 関連ジャンプと参照解決

### データフローとパーサ契約

`entityRegistry.mjs` は `src/content` 配下のエンティティ Markdown を走査し、frontmatter を解析し、`src/data/entity-redirects.json` を読んで別名リダイレクトテーブルを構築する。`wikiLinks.mjs` の `renderWikiLinks(html, registry, locale)` は `{ html, previews, missing }` を返し、レジストリ契約は `list(locale)`、`resolveEntity(id, locale)`、そして旧リンク場面向けの `legacyRoutes` である。解決は 2 段階に分かれる：まず既存の a タグを処理し、次に残りのプレーンテキストからエンティティ参照を走査する。a、code、pre、script、style の領域は開始タグと終了タグのカウントでマスクする。`previews[id]` は名称、タイトル、URL、種別、要約、表紙画像を提供し、`missing` は未解決の ID を集め、`wikiPreviews.ts` が `data-wiki-id` に基づいてホバープレビューを制御する。

### 解決の優先順位とデグレード

著者が記述するエンティティ参照は二重角括弧で包んだ `kind:id` である。まず `resolveEntity(id, locale)` を呼び、成功すればクラス名 `wiki-link` と `data-wiki-id` を持つアンカーを出力する。失敗した場合は `missing` に記録して著者のラベルテキストを保持し、ラベルがなければ ID にフォールバックする。既存のサイト内旧リンクは locale、種別、任意のサブパス、クエリ文字列に分解し、順に `legacyRoutes` での安定 ID 命中、`resolveEntity` による最終 URL 取得、ラベルタイトルによる `referenceIndex` での一意性照合を試す。すべて失敗した場合は `title` を持つ `wiki-unresolved-link` インライン要素を出力する。

| 参照種別 | 表示カテゴリのパス接頭辞 |
|---|---|
| 楽曲 / アルバム | `music/songs` / `music/albums` |
| アーティスト | `artists` |
| 企画 | `projects` |
| 組織 | `studios` |
| ライブ | `lives` |

認識されるエンティティカテゴリには楽曲、レコード、人物、バーチャルキャラクター、ユニット、ボイスバンク、企画、組織、ライブが含まれ、楽曲とアルバムはさらに演奏者またはメインアーティストを考慮する。境界の挙動：旧サイトドメインの接頭辞はまず取り除いてからサイト内パスとして照合する。公式データベースのパスと多言語間の履歴パスはそのまま保持する。リモートまたは悪意あるアドレスは元のパスに戻す。コード、コメント、スクリプト、スタイル、既存アンカーの内部は置換しない。

### ページマウント後と履歴ブックマーク

`linkArticleBody(body, locale)` は locale が変わったときだけ `/{locale}/article-links.json` を要求し、`AbortSignal.timeout(15000)` で保護し、失敗時は pending をクリアして次回に再試行できるようにする。続いて Map で ID インデックスを構築し、軽量なレジストリを組み立て、本文の `innerHTML` を `renderWikiLinks` に渡して書き戻す。エディタプレビューは同じ規則を再利用しつつドラフトの上書きレイヤーを重ねるため、未保存の参照も新しい名称を指す。読者経路はビルド時のレジストリのみを使用する。

`savedEntryLink.mjs` は表示層のアップグレードのみを行う：`/{locale}/artists/...`、`/{locale}/songs/...` などの履歴ルートを照合し、まず `payload.redirects` を引き、次にデコードしたキーを試し、その後に `entries` と `legacy` から URL を探す。置換は対象が現在の locale で始まり、円マークと空白を含まない場合にのみ行い、デコードが例外を投げた場合、リクエストがタイムアウトした場合、インデックスが異常な場合は元のアドレスを保持する。`upgradeSavedEntryLink(anchor)` は locale ごとにインデックスをキャッシュしてアンカーの `href` を更新し、呼び出し元は `src/scripts/personalLibrary.js` と `src/scripts/accountPage.js` である。調査順序：インデックスのリクエストが成功したか、`missing` の内容、ID のつづり、別名がリダイレクトテーブルに登録されているか、タイトル照合が一意か、HTML が `data-wiki-id` を保持しているか、ドラフトの上書きレイヤーと source が同期しているか。

## 目次ジャンプと見出しアンカー

### documentAnchors の責務境界

`documentAnchors.mjs` は `rehypeDocumentAnchors({ prefix })` をデフォルトエクスポートし、**slug の導出は行わない**。既存の `id`、`#` で始まる `href`、ARIA の関連属性を強化するだけである：`prefix` が渡されない場合はそのまま返す。まずすべての文字列 `id` を収集する。`#` フラグメントには `decodeURIComponent` を試し、「接頭辞 + 元の値」が既に存在すれば手動の参照を残すため優先してそれを維持し、そうでなければ接頭辞で対象を解決して `encodeURIComponent` で書き戻し、デコードに失敗した場合は変更しない。`ariaDescribedBy` と `ariaLabelledBy` は語ごとに置換する。接頭辞の契約は `htmlPolicy.mjs` の `clobberPrefix` に由来し、このプラグインは Sanitize の後、メディアと発話の実体化より前に位置する。

### headings 契約と目次コンポーネント

ページ層はコンテンツ描画結果から `headings` を取り出し、リーダーと `TableOfContents.astro` に渡す。契約は `depth`（階層）、`slug`（安定したアンカー名）、`text`（表示テキスト）の 3 フィールドのみである。コンポーネントは既定で 2 階層と 3 階層の見出しのみを描画し、各項目は `#slug` を指すリンクを `data-slug` 付きで生成する。ハイライト時は「見出しノードの id がリンクの `data-slug` と等しい」ことで対応付けを行うため、**見出しの slug は見出しノードの id と完全に一致しなければならない**。現在の実装には重複排除カウンタがない：同じテキストの見出しは同じ slug になり、`getElementById` は最初の 1 つにしか命中しないため、厳密な 1 対 1 対応が必要な場合は上流の描画段階で重複を排除すべきである。

### スクロール、オフセット、ハイライト

目次リンクをクリックしたときの規則：左クリックでない場合、修飾キーが押されている場合、対象が a 要素でない場合はスキップし、システムのネイティブ挙動を保つ。モバイルではまず詳細パネルを閉じる。slug で対象が見つからなければ直接返す。`readingNavigation.mjs` の `getReadingAnchorOffset(target)` でオフセットを計算する。まず URL ハッシュを書き込み、更新・戻る・共有で復元できるようにする。アクティブな slug と `aria-current` を設定し、対象の見出しに負の `tabindex` を与えてフォーカスする。`prefers-reduced-motion: reduce` が有効な場合は `auto` スクロールに切り替える。オフセット量は上部の固定バー（`.home-chrome` または固定ナビゲーションの下端、既定で 72 ピクセル）に固定間隔 20 ピクセル、`[data-reader]` の `--reader-sticky-top`、モバイル目次の summary の高さを加え、最後に `Math.ceil` で切り上げる。

アクティブな見出しの同期は `[h2[id], h3[id]]` を集め、可視範囲内で最も上にある見出しを取り、同じ `[data-reader]` スコープ内のすべての目次の `data-active` と `aria-current` を更新し、`.toc-slider` を動かし（高さはアクティブ項目の高さ、変位は `offsetTop`）、コンテナの端に近いときは `scrollTop` を微調整し、スクロール進捗を `.wiki-toc-orb` の CSS 変数へ書き込む。監視する集合には `scroll`、`resize`、`hashchange`、details の `toggle`、`ResizeObserver`、`wiki:toc-refresh`、`document.fonts.ready` が含まれ、`ticking` と `requestAnimationFrame` でスロットリングし、`__wikiTocCleanup` で一括解放する。多言語でもコンポーネントは slug を書き換えず、現在ページの `pathname`、`search`、`hash` のみを操作する。

調査のポイント：slug が見出しノードの `id` に現れるか、スクリプトがページロードイベントを待っているか、修飾キーの保護に遮られていないか。アンカープラグインが `prefix` を受け取ったか、パーセントエンコーディングが正しく再エンコードされたか、除去済みの `style` による位置決めへ依存していないか。上部ナビゲーションのクラス名と `--reader-sticky-top` が正しいか。`.toc-slider` と複数の `[data-reader]` スコープが存在するか。

## ネタバレマスクと記録展開

### ネタバレマスク

マスクのコンテナは `.wiki-spoiler` クラス名を使い、描画層が `tabindex` を `0` に設定し、セキュリティポリシーがこのクラス名を許可する。`spoilerInteraction.mjs` の `handleSpoilerActivation(event)` は `readerInteractions.mjs` の `initializeReaderInteractions(root)` がキャプチャ段階で一括して委譲する。判定順序：Enter または Space 以外のキーはスキップする。対象が編集可能なコンテキストにある場合は直ちに返し、エディタ入力を飲み込まないようにする。上方向へ最も近い `.wiki-spoiler` を探し、見つからなければ下流に任せる。既に開示済みで内部に有効なハイパーリンクがある場合は既定のジャンプを通す。そうでなければ既定動作とイベント伝播の両方を止める。`is-revealed` を切り替え、`aria-expanded` を同期し、押しっぱなしの繰り返しでは再度切り替えない。中核の約束は「ホバーはプレビューに過ぎず、初回アクティベーションはジャンプへの同意ではない」である。スタイル層は `is-revealed`、`:focus-within`、`:hover`、`focus-visible` の分岐を提供し、視差効果を減らす設定のもとではトランジションを無効にする。

### 記録展開

| マーカー | 意味 |
|---|---|
| `[data-artist-collapsible]` | パネルのルートノード |
| `.artist-collapsible__inner` | 行コンテナ。高さの計測に使用 |
| `data-total`、`data-pageSize`、`data-shown` | 総数、1 バッチあたりの行数、表示済み上限 |
| 溢れ領域の `template` | まだレイアウトに投入されていない予備の行 |
| `.artist-expand-btn`、`[data-artist-collapse]` | 「もっと見る」と「折りたたむ」ボタン |

`recordExpansion.mjs` は `setExpandablePanel(collapsible, button, expanded, updateLabel = true)` と `expandRecordBatch(collapsible, button)` をエクスポートする：起動時に `data-expanded` を読み、真値のときだけ自動展開する。`ResizeObserver` で inner の高さを追跡し、インスタンスごとに `WeakMap` で追跡して二重インストールを避け、ブラウザがこの API を持たない場合は副作用をスキップする。高さは CSS 変数 `--artist-collapsible-height` 経由で渡す。毎回予備テンプレートから `pageSize` 行だけを取り出し、残りは遅延のままにする。閉じる時はまず高さを固定し、約 600 ミリ秒後に行を隠し、再度開く前に `_collapseTimer` を必ずクリアする。`inert`、`aria-hidden`、`aria-expanded`、ボタンの文言と件数を同期的に維持し、展開後は 2 回の `requestAnimationFrame` を経てから開示マーカーを追加し、折りたたみ時はフォーカスを「もっと見る」ボタンへ戻す。`src/scripts/readerRecordFilters.js` は検索語と年でフィルタし、表示済み件数をローカルで管理して各クエリ後に 1 ページ分へリセットし、外側の `data-expanded` と `aria-hidden` の整合を保ち、検索の変換中は入力メソッドのイベントで保護して不要な再レイアウトを防ぐ。

## 多言語ルーティングと locale フォールバック

| code | languageTag | sourceLocale | OpenCC の変換先 |
|---|---|---|---|
| `zh` | `zh-Hans-CN` | なし（既定のソース言語） | 簡体字へ正規化 |
| `zh-tw` | `zh-Hant-TW` | `zh` | `twp` |
| `zh-hk` | `zh-Hant-HK` | `zh` | `hkp` |
| `ja` | `ja-JP` | なし | 簡繁変換の対象外 |
| `en` | `en` | なし | 簡繁変換の対象外 |

`i18n.mjs` の `localeProfiles` は上記の項目を凍結して宣言し（`label`、`shortLabel`、`navShortLabel`、`dropdownLabel` を含む）、`supportedLocales`、`defaultLocale`（`zh`）、`localizedSiteNames`、`getLocaleProfile`、`getLanguageTag`、`getLocaleSource`、`getEditableLocale`、`resolveLocaleCopy`、`buildLocaleLinks` をエクスポートする。ルーティングは `[locale]/*` の動的セグメントであり、`buildLocaleLinks(_siteContent, currentLocale, currentPath)` は各言語について「言語コード + 現在のパス」形式のサイト内リンクを返す。サイト全体は locale を接頭辞とする `/{code}/...` 形式に統一されており、`supportedLocales` の各項目（既定の簡体字分岐、2 つの繁体字分岐、`ja`、`en`）に対応する。`src/pages/[locale]/404.astro` も言語分岐に参加し、エッジ関数側では許可リストにない言語は 404 を返す。

`resolveLocaleCopy(copyByLocale, locale, fallbackLocale = 'en')` のフォールバック連鎖は、現在の locale → `sourceLocale`（2 つの繁体字分岐は `zh` を指す）→ `fallbackLocale` である。中国語分岐は文言を取得した後、`convertChineseValue(..., { ui: true })` に渡して UI レベルの繁体字適応を行うため、簡体字の文言だけを用意しても繁体字の結果が得られる。`getEditableLocale` は繁体字分岐に対して `zh` にフォールバックする。つまり繁体字ページの編集可能なソース言語は簡体字中国語である。所属判定には `isChineseContentLocale` と `isTraditionalChineseLocale` を使い、文字列を手書きしないこと。

`CompactLanguageSwitcher.astro` は `localeLinks` を受け取り、3 つの中国語分岐をドロップダウングループにまとめ、`ja` と `en` を並列ボタンとして描画する。マークアップには `role="group"`、`aria-haspopup="menu"`、`aria-expanded`、`aria-current="page"`、`lang`、`hreflang` が含まれ、インタラクションは `src/scripts/languageSwitcher.js` が担う。言語設定とテーマ設定は独立している：ローカルストレージの読み書きは例外処理で包み、設定がない場合はブラウザの言語、さらに `zh` へとフォールバックすることを推奨する。

## 簡繁変換パイプライン

### 変換エンジンと保護の仕組み

`traditionalChinese.mjs` は `opencc-js` に基づき、簡体字、台湾繁体字、香港繁体字、そして日本語を同一のフローに取り込む。

```text
テキストと対象 locale -> NFC 正規化 -> 日本語の断片を保護 -> 固有名詞を保護 -> 簡体字へ正規化 -> OpenCC で台湾または香港の字形へ変換 -> UI オーバーライドを適用 -> プレースホルダを復元 -> キャッシュへ書き込んで返却
```

外部へエクスポートされるのは、言語ドメインと繁体字分岐の判定（`isChineseContentLocale`、`isTraditionalChineseLocale`）、テキストレベルのメインエントリ `convertChineseText(text, locale, options)` とその繁体字ラッパー `convertTraditionalChinese`、オブジェクトと配列を再帰的に変換する `convertChineseValue` と `convertTraditionalValue`、識別子キーをスキップしてリンク接頭辞を書き換える `convertChineseContentValue(value, locale, key, options)`、行単位の変換 `convertChineseMarkdown` と `convertTraditionalMarkdown`、そして用語集のコピーを返す `getTraditionalChineseDefinition` である。

仕組みの要点：変換器は locale ごとに遅延初期化し、Map でキャッシュする。固有名詞はソース語の長さの降順で照合し、短い語が長い語を呑み込まないようにする。日本語の仮名範囲と日本語専用の字形集合は保護され、簡体字として扱われることはない。保護された断片は統一形式の仮プレースホルダでマスクし、変換後に復元する。プレースホルダが残った場合は例外を投げて用語集の整合性を保証する。UI オーバーライドテーブルは特定の UI 文字列を正確に置換できる。テキストキャッシュのキーは「locale + UI フラグ + 原文」で、上限は 50000 件、超過時はテーブル全体をクリアする。

### Markdown と構造化コンテンツの変換

`convertChineseMarkdown` は行単位で処理し、フェンス、ブロック級数式、日本語 HTML ブロックの 3 つの状態を維持する：フェンスとバッククォートのコードブロック、ブロック級数式の区間、日本語 HTML ブロックの内部をスキップする。locale に応じて地域別語形ショートコードの分岐を選択し、日本語と仮名を含むルビショートコードはそのまま保持する。HTML タグ内と Markdown リンクのターゲットにある先頭の `/zh` パス接頭辞を書き換える。HTTP、HTTPS、mailto の絶対 URL はそのまま保持する。それ以外のテキストはテキストレベルの変換に渡し、歌詞コントロールショートコードの地域引数も同様に現在の locale へ置き換える。

`convertChineseContentValue` は構造化コンテンツに対してより厳格である：翻訳キー、コード、slug、各種 ID はそのまま返し、ローマ字化したタイトル、日付、色フィールドもそのまま返す。`href`、`image`、`sourceUrl` などのリンクキーは先頭の `/zh` を現在の locale 接頭辞へ書き換える。通常の文字列はテキストレベルの変換に渡し、配列とオブジェクトは要素ごと、またはサブキーごとに再帰する。簡体字中国語以外の locale はこのフローに入らない。

### 繁体字分岐の生成と generated マーカー

`scripts/generate-traditional-chinese.mjs` はビルド時に派生を行う：`src/content/site` と `docs/manuals` を特定し、対象言語を `zh-tw` と `zh-hk` に固定する。走査して簡体字のソースファイルを見つけ、YAML frontmatter を解析し、frontmatter がなければエラーとする。同名の日本語ファイルに存在する可能性のある日本語の作品タイトルを復元用に読み込む。ソースのダイジェストを計算し、`serializeGeneratedMarkdown` で対象ファイルを出力し、frontmatter に `locale`、`generated: true`、`generatedFrom: 'zh'`、ソースハッシュを追加する。対象ファイルが既に存在し `generated` マーカーを持たない場合は手動保守ファイルとみなし、警告してスキップする。最後に、参照されなくなり、かつ `generated` マーカーを 依然として持つ残存ファイルを削除する。ここから 3 つの制約が得られる：通常の繁体字ページは生成パイプラインのみが産出できる。手動保守ページは明示的に `generated` マーカーを外す必要があり、生成器は黙って上書きしない。ソースハッシュが変化したときだけ再生成される。

`src/i18n/traditional-data.generated.mjs` は手修正してはならない 2 つのオブジェクトをエクスポートする：`traditionalDefinition`（バージョンは 1、各項目は `source`、任意の `preserve`、任意の台湾・香港の目標表記、`category` を含む）と `uiOverrides`（言語をキーとする、簡体字から台湾繁体字・香港繁体字への正確な置換テーブル）である。これらは `scripts/sync-traditional-definition.mjs` が `public/TraditionalChineseConvert.json` から同期し、インポート時に凍結される。調査時は次を確認する：項目に `preserve` が必要か、台湾繁体字と香港繁体字の表記がそれぞれ記入されているか、日本語の断片が保護集合に含まれているか、ログにプレースホルダ残存の例外が出ていないか、ソースファイルが frontmatter を欠いていないか、繁体字の欠落が対象ファイルを手動ファイルとしてスキップしたことに起因していないか。

## テーマ、モーション、アクセシビリティ

`appearance.mjs` は副作用のない純粋関数モジュールであり、3 つのストレージキー `themeStorageKey`、`accentStorageKey`、`occasionStorageKey`、3 組の値集合 `themeValues`（`light`、`dark`、`system`）、`accentValues`（`mono`、`blue`、`violet`、`amber`）、`occasionValues`（`on`、`off`）、不正な値を既定値へ戻す `normalizeTheme`、`normalizeAccent`、`normalizeOccasion`、そして `system` モードでメディアクエリの結果から実際のテーマを決める `resolveTheme(preference, dark)` を定義する。`src/scripts/themeToggle.js` はデータ属性とローカルストレージの双方向同期を担う：テーマ、アクセント、季節のボタンをクリックすると適用して永続化し、`storage` イベントに応答してタブ間で同期し、ダークのメディアクエリ変化を監視してテーマを再計算し、同じ `role="radiogroup"` 内のラジオボタンに矢印キーと Home / End のナビゲーションを提供する。UI Tokens のバージョンは `uiTokensVersion.mjs` がビルド時に `public/ui-tokens.css` を読み取り、その SHA-256 の先頭 12 桁の十六進数を取り出して作る。`scripts/sync-ui-tokens.mjs` はスタイルをバックエンドモジュールへシリアライズし、ゲームページのスタイル参照を更新してバージョンパラメータを付与し、折りたたみモーションの実装をエクスポートしてエッジ側での再利用に供し、端末フォントとライセンスをコピーし、`--check` で検証のみを行い非ゼロコードで終了することをサポートする。

| モーションモジュール | 責務 |
|---|---|
| `detailsMotion.mjs` | 折りたたみ要素の高さトランジション。展開と折りたたみの高さを自動計測し、`wiki:details-state` イベントを維持する |
| `disclosureMotion.mjs` | 任意のコンテナの高さと不透明度のトランジション。`{ setOpen, dispose }` を返す |
| `navigationMotion.mjs` | History API のエントリインデックスからジャンプ方向（戻る／進む）を導出する |
| `uiMotion.mjs` | パネルのフェードイン変位とタブトラックのスライダー |

4 つのモジュールはいずれもアニメーションに入る前に `prefers-reduced-motion: reduce` を検出し、命中すればスキップする。アニメーションのインスタンスは要素をキーとする `WeakMap` で保持し、要素が回収されれば自動的にクリーンアップされる。

アクセシビリティの要点：ネタバレ単位はフォーカス可能で、`aria-expanded` が開示状態に合わせて切り替わり、確定キーはジャンプを起こさずに内容を解除できる。折りたたみパネルは閉じたときにフォーカスできず、隠し領域はアクセシビリティツリーに入らない。目次リンクは `aria-current` を書き込み、対象の見出しには負の `tabindex` を設定してフォーカスする。テーブルは横スクロール可能な領域で包み、読み上げ用ラベルを提供し、コードブロックにはコピーボタンを用意して失敗時には自動的にテキストを選択する。視差効果を減らす設定が有効な場合、スクロールとトランジションはアニメーションなしの状態へ退行するが、これは規範に沿った挙動であり欠陥ではない。言語切り替えリンクは `lang` と `hreflang` を保持する。

## モジュール責務の対照表

| モジュールまたはパス | 中核の責務 | 主な入出力または依存 |
|---|---|---|
| `src/lib/markdown.mjs`、`src/lib/articleMarkdownRenderer.mjs` | サイトレベルの Markdown オプションと同期的な記事描画 | `siteMarkdownOptions`、`renderMarkdownDocument` → `{ html, headings, metadata }`；`articleHTML(body, locale)` |
| `src/lib/wikiMarkdownPolicy.mjs`、`src/lib/htmlPolicy.mjs` | プラグイン登録の境界と許可リスト | `wikiRemarkPlugins`、`wikiRehypePlugins`、`wikiExternalLinks`；`wikiHtmlSchema`、`clobberPrefix` |
| `src/lib/wikiShortcodes.mjs`、`src/lib/wikiInlineShortcodes.mjs`、`src/lib/shortcodeArguments.mjs` | ショートコードと引数の解析 | `renderInlineShortcode(name, args)` は未知の場合 `null` を返す；`splitShortcodeArguments` |
| `src/lib/documentAnchors.mjs` | アンカーのセキュリティ強化 | `rehypeDocumentAnchors({ prefix })` |
| `src/lib/entityRegistry.mjs`、`src/lib/wikiLinks.mjs`、`src/lib/articleWikiLinks.ts`、`src/lib/savedEntryLink.mjs` | レジストリ、参照解決、本文書き換え、ブックマークのアップグレード | `renderWikiLinks` → `{ html, previews, missing }`；`linkArticleBody`；`resolveSavedEntryPath`；`src/data/entity-redirects.json` |
| `src/lib/readerEnhancements.mjs`、`src/lib/readerInteractions.mjs`、`src/lib/spoilerInteraction.mjs`、`src/lib/recordExpansion.mjs` | リーダー拡張、イベント委譲、ネタバレ、バッチ展開 | `enhanceReader(root, locale)`、`initializeReaderInteractions(root)`、`handleSpoilerActivation(event)`、`expandRecordBatch` |
| `src/lib/readingNavigation.mjs`、`src/components/TableOfContents.astro` | スクロールオフセットと目次のインタラクション | `getReadingAnchorOffset(target)`；`{ depth, slug, text }` を消費し、`wiki:toc-refresh` を監視する |
| `src/lib/i18n.mjs`、`src/lib/traditionalChinese.mjs`、`src/i18n/traditional-data.generated.mjs` | 言語メタデータ、文言フォールバック、簡繁変換 | `localeProfiles`、`resolveLocaleCopy`、`buildLocaleLinks`；`convertChineseText`、`convertChineseMarkdown`；`traditionalDefinition`、`uiOverrides` |
| `scripts/generate-traditional-chinese.mjs` | 繁体字分岐の生成 | `generated` マーカー付きの繁体字ファイルを出力する |
| `src/lib/appearance.mjs`、`src/lib/uiTokensVersion.mjs` | テーマの正規化と Tokens のバージョン番号 | ストレージキーと値集合、`resolveTheme`；スタイル SHA-256 の先頭 12 桁 |

## 関連ページ

- サイト全体のアセンブリとコンテンツ契約については [/ja/docs/repowiki/architecture-overview/](/ja/docs/repowiki/architecture-overview/) を参照。
- 描画と変換に関連するビルドスクリプトと検証については [/ja/docs/repowiki/build-and-quality-toolchain/](/ja/docs/repowiki/build-and-quality-toolchain/) を参照。
