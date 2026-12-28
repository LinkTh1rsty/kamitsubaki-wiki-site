---
book: "repowiki"
chapter: "visual-archive-gallery"
locale: "zh-tw"
order: 7
title: "視覺資料庫與相簿畫廊"
summary: "解析畫廊資料模型、Uppy 上傳、IndexedDB 草稿、角色目錄、縮圖、後設資料與清單校驗。"
generatedFromHash: "efc5764f7a17ce00f1a4"
generated: true
generatedFrom: "zh"
---

<!-- AUTO-GENERATED FROM zh; DO NOT EDIT DIRECTLY. -->

> 從照片選擇、暫存與草稿同步，到按角色檢索、以縮圖展示公開作品，本章追蹤一張圖片在視覺資料庫中的流轉。

## 系統定位與模組職責對照

`src/lib/gallery.ts` 的 `initGallery()` 從 `[data-gallery]` 讀取 `data-api`、`data-image-origin`、`data-locale`、`data-copy`，裝配角色網格、篩選、圖集、照片與批次上傳。請求路徑為去尾斜槓的 `api + '/api/gallery' + path`，設 `cache:'no-store'` 與 `AbortSignal.timeout(8000)`。草稿位於 IndexedDB 的 `kamitsubaki-gallery-uploads-v1` 庫、`drafts` 表；歸屬與稽核見 [編輯與投稿](/zh-tw/docs/repowiki/editor-and-submission-workflow/)。

```text
选择照片 -> 分配角色与图集
填写元数据 -> galleryQueueSummary
暂存文件 -> 记录上传结果
查看问题 -> 定位无效字段
批次就绪 -> 提交审核
修改草稿 -> 本地快照与云端同步
```

| 模組 / 路徑 | 核心職責 | 關鍵輸入輸出或依賴 |
| --- | --- | --- |
| `src/lib/gallery.ts` | 頁面初始化、路由、集合快取、封面渲染 | `[data-gallery]`、`/api/gallery`；`gallery-entities.json`、`galleryPresentation.mjs` |
| `src/lib/galleryQueue.mjs` | 問題採集、可用性彙總、欄位校驗 | `sets`/`files`/`locale` → `total/staged/failed/pending/issues/ready`；`resolveLocaleCopy` |
| `src/lib/galleryUploadQueue.mjs` | Uppy 佇列封裝、進度、重試、取消、超時 | `createImageUploadQueue`、`uploadGalleryFiles`；`@uppy/core`、`@uppy/xhr-upload`、`@uppy/status-bar` |
| `src/lib/uploadPresentation.mjs` | 純資料與純函式 | `uploadLimits`、`formatBytes`、`uploadProgress`、`uploadErrorCopy` |
| `src/lib/uploadStatusTarget.mjs` | StatusBar 掛載目標 | 無副作用；預設建 `div.site-upload-status`（`role="status"`） |
| `src/lib/galleryDraftController.mjs` | 本地快照與雲端批次同步、衝突解決 | 無庫依賴；注入 `request`、`saveLocal`、`readSnapshot` |
| `src/lib/galleryDraftStore.mjs` | IndexedDB 存取、鍵遷移、去重排序 | `browserDatabase.mjs`；匯出 `galleryDraftKey`、`galleryDraft`、`listGalleryDrafts` |
| `src/lib/galleryRoles.mjs` | 角色排序與網格互動 | `../data/classification-map.json`；匯出 `sortGalleryRoles`、`createGalleryRoleControls` |
| `src/lib/galleryRoleCatalog.mjs` | 名稱對映、別名集合、sets 行聚合 | `gallery-entities.json`，不觸碰 DOM |
| `src/lib/galleryAlbumPreview.mjs` | 多圖卡片懸停輪播、預載入解碼、事件清理 | `icons.mjs`、`matchMedia`、`document.visibility` |
| `src/lib/galleryPreviewImage.mjs` | 縮圖候選、原圖回退、`srcset`/`sizes`、服務端標記 | 純字串與 DOM 操作 |
| `src/lib/galleryPhotoMetadata.mjs` | 標籤拆分、長度限制、多語文案 | `photoFieldLimits`、`updatePhotoTags`、`photoMetadataCopy` |
| `src/scripts/galleryUploader.js` | 拼裝 jobs 與 `manifest()`、上傳、渲染進度與問題 | `galleryQueue.mjs`、`galleryUploadQueue.mjs` |
| `src/scripts/galleryPhotoUploader.js` | 單圖選擇、本地校驗、行內狀態、重試取消 | `galleryPhotoMetadata.mjs`、`galleryUploadQueue.mjs` |
| `src/lib/activityPresentation.mjs`、`functions/_shared/communityPage.mjs` | 活動海報與社群頁卡片複用縮圖策略 | 呼叫 `galleryPreviewMarkup` / `galleryPreviewAttributes` |

| 整合點 | 說明 |
| --- | --- |
| 頁面容器 | `[data-gallery-roles]` 角色網格、`[data-gallery-grid]` 圖集卡片（支援 `appendFrom` 增量渲染）；路由引數 `entity`/`character`/`view` |
| 預覽選項 | `previewOptions = {api, imageOrigin: root.dataset.imageOrigin \|\| 'https://images.kamitsubaki.wiki', local: JSON.parse(...)}`，`local` 取自 `[data-gallery-image-assets]`；`preview = (image, item) => applyGalleryPreview(image, item, previewOptions)` 作用於角色圖示、封面與多圖合集 |
| 輪播與依賴 | `createGalleryAlbumPreview` 的 `load` 從 `getSet(set.id)` 取 `data.set.images \|\| []`。快取以 `Map` 存 Promise，超過 32 項淘汰最久未用項。主模組使用角色目錄與排序模組、`applyGalleryPreview`、`createGalleryAlbumPreview`；排序依賴分類地圖，上傳佇列依賴 Uppy。服務端使用 `galleryPreviewAttributes`、`galleryPreviewMarkup`，見[邊緣介面](/zh-tw/docs/repowiki/edge-functions-and-apis/)。 |

## 資料模型與頁面結構

`src/lib/gallery.ts` 定義四類核心介面；`initGallery()` 另維護 `facets`、`sets`、`photos`、`suggestedPhotos`、`nextOffset`、`total`、`catalogVersion`、`archiveReady`、`setFacetsReady`、`albumDisposals`，目錄重新整理分別請求 `/facets` 與 `/sets/facets`。

| 介面 | 欄位 |
| --- | --- |
| `GalleryCharacter` | `id`、`name`、`url`、`image`、`labels`（按語言顯示名） |
| `GalleryFacet` | `character`、`form`、`count`、`coverUrl` |
| `GalleryImage` | `id`、`src`、`thumbnail`、`width`、`height`、`title`、`name`、`notes`、`author`、`rightsBasis`、`sourceTitle`、`sourceUrl`、`form`、`date`、`setId`、`setTitle`、`character`、`setSourceTitle`、`setSourceUrl`、`mediaType`、`entityIds`、`tags`、`archiveProvenance`、`attributionStatus` |
| `GallerySet` | `id`、`character`、`title`、`form`、`date`、`notes`、`publisher`、`sourceTitle`、`sourceUrl`、`coverUrl`、`imageCount`、`coverImageId`、`images` |
| `archiveFacets` | `entityCounts`（`{id, count, coverUrl}` 陣列）、`typeCounts`、`tag`、`unclassified` |

上傳作業與結果契約：

| 名稱 | 型別 | 必填 | 說明 |
| --- | --- | --- | --- |
| `jobs[i].id` | `string` | 是 | 本批穩定標識，寫入 `meta.relativePath` 去重並關聯結果 |
| `jobs[i].name` / `file` | `string` / `File` 或 `Blob` | 檔案必填 | 名稱回退 `file.name`，Blob 作為 Uppy 的 `data` 傳入 |
| `jobs[i].url` / `headers` | `string` / `object` | 按任務配置 | 由 `setJob` 註冊，分別供 `endpoint(file)` / `headers(file)` 使用。上傳需要目標 URL |
| `jobs[i].metadata` | `object` | 否 | `JSON.stringify` 後放入請求體 `metadata` |
| `options.signal` | `AbortSignal` | 否 | 中止整批上傳 |
| `options.locale` | `string` | 否 | 預設 `zh`，可選 `en`/`ja`/`zh-tw`/`zh-hk` |
| `options.onProgress` | `function` | 否 | `(id, {loaded, total, percent, phase})` |
| `options.onResult` / `statusTarget` | `function` / 元素或函式 | 否 | `({id, error, response})`；StatusBar 掛載目標 |
| 結果 `id` / `error` / `response` | `string` / `Error` 或 `null` / `any` | — | 成功 `error=null`、`response=response.body`；失敗 `error` 附 `status`、`code`、`fileId`、`itemId` |

校驗輸入物件：

| 物件 | 欄位 | 說明 |
| --- | --- | --- |
| `sets[]` | `id`、`title`、`character`、`metadata` | 相簿組，提供 `author`、`sourceTitle`、`rightsBasis` 等預設值 |
| `files[]` | `id`、`set`、`state`、`fileInfo`、`decodeError` | 瀏覽器檔案物件列表 |
| `files[]` | `author`、`sourceTitle`、`rightsBasis`、`rightsEvidence`、`sourceUrl`、`date`、`tags` | 單張照片覆蓋值 |
| 行內 `state` | `queued`、`staged`、`saving`、`uploading`、`failed` | 由 `galleryPhotoUploader.js` 渲染 |

## 上傳佇列與進度

`createImageUploadQueue({locale, onProgress, onResult, restrictions, onBeforeUpload, statusTarget})` 返回 `{queue, results, setJob, destroy}`：`queue` 是 `autoProceed:false` 的 Uppy 例項，`results` 追加式寫入，`setJob(id, job)` 序列化 `job.metadata` 並登記 `url`/`headers`，`destroy()` 置 `stopped=true` 後銷燬佇列。`onBeforeRequest(xhr)` 設 `xhr.timeout=120000`，`xhr.ontimeout` 把 `xhr` 加入 `timedOut` 弱集合並調 `xhr.onerror()`。

| 配置項 | 取值 | 作用範圍 |
| --- | --- | --- |
| `uploadLimits.batchFiles` | `100` | Uppy `maxNumberOfFiles` + UI 攔截 |
| `uploadLimits.fileBytes` | `20 * 1024 * 1024`（20MB） | Uppy `maxFileSize` + UI 攔截 |
| `uploadLimits.concurrency` | `3` | `XHRUpload.limit` |
| `allowedFileTypes` | `image/png`、`image/jpeg`、`image/webp`、`image/gif` | Uppy 型別白名單 |
| `XHRUpload.timeout` | `0` → `xhr.timeout=120000` | 關閉內建超時，單次請求 120 秒 |
| `shouldRetry` | `status` 為 `0`/`408`/`429` 或 `>=500` | `401`、`409` 不重試 |
| `allowedMetaFields` | `['metadata']` | 僅 `metadata` 被髮送 |
| `method`/`fieldName`/`formData`/`withCredentials` | `POST`/`image`/`true`/`true` | FormData 提交併帶 Cookie |
| `endpoint(file)` / `headers(file)` | `byId.get(file.id)?.url` / `?.headers` | 無任務拋 `Error('图片还在准备，请稍后重试')` |
| `getResponseData` | `JSON.parse(xhr.responseText)` | 失敗拋 `copy.badResponse` |
| StatusBar | `hideUploadButton:true`、`hideCancelButton:false`、`hideRetryButton:true`、`hidePauseResumeButton:true`、`showProgressDetails:true` | 保留取消按鈕並顯示進度詳情 |

`uploadGalleryFiles(jobs, options)` 是業務側唯一入口，返回 `Promise<{id, error, response}[]>`：

1. `signal.aborted` 為真拋 `DOMException(copy.aborted, 'AbortError')`；`jobs` 為空返回空陣列。
2. 建立一次 `createImageUploadQueue`，逐一 `queue.addFile` 並設 `meta.relativePath = job.id`、`meta.metadata = JSON.stringify(job.metadata)`，隨後 `setJob(id, job)` 同步 `url` 與 `headers`。
3. 拋 `Restriction` 視為被限制拒絕，不入管道，改生成 `{id: job.id, error: Error(copy.failed)}` 推給 `onResult`；其他異常原樣丟擲；`byId.size === 0` 時提前返回 `results`。
4. 繫結 `signal.abort` → `abort()`：置 `stopped=true` 並 `queue.cancelAll()`；`cancel-all` 把 `cancelled` 拒絕為 `aborted()`。
5. `await Promise.race([queue.upload(), cancelled])`；`finally` 移除監聽並 `destroy()`，避免 `XMLHttpRequest` 洩漏。

```text
界面脚本 -> uploadGalleryFiles
uploadGalleryFiles -> createImageUploadQueue
createImageUploadQueue -> Uppy 队列
Uppy 队列 -> XHRUpload
XHRUpload -> POST /api/gallery
XHRUpload -> onProgress 与 onResult
onResult -> results 数组
```

`upload-progress` 觸發 `onProgress(job.id, uploadProgress(progress.bytesUploaded, progress.bytesTotal))`，`percent` 最大 100，`phase` 在 `bytesUploaded >= bytesTotal` 時為 `saving`、否則 `uploading`；`failed` 顯示 `retry`，`existingAsset.kind === 'public'` 的重複圖直接連結不重傳。

| 路徑 | 觸發條件 | `error.message` |
| --- | --- | --- |
| 網路中斷 / 超時 | `xhr.status === 0` / `timedOut.has(xhr)` | `copy.network` / `copy.timeout` |
| 解析失敗 / 其它失敗 | `JSON.parse` 拋錯 / `error.message !== copy.badResponse` | `copy.badResponse` / `copy.failed` |
| 取消 / 被限制 | `AbortError` / `isRestriction` | `copy.aborted` / `copy.failed` |
| `endpoint` 無任務 | `byId.get(file.id) == null` | 內部 `Error('图片还在准备，请稍后重试')` |

`upload-error` 從 `xhr.responseText` 解析 `{error: {message, code, fileId, itemId}}` 掛到錯誤物件（`galleryPhotoUploader.js` 的 `request(...)` 同理）；多語鍵由 `uploadErrorCopy(locale)` 從 `zh`/`zh-tw`/`zh-hk`/`ja`/`en` 選取，預設回退 `zh`。

## 草稿管理

`GalleryDraftController` 接收 `id`（用於 `PUT /batches/{id}`）、`kind`、已知 `batch`（跳過建立）、`version`（預設 `batch.version` 或 0）、`readManifest`、`readSnapshot`（含 manifest、files、cloudPending、conflict）、序列寫入的 `saveLocal`、可攜狀態碼的 `request` 及 `onState`、`onBatch`、`applyRemote`。同步延時預設 700 毫秒。

| 狀態變數 | 取值 | 含義 |
| --- | --- | --- |
| `localState` | `local`、`saved`、`saving`、`error` | 本地快照寫入狀態，失敗攜 `error` |
| `cloudState` | `local`、`pending`、`saving`、`saved`、`conflict`、`offline`、`login` | 雲端批次是否建立、寫入、409、離線或需登入 |
| `revision` | 非負整數 | `changed()` 遞增的最新修改版本 |
| `savedRevision` | 非負整數 | 服務端已確認的修訂號 |
| `conflict` | `null` 或遠端批次 | 409 時快取衝突副本供 `resolve()` |
| `flight` | `Promise` 或 `null` | 在飛的同步事務，重複呼叫共享 |
| `closed` | `boolean` | 置位後不再執行新持久化與網路寫入 |

| 方法 | 行為 | 異常與副作用 |
| --- | --- | --- |
| `state()` | 返回 `{local, cloud, conflict, error, id, version}` | 無網路呼叫 |
| `emit()` | `onState(state())` | 不改變狀態 |
| `persist()` | 捕獲閉包快照、置 `saving`、追加到 `localChain` 序列落盤，成功還原 `saved`、失敗轉 `error` | 每任務獨立 catch，僅鏈尾回寫狀態 |
| `changed()` | `revision++`，設 `conflict` 或 `pending`，清 `error`，立即落盤；非衝突延遲 `delay` 後 `sync()` | 關閉或衝突不啟動定時器 |
| `ensureBatch()` | 已有 `batch` 直接返回；否則先 `persist()` 再 `POST /batches`，`creating` 標誌保證冪等 | 關閉拋 `draft_closed`；響應丟失時重試並保留本地期望版本 |
| `sync()` | 複用 `flight`，向 `/batches/{id}` 迴圈 PUT，直至 `savedRevision >= revision`；每輪更新批次、版本、修訂號與雲端狀態並落盤 | 分別處理衝突、登入、關閉與網路錯誤 |
| `resolve(choice)` | 僅可編輯 `status === 'draft'`。選 `remote` 則 `applyRemote` 並設 `savedRevision=revision`；選 `local` 則取 `max(revision, savedRevision+1)` 後 `sync()` | 其他值拋 `invalid_conflict_resolution`；不可編輯拋帶 409 的 `draft_not_editable` |
| `close()` | 置 `closed=true`、清定時器 | 不取消在飛任務；後續操作拋 `draft_closed` |

PUT 在請求體中傳送期望版本與深複製的 manifest。即使傳輸中又有修改，響應也只確認發出時的修訂號。409 會拉取遠端批次並儲存衝突，401 要求登入，其他錯誤標為離線。

| `galleryDraftStore.mjs` 元素 | 規則 |
| --- | --- |
| 資料庫名 / 表名 | `kamitsubaki-gallery-uploads-v1` / `drafts` |
| `galleryDraftKey(owner, id)` | 生成 `gallery:{owner}:{id}`，`owner` 經 `encodeURIComponent` 編碼 |
| `galleryDraft(action, key, value)` | `get`/`put`/`delete`；寫入追加 `updatedAt` ISO 時間，事務後關閉連線 |
| `listGalleryDrafts(owner)` | 單事務遍歷主鍵、遷移舊鍵、補齊欄位、去重並按 `updatedAt` 倒序 |
| 標準欄位 | `id`、`kind`、`ownerId`、`key`；`kind` 由 manifest 判定為 `photos` 或 `sets` |

舊鍵為 owner 或 photos:{owner}，新鍵匹配 galleryDraftKey(owner,'') 字首與 ownerId。碰撞時用 crypto.randomUUID() 分配新 ID，置 version=0、cloudPending=true、conflict=null，遷移後刪舊鍵、按 ID 去重。localChain 序列寫入，files 保留 Blob。切換賬號先 close 再重建；saveLocal 對接 galleryDraftStore。見 `tests/gallery-draft-controller.test.mjs`、`tests/mature-storage.test.mjs`。

## 角色編排與角色目錄

`galleryCharacterName(id, catalog, locale)` 依次取中文特顯名（zh 且有 `chineseNames[id]`）、`labels[locale]`、原 `name`、`id`。`galleryCharacterAliases` 合併顯示名、ID、原名、各語言標籤與 `searchAliases[id]` 的異體寫法，經 Set 去重，由頁面轉為小寫存入 `data-search`。

`galleryRoleRows(view, photoRows = [], setFacets = [])` 在照片檢視直接返回 `photoRows`。sets 檢視只按 `character` 合計 `setFacets` 中的 `count`，排除角色為空或計數非有限正數的行；各組保留首個有效 `coverUrl`。

`sortGalleryRoles(rows, name, locale = 'zh')` 遞迴展開分類樹的 `overviewIds`、`ids` 與子節點，去重建立 `directoryOrder`。先按目錄序號（未知為 `Infinity`），再用 `Intl.Collator(locale, {numeric:true, sensitivity:'base'})` 比較名稱，最後以 `a.id.localeCompare(b.id)` 定序。

`createGalleryRoleControls(section, options)` 返回 `{render}`，管理 `[data-gallery-roles]` 網格、`[data-gallery-role-search]` 輸入框、`[data-gallery-role-sort]` 下拉框、`[data-gallery-roles-toggle]` / `[data-artist-collapse]`「＋N」展開收起按鈕、`[data-gallery-role-empty]` 提示與 `[data-gallery-role-count]` 統計：

- 桌面首顯 7 項，移動端 5 項，每批 12 項；`matchMedia('(max-width:700px)')` 調整 `baseCount`。`columnsForBatch()` 讀 `gridTemplateColumns`，多列按行補齊並計算末行跨度。展開至多一批，收起回基數、清空搜尋並歸還焦點。
- 按件數排序用 `dataset.count` 降序，按名稱用 Collator 比較 `dataset.name`，預設按 `dataset.siteOrder` 升序。搜尋在 `dataset.search` 做子串匹配並隱藏展開按鈕，清空後恢復 `shown`。`aria-pressed` 對應當前 ID，重繪後以 `preventScroll:true` 恢復焦點。未要求減少動效時過渡約 260ms；`ResizeObserver` 監聽寬度，封面圖使用懶載入和非同步解碼。

目錄就緒使用 `archiveFacets.entityCounts`，否則為全部角色生成零計數佔位。sets 檢視先聚合，再排序並生成帶 `data-role`、`data-search`、`data-name`、`data-count`、`data-siteOrder` 的按鈕。選擇時清除另一檢視的引數，更新 entity/character，滾動並聚焦目標標題。見 `tests/gallery-role-catalog.test.mjs`、`tests/gallery-roles.test.mjs` 與[分類樹](/zh-tw/docs/repowiki/taxonomy-and-chronicle-data/)。

## 封面預覽與縮圖生成鏈路

圖片域 `https://images.kamitsubaki.wiki` 提供 /gallery/:id 與 /community-activities/assets/:id。列表使用縮圖，檢視器保留原圖 src 與尺寸；服務端先輸出 data-original 與 decoding=async。

`galleryPreviewAttributes(source, {api, sizes, widths, local, imageOrigin})` 輸出 `{src}` 或 `{src, srcset, sizes}`：

| 階段 | 條件 | 返回值 |
| --- | --- | --- |
| 本地優先 | `local[source]` 存在 | 直接返回對映值，無外部請求 |
| 解析失敗 | `new URL(source)` 拋錯 | `{src: source}` |
| 校驗失敗 | 未傳 `api`、`url.origin !== imageOrigin`、路徑不合正則、存在 `search` 或 `hash` | `{src: source}` |
| 合法候選 | 全部通過且候選寬度非空 | `api + '/api/gallery/thumbnails/' + width + url.pathname` |

預設 `sizes='(max-width: 700px) 44vw, 280px'`，從傳入寬度中篩出 192、480、960，篩空則用原圖。路徑限 gallery、community-activities/assets 下的字母數字、下劃線、連字元與斜槓；副檔名限 PNG、JPEG、WebP、GIF，gallery 可無副檔名。兩者均拒絕 query 與 fragment。

| `applyGalleryPreview(image, item, options)` 目標 | 內容 / 用途 |
| --- | --- |
| `dataset.previewOriginal` | `item.thumbnail \|\| item.src`，輪播定位索引 |
| `dataset.original` | `item.src`，供大圖檢視器 |
| `dataset.originalWidth` / `originalHeight` | `item.width` / `item.height` 均存在時寫入，否則刪除 |
| `src` / `srcset` / `sizes` | 來自預覽屬性；無 `srcset` 時移除屬性 |
| `decoding` / `width` / `height` | `async` 避免阻塞主執行緒；已知尺寸時預留佔位降低佈局抖動 |
| `onerror` | 一次性回退原圖 |

`onerror` 語義：阻止冒泡、清空自身、移除 `srcset`、`src` 恢復為 `original`，不永久重試（`attrs.src === original` 時直接設 `onerror=null`）。`galleryPreviewMarkup(source, options)` 面向無 DOM 的服務端：呼叫 `galleryPreviewAttributes` 併合並 `data-original={source}`、`decoding='async'`，轉義 `&`、`<`、`>`、`"`、`'` 後拼成 `key="value"` 屬性文本。

`createGalleryAlbumPreview({card, frame, image, controls, load, count, previewImage, locale, onError})` 返回清理函式，切圖時才 `load()`。狀態含 images、position、timer、active、disposed、busy、stamp，以及 previous、next、status（當前位置/總數）。前後翻頁與重試標籤按 zh 字首、ja 或英文回退選擇。

`step(delta)` 在已銷燬、忙碌或頁面隱藏時退出；否則置 busy，遞增 stamp，惰性讀取 images。按 `thumbnail || src` 與 `dataset.previewOriginal` 匹配當前位置，以 `(position + delta + images.length) % images.length` 取目標。經 `new Image()` 預載與 decode 後，核對未銷燬且 stamp 未變再呼叫 previewImage；可動效時淡入約 260ms。失敗則停表、設重試提示並調 onError，finally 釋放 busy。

指標進入 frame 或焦點進入 card 時，若頁面可見、例項有效、沒有定時器且未要求減少動效，就每 2800ms 執行 step(1)。條件消失則停止。銷燬時置 disposed、遞增 stamp、停表並移除監聽。空列表顯示策展合集標題、無匹配或無合集提示及瀏覽照片按鈕。

## 後設資料與表單校驗規則表

`photoFieldLimits` 是 `Object.freeze` 常量：

| 欄位 | 上限 | 含義 |
| --- | ---: | --- |
| `title` | 200 | 照片標題 |
| `author` | 200 | 作者或創作者 |
| `sourceTitle` | 300 | 來源名稱 |
| `rightsEvidence` | 2000 | 授權說明或使用證據 |
| `sourceUrl` | 2000 | 本圖官方來源地址 |
| `tags` | 1000 | 整段標籤文本上限，非單標籤上限 |

輸入上限用於介面提示，序列化另行校驗。作者與來源可按照片覆蓋，組與照片都缺值則須補充。

`updatePhotoTags(metadata, value, {clear = false})`：clear 為真則寫空陣列，草稿記住本圖不繼承；否則空白輸入刪除 metadata.tags 以恢復繼承。非空文本按半形或全形逗號拆分、去空白與空項。photoMetadataCopy 經 resolveLocaleCopy 提供五語 clearTags 文案；勾選 data-photo-clear-tags 會停用輸入框。

`galleryQueue.mjs` 負責校驗：galleryIssueMessage 翻譯問題，galleryIssueSelector 定位控制元件，galleryQueueSummary 彙總件數、就緒狀態與問題。clean 去空白並將非字串視為空串；validUrl 用 new URL 解析，只接受 HTTP(S)。

| 層級 | 規則 | 問題程式碼 / 欄位 |
| --- | --- | --- |
| 組級 | `set.character` 或 `metadata.character` 經 `clean` 後非空 | `character` |
| 組級 | 同組成員檔案列表非空 | `images` |
| 組級 | `metadata.sourceUrl` 非空才校驗，非法記錄 | `invalidSource` / `sourceUrl` |
| 組級 | `metadata.date` 非空時用正則，合法 `YYYY`、`YYYY-MM`、`YYYY-MM-DD` | `invalidDate` / `date` |
| 成員級 | `effective(field)` 讀取 `author`、`sourceTitle`、`rightsBasis`，任一為空即新增 | 對應欄位名 |
| 成員級 | 依據有效值檢查 `official` / `authorized` 附件 | `sourceUrl` / `rightsEvidence` |
| 成員級 | 成員單獨 `sourceUrl` 非空時也需 `validUrl` | `invalidSource` |
| 終端 | `file.decodeError` 為真 | `decode` |
| 終端 | `file.state` 不是 `staged` 但仍有 `fileInfo` | `missingFile` |

`effective(field)` 優先取清理後的 `file[field]`，再取組級 `metadata[field]`。兩者都空才報缺失。照片使用不同於組級的 rightsBasis 時，相關問題攜 file.id。official 要求有效 sourceUrl，authorized 要求 rightsEvidence，兩者均可繼承或覆蓋。按 `[set.id, field, code, fileId].join(':')` 去重。

| `galleryQueueSummary` 鍵 | 型別 | 含義 |
| --- | --- | --- |
| `total` / `staged` / `failed` | number | 檔案總數 / `staged` 數 / `failed` 數 |
| `pending` | number | `total - staged` |
| `issues` | array | 去重後的問題清單 |
| `ready` | boolean | `files.length > 0`、`staged === files.length`、`issues.length === 0` 同時成立 |

提交要求有 owner、total > 0、ready 為真，且未模擬、傳輸、銷燬或衝突；模擬上傳要求 pending > 0。`resolveLocaleCopy` 提供五語文案。`galleryIssueMessage` 以 name 或 set 為字首，查 code 或 field，缺文案回退 images。`galleryIssueSelector` 對檔案圖片問題給出 `[data-file-inspect]`，其他檔案問題給出 `[data-file-field="fieldName"]`（預設 sourceUrl）。組級 character、author、sourceTitle、rightsBasis、sourceUrl、rightsEvidence、date 使用 `[name="fieldName"]`，其他返回 `[data-select-set]`。

## 構建期校驗指令碼

構建期指令碼無法訪問 DOM，校驗關注清單欄位的型別與必填性，與執行時 `galleryQueue.mjs` 互補。`prebuild` 依次執行 `validate:content`、`i18n:generate`、`gallery:entities:check`、`gallery:imports:check`、`gallery:publication:check`；工具鏈全貌見 [構建與校驗](/zh-tw/docs/repowiki/build-and-quality-toolchain/)。

| 命令 | 指令碼 | 職責 |
| --- | --- | --- |
| `gallery:entities:sync` | `scripts/sync-gallery-entities.mjs` | 從實體登錄檔同步生成 `src/data/gallery-entities.json` |
| `gallery:entities:check` | 同上加 `--check` | 比對目錄與期望輸出，不一致拋「相簿詞條目錄需要同步」 |
| `gallery:imports:build` | `scripts/build-gallery-import-manifest.mjs` | 掃描待入庫資源，生成 `public/gallery-import-manifest.json` |
| `gallery:imports:check` | 同上加 `--check` | 拋「相簿舊圖掃描清單需要更新」 |
| `gallery:publication:build` | `scripts/build-gallery-publication-manifest.mjs` | 彙總已校驗的相簿與圖片資訊，生成 `gallery-publication-manifest.json` |
| `gallery:publication:check` | 同上加 `--check` | 以同樣生成邏輯比對釋出清單是否過期 |
| `images:generate` / `docs:check` | `scripts/generate-thumbnails.mjs` / `scripts/check-docs.mjs` | 縮圖靜態資源生成 / 文件一致性檢查 |

`scripts/sync-gallery-entities.mjs` 取 getEntityRegistry()，篩選 person、virtual-avatar、software-voice、unit 及原目錄保留的 ID，生成 {id,type,name,url,image,labels}。labels 來自 resolveEntity 的 zh/ja/en 名稱或標題。按 ID 排序寫入 src/data/gallery-entities.json；同步寫入依賴相鄰後端的 src/gallery/characters.json，後端 entities.json 單獨保留已審校標籤與 lore-concept 等角色。--check 只比較。

`scripts/build-gallery-import-manifest.mjs`：遍歷 `src/content` 下 `.md` 的 frontmatter，抽取正文 `/images/...` 或 `https://...` 圖片連結（`png`、`jpe?g`、`webp`、`gif`、`avif`），跳過 `/images/contributors/` 與佔位圖；站內檔案算 SHA-256 作去重鍵，外鏈用 URL 雜湊；從 `data.id`、`primaryArtist`、`artist`、`group`、`performers`、`relations` 推導 `suggestedEntities`，再遍歷 `public/images` 補齊未被引用的舊圖。輸出 `{schemaVersion:1, items}`，每條含 `id`、`sourceUrl`、`sha256`、`references`（`{kind:'content'|'asset', path, locale, entityId}`）、`suggestedEntities`。

`scripts/build-gallery-publication-manifest.mjs`：讀取匯入清單，用 `Map` 快取解析 `content` 引用的詞條 frontmatter，優先選 `locale === 'zh'` 且 `presentation.image` 等於 `candidate.sourceUrl` 的引用，其次任一 `zh` 引用；無詞條引用時用 `assetTitle` 從檔名推標題，且要求存在 `asset` 引用否則拋「沒有站內來源」。產出 `metadata` 含 `title`、`sourceTitle`、`sourceUrl`、`author`、`rightsBasis`、`archiveProvenance`（`existing-file`/`existing-site`）、`attributionStatus:'incomplete'` 與 `taxonomy`（`mediaType`、`entityIds`、`tags`）；`mediaType` 按集合目錄取 `songs`/`releases` → `cover`、`people`/`isotopes` → `portrait`、`units`/`projects` → `promo`。邊界：缺標題拋「缺少標題」；`entityIds` 超 20 個或不在 `gallery-entities.json` 白名單拋「關聯物件無效」；缺詞條後設資料拋「缺少詞條後設資料」。實體登錄檔與內容集合契約見 [內容模型與詞條登錄檔](/zh-tw/docs/repowiki/content-model-and-registry/)。

## 常見問題排查表

| 現象 | 可能原因 | 排查 / 修復 |
| --- | --- | --- |
| 超時、429、badResponse 或部分失敗 | 超 120 秒、限流、非 JSON、DNS、CORS、任務註冊過晚或檔案被拒 | 查 timedOut 與響應，區分 CORS 的 status=0 與超時，降低併發。addFile 後立即 setJob，按結果的 id、error、response、status、code、fileId、itemId 定位 |
| offline、login 或 conflict | 網路異常、401 或遠端狀態不可編輯 | 檢查 DNS/代理，重新登入後同步。draft_not_editable 須等批次可編輯 |
| 本地持續 saving、賬號切換丟失或重複草稿、修訂號停滯 | 寫入掛起、容量不足、關閉後寫入、舊鍵衝突、PUT 路徑或版本錯誤 | 寫入報錯時釋放空間，換賬號前 close，呼叫 listGalleryDrafts 遷移。比對 URL、請求體與響應版本；衝突選擇 remote 或 local |
| 移動端數量、目錄順序或計數異常 | 媒體查詢、首次渲染時機、分類樹缺 ID、語言不一致或計數無效 | 查 matches、baseCount（搜尋時隱藏展開按鈕）；核對顯示名與別名，確認 sets 檢視只按 character 求和 |
| 不輪播、切圖錯位、缺 srcset | frame 或 card 未接入、減少動效、空集、索引不一致、載入失敗或源地址不符 | 查 isConnected、媒體查詢、狀態文本。以 previewOriginal 定位，換集合、改 count 或解除安裝時先清理；在 onError 記錄 position、count、load 與 src |
| 缺必填項、解碼失敗、提交停用或清單過期 | 佇列校驗失敗、本地檔案缺失、構建資料過期 | 用 galleryIssueSelector 定位，URL 限 HTTP(S)，日期按年、年月或年月日填寫。壞圖刪除後重選。ready 後提交；按需執行 gallery:imports:build、gallery:publication:build 或 gallery:entities:sync |

從首條問題定位欄位並修正，確認 ready 後再提交。
