// Independent QA checks for the "nearby" feature: static wiring, copy coverage,
// header scope, whole-site presence mounting and client-side privacy ordering.
// These tests never modify product code; they only read it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nearbyCopy } from '../src/lib/nearbyCopy.mjs';
import { supportedLocales } from '../src/lib/i18n.mjs';
import { NEARBY_DEFAULTS } from '../src/lib/nearby/service.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = read('src/pages/[locale]/nearby.astro');
const script = read('src/scripts/nearbyPage.js');
const presence = read('src/scripts/nearbyPresence.js');
const presenceComponent = read('src/components/NearbyPresence.astro');
const headers = read('public/_headers');
const baseLayout = read('src/layouts/BaseLayout.astro');
const workspaceLayout = read('src/layouts/WorkspaceLayout.astro');
const docsLayout = read('src/layouts/DocsLayout.astro');

test('every copy key used by the page and its script exists in every supported locale', () => {
  const keys = new Set();
  for (const match of page.matchAll(/\bc\.([A-Za-z0-9_]+)/g)) keys.add(match[1]);
  for (const match of script.matchAll(/(?<![A-Za-z0-9_])t\('([A-Za-z0-9_]+)'/g)) keys.add(match[1]);
  for (const match of script.matchAll(/'(radius100|radius500|radius1km|radius10km)'/g)) keys.add(match[1]);
  assert.ok(keys.size > 100, `expected >100 referenced copy keys, got ${keys.size}`);
  for (const locale of supportedLocales) {
    const copy = nearbyCopy(locale);
    const missing = [...keys].filter((key) => !(key in copy)).sort();
    assert.deepEqual(missing, [], `${locale} is missing copy keys: ${missing.join(', ')}`);
  }
});

test('formatted copy keys carry the placeholders the script substitutes', () => {
  const required = {
    resultsCount: ['count'],
    onlineCountLabel: ['count'],
    listAnnounce: ['count'],
    onlineCountAnnounce: ['count'],
    filtersAnnounce: ['radius'],
    nearestAnnounce: ['name', 'distance'],
    clusterAnnounce: ['count'],
    clusterLabel: ['count'],
    errorRateLimitedSeconds: ['seconds'],
  };
  for (const locale of supportedLocales) {
    const copy = nearbyCopy(locale);
    for (const [key, placeholders] of Object.entries(required)) {
      for (const placeholder of placeholders) {
        assert.ok(copy[key]?.includes(`{${placeholder}}`), `${locale}.${key} is missing {${placeholder}}`);
      }
    }
  }
});

test('geolocation permissions are opened only for the five localized nearby routes', () => {
  const blocks = headers.split(/\n(?=\S)/).map((block) => block.split('\n')).filter((lines) => lines.length && lines[0].trim());
  const parsed = blocks.map((lines) => ({ path: lines[0].trim(), lines: lines.slice(1).join('\n') }));
  const scoped = parsed.filter((block) => /geolocation=\(self\)/.test(block.lines));
  const expectedPaths = supportedLocales.flatMap((locale) => [`/${locale}/nearby`, `/${locale}/nearby/*`]).sort();
  assert.deepEqual(scoped.map((block) => block.path).sort(), expectedPaths, 'geolocation=(self) must exist only for nearby routes');
  const globalRule = parsed.find((block) => block.path === '/*');
  assert.ok(globalRule, 'global header block is missing');
  assert.doesNotMatch(globalRule.lines, /geolocation=/, 'the site-wide default must not conflict with the nearby geolocation allowlist (multiple Permissions-Policy headers intersect)');
  for (const block of scoped) assert.match(block.lines, /camera=\(\), microphone=\(\), geolocation=\(self\)/, `${block.path} keeps the other permissions denied`);
});

test('the site-wide presence heartbeat is mounted once per BaseLayout page and covers every layout', () => {
  assert.equal((baseLayout.match(/import NearbyPresence from/g) || []).length, 1);
  assert.equal((baseLayout.match(/<NearbyPresence \/>/g) || []).length, 1);
  assert.match(presenceComponent, /data-nearby-presence/);
  assert.match(presenceComponent, /import '\.\.\/scripts\/nearbyPresence\.js'/);
  assert.match(workspaceLayout, /import BaseLayout from '\.\/BaseLayout\.astro'/);
  assert.match(docsLayout, /import BaseLayout from '\.\/BaseLayout\.astro'/);
  assert.match(workspaceLayout, /<BaseLayout/);
  assert.match(docsLayout, /<BaseLayout/);
});

test('the presence client boots once per page, probes login once, and never reads location', () => {
  assert.doesNotMatch(presence, /geolocation|navigator\.geolocation|latitude|longitude|coords/i);
  assert.match(presence, /fetchJson\('me'/);
  assert.equal((presence.match(/^ {2}void boot\(\);$/gm) || []).length, 1, 'boot must be scheduled once at module start');
  assert.equal((presence.match(/'me'/g) || []).length, 1, 'there must be a single viewer probe implementation');
  assert.match(presence, /scheduleRetry/, 'a transient 503 must have a retry path');
  assert.match(presence, /determineViewer[\s\S]*?startHeartbeat\(viewerId\)/);
  for (const call of ['presence/heartbeat', 'presence/end']) {
    assert.ok(presence.includes(call), `missing ${call}`);
  }
  assert.match(presence, /body: JSON\.stringify\(\{ sessionId \}\)/);
  assert.doesNotMatch(presence, /body: JSON\.stringify\(\{[^}]*latitude/, 'heartbeat body must not include coordinates');
});

test('client heartbeat interval leaves a safe margin under the server presence timeout', () => {
  const heartbeatMs = Number(presence.match(/const HEARTBEAT_MS = (\d+)/)?.[1]);
  assert.ok(Number.isFinite(heartbeatMs), 'HEARTBEAT_MS must be a numeric constant');
  const timeoutSeconds = NEARBY_DEFAULTS.presenceTimeoutSeconds;
  const serverHeartbeatSeconds = NEARBY_DEFAULTS.heartbeatSeconds;
  assert.ok(timeoutSeconds > serverHeartbeatSeconds, 'presence timeout must exceed the heartbeat interval');
  assert.ok(heartbeatMs < timeoutSeconds * 1000, 'client heartbeat must be more frequent than the server timeout');
  assert.ok(timeoutSeconds * 1000 >= heartbeatMs * 2, 'timeout must leave room for at least one missed heartbeat');
});

test('raw geolocation is only requested after site consent, quantized before upload, and never persisted', () => {
  const requestLocation = script.slice(script.indexOf('function requestLocation()'), script.indexOf('async function saveShare'));
  assert.ok(requestLocation.indexOf('state.consent?.granted') < requestLocation.indexOf('navigator.geolocation.getCurrentPosition'));
  assert.match(requestLocation, /quantizeToCell\(\{ latitude, longitude \}\)/);
  const saveShare = script.slice(script.indexOf('async function saveShare'), script.indexOf('function renderShareDetails'));
  assert.doesNotMatch(saveShare, /latitude|longitude/);
  assert.match(saveShare, /cell,/);
  assert.doesNotMatch(script, /(?:local|session)Storage\.setItem\([^)]*(?:latitude|longitude|coords|geolocation)/i);
  assert.doesNotMatch(script, /console\.(?:log|info|debug)\([^)]*(?:latitude|longitude|coords)/i);
  assert.doesNotMatch(script, /localStorage\.setItem\(CONSENT_KEY, JSON\.stringify/, 'only the consent decision string may be stored');
});

test('manual picking and the share manager also require site consent', () => {
  const startManual = script.slice(script.indexOf('function startManualPick()'), script.indexOf('function cancelManualPick'));
  assert.match(startManual, /state\.consent\?\.granted/);
  assert.ok(startManual.indexOf('state.consent?.granted') < startManual.indexOf('setManualPickMode'));
  const saveShare = script.slice(script.indexOf('async function saveShare'), script.indexOf('function renderShareDetails'));
  assert.match(saveShare, /consentVersion: state\.config\?\.consentVersion/);
});

test('map failure never blocks the list or filters (degraded mode ordering)', () => {
  assert.match(script, /await Promise\.all\(\[initMap\(\), refreshList\(\)\]\)/);
  const initMap = script.slice(script.indexOf('async function initMap'), script.indexOf('function retryMap'));
  assert.match(initMap, /catch \(error\)/);
  assert.match(initMap, /showMapUnavailable/);
  const refreshList = script.slice(script.indexOf('async function refreshList'), script.indexOf('function scheduleRefresh'));
  assert.doesNotMatch(refreshList, /state\.map|state\.mapReady/, 'list refresh must not depend on the map being ready');
  const renderListState = script.slice(script.indexOf('function renderListState'), script.indexOf('function selfCardItem'));
  assert.doesNotMatch(renderListState, /state\.map|state\.mapReady/);
});

test('nearest user outside the radius is only announced, never applied as a filter', () => {
  const renderNearest = script.slice(script.indexOf('function renderNearest'), script.indexOf('async function queryNearest'));
  assert.match(renderNearest, /nearestOutside/);
  assert.doesNotMatch(renderNearest, /setRadius\(|state\.radius\s*=/, 'outsideRadius must not change the selected radius');
  assert.match(renderNearest, /nearestView/);
  const queryNearest = script.slice(script.indexOf('async function queryNearest'), script.indexOf('function setSync'));
  assert.match(queryNearest, /onlineOnly=\$\{state\.onlineOnly \? 1 : 0\}/);
});

test('filters write only radius/online to the URL and never a coordinate', () => {
  const updateUrl = script.slice(script.indexOf('function updateUrl'), script.indexOf('function setRadius'));
  assert.match(updateUrl, /searchParams\.set\('radius'/);
  assert.match(updateUrl, /searchParams\.set\('online'/);
  assert.doesNotMatch(updateUrl, /lat|lng|longitude|coordinate/i);
});

test('every DOM hook queried by the page script exists in the page markup', () => {
  const dynamicSelectors = new Set(['[data-user-id]', '[data-user-id="', '[data-consent-error]', '[data-cluster-highlight]']);
  const selectors = new Set();
  for (const match of script.matchAll(/\$\$?\('([^']+)'/g)) {
    if (match[1].startsWith('[') || match[1].startsWith('.')) selectors.add(match[1]);
  }
  const missing = [...selectors].filter((selector) => {
    if ([...dynamicSelectors].some((prefix) => selector.startsWith(prefix))) return false;
    if (selector === '.nearby-side-panel') return !page.includes('class="nearby-side-panel"');
    if (selector === '.nearby-dialog-actions') return !page.includes('nearby-dialog-actions');
    const attribute = selector.slice(1, selector.indexOf(']'));
    return !page.includes(attribute);
  });
  assert.deepEqual(missing, [], `page is missing DOM hooks: ${missing.join(', ')}`);
});

test('the page script is idempotent under duplicate script evaluation', () => {
  assert.match(script, /root\.dataset\.nearbyReady !== 'true'/);
  assert.match(script, /root\.dataset\.nearbyReady = 'true'/);
});

test('the verification document exists and lists unverified boundaries', () => {
  const verification = read('docs/nearby/VERIFICATION.md');
  for (const topic of ['Node', '地图', '浏览器', 'Cookie', '中国大陆', 'D1']) {
    assert.match(verification, new RegExp(topic), `VERIFICATION.md should mention ${topic}`);
  }
});
