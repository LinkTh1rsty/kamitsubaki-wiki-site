import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  detectInstallPlatform,
  isStandaloneMode,
  manifestHrefForLocale,
  pwaInstallCopy,
} from '../src/lib/pwaInstall.mjs';

const siteRoot = resolve(import.meta.dirname, '..');

test('main site PWA manifests are valid, share canonical app id and reference real icon assets', () => {
  const locales = [
    ['zh', '/manifest.webmanifest', '/zh/?source=pwa'],
    ['zh-tw', '/manifest.zh-tw.webmanifest', '/zh-tw/?source=pwa'],
    ['zh-hk', '/manifest.zh-hk.webmanifest', '/zh-hk/?source=pwa'],
    ['ja', '/manifest.ja.webmanifest', '/ja/?source=pwa'],
    ['en', '/manifest.en.webmanifest', '/en/?source=pwa'],
  ];

  for (const [locale, expectedHref, expectedStartUrl] of locales) {
    assert.equal(manifestHrefForLocale(locale), expectedHref);
    const filePath = resolve(siteRoot, 'public', expectedHref.slice(1));
    assert.ok(existsSync(filePath), `Missing manifest file: ${filePath}`);
    const manifest = JSON.parse(readFileSync(filePath, 'utf8'));

    assert.equal(manifest.id, '/');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.start_url, expectedStartUrl);
    assert.equal(manifest.display, 'standalone');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
    assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
    for (const icon of manifest.icons) {
      const iconPath = resolve(siteRoot, 'public', icon.src.replace(/^\//, ''));
      assert.ok(existsSync(iconPath), `Missing manifest icon: ${icon.src}`);
    }
    assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 4);
    for (const shortcut of manifest.shortcuts) {
      assert.ok(shortcut.url.startsWith(`/${locale}/`), `Shortcut ${shortcut.url} should stay in ${locale}`);
    }
  }

  for (const asset of ['favicon.svg', 'favicon.ico', 'pwa/apple-touch-icon.png', 'pwa/app-192.png', 'pwa/app-512.png']) {
    assert.ok(existsSync(resolve(siteRoot, 'public', asset)), `Missing public asset: ${asset}`);
  }
});

test('main site _headers and sw-push.js follow live-safe PWA caching rules', () => {
  const headers = readFileSync(resolve(siteRoot, 'public/_headers'), 'utf8');
  assert.match(headers, /\/manifest\.webmanifest[\s\S]*application\/manifest\+json; charset=utf-8/);
  assert.match(headers, /\/manifest\.\*\.webmanifest[\s\S]*application\/manifest\+json; charset=utf-8/);
  assert.match(headers, /\/sw-push\.js[\s\S]*max-age=0, must-revalidate/);

  const sw = readFileSync(resolve(siteRoot, 'public/sw-push.js'), 'utf8');
  assert.match(sw, /\/pwa\/app-192\.png/);
  assert.doesNotMatch(sw, /addEventListener\s*\(\s*['"]fetch['"]/);
});

test('platform detection, standalone checks and localized copy cover major browsers', () => {
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
    ),
    'chrome-desktop',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36 Edg/135.0.0.0',
    ),
    'edge-desktop',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    ),
    'safari-macos',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    ),
    'safari-ios',
  );
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
    ),
    'android-chrome',
  );

  assert.equal(isStandaloneMode({ navigator: { standalone: true } }), true);
  assert.equal(
    isStandaloneMode({
      navigator: {},
      matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
    }),
    true,
  );
  assert.equal(
    isStandaloneMode({
      navigator: {},
      matchMedia: () => ({ matches: false }),
    }),
    false,
  );

  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    const copy = pwaInstallCopy(locale);
    assert.ok(copy.title && copy.menuLabel && copy.installNow);
    assert.ok(Array.isArray(copy.stepsByPlatform['chrome-desktop']) && copy.stepsByPlatform['chrome-desktop'].length >= 2);
  }
});
