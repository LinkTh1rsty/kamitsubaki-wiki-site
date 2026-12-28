---
book: repowiki
chapter: community-events-and-nearby
locale: en
order: 8
title: "Community activities, the official calendar and the Nearby map"
summary: "Follow live event data, status rules and caching through the calendar and community routes, then examine the fork's map adapters, group directory and location privacy model."
---

> The official calendar consumes `/v1/events`. Community activities use a separate backend with dynamic detail pages and a sitemap. The Nearby map, same-origin map proxy and group administration are extensions in the personal fork.

## Activity and event data

### Module responsibilities

| Module | Responsibility | Interfaces and dependencies |
| --- | --- | --- |
| `src/lib/liveEventsClient.js` | Normalizes payloads, derives dates and statuses, and manages cache records | `Intl`, `URL`, caller-provided storage |
| `src/lib/calendarMonth.js` | UTC date utilities and mounting for month and agenda views | `@fullcalendar/core`, `daygrid`, `list` |
| `src/lib/activityCenterState.mjs` | Parses URL state, computes date windows and filters past activities | `readActivityState`, `activityRange`, `transitionActivity`, `pastActivities` |
| `src/lib/activityClient.js` | Fetches and caches activities, builds cards and ICS links, and records impressions | `getActivities`, `cachedActivities`, `activityCard`, `nextDeadline`, `trackActivity`, `observeActivities` |
| `src/scripts/liveEvents.js` | Polls for live events and displays up to four in visitor and Tokyo time | `liveEventsClient.js`, `loadingStatus.mjs` |
| `src/scripts/eventsCalendar.js` and `src/scripts/communityCalendar.js` | Load official events and community calendar data and synchronize grid and list views | `CalendarMonth.astro`, `calendarMonth.css`, `calendarMonthRange` |
| `src/scripts/activityCenter.js` | Runs the activity center and manages source, month, view, selected day, filters and request state | `initActivityCenter`, FullCalendar, `activityClient.js` |
| `functions/_shared/communityPage.mjs` | Renders detail pages and fallbacks, handles Markdown and safe links, and produces SEO metadata and a sitemap | `micromark`, `gfm()`, `activityPresentation.mjs`, `traditionalChinese.mjs` |

### Event records and time-based status

`normalizeEventsPayload(payload)` accepts an array or `{events: [...]}`. Other shapes throw `TypeError`. Invalid rows are dropped, and valid records are sorted by ascending `Date.parse(startAt)`.

| Input | Normalization rule |
| --- | --- |
| `id`, `title` | Coerce the ID to a string, using the start timestamp and index as a fallback. Trim the title and discard rows with an empty title |
| `artist`, `location` | Trim strings and replace other values with an empty string |
| `startAt`, `endAt` | Drop the record if `startAt` is invalid. An invalid `endAt` becomes `undefined` |
| `allDay`, `status` | Only Boolean `true` marks an all-day event. Keep `live`, `upcoming`, `ended` and `cancelled`. Default to `upcoming` |
| `url` | `isSafeHttpUrl()` accepts `http:` and `https:`, clearing invalid values |

`resolveEventStatus(event, now)` first preserves `cancelled` and returns `upcoming` for an invalid start. For all-day events, `getJapanDateKey` compares the date with today in Tokyo and returns `upcoming`, `live` or `ended` for future, current or past days. Timed events are `upcoming` before the start, `live` in `[startAt, liveUntil)` and `ended` afterward. `liveUntil` uses a valid `endAt` or the start plus `LIVE_STATUS_DEFAULT_DURATION_MS` (six hours). Activity cards have separate badges for `ongoing`, `ended`, `cancelled` and `postponed`. Schedule `kind` may be `timed`, `allDay` or `undated`, which affects date display and calendar export.

### Time helpers and caching

`LIVE_EVENTS_TIME_ZONE` is `Asia/Tokyo`. `getJapanDateKey` builds a `YYYY-MM-DD` date from `Intl.DateTimeFormat('en-CA')` date parts. `getEventDateKey` applies it to `startAt`. `formatEventTime` shows Tokyo `HH:mm` or `allDayLabel`. `formatEventDateTime` includes month and day and accepts a time zone. `getVisitorTimeZone` falls back to `UTC`, and `formatUtcOffset` produces `GMT±HH:MM`. `buildEventsUrl` strips trailing slashes, adds `/v1/events` and passes nonempty query values.

| Aspect | Live events cache | Activity center cache |
| --- | --- | --- |
| Keys | `kamitsubaki-live-events:v1` plus encoded `apiBase`, `locale` and `date`. A trailing slash is immaterial | `activity-center:v1:*` |
| Writes | `writeLiveEventsCache` stores `{version: 1, savedAt, events}` and returns `false` on failure | `getActivities` stores snapshots after success, capped at 24 entries and a maximum age of 24 hours |
| Reads and fallback | `readLiveEventsCache` validates version, timestamp and event rows. Corrupt, missing or inaccessible entries return `null` | On errors other than `AbortError`, a snapshot hit returns `{stale: true, available: true, fetchedAt}` |

1. The widget reads the cache before fetching. Success normalizes and refreshes the view. Failure uses a snapshot or clears the list and shows an error if no snapshot is available.
2. The `finally` block restores scheduling at `LIVE_EVENTS_POLL_INTERVAL` (30 seconds). Polling pauses while the page is hidden.

### Calendar rendering

UTC noon (`T12:00:00Z`) anchors date arithmetic. `addCalendarDays` moves in 86400000 ms increments and returns the ISO date. `shiftCalendarMonth` uses `setUTCMonth` on the first day. `calendarMonthRange` defaults to the current month. With `includeOutside`, it aligns to `weekStartsOn` and returns an inclusive 42-day `{from,to}`.

1. `CalendarMonth.astro` emits `[data-events-calendar-grid]` for the official calendar and `[data-calendar-grid]` for the community calendar. `activityCenter.js` mounts the activity center's own `[data-activity-native]` grid.
2. `eventsCalendar.js` fetches `from/to` data and maps normalized events to `{id, startDate, endDate}` using Tokyo date keys. Grid and list share the selected date.
3. `renderCalendarMonth` loads core and daygrid lazily and exits if `generation` changes or the container detaches. Each date groups by `groupId` or `id` and renders a button with `aria-pressed` and `aria-label`, up to two previews, and a `+N` count.
4. The month view uses `timeZone:'UTC'` and `initialView:'dayGridMonth'`. It disables the toolbar, built-in day headings, navigation and editing and keeps six weeks. Updates use `batchRendering`, `setOption` and `gotoDate`. Destruction increments `generation`, disconnects the `IntersectionObserver`, destroys the Calendar and clears its WeakMap entry.
5. `renderCalendarAgenda` keeps a separate `agendaInstances` map. It chooses `listDay` or `listMonth` depending on `selected`, aggregates same-day groups into all-day events, and passes `{group, day}` through `extendedProps` to `renderEntry`.

### Activity center state and query windows

| Field | Constraint |
| --- | --- |
| `source`, `month` | `official` or `community`, with the options supplying the default. The month must be a valid `YYYY-MM`, otherwise use the current month |
| `view`, `range` | `calendar` or `agenda`, with agenda as the mobile default. Accept `next`, `deadline` and `past`, defaulting to `month` |
| `date`, `deadlines`, `pastOffsetDays` | `date` accepts the `YYYY-MM-DD` form. `deadlines=0` disables deadlines. The offset uses a safe integer from 0 to 36500 rounded down to a multiple of 365 |

| Mode | Query window |
| --- | --- |
| `past` | `today-365-pastOffsetDays` through `today-pastOffsetDays-(pastOffsetDays?1:0)`. Each step back selects the adjacent window |
| `month` with a keyword | `today-270` to `today+90`, with keyword filtering on the backend |
| `next`, `deadline` | `today` through `today+29` |
| Default `month` | Start at the Monday on or before the first of the month and end at `from+41` |

`transitionActivity` returns a copy of the state. `calendar` restores month view, `agenda` preserves the selected day, `today` selects today, `prev` and `next-month` shift the month, and `older` increases the past offset by 365 up to its cap. Other ranges restore agenda view and clear the offset. `pastActivities` excludes undated, cancelled and postponed entries. It checks the end date for all-day events and uses `endAt` and the schedule time zone for timed events. It deduplicates by ID, checks that the end day falls in the window, and sorts by descending end day and time and ascending ID.

### Community details and dynamic sitemaps

`functions/[locale]/community/activities/[id].js` sends `apply` and `read` to `env.ASSETS.fetch` and other IDs to `renderCommunityPage(context, 'activity')`. The series entry point `series/[id].js` serves only `read` as a static asset.

| Stage | Contract |
| --- | --- |
| Parameters and API | Five allowed locales. IDs accept lowercase ASCII letters, digits and hyphens up to 100 characters. Origin precedence is `COMMUNITY_API_URL`, `PUBLIC_COMMUNITY_API_URL`, then `https://api.kamitsubaki.wiki` |
| Fetch and fallback | Request the activity or series with `Accept: application/json` and a 10-second timeout, checking `kind` and `title`. A 404 links back to the directory. A 503 also includes a retry link |
| Content and metadata | `micromark`, `gfm()` and `gfmHtml()` render with dangerous HTML and protocols disabled. External links receive `noopener noreferrer`, and activity links pass through `safeActivityUrl`. Traditional Chinese uses `convertChineseValue`. Templates update `data-community-document`, `data-community-content`, canonical, OG, Twitter, hreflang and `WebPage` JSON-LD |
| Points and links | Timed series points supply `startAt` to `data-community-local-time`. The view combines `doc.links`, `doc.sourceUrl`, `doc.organizerUrl` and an available series link. An activity gets an individual ICS link when `data.points` is nonempty and the schedule is other than `undated` |

`articleSitemap` calls `/api/articles/sitemap` for at most 100 pages. Article IDs are limited to 120 characters and source locales to `zh`, `ja` and `en`. Invalid rows are skipped. Chinese articles expand to three Chinese locales. `communitySitemap` calls `/api/community-activities/sitemap` for at most 200 pages, checks IDs of up to 100 characters and the `activity` or `series` kind, and expands each record to all five locales. Both paginate with `offset` until `nextOffset === null`. Other offsets must be strictly increasing integers. Eligible update dates provide `lastmod`. Failures return uncached 503 responses, while successful community XML is cached for 30 seconds.

### Activity API and troubleshooting

| Endpoint | Contract |
| --- | --- |
| `/v1/events` | GET with `from`, `to`, `date` and `locale`. Returns an array or `{events: [...]}` |
| `/api/activity-center` and `/api/activity-center/metrics` | GET returns `{items, points, undated, cache}` with date, keyword and location filters. Impressions and clicks use POST with `credentials:'omit'` and `keepalive:true` |
| `/api/community-activities/items/{id}` and `/api/community-activities/series/{id}` | GET returns activity or series detail |
| `/api/activity-center/official/items/{id}/calendar.ics`, `/api/community-activities/items/{id}/calendar.ics`, `/api/community-activities/calendar.ics` | GET with locale or filters, providing official single-event, community single-event, or community bulk subscriptions |

For empty month cells, inspect date windows and `entries`. If month changes leave old dates visible, check `gotoDate` and `generation`. For unexpected live status, inspect the time zone and `endAt`. For activity service errors, check the response status, `COMMUNITY_API_URL`, cache `fetchedAt` and sitemap offset. The live widget polls. `src/lib/aiStream.mjs` and the observer sidebar handle SSE parsing. See [Edge functions and APIs](/en/docs/repowiki/edge-functions-and-apis/).

## Location picker and Nearby map

### Location directory

`src/lib/communityLocationPicker.js` wraps Tom Select and exports `createCommunityLocationPicker`. It fetches countries, subdivisions, cities and time zone data from `/api/community-activities/locations` and returns `ready`, `set`, `read` and `destroy`. Choosing a country updates dependent choices. City search records an ID such as `city:64500`. Requests use a cache of up to 64 entries, a 15-second timeout and search throttling. `generation` and `cityGeneration` discard stale responses. Errors preserve input and offer retry. `locationPrecision` distinguishes `catalog`, `manual` and `pending`. The fork's community group editor also uses this picker.

### Nearby map coordinates and privacy (fork)

The client keeps map views and markers in WGS84. The AMap adapter converts GCJ-02 at the SDK boundary. `coords.mjs` uses Krasovsky 1940 offsets, iterates up to four times for the inverse, leaves coordinates outside the region unchanged, and validates coordinate ranges. Sharing sends a geohash cell (`CELL_PRECISION=7`, about 153 meters). The server stores the cell, center, accuracy, time and source. Public summaries include `cell`, `center`, `distanceM`, `accuracyM`, `updatedAt`, `approximate` and `online`. The UI presents distance at the quantized resolution, and raw device coordinates stay on the client.

`encodeGeohash` and `decodeGeohashCenter` encode the cell and decode its center. `geohashNeighbors` finds the 3×3 neighborhood, while `candidatePrefixes` picks four-, five- or six-character prefixes by radius. Prefix and time indexes on `nearby_shares` narrow candidates, then `haversineMeters` computes distances. Reads under `/api/nearby/*` filter by radius, and sharing submits a cell to the same API.

### Map adapters and same-origin proxy (fork)

`createMapController(options)` in `src/lib/nearby/map/index.mjs` loads maps through `PROVIDER_MODULES` (`amap`, `tianditu`, `google`). Auto mode follows the configured order. Options include `container`, `theme`, `view`, `providers`, `timeoutMs` (8000 by default), `storage`, `labels`, callbacks, `language` and `region`. `MapControllerError` reports `code`, `provider`, `reason`, `cause`, `providersTried` and `skippedProviders`. Runtime errors trigger failover to another adapter.

| Interface | Behavior |
| --- | --- |
| `getView`, `setView`, `fitBounds` | Read or write WGS84 center and zoom. A single point sets the center and caps zoom |
| `setTheme`, `renderMarkers`, `setActiveCell` | Synchronize theme, update projected points or clusters by diff, and highlight a cell |
| `setManualPickMode`, `switchProvider`, `destroy` | Manual picks return WGS84. Switching updates readiness and attribution. Destruction releases animations, observers and SDK listeners |
| `amap.mjs` | Loads the V2 SDK from `webapi.amap.com`, projects with `lngLatToContainer`, applies themes with `setMapStyle` and unifies move, zoom, drag and resize notifications |
| `google.mjs`, `tianditu.mjs` | Google loads with `loading=async`, projects via `OverlayView` and forwards `gm_authFailure` to the controller. Tianditu uses tile layers |

Within the shared `inflightLoad`, AMap checks `AMAP_READY_PATH` first. A 204 enables `window._AMapSecurityConfig.serviceHost` before loading the SDK. The Pages entry `functions/_AMapService/[[path]].js` delegates to `handleAmapService` in `src/lib/nearby/amapService.mjs`. The proxy requires a same-origin GET, an allowlisted path and one key matching `AMAP_JS_KEY`. The server supplies `jscode` from `AMAP_SECURITY_CODE`, handles redirects manually, times out after eight seconds, strips response cookies and sends `no-store`. The health check only verifies readiness. The browser uses `PUBLIC_AMAP_KEY`. `excludeLegacyMapSecret` removes the legacy `PUBLIC_AMAP_SECURITY_CODE` at build time.

### Group directory and review (fork)

Under `src/lib/communityGroups/`, `client.mjs` builds the `/api/community-groups` base URL, `http.mjs` handles CORS, routing, identity, errors and database availability, and `service.mjs` owns SQL. `list` handles status, NFKC search, counts and cursors. `facets` aggregates by country, subdivision and city, and `getItem` retrieves a public record. Edits use `save`, while review uses `reviewList`, `reviewDetail`, `decide` and `reply`, with version checks and operation deduplication on writes.

The `community_groups` table organizes records by `status`, `source_locale`, `translations_json`, platform and invite identifiers, join method, location hierarchy, tags, related entities and verification time. States include `published`, `stale` and `archived`. Navigation uses the country → subdivision → city facets. Division datasets are `public/maps/community-groups/cn.json` and `jp.json`. Supporting tables store revisions, review versions, events, messages and reports. The report proxy uses short-lived HMAC identifiers. The service deduplicates and rate limits reports before updating `stale_reports_count`. Domain errors include `version_conflict`, `duplicate_group`, `rate_limited`, `origin_not_allowed` and `unauthorized`.

### Runtime configuration and diagnosis (fork)

`nearby-service/worker.mjs` uses D1 and delegates map requests to `handleAmapService`. Groups use `COMMUNITY_GROUPS_DB` with a fallback to `NEARBY_DB`. `scripts/nearby-dev-server.mjs` shares HTTP handlers and adapters, uses `node:sqlite`, listens on `127.0.0.1:8788` by default and uses `.local/nearby-dev.sqlite`. Startup reads `NEARBY_DEV_HOST`, `NEARBY_DEV_PORT` and `NEARBY_DEV_DATABASE`, applies `nearby-service/migrations/0001_nearby.sql` and initializes the groups schema. `pnpm nearby:dev` starts the service and `pnpm nearby:dev:seed` loads fixtures. Astro proxies map requests with `NEARBY_DEV_SERVER=1`.

| Symptom | Diagnosis |
| --- | --- |
| Proxy returns 403/503 | Check the origin, `AMAP_JS_KEY` and server-side `AMAP_SECURITY_CODE`. A ready service answers 204 |
| Blank map or shifted points | Inspect container size, `providersTried`, SDK auth and failover. Check that projection conversion stays in the adapter |
| Empty groups or startup failure | Verify the directory, published revisions, SQLite migration, D1 ID and binding. Check `NEARBY_ALLOWED_ORIGINS` for cross-origin configuration |

See [Build and quality tooling](/en/docs/repowiki/build-and-quality-toolchain/) for the build differences between local and hosted environments.
