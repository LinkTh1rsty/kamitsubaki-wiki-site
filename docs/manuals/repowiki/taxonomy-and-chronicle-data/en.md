---
book: repowiki
chapter: taxonomy-and-chronicle-data
locale: en
order: 3
title: "Classification tree, database portal and chronicle data"
summary: "Dissects the site's taxonomy and chronicle data layer: classification tree construction and node entry aggregation, database portal record normalization and facet derivation, the two filter-state protocols (query string and hash), song catalog aggregation and homepage sampling, prerendered data endpoints, plus the chronicle timeline's event model, screen-space clustering and zoom scheduling."
---

> This chapter breaks down the site's taxonomy and chronicle data layer: composite branch injection and entry aggregation in the classification tree, record normalization and facet derivation for the database portal, the two filter-state protocols (query string and hash), song catalog aggregation and homepage sampling, and the time geometry, screen-space clustering and zoom scheduling of the chronicle timeline. For the registry source, see `/en/docs/repowiki/content-model-and-registry/`.

## Classification tree model and build chain

### Static sources and rule stitching

| Path | Responsibility |
|---|---|
| `src/data/classification-map.json` | The approved tree `tree` and `articles`; nodes carry `id`, trilingual `labels`, `code`, `category`, `ids`, `overviewIds`, `children`, `releaseType`, `eventTypes` |
| `src/data/navigation-categories.json` | Navigation category `id`, `path`, trilingual `labels`, entity `types`, optional `roles`, `discover` |
| `src/lib/classificationRules.mjs` | Flattens the approved tree at load time and computes `featured` for each navigation category; exports `navigationCategories`, `inNavigationCategory`, `primaryNavigationCategory`, `memberNavigationGroup`, `classificationNodeIds` |
| `src/lib/entityNavigation.mjs` | `categoryLabel(category, locale)` returns the language label; `categoryEntities(registry, category, locale)` filters and then sorts by featured index, `presentation.sortOrder` and name |
| `src/lib/classificationTree.mjs` | Exports `classificationTree`, `classificationArticles`, `classificationLabel`, `flattenClassification`, `buildClassificationTree`, `classificationEntries`, `classificationCopy` |

`featured` takes the `ids` of the approved-tree node whose `category` equals the category id; when that node is missing it degrades to the flat set of the child nodes' `overviewIds`. `primaryNavigationCategory` tries, in order, `classification.primary`, membership in any `featured`, and the `groups`, `types` and `roles` matches hit by `memberNavigationGroup`; `inNavigationCategory` additionally accepts `classification.additional`. `memberNavigationGroup` looks up composites by the `groups` branch `ids` only when the entity declares no `classification.group`, its primary category is not `groups`, and it is not covered by any `featured`.

### Tree construction and entry aggregation

`buildClassificationTree(registry, locale = 'zh')` caches a "locale → tree" map in a `WeakMap` keyed by the registry reference and returns immediately on a hit. On a miss it `structuredClone`s the approved tree, locates the node with `category === 'groups'`, and walks the `unit` entities of `registry.list(locale)`: if the branch's `overviewIds` already contains that unit it reuses the branch, otherwise it appends a node (`id` is `group-` plus the unit id, the trilingual `labels` take `name`/`title`/`id`, `overviewIds` contains only that unit and `ids` is empty); it then writes `branch.groupEntity`, merges the deduplicated ids of every entity whose `relations` contain `member-of` targeting that unit into `branch.ids`, and finally writes the language cache; a new registry reference creates a new cache, so callers must reuse the same instance.

`classificationEntries(registry, node, locale)` uses the cache key `locale + ':' + node.id + ':' + JSON.stringify(node.ids || [])`, aggregating in this order: merge `overviewIds` and `ids` and recurse into child node entries; when the node has a `category`, take from `categoryEntities` those entities whose `category.discover` is true and whose `classification.primary` equals the node category or whose `classification.additional` contains the node id; when it has `releaseType`, take `work-release` entities whose `releaseType` matches; when it has `eventTypes`, take `live-event` entities whose `eventType` hits; then scan `registry.list(locale)` in full for entities whose `classification.additional` contains the node id; finally `resolveEntity(id, locale)` per id and drop `null`.

### Directory components

`ClassificationDirectory.astro` renders root category buttons (`data-root-choice`) and panels (`data-root-panel`), with counts taken from `classificationEntries(...).length`; the script writes the selected value into `?section=` and restores deep links along the parent panel chain (falling back to `initial`, default `people`). `ClassificationBranch.astro` recurses with `Astro.self`, distinguishing `own` from `entries`; a leaf outputs 8 entries first and puts the rest into `template[data-directory-overflow]` for `ExpandControl` to expand. `ClassificationRecord.astro` builds its cover with `thumbnailUrl(presentation.image, 960)`, falling back to a first-character monogram plus a status badge when the image is missing.

## Database portal routes and record assembly

### Routes and assembly

`src/pages/[locale]/database/index.astro` generates static paths from `entityLocales` (the five languages) and passes only `locale` to `src/components/DatabaseCatalog.astro`; `database/[...path].astro` produces both entity detail pages (excluding `editorial-article`) and the `path` category pages of `navigationCategories`; `database/music/index.astro` generates two link cards pointing at `music/songs` and `music/albums` from `supportedLocales`.

`DatabaseCatalog.astro` server-side flow: list entities and drop `editorial-article`; build `peopleById` from the four artist entity types and `projectsById` from `project` entities (values are `entry.data`); `relatedProjectIds` takes the edges of `registry.getRelations(id)` (outgoing and reverse incoming edges merged) whose target hits `projectsById`; call `toDatabaseRecord` and drop `null`; merge type labels, collection copy and genre labels into `searchText` and fold once more; treat remote `placehold.co` images as missing, look up `DATABASE_ARTWORK_FALLBACKS[record.id]` instead and use `imageAttributes` to produce 192/480/960 attributes; sort by collection order `people`/`music`/`projects`/`lives`/`organizations`/`lore`/`isotopes`, then by `presentation.sortOrder` (default 999) and title locale comparison; render only the first 24 records on the first screen; finally serialize `{ records, facets, copy }`, escape angle brackets and inject it as an inline `application/json` script (`data-database-record-data`).

```text
registry.list(locale) -> toDatabaseRecord -> collectDatabaseFacets -> inline payload -> databaseBrowse.js reads readDatabaseQuery -> filterDatabaseRecords -> batched rendering and query string write-back
```

### toDatabaseRecord normalization contract

`toDatabaseRecord(entity, locale = 'zh', { peopleById, projectsById, relatedProjectIds = [] })` accepts both `entity.data` and an already-unwrapped object; it returns `null` when `collectionsByType` finds no collection or `entity.url` is empty.

| Output field | Source and rule |
|---|---|
| `id` / `title` / `summary` | `data.id`; the title takes `name` or `title` and falls back to `id`; the summary takes `summary`, `description`, `profileTagline` |
| `image` / `url` / `type` / `collection` | `presentation.image`; `entity.url` is trimmed and used as is, client-side concatenation is not allowed; `entityType` mapped through `collectionsByType` |
| `artistIds` | Self (when of the four artist types), `primaryArtist`, `performers[].entity`, `headliners`, `guestPerformers`, `credits[].entity`, deduplicated then filtered by `peopleById`, with self exempt when it is an artist type |
| `projectIds` | Self (`project`), `belongToUniverse`, `relations[].target`, `relatedProjectIds`, deduplicated then keeping only targets in `projectsById` whose type is `project` |
| `artistNames` / `projectNames` | Look up each id and take `name` or `title`, falling back to the id when not found and to the title for self |
| `genres` / `year` / `searchText` | `data.genres` deduplicated; `recordYear(data)`; the fields below are joined with spaces and folded with `foldCjkSearchText` |

Collection mapping: `person`, `virtual-avatar`, `unit` map to `people`; `software-voice` maps to `isotopes`; `work-track`, `work-release` map to `music`; `project` maps to `projects`; `live-event` maps to `lives`; `organization` maps to `organizations`; `lore-concept` maps to `lore`; `editorial-article` is absent from the table and is therefore excluded naturally. `DATABASE_COLLECTIONS` is the corresponding frozen whitelist.

`recordYear` takes `releaseDate`, `dateRange.start`, `lifecycle.startedAt` in order, and when none is parseable takes the earliest year among `voiceEngines[].releaseDate`; `dateYear` only accepts a four-digit year prefix with optional month and day. `searchText` covers id, title and romanized title, summary, aliases, tags, entity type, collection, year, candidate artist ids with names and aliases, project names with ids and titles, genres and `credits[].name`; `foldCjkSearchText` first applies NFKC and lowercasing, then unifies Japanese variants and traditional characters into simplified, and finally converts katakana to hiragana; for the retrieval side see `/en/docs/repowiki/search-and-index-shards/`.

### Facets and client-side pagination

All options of `collectDatabaseFacets(records)` come from the actual records: `types` intersects with `entityTypes` from `src/lib/entityContract.mjs` while keeping the contract order; `artists` and `projects` are unique id-to-label maps (when an id and a resolved name coexist, the name wins), sorted by label then id; `years` lists non-empty years in descending order and `hasUnknownYear` indicates that records without a year exist; `genres` is deduplicated and sorted lexicographically; `collections` intersects with `DATABASE_COLLECTIONS` while keeping its order.

`initDatabaseBrowse(scope = document)` in `src/scripts/databaseBrowse.js` is idempotent through `data-database-ready`, reruns on `astro:page-load`, and works in batches of 24. The initial state comes from `readDatabaseQuery(location.search, facets)`; when the collection and type combination does not exist the type is cleared; controls write form values back, toggle the chip's `data-active`, the collection link's `aria-current`, the root node's `data-view` and the count copy, and disable types that do not exist under the current collection; every change re-renders the whole table and writes the URL back when needed; "More" only appends a new batch and moves focus to the first new record; the form `reset` has its default prevented, then resets the state while keeping `view`; `popstate` triggers a restore, and when the query string contains `section` and hits a classification tree button it expands and scrolls into view; image load failures are patched exactly once, switching to `DATABASE_PLACEHOLDER_IMAGE`.

## Filter state: two protocols, query string and hash

The database portal writes its state into the query string while the song catalog writes its state into the URL hash; the two semantics differ and must not be mixed.

### Database query string protocol

The controlled keys of `src/lib/databaseBrowse.mjs` are `type`, `artist`, `year`, `genre`, `project`, `collection`, and the default state has `q` and every filter key as empty strings with `view` set to `grid`. `readDatabaseQuery(search, facets)` first takes `q`; when `facets` is passed it builds a whitelist (appending `unknown` to the years when `hasUnknownYear` is true), and only values that hit the whitelist are written into the state, while `view` only accepts `list`; `writeDatabaseQuery(state, search)` reuses the existing `URLSearchParams`, setting `q` and each filter key when present and deleting it otherwise, writing `view` only when it is `list`, and preserving all other parameters (such as `section`, `from`) as is, returning the `URLSearchParams`; during matching the query string is folded once and split into tokens on spaces.

The matching semantics are independent and cumulative: every token must appear in `searchText`; `type` and `collection` require equality; `artist` and `project` require the id to be in the corresponding array; `genre` requires membership in `genres`; `year` set to `unknown` only matches records without a year, other non-empty values require equality, and an empty value means any year.

### Song hash protocol

The state keys of `src/lib/catalogFilter.mjs` are `q`, `cat`, `year`, `album`, `sort`.

| Export | Description |
|---|---|
| `SORT_MODES`, `YEAR_ALL`, `YEAR_UNKNOWN`, `ALBUM_ALL` | The sort whitelist `default`/`date-desc`/`date-asc`/`title-asc` (illegal values fall back to `default`); the constants `all`, `unknown`, `all` |
| `extractYearFromDate` / `collectFilterYears` | The former only accepts strings and takes the first four digits; the latter returns descending years and `hasUnknown` |
| `collectUniqueFilterValues` | Takes string fields, trims, deduplicates and sorts lexicographically; shared by `collectFilterAlbums` and `collectFilterTypes` |
| `normalizeCategorySelection(categories, selected)` | Returns an empty `Set` when `categories` is not an array or is empty; an empty `selected` means select all; an array keeps only slugs inside the whitelist |
| `matchesSongFilter(song, state)` | In order: query hits `searchText`, `hideAll` rejects outright, non-empty category set check, year (`all` skips, `unknown` requires no year, a concrete value must be equal), album exact match |
| `createSongComparator(mode, locale)` | For ascending and descending date sorts the side without a date always comes last, and when both are missing or equal it falls back to ascending `defaultIndex`; `title-asc` uses `localeCompare` and then the same fallback; a non-numeric `defaultIndex` is parsed as positive infinity to avoid `NaN` |
| `encodeFilterHash(state)` | `q` is written only when non-empty after trimming; `cat` is comma-joined and an empty array is written as `none`; `year` and `album` skip `all`; `sort` must not be `default`; everything empty returns an empty string |
| `decodeFilterHash(hash, options)` | After stripping the leading `#`, `parseHashParams` falls back to empty hash params through try/catch; `cat=none` decodes to an empty array, and comma items are filtered and deduplicated against `options.categories`; `year=unknown` only takes effect when `options.hasUnknown` is true, otherwise years follow `options.years`; `album` follows `options.albums` |
| `buildSongFilterState(input)` | Outputs `q`, `query` (folded through `queryFold`), `categories`, `selectedCategories`, `year`, `album`, `isAllCategories`, `hideAll`; when everything is selected `categories` is an empty `Set` (no constraint) while `selectedCategories` keeps all slugs, and an explicit empty selection with selectable categories available makes `hideAll` true |

### SongCatalogFilter runtime flow

`src/components/SongCatalogFilter.astro` serializes the total, the count template, the empty-result and clear copy, the category slugs, the years, `hasUnknownYear`, the albums and three constants into `data-filter-config`, and only shows the panel after initialization. At runtime it scans `[data-song-row]` for `searchText`, `title`, `category`, `releaseDate`, `year`, `album`, `defaultIndex` and the owning `.catalog-category`, and restores state with `decodeFilterHash`; when rendering it first calls `buildSongFilterState` (`queryFold` receives `foldCjkSearchText`), toggles `hidden` and `data-filtered-out` row by row, reorders the DOM per section and hides zero-hit sections, and finally writes the hash back (normalizing `cat` to `null` when the number of selected categories equals the total); keyword input is debounced by 150ms. This component and `src/lib/musicCatalog.mjs` currently have no page imports.

## Song catalog and homepage playlist

### Track categories and aggregation

`songCategoryDefinitions` in `src/lib/musicCatalog.mjs` defines six categories: `originals` (10), `covers` (20), `genealogy` (30), `suites` (40), `collaborations` (50), `projects` (60), each with `order`, a trilingual `label` and an English `subtitle`; `categoryAliases` normalizes `original`, `cover`, `genealogy_songs`, `genealogy-songs`, `suite`, `collaboration`, `project`, `project-songs` to the canonical keys.

| Function | Behavior |
|---|---|
| `canonicalCategorySlug` / `humanizeCategorySlug` | The former returns the input unchanged when the alias table misses; the latter splits on `-` and `_`, capitalizes each part and joins with spaces |
| `parseSongCatalogPath(entryId, artistId)` | Strips the trailing locale segment to get `songPath`; first takes the second segment of `artist/category/song`, then strips the `artistId-` prefix from `artist-category/song`, then takes the last directory segment, falling back to `uncategorized`; returns `artistSlug`, the normalized `categorySlug`, `songSlug` (default `unknown`) and `songPath` |
| `getSongCategoryMeta(categorySlug, locale, entryData)` | `title` falls back through the definition `label`, the entry `categoryTitle` and the humanized slug; `subtitle` takes the definition value, the entry `categorySubtitle` and the uppercased slug; `order` takes the entry `categoryOrder`, the definition `order` and positive infinity |
| `assertUniqueSongDocuments(entries)` | Throws when the same `data.code` appears at two different paths, advising that one document be kept and the other authors be written into `artistIds` |
| `toArtistSlug` / `toArtistAnchor` / `getSongArtistIds` / `findArtistEntry` | The slug goes through NFKC, lowercasing, non-alphanumeric collapsing into `-` and trimming, with an empty result becoming `unknown`; the anchor adds the `artist-` prefix; the author id prefers `artistIds`, otherwise `artistId` or `toArtistSlug(artist)`; the author entry matches on `translationKey` or the last path segment |
| `groupSongsByCategory` / `groupMusicByArtist` | The former takes the minimum `order` inside a group, sorts the outer level by `order` and title locale comparison, and sorts within a group by `itemOrder` (empty values treated as positive infinity), `releaseDate` and title; the latter groups by author slug (`artist`/`slug`/`id`/`artistEntry`/`artistPath`/`cover`/`romanizedName`/`theme`/`order`/`itemOrder`) and sorts by `order`, `itemOrder` and `artist` (with `numeric`) |
| `buildArtistSongCatalog` / `buildArtistAlbumCatalog` | The former validates duplicate codes first and then attaches `categories`; the latter groups by the first segment of the album path, sorts within a group by `categoryOrder`, `itemOrder`, `releaseDate` descending and title, and falls back to the first album with an image in the group when the cover is missing |

### Homepage playlist and random sampling

| Path | Entry | Description |
|---|---|---|
| Server-side first screen | `src/pages/[locale]/index.astro` calls `buildEntityMusicCatalog(registry, locale)` (`src/lib/entityViews.mjs`) | Filters the registry by `work-track` and `work-release`; the subtitle joins related artist names with ` / `, the image takes `presentation.image` or the first related artist cover, the first info line takes the duration or release date, and the second line only shows the release date when a duration exists |
| Client-side refresh | `src/pages/[locale]/home-catalog.json.ts` (prerendered) | The same build result rewritten by `thumbnailCatalog(catalog, 48)`: adds a 960-wide background image plus `image`, `imageSrcset` and `imageSizes`; falls back to the default language when the locale is illegal; carries `max-age=300, s-maxage=3600` cache headers |

`buildHomeMusicCatalog(songEntries, albumEntries, artistEntries, locale)` in `src/lib/homeMusicCatalog.mjs` is an alternative implementation based on content collections (`buildArtistCoverMap` only keeps author entries that have an image), and is currently referenced only by `tests/home-music-randomization.test.mjs`.

`sampleRandom(items, count, random = Math.random)` is the without-replacement sampler shared by both sides: the sample size is clamped between 0 and the array length, the pool array is copied before a partial Fisher-Yates shuffle and the prefix slice is returned. `src/scripts/homeMusicRandomizer.js` caches the fetch Promise keyed by URL (`Accept: application/json`, throwing on non-2xx), requires the list to have `data-home-music-url`, `data-home-music-kind` and a sibling template, samples 5 entries from `catalog[kind]`, and keeps the server-rendered skeleton rows on an empty array or an exception; `initializeHomeMusicRandomizer()` attaches `DOMContentLoaded` while the document is loading, runs immediately otherwise, and reruns in the `persisted` case of `pageshow`.

## catalog-index.json and adjacent prerendered data endpoints

`src/pages/[locale]/catalog-index.json.ts` outputs the complete entities and relations rather than a slim catalog index: `version` is fixed at 2, `locale` is the route parameter, `entities` expands each entity's data and appends `path` (that is, `entry.url`), and `relations` is the flat merge of `registry.getOutgoingRelations` called per entity. Static paths come from `entityLocales` (the five languages), and the response headers only set the JSON content type, with no cache headers.

`src/lib/catalogIndex.mjs` is another localized slim index: `toSongIndexRecord`, `toAlbumIndexRecord` and `toArtistIndexRecord` produce records whose `collection` is `songs`/`albums`/`artists`, sharing `key` (`translationKey` or the content path), `path` (`/{locale}/{collection}/{contentPath}`) and `contentPath`, with empty strings downgraded to `null` and each record then carrying its own fields; however it has no route or page import and is covered only by `tests/catalogIndex.test.mjs`, while `buildCatalogIndex` throws when `locale` is missing.

Adjacent endpoints: `home-catalog.json.ts` (homepage playlist), `labs-catalog.json.ts` (the labs node catalog produced by `buildEntityLabsCatalog`, with images rewritten to 192-wide thumbnails), `editor-catalog.json.ts` (editor metadata candidates, containing `kind`/`id`/`entityType`/`typeLabel`/`title`/`summary`/`image`/`romanized`/`aliases`/`path`/`sourceLocale`/`url`, with `url` being `null` for legacy entries), `chronicle/catalog.json.ts` (`schemaVersion: 1`, containing `id`/`date`/`text`/`publicationVersion`/`tracks`/`eventTypes`/`importance`/`year`/`editable`), `chronicle/manifest.json.ts` (a map from event id to version number carrying `publicationVersion`, used for submission conflict detection). They all share the same registry or chronicle snapshot, and prerendering means a content change requires a full rebuild; for the edge function conventions see `/en/docs/repowiki/edge-functions-and-apis/`.

## Chronicle data model and timeline

### Data sources and event fields

`src/data/chronicle` stores event files by year (currently 2018 to 2026), `src/data/taxonomy/eras.yml` defines four eras (the last one ends on `2099-12-31`), `src/data/taxonomy/tracks.yml` defines four narrative tracks (`music-live`, `project-verse`, `isotope-synth`, `organization-biz`) with the page appending `site-updates` as a fifth, and `src/data/taxonomy/event-types.yml` defines eight event types. Event fields: `id` is globally unique and serves as the URL hash and filter key (the `site-` prefix is reserved for announcement-derived events); `date.start` is required (`YYYY-MM-DD`), `date.end` is optional and `date.precision` describes the precision; `text.zh.title` and `text.zh.summary` can be extended to other languages; `tracks` and `eventTypes` are tag arrays; `importance` is `regular` or `milestone` (the latter is marked on the timeline); `related`, `articles` and `sources` hold entity ids, article ids and source entries; there are also `importedCategory`, `eraOverride` (forces an era) and `publicationVersion` (submission conflict detection).

`loadFeatureData()` in `src/lib/featureData.mjs` recursively scans the chronicle directory's YAML, flattens `events` and fills in the era assignment, then sorts by start date and secondarily by id; a missing gallery directory is skipped silently, production caches the whole result, and it returns `events`, `gallery`, `eras` and `footprints`, which looks events up by entity id. On top of that, `src/pages/[locale]/chronicle/index.astro` turns non-draft announcements into `site-`-prefixed site events (dates replace dots with hyphens, the track is fixed to `site-updates`, the importance is `standard` and the link points at the announcement anchor), adds the original language, the pending-translation flag and related links to chronicle events, and finally serializes the events, eras, tracks, copy and locale into `data-timeline-data` (escaping angle brackets).

### Geometry, clustering and zoom scheduling

| Export | Behavior |
|---|---|
| `DAY` | The number of milliseconds in a day |
| `dateBounds(value)` | Splits year, month and day on hyphens, defaulting a missing day to the 1st of that month and a missing month to January 1st of that year; returns a half-open interval whose end covers the whole month or year when the precision is insufficient |
| `eventBounds(event)` | The start takes the start of the start-date interval, the end takes the end of the end-date interval (defaulting to the start date) |
| `eventEra(event, eras)` | `eraOverride` wins, otherwise the first era whose interval contains the event start |
| `timelineBounds(events, eras)` | The start takes the smaller of the earliest event and the first era start, the end takes the larger of the latest event end and "start plus one day", then both are aligned to whole years |
| `clusterEvents(events, start, end, width, cell = 148)` | Maps event starts to pixel coordinates and bins them by `cell`, merging same-bin events into one cluster and returning a cluster list with `x` and the event array |

Clustering happens only in screen space and never modifies the factual time or duration. `createChronicleZoomScheduler` takes `render`, `commit` and injectable frame and timer functions plus a delay (default 300 milliseconds), and returns `schedule`, `finish`, `cancel` and `hasPending`: `schedule(anchor)` records the anchor, requests an animation frame when no frame is pending and resets the timer so the commit happens after the delay; `finish()` clears the timer and commits immediately; `cancel()` cleans up the timer and the pending frame.

### Rendering and interaction control

Key points of `initTimeline()` in `src/lib/chronicleTimeline.ts`:

1. Parse `[data-timeline-data]` and use `timelineBounds` for the global interval, caching the viewport `[data-time-scroll]`, the canvas `[data-time-canvas]`, the slider `[data-time-zoom]`, the form and the ruler `[data-ruler]`; the maximum zoom is 160x, and the slider value is converted through an exponential mapping and clamped back to 1 to 160.
2. `draw()` sets the canvas width to the viewport width (at least 1) times the zoom factor, and the tick step takes 1, 3 or 12 months depending on the pixel density per month; it computes visible events per `[data-lane]`, and the `site-updates` track does not cluster when the factor is at least 16. Each cluster renders as a button: `kind` is `cluster`, `uncertain` (precision other than `day`), `period` (has an end date) or `point`, `data-event-ids` holds space-separated ids and a marker is set when a `milestone` is present; the span block width takes the larger of the span and 32, and a compact marker is set when it is below 72; rows are assigned from a row-end array (each row offset by 12 plus the row index times 68), the lane height takes the larger of 104 and "24 plus the row count times 68", and a disabled track is 36.
3. `preview` temporarily replaces the detail on hover or focus while keeping the original node; `select` rebuilds the detail (time, era and track labels, title, pending-translation hint, summary, links, source disclosure block, previous and next entries, revision link) and fills the event list in batches of 12; `apply` reads the form filters (track checkboxes and scope together determine visibility, the keyword does a lowercase containment match against title and summary, plus related entity, event type, and start-date prefix matching for the year), sorts by event start and id, updates the count and the empty result, and fits to the whole year when a year is specified; the list view filters and sorts by the current era, reverses when the order is descending, shows 12 entries at a time and provides "More" and "Collapse".
4. The zoom slider's `input` computes the anchor and hands it to the scheduler, while `change`, `pointerup` and `pagehide` trigger the commit, and the commit action deletes `era` from the URL; pointer interactions cover ruler dragging to position the playhead, grip dragging with auto-panning near the viewport edge, dragging on blank viewport space to pan, two-finger pinch zoom, overview bar `[data-window-marker]` dragging and keyboard stepping; `popstate` and `hashchange` trigger `restore()`, and `ResizeObserver` redraws and restores the scroll position when the width changes.

The query string carries `q`, `entity`, `type`, `year`, `tracks`, `view`, `order`, `era` and `scope`, the hash carries the selected event id, and all of them are written through `history.replaceState`; the site scope only shows the `site-updates` track and fits the view to the site event interval extended by 14 days on each side. `src/lib/chronicleSourceRows.mjs` exports only `removeChronicleSourceRow(form, row)`: when only one source row is left it keeps the row but clears its input values, otherwise it removes the row.

```text
YAML events and eras -> loadFeatureData fills in eras and sorts -> index.astro injects data-timeline-data -> initTimeline calls timelineBounds and clusterEvents -> draw paints ticks and lanes -> zoomScheduler merges rendering and URL commit
```

## Module responsibility reference

| Module / path | Core responsibility | Key exports or dependencies |
|---|---|---|
| `classification-map.json`, `navigation-categories.json` | Approved classification tree, article mapping and navigation category definitions | See "Static sources and rule stitching" for the node and category field definitions |
| `classificationRules.mjs`, `entityNavigation.mjs` | Stitching the approved tree with navigation categories, deciding membership, and getting labels and category entities | `inNavigationCategory`, `primaryNavigationCategory`, `memberNavigationGroup`, `categoryLabel`, `categoryEntities` |
| `classificationTree.mjs`, `Classification*.astro` | Tree construction, composite branch injection, entry aggregation and directory rendering | `buildClassificationTree`, `classificationEntries`, `classificationCopy`; depends on `entityRegistry.mjs`, `imageAssets.mjs` |
| `databaseBrowse.mjs` | Record normalization, facet derivation, filtering and query string read/write | `DATABASE_COLLECTIONS`, `toDatabaseRecord`, `collectDatabaseFacets`, `readDatabaseQuery`, `writeDatabaseQuery` |
| `DatabaseCatalog.astro`, `scripts/databaseBrowse.js` | Portal assembly and inline payload; client-side filtering, pagination, URL sync and image fallback | Depends on `entityRegistry.mjs`, `databaseArtwork.mjs`; 24 records per batch |
| `catalogFilter.mjs`, `SongCatalogFilter.astro` | Song filter state, comparator, hash encode/decode and the filter panel | `buildSongFilterState`, `matchesSongFilter`, `createSongComparator`, `encodeFilterHash`, `decodeFilterHash`; the component has no page reference |
| `musicCatalog.mjs` | Category metadata, path parsing, duplicate code validation and aggregation | `parseSongCatalogPath`, `getSongCategoryMeta`, `groupSongsByCategory`, `groupMusicByArtist`; referenced only by tests |
| `homeMusicCatalog.mjs`, `entityViews.mjs`, `homeMusicRandomizer.js` | Collection-based and registry-based music card construction, homepage playlist client-side replacement | `buildHomeMusicCatalog`, `buildEntityMusicCatalog`, `sampleRandom` |
| `[locale]/catalog-index.json.ts`, `catalogIndex.mjs` | Prerendered index of entities and outgoing relations; slim song, album and artist indexes | Outputs `version`/`locale`/`entities`/`relations`; `buildCatalogIndex`, `summarizeCatalogIndex` referenced only by tests |
| `src/data/chronicle`, `src/data/taxonomy`, `featureData.mjs` | Event, era, track and event-type data plus their merging, era completion and caching | `loadFeatureData`, `loadTaxonomy`; returns `events`/`gallery`/`eras`/`footprints` |
| `chronicleTimeline.mjs`, `chronicleZoomScheduler.mjs` | Time geometry, era assignment, screen-space clustering and zoom commit merging | `dateBounds`, `eventBounds`, `eventEra`, `timelineBounds`, `clusterEvents`, `createChronicleZoomScheduler` |
| `chronicleTimeline.ts`, `chronicleSourceRows.mjs`, `[locale]/chronicle/index.astro` | Timeline rendering, filtering, zoom, list view and URL sync; source row removal fallback; data injection | `initTimeline`, `removeChronicleSourceRow`, `data-timeline-data` |

## Troubleshooting

| Symptom | Possible cause | How to locate |
|---|---|---|
| An entity is in the registry but does not appear in the portal | Its type is not declared in the collection mapping, or it is an `editorial-article` | Check `entityType` against the mapping table and confirm `entity.url` is not empty |
| An artist or project shows as an id | The lookup table lacks the target, or the relation target is not a `project` | Add the entity, or explicitly declare the relation, universe membership and related project |
| A shared link loses parameters such as `section` | Business code replaced `location.search` directly | It must be written back through `writeDatabaseQuery` |
| Song filter state appears to be lost | The state lives in the hash while the backend caches by the hash-less URL | Check `cat`, `year`, `album` and `sort` in the hash fragment |
| The list is empty after deselecting all categories | An explicit empty selection triggers `hideAll` | Distinguish an empty value (select all) from an empty array (explicit empty set) |
| Timeline events overlap heavily | The zoom is too low, the precision is a period or uncertain, or the bin width was changed | Raise the zoom; the site updates track only draws event by event at a factor of at least 16 |
| A newly added event has no effect | The file did not reach the chronicle directory, the date format is wrong, or the id is duplicated | Use `YYYY-MM-DD` for the start date, keep the id globally unique, and check the injected data node after rebuilding |
