import test from 'node:test';
import assert from 'node:assert/strict';
import { isPreviewBuild, isPreviewRuntime, previewBannerCopy } from '../src/lib/previewMode.mjs';
import { onRequest, isPagesPreviewHost } from '../functions/_middleware.js';

test('previewMode detects non-main CF Pages branches and *.pages.dev runtime hosts automatically', () => {
  assert.equal(isPreviewBuild({ PUBLIC_PREVIEW_MODE: 'true' }), true);
  assert.equal(isPreviewBuild({ CF_PAGES: '1', CF_PAGES_BRANCH: 'wiki-editor/sub-1' }), true);
  assert.equal(isPreviewBuild({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }), false);
  assert.equal(isPreviewBuild({}), false);

  assert.equal(isPreviewRuntime({ location: { hostname: 'pr-42.kamitsubaki-wiki-site.pages.dev' } }, {}), true);
  assert.equal(isPreviewRuntime({ location: { hostname: 'kamitsubaki.wiki' } }, { documentElement: { dataset: { previewMode: 'true' } } }), true);
  assert.equal(isPreviewRuntime({ location: { hostname: 'kamitsubaki.wiki' } }, { documentElement: { dataset: {} } }), false);

  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    const copy = previewBannerCopy(locale);
    assert.ok(copy.badge && copy.message && copy.liveLink, `missing banner copy for ${locale}`);
  }
});

test('Cloudflare Pages middleware hardens *.pages.dev previews while passing production domains straight through', async () => {
  assert.equal(isPagesPreviewHost('abc123.kamitsubaki-wiki-site.pages.dev'), true);
  assert.equal(isPagesPreviewHost('kamitsubaki.wiki'), false);

  let nextCalled = 0;
  const prodRes = await onRequest({
    request: new Request('https://kamitsubaki.wiki/zh/'),
    async next() {
      nextCalled++;
      return new Response('prod', { headers: { 'Cache-Control': 'public, max-age=60' } });
    },
  });
  assert.equal(nextCalled, 1);
  assert.equal(prodRes.headers.get('X-Robots-Tag'), null);
  assert.equal(prodRes.headers.get('Cache-Control'), 'public, max-age=60');

  for (const blockedPath of ['/_AMapService/v3/vectormap?key=abc', '/zh/ui-preview/', '/.well-known/wiki-release.json']) {
    let called = false;
    const res = await onRequest({
      request: new Request(`https://pr-42.kamitsubaki-wiki-site.pages.dev${blockedPath}`),
      async next() {
        called = true;
        return new Response('should not run');
      },
    });
    assert.equal(called, false, `${blockedPath} must be blocked before upstream`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('X-Robots-Tag') || '', /noindex/);
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
  }

  const normalPreview = await onRequest({
    request: new Request('https://pr-42.kamitsubaki-wiki-site.pages.dev/zh/database/artists/solo/tobia/'),
    async next() {
      return new Response('<html>preview</html>', {
        headers: { 'Content-Type': 'text/html', Server: 'internal', 'X-Powered-By': 'astro' },
      });
    },
  });
  assert.equal(normalPreview.status, 200);
  assert.equal(normalPreview.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
  assert.equal(normalPreview.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(normalPreview.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(normalPreview.headers.get('Server'), null);
  assert.equal(normalPreview.headers.get('X-Powered-By'), null);
});
