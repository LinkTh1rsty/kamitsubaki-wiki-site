---
book: repowiki
chapter: visual-archive-gallery
locale: ja
order: 7
title: "画像アーカイブとアルバムギャラリー"
summary: "gallery.ts を起点に、データモデル、Uppy のアップロード、IndexedDB の下書き、キャラクター一覧、表紙プレビュー、メタデータ検証、ビルド時のマニフェスト検査を解説する。"
---

> 画像の選択からステージング、下書きの同期までをたどる。公開ギャラリーでは、キャラクター別の集計とサムネイル候補を使って収録作品を表示する。

## 構成とモジュールの責務

`src/lib/gallery.ts` の `initGallery()` はキャラクターグリッド、絞り込みフォーム、アルバムカード、写真ビュー、一括アップロードを接続する。`[data-gallery]` から `data-api`、`data-image-origin`、`data-locale`、`data-copy` を取得し、末尾のスラッシュを除いた `api` を使って `api + '/api/gallery' + path` に `cache:'no-store'`、`AbortSignal.timeout(8000)` でアクセスする。下書きの保存先は IndexedDB の `kamitsubaki-gallery-uploads-v1` にある `drafts`。下書きと審査の流れは [編集・投稿の流れ](/ja/docs/repowiki/editor-and-submission-workflow/) を参照。

```text
写真を選択 -> キャラクターとセットを指定
メタデータを入力 -> galleryQueueSummary
ファイルをステージング -> 転送結果を記録
問題一覧を確認 -> 該当フィールドへ移動
準備が整ったバッチ -> 審査に提出
下書きの変更 -> ローカル保存とクラウド同期
```

| モジュール | 役割 | 入出力と依存先 |
| --- | --- | --- |
| `src/lib/gallery.ts` | 初期化、ルーティング、セットのキャッシュ、表紙の描画 | `[data-gallery]`, `/api/gallery`, `gallery-entities.json`, `galleryPresentation.mjs` |
| `src/lib/galleryQueue.mjs` | 問題の収集、フィールド検証、提出可否の判定 | `sets`/`files`/`locale` → `total/staged/failed/pending/issues/ready` (`resolveLocaleCopy`) |
| `src/lib/galleryUploadQueue.mjs` | Uppy による転送、進捗、再試行、中止、タイムアウト | `createImageUploadQueue`, `uploadGalleryFiles` (`@uppy/core`, `@uppy/xhr-upload`, `@uppy/status-bar`) |
| `src/lib/uploadPresentation.mjs` | 表示用の純粋関数と定数 | `uploadLimits`、`formatBytes`、`uploadProgress`、`uploadErrorCopy` |
| `src/lib/uploadStatusTarget.mjs` | StatusBar のマウント先を決定 | 既定の要素 `div.site-upload-status` (`role="status"`) |
| `src/lib/galleryDraftController.mjs` | ローカルスナップショットとリモートバッチの同期、競合解決 | 外部から渡すコールバック `request`, `saveLocal`, `readSnapshot` |
| `src/lib/galleryDraftStore.mjs` | IndexedDB の読み書き、キー移行、重複排除、並べ替え | `browserDatabase.mjs` → `galleryDraftKey`, `galleryDraft`, `listGalleryDrafts` |
| `src/lib/galleryRoles.mjs` | キャラクターの順序とグリッド操作 | `../data/classification-map.json` → `sortGalleryRoles`, `createGalleryRoleControls` |
| `src/lib/galleryRoleCatalog.mjs` | 表示名、別名、セット別集計 | `gallery-entities.json` を参照。DOM へのアクセスは不要 |
| `src/lib/galleryAlbumPreview.mjs` | アルバムの自動送り、画像の先読みとデコード、リスナーの解除 | `icons.mjs`、`matchMedia`、`document.visibility` |
| `src/lib/galleryPreviewImage.mjs` | サムネイル候補、フォールバック、`srcset`/`sizes`、サーバー用マークアップ | 文字列の整形と DOM 更新 |
| `src/lib/galleryPhotoMetadata.mjs` | タグ分割、文字数上限、ラベルの多言語化 | `photoFieldLimits`、`updatePhotoTags`、`photoMetadataCopy` |
| `src/scripts/galleryUploader.js` | ジョブと `manifest()` の組み立て、ファイル転送、進捗・問題の表示 | `galleryQueue.mjs`、`galleryUploadQueue.mjs` |
| `src/scripts/galleryPhotoUploader.js` | 写真の個別選択、ローカル検証、状態表示、再試行、中止 | `galleryPhotoMetadata.mjs`、`galleryUploadQueue.mjs` |
| `src/lib/activityPresentation.mjs`、`functions/_shared/communityPage.mjs` | イベントのポスターとコミュニティカードで縮小画像を共用 | `galleryPreviewMarkup` / `galleryPreviewAttributes` |

| 接続箇所 | 詳細 |
| --- | --- |
| ページのコンテナ | `[data-gallery-roles]` にキャラクター一覧、`[data-gallery-grid]` にアルバムカードを配置する。`appendFrom` で差分描画できる。ルートの引数は `entity`/`character`/`view`。 |
| プレビュー設定 | `previewOptions = {api, imageOrigin: root.dataset.imageOrigin \|\| 'https://images.kamitsubaki.wiki', local: JSON.parse(...)}`。 `local` は `[data-gallery-image-assets]` から取得する。キャラクターアイコン、表紙、複数画像のアルバムに `preview = (image, item) => applyGalleryPreview(image, item, previewOptions)` を適用する。 |
| 自動送りと依存関係 | `getSet(set.id).then(data => data.set.images \|\| [])` を `createGalleryAlbumPreview` の `load` に渡す。`getSet` は `Map<string, Promise>` に Promise を保持し、32 件を超えると最も長く使われていない項目を除く。`gallery.ts` は役割別の二つのモジュール、`galleryRoles.mjs` は分類マップ、`galleryUploadQueue.mjs` は Uppy に依存する。ページでは `applyGalleryPreview` と `createGalleryAlbumPreview`、サーバーでは `galleryPreviewAttributes` と `galleryPreviewMarkup` を使う。API は [エッジ関数と API](/ja/docs/repowiki/edge-functions-and-apis/) を参照。 |

## データモデルとページの状態

`src/lib/gallery.ts` では主要な四つのインターフェースを定義する。`initGallery()` は `facets`、`sets`、`photos`、`suggestedPhotos`、`nextOffset`、`total`、`catalogVersion`、`archiveReady`、`setFacetsReady`、`albumDisposals` を管理する。ディレクトリ更新時には `/facets` と `/sets/facets` を取得する。

| インターフェース | フィールド |
| --- | --- |
| `GalleryCharacter` | `id`, `name`, `url`, `image`, `labels` （言語別表示名） |
| `GalleryFacet` | `character`、`form`、`count`、`coverUrl` |
| `GalleryImage` | `id`、`src`、`thumbnail`、`width`、`height`、`title`、`name`、`notes`、`author`、`rightsBasis`、`sourceTitle`、`sourceUrl`、`form`、`date`、`setId`、`setTitle`、`character`、`setSourceTitle`、`setSourceUrl`、`mediaType`、`entityIds`、`tags`、`archiveProvenance`、`attributionStatus` |
| `GallerySet` | `id`、`character`、`title`、`form`、`date`、`notes`、`publisher`、`sourceTitle`、`sourceUrl`、`coverUrl`、`imageCount`、`coverImageId`、`images` |
| `archiveFacets` | `entityCounts` （`{id, count, coverUrl}` の配列）, `typeCounts`, `tag`, `unclassified` |

アップロードジョブと結果の型

| 名前 | 型 | 必須 | 用途 |
| --- | --- | --- | --- |
| `jobs[i].id` | `string` | 必須 | バッチ内で安定した識別子。`meta.relativePath` でファイルを区別し、結果を対応付ける。 |
| `jobs[i].name` / `file` | `string` / `File` または `Blob` | ファイルのみ必須 | 名前の既定値は `file.name`。Blob を Uppy のファイルデータとして渡す。 |
| `jobs[i].url` / `headers` | `string` / `object` | ジョブごと | `setJob` に登録し、`endpoint(file)` と `headers(file)` から参照する。転送先の URL が必要。 |
| `jobs[i].metadata` | `object` | 任意 | `JSON.stringify` でシリアライズし、リクエストの `metadata` に格納する。 |
| `options.signal` | `AbortSignal` | 任意 | バッチ全体を中止する。 |
| `options.locale` | `string` | 任意 | 既定値 `zh` (`en`/`ja`/`zh-tw`/`zh-hk`) |
| `options.onProgress` | `function` | 任意 | `(id, {loaded, total, percent, phase})` |
| `options.onResult` / `statusTarget` | `function` / 要素または関数 | 任意 | `({id, error, response})` / StatusBar のマウント先 |
| 結果 `id` / `error` / `response` | `string` / `Error` または `null` / `any` | — | 成功時は `error=null`、`response=response.body`。失敗時の `error` には `status`、`code`、`fileId`、`itemId` を付与できる。 |

検証に渡すオブジェクト

| オブジェクト | フィールド | 用途 |
| --- | --- | --- |
| `sets[]` | `id`、`title`、`character`、`metadata` | `author`、`sourceTitle`、`rightsBasis` などの既定値を持つアルバムグループ。 |
| `files[]` | `id`、`set`、`state`、`fileInfo`、`decodeError` | ブラウザー側のファイル項目。 |
| `files[]` | `author`、`sourceTitle`、`rightsBasis`、`rightsEvidence`、`sourceUrl`、`date`、`tags` | 写真単位の上書き値。 |
| 行内 `state` | `queued`、`staged`、`saving`、`uploading`、`failed` | 表示担当 `galleryPhotoUploader.js` |

## アップロードキューと進捗

`createImageUploadQueue({locale, onProgress, onResult, restrictions, onBeforeUpload, statusTarget})` は `{queue, results, setJob, destroy}` を返す。`queue` は `autoProceed:false` を設定した Uppy インスタンスで、`results` に結果を追記する。`setJob(id, job)` は `job.metadata` をシリアライズして `url`/`headers` を登録する。`destroy()` は `stopped=true` にしてからキューを破棄する。`onBeforeRequest(xhr)` は `xhr.timeout=120000` を設定し、`xhr.ontimeout` は `xhr` を弱集合 `timedOut` に加えて `xhr.onerror()` を呼ぶ。

| 設定 | 値 | 適用箇所 |
| --- | --- | --- |
| `uploadLimits.batchFiles` | `100` | Uppy `maxNumberOfFiles` と UI の検証 |
| `uploadLimits.fileBytes` | `20 * 1024 * 1024` (20 MiB) | Uppy `maxFileSize` と UI の検証 |
| `uploadLimits.concurrency` | `3` | `XHRUpload.limit` |
| `allowedFileTypes` | `image/png`、`image/jpeg`、`image/webp`、`image/gif` | 受け付ける MIME タイプ |
| `XHRUpload.timeout` | `0` → `xhr.timeout=120000` | プラグインのタイムアウトを無効にして各リクエストを 120 秒に制限する。 |
| `shouldRetry` | `status` = `0`/`408`/`429` または `>=500` | 再試行の対象外 `401`, `409` |
| `allowedMetaFields` | `['metadata']` | 送信するメタフィールドは `metadata` |
| `method`/`fieldName`/`formData`/`withCredentials` | `POST`/`image`/`true`/`true` | Cookie を付けて FormData を送信する。 |
| `endpoint(file)` / `headers(file)` | `byId.get(file.id)?.url` / `?.headers` | 対応するジョブがない場合、endpoint は `Error('图片还在准备，请稍后重试')` を投げる。 |
| `getResponseData` | `JSON.parse(xhr.responseText)` | 解析に失敗すると `copy.badResponse` を投げる。 |
| StatusBar | `hideUploadButton:true`、`hideCancelButton:false`、`hideRetryButton:true`、`hidePauseResumeButton:true`、`showProgressDetails:true` | 中止ボタンと詳細な進捗を表示する。 |

アップローダーは `uploadGalleryFiles(jobs, options)` を呼び出して `Promise<{id, error, response}[]>` を受け取る。

1. `signal.aborted` なら `DOMException(copy.aborted, 'AbortError')` を投げる。`jobs` が空なら空配列を返す。
2. `createImageUploadQueue` を一度呼ぶ。各ジョブについて `meta.relativePath = job.id`、`meta.metadata = JSON.stringify(job.metadata)` を指定して `queue.addFile` を実行し、`setJob(id, job)` で `url` と `headers` を登録する。
3. 制限違反のファイルは除外し、`{id: job.id, error: Error(copy.failed)}` を `onResult` に渡す。他の例外は再送出する。`byId.size === 0` の場合は直ちに `results` を返す。
4. `signal.abort` に `abort()` を登録する。`stopped=true` にして `queue.cancelAll()` を実行し、`cancel-all` イベントで `cancelled` を `aborted()` により reject する。
5. `await Promise.race([queue.upload(), cancelled])` を実行する。`finally` でリスナーを解除して `destroy()` を呼び、`XMLHttpRequest` のリソースを解放する。

```text
画面スクリプト -> uploadGalleryFiles
uploadGalleryFiles -> createImageUploadQueue
createImageUploadQueue -> Uppy キュー
Uppy キュー -> XHRUpload
XHRUpload -> POST /api/gallery
XHRUpload -> onProgress / onResult
onResult -> results 配列
```

`upload-progress` で `onProgress(job.id, uploadProgress(progress.bytesUploaded, progress.bytesTotal))` を呼ぶ。`percent` の上限は 100。`bytesUploaded >= bytesTotal` を満たすと `phase` が `uploading` から `saving` に変わる。`failed` の行には `retry` を表示する。`existingAsset.kind === 'public'` の重複画像には既存の公開画像をリンクする。

| エラー種別 | 条件 | `error.message` |
| --- | --- | --- |
| 通信失敗／タイムアウト | `xhr.status === 0` / `timedOut.has(xhr)` | `copy.network` / `copy.timeout` |
| 応答の解析失敗／その他 | `JSON.parse` の例外 / `error.message !== copy.badResponse` | `copy.badResponse` / `copy.failed` |
| 中止／制限違反 | `AbortError` / `isRestriction` | `copy.aborted` / `copy.failed` |
| ジョブが未登録の `endpoint` | `byId.get(file.id) == null` | `Error('图片还在准备，请稍后重试')` |

`upload-error` は `xhr.responseText` から `{error: {message, code, fileId, itemId}}` を解析し、詳細をエラーに付ける。`galleryPhotoUploader.js` の `request(...)` も同じ規約に従う。`uploadErrorCopy(locale)` は `zh`/`zh-tw`/`zh-hk`/`ja`/`en` の文言を選び、既定は `zh` となる。

## 下書きの管理

`GalleryDraftController` には `PUT /batches/{id}` 用の `id` と `kind` を渡す。既知の `batch` があれば `POST /batches` を省く。`version` の既定値は `batch.version`、次いで `0`。`readManifest`、`readSnapshot`（`manifest`、`files`、`cloudPending`、`conflict` を含む）、`localChain` で直列化する `saveLocal`、失敗時に `status` を返し得る `request`、コールバック `onState`、`onBatch`、`applyRemote` を渡す。同期を待つ時間は既定で `delay=700` ミリ秒。

| 状態変数 | 値 | 意味 |
| --- | --- | --- |
| `localState` | `local`、`saved`、`saving`、`error` | ローカル書き込みの状態。失敗時は `error` を保持する。 |
| `cloudState` | `local`、`pending`、`saving`、`saved`、`conflict`、`offline`、`login` | クラウド側の作成・書き込み状況、競合、通信状態、認証状態。 |
| `revision` | 非負整数 | `changed()` が加算する最新の編集番号。 |
| `savedRevision` | 非負整数 | サーバーが受理した最新のリビジョン。 |
| `conflict` | `null` またはリモートの応答 | 409 を受けると `resolve()` 用に競合を保存する。 |
| `flight` | `Promise` または `null` | 同時に呼ばれた同期処理は実行中のトランザクションを共有する。 |
| `closed` | `boolean` | 設定後は新たな保存とネットワーク書き込みを停止する。 |

| メソッド | 動作 | 副作用と例外 |
| --- | --- | --- |
| `state()` | `{local, cloud, conflict, error, id, version}` | ネットワーク通信は行わない。 |
| `emit()` | `onState(state())` | 状態を変更しない。 |
| `persist()` | スナップショットを取り、`saving` にして `localChain` に書き込みを追加する。結果は `saved` または `error`。 | 失敗を後続に波及させず、最新の書き込みだけが状態を更新する。 |
| `changed()` | `revision++` して `conflict` または `pending` にし、`error` を消去して保存する。競合がなければ `delay` 待って `sync()` を呼ぶ。 | 終了後と競合中はタイマーを起動しない。 |
| `ensureBatch()` | 既存の `batch` を返す。なければ `persist()` の後で `POST /batches` を呼び、`creating` の Promise を共有する。 | 終了後は `draft_closed` を投げる。応答喪失後の再試行でもローカルの期待バージョンを保つ。 |
| `sync()` | `flight` を共有し、`savedRevision >= revision` までマニフェストとバージョンをバッチに PUT する。`batch`、`version`、`savedRevision`、`cloudState` を更新して `persist()` を呼ぶ。 | 競合、認証、終了、通信エラーを個別に扱う。 |
| `resolve(choice)` | `status === 'draft'` が条件。`remote` では `applyRemote` の後に `savedRevision=revision` とする。`local` では `max(revision, savedRevision+1)` を取り `sync()` を呼ぶ。 | その他の選択は `invalid_conflict_resolution`、編集不能なバッチはステータス 409 の `draft_not_editable` になる。 |
| `close()` | `closed=true` にしてタイマーを解除する。 | 処理中のリクエストは完了し得る。新たな同期は `draft_closed` を投げる。 |

PUT の本文に期待バージョンと複製したマニフェストを入れる。通信中に再編集されても、成功応答が確定するのは送信したリビジョンまで。409 ではリモートバッチを取得して競合を保存する。401 は再ログインが必要で、それ以外の失敗はオフライン扱いになる。

| `galleryDraftStore.mjs` | 保存仕様 |
| --- | --- |
| データベース／ストア | `kamitsubaki-gallery-uploads-v1` / `drafts` |
| `galleryDraftKey(owner, id)` | `owner` を `encodeURIComponent` でエンコードして `gallery:{owner}:{id}` を生成する。 |
| `galleryDraft(action, key, value)` | `get`/`put`/`delete` に対応。書き込み時に ISO 形式の `updatedAt` を加え、トランザクション後に接続を閉じる。 |
| `listGalleryDrafts(owner)` | 一つのトランザクションで主キー走査、旧レコード移行、欠落フィールドの補完、重複排除を行い、`updatedAt` の降順で返す。 |
| 共通フィールド | `id`, `kind`, `ownerId`, `key`. マニフェストから `kind` を `photos` または `sets` に決める。 |

旧キーは `owner` または `photos:{owner}`。現行レコードは `galleryDraftKey(owner, '')` で始まり、`ownerId === owner` を満たす。衝突時は `crypto.randomUUID()` で旧データに新しい `id` を割り当て、`version=0`、`cloudPending=true`、`conflict=null` を設定する。移行後に旧キーを削除し、`id` で重複を除く。`localChain` が書き込みを直列化する。スナップショットでは `files` を Blob のまま保持する。アカウント変更時は `close()` の後にコントローラーを作り直す。`saveLocal` は `galleryDraftStore` との接点。テストは `tests/gallery-draft-controller.test.mjs` と `tests/mature-storage.test.mjs` にある。

## キャラクターディレクトリの構成

`galleryCharacterName(id, catalog, locale)` は `locale === 'zh'` で `chineseNames[id]` があれば優先し、次に `catalog` の `labels[locale]`、元の `name`、最後に `id` を使う。`galleryCharacterAliases` は表示名、`id`、元の `name`、`catalog[].labels` の全言語名、`searchAliases[id]` の表記ゆれを集める。`Set` で重複を除き、`gallery.ts` が小文字にして `data-search` に格納する。

`galleryRoleRows(view, photoRows = [], setFacets = [])` は `view !== 'sets'` なら写真の行をそのまま返す。`view === 'sets'` では `photoRows` を使わず、`setFacets` の `count` を `character` ごとに合計する。`character` が空の項目と `count` が有限の正数でない項目は除く。各グループでは最初の有効な `coverUrl` を採用する。

`sortGalleryRoles(rows, name, locale = 'zh')` は `classification-map.json` の `tree` から `overviewIds`、`ids`、子ノードの `ids` を再帰的に展開する。重複を除いて `directoryOrder` を作り、掲載順（未知の ID は `Infinity`）、`Intl.Collator(locale, {numeric:true, sensitivity:'base'})` による名前順、`a.id.localeCompare(b.id)` の順に比較する。

`createGalleryRoleControls(section, options)` は `{render}` を返し、`[data-gallery-roles]` のグリッド、`[data-gallery-role-search]` の検索欄、`[data-gallery-role-sort]` の並べ替え、`[data-gallery-roles-toggle]`/`[data-artist-collapse]` の開閉ボタン、`[data-gallery-role-empty]` の空状態、`[data-gallery-role-count]` の件数表示を管理する。

- 初期件数はデスクトップ `initialCount = 7`、モバイル `mobileInitialCount = 5`、追加件数は `batchSize = 12`。`matchMedia('(max-width:700px)')` の変化で `baseCount` を更新する。`columnsForBatch()` は `gridTemplateColumns` を読んで複数列なら行を埋め、末尾の `grid-column` の幅を計算する。展開時は末尾までの一組を追加し、折りたたみ時は `baseCount` に戻して検索欄を空にし、フォーカスを戻す。
- `sort.value === 'count'` は `dataset.count` の降順、`'name'` は Collator による `dataset.name` 順、既定は `dataset.siteOrder` の昇順。`card.dataset.search` の部分一致で検索し、検索中は展開ボタンを隠し、消去すると `shown` に戻す。`aria-pressed` を選択 ID と同期し、保存した `activeElement` に `preventScroll: true` で再フォーカスする。`prefers-reduced-motion: reduce` に一致しない場合は約 260 ミリ秒で遷移する。`ResizeObserver` が幅の変化を監視し、表紙画像には `loading='lazy'` と `decoding='async'` を指定する。

`gallery.ts` は取得済みなら `archiveFacets.entityCounts`、未取得なら全 `characters` の件数をゼロにした仮の行を使う。セット表示では `galleryRoleRows` で集計し、`sortGalleryRoles` で整列して `data-role`、`data-search`、`data-name`、`data-count`、`data-siteOrder` 付きのボタンを描画する。選択時は別ビューの引数を除き、`entity`/`character` を更新して該当見出しにスクロールし、フォーカスを移す。テストは `tests/gallery-role-catalog.test.mjs`、`tests/gallery-roles.test.mjs`。分類については [分類と年表](/ja/docs/repowiki/taxonomy-and-chronicle-data/) を参照。

## 表紙プレビューとサムネイルの選択

`https://images.kamitsubaki.wiki` が `/gallery/:id` と `/community-activities/assets/:id` を配信する。表示用要素には縮小画像の候補を渡し、ビューアー用に完全な `src` と寸法を保持する。サーバーとエッジが事前に `data-original` と `decoding='async'` を出力する。

`galleryPreviewAttributes(source, {api, sizes, widths, local, imageOrigin})` → `{src}` または `{src, srcset, sizes}`

| 分岐 | 条件 | 結果 |
| --- | --- | --- |
| ローカル優先 | `local[source]` が存在 | マッピング済みの属性を使う。 |
| URL 解析失敗 | `new URL(source)` が例外を投げる | `{src: source}` |
| 対象外の画像 | `api` なし、`url.origin !== imageOrigin`、対象外のパス、または `search`・`hash` あり | `{src: source}` |
| 変換可能 | 全条件を満たし幅の候補が残る | `api + '/api/gallery/thumbnails/' + width + url.pathname` |

既定値は `sizes = '(max-width: 700px) 44vw, 280px'` と `widths = [192,480,960]`。`widths.filter(width => [192,480,960].includes(width))` で幅を選び、候補がなければ元画像を使う。gallery 配下のパスには英数字・アンダースコア・ハイフン・スラッシュが使え、拡張子を省略できる。コミュニティ活動の画像は拡張子が必須。どちらも PNG、JPEG、WebP、GIF に対応し、クエリとフラグメントは受け付けない。

| `applyGalleryPreview(image, item, options)` | 値と用途 |
| --- | --- |
| `dataset.previewOriginal` | `item.thumbnail \|\| item.src` で自動送りの現在位置を特定する。 |
| `dataset.original` | `item.src` を原寸ビューアーに渡す。 |
| `dataset.originalWidth` / `originalHeight` | `item.width` と `item.height` がそろう場合に設定し、それ以外は削除する。 |
| `src` / `srcset` / `sizes` | 候補の属性を適用し、対応する値のない `srcset` や sizes は除去する。 |
| `decoding` / `width` / `height` | `async` で非同期デコードを許可し、寸法が既知なら領域を確保してレイアウトのずれを抑える。 |
| `onerror` | 一度だけ変換前の画像に戻す。 |

`onerror` は伝播を止め、自身と `srcset` を取り除いて `src` を `original` に戻す。`attrs.src === original` の場合は初めから `onerror=null` とする。サーバー側の `galleryPreviewMarkup(source, options)` は `galleryPreviewAttributes` に `data-original={source}` と `decoding='async'` を加え、`&`、`<`、`>`、`"`、`'` をエスケープして `key="value"` 形式で出力する。

`createGalleryAlbumPreview({card, frame, image, controls, load, count, previewImage, locale, onError})` は後片付け用の関数を返し、画像を切り替えるとき初めて `load()` を呼ぶ。管理する状態は `images`、`position`、`timer`、`active`、`disposed`、`busy`、`stamp`、`previous`、`next`、`status`（現在位置／総数）。`locale` が `zh` で始まるか `ja` に一致すると前へ・次へ・再試行の文言がそれぞれ中国語または日本語になる。その他では `Previous preview`、`Next preview`、`Retry preview` を使う。

`step(delta)` は破棄済み・処理中・非表示なら終了する。通常は `busy=true`、`turn = ++stamp` として `images ||= await load()` を行う。各 `thumbnail || src` を `image.dataset.previewOriginal` と照合し、`(position + delta + images.length) % images.length` を算出して `win.Image()` と `await decode()` で先読みする。破棄されず `turn === stamp` の間だけ `previewImage(image, images[target])` を呼び、動きを許容する設定なら約 260 ミリ秒で表示する。失敗時はタイマーを止め、`status.title` に再試行ラベルを入れて `onError` を呼ぶ。`finally` で `busy` を解除する。

ポインターが `frame` に入るか `card` 内にフォーカスがある間、ページが表示中でインスタンスが有効、タイマー未起動、`prefers-reduced-motion: reduce` が無効なら、2,800 ミリ秒ごとに `step(1)` を実行する。条件を外れれば停止する。破棄時は `disposed=true` にして `stamp` を増やし、タイマーとリスナーを解除する。一覧が空なら企画アルバムの見出し、該当なし・アルバムなしのメッセージ、写真一覧へのボタンを表示する。

## メタデータとフォーム検証

`photoFieldLimits` は `Object.freeze` で固定する。

| フィールド | 上限 | 用途 |
| --- | ---: | --- |
| `title` | 200 | 写真タイトル |
| `author` | 200 | 作者または制作者 |
| `sourceTitle` | 300 | 出典名 |
| `rightsEvidence` | 2000 | 許諾の説明や利用を裏付ける資料 |
| `sourceUrl` | 2000 | 画像の公式出典 URL |
| `tags` | 1000 | タグ入力欄全体の長さ |

この上限は入力欄と案内に適用する。シリアライズ時の検証は別途必要になる。写真の作者と出典名はセットから継承し、写真ごとに上書きできる。両方に値がなければ入力が必要となる。

`updatePhotoTags(metadata, value, {clear = false})` は `clear` が真なら `metadata.tags` に空配列を代入して終了し、共有タグを継承しない設定を下書きに残す。それ以外で `trim` 後の入力が空なら `delete metadata.tags` で継承に戻す。入力があれば `,` と `，` で分割し、空白を取り除いて空の要素を捨てる。`photoMetadataCopy(locale)` は `resolveLocaleCopy` 経由で `clearTags` の `zh`/`ja`/`en` と `zh-tw`/`zh-hk` の表示に対応する。`data-photo-clear-tags` を選ぶと入力欄が無効になる。

`galleryQueue.mjs` が検証を担当する。`galleryIssueMessage(issue, locale)` は問題を文言に変換し、`galleryIssueSelector(issue)` はフォーカス先のセレクター、`galleryQueueSummary(sets, files, {locale = 'zh'})` は件数・提出可否・問題一覧を返す。`clean(value)` は文字列に `trim` を適用し、それ以外を空文字列にする。`validUrl(value)` は `new URL` で解析し、`http:` と `https:` だけを許可する。

| 対象 | 規則 | 問題コード／フィールド |
| --- | --- | --- |
| セット | `set.character` または `metadata.character` が `clean` 後も空でないこと。 | `character` |
| セット | ファイルが一つ以上あること。 | `images` |
| セット | `metadata.sourceUrl` が入力済みなら検証する。 | `invalidSource` / `sourceUrl` |
| セット | `metadata.date` があれば `YYYY`、`YYYY-MM`、`YYYY-MM-DD` のいずれかの形式であること。 | `invalidDate` / `date` |
| 写真 | `effective(field)` で解決した `author`、`sourceTitle`、`rightsBasis` を必須とする。 | 不足したフィールド名 |
| 写真 | `official`・`authorized` の利用根拠に応じた情報を検証する。 | `sourceUrl` / `rightsEvidence` |
| 写真 | 個別の `sourceUrl` があれば `validUrl` を満たすこと。 | `invalidSource` |
| ファイル | `file.decodeError` が真。 | `decode` |
| ファイル | `file.state` が `staged` 以外で `fileInfo` がある。 | `missingFile` |

`effective(field)` は空白を除いた `file[field]` を優先し、なければ `metadata[field]` を使う。両方が空なら不足として扱う。写真の `rightsBasis` がセットと異なる場合、利用根拠に関する問題には `file.id` を付ける。`official` には `metadata.sourceUrl` か `file.sourceUrl` による `sourceUrl`、`authorized` には `metadata.rightsEvidence` か `file.rightsEvidence` による `rightsEvidence` が必要。`[set.id, field, code, fileId].join(':')` で重複を除く。

| `galleryQueueSummary` | 型 | 意味 |
| --- | --- | --- |
| `total` / `staged` / `failed` | number | 全ファイル数／`staged` の件数／`failed` の件数 |
| `pending` | number | `total - staged` |
| `issues` | array | 重複を除いた問題一覧。 |
| `ready` | boolean | `files.length > 0` **かつ** `staged === files.length` **かつ** `issues.length === 0` |

`galleryUploader.js` は `owner` があり、`total > 0` と `ready` を満たし、模擬転送中・転送中・破棄済み・競合中のいずれでもなければ一括提出を有効にする。模擬転送には `pending > 0` が必要。`resolveLocaleCopy` で `zh`/`ja`/`en` と派生の `zh-tw`/`zh-hk` を扱う。`galleryIssueMessage` は `issue.name` または `issue.set` を先頭に付け、コードまたはフィールドに対応する文言を選ぶ。未登録なら画像用の文言を使う。`galleryIssueSelector` はファイルの画像問題に `[data-file-inspect]`、それ以外のファイル項目に `[data-file-field="fieldName"]`（既定は `sourceUrl`）を返す。セット側の `character`、`author`、`sourceTitle`、`rightsBasis`、`sourceUrl`、`rightsEvidence`、`date` には `[name="fieldName"]`、それ以外には `[data-select-set]` を返す。

## ビルド時の検証

ビルドスクリプトは DOM を使わずマニフェストのフィールドを検査し、`galleryQueue.mjs` の実行時検証を補完する。`prebuild` は `validate:content`、`i18n:generate`、`gallery:entities:check`、`gallery:imports:check`、`gallery:publication:check` を順に実行する。詳細は [ビルドと品質検証](/ja/docs/repowiki/build-and-quality-toolchain/) を参照。

| コマンド | スクリプト | 役割 |
| --- | --- | --- |
| `gallery:entities:sync` | `scripts/sync-gallery-entities.mjs` | エンティティレジストリから `src/data/gallery-entities.json` を生成する。 |
| `gallery:entities:check` | 同じスクリプトに `--check` | カタログが生成結果と異なれば失敗する。 |
| `gallery:imports:build` | `scripts/build-gallery-import-manifest.mjs` | 取り込み候補を走査して `public/gallery-import-manifest.json` を作る。 |
| `gallery:imports:check` | 同じスクリプトに `--check` | 既存画像の一覧が古ければ報告する。 |
| `gallery:publication:build` | `scripts/build-gallery-publication-manifest.mjs` | 検証済みのアルバム・画像情報から `gallery-publication-manifest.json` を作る。 |
| `gallery:publication:check` | 同じスクリプトに `--check` | 公開用マニフェストの再生成結果を保存済みの内容と照合する。 |
| `images:generate` / `docs:check` | `scripts/generate-thumbnails.mjs` / `scripts/check-docs.mjs` | 静的サムネイルの生成／文書の整合性検査。 |

`scripts/sync-gallery-entities.mjs` は `getEntityRegistry()` を呼び、`entityType` が `person`、`virtual-avatar`、`software-voice`、`unit` の項目と既存カタログが保持する項目を `{id, type, name, url, image, labels}` に変換する。`labels` は `resolveEntity` の `name` または `title` から `zh`、`ja`、`en` の値を得る。`id` 順に整列して `src/data/gallery-entities.json` に書き込む。書き込みには隣のバックエンドの `src/gallery/characters.json` が必要。バックエンドの `entities.json` には審査済みのラベルと `lore-concept` などの固有キャラクターを保持する。`--check` は照合のみを行う。

`scripts/build-gallery-import-manifest.mjs` は `src/content` 内の `.md` の frontmatter を読み、`/images/...` または `https://...` の画像参照（`png`、`jpe?g`、`webp`、`gif`、`avif`）を抽出する。`/images/contributors/` とプレースホルダーは除外する。ローカルファイルは SHA-256、外部画像は URL のハッシュで重複を除く。`data.id`、`primaryArtist`、`artist`、`group`、`performers`、`relations` から `suggestedEntities` を推定し、`public/images` の未参照画像も収録する。出力は `{schemaVersion:1, items}` で、各項目は `id`、`sourceUrl`、`sha256`、`references`（`{kind:'content'|'asset', path, locale, entityId}`）、`suggestedEntities` を持つ。

`scripts/build-gallery-publication-manifest.mjs` は取り込みマニフェストを読み、`content` 参照の frontmatter を `Map` にキャッシュする。`locale === 'zh'` かつ `presentation.image` が `candidate.sourceUrl` と一致する参照を優先し、次に任意の `zh` 参照を使う。記事の参照がなければ `assetTitle` でファイル名からタイトルを導出し、サイト内出典として `asset` 参照を必須とする。`metadata` は `title`、`sourceTitle`、`sourceUrl`、`author`、`rightsBasis`、`archiveProvenance`（`existing-file`/`existing-site`）、`attributionStatus:'incomplete'`、`taxonomy`（`mediaType`、`entityIds`、`tags`）で構成する。`mediaType` はコレクションから `songs`/`releases` → `cover`、`people`/`isotopes` → `portrait`、`units`/`projects` → `promo` と決まる。タイトルまたは項目のメタデータがない、`entityIds` が 20 件を超える、ID が `gallery-entities.json` の対象外のいずれかで失敗する。詳細は [コンテンツモデルとレジストリ](/ja/docs/repowiki/content-model-and-registry/) を参照。

## 不具合の切り分け

| 現象 | 考えられる原因 | 確認と対処 |
| --- | --- | --- |
| タイムアウト、429、`badResponse`、一部の転送失敗 | 120 秒制限、レート制限、不正な応答、DNS、CORS、`setJob` の遅延、`addFile` での `Restriction`。 | `timedOut` と応答形式を確認し、CORS の `status=0` と時間超過を区別する。`concurrency` を下げ、`addFile` の直後に `setJob` を呼ぶ。`results` の `{id, error, response}` と `status`/`code`/`fileId`/`itemId` を照合する。 |
| `cloudState=offline` / `login` / `conflict` | `status` のない通信エラー、401、`batch.status` が `draft` 以外。 | DNS とプロキシを確認する。再ログイン後に `sync()` を呼ぶ。`draft_not_editable` の場合は編集可能になるまで待つ。 |
| `saving` のまま、切替後の下書き消失・重複、`savedRevision` の停滞 | `saveLocal` が未完了、容量不足、`closed` 後の書き込み、旧キー衝突、`PUT` の宛先または `version` の誤り。 | `table.put` に失敗すると `persist()` は `error` を返す。空きを確保し、切替前に `close()` を呼び、`listGalleryDrafts` で一意の `id` に移行する。URL、本文、応答の `version` を照合する。競合時の選択肢は `remote` と `local`。 |
| モバイルの初期件数・掲載順が不正 | メディアクエリの不一致、早すぎる `render()`、ID の欠落、`locale` の不一致、`setFacets` の `count` が不正。 | `matches` と `baseCount` を確認する。検索中は開閉ボタンが隠れる。`galleryCharacterName`、`galleryCharacterAliases` と、`galleryRoleRows('sets', ...)` が `character` 単位で集計することを検証する。 |
| 自動送りが動かない、画像のずれ、`srcset` がない | `frame` の誤り、未接続の `card`、動きを抑える設定、`count=0`、古い `dataset.previewOriginal`、`load()` の失敗、対象外の URL。 | `card.isConnected`/`reduced?.matches`/`status.textContent` を確認する。`dataset.previewOriginal` で照合し、アルバム・`count` の変更やアンマウントの前に破棄する。`onError` で `position`、`count`、`load`、`image.src` を調べる。 |
| 入力不足、画像の解析失敗、提出不可、古いマニフェスト | `galleryQueueSummary` の検証、`decodeError`、`fileInfo` があるのに `staged` ではないファイル、古い生成データ。 | `galleryIssueSelector(issue)` で入力欄を特定する。URL は `http:`/`https:`、日付は `2024`、`2024-12`、`2024-12-31` などを使う。読み取れない画像は削除して選び直す。`ready` になったら提出できる。必要に応じて `gallery:imports:build`、`gallery:publication:build`、`gallery:entities:sync` で再生成する。 |

最初の問題から入力欄に移動し、修正後に提出可能になったことを確認する。
