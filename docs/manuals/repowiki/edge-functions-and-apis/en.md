---
book: repowiki
chapter: edge-functions-and-apis
locale: en
order: 9
title: "Edge functions and API reference"
summary: "Dissects the Cloudflare Pages Functions article and community SSR, the dynamic sitemaps, the Pagefind shards, the Pages-side prerendered JSON endpoints, and the implementation and invocation contracts of the AI index and streaming Q&A."
---

> This chapter lists, in reference-manual form, the paths, parameters, response fields and cache-safety policies of the edge function hooks, the dynamic sitemaps, the Pagefind shards, the Pages JSON endpoints and the AI capabilities; the frontend only consumes JSON.

## Runtime boundary and layering

Astro static output layered with Cloudflare Pages Functions. At runtime `functions/**` accesses `https://api.kamitsubaki.wiki` and `env.ASSETS`; the `GET: APIRoute` of `src/pages/**/*.json.ts` produces JSON snapshots at build time. In isolated development, `workspaceBoundary()` sets the CSP and connects dynamic routes to the local API. After the build, `scripts/audit-online-build.mjs` checks the API origins and editor configuration in the generated pages. Node `>=24.22.1 <25`; the regular expressions below match the whole string, and `{locale}` is one of `zh`/`zh-tw`/`zh-hk`/`ja`/`en`.

### Endpoint overview table

All are `GET` unless noted otherwise.
| Endpoint/route | Method or trigger | Responsibility | Key parameters |
| --- | --- | --- | --- |
| `/{locale}/articles/read/` | GET `onRequestGet` | 301 when `id` is valid; otherwise fall back | `id`, `^[a-z0-9-]{1,120}` |
| `/{locale}/articles/read/{id}/` | GET `onRequestGet` | SSR article HTML | `locale`, `id` |
| `/{locale}/community/activities/{id}/` | GET `onRequestGet` | Activity SSR; `apply`/`read` are static | `locale`, `id`; kind=`activity` |
| `/{locale}/community/series/{id}/` | GET `onRequestGet` | Series SSR; `read` is static | `locale`, `id`; kind=`series` |
| `/articles-dynamic-sitemap.xml` | GET `onRequestGet` | Article sitemap v0.9 | internal `offset` |
| `/community-dynamic-sitemap.xml` | GET `onRequestGet` | Activity/series sitemap v0.9 | internal `offset` |
| `/pagefind/{locale}/fragment/{name}.pf_fragment` | GET / HEAD `onRequest` | Decode the pack and return the fragment bytes | `locale`, `name` |
| `/{locale}/search-index.json` | GET prerendered | Lightweight search index | `locale` |
| `/{locale}/search-body.json` | GET prerendered | Full-text folding keys | `locale` |
| `/{locale}/catalog-index.json` | GET static path | Catalog entities and relations | `locale` |
| `/{locale}/article-entities.json` | GET static path | Article sidebar entities | `locale` |
| `/{locale}/article-links.json` | GET static path | Internal link resolution and degraded redirects | `locale` |
| `/{locale}/missing-data.json` | GET static path | Content quality audit list | `locale` |
| `/{locale}/home-catalog.json` | GET prerendered | Homepage cover wall catalog | `locale`, falls back to `defaultLocale` |
| `/{locale}/game-index.json` | GET static path | Game zone entries | `locale` |
| `/{locale}/editor-catalog.json` | GET prerendered | Editor entry picker | `locale`, invalid falls back to `zh` |
| `/{locale}/editor-source/{collection}/{bucket}.json` | GET prerendered | Load source by bucket | `collection`, `bucket` 0–7 |
| `/{locale}/dashboard/announcements.json` | GET prerendered | Announcement list | `locale`; dev includes drafts |
| `/{locale}/dashboard/announcements/{id}.json` | GET `getStaticPaths` | Single announcement | `id`=`translationKey` or `entry.id` |
| `/ai-index.json` | GET prerendered | AI index manifest + v2 compatible entries | none |
| `/ai-index/{locale}/{collection}.json` | GET prerendered | Language × knowledge-domain shards | `locale`, `collection` |
| `/ai-index/{locale}/graph.json` | GET prerendered | Observer graph nodes | `locale` |
| `/chronicle/catalog.json` | GET prerendered | Chronicle public metadata | none |
| `/{locale}/gallery/` | Frontend page, not a JSON endpoint | `data-api` points at the upstream gallery API | `data-gallery`, `data-api`, `data-image-origin`, `data-locale`, `data-copy` |

### Function and route responsibility mapping table

| Module/path | Core responsibility | Key inputs/outputs or dependencies |
| --- | --- | --- |
| `functions/[locale]/articles/read/index.js` | `Response.redirect(..., 301)` or static fallback | `{request, env, params}`; `env.ASSETS.fetch(request)` |
| `functions/[locale]/articles/read/[id].js` | `renderArticlePage` → `onRequestGet` | `functions/_shared/articlePage.mjs` |
| `functions/[locale]/community/activities/[id].js` | `apply`/`read` static proxy; otherwise `renderCommunityPage(context, 'activity')` | Synchronous three-way dispatch, no IO |
| `functions/[locale]/community/series/[id].js` | `read` static proxy; otherwise `renderCommunityPage(context, 'series')` | `functions/_shared/communityPage.mjs` |
| `functions/pagefind/[locale]/fragment/[name].js` | Method/regex validation, pack location, Base64 decoding | `onRequest({request, env, params})`; `env.ASSETS.fetch` |
| `functions/_shared/articlePage.mjs` | `renderArticlePage`, `articleSitemap`; `apiBase`, `canonical`, `escape`/`xml`, `noStore`, `errorCopy`, `renderErrorPage` | `src/lib/articleReaderPresentation.mjs`, `src/lib/articleMarkdownRenderer.mjs` |
| `functions/_shared/communityPage.mjs` | `renderCommunityPage`, `communitySitemap`, `unavailablePage` | `micromark`, `micromark-extension-gfm` |
| `src/pages/[locale]/search-index.json.ts`, `search-body.json.ts` | Index v1 and full-text keys v1 | `src/lib/searchIndex.mjs`, `src/lib/contentSource.mjs` |
| `src/pages/[locale]/catalog-index.json.ts`, `article-entities.json.ts`, `article-links.json.ts`, `missing-data.json.ts` | Four kinds of entity snapshots | `getEntityRegistry`, `src/lib/entityRegistry.mjs`, `src/lib/entityLabels.mjs` |
| `src/pages/ai-index.json.ts`, `src/pages/ai-index/[locale]/[collection].json.ts` | AI manifest and shards | `src/lib/aiIndex.mjs`, `src/lib/searchIndex.mjs` |
| `scripts/pack-pagefind-fragments.mjs` | Aggregate fragments into a pack index and delete the original directory | `packPagefindFragments(directory, locales)` → `{fragments, packs}` |


## Call chain and request sequence

The article reading request sequence:

1. `/{locale}/articles/read/?id={slug}` hits the `onRequestGet` of `functions/[locale]/articles/read/index.js`.
2. `id` matches `^[a-z0-9-]{1,120}` → 301, `Location=/{locale}/articles/read/{encodeURIComponent(id)}/`; otherwise `env.ASSETS.fetch(request)`.
3. The path-style URL hits `functions/[locale]/articles/read/[id].js` → `renderArticlePage({request, env, params})`.
4. Zero-IO validation of `locale ∈ {'zh','zh-tw','zh-hk','ja','en'}` and the id regex; on failure, the 404 error page.
5. `source = locale.startsWith('zh') ? 'zh' : locale`; request `{apiBase}/api/articles/items/{encodeURIComponent(id)}?locale={source}`, `Accept: application/json`, `AbortSignal.timeout(10000)`.
6. Remote 404 → the 404 error page; any other non-2xx, timeout, JSON exception, or missing `article`/`title`/`body` → `catch` → the 503 error page.
7. `env.ASSETS.fetch(new Request(new URL('/{locale}/articles/read/', request.url)))`; a falsy `asset.ok` or a missing `env.ASSETS` → 503.
8. Function-style callbacks replace `<title>`, description, robots, canonical, OG/Twitter, LD+JSON, `data-article-id`, `h1`, `data-article-meta`, `data-article-summary`, `data-article-body` and the `hreflang` links.
9. `200 text/html; charset=utf-8` + `noStore`; `articleHTML` and `articleMetaHTML` produce the body and the meta information.

```text
Browser -> functions entry -> _shared renderer -> remote API -> env.ASSETS template -> meta and body injection -> Browser
```


## Article reading and server-side routing


| Group | Field/parameter | Location | Rules and behavior |
| --- | --- | --- | --- |
| Redirect request | `id` | query, optional | Length 1–120, lowercase letters/digits/hyphens; uppercase and symbols are rejected |
| SSR request | `params.locale` | path | Five-language whitelist; `zh*` maps to `source='zh'` |
| SSR request | `params.id` | path | `^[a-z0-9-]{1,120}`; failure → 404 |
| SSR request | `Accept` / `signal` | header/options | `application/json` / `AbortSignal.timeout(10000)` |
| Remote response | `summary` | string, optional | When missing, strip tags and Markdown marks from `body`, collapse whitespace and cut to the first 180 characters |
| Remote response | `author` / `publishedAt` / `updatedAt` | optional | `author.name` of the LD+JSON falls back to `Kamitsubaki Wiki` |
| Remote response | `fallback` | boolean, optional | When true, canonical is forced to the `zh` locale variant (`canonical('zh', id)`) |
| Success response | `Content-Type` / `Cache-Control` | headers | `text/html; charset=utf-8` / `no-store` |

| Template anchor | Injected content |
| --- | --- |
| `<link rel="canonical">` | `canonical(fallback ? 'zh' : locale, id)`; site root `https://kamitsubaki.wiki` |
| `og:type` / `og:title` / `og:description` / `og:url` | `article` / `displayTitle` / `summary` / url |
| `application/ld+json` | `@type: Article`, `headline`, `description`, `url`, `author`, `datePublished`, `dateModified`, `inLanguage`; `<` is escaped as `\u003c` |
| Legacy `/{locale}/articles/` links | Anchors that only carry `hreflang` are rewritten to `/{locale}/articles/read/{id}/` |
| `<article data-article-body>` | The opening tag gains `data-article-ssr="true"`, with `articleHTML(article.body, locale)` inside |

`errorCopy(locale, status)` only covers 404/503 and returns `title`, `body`, `back`; an invalid language degrades to `zh`; the error page carries `noindex`.

| Language determination | 404 title / back | 503 title / back |
| --- | --- | --- |
| `en` | Article not found / Back to articles | Article temporarily unavailable / Back to articles |
| `ja` | 記事が見つかりません / 記事一覧に戻る | 記事を読み込めませんでした / 記事一覧に戻る |
| `zh-tw` / `zh-hk` | 找不到這篇文章 / 返回文章專欄 | 文章暫時無法載入 / 返回文章專欄 |
| Default (including `zh`) | 找不到这篇文章 / 返回文章专栏 | 文章暂时无法加载 / 返回文章专栏 |


## Community activity and series API


| Stage | Assertion or action |
| --- | --- |
| Fail fast | `languages.includes(locale)` and `/^[-a-z0-9]{1,100}/.test(id)`, otherwise `404 Not found` + `noStore` |
| Remote request | `GET {apiBase}/api/community-activities/{kind==='series'?'series/':'items/'}{encodeURIComponent(id)}`; `Accept: application/json`, `AbortSignal.timeout(10000)` |
| Document | `doc = data.series \|\| data.activity` |
| Template | `/{locale}/community/{series\|activities}/read/`; on failure `503 Project template unavailable` |
| Localization | `convertChineseValue` when `doc.sourceLocale === 'zh'` and the target is traditional Chinese, otherwise `String(v \|\| '')` |
| Body | `micromark` + `gfm()` + `gfmHtml()`, `allowDangerousHtml:false`, `allowDangerousProtocol:false` |

### Request/response field table (community detail)

| Group | Field | Description and constraints |
| --- | --- | --- |
| Path input | `params.locale` / `params.id` | Five languages; `[-a-z0-9]` length 1–100; `apply`/`read` are reserved words |
| Remote | `doc.title` / `body` / `summary` | Title, GFM body, summary, passed through `value()` |
| Remote | `organizer`, `organizerUrl`, `edition`, `updatedAt`, `changeNote`, `originalSchedule`, `locationPrecision`, `status` | facts entries; `updatedAt` is cut to the first 10 characters |
| Remote | `doc.poster` / `doc.media[]` | Cover or `role==='poster'`; `media` contains `src`, `alt`, `author`, `sourceTitle`, `sourceUrl` |
| Collection | `data.points[]` | `label`, `type`, `schedule`; `timed` produces `data-community-local-time` |
| Response markers | `data-community-document` / `data-community-id` / `data-community-rendered` / `data-community-has-points` | `activity` or `series`, escaped id, `true`, whether there are valid schedule points |

| Capability | Activity | Series |
| --- | --- | --- |
| `poster` / `facts` | The position is decided by `activityDetailMarkup`; organizer, time zone (all-day), location | Top cover; organizer, time zone, precision and location, edition number, update time, change note, original schedule |
| `schedule` / `points` | Schedule panel and the "local time" row; when points are skipped the detail component takes over | Time zone display; deadline timeline and local time nodes |
| `editions` card grid | None | "Currently active edition" + all edition cards |
| Navigation and OG | Participation entry, notes section, ICS export, `og:type=article` | Edition archive and activity cards, `og:type=website` |

Meta information follows "replace when present, append before `</head>` when absent": OG `og:title`/`og:description`/`og:url`/`og:type`/`og:image`; Twitter `twitter:card` (`summary_large_image` when there is a cover), `twitter:title`, `twitter:description`. `hreflang` maps and rewrites canonical for `zh-Hans-CN`, `zh-Hant-TW`, `zh-Hant-HK`. Body chain: `value(doc.body)` → micromark GFM → `<img>` matched against `doc.media` → `galleryPreviewMarkup` (192/480/960) → external links get `target="_blank" rel="noopener noreferrer"` → `safeActivityUrl`/`escape` filtering, non-HTTP(S) is dropped.
ICS requires a non-empty `data.points`, `doc.schedule.kind !== undated` and an `<a data-community-export hidden>` placeholder; the link is `{apiBase}/api/community-activities/items/{id}/calendar.ics?locale={locale}`. The 404/503 of `unavailablePage` carry `no-store`, `nosniff`, `noindex,nofollow`; 503 appends a retry link and hides `data-community-correct`/`data-community-export`, and the content area may carry `data-community-unavailable="true"`.

## Dynamic Sitemap API


| Field / dimension | Article sitemap | Community sitemap |
| --- | --- | --- |
| Source API | `/api/articles/sitemap?offset={n}` | `/api/community-activities/sitemap?offset={n}` |
| `row.id` | `^[a-z0-9-]{1,120}`, invalid ones are silently skipped | `^[-a-z0-9]{1,100}`, invalid ones throw → 503 |
| Category field | `row.locale` ∈ `zh`/`ja`/`en` | `row.kind` ∈ `activity`/`series` |
| Time field | `updatedAt`, `<lastmod>` is written only when the first 10 characters match `YYYY-MM-DD` | `updated_at.slice(0,10)`, no format validation |
| Language expansion | `zh` → three entries `zh`/`zh-tw`/`zh-hk` | One entry for each of the five languages |
| URL rule | `https://kamitsubaki.wiki/{locale}/articles/read/{id}/` | `series` → `/{locale}/community/series/{id}/`, otherwise `/{locale}/community/activities/{id}/` |
| Page limit | 100 | 200 |
| Failure body | `Sitemap service unavailable` | `Project sitemap unavailable` |
| Success cache | `no-store` + `nosniff` | `public, max-age=30`, no `nosniff` |


```bash
curl -i https://your-domain/articles-dynamic-sitemap.xml
curl -i https://your-domain/community-dynamic-sitemap.xml
```

Expect 200 and `application/xml; charset=utf-8`; `no-store` on the article side, `public, max-age=30` on the community side. On 503, distinguish the source by the body and check `apiBase` and that `nextOffset` is strictly increasing. `sitemap.xml` is generated by the `astro:build:done` hook of `scripts/search-index-integration.mjs`, splitting into `sitemap-N.xml` every 5000 entries, with the dynamic sitemaps listed in `<sitemapindex>`; `readSearchPage` extracts canonical / alternate / og:image and skips `noindex`.

## Pagefind fragment API


| Group | Field | Requirement / behavior |
| --- | --- | --- |
| Method | `GET` / `HEAD` | Anything else (including `OPTIONS`) immediately returns `405` + `Allow: GET, HEAD`, without parsing the path or doing IO |
| Path | `params.locale` | `zh`/`zh-tw`/`zh-hk`/`ja`/`en` |
| Path | `params.name` | `^(zh\|ja\|en)_([a-f0-9]{7,64})\.pf_fragment`, hex 7–64; path traversal and empty names are rejected |
| Consistency | `match[1]` | Equals `locale.startsWith('zh') ? 'zh' : locale`; `zh-tw`/`zh-hk` share `zh_` |
| Success headers | `Content-Type` / `Content-Length` | `application/octet-stream` / decimal byte count; HEAD keeps them but the body is `null` |
| Success headers | `Cache-Control` / `X-Content-Type-Options` | `public, max-age=31536000, immutable` / `nosniff` |
| 404 | `Not found` | Invalid locale/name, language mismatch, pack request 404, missing pack, `Object.hasOwn(pack, name)` false or the value is not a string, hash mismatch |
| 503 | `Search fragment unavailable` | The pack request returns a non-404 unsuccessful status, or any exception in the top-level `catch` |

Decoding uses `Uint8Array.from(atob(encoded), c => c.charCodeAt(0))`, restoring one byte per character, which is not suitable for round-tripping multi-byte text. 404/503/405 use `no-store` + `nosniff`; success is `immutable` for one year, so a refresh requires a new fragment name or a new deployment version.
`scripts/pack-pagefind-fragments.mjs`: read `pagefind/{locale}/fragment` → validate file names with the regex → group by `hash.slice(0,2)` → Base64, keyed by the full fragment name → write `pagefind-packs/{locale}/{prefix}.json` → throw when a single pack exceeds 1 MiB → delete the original `fragment` directory only after everything has been written.

| Difference | `scripts/local-pagefind-plugin.mjs` (local) | Production route |
| --- | --- | --- |
| Priority | Exclude path traversal → read the static fragment → decode the pack index on failure | Directly `env.ASSETS.fetch` the pack index and decode it |
| Failure fallback | Fall back to the default dev server handler | 404 or 503 |



### Response field table grouped by function

| Group / endpoint | Top-level fields | Key entry fields |
| --- | --- | --- |
| Search index `/{locale}/search-index.json` | `version: 1`, `schema: kamitsubaki-wiki-search-index`, `generatedAt`, `stats` (`total`, `byLocale`, `byKind`), `entries` | `id`, `title`, `aliases`, `path`, `url`, `entityId`, `translationKey`, `headings`, `locale`, `kind`, `description`, plus `titleKey`, `aliasKey`, `descriptionKey`, `headingKey` generated by `foldCjkSearchText`; the full-text keys are not here |
| Search body `/{locale}/search-body.json` | `version: 1`, `schema: kamitsubaki-wiki-search-body`, `generatedAt`, `locale`, `bodies` | `kind:id` → flat string; metadata + body folded and then truncated to 1100 characters; `flattenIndexMetadata` ignores license, theme, officialLinks, featuredEntries |
| Catalog `/{locale}/catalog-index.json` | `version: 2`, `locale`, `entities`, `relations` | `entities` is `list(locale)` mapped to `{...data, path}`; `relations` is expanded by `getOutgoingRelations(id)` |
| Article entities `/{locale}/article-entities.json` | `entities` | `id`, `name`, `aliases`, `type`, `typeLabel` (`entityLabel`), `image` (`thumbnailUrl(..., 192)`), `path`; excludes `entityType === 'editorial-article'` |
| Article links `/{locale}/article-links.json` | `entries`, `legacy`, `redirects` | `entries[].data`: `id`, `name`, `title`, `romanizedName`, `romanizedTitle`, `entityType`, `performers`, `primaryArtist`; plus `url` and an empty `body`; `legacy` only contains items in `src/data/article-legacy.json` with `locale === 'zh'` that are successfully resolved back through `registry.resolveEntity`; `redirects` comes from `registry.legacyRoutes` |
| Announcements `/{locale}/dashboard/announcements.json` and `{id}.json` | The list is a `dashboardAnnouncementIndex(...)` array, the single item is a `renderAnnouncement(entry)` object | List items `id`, `title`, `summary`, `updatedAt`; `id` takes `entry.data.translationKey \|\| entry.id` |
| Editor catalog `/{locale}/editor-catalog.json` | Array (V3 records + legacy groups) | V3 records `kind`, `id`, `entityType`, `typeLabel`, `title`, `summary`, `image`, `romanized`, `aliases`, `path`, `sourceLocale`, `url`; `kinds` is limited to songs, projects, logs, people, units, isotopes, releases, lives, organizations, lore; legacy groups filter `schemaVersion !== 2` and only have an ID without a public url |
| Editor source `/{locale}/editor-source/{collection}/{bucket}.json` | `files` | Source relative path → source text; `bucket` 0–7, 8 buckets in total, concurrency limit 16, filtered by the `src/content/{collection}/` prefix |
| AI manifest `/ai-index.json` | `version: 3`, `schema: kamitsubaki-wiki-ai-index`, `generatedAt`, `layout: locale-collection-shards`, `shardCount`, `locales`, `collections`, `shards`, `compatibility: v2-compact-entries`, `entries` | Compatible entries only have `title`, `text` (truncated to 1600), `url`, `locale`; `shards[]` is `{locale, collection}` |
| AI shard `/ai-index/{locale}/{collection}.json` | `version: 3`, `schema: kamitsubaki-wiki-ai-index-shard`, `generatedAt`, `manifest: /ai-index.json`, `locale`, `collection`, `kind`, `stats`, `entries` | `kind` is the singular form with the trailing s removed; `stats` is generated by `buildIndexStats(entries)`; for the entry fields see the AI capabilities section |
| Observer graph `/ai-index/{locale}/graph.json` | `version: 2`, `schema: kamitsubaki-wiki-observer-graph`, `generatedAt`, `locale`, `origin`, `nodeCount`, `stats` (by kind), `nodes` | `id`, `entryId`, `url`, `title`, `kind`, `subtitle`, `year`, `image`, `aliases` (≤10), `artists` (≤4), `description` (truncated to 220 characters), `sections` (≤6: `title`/`anchor`/`excerpt`), `related` (≤32) |

The `kind` mapping of `game-index.json`: `person`/`virtual-avatar`/`unit`/`software-voice` → `artist`, `work-track` → `song`, `work-release` → `album`, `project` → `project`, everything else is filtered as `null`. AI shards validate `locale ∈ supportedLocales` and `collection ∈ aiIndexCollections`, otherwise 404; `Symbol.for(kamitsubaki.aiIndex.collectionCache)` hangs a `Map` cache of collection Promises on `globalThis`. The four entity endpoints share `getEntityRegistry`.

Release gates: `scripts/release-build.mjs` → `scripts/build-online.mjs` → `scripts/audit-online-build.mjs`, plus `scripts/audit-pages-assets.mjs` (20000 files, 25 MiB per file, `PAGES_MAX_FILES` must be a positive integer; outputs `root`, `maxBytes`, `filesScanned`, `nearFileLimit`, `tooManyFiles`, `byDirectory`, `largest`, `oversized`). `scripts/audit-online-build.mjs` validates per language `data-editor-enabled`, `data-editor-local`, `data-editor-api`, `data-article-api` and the `data-api` of the workflow pages (gallery, media, chronicle/submit, community/*, etc.); `data-*api*` must not point at `localhost` / `127.0.0.1`; `zh/index.html` must not contain `src="/_editor/"`, and the editor page loads `/_editor/workbench.js`; the artifact must be ≤ 20000 files.

Gallery is not an independent JSON endpoint: `src/pages/[locale]/gallery/index.astro` uses the upstream `PUBLIC_GALLERY_API_URL || PUBLIC_AI_OBSERVER_API_BASE || https://api.kamitsubaki.wiki`, and the image origin `PUBLIC_GALLERY_IMAGE_ORIGIN || https://images.kamitsubaki.wiki`; the DOM drives the script with `data-gallery`, `data-api`, `data-image-origin`, `data-locale`, `data-copy`.

## AI capabilities


| Module | Responsibility | Key exports |
| --- | --- | --- |
| `src/lib/chatPresentationStore.mjs` | The closure holds the message list, running state, epoch and subscription snapshot; a `WeakMap` binds the DOM root node | `chatPresentationStore(root)`: `append`, `patch`, `addSource`, `remove`, `clear`, `running`, `setDraft`, `subscribe`, `getSnapshot` |
| `src/lib/aiStream.mjs` | SSE event parsing and incremental chunking across TCP segments, compatible with the old adapter | `createAiStreamParser()`, `parseAiStreamChunk(chunk, previousRemainder)` |
| `src/lib/aiMarkdownRenderer.mjs` | Lazy-loading Markdown + GFM + KaTeX + DOMPurify | `loadAiMarkdownRenderer()` |
| `src/lib/aiResponseLocale.mjs` | Regional language normalization, backend language contract, traditional/simplified conversion | `normalizeAiResponseLocale`, `isTraditionalAiResponseLocale`, `getAiResponseLocaleProfile`, `buildAiLocaleRequest`, `convertAiResponseText`, `loadTraditionalConverters` |
| `src/lib/aiIndex.mjs` | Knowledge domains, shard descriptors, entry construction | `aiIndexCollections`, `buildAiIndexShardDescriptors`, `buildAiIndexEntries` |

`aiIndexCollections` is frozen as `['entities','logs']`; `buildAiIndexShardDescriptors(locales)` produces `{locale, collection, kind, path}`, with `path=/ai-index/{locale}/{collection}.json`. Body limits are artist 8000, album 4200, song 2200, project 7000, log 5200; concurrency 32. `buildAiIndexEntries` delegates `entities` to `buildEntityIndex`, filters `logs` by `data.locale === locale`, and merges `flattenIndexMetadata` with the body before sanitizing and truncating.

| Parameter/field | Location | Description |
| --- | --- | --- |
| `locale` | URL path segment | Must belong to the supported language set, otherwise 404; falls back to `zh` by default |
| `collection` | URL path segment | `entities` or `logs`; invalid or empty → 404; no query parameters |
| `version` / `schema` | Top level | `3` / `kamitsubaki-wiki-ai-index-shard` |
| `manifest` / `stats` / `entries` | Top level | Fixed `/ai-index.json` / `buildIndexStats(entries)` / entry array |
| `title` / `aliases` / `description` / `headings` / `text` | Entry | The sanitized and truncated title, aliases, description, body heading list, and the full text merging metadata and body |


### Frontend streaming integration steps

1. `chatPresentationStore(root)` → `append(user, input)` to get the handle → `patch(handle, {streaming: true})`, `patch({text})`, `patch(handle, {thinking: false})`, `addSource(handle, {url, title})`, `running(false)`; `clear()` increments the epoch and triggers a rebuild.
2. Call `parseAiStreamChunk(chunk, previousRemainder)` for every byte chunk to dispatch `events`, feeding `remainder` back verbatim; it returns `{events, remainder}`. `createAiStreamParser()` discards events without `event` as well as `[DONE]` events, and falls back to `invalid_stream_event` when JSON parsing fails.
3. `loadAiMarkdownRenderer()` initializes once with a single `rendererPromise`, injects the KaTeX styles on demand (`body.dataset.katexCss`), and imports DOMPurify, KaTeX, micromark and gfm/math in parallel; the order is micromark → DOMPurify sanitization → external links get `target="_blank" rel="noopener noreferrer"` → `DocumentFragment`; on failure it clears `rendererPromise` and retries.
4. `buildAiLocaleRequest(locale)` generates the contract and adds `responseInstruction` to the system prompt; traditional Chinese regions use `isTraditionalAiResponseLocale` to decide whether to convert; at the end of the stream, `convertAiResponseText(raw, locale)`. The configuration covers Simplified Chinese, Traditional Chinese (Taiwan), Traditional Chinese (Hong Kong), Japanese and English, including `languageTag`, `responseLanguage`, `responseVariant`; `normalizeAiResponseLocale` reduces aliases and falls back to `zh`; opencc-js is lazy-loaded and the result is `Object.freeze`d.
5. `aiPageContext.mjs` provides `url`, `h1` (≤160), `description` (≤260), `headings` (≤18 entries), `sections`, `text`, `kind` (`home`/`article`/`page`), the `slug` of `data-entity-id`, the FNV-1a `contentHash`, `locale`; it skips `[data-ai-chat]`, `[data-obs-rail]`, `[data-obs-brief-card]`.

Exceptions and network: on a parse failure the last valid reply is kept; on a network disconnect the last remainder is kept and re-fetched with the same request id; when unavailable, `offlineFallback` is shown; authentication challenges carry `returnTo`; on timeout, "stop generating"; for empty content, `emptyResponse`. The implementation has no offset negotiation field, so resumption depends on upstream replay.

## Cache and CORS/security policy table
| Interface/scenario | `Cache-Control` | Other response headers | Notes |
| --- | --- | --- | --- |
| Article SSR success page | `no-store` | `nosniff`; `robots: index, follow, max-image-preview:large` | Changes take effect immediately |
| Article dynamic sitemap | `no-store` | `nosniff`; `application/xml; charset=utf-8` | Re-aggregated every time |
| Community success page | `public, max-age=30` | `nosniff` | The CDN absorbs hot traffic |
| Pagefind fragment success | `public, max-age=31536000, immutable` | `application/octet-stream`, `Content-Length`, `nosniff` | The file name contains the hash; HEAD has the same headers with an empty body |
| Pagefind 404/503/405 | `no-store` | `nosniff`; 405 additionally carries `Allow: GET, HEAD` | Error and auth-sensitive boundaries |
| Search index/body, homepage catalog, AI manifest/shards/graph | `public, max-age=300, s-maxage=3600` | `application/json; charset=utf-8` | Build-time snapshots |
| Announcement list and single item | dev `no-store`; production `public, max-age=60` | `application/json; charset=utf-8` | `import.meta.env.DEV` decides whether drafts are included |

Security hardening: the output is escaped with `escape`; external links get `target="_blank" rel="noopener noreferrer"`; Markdown uses `allowDangerousHtml:false` and `allowDangerousProtocol:false`; `safeActivityUrl` only allows HTTP(S); structured data escapes `<`; the sitemap validates `updatedAt`; the fragment regex blocks path traversal; the endpoints have no authentication.

## Environment variables and bindings table

| Variable / binding | Where used | Priority and default | Purpose |
| --- | --- | --- | --- |
| `ARTICLE_API_URL` | `functions/_shared/articlePage.mjs` | First choice on the article side | Base URL for article details and the sitemap |
| `PUBLIC_GALLERY_API_URL` | Same as above | Third choice on the article side | Degrades to the gallery API origin when there is no dedicated article API |
| `PUBLIC_ARTICLE_API_URL` | Same as above | Second choice on the article side | The article API address shared with the frontend |
| `COMMUNITY_API_URL` | `functions/_shared/communityPage.mjs` | First choice on the community side | Activity/series details and the community sitemap |
| `PUBLIC_COMMUNITY_API_URL` | Same as above | Second choice on the community side | The community API shared with the frontend |
| `env.ASSETS` | All function entries and shared renderers | Injected by Cloudflare Pages | Static templates, `apply`/`read` pages, `/pagefind-packs/{locale}/{prefix}.json` |
| `PUBLIC_SITE_URL` | AI manifest/shards/graph, `site.origin` fallback | Defaults to `https://kamitsubaki.wiki` | Determines `origin` and absolute URLs |
| `PUBLIC_EDITOR_API_BASE`, `PUBLIC_SUPPORT_API_BASE`, `PUBLIC_COLLABORATORS_API_BASE` | `scripts/build-online.mjs` | Uniformly point at `https://api.kamitsubaki.wiki` | Base URLs for the editor, support and collaborators services |
| `PUBLIC_EVENTS_API_BASE` | `scripts/build-online.mjs` | `https://api.kamitsubaki-events-api.apikatsuwiki.workers.dev` | Base URL for the events service |
| `PAGES_MAX_FILES` | `scripts/audit-pages-assets.mjs` | Overrides `CLOUDFLARE_PAGES_FREE_MAX_FILES=20000`, must be a positive integer | File count budget |

## Common errors and troubleshooting table

| Symptom | Possible cause | Location and handling |
| --- | --- | --- |
| Article page `503` | Remote non-2xx, 10-second timeout, missing `article`/`title`/`body`, template unavailable | Check the article-side variable priority, upstream connectivity and the `{locale}/articles/read/` artifact; `functions/_shared/articlePage.mjs` |
| Community page `503 Project template unavailable` | The `/{locale}/community/{kind}/read/` template is unavailable | Check the build artifact of the corresponding language |
| Community page `404 Not found` | Invalid locale, or id not matching `^[-a-z0-9]{1,100}` | Verify the case and the special symbols |
| Pagefind fragment `404` | Invalid locale/name, missing pack, `pack[name]` not a string, hash mismatch | Confirm that `packPagefindFragments` has run and the artifact contains `pagefind-packs` |
| Pagefind fragment `503` | The pack request returns a non-404 unsuccessful status, corrupted JSON, exception | Request `/pagefind-packs/{locale}/{hex[:2]}.json` on its own |
| `Sitemap service unavailable` | The article sitemap remote timed out / network error / JSON failure | Check the article-side variables and the upstream status |

## Maintenance notes and cross-chapter navigation

Contracts evolve through `version` / `schema`; switching the base URL only requires adjusting the environment variable priority; the `noStore` and `public` semantics must not be unified. Adding a new Pages endpoint must evaluate the ≤ 20000 files and 25 MiB per-file limits, and the shard pack limit is 1 MiB. The sitemap upstream `nextOffset` must be a strictly increasing integer; an invalid community `id`/`kind` is a whole-request-level error, while the article side silently skips it. Verification: `pnpm test`, `pnpm build:online`, `pnpm check:online-build`, `pnpm pages:assets:audit`.


See also: `/en/docs/repowiki/architecture-overview/`, `/en/docs/repowiki/reader-and-i18n-pipeline/`, `/en/docs/repowiki/search-and-index-shards/`, `/en/docs/repowiki/community-events-and-nearby/`, `/en/docs/repowiki/editor-and-submission-workflow/`, `/en/docs/repowiki/build-and-quality-toolchain/`.
