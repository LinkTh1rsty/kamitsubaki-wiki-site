import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

test('Pages keeps the same-origin AMap proxy and routes the nearby app to the main API', async () => {
  const routes=JSON.parse(await readFile(new URL('../public/_routes.json',import.meta.url),'utf8'));
  assert.ok(routes.include.includes('/_AMapService/*'));
  assert.ok(!routes.include.some(route=>route.startsWith('/api/nearby')));
  const page=await readFile(new URL('../src/pages/[locale]/nearby.astro',import.meta.url),'utf8');
  assert.match(page,/PUBLIC_NEARBY_API_BASE/);
  assert.match(page,/https:\/\/api\.kamitsubaki\.wiki/);
});
