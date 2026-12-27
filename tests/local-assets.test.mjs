import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

test('layout does not depend on Tailwind CDN at runtime', async () => {
  const layout = await readFile(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');

  assert.equal(layout.includes('cdn.tailwindcss.com'), false);
  assert.equal(layout.includes('tailwind.config'), false);
});

test('localized typography is bundled locally for every language', async () => {
  const [layout, stylesheet, fontsZh, fontsZhHant, fontsJa] = await Promise.all([
    readFile(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/global.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/fonts-zh.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/fonts-zh-hant.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/fonts-ja.css', import.meta.url), 'utf8'),
  ]);
  const fontBundle = [stylesheet, fontsZh, fontsZhHant, fontsJa].join('\n');

  for (const sheet of ['fonts-zh.css', 'fonts-zh-hant.css', 'fonts-ja.css']) {
    assert.ok(layout.includes(sheet), `BaseLayout loads ${sheet}`);
  }
  // Body copy uses fast native CJK sans stacks paired with local Montserrat; display serif remains locally bundled and non-blocking.
  for (const family of ['montserrat', 'noto-serif-sc', 'noto-serif-tc', 'noto-serif-jp']) {
    assert.match(fontBundle, new RegExp(`@import "@fontsource-variable/${family}"`));
  }
  assert.doesNotMatch(layout, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(layout, /href=\{fontZhUrl\}\s+media="print"/);
  assert.match(stylesheet, /:lang\(zh\)\s*\{\s*--font-sans:\s*"Montserrat Variable",\s*"PingFang SC"/);
  assert.match(stylesheet, /:lang\(zh-Hant\)\s*\{\s*--font-sans:\s*"Montserrat Variable",\s*"PingFang TC"/);
  assert.match(stylesheet, /html:lang\(zh-Hant-TW\),\s*\nhtml:lang\(zh-Hant-HK\)/);
  assert.match(stylesheet, /:lang\(ja\)\s*\{\s*--font-sans:\s*"Montserrat Variable",\s*"Hiragino Kaku Gothic ProN"/);
  assert.match(stylesheet, /font-synthesis:\s*none/);
  assert.match(stylesheet, /b,\s*\nstrong\s*\{\s*\n\s*font-weight:\s*600/);
});

test('re-cut serif slices override Fontsource only where they have the glyphs', async () => {
  const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  const plan = JSON.parse(await read('scripts/serif-subsets/slices.json'));
  const expand = (range) => range.replaceAll('U+', '').split(',').flatMap((part) => {
    const [from, to = from] = part.split('-').map((hex) => parseInt(hex, 16));
    return Array.from({ length: to - from + 1 }, (_, index) => from + index);
  });
  assert.deepEqual(Object.keys(plan).sort(), ['ja', 'zh', 'zh-hant']);
  for (const [name, entry] of Object.entries(plan)) {
    const [entryCss, css, fontsource, files] = await Promise.all([
      read(`src/styles/fonts-${name}.css`),
      read(`src/styles/serif/${name}.css`),
      read(`node_modules/@fontsource-variable/${entry.package}/index.css`),
      readdir(new URL(`../src/styles/serif/${name}`, import.meta.url)),
    ]);
    // The last matching face wins, and only when family and weight range are the same.
    assert.ok(entryCss.indexOf(`@fontsource-variable/${entry.package}`) < entryCss.indexOf(`./serif/${name}.css`));
    assert.ok(fontsource.includes(`font-family: '${entry.family}'`) && fontsource.includes('font-weight: 200 900'));
    const faces = [...css.matchAll(/@font-face\{([^}]+)\}/g)].map((match) => match[1]);
    assert.ok(faces.length > 0 && faces.every((face) => face.includes(`font-family:'${entry.family}'`)
      && face.includes('font-weight:200 900') && face.includes('font-display:fallback')));
    assert.deepEqual(faces.map((face) => face.match(/\/([^/]+\.woff2)\)/)[1]).sort(), files.sort());
    const covered = faces.flatMap((face) => expand(face.match(/unicode-range:([^;]+)/)[1]));
    assert.equal(new Set(covered).size, covered.length, `${name}: each character is in one slice`);
    // Without the spaces every page would still download Fontsource slices for them.
    const first = new Set(expand(faces[0].match(/unicode-range:([^;]+)/)[1]));
    assert.ok([0x20, 0xA0, 0x3000].every((code) => first.has(code)), `${name}: spaces are in the first slice`);
    const planned = new Set(entry.slices.flatMap((slice) => [...slice].map((char) => char.codePointAt(0))));
    assert.ok(covered.every((code) => planned.has(code)), `${name}: stylesheet matches slices.json`);
  }
  assert.match(await read('public/licenses/noto-serif.txt'), /SIL Open Font License, Version 1\.1/);
});

test('Tailwind scans application templates without traversing the content archive', async () => {
  const stylesheet = await readFile(new URL('../src/styles/global.css', import.meta.url), 'utf8');

  assert.match(stylesheet, /@import\s+["']tailwindcss["']\s+source\(none\)/);
  for (const source of ['components', 'layouts', 'lib', 'pages', 'scripts']) {
    assert.match(stylesheet, new RegExp(`@source\\s+["']\\.\\.\\/${source}["']`));
  }
  assert.doesNotMatch(stylesheet, /@source\s+["']\.\.\/content/);
});

test('VS Code parses Tailwind v4 styles with the Tailwind language mode', async () => {
  const [settingsText, extensionsText, gitignore] = await Promise.all([
    readFile(new URL('../.vscode/settings.json', import.meta.url), 'utf8'),
    readFile(new URL('../.vscode/extensions.json', import.meta.url), 'utf8'),
    readFile(new URL('../.gitignore', import.meta.url), 'utf8'),
  ]);
  const settings = JSON.parse(settingsText);
  const extensions = JSON.parse(extensionsText);

  assert.equal(settings['files.associations']['*.css'], 'tailwindcss');
  assert.ok(extensions.recommendations.includes('bradlc.vscode-tailwindcss'));
  assert.match(gitignore, /^\.vscode\/\*$/m);
  assert.match(gitignore, /^!\.vscode\/settings\.json$/m);
  assert.match(gitignore, /^!\.vscode\/extensions\.json$/m);
});
