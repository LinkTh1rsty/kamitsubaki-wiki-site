import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkNodeVersion } from './check-node-version.mjs';
import { runPnpm } from './pnpm-command.mjs';

/**
 * Verify that an HTML attribute is present and empty.
 * Astro serializes empty string attributes (`attr={""}`) as valueless HTML5
 * attributes (`attr`) as well as `attr=""`, so both forms are valid while any
 * non-empty value must fail closed to prevent leaking keys into preview builds.
 */
export function assertEmptyHtmlAttribute(html, attrName, message) {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.doesNotMatch(
    html,
    new RegExp(`\\b${escaped}\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s"'>]+)`),
    message,
  );
  assert.match(
    html,
    new RegExp(`\\b${escaped}(?:\\s*=\\s*(?:""|''))?(?=[\\s>])`),
    message,
  );
}

export async function verifyPreviewDist(root = resolve('dist')) {
  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    const home = await readFile(resolve(root, locale, 'index.html'), 'utf8');
    assert.ok(home.includes('data-preview-mode="true"'), `${locale}: missing preview mode attribute`);
    assert.ok(home.includes('name="robots" content="noindex, nofollow"'), `${locale}: preview must be noindex, nofollow`);
    assert.ok(home.includes('data-preview-banner'), `${locale}: missing preview banner`);
    const nearby = await readFile(resolve(root, locale, 'nearby/index.html'), 'utf8');
    assertEmptyHtmlAttribute(nearby, 'data-amap-key', `${locale}: AMap key must be empty in preview`);
    assertEmptyHtmlAttribute(nearby, 'data-google-maps-key', `${locale}: Google Maps key must be empty in preview`);
    assertEmptyHtmlAttribute(nearby, 'data-tianditu-key', `${locale}: Tianditu key must be empty in preview`);
  }

  const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile());
  assert.ok(
    !files.some((entry) => entry.name === 'wiki-release.json'),
    'Preview build must not emit production wiki-release.json',
  );
  assert.ok(
    files.length <= 20000,
    `Pages preview file budget exceeded: ${files.length}/20000`,
  );
  return files.length;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  checkNodeVersion();

  // Isolated static preview build for Cloudflare Pages / GitHub Actions PR previews.
  // Never inherits third-party map keys, admin origins, or production release markers.
  const previewSiteUrl =
    process.env.CF_PAGES_URL ||
    process.env.PREVIEW_SITE_URL ||
    'https://kamitsubaki-wiki-site.pages.dev';

  const env = {
    ...process.env,
    PUBLIC_PREVIEW_MODE: 'true',
    PUBLIC_SITE_URL: previewSiteUrl,
    PUBLIC_EDITOR_ENABLED: 'false',
    PUBLIC_EDITOR_LOCAL: 'false',
    PUBLIC_AMAP_KEY: '',
    PUBLIC_AMAP_SECURITY_CODE: '',
    PUBLIC_GOOGLE_MAPS_KEY: '',
    PUBLIC_TIANDITU_KEY: '',
    PUBLIC_ADMIN_UI_ORIGIN: '',
  };

  const build = runPnpm(['build'], { env, stdio: 'inherit' });
  if (build.error) throw build.error;
  if (build.status !== 0) process.exit(build.status ?? 1);

  const fileCount = await verifyPreviewDist(resolve('dist'));
  console.log(`Preview build gate passed: 5 locales verified, secrets stripped, noindex enforced, ${fileCount}/20000 files.`);
}
