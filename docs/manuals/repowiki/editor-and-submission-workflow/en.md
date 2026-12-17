---
book: repowiki
chapter: editor-and-submission-workflow
locale: en
order: 6
title: "Editor and Submission Workflow"
summary: "Explains the assembly of the editor subsystem, dual-mode serialization, extended syntax, metadata contracts, draft storage, attachment uploads and the submission receipt chain."
---

> The editor itself is a prototype application independent of the Astro main site, and the host connects to it only through a global contract and an asset manifest; this chapter covers assembly, dual-mode serialization, extended syntax, metadata contracts, draft storage, attachment uploads and the whole submission receipt chain.

## Editor Architecture and Entry Points

The editor code does not take part in the main site's bundling; it is compiled separately by Vite and then copied into the public editor directory, where the Astro runtime reads the asset manifest and injects it. `scripts/build-editor-workbench.mjs` runs a frozen install and a website-mode build in turn, rebuilds that directory and recursively copies the artifacts; it must be executed before a production deployment, otherwise the manifest lookup fails and the workbench throws immediately.

```text
prototypes/novel-editor/src -> scripts/build-editor-workbench.mjs -> public/_editor -> NovelWorkbench.astro -> window.__WIKI_EDITOR_HOST__ -> app.tsx
```

### Host Bridging and Request Forwarding

`src/pages/[locale]/contribute/editor.astro` is prerendered for each locale and embeds the workbench component, while `index.astro` is the submission home page and reads the global environment variable to configure the API root. `src/components/editor/NovelWorkbench.astro` reads the asset manifest and throws when it is missing, builds the configuration object (language, content language, API root, entry or article mode, transport mode, login redirect, back-office return address), writes the global host information and imports the entry script and styles.

`prototypes/novel-editor/src/lib/editor-host.ts` exposes host descriptor reading, local-mode determination, API base URL joining, staged image registration, image URL rewriting and restoration, preview resource substitution, validated image upload and unified request forwarding. The order of the forwarding branches is itself the contract: host direct connection; legacy image prefixes go through in-memory restoration; local debug prefixes throw in non-local environments; catalog prefixes aggregate the trilingual catalog; source prefixes forward to the source endpoint; everything else computes a preview or image URL; in admin mode the article endpoint is rewritten to the back-office address. Local mode is provided by the middleware in `prototypes/novel-editor/src/server/local-api.ts`, which serves the catalog, source, preview, assets and local images, limits the request body and validates the file header magic numbers.

### Rendering Pipeline and Environment

The pipeline is `app.tsx → novel-surface.tsx → toolbar.tsx`. The top-level component maintains the record key, content version, view, catalog loading and search, draft expansion and pending submission nodes, stores the editor instance in a ref so that a rebuild does not lose the outline, exports Markdown, restores images, fills in metadata and refreshes the outline when the document is ready, and saves drafts with a 300 millisecond throttle. The middle layer creates the Wiki extensions and the slash menu and registers the paste and drag-and-drop upload callbacks, while the toolbar layer provides the format bar and the floating bubble. `prototypes/novel-editor/src/lib/website-bootstrap.ts` collects legacy and historical drafts, parses the revision and draft path parameters, pulls server-side content by mode and registers staged images.

| Name | Derivation | Purpose and boundary |
| --- | --- | --- |
| `editorEnabled` | The enable switch is a string true | Decides whether to render the editor entry point |
| `localEditor` | In development mode and the local switch is true | Distinguishes the local prototype, the online preview and same-origin loading |
| `editorApiBase` | The workbench registry first, then empty in local mode, finally the explicit value or the production default | Unifies the request base URL and strips the trailing slash |

`astro.editor.config.mjs` reuses the main site configuration and overrides the editor-specific cache directory, turns off the dev toolbar, uses an independent Vite cache directory, and appends reverse proxies that rewrite the origin for the editor endpoints and the local debug prefixes. Ports: 4371 is the prototype application's dev server; 4358 is the local editor Astro port; 8798 is the proxy target, that is the integrated preview backend; 4322 is the online integration mode port.

## Editor Modes and the Serialization Pipeline

### Views and the Persistence Protocol

The visual and source tabs share a single Markdown source: rich text mode produces structured visual blocks and exports Markdown, the source view reads Markdown and produces parsed blocks, and the source editor uses CodeMirror to produce the file's original content. Persistence is uniformly YAML frontmatter plus a Markdown body; frontmatter must be a plain object, and when the body is empty it falls back to a default paragraph block. The implementation lives in `src/lib/visualEditor.mjs`, `src/lib/editorRichText.mjs`, `src/lib/editorTableMarkdown.mjs`, `src/lib/entitySchema.mjs` and `src/lib/entityContract.mjs`.

### Bidirectional Rich Text Conversion

1. Block types cover paragraphs, headings, lists, quotes, images, tables, media, inline formatting, details blocks, lyrics, separators and math blocks; the inline enumeration includes ruby annotation, highlight, abbreviation, keyboard notation, time, subscript and superscript; shortcodes take part in parsing in double curly brace form.
2. Sanitization maintains a tag allowlist and drops script, style, embed and form; it applies URL allowlist validation to images and links; and it legalizes list start numbers and merged cell value ranges.
3. Tables preferentially keep the author's original HTML and only add a source position segment for recognized GFM tables; code fences dynamically choose a longer fence according to the number of backticks already present.
4. Reverse extraction walks from the DOM back to Markdown: images become standard references; emphasis syntax is restored; lists keep their indentation levels and start numbers; quotes get the prefix appended line by line; headings generate hashes by level; tables are preferentially restored with the table module and fall back to sanitized HTML on failure; inline shortcodes must be restored to their source strings.
5. Private image previews use an in-memory weak map to stage temporary URLs, which are restored to standard relative references before output; when block identifiers and ranges match one to one the body only undergoes in-place replacement, otherwise it is rebuilt as a whole.

### Source Reading, Editor Instance and Validation

The prerendered endpoint `src/pages/[locale]/editor-source/[collection]/[bucket].json.ts` handles GET and responds with a map from path to text; the static paths are the combinations of the collections other than artists and albums with the eight buckets; reading loads by collection, keeps only the target language, compares bucket values, requires the path to start with the collection directory to prevent privilege escalation, and runs at most 16 requests concurrently. `src/lib/editorSource.mjs` takes an integer hash modulo to obtain the eight buckets, and its request function rejects directory traversal, empty segments, backslashes, illegal characters and non-allowlisted collections; the endpoint is read-only, and saving must go through the unified export flow. `src/lib/editorSourceCode.mjs` provides the mount function (read the full text, focus, selection, set the full text, select a range, replace a range, destroy) and programmatic writes with history recording turned off.

Draft validation first uses the schema factory to validate the metadata, then checks whether the identifier and entity type are in sync with the stable mode and the working collection: the identifier must match the lowercase alphanumeric and hyphen pattern; languages are limited to five, with three used on the editing side; relation types come from the editable relation keys; the published state requires fields such as release date or personnel lifecycle; the primary category must exist in the navigation taxonomy and be compatible with the entity type; member group categories require an explicit membership relation; software voicebanks need a voice source relation. The preview sandbox uses the global document object as its container and generates fragments level by level: image URLs go through safety validation and the node is removed on failure, all user text is escaped, and player resources are only loaded after the player button is clicked.

## Extended Syntax: Lyric Timestamps, Entity Mentions and Ruby Annotation

### Lyric Timestamps

Timestamps follow the documented syntax (minutes:seconds plus centiseconds or milliseconds); a string that does not match the format is never guessed to be a time, but instead raises an import error carrying the line number.

| Export | Behavior and boundary |
| --- | --- |
| `parseLyricTimestamp` | Parses into a floating point number of seconds and returns null when it does not match; the value range is validated before carrying |
| `formatLyricTimestamp` | Supports two or three decimal places; returns null for non-finite, negative or over 100 minutes |
| `validLyricsTiming` | Validates that all line times are non-negative and strictly non-decreasing, including the times of subunits within a line |
| `parseLyricsBatch` | Supports the automatic, alternating and source-only layouts and performs aggregation-time validation |
| `LyricsImportError` | The unified error class, carrying an error code and a line number |

Batch import strips the BOM and normalizes line breaks, splits numbering by line, filters empty lines, ignores LRC metadata tags, parses line by line, aggregates by layout, validates the time order, and generates an array of lines carrying time, original text, kana, romanization and translation. The automatic layout is judged as source-only when every line carries a time and there is no duplicated time pair, otherwise it degrades to alternating, where the number of lines must be even; title, artist, album, author and duration tags are ignored, while offset tags are rejected. Aggregation time intercepts empty input, odd line counts, multiple timestamps on the same line, inconsistent translation timestamps, time going backwards and illegal formats; the limits are 100,000 bytes and 2,000 lines.

### Playback Clock, Entity Mentions and Ruby Annotation

`src/lib/editorPlaybackClock.mjs` turns the playback position into a time coordinate: the embed URL only gets the API enable and origin parameters appended when it belongs to the two official domains and the path matches the embed shape; API loading is lazily shared and the script node is cleaned up on failure; the sampling function traverses native audio and video elements and registered players, preferring an explicitly specified candidate; the controller caches chart registration promises in a weak map, sets a 15 second timeout for player charts, and exposes registration, sampling and destruction. `src/lib/lyricsTimeline.mjs` defaults to a tail length of 3.2 seconds, and the end time is decided in three levels: the next word's time, the line end time, and the start plus tail length.

`src/lib/editorEntityMention.mjs` guarantees that what gets persisted is always an internal stable database link: the link must belong to a known locale domain, its path must have the stable route shape and end with a slash, and pseudo protocols, query strings, path traversal and encoding anomalies are all rejected; normalization truncates overlong fields (200 characters each for title and romanized title, at most 20 aliases) and validates the collection and entity type with the shared contract; search scores by the priority of exact equality, prefix and containment, with a default limit of 8 items that can be raised to 30; the build function escapes labels and returns null when the link is unsafe. `src/lib/editorRubyAssist.mjs` only returns a range when the end of the marker is exactly the end of the input, and both the body text and the reading stay within 80 characters without nesting across lines.

### Translation Reference and Content Layout

`src/lib/editorTranslationReference.mjs` provides a read-only reference: target computation generates candidates from the current path and returns an empty array when the path is not in the editable collections or the language is unsupported; loading performs five validations (the request is reachable, the JSON is valid, it contains the key for that path, it can be parsed, and the language matches), and returns an object carrying the status and reason on failure; alignment builds anchors by heading level signature and runs two-dimensional dynamic programming within each section, degrading to per-offset fallback when the product of block counts exceeds 250,000; the returned blocks are frozen and never modify the current draft. `src/lib/contentLayout.mjs` shares the collection and type namespace with it, providing the type-to-collection mapping, folder branching and source file path assembly. For entity contract details see /en/docs/repowiki/content-model-and-registry/.

## YAML Compatibility and Metadata Presets

### Four Chains and Metadata-Only Loading

The schema layer has the factory in `src/lib/entitySchema.mjs` centrally describe the fields, and `src/content.config.ts` assembles the same set of rules for every collection; the preset layer has `src/lib/editorMetadataPresets.mjs` maintain display names, selectable values, default values, type-to-category conversion and multilingual copy keys; the preview acceleration layer has `src/lib/metadataOnlyGlob.mjs` null out the entry render function and strip the body, render result and deferred render fields, clean up entries for deleted files and perform traditional/simplified normalization; the write-back layer is handled by the prototype application's form components, field guidance and diff generation.

### Preset Contract, Forms and Compatibility Rules

1. **Categories strictly follow the entity type**: tracks map to songs, releases map to albums, software voicebanks map to voicebanks, and virtual avatars map to people; a missing schema version returns null.
2. **Catalog matching supports CJK folding, romanized titles and aliases**: once a romanized title is updated the old spelling no longer hits, which shows it is the only retrieval source currently in effect.
3. **Input resolution must be deterministic**: identical names with different identifiers return an ambiguous status and a candidate list, and the "title · identifier" form disambiguates; an empty string returns the empty status, and no match returns the missing status.

Preset output must pass schema validation; batch append duties are deduplicated by entity identifier; track drag order and physical numbering are handled by two independent functions so that disc track numbers are not modified by mistake. Form components decide which fields to display from the visible allowlist according to the entity type, mark a field as a compatibility property when the fallback label equals the key name, and only render the remove button when the field already exists, is not required and belongs to the selection class of fields. Entity selector dispatch: related entities are open to all types, song identifiers are limited to tracks, the owning organization is limited to organizations or groups, taxonomy groups are limited to groups, main artists and performers are limited to people, virtual avatars, groups or software voicebanks, and parent organizations, organizers and labels are limited to organizations.

Diff generation ignores system fields and expands reference fields into entity names. The compatibility rules normalize with dot paths and perform double key matching against two selection tables so that old flat field names still take effect; null values are uniformly displayed as not filled in, and arrays first short-circuit on the serialized result and then compare by index; string arrays are trimmed and deduplicated when appending. Write-back is concentrated in the prototype's document tooling module, and the hard constraint is that the object produced by the UI must pass schema validation; the offline layer additionally has content validation and an editor-side schema sync script to prevent drift.

## Drafts and Autosave

### Article-Level Autosave

The controller in `src/lib/articleAutosave.mjs` receives a snapshot function, a save function, a status callback, an error callback, a savability predicate, a default delay of 1200 milliseconds and a replaceable timer callback.

| Capability | Behavior |
| --- | --- |
| Trigger | Marks the snapshot as dirty and starts the delayed cleanup |
| Flush | Runs the save serially and returns an awaitable promise |
| Resume | Lifts the conflict pause and reschedules |
| Offline retry | Flushes again when there is dirty data and it is not paused |
| Pause | Stops the timer and keeps the local dirty state |
| Accept result | Registers the current snapshot as the saved value |
| Destroy | Clears the timer and publishes the terminated state |
| Query | Exposes the writing and paused states |

Scheduling flow: after triggering, the timer is rescheduled; once it expires, confirm that it is not destroyed, not paused and allowed to save; when there is already an in-flight write, reuse the existing promise, otherwise compare the snapshot with the last successfully written value — if identical, publish the saved state directly, and if different, publish the saving state and call save; after success, keep looping if there is still dirty data; on conflict, enter the paused state and wait for an explicit resume; not being logged in or a network error maps to a login prompt or the offline state. The key points are debounce rather than throttle, input remaining usable during writes, and using a JSON signature to skip duplicate uploads; the module contains no blur or unload listeners.

### Entry Drafts and Prototype-Side Drafts

Entry drafts are stored in the browser's local storage and are read and written by `src/scripts/visualEditor.js` by identity, region and content mode; `src/lib/editorDraftStorage.mjs` is a pure function module responsible for key computation and ownership determination. The key space contains the scope key, the source text suffix key, the previous draft suffix key, the guest candidate key, the unconfirmed candidate key and the historical compatibility key. Ownership determination: closed when the draft is empty or the owner is an unconfirmed identity; guests can only open drafts with no explicit owner; other identities require the owner identifier to be exactly equal. Legacy handling: when the owner is not the current person, it is judged an external draft; when there is a definite owner and the visitor is neither a guest nor unconfirmed, it is judged a migration and the old key is deleted; everything else needs manual recovery. Candidate drafts must pass structural validation (parseable, version matches, type is in the allowlist, blocks are an array and contain metadata).

The draft structure in `prototypes/novel-editor/src/lib/local-drafts.ts` contains the document key, resource path, source string, attachments, review decision, related article, title, region, saved time, pending submission source text and node edit drafts; the active key is determined jointly by the host owner and the run mode; saving writes both the body draft and the active document pointer; the unclaimed function only reports drafts that belong to a guest or unconfirmed identity and have not been claimed. `prototypes/novel-editor/src/lib/node-edit-draft.ts` computes a stable signature by target type and records the original attributes and position range; on restore it validates the position interval in turn, recomputes the signature, relocates when the position is invalid but the type is unique, and appends the attributes to the end of the document without overwriting other blocks when everything is invalid. Drafts are not synced across accounts, and there is no cross-tab bus.

## Attachments and Image Insertion

### Upload Queue and Transport Configuration

An image passes through four boundaries: the attachment tooling validates it and generates a local submission copy, the upload queue handles transport, concurrency, timeouts and retries, album grouping validates copyright material, and the publication presentation layer generates media nodes. The queue factory in `src/lib/galleryUploadQueue.mjs` turns off automatic upload, passes in the file count, size and type limits from the shared configuration, maintains a job map by identifier and keeps a stop flag.

| Configuration item | Semantics |
| --- | --- |
| Endpoint | Takes the upload URL by file identifier, and throws a preparation error immediately when it cannot be obtained |
| Request headers and method | Reuses the job request headers, fixed to POST |
| Field name and form | The form item name is the image, with form body upload enabled |
| Metadata allowed to pass through | Only metadata fields |
| Credentials | Allowed to be carried |
| Concurrency limit | Comes from the shared concurrency configuration |
| Plugin timeout | Set to zero, with the actual timeout changed to 120 seconds by the request pre-hook |
| Retry decision | Network errors, timeouts, rate limiting and server errors are allowed through |
| Response parsing | Must return JSON, otherwise it is converted into a parse failure |

Cancellation is driven jointly by destruction, cancel all and the abort signal; once the stop flag is set it throws an abort error and destroys the instance; failure details try to parse the error message, error code, file identifier and entry identifier, and degrade to a network error, a timeout or an illegal response body when they cannot be parsed.

### Validation, Large Image Strategy and Manifests

The submission original image rules in `src/lib/editorAttachments.mjs`: only three extensions are accepted; the size stays within the attachment limit; the file header must start with a valid signature; the identifier comes from the full file hash; and the URL takes the shape of the identifier plus extension under the contribution subdirectory.

| Condition | Handling strategy |
| --- | --- |
| Not exceeding 4 MiB | Use the original image directly |
| Greater than 4 MiB | Generate a WebP submission copy, trying edge lengths of 3200, 2600, 2200 and 1800 pixels in turn along with the quality steps one by one |
| Greater than 25 MiB | Report an error and require going through the original image tutorial |
| Total pixel count exceeding about 48 million | Likewise requires going through the original image tutorial |
| Bitmap decoding API not supported | Falls back to the original image tutorial |
| Cannot be compressed within 4 MiB | Prompt the user to contact the maintainers |

The import manifest scans internal relative paths and absolute external links in the frontmatter and the body: external links only enter the manifest and get no local hash; internal paths look for a file of the same name in the public directory and are recorded as a missing reference when not found; the result contains the resource identifier, source URL, local hash, reference position and suggested related entity. The public manifest converts candidates into public media items and generates placeholder titles and site links for asset-only images, while a resource with neither a content reference nor an asset reference makes the build fail. Album grouping validation requires every group to have a character, image, author, source name and basis of use; official material must fill in the original source link, and licensed material needs a license note; the publication presentation layer composes titles in a three-part form of subject, work and purpose, rewrites Chinese titles according to the alias table, uses the source file name only as fallback material, and must not rewrite the incoming object. For the design on the visual archive side see /en/docs/repowiki/visual-archive-gallery/.

## Submission and the Receipt State Machine

### Stages, State and Locks

Submission has four stages: guidance and template selection, draft and lock validation, submitting for review, and receipt and progress tracking. The contribution center module exports a fixed tab order, an object that returns the title introduction and editor entry point by language, and an overview containing a four-step onboarding, a learning task table and pre-submission reminders; the learning path distinguishes editing within the site from modifying the repository directly.

```text
Editor submits -> articleSubmission.js validates relations -> draft endpoint carries the expected version and fingerprint -> render the conflict panel on conflict -> revision submission endpoint -> query the revision status -> write the receipt
```

The initialization function of `src/scripts/articleSubmission.js` receives the root element, the editor instance and the owner identifier; the state contains the unique operation identifier, the server revision number, the article identifier, the content fingerprint, the draft version, the submission base version, whether it has been submitted, whether it depends on server recovery, whether the conflict panel is shown and the pagination offset; the endpoints cover saving drafts by language, paginated reading of my proposals, reading revision and entry details, submitting a revision and publishing a revision. The error contract is fixed: a failed response creates an error object carrying the status code, error code and server identifier; an identity change throws an account-changed prompt; a submission conflict is wrapped as the draft conflict status code; when not logged in, the login menu is shown without interrupting the rest of the UI.

Concurrency protection is based on the expected version and expected fingerprint adjudicated by the server, and the client-side defenses include the unique operation identifier, carrying the expected version and fingerprint, pausing saving on failure, and the conflict panel forbidding silent overwrites. Conflict recovery: forking clears the revision number and fingerprint and restarts autosave; loading overwrites the local content with the server content and keeps a rollback button. After a submission failure it keeps querying the revision details, and only throws when the revision has entered a terminal state other than awaiting review.

| Scenario | Behavior |
| --- | --- |
| Revision parameter already present | Load the server draft or the pending revision and backfill the editing area |
| Article identifier already present | Query edit permission, throw immediately when there is no permission and issue no further draft request |
| Admin mode | After a successful submission, publish the article instead and jump to the content management list |
| Guest or unverified account | Skip autosave, only save the necessary draft and prompt the restricted state |

### Receipts, Guidance and Link Safety

The receipt is a pure presentation layer: the host must provide an element carrying the container attribute, the callback fills in the number, status, progress link, strong title, record label and progress link label, and then restores the container from its hidden state; it returns silently when the container is missing, and the receipt is only displayed when the number exists, so the most common reasons for a missing receipt are a missing container, an uncalled function or an empty number. Key boundary: the submission script is only responsible for submitting for review at the network level; it does not push branches and does not create merge requests, and the semantics of a "successful receipt" is that the content has been submitted for review rather than that the proposal has been merged and gone live. The target normalization function for contribution guidance rejects null values, pseudo protocols, paths outside the content directory, directory traversal, double-encoded traversal and illegal percent escapes. `src/lib/savedEntryLink.mjs` only matches the five language prefixes and filters out query strings and hashes, and its upgrade function has a maximum timeout of 12 seconds and only replaces when the anchor is still connected and the URL has not changed.

## Preview and Remote Proxy

The preview factory in `src/lib/editorDocumentPreview.mjs` receives metadata entries and the redirect map, creates a read-only entity registry, and returns a render function for a single source string: the body must be a string and must not exceed about 1.2 MB; it splits the frontmatter (allowing a BOM and both line break forms); YAML parse failure throws; the frontmatter must be non-empty, not an array and a plain object; the language takes the metadata-defined value, otherwise falls back to simplified Chinese; it uses the draft registry to produce the editing context; it renders the body and replaces internal links with targets carrying the context; for the editorial article type the info returns null, otherwise it generates the entity info model.

The preview runtime build script requires the backend path to be passed explicitly, traverses the Markdown files of the three authoring languages under the content directory, extracts frontmatter whose schema version is 2, runs a consistency check with the canonical route function (losing the canonical navigation metadata fails the build), reads the entity redirect file, bundles the preview function into ESM and replaces the YAML parser with a browser-side module, and at the same time writes out the backend generated code, metadata files, runtime manifest and speech preview styles. "Preview without rebuilding the site" means that the runtime and manifest need to be built in advance, but a full site build is not required.

`src/lib/editorLocaleNavigation.mjs` generates the editor URL and resolves the source file language according to the UI language: simplified, traditional and Cantonese UIs all produce simplified Chinese source files, while Japanese and English UIs each produce their corresponding source file; when the target parameter exists and passes validation, the file name is rewritten with the target language suffix; an unsupported UI language throws a type error. The differences between the development state and the online state are concentrated in the startup script, enable switch, local mode, API base URL and listening method.

## Module Responsibility Reference Table

| Module / path | Core responsibility | Key inputs, outputs or dependencies |
| --- | --- | --- |
| `prototypes/novel-editor/src` | Standalone editor application source | Ships with its own dependencies and dev server |
| `scripts/build-editor-workbench.mjs` | Installs, builds and copies artifacts | Outputs the public editor directory |
| `src/components/editor/NovelWorkbench.astro` | Mounts the workbench and injects host information | Depends on the asset manifest and configuration |
| `src/lib/editorConfig.mjs` | Environment variable convergence | Outputs the switch, local mode and base URL |
| `prototypes/novel-editor/src/lib/editor-host.ts` | Host communication contract | Descriptor, request forwarding, image registration |
| `src/lib/visualEditor.mjs` | Block types, import and export, draft structure | Depends on rich text and schema |
| `src/lib/editorLyrics.mjs` | Parsing, formatting and time order validation | Outputs the line dataset and errors carrying line numbers |
| `src/lib/editorEntityMention.mjs` | Normalization, link validation, search and mention building | Depends on the contract and CJK folding |
| `src/lib/editorMetadataPresets.mjs` | Preset categories, catalog matching, batch duties | Output must pass schema validation |
| `src/lib/articleAutosave.mjs` | Debounce, serial writes and conflict pause | Outputs the status and pause flag |
| `src/lib/editorDraftStorage.mjs` | Draft key computation, ownership and legacy handling | Pure functions |
| `src/lib/editorAttachments.mjs` | Size and type validation, copy generation, hash naming | Outputs a stable URL under the contribution directory |
| `src/lib/galleryUploadQueue.mjs` | Upload queue, concurrency, timeout, retry and cancellation | Outputs results collected per job |
| `src/scripts/articleSubmission.js` | Draft saving, submission, fallback, permission check | Carries the operation identifier, version and fingerprint |
| `src/lib/editorDocumentPreview.mjs` | Editor document preview rendering | Outputs HTML, metadata and the info model |

## Edge Conditions and Common Failure Quick Reference

| Symptom | Check first |
| --- | --- |
| Workbench does not load | Whether the editor build has been run; whether the enable switch is true; whether caches are mixed; whether the artifacts include the public editor directory |
| Preview blank screen or proxy failure | Whether the preview runtime and manifest have been generated; whether the endpoint returns 404; whether the backend is bound to the local loopback; whether the base URL was mistakenly set to the online domain |
| Parsing or frontmatter errors | Illegal HTML, broken table syntax, unclosed fences; whether the delimiter markers are closed; indentation and multibyte punctuation |
| Lyrics import errors | Timestamp format; multiple timestamps on the same line; whether the alternating layout has an even number of lines; whether translation timestamps are consistent; whether times are non-decreasing |
| Entity mention or ruby annotation not working | Whether the type and collection are in the allowlist; whether the link is a stable path; whether the shorthand is right against the cursor, does not exceed 80 characters and does not span lines |
| Draft or autosave anomalies | Whether it is paused due to a conflict; whether the scope has changed; whether the candidate draft passed structural validation; whether the browser cleared storage |
| No receipt after submission | Whether the container attribute exists; whether the display function was called; whether the number is empty; whether the call happened before the container was inserted |
| Conflict panel appears | Compare the local and server content, prefer forking to keep local changes, and use overwrite only to deliberately replace the server content |
| Image upload fails or a large image is rejected | Whether the response body can be parsed; the error code and entry identifier; whether the size or pixel limit was exceeded; external links should first be moved into the public directory |
