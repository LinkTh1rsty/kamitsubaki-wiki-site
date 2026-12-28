import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeSiteHref, localizeSiteHref } from '../src/lib/contactRuntime.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('Security: localizeSiteHref & isSafeSiteHref block protocol-relative redirects and unsafe URI schemes', () => {
  for (const unsafe of [
    '//evil.com/phish',
    '/\\evil.com/phish',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'evil.com/relative',
  ]) {
    assert.equal(isSafeSiteHref(unsafe), false, `must reject ${unsafe}`);
    assert.equal(localizeSiteHref(unsafe, 'zh'), '', `localizeSiteHref must return empty for ${unsafe}`);
  }

  assert.equal(localizeSiteHref('/announcements/', 'zh'), '/zh/announcements/');
  assert.equal(localizeSiteHref('/ja/contact/', 'zh'), '/ja/contact/');
  assert.equal(localizeSiteHref('https://kamitsubaki.wiki/zh/', 'zh'), 'https://kamitsubaki.wiki/zh/');
  assert.equal(localizeSiteHref('mailto:support@kamitsubaki.wiki', 'zh'), 'mailto:support@kamitsubaki.wiki');
  assert.equal(localizeSiteHref('#top', 'zh'), '#top');
});

test('Security: inline JSON <script> blocks in SupportDialog & support page properly escape "<" as \\u003c', async () => {
  for (const rel of ['src/components/SupportDialog.astro', 'src/pages/[locale]/support.astro']) {
    const src = await fs.readFile(path.join(root, rel), 'utf8');
    assert.equal(src.includes(".replace(/</g,'\\u003c')"), false, `${rel} must not use single-backslash '\\u003c'`);
    assert.equal(src.includes(".replace(/</g,'\\\\u003c')"), true, `${rel} must escape '<' with '\\\\u003c'`);
  }
});

test('H1 & Medium: announcements/contact read adminPreview from URL synchronously and expired popups do not disable dashboard auto-open', async () => {
  const annSrc = await fs.readFile(path.join(root, 'src/pages/[locale]/announcements/index.astro'), 'utf8');
  const contactSrc = await fs.readFile(path.join(root, 'src/pages/[locale]/contact.astro'), 'utf8');
  const displaySrc = await fs.readFile(path.join(root, 'src/scripts/siteDisplayRuntime.js'), 'utf8');

  assert.match(annSrc, /readAdminPreviewContext/);
  assert.match(contactSrc, /readAdminPreviewContext/);
  assert.match(displaySrc, /isSitePopupScheduledActive/);
  assert.match(displaySrc, /if \(!preview\) markPopupDismissed\(popup\)/);
});
