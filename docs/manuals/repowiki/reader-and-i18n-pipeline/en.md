---
book: repowiki
chapter: reader-and-i18n-pipeline
locale: en
order: 4
title: "Reader System and Multilingual Pipeline"
summary: "Explains the entry reader's Markdown rendering pipeline and security allowlist, relation jumps and reference resolution, table-of-contents anchors plus spoiler and record-expansion interactions, as well as the five-locale routing, the traditional Chinese generation pipeline and the theme, motion and accessibility rules."
---

> This chapter explains how encyclopedia body text goes from Markdown source into a page that can be read, jumped through and switched between languages: at render time a unified/remark/rehype plugin chain performs shortcode parsing, sanitization and anchor hardening; after mount, a browser-side link index rewrites entity references into stable in-site addresses; at run time the reader scripts mount table-of-contents jumps, spoiler masks and record expansion; and at the language layer, `[locale]` routing together with the traditional Chinese conversion pipeline derives the Taiwan and Hong Kong traditional branches from the simplified content.

## Reader Layering and the Main Chain

The reader layer never operates on editor source text; it only enhances DOM that has already been rendered or already been sanitized, and the four stages are joined by data contracts (module paths are listed in the comparison table at the end of this chapter):

| Stage | Input → Output |
|---|---|
| Render time | Markdown source text → safe HTML, `headings`, metadata |
| After mount | Body DOM and `article-links.json` → stable anchors, preview data, missing IDs |
| Runtime interaction | Rendered DOM → copy buttons, scroll areas, spoiler state, expanded panels, table-of-contents highlighting |
| Language layer | Simplified content and locale → five-locale pages and traditional artifacts |

```text
Markdown source text -> render pipeline (shortcodes / sanitize / anchor prefix / external link attributes) -> safe HTML
Entity registry -> article-links.json -> renderWikiLinks -> body anchors carrying data-wiki-id
Safe HTML and body DOM -> reader enhancements and table-of-contents component -> the page visible to readers
```

The pipeline only ever produces readable HTML, and the scripts only enhance the published DOM after mount, never intruding into the editing state.

## Markdown Rendering Pipeline

### Two processors and on-demand enabling

`markdown.mjs` exports `siteMarkdownOptions`, `renderMarkdownDocument(markdown, options)` and `renderMarkdownFragment(markdown)`, and picks the processor according to the characteristics of the content:

| Dimension | Light processor | Full processor |
|---|---|---|
| Entry | `renderMarkdownDocument` / `renderMarkdownFragment` | `siteMarkdownOptions`; the synchronous path is `articleHTML(body, locale)` |
| Remark | Only `wikiRemarkPlugins` | `remarkMath` + `wikiRemarkPlugins` (the Astro processor brings its own GFM) |
| Rehype | `wikiRehypePlugins`, responsive images, external link handling | Plus `rehype-katex` and Shiki (theme `github-dark`) |
| Scenario | Pure Wiki elements, lyric controls, short fragments | Body text, entity pages, editor preview, test assertions |

`needsFullMarkdownPipeline(source)` enables the heavy engine only when one of the following signals is hit: triple-backtick or tilde fences, indented code with four leading spaces or a tab at the start of the line, block-level double-dollar formulas and inline single-dollar formulas, LaTeX environment start markers, and the `math-inline`, `math-display` or `language-math` class names on code elements. Each of the two processors caches one Promise. `renderMarkdownDocument` first applies `String(...).trim()`; an empty string returns empty HTML, an empty headings array and empty metadata, otherwise it returns `{ html, headings, metadata }`, and `headings` is consumed by the table-of-contents component. `articleHTML(body, locale)` provides synchronous rendering, caches the processor per locale code and localizes the footnotes: `zh` maps to the pair “reference note / back to body”, `ja` maps to “footnote / back to text”, and an illegal locale falls back to `zh`.

### Full pipeline stages

`wikiMarkdownPolicy.mjs` is the single boundary for plugin registration and exports `wikiRemarkPlugins`, `wikiRehypePlugins` and `wikiExternalLinks`; both paths share the same policy.

| Stage | Plugin or module | Input → Output | Key behavior |
|---|---|---|---|
| Parse | `remark-parse`, `remark-gfm`, `remark-math` | Markdown → mdast | Tables, strikethrough, task lists, raw HTML and math nodes |
| Wiki Remark | `remarkSpeech`, `remarkWikiShortcodes`, `remarkMediaEmbed`, `remarkImageCaptions` | mdast | Speech annotations, shortcodes, media embeds, image captions |
| Transform | `remark-rehype`, allowing dangerous HTML | mdast → hast | Keeps the author's raw HTML for the later sanitization step |
| Raw HTML | `rehypeRawHtmlMarkdownLinks`, `rehype-raw` | hast | Restores Markdown links inside raw HTML and lets controlled HTML through |
| Sanitize | `rehype-sanitize` + `wikiHtmlSchema` | hast | Removes unauthorized elements, event attributes, inline styles and dangerous protocols |
| Anchors and materialization | `rehypeDocumentAnchors`, `rehypeDetailsSummary`, `rehypeMaterializeMediaEmbeds`, `rehypeSpeech` | hast | Prefixes `id`, `name` and front-end references, normalizes collapsible structures, generates iframes per the allowlist, renders speech nodes |
| Heavy engine | `responsiveMarkdownImages`, `rehype-katex` (`trust: false`, `throwOnError: false`), Shiki | hast | Image attributes, controlled MathML output and highlighting; enabled only by the full processor |
| Finish | `wikiExternalLinks`, `rehype-stringify` | hast → string | Appends `noopener` and `noreferrer` to new-window external links |

The order is itself the security convention: **sanitize first, materialize later**; KaTeX and media embeds may only be extended after Sanitize.

### Security policy and allowlist

`htmlPolicy.mjs` exports `wikiHtmlSchema` and `clobberPrefix` (currently `wiki-content-`).

| Item | Value or measure |
|---|---|
| Allowlist schema | Decides which elements, attributes, class names and data fields may be preserved |
| `clobberPrefix` | Prefixes the author-supplied `id` and `name` to prevent DOM Clobbering |
| Allowed extension tags | `abbr`, `button`, `cite`, `figcaption`, `figure`, `mark`, `small`, `time`, `u`, `wiki-speech`, `wiki-media-embed`, `wiki-media-switcher` |
| Removed items | `style`, `iframe`, `object`, `embed`, `form` and all event attributes; iframes are rebuilt only by the media materialization stage according to the allowlist |
| Links and math | Rejects `javascript:`; new-window external links get `noopener` and `noreferrer`; Sanitize takes precedence over KaTeX and `trust` is off |

Table presentation attributes (`width`, `colspan`, `align`) are non-executable capabilities and are therefore preserved.

### Wiki shortcodes

Shortcodes are expanded at the Markdown → AST stage; they are written wrapped in double curly braces, with a double colon separating the name from the parameters and separating the parameters from each other. Block-level shortcodes are handled by `wikiShortcodes.mjs` in Remark node transforms (nestable collapsible blocks, lyric controls, lyric timestamps), inline shortcodes by `wikiInlineShortcodes.mjs` scanning text child nodes (ruby annotations, spoilers, abbreviations, keys, time, superscript and subscript, regional word forms), and the parameters are handed uniformly to `shortcodeArguments.mjs`.

Collapsible blocks use a paragraph-text extraction function to match the opening marker and the closing marker whose name is prefixed with a slash, counting with `depth` so that nesting is supported; when no closing marker is found the whole block is kept exactly as written and no half-open tag is produced; after the parameters are parsed the child content is processed recursively, wrapped in `details` and `summary`, and the title is escaped. Lyric controls generate their copy and buttons per locale: `zh` uses a “lyric display” label plus a translation toggle and romaji/kana switches, `ja` uses “歌詞表示” with no translation key, and `en` uses “Lyric display”; all three support per-character lyrics. When the body contains `[mm:ss.mmm]` timestamps, play, pause and reset buttons are appended, the timestamp is replaced by a hidden `lrc-tag` whose `data-time` is the converted number of seconds, and `hasLrcTimeline` first excludes code nodes.

| Name | Parameter requirement | Output semantics |
|---|---|---|
| `ruby` | Two or three non-empty values | A ruby annotation element, optionally with romaji |
| `spoiler` | One non-empty value | A `.wiki-spoiler` element carrying `tabindex` |
| `mark`, `kbd`, `small`, `sub`, `sup` | One non-empty value | The corresponding semantic tag |
| `abbr` | Two non-empty values | An abbreviation carrying `title` |
| `time` | Two non-empty values | Semantic time carrying `datetime` |
| `ja` | One non-empty value | An inline element whose `lang` is `ja` |
| `zh-variant` | Three non-empty values | Selects the simplified, Taiwan traditional or Hong Kong traditional word form by branch |

Inline names are restricted to lowercase letters and hyphens; user input always goes through `escapeHtml` (covering `&`, `<`, `>`, double quotes and single quotes); an unknown name or insufficient parameters returns `null` and the original text is preserved, so the author's markup is neither thrown away with an error nor silently swallowed; shortcodes inside code fences and inline code are not expanded. `splitShortcodeArguments` drops a leading double-colon prefix, handles backslash escaping, treats two adjacent colons as the separator, keeps a trailing leftover backslash as a literal character, and trims every parameter at the end.

Extension order: prefer inline — add a branch in `renderInlineShortcode(name, args)` (check the name, check the parameter count, escape, return a string or a node, keep the `null` fallback); write a block-level transform only when crossing paragraphs or nesting is required (iterate `node.children` linearly, recurse into subtrees, stay independent of the timeline branch); when only class names or data attributes need to be injected, prefer writing a Rehype plugin, and its output must fall within what `wikiHtmlSchema` allows or be ordered before Sanitize.

## Relation Jumps and Reference Resolution

### Data flow and parser contract

`entityRegistry.mjs` scans the entity Markdown under `src/content`, parses the frontmatter and reads `src/data/entity-redirects.json` to build the alias redirect table; `renderWikiLinks(html, registry, locale)` in `wikiLinks.mjs` returns `{ html, previews, missing }`, and the registry contract is `list(locale)`, `resolveEntity(id, locale)` plus `legacyRoutes` for legacy link scenarios. Resolution has two phases: first handle the existing `a` tags, then scan the remaining plain text for entity references; the `a`, `code`, `pre`, `script` and `style` regions are masked by counting opening and closing tags. `previews[id]` provides the name, title, URL, type, summary and cover image, `missing` collects the unresolved IDs, and `wikiPreviews.ts` drives the hover preview based on `data-wiki-id`.

### Resolution priority and degradation

An entity reference written by the author is `kind:id` wrapped in double square brackets: first `resolveEntity(id, locale)` is called, and on success an anchor with the class name `wiki-link` and carrying `data-wiki-id` is emitted; on failure the ID is recorded in `missing` and the author's label text is preserved, falling back to the ID when the label is absent. Existing legacy in-site links are decomposed by locale, type, optional sub-path and query string, then tried in order: `legacyRoutes` hitting a stable ID, `resolveEntity` for the final URL, and a uniqueness match of the label title in `referenceIndex`; when all of them fail, a `wiki-unresolved-link` inline element carrying `title` is emitted.

| Reference type | Display category path prefix |
|---|---|
| Song / album | `music/songs` / `music/albums` |
| Artist | `artists` |
| Project | `projects` |
| Organization | `studios` |
| Live | `lives` |

The recognized entity categories include tracks, records, people, virtual personas, groups, voicebanks, projects, organizations and lives; songs and albums additionally consider the performer or the main artist. Boundary behavior: a legacy site domain prefix is stripped first and then matched as an in-site path; official database paths and cross-language historical paths are preserved as-is; remote or malicious addresses are reverted to the original path; nothing is replaced inside code, comments, scripts, styles or existing anchors.

### After page mount and legacy bookmarks

`linkArticleBody(body, locale)` requests `/{locale}/article-links.json` only when the locale changes, guards the request with `AbortSignal.timeout(15000)`, and clears pending on failure so that the next attempt can retry; it then builds an ID index with a Map, constructs a lightweight registry, hands the body `innerHTML` to `renderWikiLinks` and writes it back. The editor preview reuses the same rules but overlays a draft override layer, so that unsaved references also point to the new name; the reader path only uses the build-time registry.

`savedEntryLink.mjs` only upgrades the display layer: it matches legacy routes such as `/{locale}/artists/...` and `/{locale}/songs/...`, first looks up `payload.redirects`, then tries the decoded key, and then searches `entries` and `legacy` for the URL; it replaces the address only when the target starts with the current locale and contains no backslash and no whitespace, and keeps the original address when decoding throws, the request times out or the index is abnormal. `upgradeSavedEntryLink(anchor)` caches the index per locale and updates the anchor `href`; its callers are `src/scripts/personalLibrary.js` and `src/scripts/accountPage.js`. Troubleshooting order: whether the index request succeeded, the content of `missing`, ID spelling, whether the alias is registered in the redirect table, whether the title match is unique, whether the HTML preserves `data-wiki-id`, and whether the draft override layer is in sync with the source.

## Table-of-Contents Jumps and Heading Anchors

### Responsibility boundary of documentAnchors

`documentAnchors.mjs` default-exports `rehypeDocumentAnchors({ prefix })` and **does not derive slugs**; it only hardens the already existing `id`s, the `href`s that start with `#` and the ARIA association attributes: when `prefix` is not passed it returns the tree as-is; it first collects all string `id`s; for `#` fragments it tries `decodeURIComponent`, and if “prefix + original value” already exists it prefers to keep it so that manual references survive, otherwise it resolves the target by prefix and writes it back with `encodeURIComponent`, leaving it unchanged when decoding fails; `ariaDescribedBy` and `ariaLabelledBy` are replaced word by word. The prefix contract comes from `clobberPrefix` in `htmlPolicy.mjs`, and the plugin sits after Sanitize and before media and speech materialization.

### The headings contract and the table-of-contents component

The page layer takes `headings` from the content rendering result and hands it to the reader and to `TableOfContents.astro`; the contract has only three fields: `depth` (level), `slug` (stable anchor name) and `text` (display text). By default the component renders only level-two and level-three headings, and each item generates a link pointing at `#slug` carrying `data-slug`; when highlighting it pairs by “the heading node id equals the link `data-slug`”, so **the heading slug must be exactly identical to the heading node id**. The current implementation has no dedup counter: headings with the same text get the same slug and `getElementById` only hits the first one, so when a strict one-to-one mapping is required, deduplication should be performed in the upstream rendering stage.

### Scrolling, offset and highlighting

The rules for clicking a table-of-contents link: skip when it is not a left click, when a modifier key is held, or when the target is not an `a` element, so that the system's native behavior is preserved; on mobile, close the details panel first; return directly when the target cannot be found by slug; compute the offset with `getReadingAnchorOffset(target)` from `readingNavigation.mjs`; write the URL hash first so that refresh, back and sharing can restore it; set the active slug and `aria-current`, give the target heading a negative `tabindex` and focus it; and switch to `auto` scrolling when `prefers-reduced-motion: reduce` is in effect. The offset equals the top fixed bar (`.home-chrome` or the bottom of the fixed navigation, 72 pixels by default) plus a fixed gap of 20 pixels, plus `--reader-sticky-top` of `[data-reader]`, plus the mobile table-of-contents summary height, and is finally rounded up with `Math.ceil`.

Active heading synchronization collects `[h2[id], h3[id]]`, takes the topmost heading inside the visible range, updates `data-active` and `aria-current` of every table of contents within the same `[data-reader]` scope, moves `.toc-slider` (height equal to the active item's height, displacement equal to `offsetTop`), nudges `scrollTop` when it is close to the container edge, and writes the scroll progress into the CSS variable of `.wiki-toc-orb`. The listener set includes `scroll`, `resize`, `hashchange`, the details `toggle`, `ResizeObserver`, `wiki:toc-refresh` and `document.fonts.ready`, throttled with `ticking` and `requestAnimationFrame`, and reclaimed centrally by `__wikiTocCleanup`. Under multiple languages the component does not rewrite slugs, and only operates on the current page's `pathname`, `search` and `hash`.

Troubleshooting focus: whether the slug appears in the heading node `id`, whether the script waits for the page load event, and whether it is intercepted by the modifier-key protection; whether the anchor plugin received `prefix`, whether percent-encoding is re-encoded correctly, and whether it depends on a removed `style` positioning; whether the top navigation class name and `--reader-sticky-top` are correct; and whether `.toc-slider` and multiple `[data-reader]` scopes exist.

## Spoiler Masks and Record Expansion

### Spoiler masks

The mask container uses the `.wiki-spoiler` class name, the rendering layer sets `tabindex` to `0`, and the security policy allows that class name. `handleSpoilerActivation(event)` from `spoilerInteraction.mjs` is delegated uniformly in the capture phase by `initializeReaderInteractions(root)` from `readerInteractions.mjs`, with this decision order: skip keys other than Enter or Space; return immediately when the target is in an editable context, so that editor input is not swallowed; search upwards for the nearest `.wiki-spoiler` and hand off downstream when none is found; allow the default jump when it is already revealed and contains a valid hyperlink inside; otherwise prevent both the default action and event propagation; toggle `is-revealed` and sync `aria-expanded`, and do not toggle again on repeated key presses. The core convention is “hover is only a preview, and the first activation is not consent to jump”; the style layer provides `is-revealed`, `:focus-within`, `:hover` and `focus-visible` branches, and disables transitions under the reduced-motion preference.

### Record expansion

| Marker | Semantics |
|---|---|
| `[data-artist-collapsible]` | Panel root node |
| `.artist-collapsible__inner` | Row container, used to measure height |
| `data-total`, `data-pageSize`, `data-shown` | Total count, rows per batch, currently displayed limit |
| Overflow area `template` | Fallback rows not yet put into layout |
| `.artist-expand-btn`, `[data-artist-collapse]` | The “More” and “Collapse” buttons |

`recordExpansion.mjs` exports `setExpandablePanel(collapsible, button, expanded, updateLabel = true)` and `expandRecordBatch(collapsible, button)`: at startup it reads `data-expanded` and auto-expands only when it is truthy; it tracks the inner height with `ResizeObserver`, uses a `WeakMap` per instance to avoid duplicate installation, and skips the side effect when the browser lacks that API; the height is passed through the CSS variable `--artist-collapsible-height`; each time only `pageSize` rows are taken out of the fallback template and the rest stay lazy; on collapse it first locks the height and hides the rows after about 600 milliseconds, and `_collapseTimer` must be cleared before reopening; it keeps `inert`, `aria-hidden`, `aria-expanded`, the button text and the count in sync, appends the reveal marker after two `requestAnimationFrame` calls once expanded, and returns focus to the “More” button on collapse. `src/scripts/readerRecordFilters.js` filters by search term and year, maintains its own local displayed count and resets it to a single page size after every query, while keeping the outer `data-expanded` and `aria-hidden` consistent, and uses input-method events during search composition to avoid redundant reflows.

## Multilingual Routing and Locale Fallback

| code | languageTag | sourceLocale | OpenCC target |
|---|---|---|---|
| `zh` | `zh-Hans-CN` | None (default source language) | Normalized to simplified |
| `zh-tw` | `zh-Hant-TW` | `zh` | `twp` |
| `zh-hk` | `zh-Hant-HK` | `zh` | `hkp` |
| `ja` | `ja-JP` | None | Not involved in simplified/traditional conversion |
| `en` | `en` | None | Not involved in simplified/traditional conversion |

The `localeProfiles` of `i18n.mjs` freeze-declare the entries above (including `label`, `shortLabel`, `navShortLabel` and `dropdownLabel`), and export `supportedLocales`, `defaultLocale` (`zh`), `localizedSiteNames`, `getLocaleProfile`, `getLanguageTag`, `getLocaleSource`, `getEditableLocale`, `resolveLocaleCopy` and `buildLocaleLinks`. Routing is a `[locale]/*` dynamic segment, and `buildLocaleLinks(_siteContent, currentLocale, currentPath)` returns, for every language, an in-site link in the form “language code + current path”; the whole site uniformly uses locale-prefixed paths of the shape `/{code}/...`, one per `supportedLocales` entry — the default simplified branch, the two traditional branches, `ja` and `en`; `src/pages/[locale]/404.astro` also participates in the language branches, and on the edge function side a language that is not in the allowed list returns 404.

`resolveLocaleCopy(copyByLocale, locale, fallbackLocale = 'en')` has the fallback chain current locale → `sourceLocale` (both traditional branches point at `zh`) → `fallbackLocale`; after the Chinese branches obtain the copy, it is handed to `convertChineseValue(..., { ui: true })` for UI-level traditional adaptation, so providing only simplified copy is enough to obtain a traditional result. `getEditableLocale` falls back to `zh` for the traditional branches, meaning that the editable source language of a traditional page is simplified Chinese; membership checks use `isChineseContentLocale` and `isTraditionalChineseLocale`, and strings should not be hand-written.

`CompactLanguageSwitcher.astro` receives `localeLinks`, puts the three Chinese branches into a dropdown group and renders `ja` and `en` as flat buttons, with markup that includes `role="group"`, `aria-haspopup="menu"`, `aria-expanded`, `aria-current="page"`, `lang` and `hreflang`, while the interaction is handled by `src/scripts/languageSwitcher.js`. Language preference and theme preference are independent: it is recommended to wrap local storage reads and writes in exception handling, and to fall back to the browser language and then to `zh` when nothing is stored.

## Traditional Chinese Conversion Pipeline

### Conversion engine and protection mechanisms

`traditionalChinese.mjs` is based on `opencc-js` and brings simplified Chinese, Taiwan and Hong Kong traditional Chinese and Japanese into a single flow.

```text
Text and target locale -> NFC normalization -> protect Japanese fragments -> protect proper terms -> normalize to simplified -> OpenCC converts to Taiwan or Hong Kong glyphs -> apply UI overrides -> restore placeholders -> write to cache and return
```

It exports the language-domain and traditional-branch predicates (`isChineseContentLocale`, `isTraditionalChineseLocale`), the text-level main entry `convertChineseText(text, locale, options)` and its traditional wrapper `convertTraditionalChinese`, `convertChineseValue` and `convertTraditionalValue` which recursively convert objects and arrays, `convertChineseContentValue(value, locale, key, options)` which skips identifier keys and rewrites link prefixes, the line-level converters `convertChineseMarkdown` and `convertTraditionalMarkdown`, and `getTraditionalChineseDefinition` which returns a copy of the glossary.

Mechanism points: converters are lazily initialized per locale and cached in a Map; proper terms are matched in descending order of source word length, so that a short word does not swallow a long one; Japanese kana ranges and the set of Japanese-only glyphs are protected and are never treated as simplified characters; protected fragments are masked with temporary placeholders in a uniform format and restored after conversion, and a leftover placeholder throws an exception so that glossary consistency is guaranteed; the UI override table can perform exact replacement for specific UI strings; the text cache key is “locale + UI flag + original text”, capped at 50000 entries, and the whole table is cleared when the cap is exceeded.

### Markdown and structured content conversion

`convertChineseMarkdown` processes line by line and maintains three states — fences, block-level math and Japanese HTML blocks: it skips the inside of fences and backtick code blocks, block-level math ranges and Japanese HTML blocks; it selects the regional word form shortcode branch by locale, and preserves Japanese and kana-containing ruby shortcodes as-is; it rewrites the leading `/zh` path prefix inside HTML tags and Markdown link targets; it preserves absolute HTTP, HTTPS and mailto URLs as-is; the remaining text is handed to text-level conversion, and the regional parameter of lyric control shortcodes is likewise replaced with the current locale.

`convertChineseContentValue` is stricter for structured content: translation keys, code, slugs and the various IDs are returned as-is; romanized titles, dates and color fields are returned as-is; link keys such as `href`, `image` and `sourceUrl` rewrite a leading `/zh` to the current locale prefix; ordinary strings are handed to text-level conversion; arrays and objects are recursed item by item or by sub-key. Locales other than simplified Chinese do not enter this flow.

### Traditional branch generation and the generated marker

`scripts/generate-traditional-chinese.mjs` derives at build time: it locates `src/content/site` and `docs/manuals`, with the target languages fixed to `zh-tw` and `zh-hk`; it walks to find the simplified source files and parses the YAML frontmatter, raising an error when frontmatter is missing; it reads the Japanese work title that may exist in the same-named Japanese file for restoration; it computes the source digest and outputs the target file through `serializeGeneratedMarkdown`, with the frontmatter appending `locale`, `generated: true`, `generatedFrom: 'zh'` and the source hash; when the target file already exists and carries no `generated` marker it is treated as a manually maintained file, warned about and skipped; finally it deletes the leftover files that are no longer referenced and still carry the `generated` marker. Three constraints follow from this: normal traditional pages can only be produced by the generation pipeline; manually maintained pages must explicitly remove the `generated` marker and the generator will never silently overwrite them; regeneration happens only when the source hash changes.

`src/i18n/traditional-data.generated.mjs` exports two objects that must not be hand-edited: `traditionalDefinition` (version 1, entries containing `source`, an optional `preserve`, the optional Taiwan and Hong Kong target forms and `category`) and `uiOverrides` (a language-keyed exact replacement table from simplified to Taiwan traditional and Hong Kong traditional), synced from `public/TraditionalChineseConvert.json` by `scripts/sync-traditional-definition.mjs` and frozen on import. When troubleshooting, confirm: whether an entry needs `preserve`, whether the Taiwan and Hong Kong forms are filled in separately, whether Japanese fragments are covered by the protected set, whether the log shows a leftover-placeholder exception, whether the source file is missing frontmatter, and whether a missing traditional file is caused by the target file being skipped as a manual file.

## Theme, Motion and Accessibility

`appearance.mjs` is a side-effect-free pure function module; it defines the three storage keys `themeStorageKey`, `accentStorageKey` and `occasionStorageKey`, the three value sets `themeValues` (`light`, `dark`, `system`), `accentValues` (`mono`, `blue`, `violet`, `amber`) and `occasionValues` (`on`, `off`), the normalizers `normalizeTheme`, `normalizeAccent` and `normalizeOccasion` which fall back to the default value for illegal values, and `resolveTheme(preference, dark)` which decides the actual theme from the media query result in `system` mode. `src/scripts/themeToggle.js` handles the two-way synchronization between data attributes and local storage: after a theme, accent or occasion button is clicked it applies and persists the value, responds to `storage` events for cross-tab synchronization, listens for dark media query changes to recompute the theme, and provides arrow key plus Home / End navigation for the radio buttons inside the same `role="radiogroup"`. The UI Tokens version is produced by `uiTokensVersion.mjs`, which reads `public/ui-tokens.css` at build time and takes the first 12 hexadecimal digits of its SHA-256; `scripts/sync-ui-tokens.mjs` serializes the styles into a backend module, updates the game page style references and appends the version parameter, exports the collapse motion implementation for edge-side reuse, copies the terminal font and license, and supports `--check` to only validate and exit with a non-zero code.

| Motion module | Responsibility |
|---|---|
| `detailsMotion.mjs` | Height transition for collapsible elements, automatically measuring the expand and collapse heights, maintaining the `wiki:details-state` event |
| `disclosureMotion.mjs` | Height and opacity transition for arbitrary containers, returning `{ setOpen, dispose }` |
| `navigationMotion.mjs` | Derives the jump direction (back or forward) from the History API entry index |
| `uiMotion.mjs` | Panel fade-in displacement and the tab track slider |

All four modules check `prefers-reduced-motion: reduce` before entering an animation and skip it when it matches; animation instances are held in a `WeakMap` keyed by element and are cleaned up automatically once the element is reclaimed.

Accessibility points: spoiler units are focusable and `aria-expanded` switches with the reveal state, and the confirm key can unlock the content without triggering a jump; a collapsed panel is not focusable when closed and the hidden region does not enter the accessibility tree; table-of-contents links write `aria-current`, and the target heading gets a negative `tabindex` and receives focus; tables are wrapped in a horizontally scrollable region with a screen-reader label, and code blocks provide a copy button that automatically selects the text on failure; when the reduced-motion preference is in effect, scrolling and transitions degrade to a no-animation state, which is compliant behavior rather than a defect; language switch links preserve `lang` and `hreflang`.

## Module Responsibility Comparison Table

| Module or path | Core responsibility | Key inputs/outputs or dependencies |
|---|---|---|
| `src/lib/markdown.mjs`, `src/lib/articleMarkdownRenderer.mjs` | Site-level Markdown options and synchronous article rendering | `siteMarkdownOptions`, `renderMarkdownDocument` → `{ html, headings, metadata }`; `articleHTML(body, locale)` |
| `src/lib/wikiMarkdownPolicy.mjs`, `src/lib/htmlPolicy.mjs` | Plugin registration boundary and allowlist | `wikiRemarkPlugins`, `wikiRehypePlugins`, `wikiExternalLinks`; `wikiHtmlSchema`, `clobberPrefix` |
| `src/lib/wikiShortcodes.mjs`, `src/lib/wikiInlineShortcodes.mjs`, `src/lib/shortcodeArguments.mjs` | Shortcode and parameter parsing | `renderInlineShortcode(name, args)` returns `null` when unknown; `splitShortcodeArguments` |
| `src/lib/documentAnchors.mjs` | Anchor security hardening | `rehypeDocumentAnchors({ prefix })` |
| `src/lib/entityRegistry.mjs`, `src/lib/wikiLinks.mjs`, `src/lib/articleWikiLinks.ts`, `src/lib/savedEntryLink.mjs` | Registry, reference resolution, body rewriting and bookmark upgrading | `renderWikiLinks` → `{ html, previews, missing }`; `linkArticleBody`; `resolveSavedEntryPath`; `src/data/entity-redirects.json` |
| `src/lib/readerEnhancements.mjs`, `src/lib/readerInteractions.mjs`, `src/lib/spoilerInteraction.mjs`, `src/lib/recordExpansion.mjs` | Reader enhancement, event delegation, spoiler and batch expansion | `enhanceReader(root, locale)`, `initializeReaderInteractions(root)`, `handleSpoilerActivation(event)`, `expandRecordBatch` |
| `src/lib/readingNavigation.mjs`, `src/components/TableOfContents.astro` | Scroll offset and table-of-contents interaction | `getReadingAnchorOffset(target)`; consumes `{ depth, slug, text }`, listens for `wiki:toc-refresh` |
| `src/lib/i18n.mjs`, `src/lib/traditionalChinese.mjs`, `src/i18n/traditional-data.generated.mjs` | Language metadata, copy fallback and traditional conversion | `localeProfiles`, `resolveLocaleCopy`, `buildLocaleLinks`; `convertChineseText`, `convertChineseMarkdown`; `traditionalDefinition`, `uiOverrides` |
| `scripts/generate-traditional-chinese.mjs` | Traditional branch generation | Outputs traditional files carrying the `generated` marker |
| `src/lib/appearance.mjs`, `src/lib/uiTokensVersion.mjs` | Theme normalization and Tokens version number | Storage keys and value sets, `resolveTheme`; first 12 digits of the style SHA-256 |

## Further Reading

- For overall site assembly and the content contract, see [/en/docs/repowiki/architecture-overview/](/en/docs/repowiki/architecture-overview/).
- For the build scripts and validation related to rendering and conversion, see [/en/docs/repowiki/build-and-quality-toolchain/](/en/docs/repowiki/build-and-quality-toolchain/).
