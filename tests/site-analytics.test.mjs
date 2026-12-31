import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('unified site analytics SDK wires cross-subdomain identity, 3-metric heartbeat dwell, RUM/errors, and 4 domain event groups into BaseLayout', () => {
  const layout = read('src/layouts/BaseLayout.astro');
  const script = read('src/scripts/siteAnalytics.js');
  const searchScript = read('src/scripts/siteSearch.js');

  assert.match(layout, /import\s+['"]\.\.\/scripts\/siteAnalytics\.js['"]/);
  assert.match(script, /kfw_aid/, 'persists first-party anonymous_id cookie');
  assert.match(script, /kfw_sid/, 'persists rolling session_id cookie');
  assert.match(script, /Domain=\.kamitsubaki\.wiki/, 'shares identity across subdomains');
  assert.match(script, /credentials:\s*'include'/, 'attaches signed-in session for automatic identity stitching');
  assert.match(script, /\/support\/profile/);
  assert.match(script, /\/auth/);
  assert.match(script, /\/admin/);
  assert.match(script, /text\/plain;charset=UTF-8/, 'uses simple CORS content type to avoid OPTIONS preflight');
  assert.match(script, /\/api\/obs\/pulse/);
  assert.match(script, /astro:page-load/);
  assert.match(script, /astro:before-swap/);
  assert.match(script, /heartbeat/);
  assert.match(script, /activeMs/);
  assert.match(script, /largest-contentful-paint/);
  assert.match(script, /layout-shift/);
  assert.match(script, /unhandledrejection/);
  assert.match(script, /search_pogo_stick/);
  assert.match(script, /lyric_copy/);
  assert.match(script, /locale_switch/);
  assert.match(script, /wiki:analytics-event/);
  assert.match(searchScript, /wiki:analytics-event/);
  assert.match(searchScript, /search_select/);
  assert.match(script, /IGNORED_RESOURCE_SRC_RE/, 'filters blocked third-party beacons');
  assert.match(script, /rel === 'prefetch'/, 'ignores cancelled prefetch link errors');
  assert.match(script, /pageUnloading/, 'ignores resource abort errors during page unload');
});
