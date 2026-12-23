import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
