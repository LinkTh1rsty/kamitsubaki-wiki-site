import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderObserverProfilePage } from '../functions/_shared/observerProfilePage.mjs';
import { renderObserverPassportPage } from '../functions/_shared/observerPassportPage.mjs';

const SHELL_HTML = `<!doctype html><html lang="zh"><head>
<title>观测者主页 · 神椿观测站 Wiki</title>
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

test('public/_routes.json routes /u/*, /*/u/*, /passport/* and /*/passport/* to Pages Functions while keeping directory roots static', async () => {
  const routes = JSON.parse(await readFile(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert.ok(routes.include.includes('/u/*'));
  assert.ok(routes.include.includes('/*/u/*'));
  assert.ok(routes.include.includes('/passport/*'));
  assert.ok(routes.include.includes('/*/passport/*'));
  for (const loc of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    assert.ok(routes.exclude.includes(`/${loc}/u/`));
    assert.ok(routes.exclude.includes(`/${loc}/passport/`));
  }
});

test('observerPassportPage: handles canonical 302 redirect, private noindex gate, and public OG/SSR injection', async () => {
  const PASSPORT_SHELL_HTML = `<!doctype html><html lang="zh"><head>
<title>观测者护照 · KAMITSUBAKI Wiki</title>
<meta name="description" content="default">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://kamitsubaki.wiki/zh/passport/">
<link rel="alternate" hreflang="en" href="https://kamitsubaki.wiki/en/passport/">
<meta property="og:type" content="website">
<meta property="og:title" content="default">
<meta property="og:description" content="default">
<meta property="og:url" content="https://kamitsubaki.wiki/zh/passport/">
</head><body>
<main class="p3d-root" data-passport3d-root data-passport-identifier="">
<script type="application/json" data-ssr-passport-profile></script>
</main>
</body></html>`;
  const originalFetch = globalThis.fetch;
  const mockAssets = {
    fetch: async () => new Response(PASSPORT_SHELL_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } }),
  };

  try {
    // 1. Canonical 302 redirect preserves ?page=2&desk=obsidian while stripping ?u
    globalThis.fetch = async () =>
      Response.json({
        ok: true,
        data: { redirect: true, canonicalIdentifier: 'link_kaf', observerUid: '191018', handle: 'link_kaf' },
      });
    const redir = await renderObserverPassportPage({
      request: new Request('https://kamitsubaki.wiki/zh/passport/191018/?page=2&desk=obsidian&u=old'),
      env: { ASSETS: mockAssets, PUBLIC_AI_OBSERVER_API_BASE: 'https://api.kamitsubaki.wiki' },
      params: { locale: 'zh', identifier: '191018' },
    });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('Location'), '/zh/passport/link_kaf/?page=2&desk=obsidian');
    assert.equal(redir.headers.get('Cache-Control'), 'no-store');

    // 2. Private profile keeps noindex & zero PII
    globalThis.fetch = async () =>
      Response.json({ ok: true, data: { private: true, observerUid: '191018', handle: 'link_kaf' } });
    const priv = await renderObserverPassportPage({
      request: new Request('https://kamitsubaki.wiki/zh/passport/link_kaf/'),
      env: { ASSETS: mockAssets, PUBLIC_AI_OBSERVER_API_BASE: 'https://api.kamitsubaki.wiki' },
      params: { locale: 'zh', identifier: 'link_kaf' },
    });
    assert.equal(priv.status, 200);
    const privHtml = await priv.text();
    assert.match(privHtml, /私密观测者护照/);
    assert.match(privHtml, /"private":true/);

    // 3. Public passport injects title, OG meta, canonical URL, hreflang rewrite & SSR payload
    globalThis.fetch = async () =>
      Response.json({
        ok: true,
        data: {
          isOwner: false,
          profile: {
            observerUid: '191018',
            handle: 'link_kaf',
            canonicalIdentifier: 'link_kaf',
            displayName: '林克观测员',
            bio: '花譜观测记录',
            allowSearchIndexing: true,
            banner: { mode: 'gallery', imageUrl: '/images/artists/kaf.jpg' },
            observerProfile: { passportSync: { design3d: { coverMotto: '观测不止，歌声不息' } } },
          },
        },
      });
    const pub = await renderObserverPassportPage({
      request: new Request('https://kamitsubaki.wiki/zh/passport/link_kaf/'),
      env: { ASSETS: mockAssets, PUBLIC_AI_OBSERVER_API_BASE: 'https://api.kamitsubaki.wiki' },
      params: { locale: 'zh', identifier: 'link_kaf' },
    });
    assert.equal(pub.status, 200);
    const pubHtml = await pub.text();
    assert.match(pubHtml, /data-passport-identifier="link_kaf"/);
    assert.match(pubHtml, /林克观测员 \(@link_kaf\) 的观测者护照 · 观测号 191018/);
    assert.match(pubHtml, /https:\/\/kamitsubaki\.wiki\/zh\/passport\/link_kaf\//);
    assert.match(pubHtml, /href="https:\/\/kamitsubaki\.wiki\/en\/passport\/link_kaf\/"/);
    assert.match(pubHtml, /观测不止，歌声不息/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mobile live studio CSS only hides device switcher, never banner/gallery .obs-studio-seg controls', async () => {
  const css = await readFile(new URL('../src/styles/observerProfileLiveEditor.css', import.meta.url), 'utf8');
  const mobileBlock = css.slice(css.indexOf('@media (max-width: 960px)'));
  assert.match(mobileBlock, /\.obs-studio-device-seg/);
  assert.doesNotMatch(mobileBlock, /\.obs-studio-seg\s*\{[^}]*display\s*:\s*none/);
  assert.match(mobileBlock, /--obs-studio-bar-h/);
});

test('reaction picker is portaled outside frosted .obs-hero and immune to sibling backdrop-filter stacking', async () => {
  const [astro, css] = await Promise.all([
    readFile(new URL('../src/pages/[locale]/u/index.astro', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/observerPublicProfile.css', import.meta.url), 'utf8'),
  ]);
  const heroStart = astro.indexOf('<section class="obs-hero"');
  const heroEnd = astro.indexOf('</section>', heroStart);
  assert.ok(heroStart > 0 && heroEnd > heroStart);
  const heroMarkup = astro.slice(heroStart, heroEnd);
  assert.doesNotMatch(heroMarkup, /class="obs-reaction-picker"/);
  assert.match(astro.slice(heroEnd), /class="obs-reaction-picker"[^>]*data-reaction-picker(?![-\w])/);
  assert.match(
    css,
    /\.obs-public-page\s*>\s*\*:not\(\.obs-page-bg\):not\(\.obs-reaction-picker\):not\(\.obs-social-modal\):not\(\.obs-toast\)/,
  );
  assert.match(css, /\.obs-reaction-picker\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*150;/s);
  assert.match(css, /\.obs-hero\s*\{[^}]*z-index:\s*8;/s);
});

test('observerPublicProfile.css shares zero colliding .obs-* class names with global observerSidebar.css', async () => {
  const [pubCss, sideCss] = await Promise.all([
    readFile(new URL('../src/styles/observerPublicProfile.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/observerSidebar.css', import.meta.url), 'utf8'),
  ]);
  const extract = (text) => new Set([...text.matchAll(/\.obs-[a-zA-Z0-9_-]+/g)].map((m) => m[0]));
  const pubClasses = extract(pubCss);
  const sideClasses = extract(sideCss);
  const collisions = [...pubClasses].filter((cls) => sideClasses.has(cls)).sort();
  assert.deepEqual(collisions, []);
});
