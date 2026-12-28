---
book: repowiki
chapter: content-model-and-registry
locale: en
order: 2
title: "Content Model, Schema and Entity Registry"
summary: "Dissects the site's content layer: the `src/content` directory conventions and the placement derivation in `contentLayout.mjs`, the entity contract in `entityContract.mjs`, the Schema v2 strict validation in `entitySchema.mjs`, the two root datasets of site configuration and classification map, and how `entityRegistry.mjs` aggregates on-disk Markdown into the entity registry that drives static routes."
---

> This chapter dissects the content layer: directory conventions are derived in a single place by `src/lib/contentLayout.mjs`, field validity is enforced at build time by `src/lib/entitySchema.mjs`, entity identity and relation semantics are declared uniformly by `src/lib/entityContract.mjs`, and `src/lib/entityRegistry.mjs` aggregates on-disk Markdown into the registry that drives static routes and the relation graph. The core principle: **the ID describes the entity, the path is only a representation**.

## Content directory conventions and layout rules

### Collections and directory branches

Collections are registered with `defineCollection` in `src/content.config.ts`. The nine entity collections (`people`, `units`, `isotopes`, `songs`, `releases`, `projects`, `lives`, `organizations`, `lore`) share `metadataOnlyGlob` and the same `createEntitySchema(z)`, with the pattern `**/{zh,zh-tw,zh-hk,ja,en}.md`; `logs`, `announcements` (`retainBody: false`) and `editGuide` (non-recursive) each use a dedicated object schema; `site` uses `glob` to load `src/content/site/*.json`. Inside a collection the classification hierarchy is expanded, and only the collection names declared by `entityCollections` are kept at the top level:

| Collection | Branches |
| --- | --- |
| people | `solo` / `creators` / `staff` / `characters` / `unlisted`, each `{id}`; `groups/{unit}/members/{id}` |
| songs | `{performer-or-collaborations}/{id}` |
| releases | `studio-albums` / `eps` / `singles` / `soundtracks` / `live-recordings` / `other-releases` |
| projects | `city-project/...`, `girls-revolution`, `isotope-project`, `unknown-projects`, `unlisted` |
| lives | `flagship-lives` / `community-events` / `exhibitions` |
| organizations | `parent-companies` / `creative-studios` / `creative-network` / `record-network` |
| lore | `universe` / `glossary/{existence-forms,relationship-terms,system-terms,geography}` / `characters` |
| units / isotopes | `{id}` |
| articles | `{articleCategory}/{id}` (a layout branch name; no such directory exists on disk) |

`zh.md`, `ja.md` and `en.md` are the original language files; `zh-tw.md` and `zh-hk.md` are generated from `zh` by `pnpm i18n:generate` and must not be hand-written; both land in the same branch because the output of `entityFolder(data)` does not contain the locale.

### metadataOnlyGlob: keeping only frontmatter

`src/lib/metadataOnlyGlob.mjs` wraps Astro's built-in `glob`:

1. `generateId` builds the document ID from the id and the locale when `schemaVersion === 2`; otherwise it falls back to the relative path with `.md` stripped.
2. `retainBody: false` is fixed, so bodies never enter the data store and article pages read the source files on demand.
3. `compactStore` rewrites `store.set`: `withoutRenderedContent(entry)` keeps only `id`, `data`, `filePath`, `digest` and `assetImports`, and applies `convertChineseContentValue` to `data`.
4. The `getRenderFunction` of the `.md` entry type is removed; after loading, entries whose `filePath` no longer exists (`ENOENT`) are dropped, and cached entries that still carry `body`, `rendered` or `deferredRender` are rewritten into the compact form.

### collectionByType and entityFolder

`src/lib/contentLayout.mjs` exports `collectionByType`, `entityFolder(data)`, `entitySourcePath(data)` and `songFolderArtist(data)`. Type mapping: `person` and `virtual-avatar` → people, `unit` → units, `software-voice` → isotopes, `work-track` → songs, `work-release` → releases, `project` → projects, `organization` → organizations, `live-event` → lives, `lore-concept` → lore, `editorial-article` → articles. `entityFolder(data)` performs, in order, a safe-ID check (throwing `Invalid entity ID` on failure), a `collectionByType` lookup (throwing `Invalid entity type` on a miss), branch selection and concatenation.

| Collection | Branch decision | Fallback |
| --- | --- | --- |
| people | When `classification.primary` or `group` is present, use `memberNavigationGroup` and `primaryNavigationCategory`; a group hit goes to `groups/{group}/members`, otherwise the category id is used; without classification, compare against `solo.ids`, `member`, `creators.ids`, `staff.ids` and `lore.characters.ids` in order | `unlisted` |
| songs | `songFolderArtist(data)` | `unassigned` |
| releases | Find the node id with the same `releaseType` under `music.children.releases.children` | `other-releases` |
| articles | Use `articleCategory` directly when it passes the safe regex | `unclassified` |
| projects / lives / organizations / lore | `branchFor(data.id, corresponding tree node.children)` | `unlisted` |

`branchFor` is a top-down DFS: it recurses into `children` first and returns the child branch on a hit; otherwise it checks whether the node's `ids` or `overviewIds` contains the id, and returns `undefined` on a miss. `songFolderArtist(data)` takes the performers whose role is `lead-vocal`, `main-vocal` or `primary` (all performers when there are none), deduplicates and sorts them, then returns that id when there is exactly 1, `collaborations` when there are more than 1, and `unassigned` when there are 0. `entitySourcePath(data)` validates that the locale belongs to the five-language whitelist (otherwise it throws `Invalid content locale`) and builds `src/content/` + directory + `/{locale}.md`.

## Entity contract and relation model

`src/lib/entityContract.mjs` has no internal dependencies and can be imported in the browser. It exports `entityTypes` (11 kinds), `entityCollections` (9 collection names, serving both as the scan whitelist and as the directory naming convention), `authorableRelations` and `stableIdPattern` (lowercase letters, digits and segment hyphens only; the first and last characters must be alphanumeric). `editorial-article` is not in `entityCollections`; it enters the site through `src/data/article-legacy.json` and the `articles` index of the classification map. `src/lib/entityModel.mjs` re-exports these four items unchanged.

### authorableRelations bidirectional pairing

| Forward | Reverse |
| --- | --- |
| `member-of` | `has-member` |
| `based-on-voice` | `voice-source-of` |
| `voice-source-of` | `based-on-voice` |
| `fictional-counterpart` | `fictional-counterpart` |
| `persona-related` | `persona-related` |
| `character-designed-by` | `designed-character` |
| `affiliated-with` | `has-affiliated-entity` |
| `related-project` | `has-related-entity` |
| `related-release` | `related-to-event` |
| `derived-from` | `derivative-work` |
| `soundtrack-for` | `has-soundtrack` |
| `theme-song-for` | `has-theme-song` |

`entityEdges` only expands outgoing edges; when `getRelations` synthesises incoming edges it rewrites the type to the forward relation name through `authorableRelations[e.type]` and marks it `inverse: true`. With only a one-directional key the reverse lookup degrades to the raw type, which is exactly why relations must be declared in pairs. `stableIdPattern` forces lowercase to avoid case ambiguity across platforms and CDNs, and it is reused in the schema's `id`, `relations[].target` and `classification` as well as in the audit script.

### entityEdges: mapping fields to edges

Relations are not stored in an explicit edge table; they are extracted dynamically from fields by `entityEdges(data)` in `src/lib/entityModel.mjs`:

| Data field | Edge type | Extra info |
| --- | --- | --- |
| `relations[]` | the raw `type` | `startDate`, `endDate` |
| `performers[]` | `performed-by` | `role` |
| `credits[]` | `credited-to` | `role` |
| `affiliations[]` | `affiliated-with` | the whole object |
| `tracks[]` | `includes-track` | `disc`, `number` |
| `setlist[]` | `performed-track` | `number` |
| `headliners[]` / `guestPerformers[]` | `headlined-by` / `guest-performer` | — |
| `relatedEntities[]` | `discusses` | — |
| `primaryArtist` / `label` / `parentOrg` / `organizer` / `belongToUniverse` | the field name itself | — |

The internal `add(target, type, extra)` silently skips an empty target, so broken links can only be surfaced by the audit script calling `resolveEntity(edge.target)` on every edge and checking for a miss.

## Schema v2 field validation rules

### Factory structure

`createEntitySchema(z)` is assembled in four steps: define the internal types (`id`, `text`, `date`, `url`, `roles`, `lifecycle`, `relations`, `affiliations`, `track`); aggregate the shared fields with `base`; use `entity(type, fields)` to merge the `entityType` literal with the type-specific fields and apply `.strict()` (undeclared fields are rejected outright); then combine them with `z.discriminatedUnion('entityType', 11 branches)` and attach `superRefine`. The discriminated union picks a branch once by `entityType`; `superRefine` accumulates problems with `addIssue` without aborting parsing, and everything is collected into `error.issues`.

### Common field validation table

| Field | Type | Validation constraints |
| --- | --- | --- |
| `schemaVersion` | literal | must be `2`, otherwise the entry is skipped by the registry |
| `id` | string | lowercase alphanumerics and segment hyphens |
| `locale` | enum | `zh` / `ja` / `en` / `zh-tw` / `zh-hk` |
| `name` / `title` | string(min 1) | at least one must be present, otherwise `An entity requires a name or title` |
| `romanizedName` / `ruby` / `summary` / `tags` / `aliases` | string / string[] | optional; `aliases` feeds `legacyRoutes` |
| `relations` | array | `type` taken from the `authorableRelations` keys, `target` is an id, start and end are date |
| `sources` | strict object array | `title` required, `url` is a url, `publishedAt` is a date |
| `presentation` | object | `image` is a url; `theme.accentColor` required; `group` and `slot` of `morphing` required |
| `officialLinks` / `seo` | array / object | `officialLinks[].url` required; `seo` contains `titleOverride`, `description`, `image`, `keywords` and `noindex` (`image` is not url-validated) |
| `license` | object | `code` ∈ `CC-BY-NC-SA-4.0` / `CC-BY-NC-SA-3.0-CN` / `rights-reserved` / `authorized-use` |
| `contentStatus` | enum | `stub` / `published`; absent is treated as non-stub |
| `classification` | strict object | `primary`, `additional[]` and `group` are all ids |

Base validators: `date` only accepts the three precisions `YYYY`, `YYYY-MM` and `YYYY-MM-DD`; `url` accepts an absolute `http` / `https` address or a site path starting with a single slash; `roles` is a 13-value enum (`virtual-singer`, `singer-songwriter`, `vocalist`, `composer`, `lyricist`, `arranger`, `producer`, `illustrator`, `visual-director`, `scenario-writer`, `virtual-group`, `software-voice`, `mixer`), consistent with `src/data/taxonomy/roles.yml`. Composite structures: `lifecycle` requires `activity` ∈ `active` / `hiatus` / `ended` / `unknown` and optionally has `archive` (`mode` ∈ `none` / `permanent`); each `affiliations` item requires `organization` and `current`; `track` contains `songId`, `title`, `disc`, `number`, `artist`, `duration` and `legacySongId`; `researchImport` requires `source`, `sha256` and `importedAt` in full.

### Type-specific fields per entity type

- `person` / `virtual-avatar` / `unit`: required `name`, `romanizedName`, `roles` (≥1) and `lifecycle`, optional `affiliations`; all three share the same field object and differ only in the discriminator literal and the navigation grouping.
- `software-voice`: required `name`, `romanizedName`, `voiceEngines` and `relations`, optional `commercialLicense`, `roles` and `lifecycle`; making `relations` required lets `superRefine` call `.some()` directly.
- `work-track`: required `title`, `romanizedTitle`, `performers` and `credits`, optional `releaseDate`, `duration`, `genres`, `media` and `lyricsSources`; `duration` is shaped like `m:ss`, and `credits` requires `role` plus at least one of `entity` and `name`, otherwise `Credit requires entity or name` is reported.
- `work-release`: required `title`, `releaseType` and `tracks`, optional `releaseDate`, `primaryArtist`, `label`, `catalogNumber` and `editions`; `releaseType` ∈ `album` / `ep` / `single` / `soundtrack` / `live-album`.
- `project`: everything optional, including `status` (`active` / `completed` / `frozen`), `subProjects` and `releaseDate`.
- `organization`: required `orgType` (`parent-company` / `creative-studio` / `creative-network` / `record-label` / `platform`), optional `parentOrg`.
- `live-event`: required `eventType` (`oneman-live` / `joint-live` / `xr-sinka-live` / `exhibition` / `event`) and `headliners`, optional `dateRange` (`start` required), `venue`, `guestPerformers`, `organizer` and `setlist`.
- `lore-concept`: required `loreCategory` (`glossary-term` / `fictional-resident` / `geography` / `concept`), optional `belongToUniverse`.
- `editorial-article`: required `title` and `articleCategory` (`business` / `art-philosophy` / `profile` / `infrastructure` / `archival`), optional `author`, `publishDate` and `relatedEntities`.

### superRefine cross-field rules

| Rule | Trigger condition | message |
| --- | --- | --- |
| Published-state required fields | When `contentStatus !== 'stub'` (including when absent), check `releaseDate` / `status` / `dateRange` / `author` plus `publishDate` per type | `Required for published entries` |
| Valid primary category | `classification.primary` must hit `navigationCategories` and its `types` must contain the current `entityType`; the only relaxation is `groups` when `group` exists and the type is `person` / `virtual-avatar` | `Unknown or incompatible primary category` |
| Additional category whitelist | Each `additional` item must belong to `classificationNodeIds`, or appear as a `group-` prefix plus a safe ID | `Unknown classification node: <id>` |
| Group semantics | When `group` exists the type must be `person` / `virtual-avatar`, and `primary` must be absent or equal to `groups` | `A member folder requires a person/avatar and groups primary category` |
| Group requires a membership relation | `relations` must contain an item with `member-of` whose `target` equals that group | `Primary group requires an explicit member-of relation` |
| Name fallback | Both `name` and `title` are missing | `An entity requires a name or title` |
| Voice source required | The `relations` of `software-voice` must contain `based-on-voice` | `Voice source required` |

The issue paths are, in order, `[key]`, `['classification','primary']`, `['classification','additional']`, `['classification','group']` (the latter two), `['name']` and `['relations']`. `classificationNodeIds` comes from the static classification tree and does not include the runtime-injected `group-{unitId}` branches, which is why `additional` must additionally accept the `group-` prefix.

## Site configuration and classification map

### The site collection

`src/content/site/{locale}.json` exists once per language. Its top level is `locale`, `defaultLocale`, `translationKey`, `supportedLocales` (`code`, `label`, `shortLabel`), `navItems` (`label` plus an `href` starting with `/`), `hero`, `sections` (`about` / `database` / `log` / `songs` / `albums`), `footer` (`tagline`, `links`, `disclaimer`, `copyright` and a nested `license` whose `deedHref` must start with `http`), and the optional `socialContact` / `liveEvents` (`weekdays` has a fixed length of 7) / `aiChat` (`thinkingPhrases` and `quickPrompts` have at least 1 item). The site-level URL validator accepts a site path starting with a single slash, or an absolute address that `new URL()` can parse and whose protocol is `http` / `https`; `site` does not declare `seo`, so it is not the same schema as `entitySchema`'s `titleOverride`. In `announcements`, `pinned` and `draft` default to `false` and `autoOpen` defaults to `true`; `editGuide.translationKey` is the literal `edit-guide`, with `tasks` fixed at 4 items and `lessons` fixed at 6; the `contentLicense` shared by `logs` and `announcements` requires `attribution`, `sourceTitle`, `sourceUrl` and `modifications` in full when `code` is `CC-BY-NC-SA-3.0-CN`.

### classification-map.json

`src/data/classification-map.json` is the only recognised authoritative classification data source for the whole site. Its top level is `source`, `tree` and `articles` (id, title, category triples). Optional node fields: `id` (a lowercase safe segment used for exact matching and route generation), `labels` (three languages), `code`, `category` (mapped to a navigation category id), `ids` (entities that belong directly), `overviewIds` (overview entities, used to group members under a combined entry), `children`, `releaseType` and `eventTypes`.

| Top-level id | code | category | Children |
| --- | --- | --- | --- |
| `people` | 1.1 | — | `solo` (12 ids), `groups`, `creators`, `staff` |
| `isotopes` | 1.2 | `isotopes` | — |
| `music` | 1.3 | — | `songs`, `releases` (5 `releaseType` children) |
| `projects` | 1.4 | `projects` | `city-project`, `girls-revolution`, `isotope-project`, `unknown-projects` |
| `lives` | 1.5 | `lives` | `flagship-lives`, `community-events`, `exhibitions` |
| `organizations` | 1.6 | `organizations` | `parent-companies`, `creative-studios`, `creative-network`, `record-network` |
| `lore` | 1.7 | `lore` | `universe`, `glossary` (4 subcategories), `characters` |

Two bridges: the five children of `releases` connect to `work-release.releaseType` through `releaseType` (`album`→`studio-albums`, `ep`→`eps`, `single`→`singles`, `soundtrack`→`soundtracks`, `live-album`→`live-recordings`); the children of `lives` connect to `live-event.eventType` through `eventTypes`. The branches under `groups` are shaped like `group-{unitId}`, with `overviewIds` pointing at the combined overview and `ids` listing the members.

### navigation-categories.json and classificationRules

There are 11 top-level navigation categories, with the fields `id`, `path`, `labels`, `types`, plus optional `roles` and `discover`:

| id | path | types | roles |
| --- | --- | --- | --- |
| `solo` | `artists/solo` | person, virtual-avatar | virtual-singer, singer-songwriter, vocalist |
| `groups` | `artists/groups` | unit | — |
| `creators` | `creators` | person, virtual-avatar | composer, lyricist, arranger |
| `staff` | `staff` | person | producer, illustrator, visual-director, scenario-writer |
| `isotopes` | `isotopes` | software-voice | — |
| `songs` | `music/songs` | work-track | — (`discover: true`) |
| `releases` | `music/albums` | work-release | — |
| `projects` | `projects` | project | — |
| `lives` | `lives` | live-event | — |
| `organizations` | `studios` | organization | — |
| `lore` | `lore` | lore-concept | — |

`src/lib/classificationRules.mjs` merges the two JSON files into runtime rules:

1. `navigationCategories` is a shallow copy of the navigation categories with `featured` injected: it looks in the flattened classification tree for a node whose `category` equals that category id, taking its `ids` on a hit, otherwise flattening the `overviewIds` of its `children`; hence `solo.featured` is the 12 artist ids.
2. `memberNavigationGroup(data)`: returns `classification.group` directly when it exists; otherwise returns `undefined` when `primary` exists and is not `groups`, or when the id appears in some category's `featured`; otherwise it searches the `groups` branch by `ids` and returns `overviewIds[0]`.
3. `primaryNavigationCategory(data)` has a four-level fallback: exact hit on `classification.primary` → hit on `featured` → return the `groups` category when `memberNavigationGroup` has a value → hit on `matchesType`.
4. `matchesType` requires `types` to contain `entityType`, and that the category either declares no `roles` or that the entity's `roles` intersect with them; `inNavigationCategory` additionally accepts `classification.additional` containing that category id; `classificationNodeIds` exports every node id of the static tree.

### classificationTree and dynamic branches

`src/lib/classificationTree.mjs` exports `classificationTree`, `classificationArticles`, `classificationLabel`, `flattenClassification`, `buildClassificationTree`, `classificationEntries` and `classificationCopy`. `buildClassificationTree(registry, locale)` caches with `WeakMap(registry) → Map(locale)`, first `structuredClone`s the static tree, then fills in a branch under `groups` for every `unit` (reusing an existing branch whose `overviewIds` contains that unit, otherwise appending a new branch whose id is `group-` plus the unit id), writes `groupEntity` and unions `ids` with "all entities pointing at that unit through `member-of`"; `flattenClassification` flattens recursively so that the audit script can build the `nodeIds` whitelist. `classificationEntries(registry, node, locale)` aggregates the node's own `overviewIds` and `ids`, the recursive results of its children, the `categoryEntities` of `node.category` (only when the category's `discover` is true, or the entity's `primary` equals that category, or `additional` contains that node id), every `work-release` matching `releaseType` and every `live-event` matching `eventTypes`; `categoryEntities` in `src/lib/entityNavigation.mjs` sorts at three levels: `featured` index (999 on a miss) → `presentation.sortOrder` (999 by default) → name `localeCompare`.

## Entity registry construction and the route generation chain

### Module layering

`entityContract.mjs` (leaf node, browser-safe) → `entityModel.mjs` (`entityRoute`, `entityEdges`, and re-exports the contract) → `entityRegistryCore.mjs` (indexes, fallback resolution, bidirectional edges, legacy routes); `classificationRules.mjs`, `classificationTree.mjs` and `entityNavigation.mjs` provide classification decisions, the classification tree and ordering; `entityRegistry.mjs` is the only I/O boundary, and `entityDraftRegistry.mjs` is the preview overlay. Dependencies are one-directional, so tests can feed a minimal entries array straight into `createEntityRegistry`.

### The getEntityRegistry scan chain

1. In production, return immediately when `cached` exists; if `pending` exists, reuse the same Promise to prevent concurrent duplicate scans.
2. Recursively `walk` to list every file under `src/content`.
3. Filter: the collection prefix must belong to `new Set(entityCollections)`, and the path must end with `zh.md`, `ja.md` or `en.md`.
4. Signature: a fixed string in production; otherwise `stat` every source file plus `src/data/entity-redirects.json` and join the absolute path, `mtimeMs` and `size` with `|`; return `cached` when the signature is unchanged.
5. Read each file as UTF-8 and extract the metadata with a frontmatter regex ("optional BOM + leading `---`, ending at the next `---`", throwing `Missing frontmatter <filePath>` when absent); `YAML.parse` yields `data`, and everything after it is `body`; then parse the redirect table, call `createEntityRegistry(entries, redirects)`, update `cached` and `signature`, and clear `pending` in `finally`.

```text
getEntityRegistry -> walk(src/content) -> collection prefix and zh|ja|en filter -> mtime/size signature -> YAML frontmatter parsing -> createEntityRegistry -> entityEdges builds outgoing/incoming -> resolveEntity / list / entityRoute
```

Boundary conditions: the registry only loads `zh`, `ja` and `en`; `zh-tw` and `zh-hk` are converted on the fly by `resolveEntity`, which calls `convertChineseContentValue` when the requested locale starts with `zh-` and the source is `zh`, and `entityBody(entry)` applies `convertChineseMarkdown` to the body of Chinese variants; path filtering splits on forward slashes, which implies a POSIX assumption (CI runs on `ubuntu-latest`, so calling it directly on Windows locally will not match any file); the cache is only valid within the process, and new directories outside the whitelist are silently missed.

### createEntityRegistry indexes and API

`createEntityRegistry(entries, redirects)` builds three Maps — `entities`, `incoming` and `outgoing` — plus `routes`, initialised from the redirect table: it skips entries whose `schemaVersion !== 2`, groups them by `data.id` and stores entries per locale within each group, throwing `Duplicate entity <id>/<locale>` for a duplicate id and locale; then for each group it takes the `zh` entry (or the first one when there is none), calls `entityEdges`, writes the edges into `outgoing` and appends them to `incoming` by `edge.target`; legacy routes come from `data.legacy` and `data.aliases` (used directly when they start with `/`, otherwise passed to `entityRoute` with the alias as the id).

| Member | Behaviour |
| --- | --- |
| `entities` / `legacyRoutes` | two-level Map of id → locale → entry; legacy route → current id |
| `resolveEntity(id, locale)` / `resolveEntityUrl` | see the fallback strategy below; the latter returns its `url` |
| `getIncomingRelations` / `getOutgoingRelations` / `getRelations(id)` | raw edge arrays; `getRelations` swaps source and target for incoming edges, maps the type through `authorableRelations` and marks them `inverse: true` |
| `list(locale)` | a flat entity array expanded by id |
| `morphs(id, locale)` | aggregates entities sharing the same `presentation.morphing.group`, sorted by `order` (999 by default) and then by id |

The `resolveEntity` fallback order: when `entities` has no such id, look up `src/data/article-legacy.json`, first matching id plus the requested locale and then id plus `zh`; on a hit return a synthetic entry whose `entityType` is forced to `editorial-article`, whose `body` is empty and whose URL is shaped like `/{locale}/articles/read/{id}/`, and return `undefined` when there is still no hit; within a group take the requested locale → `zh` → the first entry in the group, applying `convertChineseContentValue` to `data` when the requested locale starts with `zh-` and the source is `zh`; finally attach `sourceLocale`, `requestedLocale`, `fallback` and the `url` obtained by prefixing `entityRoute` with the locale.

### entityRoute precedence

`entityRoute(data)` is the only function that determines the front-end URL: `editorial-article` goes to `/articles/{articleCategory}/{id}/`; a `memberNavigationGroup` hit goes to `/database/artists/groups/{group}/members/{id}/`; a `primaryNavigationCategory` hit goes to `/database/{category.path}/{id}/` (for example `/database/artists/solo/{id}/`, `/database/music/songs/{id}/`, `/database/studios/{id}/`); if none applies it throws `No navigation category for <id>`.

### Preview overlay and consumers

`entityDraftRegistry(registry, data, body)` wraps the registry with the decorator pattern: it returns it unchanged when `schemaVersion !== 2`, when `id` or `locale` is missing, or when `entityRoute` throws; otherwise it overrides `resolveEntity`, `resolveEntityUrl` and `list`, returning draft data for a matching id and replacing an existing entry in `list` or appending a new one. `EntityCatalog.astro`, `EntityArticle.astro`, `contentSource.mjs` and `[locale]/game-index.json.ts` all call `await getEntityRegistry()` directly, using `entityLocales` to generate multilingual static paths, `list(locale)` to build catalogues and `getOutgoingRelations(id)` to produce relation snapshots; `resolveEntity` returns `undefined` in three cases — the ID has not been created yet, the legacy article has been deleted, or the redirect table still holds a deleted URL — so call sites must degrade on their own.

## Content integrity audit

### Entry point and stages

The audit entry point is `pnpm validate:content` (`node scripts/validate-content.mjs`), chained by `prebuild` ahead of `astro build`; `src/content.config.ts` attaches `entitySchema` to each collection, so Astro's collection validation also takes effect at build time. `loadTaxonomy(name)` reads the `values` array of `src/data/taxonomy/{name}.yml`, and the six dictionaries are `genres`, `roles`, `tracks`, `event-types`, `gallery-tags` and `forms`. The script finally writes `docs/v3/reports/validation.json` and sets `process.exitCode = errors.length ? 1 : 0`; a non-zero error count breaks CI, while `warnings` do not block the build.

```text
prebuild -> validate-content -> getEntityRegistry -> buildClassificationTree and flatten -> six-dictionary Set -> schema.safeParse and cross-entity checks -> event and gallery validation -> body SHA-256 audit -> docs/v3/reports/validation.json -> exitCode
```

### Entity-level checks

| Check | How it is decided | Error message |
| --- | --- | --- |
| Chinese source exists | `group.has('zh')` | `<id>: missing zh source` |
| Classification consistent across languages | Each locale's `classification` is serialised and compared against the zh canonical | `<id>/<locale>: classification must match zh canonical metadata` |
| Schema validation | `schema.safeParse(e.data)`, outputting each issue | `<id>/<locale>: <path> <message>` |
| roles / genres dictionaries | Each value is looked up in the corresponding `Set` | `<id>: unknown role <role>` / `<id>: unknown genre <genre>` |
| Edge target exists | `r.resolveEntity(edge.target)` returns nothing | `<id>: missing target <target>` |
| Additional classification node | `nodeIds.has(category)` | `<id>: missing classification node <category>` |
| Group resolves to a unit | The `entityType` of the resolved group is `unit` | `<id>: primary group must resolve to a unit` |
| Body wiki links | `matchAll` scans double-bracket wiki links (optionally with a `\|` alias); the target must resolve | `<id>: broken WikiLink <target>` |

Cross-language classification consistency is especially important: translations must not alter `classification` on their own, otherwise the same entity would land in different directories or navigation in different languages.

### Event, gallery and body audits

Events come from `loadFeatureData().events` in `src/lib/featureData.mjs` (`src/data/chronicle/`) and gallery items from `data.gallery` (`src/data/galleries/`), and they share the same id deduplication set as the entities: ids must be valid and unique; dates must pass `validDate` (a regex check followed by constructing with `Date.UTC` and reading back the UTC components, so an overflow is invalid and `2026-02-30` is rejected), `precision` must match the length of `date.start` (day 10, month 7, year 4), and `date.end` must be valid and not earlier than `start`; `tracks`, `eventTypes`, `tags` and `form` must hit the corresponding dictionaries, the entities in `related` must exist and `articles` must resolve to `editorial-article`; the gallery's `source.type` must belong to the seven-value whitelist (`official-site`, `official-artbook`, `official-x`, `art-exhibition`, `product-packaging`, `game-client-extract`, `bd-bonus-booklet`) and provide `url` or `title` plus `page`, and a local `image.src` path is probed with `access('public' + src)`, reporting `Missing local image` when it is absent. The body audit reads the `moves` of `docs/v3/reports/content-layout.json` to resolve the current real path, then compares the SHA-256 of the original body — the part before the `V3 RESEARCH SUPPLEMENT` separator comment — against `docs/v3/reports/migration-report.json`, reporting `Original body changed <path>` on a mismatch and incrementing `preserved` on a match; the whole logic is wrapped in try/catch and any exception is recorded as `Migration audit unavailable`, which guarantees "append only, no silent rewriting of historical bodies".

## Contract tests and the new-entry workflow

`tests/classification-map.test.mjs` and `tests/v3-release-contract.test.mjs` freeze the directory conventions into assertions: exactly 7 pillars at the top level, every `ids` and `overviewIds` resolvable, `solo` containing exactly the 12 approved ids, `filePath` ending with `entitySourcePath(data)`, every language id matching zh, URLs starting with the locale prefix and mutually unique, all outgoing edge targets resolvable, more than 1000 `legacyRoutes` all resolvable, invalid dates and `javascript:` / `data:` links rejected, and every `entityCollections` member using `metadataOnlyGlob`; run `pnpm test` before changing the classification map or the schema.

The order for adding a new entry: register the id in the classification map → write `zh.md` in the derived directory (at least `schemaVersion: 2`, `id`, `entityType`, `locale`, and `name` or `title`; humanoid entities additionally need `romanizedName`, `roles` and `lifecycle`) → fill in `classification`, `relations`, `contentStatus` and the published-state required fields → add `ja.md` and `en.md` (traditional Chinese is generated by `pnpm i18n:generate`) → preview with `node scripts/v3/organize-content.mjs` and then apply with `--apply` → run `pnpm validate:content` and fix the `errors` in `docs/v3/reports/validation.json`.

Further reading: overall layering in `/en/docs/repowiki/architecture-overview/`; dictionaries and chronicle data in `/en/docs/repowiki/taxonomy-and-chronicle-data/`; the reader and multilingual rendering in `/en/docs/repowiki/reader-and-i18n-pipeline/`; search indexes in `/en/docs/repowiki/search-and-index-shards/`; the build toolchain in `/en/docs/repowiki/build-and-quality-toolchain/`.
