---
book: repowiki
chapter: visual-archive-gallery
locale: en
order: 7
title: "Visual archive and album gallery"
summary: "How gallery.ts connects the data model, Uppy uploads, IndexedDB drafts, character directory, cover previews, metadata validation and build-time manifest checks."
---

> Follow an image from selection through staging and draft synchronization. The public gallery then uses character facets and thumbnail candidates to present the archived work.

## Architecture and module responsibilities

In `src/lib/gallery.ts`, `initGallery()` wires up the character grid, filters, album cards, photo view and batch uploader. It reads `data-api`, `data-image-origin`, `data-locale` and `data-copy` from `[data-gallery]`. Requests use `api + '/api/gallery' + path` with a trailing slash removed from `api`, `cache:'no-store'` and `AbortSignal.timeout(8000)`. IndexedDB stores drafts in `drafts` in `kamitsubaki-gallery-uploads-v1`. For draft ownership and review, see [Editor and submission workflow](/en/docs/repowiki/editor-and-submission-workflow/).

```text
Select photos -> assign character and set
Enter metadata -> galleryQueueSummary
Stage files -> record upload results
Inspect issues -> focus invalid fields
Ready batch -> submit for review
Draft changes -> local snapshot and cloud sync
```

| Module | Responsibility | Inputs, outputs and dependencies |
| --- | --- | --- |
| `src/lib/gallery.ts` | Initialization, routing, set cache and cover rendering | `[data-gallery]`, `/api/gallery`, `gallery-entities.json`, `galleryPresentation.mjs` |
| `src/lib/galleryQueue.mjs` | Collect issues, validate fields and compute readiness | `sets`/`files`/`locale` → `total/staged/failed/pending/issues/ready` (`resolveLocaleCopy`) |
| `src/lib/galleryUploadQueue.mjs` | Uppy transport, progress, retries, cancellation and timeouts | `createImageUploadQueue`, `uploadGalleryFiles` (`@uppy/core`, `@uppy/xhr-upload`, `@uppy/status-bar`) |
| `src/lib/uploadPresentation.mjs` | Pure formatting functions and constants | `uploadLimits`, `formatBytes`, `uploadProgress`, `uploadErrorCopy` |
| `src/lib/uploadStatusTarget.mjs` | Resolve the StatusBar mount target | Default element `div.site-upload-status` (`role="status"`) |
| `src/lib/galleryDraftController.mjs` | Sync local snapshots with remote batches and resolve conflicts | Injected callbacks `request`, `saveLocal`, `readSnapshot` |
| `src/lib/galleryDraftStore.mjs` | IndexedDB access, key migration, deduplication and ordering | `browserDatabase.mjs` → `galleryDraftKey`, `galleryDraft`, `listGalleryDrafts` |
| `src/lib/galleryRoles.mjs` | Character ordering and grid interactions | `../data/classification-map.json` → `sortGalleryRoles`, `createGalleryRoleControls` |
| `src/lib/galleryRoleCatalog.mjs` | Display names, aliases and aggregation by set | `gallery-entities.json` without DOM access |
| `src/lib/galleryAlbumPreview.mjs` | Album carousel, image preloading, decoding and listener cleanup | `icons.mjs`, `matchMedia`, `document.visibility` |
| `src/lib/galleryPreviewImage.mjs` | Thumbnail candidates, fallback, `srcset`/`sizes` and server markup | String formatting and DOM updates |
| `src/lib/galleryPhotoMetadata.mjs` | Tag parsing, length limits and localized labels | `photoFieldLimits`, `updatePhotoTags`, `photoMetadataCopy` |
| `src/scripts/galleryUploader.js` | Build jobs and `manifest()`, upload files and display progress and issues | `galleryQueue.mjs`, `galleryUploadQueue.mjs` |
| `src/scripts/galleryPhotoUploader.js` | Select individual photos, validate locally, show inline status, retry or cancel | `galleryPhotoMetadata.mjs`, `galleryUploadQueue.mjs` |
| `src/lib/activityPresentation.mjs`, `functions/_shared/communityPage.mjs` | Reuse gallery thumbnails on event posters and community cards | `galleryPreviewMarkup` / `galleryPreviewAttributes` |

| Integration point | Details |
| --- | --- |
| Page containers | `[data-gallery-roles]` holds the character grid and `[data-gallery-grid]` the album cards. `appendFrom` supports incremental rendering. Route parameters are `entity`/`character`/`view`. |
| Preview options | `previewOptions = {api, imageOrigin: root.dataset.imageOrigin \|\| 'https://images.kamitsubaki.wiki', local: JSON.parse(...)}`. Read `local` from `[data-gallery-image-assets]`. Apply `preview = (image, item) => applyGalleryPreview(image, item, previewOptions)` to character icons, covers and albums. |
| Carousel and dependencies | Pass `getSet(set.id).then(data => data.set.images \|\| [])` as `load` to `createGalleryAlbumPreview`. `getSet` caches promises in a `Map<string, Promise>` and evicts the least recently used entry beyond 32. `gallery.ts` uses both role modules. `galleryRoles.mjs` reads the classification map and `galleryUploadQueue.mjs` wraps Uppy. The page imports `applyGalleryPreview` and `createGalleryAlbumPreview`, while the server uses `galleryPreviewAttributes` and `galleryPreviewMarkup`. See [Edge functions and APIs](/en/docs/repowiki/edge-functions-and-apis/). |

## Data model and page state

`src/lib/gallery.ts` defines four core interfaces. `initGallery()` also tracks `facets`, `sets`, `photos`, `suggestedPhotos`, `nextOffset`, `total`, `catalogVersion`, `archiveReady`, `setFacetsReady` and `albumDisposals`. Refreshing the directory requests `/facets` and `/sets/facets`.

| Interface | Fields |
| --- | --- |
| `GalleryCharacter` | `id`, `name`, `url`, `image`, `labels` (localized display names) |
| `GalleryFacet` | `character`, `form`, `count`, `coverUrl` |
| `GalleryImage` | `id`, `src`, `thumbnail`, `width`, `height`, `title`, `name`, `notes`, `author`, `rightsBasis`, `sourceTitle`, `sourceUrl`, `form`, `date`, `setId`, `setTitle`, `character`, `setSourceTitle`, `setSourceUrl`, `mediaType`, `entityIds`, `tags`, `archiveProvenance`, `attributionStatus` |
| `GallerySet` | `id`, `character`, `title`, `form`, `date`, `notes`, `publisher`, `sourceTitle`, `sourceUrl`, `coverUrl`, `imageCount`, `coverImageId`, `images` |
| `archiveFacets` | `entityCounts` (array of `{id, count, coverUrl}`), `typeCounts`, `tag`, `unclassified` |

Upload jobs and result types

| Name | Type | Required | Meaning |
| --- | --- | --- | --- |
| `jobs[i].id` | `string` | Yes | Stable batch identifier. `meta.relativePath` distinguishes files and associates results. |
| `jobs[i].name` / `file` | `string` / `File` or `Blob` | File only | The name defaults to `file.name`. Pass the blob as Uppy’s file data. |
| `jobs[i].url` / `headers` | `string` / `object` | Per job | Registered by `setJob` for `endpoint(file)` and `headers(file)`. An upload requires an endpoint. |
| `jobs[i].metadata` | `object` | No | Serialize with `JSON.stringify` into the request field `metadata`. |
| `options.signal` | `AbortSignal` | No | Abort the entire batch. |
| `options.locale` | `string` | No | Defaults to `zh` (`en`/`ja`/`zh-tw`/`zh-hk`) |
| `options.onProgress` | `function` | No | `(id, {loaded, total, percent, phase})` |
| `options.onResult` / `statusTarget` | `function` / element or function | No | `({id, error, response})` / StatusBar mount target |
| Result `id` / `error` / `response` | `string` / `Error` or `null` / `any` | — | Success gives `error=null` and `response=response.body`. On failure `error` can carry `status`, `code`, `fileId` and `itemId`. |

Validation inputs

| Object | Fields | Meaning |
| --- | --- | --- |
| `sets[]` | `id`, `title`, `character`, `metadata` | Album group with defaults such as `author`, `sourceTitle` and `rightsBasis`. |
| `files[]` | `id`, `set`, `state`, `fileInfo`, `decodeError` | File entries in the browser. |
| `files[]` | `author`, `sourceTitle`, `rightsBasis`, `rightsEvidence`, `sourceUrl`, `date`, `tags` | Overrides for a single photo. |
| Inline `state` | `queued`, `staged`, `saving`, `uploading`, `failed` | Rendered by `galleryPhotoUploader.js` |

## Upload queue and progress

`createImageUploadQueue({locale, onProgress, onResult, restrictions, onBeforeUpload, statusTarget})` returns `{queue, results, setJob, destroy}`. `queue` is an Uppy instance with `autoProceed:false`. `results` accumulates outcomes. `setJob(id, job)` serializes `job.metadata` and registers `url`/`headers`. `destroy()` sets `stopped=true` before destroying the queue. `onBeforeRequest(xhr)` sets `xhr.timeout=120000`. `xhr.ontimeout` records `xhr` in the `timedOut` weak set and invokes `xhr.onerror()`.

| Setting | Value | Effect |
| --- | --- | --- |
| `uploadLimits.batchFiles` | `100` | Uppy `maxNumberOfFiles` and UI validation |
| `uploadLimits.fileBytes` | `20 * 1024 * 1024` (20 MiB) | Uppy `maxFileSize` and UI validation |
| `uploadLimits.concurrency` | `3` | `XHRUpload.limit` |
| `allowedFileTypes` | `image/png`, `image/jpeg`, `image/webp`, `image/gif` | Accepted MIME types |
| `XHRUpload.timeout` | `0` → `xhr.timeout=120000` | Disable the plugin timeout and give each request 120 seconds. |
| `shouldRetry` | `status` = `0`/`408`/`429` or `>=500` | Exclude `401`, `409` |
| `allowedMetaFields` | `['metadata']` | Send only `metadata` |
| `method`/`fieldName`/`formData`/`withCredentials` | `POST`/`image`/`true`/`true` | Submit FormData with cookies. |
| `endpoint(file)` / `headers(file)` | `byId.get(file.id)?.url` / `?.headers` | A missing job makes the endpoint callback throw `Error('图片还在准备，请稍后重试')`. |
| `getResponseData` | `JSON.parse(xhr.responseText)` | Parsing failure raises `copy.badResponse`. |
| StatusBar | `hideUploadButton:true`, `hideCancelButton:false`, `hideRetryButton:true`, `hidePauseResumeButton:true`, `showProgressDetails:true` | Show cancellation and progress details. |

The uploader calls `uploadGalleryFiles(jobs, options)` and receives `Promise<{id, error, response}[]>`.

1. If `signal.aborted`, throw `DOMException(copy.aborted, 'AbortError')`. Empty `jobs` returns an empty array.
2. Call `createImageUploadQueue` once. For each job use `queue.addFile` with `meta.relativePath = job.id` and `meta.metadata = JSON.stringify(job.metadata)`, then register `url` and `headers` via `setJob(id, job)`.
3. A restriction failure skips that file and sends `{id: job.id, error: Error(copy.failed)}` to `onResult`. Rethrow other errors. When `byId.size === 0` return `results` immediately.
4. Bind `signal.abort` to `abort()`. It sets `stopped=true` and calls `queue.cancelAll()`. The `cancel-all` event rejects `cancelled` with `aborted()`.
5. Run `await Promise.race([queue.upload(), cancelled])`. In `finally` remove the listener and call `destroy()` to release `XMLHttpRequest` resources.

```text
UI script -> uploadGalleryFiles
uploadGalleryFiles -> createImageUploadQueue
createImageUploadQueue -> Uppy queue
Uppy queue -> XHRUpload
XHRUpload -> POST /api/gallery
XHRUpload -> onProgress / onResult
onResult -> results array
```

`upload-progress` calls `onProgress(job.id, uploadProgress(progress.bytesUploaded, progress.bytesTotal))`. `percent` is capped at 100. `phase` changes from `uploading` to `saving` when `bytesUploaded >= bytesTotal`. A `failed` row exposes `retry`. Duplicates with `existingAsset.kind === 'public'` link to the existing public asset.

| Error path | Condition | `error.message` |
| --- | --- | --- |
| Network failure / timeout | `xhr.status === 0` / `timedOut.has(xhr)` | `copy.network` / `copy.timeout` |
| Malformed response / other failure | `JSON.parse` throws / `error.message !== copy.badResponse` | `copy.badResponse` / `copy.failed` |
| Cancellation / restriction | `AbortError` / `isRestriction` | `copy.aborted` / `copy.failed` |
| Missing job for `endpoint` | `byId.get(file.id) == null` | `Error('图片还在准备，请稍后重试')` |

`upload-error` parses `{error: {message, code, fileId, itemId}}` from `xhr.responseText` and attaches the details to the error. `request(...)` in `galleryPhotoUploader.js` follows the same convention. `uploadErrorCopy(locale)` provides `zh`/`zh-tw`/`zh-hk`/`ja`/`en` strings with `zh` as fallback.

## Draft management

`GalleryDraftController` takes `id` for `PUT /batches/{id}`, `kind` and an optional known `batch` to skip `POST /batches`. `version` defaults to `batch.version`, then `0`. Pass `readManifest` and `readSnapshot` (including `manifest`, `files`, `cloudPending` and `conflict`), `saveLocal` serialized by `localChain`, `request` which may report `status`, and the callbacks `onState`, `onBatch` and `applyRemote`. The default debounce is `delay=700` milliseconds.

| State | Values | Meaning |
| --- | --- | --- |
| `localState` | `local`, `saved`, `saving`, `error` | Local snapshot write state. Failures carry `error`. |
| `cloudState` | `local`, `pending`, `saving`, `saved`, `conflict`, `offline`, `login` | Remote batch creation, pending writes, conflict, connectivity or authentication. |
| `revision` | Nonnegative integer | Latest edit number, incremented by `changed()`. |
| `savedRevision` | Nonnegative integer | Last revision acknowledged by the server. |
| `conflict` | `null` or remote response | A 409 caches a conflict for `resolve()`. |
| `flight` | `Promise` or `null` | Concurrent sync calls share the active transaction. |
| `closed` | `boolean` | Prevents new saves and network writes once set. |

| Method | Behavior | Side effects and errors |
| --- | --- | --- |
| `state()` | `{local, cloud, conflict, error, id, version}` | No network access. |
| `emit()` | `onState(state())` | Leaves state unchanged. |
| `persist()` | Capture a snapshot, set `saving` and append the write to `localChain`. Record `saved` or `error`. | Failures are isolated. Only the newest write updates status. |
| `changed()` | Apply `revision++`, set `conflict` or `pending`, clear `error` and persist. Without a conflict, wait `delay` and call `sync()`. | No timer after close or during a conflict. |
| `ensureBatch()` | Return existing `batch`. Otherwise call `persist()` before `POST /batches` and share the `creating` promise. | Closure raises `draft_closed`. A retry after a lost response retains the expected local version. |
| `sync()` | Share `flight`. PUT each manifest and version to the batch until `savedRevision >= revision`. Update `batch`, `version`, `savedRevision` and `cloudState`, then `persist()`. | Handle conflicts, login, closure and network errors separately. |
| `resolve(choice)` | Require `status === 'draft'`. For `remote` call `applyRemote` then set `savedRevision=revision`. For `local` use `max(revision, savedRevision+1)` and call `sync()`. | Other choices raise `invalid_conflict_resolution`. A noneditable batch raises `draft_not_editable` with status 409. |
| `close()` | Set `closed=true` and clear the timer. | An active request may finish. New sync attempts raise `draft_closed`. |

Each PUT carries the expected version and a cloned manifest in the body. A successful response acknowledges the revision sent, even if further edits arrived in flight. On 409 the controller fetches the remote batch and persists the conflict. A 401 requires login. Other failures set the cloud state to offline.

| `galleryDraftStore.mjs` | Storage contract |
| --- | --- |
| Database / store | `kamitsubaki-gallery-uploads-v1` / `drafts` |
| `galleryDraftKey(owner, id)` | Generate `gallery:{owner}:{id}` with `owner` encoded by `encodeURIComponent`. |
| `galleryDraft(action, key, value)` | Support `get`/`put`/`delete`. Writes add the ISO timestamp `updatedAt`. Close the connection after the transaction. |
| `listGalleryDrafts(owner)` | Scan primary keys, migrate legacy records, fill fields and deduplicate in one transaction. Sort by descending `updatedAt`. |
| Standard fields | `id`, `kind`, `ownerId`, `key`. The manifest determines whether `kind` is `photos` or `sets`. |

Legacy keys equal `owner` or match `photos:{owner}`. Current records match the `galleryDraftKey(owner, '')` prefix and `ownerId === owner`. On collision, assign the old record a fresh `id` via `crypto.randomUUID()` and set `version=0`, `cloudPending=true` and `conflict=null`. Delete the migrated key and deduplicate by `id`. `localChain` serializes writes. Keep `files` as blobs in the snapshot. On account switches call `close()` before rebuilding the controller. `saveLocal` connects the controller to `galleryDraftStore`. Tests live in `tests/gallery-draft-controller.test.mjs` and `tests/mature-storage.test.mjs`.

## Character directory and ordering

For `galleryCharacterName(id, catalog, locale)`, use `chineseNames[id]` when `locale === 'zh'` and an override exists, then `labels[locale]` in `catalog`, then `name` and finally `id`. `galleryCharacterAliases` collects the display name, `id`, original `name`, every language in `catalog[].labels` and spelling variants from `searchAliases[id]`. `gallery.ts` deduplicates the aliases with a `Set` and stores them in lowercase in `data-search`.

With `view !== 'sets'`, `galleryRoleRows(view, photoRows = [], setFacets = [])` returns the photo rows unchanged. With `view === 'sets'` it ignores `photoRows` and sums `count` from `setFacets` by `character`. Skip an empty `character` and any `count` that is nonfinite or nonpositive. Keep the first usable `coverUrl` per group.

`sortGalleryRoles(rows, name, locale = 'zh')` recursively expands `overviewIds` and `ids` under `tree` in `classification-map.json`, including child `ids`, and deduplicates them into `directoryOrder`. Sort by directory position (unknown IDs use `Infinity`), then by name with `Intl.Collator(locale, {numeric:true, sensitivity:'base'})` and finally by `a.id.localeCompare(b.id)` for stable ties.

`createGalleryRoleControls(section, options)` returns `{render}`. It manages the `[data-gallery-roles]` grid, `[data-gallery-role-search]` search, `[data-gallery-role-sort]` sort menu, `[data-gallery-roles-toggle]`/`[data-artist-collapse]` expand and collapse controls, `[data-gallery-role-empty]` empty state and `[data-gallery-role-count]` count.

- Start with `initialCount = 7` on desktop, `mobileInitialCount = 5` on mobile and `batchSize = 12` per batch. `matchMedia('(max-width:700px)')` changes `baseCount`. `columnsForBatch()` reads `gridTemplateColumns` to fill whole rows when possible and calculate the last `grid-column` span. Expand one batch up to the last item. Collapse to `baseCount`, clear search and restore focus.
- `sort.value === 'count'` sorts `dataset.count` descending. `'name'` compares `dataset.name` with the collator. The default sorts `dataset.siteOrder` ascending. Search by substring in `card.dataset.search`. Hide expansion during search and restore `shown` after clearing. Keep `aria-pressed` in sync with the active ID and refocus the saved `activeElement` with `preventScroll: true`. Animate for about 260 ms unless `prefers-reduced-motion: reduce` matches. `ResizeObserver` observes width changes. Cover images use `loading='lazy'` and `decoding='async'`.

`gallery.ts` uses `archiveFacets.entityCounts` when available, otherwise placeholder rows for all `characters` with zero counts. In set view, aggregate with `galleryRoleRows`, sort with `sortGalleryRoles` and render buttons carrying `data-role`, `data-search`, `data-name`, `data-count` and `data-siteOrder`. Selection removes the other view’s parameter, updates `entity`/`character` and focuses and scrolls the target heading. Tests are in `tests/gallery-role-catalog.test.mjs` and `tests/gallery-roles.test.mjs`. See [Taxonomy and chronicle data](/en/docs/repowiki/taxonomy-and-chronicle-data/).

## Cover previews and thumbnail selection

`https://images.kamitsubaki.wiki` serves `/gallery/:id` and `/community-activities/assets/:id`. Display elements receive thumbnail candidates. The viewer retains the full `src` and dimensions. Server and edge markup includes `data-original` and `decoding='async'` before hydration.

`galleryPreviewAttributes(source, {api, sizes, widths, local, imageOrigin})` → `{src}` or `{src, srcset, sizes}`

| Case | Condition | Result |
| --- | --- | --- |
| Local asset | A `local[source]` entry exists | Use the mapped attributes directly. |
| Invalid URL | `new URL(source)` throws | `{src: source}` |
| Ineligible source | Missing `api`, `url.origin !== imageOrigin`, unsupported path, or a `search` or `hash` component | `{src: source}` |
| Eligible candidate | All checks pass and at least one width remains | `api + '/api/gallery/thumbnails/' + width + url.pathname` |

Defaults are `sizes = '(max-width: 700px) 44vw, 280px'` and `widths = [192,480,960]`. Filter with `widths.filter(width => [192,480,960].includes(width))` and use the original when no width remains. Under the gallery path, word characters, hyphens and slashes may precede an optional image extension. Community activity assets require the extension. Both accept PNG, JPEG, WebP and GIF and reject queries and fragments.

| `applyGalleryPreview(image, item, options)` | Value and use |
| --- | --- |
| `dataset.previewOriginal` | `item.thumbnail \|\| item.src` identifies the current carousel image. |
| `dataset.original` | `item.src` for the full-size viewer. |
| `dataset.originalWidth` / `originalHeight` | Write `item.width` and `item.height` when both exist, otherwise remove them. |
| `src` / `srcset` / `sizes` | Apply preview attributes and remove missing `srcset` or sizes. |
| `decoding` / `width` / `height` | `async` allows asynchronous decoding. Known dimensions reserve space to limit layout shift. |
| `onerror` | One-time fallback to the original preview source. |

`onerror` stops propagation, clears itself, removes `srcset` and restores `src` to `original`. If `attrs.src === original`, set `onerror=null` immediately. On the server `galleryPreviewMarkup(source, options)` combines `galleryPreviewAttributes` with `data-original={source}` and `decoding='async'` and escapes `&`, `<`, `>`, `"` and `'` before producing `key="value"` attributes.

`createGalleryAlbumPreview({card, frame, image, controls, load, count, previewImage, locale, onError})` returns a disposer and invokes `load()` lazily when switching images. Its state includes `images`, `position`, `timer`, `active`, `disposed`, `busy`, `stamp`, `previous`, `next` and `status` (position / total). `locale` values beginning with `zh` and the exact value `ja` select Chinese and Japanese previous, next and retry labels. Other locales use `Previous preview`, `Next preview` and `Retry preview`.

`step(delta)` exits when disposed, busy or hidden. Otherwise set `busy=true` and `turn = ++stamp`, then `images ||= await load()`. Match each `thumbnail || src` to `image.dataset.previewOriginal`, calculate `(position + delta + images.length) % images.length` and preload with `win.Image()` and `await decode()`. Only call `previewImage(image, images[target])` while live and `turn === stamp`. Fade in over about 260 ms when motion is enabled. On failure stop the timer, assign the retry label to `status.title` and call `onError`. `finally` releases `busy`.

Start an interval while the pointer is in `frame` or focus is in `card`, provided the document is visible, the instance is live, no timer exists and `prefers-reduced-motion: reduce` is inactive. Run `step(1)` every 2,800 ms. Stop when those conditions cease. Disposal sets `disposed=true`, increments `stamp`, stops the timer and removes listeners. An empty collection view shows a curated-albums heading, a no-matches or no-albums message and a browse-photos button.

## Metadata and form validation

`photoFieldLimits` is defined with `Object.freeze`.

| Field | Limit | Meaning |
| --- | ---: | --- |
| `title` | 200 | Photo title |
| `author` | 200 | Author or creator |
| `sourceTitle` | 300 | Source title |
| `rightsEvidence` | 2000 | Authorization details or evidence of permitted use |
| `sourceUrl` | 2000 | Official source URL for this image |
| `tags` | 1000 | Length of the entire tag input |

These limits guide the input UI. Serialization needs its own checks. A photo inherits the set’s author and source title unless it supplies overrides. Missing values at both levels require attention.

In `updatePhotoTags(metadata, value, {clear = false})`, `clear` sets `metadata.tags` to an empty array and returns. This stores an explicit opt-out from shared tags in the draft. Otherwise, empty input after `trim` triggers `delete metadata.tags` and restores inheritance. Split nonempty input on `,` and `，`, trim each token and drop empty ones. `photoMetadataCopy(locale)` uses `resolveLocaleCopy` for `clearTags` in `zh`/`ja`/`en` and derives `zh-tw`/`zh-hk`. Selecting `data-photo-clear-tags` disables the input.

`galleryQueue.mjs` handles validation. `galleryIssueMessage(issue, locale)` renders an issue, `galleryIssueSelector(issue)` returns a focusable selector and `galleryQueueSummary(sets, files, {locale = 'zh'})` computes counts, readiness and issues. `clean(value)` applies `trim` to strings and maps other values to an empty string. `validUrl(value)` parses with `new URL` and accepts only `http:` and `https:`.

| Scope | Rule | Issue code / field |
| --- | --- | --- |
| Set | `set.character` or `metadata.character` must be nonempty after `clean`. | `character` |
| Set | At least one member file. | `images` |
| Set | Validate nonempty `metadata.sourceUrl`. | `invalidSource` / `sourceUrl` |
| Set | When present, `metadata.date` must match `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. | `invalidDate` / `date` |
| Member | Require `author`, `sourceTitle` and `rightsBasis` after `effective(field)`. | Missing field name |
| Member | Check the evidence required for `official` or `authorized`. | `sourceUrl` / `rightsEvidence` |
| Member | Nonempty per-file `sourceUrl` must pass `validUrl`. | `invalidSource` |
| File | `file.decodeError` is true. | `decode` |
| File | `file.state` differs from `staged` and `fileInfo` exists. | `missingFile` |

`effective(field)` prefers a nonempty trimmed `file[field]`, then `metadata[field]`. Report a missing value when both are empty. When a photo supplies a different `rightsBasis`, the corresponding rights issue carries `file.id`. A basis of `official` requires an effective `sourceUrl` from `metadata.sourceUrl` or `file.sourceUrl`. A basis of `authorized` requires `rightsEvidence` from `metadata.rightsEvidence` or `file.rightsEvidence`. Deduplicate by `[set.id, field, code, fileId].join(':')`.

| `galleryQueueSummary` | Type | Meaning |
| --- | --- | --- |
| `total` / `staged` / `failed` | number | Files in total / files in `staged` / files in `failed` |
| `pending` | number | `total - staged` |
| `issues` | array | Deduplicated issues. |
| `ready` | boolean | `files.length > 0` **and** `staged === files.length` **and** `issues.length === 0` |

`galleryUploader.js` enables batch submission with an `owner`, `total > 0` and `ready`, provided no simulation, transfer, disposal or conflict blocks it. Simulation requires `pending > 0`. `resolveLocaleCopy` supports `zh`/`ja`/`en` and derives `zh-tw`/`zh-hk`. `galleryIssueMessage` prefixes the label with `issue.name` or `issue.set`, looks up the code or field, and falls back to the images label. `galleryIssueSelector` uses `[data-file-inspect]` for file image issues and `[data-file-field="fieldName"]` for other file fields (default `sourceUrl`). For `character`, `author`, `sourceTitle`, `rightsBasis`, `sourceUrl`, `rightsEvidence` or `date` at set level, use `[name="fieldName"]`. Otherwise use `[data-select-set]`.

## Build-time checks

Build scripts check manifest fields without a DOM, complementing runtime checks in `galleryQueue.mjs`. `prebuild` runs `validate:content`, `i18n:generate`, `gallery:entities:check`, `gallery:imports:check` and `gallery:publication:check` in sequence. See [Build and quality toolchain](/en/docs/repowiki/build-and-quality-toolchain/).

| Command | Script | Purpose |
| --- | --- | --- |
| `gallery:entities:sync` | `scripts/sync-gallery-entities.mjs` | Generate `src/data/gallery-entities.json` from the entity registry. |
| `gallery:entities:check` | Same script with `--check` | Fail if the catalogue differs from expected output. |
| `gallery:imports:build` | `scripts/build-gallery-import-manifest.mjs` | Scan import candidates and write `public/gallery-import-manifest.json`. |
| `gallery:imports:check` | Same script with `--check` | Report a stale legacy-image inventory. |
| `gallery:publication:build` | `scripts/build-gallery-publication-manifest.mjs` | Combine validated album and image information into `gallery-publication-manifest.json`. |
| `gallery:publication:check` | Same script with `--check` | Compare the regenerated publication manifest with the stored version. |
| `images:generate` / `docs:check` | `scripts/generate-thumbnails.mjs` / `scripts/check-docs.mjs` | Generate static thumbnails / check documentation consistency. |

`scripts/sync-gallery-entities.mjs` calls `getEntityRegistry()` and maps entries to `{id, type, name, url, image, labels}` if `entityType` is `person`, `virtual-avatar`, `software-voice` or `unit`, or if the existing catalogue retains the entry. `labels` contains `zh`, `ja` and `en` from the `name` or `title` returned by `resolveEntity`. Sort by `id` and write `src/data/gallery-entities.json`. Writing requires the adjacent backend’s `src/gallery/characters.json`. Its separate `entities.json` retains reviewed labels and gallery-only characters such as `lore-concept`. `--check` compares without writing.

`scripts/build-gallery-import-manifest.mjs` reads frontmatter from `.md` files in `src/content` and extracts `/images/...` or `https://...` image references (`png`, `jpe?g`, `webp`, `gif`, `avif`), excluding `/images/contributors/` and placeholders. Deduplicate local files by SHA-256 and external sources by the URL hash. Derive `suggestedEntities` from `data.id`, `primaryArtist`, `artist`, `group`, `performers` and `relations`, then scan `public/images` for unreferenced legacy images. Emit `{schemaVersion:1, items}` with `id`, `sourceUrl`, `sha256`, `references` (`{kind:'content'|'asset', path, locale, entityId}`) and `suggestedEntities` on each item.

`scripts/build-gallery-publication-manifest.mjs` reads the import manifest and caches frontmatter for `content` references in a `Map`. Prefer a `locale === 'zh'` reference whose `presentation.image` equals `candidate.sourceUrl`, then any `zh` reference. Without an entry reference, derive the title from the filename via `assetTitle` and require an `asset` reference as the site source. Output `metadata` with `title`, `sourceTitle`, `sourceUrl`, `author`, `rightsBasis`, `archiveProvenance` (`existing-file`/`existing-site`), `attributionStatus:'incomplete'` and `taxonomy` (`mediaType`, `entityIds`, `tags`). Derive `mediaType` from the collection: `songs`/`releases` → `cover`, `people`/`isotopes` → `portrait`, `units`/`projects` → `promo`. Fail on a missing title or missing entry metadata, more than 20 `entityIds`, or IDs outside `gallery-entities.json`. See [Content model and registry](/en/docs/repowiki/content-model-and-registry/).

## Troubleshooting

| Symptom | Likely cause | Diagnosis and recovery |
| --- | --- | --- |
| Timeouts, 429, `badResponse` or partial failure | 120-second limit, rate limiting, malformed response, DNS, CORS, late `setJob` or `Restriction` during `addFile`. | Check `timedOut` and the response format. Distinguish CORS `status=0` from timeout. Reduce `concurrency`. Call `setJob` immediately after `addFile`. Inspect `{id, error, response}` in `results` with `status`/`code`/`fileId`/`itemId`. |
| `cloudState=offline` / `login` / `conflict` | Network errors without `status`, HTTP 401 or `batch.status` other than `draft`. | Check DNS and proxy settings. Sign in again before `sync()`. For `draft_not_editable` wait until the batch can be edited. |
| Stuck at `saving`, missing or duplicate drafts after account switch, stalled `savedRevision` | Pending `saveLocal`, quota exhaustion, writes after `closed`, legacy-key collision or invalid `PUT` path/`version`. | `persist()` reports `error` on a failed `table.put`. Free space, call `close()` before switching, and migrate unique `id` via `listGalleryDrafts`. Compare the URL, body and response `version`. Offer `remote`/`local` for conflicts. |
| Unexpected mobile count or directory order | Media query mismatch, early `render()`, missing IDs, inconsistent `locale` or invalid `count` in `setFacets`. | Inspect `matches` and `baseCount`. Search hides expansion. Verify `galleryCharacterName` and `galleryCharacterAliases` and that `galleryRoleRows('sets', ...)` sums by `character`. |
| Carousel idle, wrong slide or missing `srcset` | Incorrect `frame`, detached `card`, reduced motion, `count=0`, stale `dataset.previewOriginal`, failed `load()` or unsupported source. | Inspect `card.isConnected`/`reduced?.matches`/`status.textContent`. Match by `dataset.previewOriginal` and dispose before changing albums, `count` or unmounting. In `onError` inspect `position`, `count`, `load` and `image.src`. |
| Missing fields, decode failure, disabled submission or stale manifest | `galleryQueueSummary` validation, `decodeError`, a non-`staged` file with `fileInfo`, or stale generated data. | Locate the field via `galleryIssueSelector(issue)`. Accept `http:`/`https:` and dates like `2024`, `2024-12` or `2024-12-31`. Remove and reselect unreadable files. Submit once `ready` holds. Regenerate with `gallery:imports:build`, `gallery:publication:build` or `gallery:entities:sync` as appropriate. |

Follow the first issue to its field, correct the value and recheck readiness before submitting.
