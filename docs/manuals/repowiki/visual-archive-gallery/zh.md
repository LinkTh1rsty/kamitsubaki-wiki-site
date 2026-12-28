---
book: repowiki
chapter: visual-archive-gallery
locale: zh
order: 7
title: "视觉资料库与相册画廊"
summary: "解析画廊数据模型、Uppy 上传、IndexedDB 草稿、角色目录、缩略图、元数据与清单校验。"
---

> 从照片选择、暂存与草稿同步，到按角色检索、以缩略图展示公开作品，本章追踪一张图片在视觉资料库中的流转。

## 系统定位与模块职责对照

`src/lib/gallery.ts` 的 `initGallery()` 从 `[data-gallery]` 读取 `data-api`、`data-image-origin`、`data-locale`、`data-copy`，装配角色网格、筛选、图集、照片与批量上传。请求路径为去尾斜杠的 `api + '/api/gallery' + path`，设 `cache:'no-store'` 与 `AbortSignal.timeout(8000)`。草稿位于 IndexedDB 的 `kamitsubaki-gallery-uploads-v1` 库、`drafts` 表；归属与审核见 [编辑与投稿](/zh/docs/repowiki/editor-and-submission-workflow/)。

```text
选择照片 -> 分配角色与图集
填写元数据 -> galleryQueueSummary
暂存文件 -> 记录上传结果
查看问题 -> 定位无效字段
批次就绪 -> 提交审核
修改草稿 -> 本地快照与云端同步
```

| 模块 / 路径 | 核心职责 | 关键输入输出或依赖 |
| --- | --- | --- |
| `src/lib/gallery.ts` | 页面初始化、路由、集合缓存、封面渲染 | `[data-gallery]`、`/api/gallery`；`gallery-entities.json`、`galleryPresentation.mjs` |
| `src/lib/galleryQueue.mjs` | 问题采集、可用性汇总、字段校验 | `sets`/`files`/`locale` → `total/staged/failed/pending/issues/ready`；`resolveLocaleCopy` |
| `src/lib/galleryUploadQueue.mjs` | Uppy 队列封装、进度、重试、取消、超时 | `createImageUploadQueue`、`uploadGalleryFiles`；`@uppy/core`、`@uppy/xhr-upload`、`@uppy/status-bar` |
| `src/lib/uploadPresentation.mjs` | 纯数据与纯函数 | `uploadLimits`、`formatBytes`、`uploadProgress`、`uploadErrorCopy` |
| `src/lib/uploadStatusTarget.mjs` | StatusBar 挂载目标 | 无副作用；缺省建 `div.site-upload-status`（`role="status"`） |
| `src/lib/galleryDraftController.mjs` | 本地快照与云端批次同步、冲突解决 | 无库依赖；注入 `request`、`saveLocal`、`readSnapshot` |
| `src/lib/galleryDraftStore.mjs` | IndexedDB 存取、键迁移、去重排序 | `browserDatabase.mjs`；导出 `galleryDraftKey`、`galleryDraft`、`listGalleryDrafts` |
| `src/lib/galleryRoles.mjs` | 角色排序与网格交互 | `../data/classification-map.json`；导出 `sortGalleryRoles`、`createGalleryRoleControls` |
| `src/lib/galleryRoleCatalog.mjs` | 名称映射、别名集合、sets 行聚合 | `gallery-entities.json`，不触碰 DOM |
| `src/lib/galleryAlbumPreview.mjs` | 多图卡片悬停轮播、预加载解码、事件清理 | `icons.mjs`、`matchMedia`、`document.visibility` |
| `src/lib/galleryPreviewImage.mjs` | 缩略图候选、原图回退、`srcset`/`sizes`、服务端标记 | 纯字符串与 DOM 操作 |
| `src/lib/galleryPhotoMetadata.mjs` | 标签拆分、长度限制、多语文案 | `photoFieldLimits`、`updatePhotoTags`、`photoMetadataCopy` |
| `src/scripts/galleryUploader.js` | 拼装 jobs 与 `manifest()`、上传、渲染进度与问题 | `galleryQueue.mjs`、`galleryUploadQueue.mjs` |
| `src/scripts/galleryPhotoUploader.js` | 单图选择、本地校验、行内状态、重试取消 | `galleryPhotoMetadata.mjs`、`galleryUploadQueue.mjs` |
| `src/lib/activityPresentation.mjs`、`functions/_shared/communityPage.mjs` | 活动海报与社区页卡片复用缩略图策略 | 调用 `galleryPreviewMarkup` / `galleryPreviewAttributes` |

| 集成点 | 说明 |
| --- | --- |
| 页面容器 | `[data-gallery-roles]` 角色网格、`[data-gallery-grid]` 图集卡片（支持 `appendFrom` 增量渲染）；路由参数 `entity`/`character`/`view` |
| 预览选项 | `previewOptions = {api, imageOrigin: root.dataset.imageOrigin \|\| 'https://images.kamitsubaki.wiki', local: JSON.parse(...)}`，`local` 取自 `[data-gallery-image-assets]`；`preview = (image, item) => applyGalleryPreview(image, item, previewOptions)` 作用于角色图标、封面与多图合集 |
| 轮播与依赖 | `createGalleryAlbumPreview` 的 `load` 从 `getSet(set.id)` 取 `data.set.images \|\| []`。缓存以 `Map` 存 Promise，超过 32 项淘汰最久未用项。主模块使用角色目录与排序模块、`applyGalleryPreview`、`createGalleryAlbumPreview`；排序依赖分类地图，上传队列依赖 Uppy。服务端使用 `galleryPreviewAttributes`、`galleryPreviewMarkup`，见[边缘接口](/zh/docs/repowiki/edge-functions-and-apis/)。 |

## 数据模型与页面结构

`src/lib/gallery.ts` 定义四类核心接口；`initGallery()` 另维护 `facets`、`sets`、`photos`、`suggestedPhotos`、`nextOffset`、`total`、`catalogVersion`、`archiveReady`、`setFacetsReady`、`albumDisposals`，目录刷新分别请求 `/facets` 与 `/sets/facets`。

| 接口 | 字段 |
| --- | --- |
| `GalleryCharacter` | `id`、`name`、`url`、`image`、`labels`（按语言显示名） |
| `GalleryFacet` | `character`、`form`、`count`、`coverUrl` |
| `GalleryImage` | `id`、`src`、`thumbnail`、`width`、`height`、`title`、`name`、`notes`、`author`、`rightsBasis`、`sourceTitle`、`sourceUrl`、`form`、`date`、`setId`、`setTitle`、`character`、`setSourceTitle`、`setSourceUrl`、`mediaType`、`entityIds`、`tags`、`archiveProvenance`、`attributionStatus` |
| `GallerySet` | `id`、`character`、`title`、`form`、`date`、`notes`、`publisher`、`sourceTitle`、`sourceUrl`、`coverUrl`、`imageCount`、`coverImageId`、`images` |
| `archiveFacets` | `entityCounts`（`{id, count, coverUrl}` 数组）、`typeCounts`、`tag`、`unclassified` |

上传作业与结果契约：

| 名称 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `jobs[i].id` | `string` | 是 | 本批稳定标识，写入 `meta.relativePath` 去重并关联结果 |
| `jobs[i].name` / `file` | `string` / `File` 或 `Blob` | 文件必填 | 名称回退 `file.name`，Blob 作为 Uppy 的 `data` 传入 |
| `jobs[i].url` / `headers` | `string` / `object` | 按任务配置 | 由 `setJob` 注册，分别供 `endpoint(file)` / `headers(file)` 使用。上传需要目标 URL |
| `jobs[i].metadata` | `object` | 否 | `JSON.stringify` 后放入请求体 `metadata` |
| `options.signal` | `AbortSignal` | 否 | 中止整批上传 |
| `options.locale` | `string` | 否 | 默认 `zh`，可选 `en`/`ja`/`zh-tw`/`zh-hk` |
| `options.onProgress` | `function` | 否 | `(id, {loaded, total, percent, phase})` |
| `options.onResult` / `statusTarget` | `function` / 元素或函数 | 否 | `({id, error, response})`；StatusBar 挂载目标 |
| 结果 `id` / `error` / `response` | `string` / `Error` 或 `null` / `any` | — | 成功 `error=null`、`response=response.body`；失败 `error` 附 `status`、`code`、`fileId`、`itemId` |

校验输入对象：

| 对象 | 字段 | 说明 |
| --- | --- | --- |
| `sets[]` | `id`、`title`、`character`、`metadata` | 相册组，提供 `author`、`sourceTitle`、`rightsBasis` 等默认值 |
| `files[]` | `id`、`set`、`state`、`fileInfo`、`decodeError` | 浏览器文件对象列表 |
| `files[]` | `author`、`sourceTitle`、`rightsBasis`、`rightsEvidence`、`sourceUrl`、`date`、`tags` | 单张照片覆盖值 |
| 行内 `state` | `queued`、`staged`、`saving`、`uploading`、`failed` | 由 `galleryPhotoUploader.js` 渲染 |

## 上传队列与进度

`createImageUploadQueue({locale, onProgress, onResult, restrictions, onBeforeUpload, statusTarget})` 返回 `{queue, results, setJob, destroy}`：`queue` 是 `autoProceed:false` 的 Uppy 实例，`results` 追加式写入，`setJob(id, job)` 序列化 `job.metadata` 并登记 `url`/`headers`，`destroy()` 置 `stopped=true` 后销毁队列。`onBeforeRequest(xhr)` 设 `xhr.timeout=120000`，`xhr.ontimeout` 把 `xhr` 加入 `timedOut` 弱集合并调 `xhr.onerror()`。

| 配置项 | 取值 | 作用范围 |
| --- | --- | --- |
| `uploadLimits.batchFiles` | `100` | Uppy `maxNumberOfFiles` + UI 拦截 |
| `uploadLimits.fileBytes` | `20 * 1024 * 1024`（20MB） | Uppy `maxFileSize` + UI 拦截 |
| `uploadLimits.concurrency` | `3` | `XHRUpload.limit` |
| `allowedFileTypes` | `image/png`、`image/jpeg`、`image/webp`、`image/gif` | Uppy 类型白名单 |
| `XHRUpload.timeout` | `0` → `xhr.timeout=120000` | 关闭内建超时，单次请求 120 秒 |
| `shouldRetry` | `status` 为 `0`/`408`/`429` 或 `>=500` | `401`、`409` 不重试 |
| `allowedMetaFields` | `['metadata']` | 仅 `metadata` 被发送 |
| `method`/`fieldName`/`formData`/`withCredentials` | `POST`/`image`/`true`/`true` | FormData 提交并带 Cookie |
| `endpoint(file)` / `headers(file)` | `byId.get(file.id)?.url` / `?.headers` | 无任务抛 `Error('图片还在准备，请稍后重试')` |
| `getResponseData` | `JSON.parse(xhr.responseText)` | 失败抛 `copy.badResponse` |
| StatusBar | `hideUploadButton:true`、`hideCancelButton:false`、`hideRetryButton:true`、`hidePauseResumeButton:true`、`showProgressDetails:true` | 保留取消按钮并显示进度详情 |

`uploadGalleryFiles(jobs, options)` 是业务侧唯一入口，返回 `Promise<{id, error, response}[]>`：

1. `signal.aborted` 为真抛 `DOMException(copy.aborted, 'AbortError')`；`jobs` 为空返回空数组。
2. 创建一次 `createImageUploadQueue`，逐一 `queue.addFile` 并设 `meta.relativePath = job.id`、`meta.metadata = JSON.stringify(job.metadata)`，随后 `setJob(id, job)` 同步 `url` 与 `headers`。
3. 抛 `Restriction` 视为被限制拒绝，不入管道，改生成 `{id: job.id, error: Error(copy.failed)}` 推给 `onResult`；其他异常原样抛出；`byId.size === 0` 时提前返回 `results`。
4. 绑定 `signal.abort` → `abort()`：置 `stopped=true` 并 `queue.cancelAll()`；`cancel-all` 把 `cancelled` 拒绝为 `aborted()`。
5. `await Promise.race([queue.upload(), cancelled])`；`finally` 移除监听并 `destroy()`，避免 `XMLHttpRequest` 泄漏。

```text
界面脚本 -> uploadGalleryFiles
uploadGalleryFiles -> createImageUploadQueue
createImageUploadQueue -> Uppy 队列
Uppy 队列 -> XHRUpload
XHRUpload -> POST /api/gallery
XHRUpload -> onProgress 与 onResult
onResult -> results 数组
```

`upload-progress` 触发 `onProgress(job.id, uploadProgress(progress.bytesUploaded, progress.bytesTotal))`，`percent` 最大 100，`phase` 在 `bytesUploaded >= bytesTotal` 时为 `saving`、否则 `uploading`；`failed` 显示 `retry`，`existingAsset.kind === 'public'` 的重复图直接链接不重传。

| 路径 | 触发条件 | `error.message` |
| --- | --- | --- |
| 网络中断 / 超时 | `xhr.status === 0` / `timedOut.has(xhr)` | `copy.network` / `copy.timeout` |
| 解析失败 / 其它失败 | `JSON.parse` 抛错 / `error.message !== copy.badResponse` | `copy.badResponse` / `copy.failed` |
| 取消 / 被限制 | `AbortError` / `isRestriction` | `copy.aborted` / `copy.failed` |
| `endpoint` 无任务 | `byId.get(file.id) == null` | 内部 `Error('图片还在准备，请稍后重试')` |

`upload-error` 从 `xhr.responseText` 解析 `{error: {message, code, fileId, itemId}}` 挂到错误对象（`galleryPhotoUploader.js` 的 `request(...)` 同理）；多语键由 `uploadErrorCopy(locale)` 从 `zh`/`zh-tw`/`zh-hk`/`ja`/`en` 选取，缺省回退 `zh`。

## 草稿管理

`GalleryDraftController` 接收 `id`（用于 `PUT /batches/{id}`）、`kind`、已知 `batch`（跳过创建）、`version`（默认 `batch.version` 或 0）、`readManifest`、`readSnapshot`（含 manifest、files、cloudPending、conflict）、串行写入的 `saveLocal`、可携状态码的 `request` 及 `onState`、`onBatch`、`applyRemote`。同步延时默认 700 毫秒。

| 状态变量 | 取值 | 含义 |
| --- | --- | --- |
| `localState` | `local`、`saved`、`saving`、`error` | 本地快照写入状态，失败携 `error` |
| `cloudState` | `local`、`pending`、`saving`、`saved`、`conflict`、`offline`、`login` | 云端批次是否创建、写入、409、离线或需登录 |
| `revision` | 非负整数 | `changed()` 递增的最新修改版本 |
| `savedRevision` | 非负整数 | 服务端已确认的修订号 |
| `conflict` | `null` 或远端批次 | 409 时缓存冲突副本供 `resolve()` |
| `flight` | `Promise` 或 `null` | 在飞的同步事务，重复调用共享 |
| `closed` | `boolean` | 置位后不再执行新持久化与网络写入 |

| 方法 | 行为 | 异常与副作用 |
| --- | --- | --- |
| `state()` | 返回 `{local, cloud, conflict, error, id, version}` | 无网络调用 |
| `emit()` | `onState(state())` | 不改变状态 |
| `persist()` | 捕获闭包快照、置 `saving`、追加到 `localChain` 串行落盘，成功还原 `saved`、失败转 `error` | 每任务独立 catch，仅链尾回写状态 |
| `changed()` | `revision++`，设 `conflict` 或 `pending`，清 `error`，立即落盘；非冲突延迟 `delay` 后 `sync()` | 关闭或冲突不启动定时器 |
| `ensureBatch()` | 已有 `batch` 直接返回；否则先 `persist()` 再 `POST /batches`，`creating` 标志保证幂等 | 关闭抛 `draft_closed`；响应丢失时重试并保留本地期望版本 |
| `sync()` | 复用 `flight`，向 `/batches/{id}` 循环 PUT，直至 `savedRevision >= revision`；每轮更新批次、版本、修订号与云端状态并落盘 | 分别处理冲突、登录、关闭与网络错误 |
| `resolve(choice)` | 仅可编辑 `status === 'draft'`。选 `remote` 则 `applyRemote` 并设 `savedRevision=revision`；选 `local` 则取 `max(revision, savedRevision+1)` 后 `sync()` | 其他值抛 `invalid_conflict_resolution`；不可编辑抛带 409 的 `draft_not_editable` |
| `close()` | 置 `closed=true`、清定时器 | 不取消在飞任务；后续操作抛 `draft_closed` |

PUT 在请求体中发送期望版本与深拷贝的 manifest。即使传输中又有修改，响应也只确认发出时的修订号。409 会拉取远端批次并保存冲突，401 要求登录，其他错误标为离线。

| `galleryDraftStore.mjs` 元素 | 规则 |
| --- | --- |
| 数据库名 / 表名 | `kamitsubaki-gallery-uploads-v1` / `drafts` |
| `galleryDraftKey(owner, id)` | 生成 `gallery:{owner}:{id}`，`owner` 经 `encodeURIComponent` 编码 |
| `galleryDraft(action, key, value)` | `get`/`put`/`delete`；写入追加 `updatedAt` ISO 时间，事务后关闭连接 |
| `listGalleryDrafts(owner)` | 单事务遍历主键、迁移旧键、补齐字段、去重并按 `updatedAt` 倒序 |
| 标准字段 | `id`、`kind`、`ownerId`、`key`；`kind` 由 manifest 判定为 `photos` 或 `sets` |

旧键为 owner 或 photos:{owner}，新键匹配 galleryDraftKey(owner,'') 前缀与 ownerId。碰撞时用 crypto.randomUUID() 分配新 ID，置 version=0、cloudPending=true、conflict=null，迁移后删旧键、按 ID 去重。localChain 串行写入，files 保留 Blob。切换账号先 close 再重建；saveLocal 对接 galleryDraftStore。见 `tests/gallery-draft-controller.test.mjs`、`tests/mature-storage.test.mjs`。

## 角色编排与角色目录

`galleryCharacterName(id, catalog, locale)` 依次取中文特显名（zh 且有 `chineseNames[id]`）、`labels[locale]`、原 `name`、`id`。`galleryCharacterAliases` 合并显示名、ID、原名、各语言标签与 `searchAliases[id]` 的异体写法，经 Set 去重，由页面转为小写存入 `data-search`。

`galleryRoleRows(view, photoRows = [], setFacets = [])` 在照片视图直接返回 `photoRows`。sets 视图只按 `character` 合计 `setFacets` 中的 `count`，排除角色为空或计数非有限正数的行；各组保留首个有效 `coverUrl`。

`sortGalleryRoles(rows, name, locale = 'zh')` 递归展开分类树的 `overviewIds`、`ids` 与子节点，去重建立 `directoryOrder`。先按目录序号（未知为 `Infinity`），再用 `Intl.Collator(locale, {numeric:true, sensitivity:'base'})` 比较名称，最后以 `a.id.localeCompare(b.id)` 定序。

`createGalleryRoleControls(section, options)` 返回 `{render}`，管理 `[data-gallery-roles]` 网格、`[data-gallery-role-search]` 输入框、`[data-gallery-role-sort]` 下拉框、`[data-gallery-roles-toggle]` / `[data-artist-collapse]`「＋N」展开收起按钮、`[data-gallery-role-empty]` 提示与 `[data-gallery-role-count]` 统计：

- 桌面首显 7 项，移动端 5 项，每批 12 项；`matchMedia('(max-width:700px)')` 调整 `baseCount`。`columnsForBatch()` 读 `gridTemplateColumns`，多列按行补齐并计算末行跨度。展开至多一批，收起回基数、清空搜索并归还焦点。
- 按件数排序用 `dataset.count` 降序，按名称用 Collator 比较 `dataset.name`，默认按 `dataset.siteOrder` 升序。搜索在 `dataset.search` 做子串匹配并隐藏展开按钮，清空后恢复 `shown`。`aria-pressed` 对应当前 ID，重绘后以 `preventScroll:true` 恢复焦点。未要求减少动效时过渡约 260ms；`ResizeObserver` 监听宽度，封面图使用懒加载和异步解码。

目录就绪使用 `archiveFacets.entityCounts`，否则为全部角色生成零计数占位。sets 视图先聚合，再排序并生成带 `data-role`、`data-search`、`data-name`、`data-count`、`data-siteOrder` 的按钮。选择时清除另一视图的参数，更新 entity/character，滚动并聚焦目标标题。见 `tests/gallery-role-catalog.test.mjs`、`tests/gallery-roles.test.mjs` 与[分类树](/zh/docs/repowiki/taxonomy-and-chronicle-data/)。

## 封面预览与缩略图生成链路

图片域 `https://images.kamitsubaki.wiki` 提供 /gallery/:id 与 /community-activities/assets/:id。列表使用缩略图，查看器保留原图 src 与尺寸；服务端先输出 data-original 与 decoding=async。

`galleryPreviewAttributes(source, {api, sizes, widths, local, imageOrigin})` 输出 `{src}` 或 `{src, srcset, sizes}`：

| 阶段 | 条件 | 返回值 |
| --- | --- | --- |
| 本地优先 | `local[source]` 存在 | 直接返回映射值，无外部请求 |
| 解析失败 | `new URL(source)` 抛错 | `{src: source}` |
| 校验失败 | 未传 `api`、`url.origin !== imageOrigin`、路径不合正则、存在 `search` 或 `hash` | `{src: source}` |
| 合法候选 | 全部通过且候选宽度非空 | `api + '/api/gallery/thumbnails/' + width + url.pathname` |

默认 `sizes='(max-width: 700px) 44vw, 280px'`，从传入宽度中筛出 192、480、960，筛空则用原图。路径限 gallery、community-activities/assets 下的字母数字、下划线、连字符与斜杠；扩展名限 PNG、JPEG、WebP、GIF，gallery 可无扩展名。两者均拒绝 query 与 fragment。

| `applyGalleryPreview(image, item, options)` 目标 | 内容 / 用途 |
| --- | --- |
| `dataset.previewOriginal` | `item.thumbnail \|\| item.src`，轮播定位索引 |
| `dataset.original` | `item.src`，供大图查看器 |
| `dataset.originalWidth` / `originalHeight` | `item.width` / `item.height` 均存在时写入，否则删除 |
| `src` / `srcset` / `sizes` | 来自预览属性；无 `srcset` 时移除属性 |
| `decoding` / `width` / `height` | `async` 避免阻塞主线程；已知尺寸时预留占位降低布局抖动 |
| `onerror` | 一次性回退原图 |

`onerror` 语义：阻止冒泡、清空自身、移除 `srcset`、`src` 恢复为 `original`，不永久重试（`attrs.src === original` 时直接设 `onerror=null`）。`galleryPreviewMarkup(source, options)` 面向无 DOM 的服务端：调用 `galleryPreviewAttributes` 并合并 `data-original={source}`、`decoding='async'`，转义 `&`、`<`、`>`、`"`、`'` 后拼成 `key="value"` 属性文本。

`createGalleryAlbumPreview({card, frame, image, controls, load, count, previewImage, locale, onError})` 返回清理函数，切图时才 `load()`。状态含 images、position、timer、active、disposed、busy、stamp，以及 previous、next、status（当前位置/总数）。前后翻页与重试标签按 zh 前缀、ja 或英文回退选择。

`step(delta)` 在已销毁、忙碌或页面隐藏时退出；否则置 busy，递增 stamp，惰性读取 images。按 `thumbnail || src` 与 `dataset.previewOriginal` 匹配当前位置，以 `(position + delta + images.length) % images.length` 取目标。经 `new Image()` 预载与 decode 后，核对未销毁且 stamp 未变再调用 previewImage；可动效时淡入约 260ms。失败则停表、设重试提示并调 onError，finally 释放 busy。

指针进入 frame 或焦点进入 card 时，若页面可见、实例有效、没有定时器且未要求减少动效，就每 2800ms 执行 step(1)。条件消失则停止。销毁时置 disposed、递增 stamp、停表并移除监听。空列表显示策展合集标题、无匹配或无合集提示及浏览照片按钮。

## 元数据与表单校验规则表

`photoFieldLimits` 是 `Object.freeze` 常量：

| 字段 | 上限 | 含义 |
| --- | ---: | --- |
| `title` | 200 | 照片标题 |
| `author` | 200 | 作者或创作者 |
| `sourceTitle` | 300 | 来源名称 |
| `rightsEvidence` | 2000 | 授权说明或使用证据 |
| `sourceUrl` | 2000 | 本图官方来源地址 |
| `tags` | 1000 | 整段标签文本上限，非单标签上限 |

输入上限用于界面提示，序列化另行校验。作者与来源可按照片覆盖，组与照片都缺值则须补充。

`updatePhotoTags(metadata, value, {clear = false})`：clear 为真则写空数组，草稿记住本图不继承；否则空白输入删除 metadata.tags 以恢复继承。非空文本按半角或全角逗号拆分、去空白与空项。photoMetadataCopy 经 resolveLocaleCopy 提供五语 clearTags 文案；勾选 data-photo-clear-tags 会禁用输入框。

`galleryQueue.mjs` 负责校验：galleryIssueMessage 翻译问题，galleryIssueSelector 定位控件，galleryQueueSummary 汇总件数、就绪状态与问题。clean 去空白并将非字符串视为空串；validUrl 用 new URL 解析，只接受 HTTP(S)。

| 层级 | 规则 | 问题代码 / 字段 |
| --- | --- | --- |
| 组级 | `set.character` 或 `metadata.character` 经 `clean` 后非空 | `character` |
| 组级 | 同组成员文件列表非空 | `images` |
| 组级 | `metadata.sourceUrl` 非空才校验，非法记录 | `invalidSource` / `sourceUrl` |
| 组级 | `metadata.date` 非空时用正则，合法 `YYYY`、`YYYY-MM`、`YYYY-MM-DD` | `invalidDate` / `date` |
| 成员级 | `effective(field)` 读取 `author`、`sourceTitle`、`rightsBasis`，任一为空即添加 | 对应字段名 |
| 成员级 | 依据有效值检查 `official` / `authorized` 附件 | `sourceUrl` / `rightsEvidence` |
| 成员级 | 成员单独 `sourceUrl` 非空时也需 `validUrl` | `invalidSource` |
| 终端 | `file.decodeError` 为真 | `decode` |
| 终端 | `file.state` 不是 `staged` 但仍有 `fileInfo` | `missingFile` |

`effective(field)` 优先取清理后的 `file[field]`，再取组级 `metadata[field]`。两者都空才报缺失。照片使用不同于组级的 rightsBasis 时，相关问题携 file.id。official 要求有效 sourceUrl，authorized 要求 rightsEvidence，两者均可继承或覆盖。按 `[set.id, field, code, fileId].join(':')` 去重。

| `galleryQueueSummary` 键 | 类型 | 含义 |
| --- | --- | --- |
| `total` / `staged` / `failed` | number | 文件总数 / `staged` 数 / `failed` 数 |
| `pending` | number | `total - staged` |
| `issues` | array | 去重后的问题清单 |
| `ready` | boolean | `files.length > 0`、`staged === files.length`、`issues.length === 0` 同时成立 |

提交要求有 owner、total > 0、ready 为真，且未模拟、传输、销毁或冲突；模拟上传要求 pending > 0。`resolveLocaleCopy` 提供五语文案。`galleryIssueMessage` 以 name 或 set 为前缀，查 code 或 field，缺文案回退 images。`galleryIssueSelector` 对文件图片问题给出 `[data-file-inspect]`，其他文件问题给出 `[data-file-field="fieldName"]`（默认 sourceUrl）。组级 character、author、sourceTitle、rightsBasis、sourceUrl、rightsEvidence、date 使用 `[name="fieldName"]`，其他返回 `[data-select-set]`。

## 构建期校验脚本

构建期脚本无法访问 DOM，校验关注清单字段的类型与必填性，与运行时 `galleryQueue.mjs` 互补。`prebuild` 依次执行 `validate:content`、`i18n:generate`、`gallery:entities:check`、`gallery:imports:check`、`gallery:publication:check`；工具链全貌见 [构建与校验](/zh/docs/repowiki/build-and-quality-toolchain/)。

| 命令 | 脚本 | 职责 |
| --- | --- | --- |
| `gallery:entities:sync` | `scripts/sync-gallery-entities.mjs` | 从实体注册表同步生成 `src/data/gallery-entities.json` |
| `gallery:entities:check` | 同上加 `--check` | 比对目录与期望输出，不一致抛「图库词条目录需要同步」 |
| `gallery:imports:build` | `scripts/build-gallery-import-manifest.mjs` | 扫描待入库资源，生成 `public/gallery-import-manifest.json` |
| `gallery:imports:check` | 同上加 `--check` | 抛「图库旧图扫描清单需要更新」 |
| `gallery:publication:build` | `scripts/build-gallery-publication-manifest.mjs` | 汇总已校验的相册与图片信息，生成 `gallery-publication-manifest.json` |
| `gallery:publication:check` | 同上加 `--check` | 以同样生成逻辑比对发布清单是否过期 |
| `images:generate` / `docs:check` | `scripts/generate-thumbnails.mjs` / `scripts/check-docs.mjs` | 缩略图静态资源生成 / 文档一致性检查 |

`scripts/sync-gallery-entities.mjs` 取 getEntityRegistry()，筛选 person、virtual-avatar、software-voice、unit 及原目录保留的 ID，生成 {id,type,name,url,image,labels}。labels 来自 resolveEntity 的 zh/ja/en 名称或标题。按 ID 排序写入 src/data/gallery-entities.json；同步写入依赖相邻后端的 src/gallery/characters.json，后端 entities.json 单独保留已审校标签与 lore-concept 等角色。--check 只比较。

`scripts/build-gallery-import-manifest.mjs`：遍历 `src/content` 下 `.md` 的 frontmatter，抽取正文 `/images/...` 或 `https://...` 图片链接（`png`、`jpe?g`、`webp`、`gif`、`avif`），跳过 `/images/contributors/` 与占位图；站内文件算 SHA-256 作去重键，外链用 URL 哈希；从 `data.id`、`primaryArtist`、`artist`、`group`、`performers`、`relations` 推导 `suggestedEntities`，再遍历 `public/images` 补齐未被引用的旧图。输出 `{schemaVersion:1, items}`，每条含 `id`、`sourceUrl`、`sha256`、`references`（`{kind:'content'|'asset', path, locale, entityId}`）、`suggestedEntities`。

`scripts/build-gallery-publication-manifest.mjs`：读取导入清单，用 `Map` 缓存解析 `content` 引用的词条 frontmatter，优先选 `locale === 'zh'` 且 `presentation.image` 等于 `candidate.sourceUrl` 的引用，其次任一 `zh` 引用；无词条引用时用 `assetTitle` 从文件名推标题，且要求存在 `asset` 引用否则抛「没有站内来源」。产出 `metadata` 含 `title`、`sourceTitle`、`sourceUrl`、`author`、`rightsBasis`、`archiveProvenance`（`existing-file`/`existing-site`）、`attributionStatus:'incomplete'` 与 `taxonomy`（`mediaType`、`entityIds`、`tags`）；`mediaType` 按集合目录取 `songs`/`releases` → `cover`、`people`/`isotopes` → `portrait`、`units`/`projects` → `promo`。边界：缺标题抛「缺少标题」；`entityIds` 超 20 个或不在 `gallery-entities.json` 白名单抛「关联对象无效」；缺词条元数据抛「缺少词条元数据」。实体注册表与内容集合契约见 [内容模型与词条注册表](/zh/docs/repowiki/content-model-and-registry/)。

## 常见问题排查表

| 现象 | 可能原因 | 排查 / 修复 |
| --- | --- | --- |
| 超时、429、badResponse 或部分失败 | 超 120 秒、限流、非 JSON、DNS、CORS、任务注册过晚或文件被拒 | 查 timedOut 与响应，区分 CORS 的 status=0 与超时，降低并发。addFile 后立即 setJob，按结果的 id、error、response、status、code、fileId、itemId 定位 |
| offline、login 或 conflict | 网络异常、401 或远端状态不可编辑 | 检查 DNS/代理，重新登录后同步。draft_not_editable 须等批次可编辑 |
| 本地持续 saving、账号切换丢失或重复草稿、修订号停滞 | 写入挂起、容量不足、关闭后写入、旧键冲突、PUT 路径或版本错误 | 写入报错时释放空间，换账号前 close，调用 listGalleryDrafts 迁移。比对 URL、请求体与响应版本；冲突选择 remote 或 local |
| 移动端数量、目录顺序或计数异常 | 媒体查询、首次渲染时机、分类树缺 ID、语言不一致或计数无效 | 查 matches、baseCount（搜索时隐藏展开按钮）；核对显示名与别名，确认 sets 视图只按 character 求和 |
| 不轮播、切图错位、缺 srcset | frame 或 card 未接入、减少动效、空集、索引不一致、加载失败或源地址不符 | 查 isConnected、媒体查询、状态文本。以 previewOriginal 定位，换集合、改 count 或卸载时先清理；在 onError 记录 position、count、load 与 src |
| 缺必填项、解码失败、提交禁用或清单过期 | 队列校验失败、本地文件缺失、构建数据过期 | 用 galleryIssueSelector 定位，URL 限 HTTP(S)，日期按年、年月或年月日填写。坏图删除后重选。ready 后提交；按需执行 gallery:imports:build、gallery:publication:build 或 gallery:entities:sync |

从首条问题定位字段并修正，确认 ready 后再提交。
