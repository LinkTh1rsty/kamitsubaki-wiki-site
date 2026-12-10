import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('homepage hero mounts unified command bar that routes AI queries directly into the single ObserverSidebar agent', async () => {
  const [hero, homePage, commandBar, commandScript, searchScript, homeNav, globalCss] = await Promise.all([
    readSource('../src/components/Hero.astro'),
    readSource('../src/pages/[locale]/index.astro'),
    readSource('../src/components/HomeCommandBar.astro'),
    readSource('../src/scripts/homeCommandBar.js'),
    readSource('../src/scripts/siteSearch.js'),
    readSource('../src/components/HomeSiteNav.astro'),
    readSource('../src/styles/global.css'),
  ]);

  assert.match(homePage, /<Hero hero=\{homeContent\.hero\} locale=\{locale\} \/>/);
  assert.doesNotMatch(homePage, /<HomeAiStage/);
  assert.match(hero, /<HomeCommandBar locale=\{locale\} \/>/);
  assert.match(commandBar, /data-command-mode="search"/);
  assert.match(commandBar, /data-command-mode="ai"/);
  assert.match(commandBar, /data-command-chips="ai"/);
  assert.match(commandBar, /data-command-resume/);
  assert.match(commandScript, /wiki:command-submit/);
  assert.match(commandScript, /wiki:open-search/);
  assert.match(commandScript, /wiki:open-observer/);
  assert.doesNotMatch(commandScript, /\/api\/ai\/v2\/chat/);
  assert.match(searchScript, /addEventListener\('wiki:open-search'/);
  assert.match(homeNav, /home-chrome__primary-nav/);
  assert.match(globalCss, /body\.site-home #preloader/);
});
