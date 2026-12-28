import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('site uses native OS cursor and does not install custom cursor overrides', async () => {
  const [layout, globalCss, interactions, supporterPage, supporterScript] = await Promise.all([
    readSource('../src/layouts/BaseLayout.astro'),
    readSource('../src/styles/global.css'),
    readSource('../src/scripts/siteInteractions.js'),
    readSource('../src/pages/support/profile.astro'),
    readSource('../src/scripts/supporterProfile.ts'),
  ]);

  for (const source of [layout, globalCss, supporterPage]) {
    assert.doesNotMatch(source, /cursor\s*:\s*none\s*!important/i);
    assert.doesNotMatch(source, /data-custom-cursor/);
  }
  assert.doesNotMatch(interactions, /installCursorLayer/);
  assert.doesNotMatch(supporterScript, /installCursorLayer/);
});
