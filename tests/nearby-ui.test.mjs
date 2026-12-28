import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cssSource = readFileSync(new URL('../src/styles/nearby.css', import.meta.url), 'utf8');

/** Remove comments so structural assertions never match documentation text. */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

const css = stripComments(cssSource);
const flat = css.replace(/\s+/g, ' ').trim();
const tight = css.replace(/\s+/g, '');
const quoteNormalized = css.replace(/"/g, "'");

/** Extract the body of the first @media block whose prelude contains `query`. */
function mediaBlock(source, query) {
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf('@media', cursor);
    if (start === -1) return null;
    const open = source.indexOf('{', start);
    if (open === -1) return null;
    const prelude = source.slice(start + '@media'.length, open).replace(/\s+/g, ' ');
    if (prelude.includes(query)) {
      let depth = 1;
      let index = open + 1;
      for (; index < source.length && depth > 0; index += 1) {
        if (source[index] === '{') depth += 1;
        else if (source[index] === '}') depth -= 1;
      }
      return source.slice(open + 1, index - 1);
    }
    cursor = open + 1;
  }
  return null;
}

const reducedMotion = mediaBlock(css, 'prefers-reduced-motion');
const desktop = mediaBlock(css, 'min-width: 960px');
const mobile = mediaBlock(css, 'max-width: 959px');
const coarse = mediaBlock(css, 'pointer: coarse');

test('the stylesheet exists with content and stays page-scoped', () => {
  assert.ok(cssSource.trim().length > 3000, 'nearby.css should contain the full page treatment');
  assert.ok(css.includes('.nearby-page'), 'all selectors anchor at .nearby-page');
  // Every top-level selector that mentions html/body must still be scoped by .nearby-page.
  for (const match of css.matchAll(/(^|\})\s*(html|body)[^{]*\{/g)) {
    assert.ok(match[0].includes('.nearby-page'), `unscoped global selector: ${match[0].slice(0, 80)}`);
  }
});

test('no new global theme, reset, import, font-face or universal reset', () => {
  assert.doesNotMatch(css, /:root\b/, 'must not use :root');
  assert.doesNotMatch(css, /(^|\})\s*(html|body)\s*\{/m, 'must not restyle bare html/body');
  assert.doesNotMatch(css, /(^|\})\s*\*\s*\{/, 'must not ship a universal reset');
  assert.doesNotMatch(css, /(^|[;{])\s*--theme-[a-z0-9-]+\s*:/, 'must not define new theme tokens');
  assert.doesNotMatch(css, /(^|[;{])\s*--ui-[a-z0-9-]+\s*:/, 'must not redefine ui tokens');
  assert.doesNotMatch(css, /@import\b/, 'no extra stylesheet imports');
  assert.doesNotMatch(css, /@font-face\b/, 'no font loading');
  assert.doesNotMatch(css, /\*\s*\{\s*(margin|padding)\s*:\s*0/, 'no margin/padding reset');
});

test('colors and fonts come only from existing design tokens', () => {
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'no hard-coded hex colors');
  assert.doesNotMatch(css, /\brgba?\s*\(\s*[-+]?(?:\d|\.\d)/i, 'no literal rgb/rgba colors; use rgb(var(--theme-*-rgb)/…)');
  assert.match(css, /rgb\(var\(--theme-(fg|bg)-rgb\)\s*\//, 'translucent colors use theme rgb tokens');
  assert.match(css, /var\(--ui-color-/, 'status colors use ui tokens');
  assert.match(css, /var\(--ui-radius-/, 'radii use ui tokens');
  assert.match(css, /var\(--ui-space-/, 'spacing uses ui tokens');
  assert.match(css, /var\(--font-(sans|serif|mono)\)/, 'existing font stacks only');
  for (const decl of css.matchAll(/font-family\s*:\s*([^;}]+)/g)) {
    assert.ok(/var\(--font-/.test(decl[1]), `font-family must use site tokens: ${decl[1].trim()}`);
  }
  assert.doesNotMatch(css, /url\s*\(/, 'no remote or bundled external assets');
  assert.doesNotMatch(css, /https?:/, 'no remote URLs');
});

test('reduced motion disables sheet/dialog transitions and spinner animations', () => {
  assert.ok(reducedMotion, 'prefers-reduced-motion block required');
  const motion = reducedMotion.replace(/\s+/g, '');
  assert.match(motion, /transition:none!important/, 'transitions must stop');
  assert.match(motion, /animation:none!important/, 'animations must stop');
  assert.match(tight, /@keyframesnearby-spin/, 'loading spinner still defined for full-motion users');
});

test('desktop >=960px is map plus a 360px sidebar', () => {
  assert.ok(desktop, '@media (min-width: 960px) required');
  assert.match(flat, /--nearby-side-width: 360px/, 'sidebar width token is 360px');
  const desktopFlat = desktop.replace(/\s+/g, ' ');
  assert.match(
    desktopFlat,
    /grid-template-columns: minmax\(0, 1fr\) var\(--nearby-side-width\)/,
    'desktop layout is fluid map + fixed sidebar'
  );
  assert.match(desktopFlat, /\.nearby-side-panel \{ height: 100%; max-height: 100%; \}/, 'sidebar matches map height');
});

test('mobile <960px maps the main region with a collapsible bottom sheet', () => {
  assert.ok(mobile, '@media (max-width: 959px) required');
  assert.match(tight, /--nearby-panel-collapsed:35vh/, 'collapsed sheet is ~35vh');
  assert.match(tight, /--nearby-panel-expanded:75vh/, 'expanded sheet is ~75vh');
  const mobileFlat = mobile.replace(/\s+/g, ' ');
  assert.match(mobileFlat, /\.nearby-side-panel \{[^}]*height: var\(--nearby-panel-collapsed\)/, 'sheet starts collapsed');
  assert.match(mobileFlat, /height: var\(--nearby-panel-expanded\)/, 'expanded signal grows the sheet');
  assert.match(mobileFlat, /data-panel-expanded='true'/, 'page-level expanded attribute supported');
  assert.match(mobileFlat, /aria-expanded='true'/, 'aria-expanded fallback supported');
  assert.match(mobileFlat, /\[data-panel-toggle\] \{ position: relative; display: flex;/, 'panel handle is visible on mobile');
  assert.match(flat, /\[data-panel-toggle-mobile\] \{ display: none; \}/, 'the floating toggle stays hidden');
  assert.doesNotMatch(mobileFlat, /\[data-panel-toggle-mobile\] \{[^}]*display: (?!none)/, 'mobile uses a single panel handle');
  assert.match(mobileFlat, /inset: 0 0 var\(--nearby-panel-collapsed\) 0/, 'map keeps its bottom controls above the sheet');
});

test('focus-visible uses the shared focus width and accent token', () => {
  assert.match(tight, /outline:var\(--ui-focus-width\)solidvar\(--ui-color-accent\)/, 'focus ring tokens');
  assert.match(tight, /outline-offset:var\(--ui-focus-offset\)/, 'focus offset token');
  assert.match(css, /:focus-visible/, 'keyboard focus is styled');
  assert.match(tight, /button\[data-radius\]:focus-visible|\.nearby-page:is\(a,button/, 'interactive page controls participate');
});

test('vector regions show polygon focus and selection without a rectangular outline', () => {
  assert.match(flat, /html body \.nearby-page \.nearby-groups-vector :is\(\[data-subdivision\], \[data-subdivision\] \*\):is\(:focus, :focus-visible\) \{ outline: none; outline-offset: 0; box-shadow: none; border-radius: 0;/);
  assert.match(flat, /:is\(:hover, :focus-visible\):not\(\[aria-pressed='true'\], \[data-match\]\) > path \{ fill: rgb\(var\(--theme-fg-rgb\) \/ calc\(var\(--nearby-region-fill, \.08\) \+ \.08\)\); stroke: var\(--theme-fg\);/);
  assert.match(flat, /:is\(\[aria-pressed='true'\], \[data-match\]\) > path \{ fill: rgb\(var\(--theme-fg-rgb\) \/ \.82\);/);
  assert.match(flat, /\[data-map-active-outline\] \{ fill: none;[^}]*pointer-events: none;/);
  assert.match(flat, /\[data-map-badges\] \{ pointer-events: none; \}/);
});

test('hover, active and disabled states match the workspace control language', () => {
  assert.match(tight, /:hover\{border-color:var\(--nearby-line-strong\);background:var\(--nearby-surface-strong\)/, 'hover uses surface + border lift');
  assert.match(tight, /opacity:\.45;cursor:not-allowed;pointer-events:none/, 'disabled controls dim and stop');
  assert.match(tight, /\[aria-pressed='true'\]\{border-color:var\(--obs-border-strong,var\(--nearby-line-strong\)\);background:var\(--obs-indicator-bg,var\(--nearby-surface-strong\)\)/, 'pressed radius segment uses Observatory indicator surface');
});

test('offline users get grayscale avatars plus a literal text badge', () => {
  assert.match(css, /grayscale\(1\)/, 'offline avatar filtering');
  const offlineRule = quoteNormalized
    .split('}')
    .find((rule) => rule.includes('[data-online=\'false\']') && rule.includes('[data-offline-label]'));
  assert.ok(offlineRule, 'offline items reveal their text badge');
  assert.match(offlineRule, /display: inline-flex/, 'offline text badge is displayed');
  const badgeRule = quoteNormalized
    .split('}')
    .find((rule) => rule.includes('[data-offline-label]') && rule.includes('.nearby-offline-badge') && rule.includes('display: none'));
  assert.ok(badgeRule, 'offline badge stays hidden for online users');
  const markerBadgeRule = quoteNormalized
    .split('}')
    .find((rule) => rule.includes('.nearby-map-panel') && rule.includes('[data-offline-label]') && rule.includes('display: inline-flex'));
  assert.ok(markerBadgeRule, 'provider marker offline text badge remains visible');
  assert.match(tight, /\[data-online='true'\].*?border-color:color-mix\(/, 'online avatars keep a colored ring');
});

test('selected list item is visibly distinct from hover', () => {
  assert.match(css, /\[aria-selected='true'\]/, 'aria-selected supported');
  assert.match(css, /\[data-selected='true'\]/, 'data-selected supported');
  assert.match(tight, /box-shadow:inset2px00var\(--ui-color-accent\)/, 'selection shows an accent rail');
});

test('every DOM-contract node is covered by a selector', () => {
  const selectors = [
    '.nearby-toolbar',
    '[data-radius-group]',
    '[data-radius]',
    '[data-nearest]',
    '[data-recenter]',
    '[data-nearby-online-only]',
    '[data-global-online]',
    '[data-scope-online]',
    '[data-open-share-manager]',
    '.nearby-layout',
    '.nearby-map-panel',
    '[data-map-container]',
    '[data-map-status]',
    '[data-map-attribution]',
    '[data-map-retry]',
    '[data-map-unavailable]',
    '.nearby-side-panel',
    '[data-panel-toggle]',
    '[data-panel-body]',
    '[data-result-count]',
    '[data-online-count]',
    '[data-nearest-result]',
    '[data-list]',
    '[data-status-loading]',
    '[data-status-empty]',
    '[data-status-error]',
    '[data-status-location]',
    '[data-presence-sync]',
    '[data-sync-time]',
    '[data-panel-toggle-mobile]',
    '[data-user-card]',
    '[data-consent-dialog]',
    '[data-share-manager]',
    '[data-manual-picker]',
    '[data-dev-badge]',
  ];
  for (const selector of selectors) {
    assert.ok(css.includes(selector), `missing styles for contract node ${selector}`);
  }
  assert.match(flat, /aria-pressed/, 'radius buttons expose their pressed state');
  assert.match(flat, /data-online/, 'list items expose online state');
});

test('dialogs scroll internally, contain overscroll and style every dialog', () => {
  assert.match(tight, /dialog:is\(\[data-user-card\],\[data-consent-dialog\],\[data-share-manager\],\[data-manual-picker\]\)/, 'all page dialogs share one shell');
  assert.match(tight, /dialog\.nearby-dialog/, 'the shared .nearby-dialog class is covered');
  assert.match(tight, /max-height:calc\(100dvh-24px\)/, 'dialogs never exceed the viewport');
  assert.match(tight, /overflow-y:auto/, 'dialog content scrolls inside the dialog');
  assert.match(tight, /overscroll-behavior:contain/, 'wheel/touch scrolling does not chain to the map or page');
  assert.match(tight, /dialog::backdrop/, 'dialog backdrop is themed');
  assert.match(tight, /animation:nearby-dialog-in/, 'dialog entrance is defined');
});

test('light and dark themes both stay token-driven', () => {
  assert.match(quoteNormalized, /html\[data-theme='light'\] \.nearby-page/, 'light theme overlay contrast is tuned');
  assert.match(quoteNormalized, /html\[data-theme='light'\] \.nearby-page \[data-map-attribution\]/, 'attribution repainted for light theme');
  // Dark mode is the default token set; no explicit dark override is needed.
  assert.doesNotMatch(css, /data-theme='dark'/, 'dark mode relies on the default token set');
});

test('320px viewport cannot be forced wider by fixed sizing', () => {
  assert.ok(mobile, 'mobile block required for the 320px check');
  const mobileTight = mobile.replace(/\s+/g, '');
  assert.doesNotMatch(mobileTight, /min-width:(?:3[3-9]\d|[4-9]\d\d|\d{4,})px/, 'no min-width above 320px in the mobile layout');
  assert.doesNotMatch(mobileTight, /width:360px/, 'the 360px sidebar width is desktop-only');
  const mobileFlat = mobile.replace(/\s+/g, ' ');
  assert.match(mobileFlat, /\[data-radius-group\] \{ flex: 1 1 100%;/, 'radius segments share one full-width row');
  assert.match(mobileFlat, /button\[data-radius\] \{ flex: 1 1 0; min-width: 0;/, 'segments shrink instead of overflowing');
  assert.match(tight, /--nearby-side-width:360px/, 'desktop sidebar width is a variable, not a fixed element width');
  assert.match(tight, /\.nearby-page\{[^}]*min-width:0;[^}]*max-width:100%;[^}]*overflow-x:clip/, 'page frame clips accidental horizontal overflow');
  assert.match(tight, /overflow-wrap:anywhere/, 'long names/attribution may wrap');
});

test('map overlays stay above the sheet but out of the map interaction surface', () => {
  assert.match(tight, /\[data-map-container\]\{position:absolute;inset:0/, 'map container fills the panel on desktop');
  assert.match(tight, /\[data-map-status\]\{position:absolute/, 'map status floats over the map');
  assert.match(tight, /\[data-map-retry\]\{position:absolute/, 'retry entry point floats over the map');
  assert.match(tight, /\[data-map-unavailable\]\{position:absolute;inset:0/, 'degraded state covers the map panel');
  assert.match(tight, /\[data-map-unavailable\]\[hidden\]|\[hidden\]\{display:none!important;?\}/, 'hidden contract nodes stay hidden');
});

test('page copy helpers used by the frozen markup are styled', () => {
  for (const selector of [
    '.nearby-radius-note',
    '.nearby-note',
    '.nearby-scope-note',
    '.nearby-visually-hidden',
    '.nearby-dialog-eyebrow',
    '.nearby-manual-actions',
  ]) {
    assert.ok(css.includes(selector), `missing helper class ${selector}`);
  }
  assert.match(tight, /\.nearby-visually-hidden\{position:absolute;width:1px;height:1px/, 'sr-only helper is complete');
  assert.match(tight, /\[data-share-status\][^{}]*:empty/, 'empty share status collapses');
  assert.match(tight, /\[data-user-card-body\][^{}]*:empty/, 'empty user card collapses');
});

test('page imports the scoped stylesheet and keeps the frozen DOM hooks', () => {
  const pageSource = readFileSync(new URL('../src/pages/[locale]/nearby.astro', import.meta.url), 'utf8');
  assert.match(pageSource, /import '\.\.\/\.\.\/styles\/nearby\.css';/, 'page imports ../../styles/nearby.css');
  assert.doesNotMatch(pageSource, /import '\.\.\/styles\/nearby\.css';/, 'no broken ../styles import');
  assert.match(pageSource, /class="nearby-page"/, 'page-scope root exists');
  assert.match(pageSource, /data-panel-expanded="false"/, 'collapsed-by-default panel state exists');
  assert.match(pageSource, /<dialog class="nearby-dialog"/, 'dialogs carry the shared nearby-dialog class');
  for (const hook of [
    'data-radius-group',
    'data-radius',
    'data-nearest',
    'data-recenter',
    'data-nearby-online-only',
    'data-global-online',
    'data-scope-online',
    'data-open-share-manager',
    'nearby-layout',
    'nearby-map-panel',
    'data-map-container',
    'data-map-status',
    'data-map-attribution',
    'data-map-retry',
    'data-map-unavailable',
    'nearby-side-panel',
    'data-panel-toggle',
    'data-panel-toggle-mobile',
    'data-panel-body',
    'data-result-count',
    'data-online-count',
    'data-nearest-result',
    'data-list',
    'data-status-loading',
    'data-status-empty',
    'data-status-error',
    'data-status-location',
    'data-presence-sync',
    'data-sync-time',
    'data-user-card',
    'data-consent-dialog',
    'data-share-manager',
    'data-manual-picker',
    'data-dev-badge',
  ]) {
    assert.ok(pageSource.includes(hook), `page is missing frozen DOM hook ${hook}`);
  }
});

test('coarse pointers receive 44px tap targets', () => {
  assert.ok(coarse, 'pointer: coarse block required');
  const coarseTight = coarse.replace(/\s+/g, '');
  assert.match(coarseTight, /min-height:44px/, 'touch targets grow on touch devices');
  assert.match(coarseTight, /:is\(\[data-global-online\],\[data-scope-online\]\),[^{}]*\{min-height:44px/, 'online counters match the toolbar on touch');
});

test('map controls and observer counters align with the shared 40px controls', () => {
  assert.match(flat, /\.nearby-group-map > \.nearby-groups-controls \{ align-items: flex-end;/);
  assert.match(flat, /\.nearby-groups-controls \.workspace-button, \.nearby-page \.nearby-mode-group \.workspace-button \{[^}]*min-height: 2\.5rem;/);
  assert.match(flat, /:is\(\[data-global-online\], \[data-scope-online\]\) \{[^}]*align-items: center;[^}]*min-height: 40px;/);
});
