import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderObserverProfilePage } from '../functions/_shared/observerProfilePage.mjs';

const SHELL_HTML = `<!doctype html><html lang="zh"><head>
<title>观测者主页 · Kamitsubaki Wiki</title>
<meta name="description" content="default">
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="https://kamitsubaki.wiki/zh/u/">
<meta property="og:type" content="website">
<meta property="og:title" content="default">
<meta property="og:description" content="default">
<meta property="og:url" content="https://kamitsubaki.wiki/zh/u/">
<script type="application/ld+json">{}</script>
</head><body>
<a href="/en/u/" hreflang="en">EN</a>
<main data-profile-identifier=""><script type="application/json" data-ssr-profile-payload></script></main>
</body></html>`;

test('observerProfilePage: handles canonical 302 redirect, private noindex gate, and public OG injection', async () => {
  const originalFetch = globalThis.fetch;
  const mockAssets = {
    fetch: async () => new Response(SHELL_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } }),
  };

  try {
    // 1. Canonical 302 redirect (Observer ID -> @handle) with no-store
    globalThis.fetch = async () =>
      Response.json({
        ok: true,
        data: { redirect: true, canonicalIdentifier: 'link_kaf', observerUid: '482917', handle: 'link_kaf' },
      });
    const redir = await renderObserverProfilePage({
      request: new Request('https://kamitsubaki.wiki/zh/u/482917/'),
      env: { ASSETS: mockAssets, PUBLIC_AI_OBSERVER_API_BASE: 'https://api.kamitsubaki.wiki' },
      params: { locale: 'zh', identifier: '482917' },
    });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('Location'), '/zh/u/link_kaf/');
    assert.equal(redir.headers.get('Cache-Control'), 'no-store');

    // 2. Private profile keeps noindex & zero PII
    globalThis.fetch = async () =>
      Response.json({ ok: true, data: { private: true, observerUid: '482917', handle: 'link_kaf' } });
    const priv = await renderObserverProfilePage({
      request: new Request('https://kamitsubaki.wiki/zh/u/link_kaf/'),
      env: { ASSETS: mockAssets, PUBLIC_AI_OBSERVER_API_BASE: 'https://api.kamitsubaki.wiki' },
      params: { locale: 'zh', identifier: 'link_kaf' },
    });
    assert.equal(priv.status, 200);
    const privHtml = await priv.text();
    assert.match(privHtml, /私密观测者主页/);
    assert.match(privHtml, /"private":true/);

    // 3. Public profile injects title, OG meta, canonical URL, hreflang rewrite & SSR payload
    globalThis.fetch = async () =>
      Response.json({
        ok: true,
        data: {
          isOwner: false,
          profile: {
            observerUid: '482917',
            handle: 'link_kaf',
            canonicalIdentifier: 'link_kaf',
            displayName: '林克观测员',
            bio: '花譜与神椿市建设中档案员',
            allowSearchIndexing: true,
            banner: { mode: 'gallery', imageUrl: '/images/artists/kaf.jpg' },
            avatarUrl: null,
          },
        },
      });
    const pub = await renderObserverProfilePage({
      request: new Request('https://kamitsubaki.wiki/zh/u/link_kaf/'),
      env: { ASSETS: mockAssets, PUBLIC_AI_OBSERVER_API_BASE: 'https://api.kamitsubaki.wiki' },
      params: { locale: 'zh', identifier: 'link_kaf' },
    });
    assert.equal(pub.status, 200);
    const pubHtml = await pub.text();
    assert.match(pubHtml, /林克观测员 \(@link_kaf\) · 观测号 482917/);
    assert.match(pubHtml, /https:\/\/kamitsubaki\.wiki\/zh\/u\/link_kaf\//);
    assert.match(pubHtml, /href="\/en\/u\/link_kaf\/"/);
    assert.match(pubHtml, /og:image" content="https:\/\/kamitsubaki\.wiki\/images\/artists\/kaf\.jpg"/);
    assert.match(pubHtml, /rel="preconnect" href="https:\/\/api\.kamitsubaki\.wiki"/);
    assert.match(pubHtml, /rel="preload" as="image" href="\/images\/artists\/kaf\.jpg"/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('public/_routes.json routes /u/* and /*/u/* to Pages Functions while keeping directory roots static', async () => {
  const routes = JSON.parse(await readFile(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert.ok(routes.include.includes('/u/*'));
  assert.ok(routes.include.includes('/*/u/*'));
  for (const loc of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    assert.ok(routes.exclude.includes(`/${loc}/u/`));
  }
});

test('mobile live studio CSS only hides device switcher, never banner/gallery .obs-studio-seg controls', async () => {
  const css = await readFile(new URL('../src/styles/observerProfileLiveEditor.css', import.meta.url), 'utf8');
  const mobileBlock = css.slice(css.indexOf('@media (max-width: 960px)'));
  assert.match(mobileBlock, /\.obs-studio-device-seg/);
  assert.doesNotMatch(mobileBlock, /\.obs-studio-seg\s*\{[^}]*display\s*:\s*none/);
  assert.match(mobileBlock, /--obs-studio-bar-h/);
});
