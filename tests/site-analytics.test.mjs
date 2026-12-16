import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('site analytics beacon is cookie-free, respects DNT/GPC, captures RUM/search/errors/funnels, and wires into BaseLayout', () => {
  const layout = read('src/layouts/BaseLayout.astro');
  const script = read('src/scripts/siteAnalytics.js');
  const searchScript = read('src/scripts/siteSearch.js');

  assert.match(layout, /import\s+['"]\.\.\/scripts\/siteAnalytics\.js['"]/);
  assert.doesNotMatch(script, /document\.cookie/, 'beacon must remain completely cookie-free');
  assert.doesNotMatch(script, /randomUUID/, 'must never persist per-user UUIDs on client');
  assert.match(script, /doNotTrack/);
  assert.match(script, /globalPrivacyControl/);
  assert.match(script, /\/support\/profile/);
  assert.match(script, /\/auth/);
  assert.match(script, /\/admin/);
  assert.match(script, /text\/plain;charset=UTF-8/, 'uses simple CORS content type to avoid OPTIONS preflight');
  assert.match(script, /\/api\/analytics\/collect/);
  assert.match(script, /astro:page-load/);
  assert.match(script, /largest-contentful-paint/);
  assert.match(script, /layout-shift/);
  assert.match(script, /unhandledrejection/);
  assert.match(script, /wiki:analytics-event/);
  assert.match(searchScript, /wiki:analytics-event/);
});
