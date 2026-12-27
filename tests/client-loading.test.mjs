import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { addModulePreloads, siteShellChunks } from '../scripts/client-loading-integration.mjs';

const read = rel => readFile(new URL(`../${rel}`, import.meta.url), 'utf8');

test('nested module imports are preloaded once, and lazy or already listed modules are not', () => {
  const imports = new Map([
    ['_astro/a.js', ['_astro/shell.js', '_astro/b.js']],
    ['_astro/b.js', ['_astro/deep.js']],
    ['_astro/shell.js', []],
    ['_astro/deep.js', ['_astro/shell.js']],
    ['_astro/lazy.js', []],
  ]);
  const html = '<head><title>花譜</title></head><body><script type="module" src="/_astro/a.js"></script>'
    + '<script type="module" src="/_astro/b.js"></script><script src="/_astro/lazy.js"></script></body>';
  const result = addModulePreloads(html, imports);
  assert.deepEqual([...result.matchAll(/rel="modulepreload" crossorigin href="([^"]+)"/g)].map(match => match[1]),
    ['/_astro/deep.js', '/_astro/shell.js']);
  assert.ok(result.indexOf('modulepreload') < result.indexOf('</head>'));
  assert.equal(result.replace(/<link rel="modulepreload"[^>]*>/g, ''), html);
  assert.equal(addModulePreloads('<head></head><p>static</p>', imports), '<head></head><p>static</p>');
});

test('the shared chunk holds only libraries that every page loads and more than one script uses', () => {
  const root = '/repo/src/';
  const graph = {
    [root + 'layouts/BaseLayout.astro?astro&type=script&index=0&lang.ts']: [root + 'lib/shared.mjs', root + 'lib/only.mjs', root + 'scripts/effect.js'],
    [root + 'components/Page.astro?astro&type=script&index=0&lang.ts']: [root + 'lib/shared.mjs', root + 'lib/page.mjs', root + 'scripts/effect.js'],
    [root + 'components/Other.astro?astro&type=script&index=0&lang.ts']: [root + 'lib/page.mjs'],
  };
  const api = {
    getModuleIds: () => Object.keys(graph),
    getModuleInfo: id => ({ isEntry: id in graph, importedIds: graph[id] || [] }),
  };
  const chunkOf = siteShellChunks();
  assert.equal(chunkOf(root + 'lib/shared.mjs', api), 'site-shell');
  for (const id of ['lib/only.mjs', 'lib/page.mjs', 'scripts/effect.js']) assert.equal(chunkOf(root + id, api), undefined, id);
});

test('the shell list matches what BaseLayout renders on every page', async () => {
  const [layout, source] = await Promise.all([read('src/layouts/BaseLayout.astro'), read('scripts/client-loading-integration.mjs')]);
  const names = source.match(/components\\\/\(\?:([^)]+)\)/)[1].split('|');
  assert.ok(names.length >= 7);
  for (const name of names) assert.match(layout, new RegExp(`<${name}\\b`), `${name} is no longer part of the layout`);
});

test('speculation rules stay valid, bounded and limited to pages', async () => {
  const rules = JSON.parse((await read('src/layouts/BaseLayout.astro')).match(/<script type="speculationrules" is:inline>([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(Object.keys(rules), ['prefetch']);
  assert.equal(rules.prefetch[0].eagerness, 'moderate');
  const excluded = rules.prefetch[0].where.and.flatMap(rule => rule.not?.href_matches || []);
  for (const path of ['/api/*', '/auth/*', '/admin/*', '/*.json', '/_astro/*', '/*/account*', '/*/contribute/editor*', '/*/unsubscribe*']) {
    assert.ok(excluded.includes(path), path);
  }
});
