---
book: repowiki
chapter: build-and-quality-toolchain
locale: en
order: 10
title: "Build, deployment and quality checks"
summary: "Follow a Pages release from local preflight checks through artifact generation, testing, preview and troubleshooting."
---

> Each build stage checks a different artifact. A failure in an asset manifest, generated HTML or a production API address can be reproduced separately.

## Build overview

The `prebuild` lifecycle hook runs before `pnpm build` invokes Astro. It prepares dependent assets, validates content and generates the Traditional Chinese variants. The production entry point, `pnpm release:build`, also checks the Git baseline, runs tests, sets service URLs and audits the result. An ordinary CI build covers only part of that sequence.

```text
release-build.mjs
  -> generate-traditional-chinese.mjs -> run-tests.mjs -> check-ui-icons.mjs
  -> build-online.mjs -> pnpm build (prebuild -> astro build) -> dist
                      -> audit-online-build.mjs
```

Astro uses `output: 'static'`. See [edge functions](/en/docs/repowiki/edge-functions-and-apis/) for dynamic requests, the [entity registry](/en/docs/repowiki/content-model-and-registry/) for the input model, and [search shards](/en/docs/repowiki/search-and-index-shards/) for the generated index.

## Scripts and responsibilities

| Module | Responsibility and interface |
| --- | --- |
| `package.json` | Lifecycle hooks（`predev`, `prebuild`, `pretest`, `precheck`） |
| `.github/workflows/ci.yml` | Fourteen verification steps for PRs and the main development branches |
| `.github/workflows/sync-contributors.yml` | Scheduled sync of Git history and GitHub identities |
| `astro.config.mjs` | Configures static output, caches, ports, Astro integrations and Vite plugins |
| `scripts/release-build.mjs` | Coordinates four child processes and two baseline checks |
| `scripts/check-node-version.mjs` | Exports the pinned version and assertion: `requiredNodeVersion`, `assertNodeVersion` |
| `scripts/release-baseline.mjs` | Compares branch, remote and checkout state: `assertReleaseHead`, `checkReleaseBaseline` |
| `scripts/generate-traditional-chinese.mjs` | Generates Taiwan and Hong Kong variants from Simplified Chinese content and manuals |
| `scripts/run-tests.mjs` | Discovers and runs tests: `tests/*.test.mjs` |
| `scripts/check-ui-icons.mjs` | Checks source references against the icon registry: `siteIcons` |
| `scripts/build-online.mjs` / `scripts/audit-online-build.mjs` | Builds with production settings and checks HTML and file count |
| `scripts/workspace-boundary.mjs` | Dev middleware, CSP and diagnostic routes for an isolated workspace |
| `scripts/thumbnail-integration.mjs` / `scripts/generate-thumbnails.mjs` | Astro hooks drive generation of multi-width WebP assets and their manifest |
| `src/lib/imageAssets.mjs` | Selects a thumbnail for a page using the manifest |
| `scripts/dev-online.mjs` / `scripts/dev-tunnel.mjs` | Local preview against live APIs and an HTTPS tunnel |
| `scripts/validate-content.mjs` / `scripts/check-docs.mjs` | Validate entity relationships, gallery records, manuals and documentation links |
| `scripts/audit-pages-assets.mjs` | Measures file count and individual asset sizes |
| `scripts/audit-lyrics-timestamps.mjs` / `scripts/fetch-lyrics-timestamps.mjs` | Validate and collect synchronized lyrics |
| `scripts/search-index-integration.mjs` / `scripts/eval-search-harness.mjs` | Package search shards and evaluate queries |
| `scripts/sync-contributors.mjs` | Parses commit history, resolves identities and submits batches |
| `scripts/check-tiptap-compatibility.mjs` | Compares rendering before and after editor serialization |
| `scripts/sync-ui-tokens.mjs` | Synchronizes design token snapshots, fonts and version parameters |
| `scripts/v3/check-built-links.mjs` | Resolves internal links against the built file tree |

## Order of prebuild steps

The first twelve commands form an `&&` chain in `package.json`. A failure stops the process before Astro compiles the site. Run the first failing command on its own to reproduce the problem.

| Step | Command | Check or output |
| --- | --- | --- |
| 1 | `node scripts/check-node-version.mjs` | Compare the active Node runtime with the pin |
| 2 | `node scripts/sync-support-catalog.mjs` | Synchronize the support catalog in its writable destination |
| 3 | `node scripts/generate-support-qr.mjs --check` | Compare QR image dimensions and content |
| 4 | `node scripts/sync-traditional-definition.mjs` | Synchronize the Traditional Chinese conversion dictionary |
| 5 | `pnpm build:site-components` | Compile the shared UI components |
| 6 | `node scripts/build-game-ui.mjs` | Build the game UI assets |
| 7 | `pnpm build:editor` | Compile the editor plugins and workbench |
| 8 | `pnpm validate:content` | Validate content contracts and write the report |
| 9 | `pnpm i18n:generate` | Generate Traditional Chinese variants: `zh-tw`, `zh-hk` |
| 10 | `pnpm gallery:entities:check` | Check the gallery entity manifest |
| 11 | `pnpm gallery:imports:check` | Check the import manifest. Regenerate stale output with |
| 12 | `pnpm gallery:publication:check` | Check the publication manifest. Regenerate stale output with |
| 13 | `astro build` | After prebuild succeeds, the build script writes: `dist` |

## Runtime and workspace isolation

`assertNodeVersion(version = process.versions.node)` compares the active version with the trimmed contents of `.node-version`. A mismatch raises an error containing `required by .node-version`. On success, `checkNodeVersion()` prints `[node-runtime]` and `process.execPath`. CI checks after installation. The online build, release and contributor sync use the same check.

Vite installs `workspace-local-boundary` through `configureServer`. When the private flag is the string `true`, `workspaceAccountRegistry(process.env)` resolves the API, Wiki and Companion origins. Missing, invalid and duplicate origins have separate diagnostics.

| Constraint | Configuration and diagnostics |
| --- | --- |
| Isolation flags | `WORKSPACE_ISOLATED=true`, `PUBLIC_WORKSPACE_ISOLATED=true` |
| Required origins | `PUBLIC_WORKSPACE_API_ORIGIN`, `PUBLIC_WORKSPACE_WIKI_ORIGIN`, `PUBLIC_WORKSPACE_COMPANION_ORIGIN` → `Missing workspace origin` |
| Format | Use `http://127.0.0.1:port` without credentials, extra path, query or fragment: `Invalid workspace loopback origin` |
| Uniqueness | Three distinct origins: `Workspace service origins must be distinct` |
| Example ports | Wiki / Companion / API: 18000 / 18001 / 18002（integration: 18440 / 18444 / 18441） |

The middleware builds its CSP once and adds `X-Workspace-Environment: isolated-local`. Default and base URLs are same-origin and objects are disabled. The script policy admits inline code, eval and the API for development. Styles allow inline, fonts allow data, and images allow data, blob and registered origins. Media and workers may use self and blob. Connections include service origins and their WebSockets. Forms and frames use trusted origins. Tests check key directives for wildcards and broad `https:` allowances.

Poster, dashboard, version and announcement previews use in-memory state and `no-store`. A POST to `/__local__/dashboard/version` requires the `registry.wiki` origin. Activity and series GET requests in all five locales go to the API at `/__local__/render` plus the original path. A 404 or exception falls through to `next()`.

## Release builds and artifact audits

### Baseline checks and release metadata

After checking Node, `release-build.mjs` checks the baseline before and after its four child tasks when `CF_PAGES_BRANCH === 'main'` or `--production` is set. Each task runs via `spawnSync(process.execPath, args)` with inherited environment and standard streams. Failure exits with `result.status ?? 1`.

`assertReleaseHead` compares HEAD, remote main, build commit and branch. Git runs with `-c core.fsmonitor=false`. The branch comes from Pages or the current checkout, and the build commit from `CF_PAGES_COMMIT_SHA` or HEAD. The reference is read live with `git ls-remote origin refs/heads/main`, and `git status --porcelain` must be empty. The initial commit is saved and compared at completion. A change raises `Source changed during build.`; a match permits writing the release marker.

### Configuration overrides in build-online.mjs

The script copies `process.env`, replaces the keys below and runs `pnpm build`. After a successful build it imports `audit-online-build.mjs`. This keeps local fixture URLs out of production artifacts.

| Variable | Value |
| --- | --- |
| `PUBLIC_SITE_URL` | `https://kamitsubaki.wiki` |
| `PUBLIC_EDITOR_ENABLED` / `PUBLIC_EDITOR_LOCAL` | `true` / `false` |
| `PUBLIC_EDITOR_API_BASE`, `PUBLIC_ARTICLE_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_GALLERY_API_URL`, `PUBLIC_COMMUNITY_API_URL` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_AI_OBSERVER_API_BASE`, `PUBLIC_SUPPORT_API_BASE`, `PUBLIC_COLLABORATORS_API_BASE` | `https://api.kamitsubaki.wiki` |
| `PUBLIC_EVENTS_API_BASE` | `https://kamitsubaki-events-api.apikatsuwiki.workers.dev` |

### Audit assertions and preview mode

For each of five locales, the audit reads the editor, article submission page and ten workflow pages. The editor must enable submission, disable local mode, point at the live API and omit `ve-pr-unavailable`. Article submission must set `data-article-api`. The gallery, photo manager, classification, media, creator account, chronicle submission, activity list/application/reader and series reader must all have the expected `data-api`. API attributes cannot use loopback addresses. The Simplified Chinese home page must omit editor scripts and the editor page must load `/_editor/workbench.js`. Finally, more than 20,000 files under `dist` fails the audit.

Use `pnpm build:online` on a feature branch to exercise the audit alone. Direct invocation of the release script outside production mode skips the baseline. Production mode requires a clean main matching the remote.

## Environment and configuration

| Configuration | Consumer and default |
| --- | --- |
| `.node-version`, `engines.node`, `packageManager` | Node 24.22.1（≥24.22.1, <25）, `pnpm@11.1.1` |
| `CF_PAGES_BRANCH`, `CF_PAGES_COMMIT_SHA`, `--production`, `--final` | Select release mode, source commit and final baseline check |
| `PUBLIC_SITE_URL`, `NODE_ENV` | Astro first reads the site URL from the process, then `loadEnv` (production by default), then `productionOrigin` |
| `WIKI_ASTRO_CACHE_DIR`, `VITE_CACHE_DIR` | Separate Astro and Vite cache directories for concurrent instances |
| `ONLINE_INTEGRATION`, `PORT`, `allowedHosts` | Online mode reserves port 4322. The tunnel script defaults to 4321. Vite allows the host `dev.kamitsubaki.wiki` |
| `KAMITSUBAKI_DEV_TUNNEL_TOKEN_FILE` | Defaults to the token file in the user home directory: `.cloudflared/kamitsubaki-local-dev.token` |
| `PAGES_MAX_FILES`, `CLOUDFLARE_PAGES_MAX_ASSET_BYTES` | Asset audit file-count setting and per-file size constant, defaulting to 20,000 and 25 MiB |
| `WIKI_BACKEND_CHECKOUT` | Optional backend checkout. Otherwise try adjacent backend and kamitsubaki-wiki-site-backend directories |
| `CONTRIBUTORS_API_BASE`, `CONTRIBUTORS_COMMIT_BASE_URL`, `CONTRIBUTOR_SYNC_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPOSITORY` | Contributor sync endpoint, commit URLs, authentication and identity resolution |
| `PUBLIC_GALLERY_R2_URL` | Public base URL for gallery media |

## Build outputs

| Location | Contents and consumer |
| --- | --- |
| `dist` | Static HTML, CSS, JS and public images for five locales, served by Pages |
| `.local/release-start.json` / `dist/.well-known/wiki-release.json` | Starting commit and production marker (version, commit, branch, builtAt, includes) |
| `docs/v3/reports/validation.json` | Content validation report with errors and warnings |
| `public/thumbnails/<hash>-<width>.webp` | Multiple sizes derived from an original image |
| `.cache/image-thumbnails/manifest.json` | Manifest shared by the build and page renderer |
| `node_modules/.astro/kamitsubaki-thumbs/` | Persistent cache: `manifest.json`, `files/` |
| `public/_editor/workbench.js` | Dedicated bundle for editing pages |
| `public/ui-tokens.css` | The first 12 SHA-256 digits of the CSS version the URL in two game HTML files |
| `public/_routes.json`, `public/_headers` | Functions routing and Pages response headers |
| `node_modules/.vite-online` | Dedicated Vite cache for online integration preview |

A static deployment has no resident SSR process. Initialize browser objects, SSE, WebSockets and heavy interactive modules in client entry points or after interaction. This avoids browser dependencies during builds and keeps editor assets off reading pages.

## Cloudflare Pages and previews

Pages serves static files. `public/_routes.json` directs Pagefind fragments, dynamic article and community sitemaps, article readers, activities and series to Functions. Extended branches also provide Nearby and an AMap proxy. Their routes, bindings and dev proxy settings depend on the deployed branch. The Vite proxy on this baseline is `visualExplorerProxy()`.

On the extended branch, the AMap proxy reads `AMAP_JS_KEY` and `AMAP_SECURITY_CODE` from runtime bindings. It validates the origin and public key, then sets `jscode` on permitted upstream routes. A successful readiness check returns 204, a non-GET request returns 405, an invalid origin or key returns 403, and an unknown route returns 404. Upstream redirects become 502 responses. Location and Set-Cookie are withheld. Check the page’s `PUBLIC_AMAP_KEY` separately from the Worker bindings when diagnosing a deployment.

| Entry point | Behavior |
| --- | --- |
| `pnpm dev` / `pnpm preview` | Run the local development server / inspect the built site |
| `pnpm dev:editor` | Run the local editor on 4358 with its own configuration: `astro.editor.config.mjs` |
| `pnpm dev:online` | Use live services and disable local editor mode at `127.0.0.1:4322`, with a separate cache and forwarding of SIGINT, SIGTERM and exit codes |
| `pnpm dev:tunnel` / `pnpm dev:https` | Run the tunnel alone, or use `--with-astro` to reuse a listening Astro port or start a server |

The tunnel launcher looks for cloudflared under Homebrew, /usr/local and then PATH. A missing token file prints a recovery command and exits with status 1. By default the Wiki dev host maps to 4321 and the Companion dev host to 4322. The asset audit, `auditPagesAssets(outputDirectory, options)`, groups results by top-level directory, lists the largest files, warns near the limit and sets exit code 1 when a limit is exceeded.

## Thumbnails and Astro integration

Astro registers `thumbnails()`, `searchIndex()` and `pagefind()` in `integrations`. The thumbnail plugin, `wiki-static-thumbnails`, follows this lifecycle.

| Hook | Action |
| --- | --- |
| `astro:config:setup` | Resolve the root with `fileURLToPath(config.root)` and await `generateThumbnails({ root, log })` |
| `astro:server:setup` | Watch add, change and unlink under public/images. Debounce for 350 ms, serialize regeneration, send full-reload on success and log failures |
| `server.httpServer` → `close` | Clear the timer and remove all three listeners |

The generator recursively scans regular image files in `public/images` (jpg/jpeg/png/webp/avif/tif/tiff/gif). It skips invalid, dimensionless and animated images. The cache key takes the first 20 SHA-256 digits of the recipe, Sharp version and input bytes. EXIF orientation is applied automatically, swapping dimensions for orientations 5–8. Widths 96, 192, 480 and 960 are capped at source width and deduplicated. WebP uses quality 78, effort 4 and no enlargement. Four workers run by default. Output goes to a temporary file before rename, with cleanup on EPERM/EEXIST.

The manifest contains `recipe` and `images`. Entries record `hash`, `width`, `height`, `bytes` and `variants[]`. Keys use forward slashes, while the watcher tests absolute path prefixes with a platform separator. The reader refreshes its in-memory copy on `mtimeMs` changes and handles only `/images/`. Both `thumbnailUrl` and `thumbnailCatalog` fall back to the original image if no variant is available. To recover, stop Astro, clear generated thumbnails and their caches, preserve the originals, and run `pnpm images:generate`.

## Tests and quality checks

| Command | Scope and diagnostics |
| --- | --- |
| `pnpm test` / `node --test <path>` | Run the suite or a single Node test. The child status becomes `process.exitCode` |
| `pnpm validate:content` | Validate the registry, classification tree, events, gallery and body integrity. Write validation.json |
| `pnpm docs:check` | Check for empty manuals, chapter order and parity across locales, migration targets and local links. Strip code blocks before parsing links |
| `pnpm check:ui-icons` / `pnpm icons:generate` | Compare frontend references with `src/lib/icons.mjs`. List path and name for unregistered icons. The second command generates icons |
| `pnpm lyrics:timestamps:audit -- --strict` | Audit synchronized lyrics. Any failure produces a nonzero status in strict mode |
| `pnpm lyrics:timestamps:fetch` | Fetch lyrics with preview, refresh and key/limit filters: `--dry-run`, `--refresh-all`, `--list-only`, `--key=`, `--limit=` |
| `pnpm pages:assets:audit` / `pnpm check:online-build` | Asset budgets / five-locale page, API and workbench checks |
| `node scripts/v3/check-built-links.mjs` | Check links and asset paths in the actual output |
| `pnpm ui:tokens:check` / `pnpm ui:tokens:sync` | Check or regenerate token snapshots, shared animations, fonts and the OFL license |
| `pnpm check:tiptap` | Compare rendering, protected source and domain-node editability, then report a decision. Supports strict mode and JSON reports |
| `pnpm eval:search dist` | Verify index shape, entity visibility and query results |
| `pnpm check:mature-components` | Chain the check modes for components, game assets and the support catalog |

`scripts/run-tests.mjs` sorts .test.mjs files under tests and passes them to the current Node runtime with `--test`. A ready backend contains `src/editor/domain.js` and the two article migrations 0021 and 0023. Without it, five cross-repository tests are skipped: creator-workflow-integration, article-associations, content-layout, entity-maintenance and community-locations. The last also requires the generated location runtime. Deterministic fixtures isolate network, audio and search dependencies.

Content validation checks the Chinese source against the Zod schema and compares classification metadata, controlled role/genre/tag/song/activity vocabularies, entity edges, classification nodes and WikiLink anchors. Event and image records also carry ID, date precision, original language, evidence, uploader and path constraints. Migrations preserve the original body hash. The lyrics audit distinguishes contamination, malformed timestamps, duration overflow, decreasing timestamps in Japanese sections, duplicate localized containers and mismatches between languages. The rate-limited collector retries providers in order: preset NetEase ID, LRCLIB, NetEase search, QQ Music, then Kugou.

```bash
pnpm check:ui-icons
pnpm docs:check
pnpm lyrics:timestamps:audit -- --strict
pnpm test
pnpm build:online
pnpm pages:assets:audit
```

## CI/CD and automation

| Workflow | Trigger and environment |
| --- | --- |
| `ci.yml` | All PRs and pushes to main or release/**. Runs on Ubuntu with contents: read |
| `sync-contributors.yml` | Daily at 03:17 UTC or on manual dispatch. Also triggered by pushes to main changing the version file, runtime check, src/content, sync script or workflow. Uses a full-history checkout |

The `verify` job uses `actions/checkout@v7`, `pnpm/action-setup@v6` and `actions/setup-node@v7` in sequence, caches pnpm and checks the pinned Node version. It installs with `pnpm install --frozen-lockfile`, then checks tokens, icons, tests, Astro types, documentation and strict lyric timing. The build step enables the editor and sets its live API. Generated-link and Pages asset checks run last. PR labels do not change this sequence.

Contributor sync requires `CONTRIBUTOR_SYNC_TOKEN`; a missing token prints `::error::` and exits. From git log, `contributor-history.mjs` extracts commit, author, time, summary and paths, classifies content versus feature work, and deduplicates by (commit, contributor, collection, entryId). `github-contributor-identity.mjs` looks up the commit and linked PR, caching results in a Map. Unresolved authors keep their original identity. Only events with the github provider, a githubLogin and a github:-prefixed ID are sent. `contributor-sync-client.mjs` sends batches.

## Operations, security and troubleshooting

`public/_headers` sets one-year HSTS without includeSubDomains and disables camera, microphone, geolocation, payment and USB by default. The management console needs embedded previews. Rendering filters content through `wikiHtmlSchema` and `rehype-sanitize`; the browser separately uses DOMPurify. Media shortcodes become inert placeholders first. Only after sanitization are surviving markers converted into trusted iframes, followed by KaTeX, Shiki and external-link processing.

The allowlist preserves semantic tags such as ruby, details and figure, wiki-speech and custom media nodes, selected classes, lyric buttons, image descriptions/loading attributes and math markers on code. Raw script, style, iframe, object, embed and form nodes, event attributes and inline styles are stripped. IDs and names receive the wiki-content- prefix. Third-party licenses live in `licenses/`.

Before release, verify the baseline, five editors, APIs, file budget and which pages load heavy assets. For a deployment regression, restore a previous Pages deployment that passed CI and the online audit. For a source correction, revert the faulty change and rebuild from a consistent main.

### Troubleshooting

| Symptom | Diagnosis and action |
| --- | --- |
| `required by .node-version` | Use pnpm node:check to compare version and execPath, select the pinned runtime and reopen the shell |
| Prebuild or conversion fails | Re-run the failing step; inspect frontmatter, generated markers, source files and stale manifests |
| Unregistered icon or flaky test | Check siteIcons. Reproduce the specific test file, verify the backend revision and use deterministic fixtures |
| Astro succeeds but the audit fails | Inspect data-*-api and editor flags in generated HTML and workbench imports on reading/editing pages. Regenerate dist |
| File budget or final baseline fails | Inspect file counts by directory, starting commit, remote main and working changes. Rebuild after correcting the cause |
| Node or CI runs out of memory | Identify peaks in Markdown, indexing, image and editor stages. Separate memory-heavy tasks or reduce concurrency |
| CSP block or origin error | Check both flags and all three distinct loopback origins. Compare the actual destination with response headers in the network panel |
| Missing tunnel token, 502 or occupied port | Check the token file and tunnel, then connect directly to 127.0.0.1:4321 to verify the upstream listener |
| Missing or stale thumbnails | Check public/images membership, the 350 ms debounce and file locks. Regenerate the manifest if needed |
| HTML removed or search results missing | Use Markdown or a shortcode supported by wikiHtmlSchema. Check the generated index with pnpm eval:search dist |
