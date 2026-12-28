import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('ordinary pages reveal immediately without a full-screen preloader while preserving the first homepage intro', async () => {
  const [layout, interactions, styles] = await Promise.all([
    readSource('../src/layouts/BaseLayout.astro'),
    readSource('../src/scripts/siteInteractions.js'),
    readSource('../src/styles/global.css'),
  ]);

  assert.match(layout, /let shouldPlayIntro = false/);
  assert.match(layout, /if \(isLocalizedHome\)[\s\S]*shouldPlayIntro = true/);
  assert.match(layout, /if \(shouldPlayIntro\) document\.documentElement\.classList\.add\('site-intro-enabled'\)/);
  assert.doesNotMatch(layout, /site-page-transition-enabled/);
  assert.doesNotMatch(layout, /id="preloader"/);

  assert.match(interactions, /startReveals\(\)/);
  assert.match(styles, /html\.site-page-transition-enabled #preloader\s*\{\s*display:\s*none;/);
  assert.match(styles, /body\.site-home #preloader\s*\{\s*display:\s*none;/);
});
