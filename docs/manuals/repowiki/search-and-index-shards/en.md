---
book: repowiki
chapter: search-and-index-shards
locale: en
order: 5
title: "Search index and sharded retrieval"
summary: "Dissects the site's retrieval stack: at build time the prerendered JSON APIs, the Pagefind shard index and a lightweight identity index produce the search assets; at runtime a single entry point orchestrates three recall layers—identity index, Pagefind full text and Fuse typo tolerance—and merges and deduplicates their results."
---

> This chapter breaks down the site's retrieval pipeline: at build time the prerendered JSON APIs, the Pagefind shard index and the lightweight identity index jointly produce the search assets; at runtime `src/lib/pagefindSearch.mjs` orchestrates the three recall layers "in-memory identity index + Pagefind full text + Fuse typo tolerance", merging and deduplicating by id and URL before handing the results to the dialog for rendering.

## Dual-engine architecture and responsibility boundaries

Site search is the sum of three stacked layers:

| Layer | Carrier | Coverage | Trigger condition | Cost |
|---|---|---|---|---|
| Identity index (primary path) | `/pagefind/{locale}/identity-index.json`, resident in memory | Exact, prefix, multi-token containment, substring, typo tolerance | Default path in production builds | Pure in-memory matching after a single fetch |
| Pagefind full text | Shards and WASM under `dist/pagefind/{locale}/` | Titles, aliases, section headings, descriptions and body text | Runs in parallel with the identity index | Shards and fragments downloaded on demand |
| Fuse.js tolerance | Dynamically imported `fuse.js/basic` | Typos and approximate spellings | Zero identity-index hits and the length threshold is met | Loaded only when first needed |

There are three boundaries:

1. The identity index owns exact recall; production builds pass `omitIdentityFilter: true` to `pagefindRecord` and no longer write identity filters. The reasoning given in the source comments is to avoid downloading roughly 2172 filter keys (about 315 KB) on every keystroke, along with the 100-shard download for CJK.
2. Pagefind is responsible only for body-text semantic recall. Queries always pass the normalized query string explicitly, and the production path never calls `engine.search(null)`, so as not to trigger a full-shard download and let the WASM memory be polluted by thousands of single-character noise entries.
3. Fuse is a fallback only: it fuzzy-matches the identity keys only when neither of the first two layers returns a hit.

The unified entry point is `searchPagefind(engine, query, kinds, locale, options)` in `src/lib/pagefindSearch.mjs`; on the UI side, `src/scripts/siteSearch.js` first folds the query with `foldCjkSearchText` and then calls it.

```text
siteSearch.js folds the query -> searchPagefind -> searchIdentityIndex and engine.search in parallel -> CJK prefix protection -> mergeIdentityAndPagefindResults -> paginated rendering
```

## Build-time index generation pipeline

All search assets are generated in a single pass during the `astro:build:done` phase:

1. The prerendered routes `search-index.json.ts` and `search-body.json.ts` produce the metadata entries and the sanitized body map for each locale.
2. `generatePagefind(directory)` in `scripts/pagefind-integration.mjs` reads both JSON files for the five languages (`zh`, `zh-tw`, `zh-hk`, `ja`, `en`) in parallel.
3. Aggregating cross-language names: keyed by `entry.id`, it accumulates each language's `title` and `identityAliases` into `crossLocaleNamesByEntity`.
4. Building the index per language: `createIndex({ forceLanguage, writePlayground: false, includeCharacters: '.' })` (`zh*` resolves to `zh`), calling `addHTMLFile(pagefindRecord(...))` in batches of 32 and checking `result.errors` for every record.
5. Writing to disk and slimming down: after `writeFiles` to `dist/pagefind/{locale}`, it deletes 8 unused bundled files (the js/css of three UI packages plus `pagefind-highlight.js` and `pagefind-worker.js`), writes `identity-index.json`, then calls `deleteIndex()`; once everything is finished it calls `close()` in `finally`.
6. `scripts/pack-pagefind-fragments.mjs` packs the fragment directory into base64 JSON and deletes the source directory.

`scripts/search-index-integration.mjs` is a separate pipeline (plugin name `wiki-search-index`): `astro:config:done` resolves the origin, and `astro:build:done` reads every `.html` under `dist` with 16-way concurrency, extracting canonical and indexability information and writing out the sitemap slices.

```text
Prerender search-index.json and search-body.json -> generatePagefind builds the index per language -> write identity-index.json -> packPagefindFragments packs the shards
```

### Weights and metadata in pagefindRecord

`pagefindRecord(entry, body, options)` converts a record into an HTML document that Pagefind can recognize, with tiered weights:

| Fragment | Weight | Content |
|---|---|---|
| Title layer (h1) | `data-pagefind-weight="7"` | The original title, with the folded title appended when needed |
| Alias layer | `data-pagefind-weight="5"` | Deduplicated aliases, with folded aliases and compact aliases appended |
| Section-heading layer | `data-pagefind-weight="3"` | Deduplicated headings, with `headingKey` appended |
| Body layer | default | The description (with `descriptionKey` appended) and the sanitized body text |
| Path token layer | `data-pagefind-weight="0.5"` | `path` or `url` with non-alphanumeric characters stripped |

It also writes five kinds of `data-pagefind-meta` fields—`title`, `id`, `kind` (which doubles as the `kind` filter), `description` and `subtitle`—plus the `identityPriority` sort field (1 for the artist group, 0 otherwise). The identity filter fragment is appended only when `options.omitIdentityFilter` is falsy; candidate values come from the `identityAliases` of the title and artist groups, and each candidate is written in both folded and compact form.

### CJK folding and cross-language aliases

`foldCjkSearchText(value)` in `src/lib/cjkSearch.mjs` is shared by build time and runtime. The pipeline is NFKC → lowercasing → Japanese new-glyph and variant-character mapping (a built-in deterministic character-pair table) → OpenCC traditional-to-simplified (`opencc-js/t2cn`) → katakana to hiragana → whitespace collapsing; `foldCjkChar` provides a single-character version used for highlight mapping. The source comments note that this implementation cuts the client bundle from 1.15 MiB with `opencc-js/full` down to 103 KB, and avoids the character corruption caused by mistakenly running Japanese conversion over Chinese text.

The folded result is appended to the Pagefind record only when it differs from the original, so that excerpts are not polluted. Cross-language aliases are injected through `crossLocaleNamesByEntity`: the title and identity aliases of the same entity in any language are merged into the current language record's `aliases` and `identityAliases`, so a Japanese or English title can be found from a site in any language.

### Identity index wire format

`buildIdentityIndexPayload(entries, locale, crossLocaleNamesByEntity)` produces a compact array format. The file header is `version: 1`, `schema: kamitsubaki-wiki-identity-index`, `locale`, `total` and `items`, and each row has nine columns:

| Index | Field | Description |
|---|---|---|
| 0 | `id` | Entry id (`entity:{entityId}` or `log:{entryId}`) |
| 1 | `url` | In-site path |
| 2 | `title` | Display title |
| 3 | `kind` | Entity type or `log` |
| 4 | `priority` | Priority weight |
| 5 | `subtitle` | Subtitle, truncated to 100 characters |
| 6 | `description` | Description, truncated to 220 characters |
| 7 | `identityKeys` | Folded identity key set, at most 24 entries |
| 8 | `aliasBag` | Search bag concatenating the folded aliases and the subtitle, truncated to 520 characters |

`priority` is determined by kind: 2 for `person`, `virtual-avatar`, `artist`, `unit` and `isotope`; 1 for `project`, `organization`, `work-release` and `live`; 0 for everything else. Entries missing a title or a URL are skipped.

## Runtime retrieval orchestration, merging and deduplication

`searchPagefind` first converts `kinds` into a `{ kind: { any: kinds } }` filter, and returns an empty array immediately for an empty query. The branches are as follows:

| Condition | Behavior |
|---|---|
| `options.identityIndex` exists, or `options.identityIndexUrl` is downloadable | Runs `searchIdentityIndex(...)` and `engine.search(normalizedQuery, { filters })` in parallel, then applies CJK prefix protection and merge deduplication |
| The identity index is unavailable (for example, a minimal Pagefind index used by standalone tests) | Runs a plain `engine.search` first, then reads `engine.filters()`; if an identity filter key exists, uses `engine.search(null, { filters: { ...filters, identity: normalizedQuery }, sort: { identityPriority: 'desc' } })` for exact filtering; if there are still no results and full text also returns nothing, falls back to `legacyFuzzyIdentities` |

`loadIdentityIndex(identityIndexUrl)` caches the fetch Promise in a module-level `Map` (same-origin credentials, returning `null` on failure); `hydrateIdentityIndex(payload)` restores the records, builds the `recordsByKey` reverse lookup table and a lazily created Fuse instance (`includeScore`, `ignoreLocation`, `threshold: 0.5`), and derives `titleKey` (the first identity key, falling back to the folded title when it is missing) and `haystack` (`titleKey` + all identity keys + the alias bag).

**CJK prefix protection**: when the identity index returns zero hits but Pagefind returns results, Latin tokens are extracted with `[a-z0-9]{4,}` and the first two are used for a second, quoted search; if either token search comes back empty, the Pagefind results are cleared, preventing the noise caused by prefix truncation degrading a long word into its first letter or first two characters.

**Merge deduplication**: `mergeIdentityAndPagefindResults(identityResults, pagefindResults, identityByUrl)` maintains `seenIds` and `seenUrls`. Identity results are deduplicated by both id and URL and placed first; Pagefind results are deduplicated by id immediately, while URL-level duplicates are decided inside the lazy `data()`—when `meta.id` is already in `seenIds` or `url` hits the URL set of the identity results, a copy marked `__duplicate: true` is returned for the UI layer to skip. The legacy path performs one id deduplication at the end.

### Five-tier scoring in the identity index

`searchIdentityIndex(index, foldedQuery, kinds = null, limit = 36)` evaluates each record in order and stops at the first hit:

| Stage | Condition | Score | tier |
|---|---|---|---|
| Exact title | `titleKey` equals the query or its compact form | 1200 + priority×90 | 3 |
| Exact identity key | Any identity key equals the query or its compact form | 1050 + priority×90 | 3 |
| Title prefix | `titleKey` starts with the query | 760 + priority×60 − min(80, titleKey length) | 2 |
| Identity key prefix | Any identity key starts with the query | 680 + priority×55 | 2 |
| Multi-token containment | The token count is greater than 1, and every token can be found in the title/identity keys or in `haystack` | 540 + titleHits×70 + priority×35 | 2 |
| Title substring | Query length ≥ 2 and `titleKey` contains the query | 460 + priority×40 − min(60, titleKey length) | 1 |
| Identity key substring | Query length ≥ 2 and any identity key contains the query | 400 + priority×30 | 1 |

The compact form is produced by `compactSearchToken`: it removes the dots between letters and at the end of a word, making `V.W.P` and `VWP` equivalent.

**Typo tolerance**: only when all of the stages above return zero hits, the query contains no spaces and the length threshold is met (at least 2 characters for pure CJK, at least 4 characters otherwise), is the identity key set searched with Fuse; the threshold tightens with length to `(character count ≥ 9 ? 2 : 1) / character count`, at most 12 entries are taken and deduplicated by id, and the final score is `300 + round((1 − score) × 120) + priority × 40`, with the tier recorded as 1.

Sorting is by score descending; on ties, by title length ascending and then lexicographically, and finally truncated to `limit`. The returned items are lightweight handles: they contain `id`, `url`, `score`, `matchTier` and `source: 'identity'`, and `data()` returns a cached object (`url`, an empty `excerpt`, and the id/title/kind/description/subtitle of `meta`), so there is no need to touch the Pagefind shards again.

## Result presentation: highlighting, snippets and pagination

`src/scripts/siteSearch.js` renders the unified result array into the dialog content:

- **Highlighting**: `findFoldedHighlightRanges(source, query, foldText, foldChar)` folds the source string character by character and records the original UTF-16 offset corresponding to each folded character, scans all deduplicated tokens sorted by length descending, maps the hit ranges back to the original slices and merges overlaps; `appendHighlightedText` inserts text nodes and mark nodes accordingly, and sets `textContent` directly when there is no hit.
- **Snippet selection**: `chooseResultSnippet` chooses between the description and the excerpt—when only one of them exists, it takes that value; when both exist, it uses the description if the tokens hit "title + description", otherwise it uses the excerpt if the tokens hit the excerpt, and falls back to the description.
- **Pagination**: `showNext` takes 12 entries each time and `await result.data()`, skips `__duplicate`, and deduplicates by normalized path via `renderedUrls` before appending; the "show more" copy includes the number already shown and the total, and is hidden once everything has been displayed.
- **Count copy**: `resultCount(copy, count)` supports `singular|plural` templates (English is `{count} result|{count} results`).
- **Path normalization**: `searchResultPath(url)` resolves `pathname + search + hash` against `https://kamitsubaki.wiki` as the base, falling back to `#` on failure.

## Keyboard shortcuts and dialog interaction

`src/lib/searchShortcut.mjs` only handles platform differences and binds no events: `isApplePlatform({ platform, userAgent })` detects the platform with `/mac|iphone|ipad|ipod/i`, `getSearchShortcut` returns `⌘K` or `Ctrl+K`, and `formatShortcut` replaces `⌘` with `Ctrl` and `⇧` with `Shift` on non-Apple platforms; `siteSearch.js` writes the value into every `data-search-shortcut` element at startup.

Key points of dialog behavior:

- Opening: a `data-search-open` trigger, `Cmd/Ctrl + K`, or a `wiki:open-search` event carrying `query`/`kind` details.
- Keyboard: while focus is in the input, `ArrowDown`/`ArrowUp` cycle through `aria-activedescendant`, `Enter` triggers a click and `Escape` closes; nothing is handled during IME composition (`isComposing`).
- Debouncing: `input` is delayed by 70 ms and `compositionend` by 50 ms; each search increments `queryGeneration`, and stale batches and stale article results are discarded.
- Category filtering: `[data-search-kind]` buttons set `activeKind` (`all` means no filtering), and the search expands it into a kind array via `searchKindGroups[activeKind]`.
- Warm-up and caching: `warmSearchEngine(locale)` prefetches the identity index, the engine and the CJK module in parallel on open; `loadEngine(locale)` caches the engine Promise in a `Map` (clearing it on failure so that it can be retried), and `loadCjkHelpers()` lazily imports the folding module, degrading to `normalizeSearchText` and single-character NFKC folding on failure.
- The close animation is 190 ms by default and 0 under `prefers-reduced-motion`; after closing, focus is restored and the scroll lock is released.

`searchKindGroups` defines the mapping from eight UI groups to kinds: artist maps to `virtual-avatar`, `software-voice`, `person`, `unit`, `artist`; song maps to `work-track`, `song`; album maps to `work-release`, `album`; live maps to `live-event`; project, lore (`lore-concept`), organization and log each map to the same-named or an approximate kind.

The static index does not cover column articles published at runtime; `searchDynamicArticles(query, locale, apiBase, signal)` fills the gap: it requests `{apiBase}/api/articles?locale={contentLocale}&q={query}&offset=0` (`zh*` resolves to `zh`), with the timeout governed by `AbortSignal.timeout(3500)` combined with the external signal, takes at most 4 entries, and maps them to `/{locale}/articles/read/{id}/` paths with `kind: 'article'`. It is triggered only when no category is selected or when `log` is selected, and rendering is non-blocking—local hits appear first and article results are appended afterwards. The base URL comes from `PUBLIC_AI_OBSERVER_API_BASE`, defaulting to `https://api.kamitsubaki.wiki`.

## Shard packing and the local development middleware

`scripts/pack-pagefind-fragments.mjs` works around the Cloudflare Pages limits on file count and single-file size: it matches fragment names against `^(?:zh|ja|en)_([a-f0-9]{7,64})\.pf_fragment` (with an end-of-line anchor) and throws if a name does not match; it uses the first two characters of the hash as the pack key and writes the raw bytes as base64 into `dist/pagefind-packs/{locale}/{hash2}.json`; a single pack exceeding 1 MiB throws a response budget error; the original fragment directory is deleted only after all replacement packs have been written, and a `{ fragments, packs }` count is returned.

`scripts/local-pagefind-plugin.mjs` registers a Vite plugin named `wiki-local-pagefind`, mounting the same middleware in `configureServer` and `configurePreviewServer`: it intercepts only paths starting with `/pagefind/` and returns 400 for paths containing a `..` segment; it prefers static files from `dist`, and on a miss decodes the base64 fragment from the corresponding pack according to the `/pagefind/{locale}/fragment/{name}` pattern, and if that also misses, hands off to the Astro default handler; Content-Type is set by suffix (`.js`, `.json`, `.wasm`, everything else `application/octet-stream`), with a uniform `Cache-Control: no-store`. Because it reads `dist` directly, local preview depends on a complete build output.

## Prerendered search API field reference

`src/pages/[locale]/search-index.json.ts` (`prerender: true`, generating static paths from `supportedLocales`) returns:

| Field | Type | Description |
|---|---|---|
| `version` | number | Fixed at 1 |
| `schema` | string | `kamitsubaki-wiki-search-index` |
| `generatedAt` | string | ISO timestamp |
| `stats` | object | `total`, `byLocale`, `byKind` |
| `entries` | array | Array of entries |

The entry body comes from `buildEntityIndex(locale)` in `src/lib/entityIndex.mjs` (WeakMap-cached keyed by the registry, memoized by `locale::origin`); the route strips `text`, `sections` and `relatedIds` to stay lightweight, then appends the entries in the `logs` collection that belong to the current locale (ids shaped like `log:{entryId}`). Each entry contains `id`, `title`, `aliases`, `identityAliases`, `path`, `url`, `entityId`, `translationKey`, `locale`, `kind`, `subtitle`, `year`, `artists`, `description`, `headings`, `image` and the folded `titleKey`, `aliasKey`, `descriptionKey` and `headingKey`; `subtitle` is built by concatenating at most two related artist names with the year, and `identityAliases` additionally collects compound-title splits, romaji and ruby readings.

`src/pages/[locale]/search-body.json.ts` returns `version`, `schema` (`kamitsubaki-wiki-search-body`), `generatedAt`, `locale` and `bodies`: entities are keyed by `entity:{entityId}` with the folded `text` as the value; logs are keyed by `log:{entryId}` with the value being "flattened metadata + body" run through `cleanIndexText(..., 1100)` and then folded. Both routes respond with the headers `Content-Type: application/json; charset=utf-8` and `Cache-Control: public, max-age=300, s-maxage=3600`.

`src/lib/searchIndex.mjs` provides the shared pure functions: `flattenIndexMetadata` (recursive flattening, ignoring `license`, `theme`, `officialLinks` and `featuredEntries`), `cleanIndexText` (stripping front matter, code fences, template syntax, HTML tags, link brackets, timestamps and table separators, capped at 7000 characters), `extractIndexSections` (at most 16 sections with 220-character excerpts), `extractIndexHeadings` (at most 24 headings), `buildIndexAliases` (aggregating names, compound-title splits, romaji, artists, catalog numbers, aliases, performers, production staff, tags, genres and SEO keywords, capped at 160 characters per entry and deduplicated in lowercase), `buildIndexDescription` (preferring the author description, otherwise falling back to the first paragraph no shorter than 24 characters), `buildIndexStats` and `slugifyHeading`; `src/lib/searchMetadata.mjs` provides `productionOrigin`, `absoluteUrl`, `buildSearchAlternates`, `buildPageStructuredData` and `serializeStructuredData`.

Index refresh is a full build-time operation: `wiki-pagefind` prints `Pagefind public records` and `Pagefind fragment packs` at `astro:build:done`, and `wiki-search-index` prints `Sitemap generated for N canonical, indexable pages.`. Prerendered output means that content edits require a complete rebuild before a new index is produced; the cache headers only affect freshness. The sitemap is split into `sitemap-N.xml` every 5000 entries, and the `sitemap.xml` index additionally lists two dynamic sitemaps; `readSearchPage` requires no `noindex`/`none`, no `refresh` redirect, an existing canonical whose origin and path match the page, and no query string or anchor. There is currently no single-file incremental write; introducing one would require adding change-hash comparison at the entity index layer and rebuilding only the affected `bodies` keys.

## Component responsibility reference

| Module / path | Core responsibility | Key inputs, outputs or dependencies |
|---|---|---|
| `scripts/pagefind-integration.mjs` | Builds the Pagefind index, trims unused assets, writes the identity index | Reads the two prerendered JSON files; depends on `pagefind`, `siteSearch.mjs`, `cjkSearch.mjs`, `searchIdentity.mjs` |
| `scripts/pack-pagefind-fragments.mjs` | Packs fragments into base64 JSON of no more than 1 MiB and deletes the source directory | Reads `dist/pagefind/{locale}/fragment`; writes `dist/pagefind-packs/{locale}/{hash2}.json` |
| `scripts/local-pagefind-plugin.mjs` | The `/pagefind/` middleware for development and preview, supporting fragment unpacking | Reads `dist` and the pack directory; responses carry `no-store` |
| `scripts/search-index-integration.mjs` | Determines indexability and generates the sitemap slices and the index | Reads `dist/**/*.html`; depends on `searchMetadata.mjs` |
| `scripts/eval-search-harness.mjs` | Recall, zero-result, shard budget (≤25) and size regressions | `pnpm eval:search`; reads `dist` |
| `src/lib/pagefindSearch.mjs` | Dual-engine orchestration, CJK prefix protection, merge deduplication, identity index caching | Exports `searchPagefind`, `loadIdentityIndex` |
| `src/lib/searchIdentity.mjs` | Identity index building, hydration and five-tier scored retrieval | Exports `buildIdentityIndexPayload`, `hydrateIdentityIndex`, `searchIdentityIndex`, `compactSearchToken` |
| `src/lib/cjkSearch.mjs` | CJK folding: NFKC, Japanese variant characters, traditional-to-simplified, katakana to hiragana | Exports `foldCjkChar`, `foldCjkSearchText`; depends on `opencc-js/t2cn` |
| `src/lib/searchIndex.mjs` | Text sanitization, alias and description extraction, heading and section extraction, statistics | Exports `flattenIndexMetadata`, `cleanIndexText`, `extractIndexSections`, `extractIndexHeadings`, `buildIndexAliases`, `buildIndexDescription`, `buildIndexStats` |
| `src/lib/searchMetadata.mjs` | Origin, absolute URLs, alternate links and structured data serialization | Exports `productionOrigin`, `absoluteUrl`, `buildSearchAlternates`, `buildPageStructuredData`, `serializeStructuredData` |
| `src/lib/searchShortcut.mjs` | Platform shortcut detection and copy formatting | Exports `isApplePlatform`, `getSearchShortcut`, `formatShortcut` |
| `src/lib/siteSearch.mjs` | Kind grouping, text normalization, result path resolution | Exports `searchKindGroups`, `normalizeSearchText`, `searchResultPath` |
| `src/lib/entityIndex.mjs` | Generates search entries from the entity registry | Exports `buildEntityIndex`; depends on `entityRegistry.mjs` |
| `[locale]/search-index.json.ts` and `search-body.json.ts` | Prerendered metadata index and body map APIs | Output `entries` and `bodies` respectively |
| `src/scripts/siteSearch.js` | Dialog control: loading, retrieval, highlighting, pagination, keyboard, dynamic articles | Depends on `pagefindSearch.mjs`, `siteSearch.mjs`, `searchShortcut.mjs`, `icons.mjs`, `loadingStatus.mjs`, `modalScroll.mjs`, `articleCopy.mjs` |
| `src/components/SiteSearch.astro` | Dialog structure, localized copy and result type labels | Receives `resultCountTemplate` and `resultKinds` via `data-copy` |

## Troubleshooting

| Symptom | Possible cause | How to locate |
|---|---|---|
| Search returns no results at all | Identity index 404, engine failed to load | Check the `loadIdentityIndex` Promise and the `identityIndexByKey` cache, and confirm that `identity-index.json` and `pagefind.js` are reachable |
| Results are all single letters or short-prefix noise | The CJK prefix truncation fallback was not intercepted | Confirm that the quoted second-search branch for Latin tokens takes effect when the identity index returns zero hits |
| Identity results duplicate full-text results | Merge deduplication is not taking effect | Check `seenIds`, `seenUrls`, the `__duplicate` flag and the UI-layer skip logic |
| Typo tolerance does not work | The query contains spaces or does not meet the length threshold | Compare against the threshold of at least 2 characters for pure CJK and at least 4 otherwise, and against the threshold formula |
| The build throws `Pagefind index unavailable` | `createIndex` returned an error or no index object | Inspect the concatenated error output and confirm `includeCharacters` and `forceLanguage` |
| The build throws `Unexpected Pagefind fragment name` | The fragment name does not match the regex | Compare against the naming rule "language prefix + 7–64 hexadecimal hash + `.pf_fragment`" |
| The build throws `Pagefind pack exceeds its response budget.` | A single pack exceeds 1 MiB | Reduce the number of fragments under the same hash prefix |
| Fragments are not found in development or preview | The middleware is not mounted, or `dist` has not been built | Confirm that `localPagefind()` is registered on both hooks and that `dist/pagefind-packs` exists |
| The shortcut shows `Ctrl` instead of `⌘` | Platform detection did not match | Check the `navigator.platform` and `userAgent` passed in |
| Highlighting does not take effect | The CJK folding module failed to load or the query is empty | Check whether `loadCjkHelpers` degraded to `normalizeSearchText` |
| Results are empty after category filtering | The kind passed in does not match the entry's actual kind | Compare `searchKindGroups` with the entry `kind` (`entityType` for entities, `log` for logs) |
| Production still shows old results after a content update | No rebuild, or the cache has not expired | Confirm that the full build has completed and wait out the cache window |
| The evaluation script reports a shard budget overrun | The query degenerated into a broad match | Run `pnpm eval:search` and inspect the `newShards` of each case |
