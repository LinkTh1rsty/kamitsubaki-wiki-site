---
book: repowiki
chapter: build-and-quality-toolchain
locale: ja
order: 10
title: "ビルド・デプロイ・品質検証"
summary: "ローカルの事前検証から Pages への公開まで、実行環境、生成物、テスト、プレビュー、障害の切り分けを解説する。"
---

> ログに出る工程名から、どの生成物を調べればよいか分かる。アセット一覧、静的 HTML、本番 API の接続先は個別に検証できる。

## ビルドの全体像

`pnpm build` は Astro を起動する前に `prebuild` を実行し、依存アセットの準備、コンテンツの検証、繁体字版の生成を順に行う。本番用の `pnpm release:build` では Git の基準コミットの確認、テスト、サービス URL の設定、出力の監査も行う。通常の CI ビルドが担当するのはこの一部である。

```text
release-build.mjs
  -> generate-traditional-chinese.mjs -> run-tests.mjs -> check-ui-icons.mjs
  -> build-online.mjs -> pnpm build (prebuild -> astro build) -> dist
                      -> audit-online-build.mjs
```

Astro の設定は `output: 'static'`。動的リクエストは[エッジ関数](/ja/docs/repowiki/edge-functions-and-apis/)、入力モデルは[エンティティレジストリ](/ja/docs/repowiki/content-model-and-registry/)、検索用の生成物は[インデックスの分割](/ja/docs/repowiki/search-and-index-shards/)を参照。

## スクリプトと役割

| モジュール | 役割とインターフェース |
| --- | --- |
| `package.json` | ライフサイクルフック（`predev`, `prebuild`, `pretest`, `precheck`） |
| `.github/workflows/ci.yml` | PR と主要ブランチを14工程で検証 |
| `.github/workflows/sync-contributors.yml` | Git 履歴と GitHub アカウントの定期同期 |
| `astro.config.mjs` | 静的出力、キャッシュ、ポート、Astro インテグレーション、Vite プラグインを設定 |
| `scripts/release-build.mjs` | 4個の子プロセスと開始・終了時の基準確認を制御 |
| `scripts/check-node-version.mjs` | 指定バージョンと検証関数を公開: `requiredNodeVersion`, `assertNodeVersion` |
| `scripts/release-baseline.mjs` | ブランチ、リモート、作業ツリーを照合: `assertReleaseHead`, `checkReleaseBaseline` |
| `scripts/generate-traditional-chinese.mjs` | 簡体字のコンテンツとマニュアルから台湾・香港向けの繁体字版を生成 |
| `scripts/run-tests.mjs` | テストを収集・実行: `tests/*.test.mjs` |
| `scripts/check-ui-icons.mjs` | ソース内の参照をアイコン登録表と照合: `siteIcons` |
| `scripts/build-online.mjs` / `scripts/audit-online-build.mjs` | 本番設定でビルドし、HTML とファイル数を検査 |
| `scripts/workspace-boundary.mjs` | 分離したワークスペース用の開発ミドルウェア、CSP、デバッグルート |
| `scripts/thumbnail-integration.mjs` / `scripts/generate-thumbnails.mjs` | Astro フックから複数幅の WebP 画像とマニフェストを生成 |
| `src/lib/imageAssets.mjs` | マニフェストから表示用サムネイルを選択 |
| `scripts/dev-online.mjs` / `scripts/dev-tunnel.mjs` | 本番 API を使うローカルプレビューと HTTPS トンネル |
| `scripts/validate-content.mjs` / `scripts/check-docs.mjs` | エンティティ間の関係、ギャラリー、マニュアル、文書リンクを検証 |
| `scripts/audit-pages-assets.mjs` | ファイル数と個々のサイズを集計 |
| `scripts/audit-lyrics-timestamps.mjs` / `scripts/fetch-lyrics-timestamps.mjs` | 同期歌詞のタイムスタンプを検証・取得 |
| `scripts/search-index-integration.mjs` / `scripts/eval-search-harness.mjs` | 検索インデックスを分割して出力し、検索結果を検証 |
| `scripts/sync-contributors.mjs` | コミット履歴を解析し、投稿者のアカウントを特定して分割送信 |
| `scripts/check-tiptap-compatibility.mjs` | エディタでのシリアライズ前後の表示を比較 |
| `scripts/sync-ui-tokens.mjs` | デザイントークンのスナップショット、フォント、バージョン指定を同期 |
| `scripts/v3/check-built-links.mjs` | ビルド後のファイル構成で内部リンクの解決を検証 |

## prebuild の実行順序

`package.json` は最初の12個のコマンドを `&&` でつなぐ。途中で失敗すると Astro のコンパイル前に停止する。ログで最初に失敗したコマンドを単独で再現できる。

| 順番 | コマンド | 確認項目・生成物 |
| --- | --- | --- |
| 1 | `node scripts/check-node-version.mjs` | 実行中の Node を指定バージョンと照合 |
| 2 | `node scripts/sync-support-catalog.mjs` | 支援カタログを書き込み先へ同期 |
| 3 | `node scripts/generate-support-qr.mjs --check` | QR 画像の寸法と内容を照合 |
| 4 | `node scripts/sync-traditional-definition.mjs` | 繁体字変換用の辞書を同期 |
| 5 | `pnpm build:site-components` | 共通 UI コンポーネントをコンパイル |
| 6 | `node scripts/build-game-ui.mjs` | ゲーム用 UI アセットを生成 |
| 7 | `pnpm build:editor` | エディタのプラグインとワークベンチをビルド |
| 8 | `pnpm validate:content` | コンテンツの仕様を検証し、レポートを出力 |
| 9 | `pnpm i18n:generate` | 繁体字版を生成: `zh-tw`, `zh-hk` |
| 10 | `pnpm gallery:entities:check` | ギャラリーのエンティティ一覧を照合 |
| 11 | `pnpm gallery:imports:check` | 取り込み一覧を照合。古い場合の再生成: `pnpm gallery:imports:build` |
| 12 | `pnpm gallery:publication:check` | 公開一覧を照合。古い場合の再生成: `pnpm gallery:publication:build` |
| 13 | `astro build` | 事前検証が成功すると build 本体が出力: `dist` |

## ランタイムの検証とワークスペースの分離

`assertNodeVersion(version = process.versions.node)` は `.node-version` の前後の空白を除いて照合する。不一致なら `required by .node-version` を含むエラーとなる。`checkNodeVersion()` は成功時に `[node-runtime]` と `process.execPath` を出力する。CI のインストール後、本番設定でのビルド、リリース、貢献者同期でも同じ検査を行う。

Vite の `configureServer` で `workspace-local-boundary` を登録する。サーバー側のフラグが文字列 `true` なら、`workspaceAccountRegistry(process.env)` が API、Wiki、Companion のオリジンを解決する。未設定、形式不正、重複はそれぞれ異なるエラーになる。

| 制約 | 設定と診断 |
| --- | --- |
| 分離フラグ | `WORKSPACE_ISOLATED=true`, `PUBLIC_WORKSPACE_ISOLATED=true` |
| 必須オリジン | `PUBLIC_WORKSPACE_API_ORIGIN`, `PUBLIC_WORKSPACE_WIKI_ORIGIN`, `PUBLIC_WORKSPACE_COMPANION_ORIGIN` → `Missing workspace origin` |
| 形式 | `http://127.0.0.1:port` を使用。認証情報、追加のパス、クエリ、フラグメントを含めない: `Invalid workspace loopback origin` |
| 一意性 | 3個の異なるオリジン: `Workspace service origins must be distinct` |
| ポート例 | Wiki / Companion / API: 18000 / 18001 / 18002（integration: 18440 / 18444 / 18441） |

ミドルウェアは CSP を一度組み立て、応答に `X-Workspace-Environment: isolated-local` を付ける。既定の取得元とベース URL は同一オリジンに限定し、object は無効にする。開発用スクリプトには inline、eval、API、スタイルには inline、フォントには data、画像には data、blob、登録済みオリジンを許可する。メディアと worker は同一オリジンと blob、接続は各サービスと対応する WebSocket、フォームと frame は信頼済みオリジンを使用する。テストでは主要な指令にワイルドカードや広範な `https:` 指定がないことを確認する。

ポスター、ダッシュボード、バージョン、告知のプレビューはメモリ上の状態と `no-store` を使う。`/__local__/dashboard/version` への POST は `Origin` が `registry.wiki` と一致する場合に限る。5言語のイベント・シリーズへの GET は元のパスを `/__local__/render` の後に付けて API に送り、404 または例外なら `next()` に委ねる。

## リリースビルドと生成物の監査

### 開始・終了時の確認とリリース情報

`release-build.mjs` は Node を確認し、`CF_PAGES_BRANCH === 'main'` または `--production` の場合、4つの子タスクの前後に基準を照合する。各タスクは環境と標準入出力を引き継ぎ、`spawnSync(process.execPath, args)` で順番に実行する。失敗時の終了コードは `result.status ?? 1`。

`assertReleaseHead` は HEAD、リモートの main、ビルド対象のコミット、ブランチを照合する。Git は `-c core.fsmonitor=false` で実行する。ブランチは Pages の変数または現在のブランチ、ビルド対象は `CF_PAGES_COMMIT_SHA` または HEAD から取得する。`git ls-remote origin refs/heads/main` で現時点の基準を取得し、`git status --porcelain` が空であることを確認する。開始時に記録したコミットが終了時と異なれば `Source changed during build.` となり、一致すればリリース情報を書き込む。

### build-online.mjs が上書きする設定

スクリプトは `process.env` をコピーし、次のキーを上書きして `pnpm build` を実行する。成功後に `audit-online-build.mjs` を読み込むため、ローカルのフィクスチャの URL が本番の生成物に混入するのを防げる。

| 変数 | 値 |
| --- | --- |
| `PUBLIC_SITE_URL` | `https://kamitsubaki.wiki` |
| `PUBLIC_EDITOR_ENABLED` / `PUBLIC_EDITOR_LOCAL` | `true` / `false` |
| `PUBLIC_EDITOR_API_BASE`, `PUBLIC_ARTICLE_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_GALLERY_API_URL`, `PUBLIC_COMMUNITY_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_AI_OBSERVER_API_BASE`, `PUBLIC_SUPPORT_API_BASE`, `PUBLIC_COLLABORATORS_API_BASE` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_EVENTS_API_BASE` | `https://kamitsubaki-events-api.apikatsuwiki.workers.dev` |

### 監査項目とプレビューモード

5言語それぞれについて、エディタ、記事投稿ページ、10個の操作ページを読む。エディタでは投稿を有効、ローカルモードを無効にし、本番 API を指定する。`ve-pr-unavailable` が含まれていてはならない。記事投稿の検査対象は `data-article-api`。ギャラリー、写真管理、分類、メディア、クリエイター、年表投稿、イベントの一覧・申請・閲覧、シリーズ閲覧の `data-api` を照合し、API 属性にループバックアドレスがないことを確認する。簡体字トップページはエディタを読み込まず、編集ページは `/_editor/workbench.js` を読み込む。最後に `dist` 配下を再帰的に数え、20,000ファイルを超えると失敗する。

機能ブランチでは `pnpm build:online` で本番設定のビルドと監査だけを実行できる。公開スクリプトを本番モード以外で直接起動すると基準の確認を省略する。本番モードではリモートと一致するクリーンな main が必要になる。

## 環境変数と設定

| 設定 | 使用箇所・既定値 |
| --- | --- |
| `.node-version`, `engines.node`, `packageManager` | Node 24.22.1（≥24.22.1, <25）, `pnpm@11.1.1` |
| `CF_PAGES_BRANCH`, `CF_PAGES_COMMIT_SHA`, `--production`, `--final` | 公開モード、対象コミット、最終確認を指定 |
| `PUBLIC_SITE_URL`, `NODE_ENV` | Astro はプロセスの URL、`loadEnv`（既定は production）、`productionOrigin` の順で参照 |
| `WIKI_ASTRO_CACHE_DIR`, `VITE_CACHE_DIR` | Astro と Vite のキャッシュを個別に指定し、並列起動時の競合を防ぐ |
| `ONLINE_INTEGRATION`, `PORT`, `allowedHosts` | オンライン連携時はポート4322を固定し、トンネル側の既定値は4321。Vite の許可ホストは `dev.kamitsubaki.wiki` |
| `KAMITSUBAKI_DEV_TUNNEL_TOKEN_FILE` | 既定はホームディレクトリ内のトークンファイル: `.cloudflared/kamitsubaki-local-dev.token` |
| `PAGES_MAX_FILES`, `CLOUDFLARE_PAGES_MAX_ASSET_BYTES` | アセット監査で使うファイル数設定と単一ファイルのサイズ上限定数。既定値は20,000件と25 MiB |
| `WIKI_BACKEND_CHECKOUT` | バックエンドの場所。未指定時は隣接する backend、kamitsubaki-wiki-site-backend の順で検索 |
| `CONTRIBUTORS_API_BASE`, `CONTRIBUTORS_COMMIT_BASE_URL`, `CONTRIBUTOR_SYNC_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPOSITORY` | 貢献者同期の宛先、コミット URL、認証、アカウントの照合 |
| `PUBLIC_GALLERY_R2_URL` | ギャラリーの公開アセットのベース URL |

## 生成物と出力先

| 場所 | 内容と利用先 |
| --- | --- |
| `dist` | Pages で配信する5言語の静的 HTML、CSS、JS、公開画像 |
| `.local/release-start.json` / `dist/.well-known/wiki-release.json` | 開始時のコミットと本番リリース情報（version、commit、branch、builtAt、includes） |
| `docs/v3/reports/validation.json` | コンテンツ検査のエラー・警告レポート |
| `public/thumbnails/<hash>-<width>.webp` | 元画像から生成した複数幅の画像 |
| `.cache/image-thumbnails/manifest.json` | ビルドとページ描画が共用する画像マニフェスト |
| `node_modules/.astro/kamitsubaki-thumbs/` | 永続キャッシュ: `manifest.json`, `files/` |
| `public/_editor/workbench.js` | 編集ページ専用バンドル |
| `public/ui-tokens.css` | CSS の SHA-256 の先頭12桁をゲーム用 HTML 2本の URL に付与 |
| `public/_routes.json`, `public/_headers` | Functions のルーティングと Pages の応答ヘッダー |
| `node_modules/.vite-online` | オンライン連携プレビュー専用の Vite キャッシュ |

静的デプロイでは SSR プロセスは常駐しない。ブラウザのオブジェクト、SSE、WebSocket、負荷の大きい対話モジュールはクライアント側の入口や操作後に初期化する。ビルド時のブラウザ API への依存と、閲覧ページでのエディタ読み込みを防げる。

## Cloudflare Pages とプレビュー

Pages が静的ファイルを配信し、`public/_routes.json` が Pagefind のフラグメント、記事・コミュニティの動的サイトマップ、記事閲覧、イベント・シリーズを Functions に振り分ける。拡張ブランチには Nearby と高徳地図のプロキシもあり、ルート、バインディング、開発用プロキシの設定はデプロイする版に依存する。この基準ブランチの Vite プロキシは `visualExplorerProxy()`。

拡張ブランチの高徳地図プロキシは実行時の `AMAP_JS_KEY` と `AMAP_SECURITY_CODE` を読み、リクエスト元と公開キーを検証して、許可した上流パスに `jscode` を付ける。正常な準備確認には204、GET 以外には405、不正なオリジンまたはキーには403、未知のパスには404を返す。上流のリダイレクトは502に変換し、Location と Set-Cookie は転送しない。公開環境の調査では、ページ側の `PUBLIC_AMAP_KEY` と Worker 側のバインディングを個別に確認する。

| 起動方法 | 動作 |
| --- | --- |
| `pnpm dev` / `pnpm preview` | 開発サーバーを起動／ビルド済みサイトを確認 |
| `pnpm dev:editor` | 専用設定でローカルエディタを4358番に起動: `astro.editor.config.mjs` |
| `pnpm dev:online` | 本番サービスに接続しローカル編集モードを無効にして `127.0.0.1:4322` で起動。キャッシュを分離し、SIGINT、SIGTERM、終了コードを転送 |
| `pnpm dev:tunnel` / `pnpm dev:https` | トンネルのみ起動。後者は `--with-astro` で待ち受け中のポートを再利用し、空いていれば Astro を起動 |

トンネルスクリプトは Homebrew、/usr/local、PATH の順に cloudflared を探す。トークンファイルがなければ復元用コマンドを表示し、終了コード1で停止する。既定では Wiki 開発ホストが4321番、Companion 開発ホストが4322番に接続する。`auditPagesAssets(outputDirectory, options)` は最上位ディレクトリごとに集計し、大きいファイルを列挙する。上限に近づくと警告し、超過すると終了コードを1にする。

## サムネイル生成と Astro 連携

Astro の `integrations` に `thumbnails()`、`searchIndex()`、`pagefind()` を登録する。サムネイル用プラグイン `wiki-static-thumbnails` の処理は次の順で進む。

| フック | 処理 |
| --- | --- |
| `astro:config:setup` | `fileURLToPath(config.root)` でルートを取得し `generateThumbnails({ root, log })` の完了を待つ |
| `astro:server:setup` | public/images の add、change、unlink を監視。350 ms 待って変更をまとめ、順次再生成し、成功時に full-reload を送信、失敗時にログを記録 |
| `server.httpServer` → `close` | タイマーと3つのリスナーを解除 |

`public/images` 配下の通常画像（jpg/jpeg/png/webp/avif/tif/tiff/gif）を再帰的に走査し、破損画像、寸法不明、アニメーションは除外する。変換設定、Sharp の版、入力バイト列から算出した SHA-256 の先頭20桁がキャッシュキーになる。EXIF に従い自動回転し、方向5～8では幅と高さを入れ替える。96、192、480、960の各幅を元画像の幅で頭打ちにし、重複を除く。拡大せず quality 78、effort 4 で WebP を生成する。既定の並列数は4。一時ファイルに書いてから rename し、EPERM/EEXIST 時は一時ファイルを片付ける。

マニフェストは `recipe` と `images` を持ち、各画像に `hash`、`width`、`height`、`bytes`、`variants[]` を記録する。キーはスラッシュに統一し、監視側は OS の区切り文字を含む絶対パスの前方一致で判定する。読み取り側は `mtimeMs` の変化でメモリ上の内容を更新し、`/images/` のみを扱う。`thumbnailUrl` と `thumbnailCatalog` は該当サイズがなければ元画像を使う。再生成するには Astro を停止し、元画像を残してサムネイルの出力とキャッシュを片付け、`pnpm images:generate` を実行する。

## テストと品質検証

| コマンド | 検査範囲・診断 |
| --- | --- |
| `pnpm test` / `node --test <path>` | Node テストを一括または単独で実行し、子プロセスの終了状態を `process.exitCode` に反映 |
| `pnpm validate:content` | 登録表、分類ツリー、イベント、ギャラリー、本文の整合性を検査し validation.json に出力 |
| `pnpm docs:check` | 空の分冊、章順と5言語の対応、移行先、ローカルリンクを検査。リンク解析前にコードブロックを除外 |
| `pnpm check:ui-icons` / `pnpm icons:generate` | フロントエンドの参照を `src/lib/icons.mjs` と照合し、未登録ならパスと名前を表示。後者はアイコンを生成 |
| `pnpm lyrics:timestamps:audit -- --strict` | 同期歌詞を検査し、厳密モードでは違反時に異常終了 |
| `pnpm lyrics:timestamps:fetch` | 歌詞の取得。試行、再取得、キー・件数指定に対応: `--dry-run`, `--refresh-all`, `--list-only`, `--key=`, `--limit=` |
| `pnpm pages:assets:audit` / `pnpm check:online-build` | アセット上限／5言語のページ、API、ワークベンチを検査 |
| `node scripts/v3/check-built-links.mjs` | 実際の生成物でリンクとアセットのパスを検査 |
| `pnpm ui:tokens:check` / `pnpm ui:tokens:sync` | トークンのスナップショット、共通アニメーション、フォント、OFL ライセンスを検証・同期 |
| `pnpm check:tiptap` | 表示結果、保護対象ソース、ドメインノードの編集可否から判定を出す。厳密モードと JSON レポートに対応 |
| `pnpm eval:search dist` | インデックス構造、エンティティの可視性、検索結果を検証 |
| `pnpm check:mature-components` | コンポーネント、ゲーム、支援カタログなどの生成物を順に検査 |

`scripts/run-tests.mjs` は tests 配下の .test.mjs を並べ替え、現在の Node の `--test` に渡す。バックエンドの準備完了条件は `src/editor/domain.js` と記事用マイグレーション0021、0023の存在。未準備なら creator-workflow-integration、article-associations、content-layout、entity-maintenance、community-locations の5つをスキップする。最後のテストには位置情報用ランタイムの生成物も必要になる。ネットワーク、音声、検索の依存は固定フィクスチャで分離できる。

コンテンツ検証では簡体字原文に Zod スキーマを適用し、分類メタデータ、役割・ジャンル・タグ・楽曲・イベント種別の語彙、エンティティの辺、分類ノード、WikiLink のアンカーを確認する。イベント・画像では ID、日付精度、原語、出典、投稿者、パスも検査し、移行時は原文ハッシュを維持する。歌詞監査は混入、時刻形式、曲長超過、日本語部分の時刻逆行、同一言語コンテナの重複、言語間の時刻不一致を区別する。取得はレートを制限し、登録済み NetEase ID、LRCLIB、NetEase 検索、QQ Music、Kugou の順で試行する。

```bash
pnpm check:ui-icons
pnpm docs:check
pnpm lyrics:timestamps:audit -- --strict
pnpm test
pnpm build:online
pnpm pages:assets:audit
```

## CI/CD と自動化

| ワークフロー | 起動条件・環境 |
| --- | --- |
| `ci.yml` | すべての PR と main または release/** への push。Ubuntu 上で contents: read 権限を使用 |
| `sync-contributors.yml` | 毎日 UTC 03:17 または手動で起動。main でバージョンファイル、実行環境チェック、src/content、同期スクリプト、ワークフロー自体が変わった場合も起動。全履歴を取得 |

`verify` は `actions/checkout@v7`、`pnpm/action-setup@v6`、`actions/setup-node@v7` を順に使用し、pnpm をキャッシュして Node の固定バージョンを検証する。`pnpm install --frozen-lockfile` の後、トークン、アイコン、テスト、Astro の型、文書、歌詞時刻の厳密検査を実行する。ビルド時にエディタを有効化して本番 API を指定し、最後に生成リンクと Pages のアセット上限を確認する。PR ラベルはこの順序に影響しない。

貢献者同期には `CONTRIBUTOR_SYNC_TOKEN` が必要で、未設定なら `::error::` を出して終了する。`contributor-history.mjs` は git log からコミット、作者、日時、要約、パスを抽出し、コンテンツと機能開発に分類する。(commit, contributor, collection, entryId) で重複を除く。`github-contributor-identity.mjs` はコミットと関連 PR を調べ、結果を Map に保存する。照合できなければ元の作者情報を保持する。provider が github、githubLogin があり、ID が github: で始まるイベントだけを `contributor-sync-client.mjs` が分割送信する。

## 運用・セキュリティ・障害調査

`public/_headers` は includeSubDomains を含めずに HSTS を1年間設定し、既定でカメラ、マイク、位置情報、決済、USB を無効にする。管理画面では埋め込みプレビューを使用する。コンテンツは描画時に `wikiHtmlSchema` と `rehype-sanitize` で検査し、ブラウザ側では別途 DOMPurify を使う。メディアのショートコードはいったん非実行のプレースホルダーにし、サニタイズ後に残ったマーカーだけを信頼済み iframe に変換する。その後 KaTeX、Shiki、外部リンク処理を適用する。

許可リストには ruby、details、figure などの意味要素、wiki-speech と独自メディア要素、一部のクラス、歌詞ボタン、画像説明・読み込み属性、数式コードの印が含まれる。原文の script、style、iframe、object、embed、form、イベント属性、インラインスタイルは除去し、id/name には wiki-content- を付ける。外部ライセンスは `licenses/` に収録する。

公開前に基準コミット、5言語のエディタ、API、ファイル数、重いアセットの読み込み先を確認する。デプロイに回帰があれば Pages の履歴から CI と本番設定の監査に通った版を復元する。ソース修正が必要なら原因の変更を revert し、整合した main から再ビルドする。

### 症状別の切り分け

| 症状 | 確認と対処 |
| --- | --- |
| `required by .node-version` | pnpm node:check でバージョンと execPath を照合し、指定の Node に切り替えて端末を開き直す |
| prebuild・繁体字生成に失敗 | 失敗した工程を単独実行し、frontmatter、generated フラグ、原文、古いマニフェストを確認 |
| 未登録アイコン・不安定なテスト | siteIcons を照合。該当テストのみで再現し、バックエンドの版と固定フィクスチャを確認 |
| Astro 成功後に監査で失敗 | 生成 HTML の data-*-api と編集フラグ、閲覧／編集ページの workbench 読み込みを確認し dist を再生成 |
| ファイル数超過・最終基準の不一致 | ディレクトリ別の件数、開始コミット、リモート main、未コミット変更を確認し、原因を直して再ビルド |
| Node・CI のメモリ不足 | Markdown、索引、画像、エディタの工程別にピークを確認し、高負荷タスクの分離または並列数の削減を行う |
| CSP による遮断・オリジンエラー | 両フラグと重複しない3つのループバックアドレスを確認し、ネットワークパネルで実際の宛先とヘッダーを照合 |
| トークン欠落・502・ポート競合 | トークンファイルとトンネルを確認し、127.0.0.1:4321 に直接接続して待ち受けを検証 |
| サムネイルが空・更新されない | public/images 内か、350 ms 経過したか、ファイルがロックされていないかを確認し、必要なら一覧を再生成 |
| HTML が除去される・検索結果が出ない | wikiHtmlSchema に合う Markdown またはショートコードを使用。pnpm eval:search dist で生成済みインデックスを検証 |
