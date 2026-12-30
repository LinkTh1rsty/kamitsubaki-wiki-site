import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import {
  formatViewLabel,
  formatViewNumber,
  resolveViewTargetKeyFromPath,
} from '../src/lib/viewCountPresentation.mjs';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const bundled = await build({
  entryPoints: ['src/scripts/contentViewsRuntime.js'],
  platform: 'browser',
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'ContentViews',
});

test('view target key resolver and localized formatters cover entries, articles, docs, logs, and activities', () => {
  assert.equal(resolveViewTargetKeyFromPath('/zh/database/artists/solo/kaf/'), 'entry:artists/solo/kaf');
  assert.equal(resolveViewTargetKeyFromPath('/en/database/artists/solo/kaf'), 'entry:artists/solo/kaf');
  assert.equal(resolveViewTargetKeyFromPath('/ja/articles/read/article-123/'), 'article:article-123');
  assert.equal(resolveViewTargetKeyFromPath('/zh/docs/contribute/entry/'), 'doc:contribute/entry');
  assert.equal(resolveViewTargetKeyFromPath('/zh/logs/update-1/'), 'log:update-1');
  assert.equal(resolveViewTargetKeyFromPath('/zh/community/activities/act-1/'), 'activity:act-1');
  assert.equal(resolveViewTargetKeyFromPath('/zh/database/artists/solo/'), '');
  assert.equal(resolveViewTargetKeyFromPath('/zh/database/music/atlas/'), '');

  assert.equal(formatViewLabel(128, 'zh'), '128 次阅读');
  assert.equal(formatViewLabel(128, 'zh-tw'), '128 次閱讀');
  assert.equal(formatViewLabel(128, 'ja'), '128 回閲覧');
  assert.equal(formatViewLabel(1, 'en'), '1 view');
  assert.equal(formatViewLabel(128, 'en'), '128 views');
  assert.equal(formatViewNumber(12300, 'zh', { compact: true }), '1.2万');
});

test('hydrateContentViews batches visible targets, skips hidden/closed details, floors current page at 1, and caches results', async () => {
  const dom = new JSDOM(
    `<body data-locale="zh" data-public-api="https://api.wiki.example">
      <span id="current" data-view-count-target="entry:artists/solo/new-entry" data-view-count-current="true" hidden></span>
      <span id="card-visible" data-view-count-target="entry:artists/solo/kaf" data-view-count-mode="number" hidden></span>
      <div hidden><span id="card-hidden" data-view-count-target="entry:artists/solo/rim" hidden></span></div>
      <details><summary>More</summary><span id="card-collapsed" data-view-count-target="entry:artists/solo/koko" hidden></span></details>
    </body>`,
    { url: 'https://wiki.example/zh/database/artists/solo/new-entry/', runScripts: 'outside-only' },
  );
  const w = dom.window;
  const requests = [];
  w.AbortSignal = globalThis.AbortSignal;
  w.fetch = async (url) => {
    requests.push(String(url));
    return Response.json({
      ok: true,
      data: {
        counts: {
          'entry:artists/solo/new-entry': 0,
          'entry:artists/solo/kaf': 109,
          'entry:artists/solo/koko': 64,
        },
      },
    });
  };
  try {
    w.eval(bundled.outputFiles[0].text + '\nwindow.ContentViews = ContentViews;');
    await w.ContentViews.hydrateContentViews(w.document);
    assert.equal(requests.length, 1);
    assert.ok(requests[0].includes('entry%3Aartists%2Fsolo%2Fnew-entry'));
    assert.ok(requests[0].includes('entry%3Aartists%2Fsolo%2Fkaf'));
    assert.ok(!requests[0].includes('rim'), 'hidden ancestor target must be skipped');
    assert.ok(!requests[0].includes('koko'), 'collapsed details target must be skipped');

    const current = w.document.getElementById('current');
    assert.equal(current.hidden, false);
    assert.match(current.textContent, /1 次阅读/);

    const visibleCard = w.document.getElementById('card-visible');
    assert.equal(visibleCard.hidden, false);
    assert.equal(visibleCard.textContent, '109');

    // Open collapsed details -> only fetches the newly visible key
    w.document.querySelector('details').open = true;
    await w.ContentViews.hydrateContentViews(w.document);
    assert.equal(requests.length, 2);
    assert.ok(requests[1].includes('koko'));
    assert.equal(w.document.getElementById('card-collapsed').hidden, false);
  } finally {
    w.close();
  }
});
