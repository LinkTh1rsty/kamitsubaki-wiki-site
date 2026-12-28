import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import {
  clearDirectoryRootCache,
  createDirectoryRecordElement,
  hydrateVisibleDirectoryPanels,
} from '../src/lib/classificationDirectoryClient.mjs';
import { expandRecordBatch } from '../src/lib/recordExpansion.mjs';
import {
  convertCommunityTraditional,
  preloadCommunityTraditional,
} from '../src/lib/communityTraditional.mjs';

test('lazy directory hydration fetches root payload once and renders safe record DOM', async () => {
  clearDirectoryRootCache();
  const dom = new JSDOM(`
    <div data-classification>
      <svg hidden><symbol id="wiki-icon-chevron-right" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></symbol></svg>
      <section data-root-panel="songs">
        <div class="directory-records" data-lazy-branch="songs-leaf" data-lazy-src="/zh/directory-data/songs.json" data-lazy-page-size="2"></div>
      </section>
      <section data-root-panel="albums" hidden>
        <div class="directory-records" data-lazy-branch="albums-leaf" data-lazy-src="/zh/directory-data/albums.json" data-lazy-page-size="2"></div>
      </section>
    </div>
  `);
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    return {
      ok: true,
      json: async () => ({
        v: 1,
        copy: { placeholder: '待补全', verification: '待核实' },
        branches: {
          'songs-leaf': {
            entries: [
              { u: '/zh/songs/a/', t: '<img src=x onerror=alert(1)>', s: 'Sub A', p: 1 },
              { u: '/zh/songs/b/', t: 'Song B', s: 'Sub B', a: 1, v: 1 },
              { u: '/zh/songs/c/', t: 'Song C', s: 'Sub C' },
            ],
          },
        },
      }),
    };
  };

  try {
    const root = dom.window.document.querySelector('[data-classification]');
    await hydrateVisibleDirectoryPanels(root, mockFetch);
    assert.deepEqual(calls, ['/zh/directory-data/songs.json']);

    const rows = root.querySelectorAll('[data-lazy-branch="songs-leaf"] > a.directory-record');
    assert.equal(rows.length, 2, 'only hydrates first page size entries');
    assert.ok(rows[0].classList.contains('active'), 'hydrated records must be immediately visible without waiting for initial reveal-up observer');
    assert.ok(rows[1].classList.contains('active'), 'all hydrated records must be immediately visible');
    assert.equal(rows[0].querySelector('strong').textContent, '<img src=x onerror=alert(1)>');
    assert.equal(rows[0].querySelector('img'), null, 'no XSS HTML injection');
    assert.equal(rows[0].querySelector('.record-status').textContent, '待补全');
    assert.equal(rows[1].dataset.archive, 'permanent');
    assert.equal(rows[1].querySelector('use').getAttribute('href'), '#wiki-icon-chevron-right');

    // Second pass is a no-op because already hydrated and hidden panel stays untouched.
    await hydrateVisibleDirectoryPanels(root, mockFetch);
    assert.deepEqual(calls, ['/zh/directory-data/songs.json']);
  } finally {
    dom.window.close();
  }
});

test('expandRecordBatch loads overflow entries from static root JSON on demand', async () => {
  clearDirectoryRootCache();
  const dom = new JSDOM(`
    <section>
      <div data-artist-collapsible
           data-page-size="2"
           data-total="3"
           data-overflow-src="/zh/directory-data/songs.json"
           data-overflow-branch="songs-leaf"
           data-overflow-offset="2"
           data-expanded="false"
           aria-hidden="true">
        <div class="artist-collapsible__inner"></div>
      </div>
      <button class="artist-expand-btn" data-expand-label="继续展开"><span data-artist-expand-count>＋2</span></button>
      <button data-artist-collapse hidden>收起</button>
    </section>
  `);
  const originalRAF = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => cb();
  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      v: 1,
      copy: { placeholder: '待补全', verification: '待核实' },
      branches: {
        'songs-leaf': {
          entries: [
            { u: '/zh/s/1/', t: 'S1', s: 'Sub1' },
            { u: '/zh/s/2/', t: 'S2', s: 'Sub2' },
            { u: '/zh/s/3/', t: 'S3', s: 'Sub3' },
            { u: '/zh/s/4/', t: 'S4', s: 'Sub4' },
            { u: '/zh/s/5/', t: 'S5', s: 'Sub5' },
          ],
        },
      },
    }),
  });

  try {
    const doc = dom.window.document;
    const panel = doc.querySelector('[data-artist-collapsible]');
    const more = doc.querySelector('.artist-expand-btn');
    const collapse = doc.querySelector('[data-artist-collapse]');
    panel.inert = true;

    await expandRecordBatch(panel, more, mockFetch);
    assert.equal(panel.dataset.expanded, 'true');
    assert.equal(panel.querySelectorAll('.artist-collapsible__inner > a').length, 2);
    assert.equal(panel.querySelector('.record-index').textContent, '03');
    assert.equal(more.hidden, false);
    assert.equal(more.querySelector('[data-artist-expand-count]').textContent, '＋1');

    await expandRecordBatch(panel, more, mockFetch);
    assert.equal(panel.querySelectorAll('.artist-collapsible__inner > a').length, 3);
    assert.equal(more.hidden, true);
    assert.equal(collapse.hidden, false);

    expandRecordBatch(panel, collapse, mockFetch);
    assert.equal(panel.dataset.expanded, 'false');
    assert.equal(collapse.hidden, true);
    assert.equal(more.hidden, false);
  } finally {
    globalThis.requestAnimationFrame = originalRAF;
    dom.window.close();
  }
});

test('createDirectoryRecordElement renders responsive image attributes when artwork exists', () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  try {
    const el = createDirectoryRecordElement(
      {
        u: '/zh/people/kaf/',
        t: '花譜',
        s: 'KAF',
        ip: '/thumb-960.webp',
        img: { o: '/images/kaf.jpg', src: '/thumb-192.webp', ss: '/thumb-192.webp 192w', w: 192, h: 192 },
      },
      0,
      {},
      { document: dom.window.document },
    );
    assert.equal(el.dataset.img, '/thumb-960.webp');
    const img = el.querySelector('img.record-image');
    assert.ok(img);
    assert.equal(img.dataset.original, '/images/kaf.jpg');
    assert.equal(img.getAttribute('srcset'), '/thumb-192.webp 192w');
  } finally {
    dom.window.close();
  }
});

test('communityTraditional converts Simplified to Traditional via cn2t subset on demand', async () => {
  await preloadCommunityTraditional('zh-tw');
  const tw = convertCommunityTraditional('社区活动软件信息', 'zh-tw');
  assert.notEqual(tw, '社区活动软件信息');
  assert.match(tw, /活動/);
  assert.equal(convertCommunityTraditional('社区活动', 'zh'), '社区活动');
});
