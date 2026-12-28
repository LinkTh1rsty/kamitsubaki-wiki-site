import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nearbyCopy } from '../src/lib/nearbyCopy.mjs';
import { featuresFor } from '../src/lib/siteFeatures.mjs';

const page = readFileSync(new URL('../src/pages/[locale]/nearby.astro', import.meta.url), 'utf8');
const script = readFileSync(new URL('../src/scripts/nearbyPage.js', import.meta.url), 'utf8');
const presence = readFileSync(new URL('../src/scripts/nearbyPresence.js', import.meta.url), 'utf8');
const baseLayout = readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');
const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');

test('the page is a real localized Astro route using the shared workspace layout', () => {
  assert.match(page, /getStaticPaths\(\)/);
  assert.match(page, /supportedLocales\.map/);
  assert.match(page, /WorkspaceLayout/);
  assert.match(page, /import '\.\.\/\.\.\/styles\/nearby\.css';/);
  assert.match(page, /data-consent-dialog/);
  assert.match(page, /data-user-card/);
  assert.match(page, /data-share-manager/);
  assert.match(page, /const radii = \[100, 500, 1000, 10000\]/);
  assert.match(page, /data-radius=\{radius\}/);
  assert.match(page, /data-nearest/);
  assert.match(page, /data-recenter/);
  assert.match(page, /data-online-only/);
  assert.match(page, /data-open-share-manager/);
  assert.match(page, /noindex/);
});

test('consent explainer contains every required disclosure in all supported copy sets', () => {
  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    const copy = nearbyCopy(locale);
    for (const key of [
      'consentTitle', 'consentIntro', 'consentPointPurpose', 'consentPointBlur',
      'consentPointAccuracy', 'consentPointLogout', 'consentPointControl',
      'consentAgree', 'consentDecline', 'radiusNote', 'listSortNote',
      'offline', 'online', 'lastShared', 'globalOnline', 'nearbyOnline',
      'mapFallback', 'mapRetry', 'manualSetup', 'manualHint', 'shareStop',
      'shareClearNote', 'logoutKeepsNote', 'loginRequired', 'devMode',
      'locationDenied', 'locationTimeout', 'locationUnsupported', 'locationUnavailable',
    ]) {
      assert.ok(copy[key], `${locale} is missing ${key}`);
    }
  }
  assert.match(nearbyCopy('zh').consentPointBlur, /精确坐标|模糊/);
  assert.match(nearbyCopy('en').consentPointLogout, /offline/i);
});

test('the page script never persists or logs a browser coordinate', () => {
  assert.doesNotMatch(script, /localStorage\.setItem\([^)]*(?:latitude|longitude|coords)/i);
  assert.doesNotMatch(script, /sessionStorage\.setItem\([^)]*(?:latitude|longitude|coords)/i);
  assert.doesNotMatch(script, /console\.(?:log|info|debug)\([^)]*(?:latitude|longitude)/i);
  assert.doesNotMatch(script, /enableHighAccuracy:\s*true/);
  assert.match(script, /enableHighAccuracy:\s*false/);
  assert.match(script, /quantizeToCell/);
  // The body sent to the site contains a cell, not a coordinate pair.
  assert.match(script, /body:\s*\{[\s\S]*?cell,[\s\S]*?accuracyM,[\s\S]*?source,/);
  const saveShare = script.slice(script.indexOf('async function saveShare'), script.indexOf('function renderShareDetails'));
  assert.doesNotMatch(saveShare, /latitude|longitude/);
});

test('geolocation is only requested after a separate site consent check', () => {
  const requestLocation = script.slice(script.indexOf('function requestLocation()'), script.indexOf('async function saveShare'));
  assert.match(requestLocation, /state\.consent\?\.granted/);
  assert.match(requestLocation, /navigator\.geolocation\.getCurrentPosition/);
  assert.ok(script.indexOf('state.consent?.granted') < script.indexOf('navigator.geolocation.getCurrentPosition'));
  assert.match(script, /function requestLocation\(\)[\s\S]*?if \(!state\.consent\?\.granted\)[\s\S]*?openConsent\(\)/);
});

test('the whole-site presence client is mounted in BaseLayout and never reads location', () => {
  assert.match(baseLayout, /NearbyPresence/);
  assert.match(baseLayout, /<NearbyPresence \/>/);
  assert.doesNotMatch(presence, /geolocation|latitude|longitude/i);
  assert.match(presence, /presence\/heartbeat/);
  assert.doesNotMatch(presence, /presence\/end|nearby\/me/);
  assert.match(presence, /kamitsubaki-account-state/);
  assert.match(presence, /pagehide/);
});

test('the nearby routes enable geolocation only where the feature lives', () => {
  const global = headers.split(/\n(?=\S)/).find((block) => block.startsWith('/*'));
  assert.match(global, /geolocation=\(\)/);
  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    assert.ok(headers.includes(`/${locale}/nearby`), `${locale} nearby header rule missing`);
    assert.match(headers, new RegExp(`/${locale}/nearby/\\*\\r?\\n\\s+! Permissions-Policy\\r?\\n\\s+Permissions-Policy:[^\\n]*geolocation=\\(self\\)`));
  }
});

test('the feature has a discoverable LABs entry in every locale', () => {
  const entries = featuresFor('en', 'labs');
  const nearby = entries.find((entry) => entry.id === 'nearby');
  assert.ok(nearby, 'nearby feature entry missing from LABs');
  assert.equal(nearby.href, '/en/nearby/');
  assert.ok(nearby.title && nearby.summary);
  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    const localized = featuresFor(locale, 'labs').find((entry) => entry.id === 'nearby');
    assert.ok(localized, `${locale} nearby entry missing`);
    assert.equal(localized.href, `/${locale}/nearby/`);
  }
});

test('map providers are only instantiated with configured public keys and follow the edge country hint', () => {
  assert.match(page, /PUBLIC_GOOGLE_MAPS_KEY/);
  assert.match(page, /PUBLIC_AMAP_KEY/);
  assert.doesNotMatch(page, /PUBLIC_AMAP_SECURITY_CODE|data-amap-security-code/);
  assert.match(script, /country === 'CN' \? \['amap', 'google', 'tianditu'\] : \['google', 'amap', 'tianditu'\]/);
  assert.match(script, /order\.filter\(id => keys\[id\]\)/);
  assert.match(page, /data-ui-custom data-map-source-toggle/);
  assert.doesNotMatch(script, /apple|mapkit/i);
});

test('package scripts expose the local nearby server without touching production data', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['nearby:dev'], 'node scripts/nearby-dev-server.mjs');
  assert.equal(pkg.scripts['nearby:dev:seed'], 'node scripts/nearby-dev-server.mjs --seed');
});

test('Explore renders Observer map in the unified interactive section and /labs/ redirects cleanly', () => {
  const explore = readFileSync(new URL('../src/pages/[locale]/explore/index.astro', import.meta.url), 'utf8');
  const labs = readFileSync(new URL('../src/pages/[locale]/labs/index.astro', import.meta.url), 'utf8');
  assert.match(explore, /const labs=featuresFor\(locale,'labs'\)/);
  assert.match(explore, /labs\.map\(\(item,i\)=><WorkspaceLinkCard href={item\.href}[^>]+index={String\(i\+1\)\.padStart\(2,'0'\)}/);
  assert.match(labs, /explore\/#interactive/);
});

test('the community group dev mock is a separate plugin that loads node:sqlite per dev server', () => {
  const pagefind = readFileSync(new URL('../scripts/local-pagefind-plugin.mjs', import.meta.url), 'utf8');
  const observerMap = readFileSync(new URL('../scripts/local-observer-map-plugin.mjs', import.meta.url), 'utf8');
  const config = readFileSync(new URL('../astro.config.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(pagefind, /node:sqlite|community-groups|nearby\/me/);
  assert.match(config, /import localObserverMap from '\.\/scripts\/local-observer-map-plugin\.mjs';/);
  assert.match(config, /plugins: \[[^\]\n]*localPagefind\(\), localObserverMap\(\),/);
  assert.match(observerMap, /apply: 'serve'/);
  const [moduleScope, ...hooks] = observerMap.split('configureServer(server) {');
  assert.doesNotMatch(moduleScope, /node:sqlite/);
  assert.equal(hooks.length, 1);
  assert.match(hooks[0], /const \{DatabaseSync\} = await import\('node:sqlite'\)/);
});
