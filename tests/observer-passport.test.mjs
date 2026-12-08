import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import publicationManifest from '../gallery-publication-manifest.json' with { type: 'json' };
import galleryEntities from '../src/data/gallery-entities.json' with { type: 'json' };
import { getEntityRegistry } from '../src/lib/entityRegistry.mjs';
import { supportedLocales } from '../src/lib/i18n.mjs';
import { observerPassportCopy } from '../src/lib/observerPassportCopy.mjs';
import { featuresFor } from '../src/lib/siteFeatures.mjs';
import {
  PASSPORT_BACKUP_LIMIT, PASSPORT_DEFAULT_ACCENT, buildPassportCatalog, emptyPassport, exportPassport, formatPassportCard,
  importPassport, isPassportDate, passportMonths, passportStats, validatePassport,
} from '../src/lib/observerPassport.mjs';
import { renderPassportPoster } from '../src/lib/observerPassportPoster.mjs';
import { loadPassportBackground } from '../src/scripts/observerPassportBackground.js';
import { mountPassportSongs } from '../src/scripts/observerPassportSongs.js';

const entries = [
  { id: 'a', entityType: 'person', name: '甲', romanizedName: 'A', presentation: { theme: {
    accentColor: '#BD88DF', mutedColor: '#999', surfaceColor: '#181415',
  } } },
  { id: 'b', entityType: 'unit', name: '乙', romanizedName: 'B' },
  { id: 'c', entityType: 'virtual-avatar', name: '丙', presentation: { theme: { accentColor: 'url(/bad)' } } },
  { id: 'd', entityType: 'software-voice', name: '丁' },
  { id: 'r-one', entityType: 'work-release', title: 'One', releaseType: 'album', releaseDate: '2024-05', primaryArtist: 'a', tracks: [{ songId: 'track' }] },
  { id: 'r-two', entityType: 'work-release', title: 'Two', releaseType: 'ep', primaryArtist: 'a', tracks: [] },
  { id: 'r-three', entityType: 'work-release', title: 'Three', releaseType: 'single', primaryArtist: 'b', tracks: [] },
  { id: 's-one', entityType: 'live-event', title: 'First show', eventType: 'oneman-live', dateRange: { start: '2024-03-15' }, headliners: ['a'], venue: { name: 'Hall', city: 'Tokyo', country: 'Japan', isVirtual: false } },
  { id: 's-two', entityType: 'live-event', title: 'Second show', eventType: 'event', headliners: ['b'] },
  { id: 's-three', entityType: 'live-event', title: 'Third show', eventType: 'event', headliners: [] },
  { id: 'track', entityType: 'work-track', title: 'A song', romanizedTitle: 'A rōmaji song',
    performers: [{ entity: 'a' }, { name: 'Guest' }], releaseDate: '2024-04' },
  { id: 'old-track', entityType: 'work-track', title: 'Old', releaseDate: '2024-02' },
  { id: 'project', entityType: 'project', name: 'An archive project' },
];
const catalog = buildPassportCatalog({ list: (locale) => entries.map((data) => ({ data, url: `/${locale}/${data.id}/`, body: 'never serialized' })) }, 'en');
const passport = {
  ...emptyPassport(), nickname: 'Observer A', oshiIds: ['a', 'b'], sinceDate: '2024-03-15',
  signatureSongs: [{ songId: 'track', title: 'A song', artist: '甲' }, { songId: null, title: 'A live cover', artist: '' }],
  note: 'Still observing.', checkedReleases: ['r-one'],
  attendedLives: { 's-one': 'onsite', 's-two': 'online' }, themeStyle: 'paper',
};

test('catalog projects only passport fields and extracts artist theme with a safe fallback', () => {
  assert.deepEqual(catalog.artists.find(({ id }) => id === 'a'), {
    id: 'a', name: '甲', romanized: 'A', entityType: 'person', url: '/en/a/',
    accentColor: '#BD88DF', mutedColor: '#999', surfaceColor: '#181415',
  });
  assert.equal(catalog.artists.length, 4);
  for (const { id, accentColor, mutedColor, surfaceColor } of catalog.artists.filter(({ id }) => id !== 'a')) {
    assert.equal(accentColor, PASSPORT_DEFAULT_ACCENT, id);
    assert.equal(mutedColor, null);
    assert.equal(surfaceColor, null);
  }
  assert.deepEqual(catalog.releases[0], {
    id: 'r-one', title: 'One', releaseType: 'album', releaseDate: '2024-05', primaryArtist: 'a', trackCount: 1, url: '/en/r-one/',
  });
  assert.deepEqual(catalog.lives[0].venue, { name: 'Hall', city: 'Tokyo', isVirtual: false });
  assert.deepEqual(catalog.songs[0], {
    id: 'track', title: 'A song', romanized: 'A rōmaji song', artistIds: ['a'], releaseDate: '2024-04', url: '/en/track/',
  });
  assert.deepEqual(catalog.projects, [{ id: 'project', title: 'An archive project', url: '/en/project/' }]);
  assert.doesNotMatch(JSON.stringify(catalog), /never serialized|"body"|"tracks"|"performers"|songId|country/);
});

test('all five localized catalogs use real registry IDs and provide a LABs entry', async () => {
  const registry = await getEntityRegistry();
  const collections = ['artists', 'releases', 'lives', 'songs', 'projects'];
  const sources = { publications: publicationManifest.items, galleryEntities };
  const canonical = buildPassportCatalog(registry, 'zh', sources);
  assert.ok(canonical.releases.length > 0 && canonical.lives.length > 0 && canonical.artists.length > 0);
  for (const locale of supportedLocales) {
    const localized = buildPassportCatalog(registry, locale, sources);
    for (const key of collections) {
      assert.deepEqual(new Set(localized[key].map(({ id }) => id)), new Set(canonical[key].map(({ id }) => id)));
      assert.ok(localized[key].every(({ url }) => url.startsWith(`/${locale}/`)));
    }
    // Keep the complete song index and the curated backgrounds within a sub-450 KiB payload.
    const json = JSON.stringify(localized);
    assert.ok(Buffer.byteLength(json) < 448 * 1024, `${locale}: ${Buffer.byteLength(json)} bytes`);
    assert.doesNotMatch(json, /"(?:body|notes|credits|performers|tracks|sourceUrl)"\s*:/);
    assert.deepEqual(new Set(localized.backgrounds.map(({ mediaType }) => mediaType)), new Set(['portrait', 'promo', 'live', 'cover']));
    assert.equal(new Set(localized.backgrounds.map(({ src }) => src)).size, localized.backgrounds.length);
    assert.ok(localized.backgrounds.every(({ src, credit }) => src.startsWith('/images/') && credit));
    assert.equal(featuresFor(locale, 'labs').find(({ id }) => id === 'passport').href, `/${locale}/labs/passport/`);
    assert.ok(!/passport|护照|護照|パスポート/i.test(featuresFor(locale, 'labs').find(({ id }) => id === 'passport').title));
  }
});

test('validation enforces limits, exact fields, known IDs, and Live modes', () => {
  assert.deepEqual(validatePassport(passport, catalog), passport);
  for (const patch of [
    { nickname: 'x'.repeat(33) }, { signatureSong: 'x' }, { note: 'x'.repeat(101) },
    { note: '\nline' }, { themeStyle: 'bright' }, { extra: true }, { version: 3 }, { oshiIds: ['a', 'a'] },
    { oshiIds: ['a', 'b', 'c', 'd', 'e', 'f'] }, { oshiIds: ['unknown-artist'] },
    { checkedReleases: ['s-one'] }, { checkedReleases: ['/r-one'] },
    { attendedLives: [] }, { attendedLives: { 's-one': 'both' } }, { attendedLives: { 'r-one': 'online' } },
    { signatureSongs: Array(4).fill(passport.signatureSongs[1]) },
    { signatureSongs: [{ songId: 'missing', title: 'A song', artist: '' }] },
    { signatureSongs: [passport.signatureSongs[0], passport.signatureSongs[0]] },
    { signatureSongs: [{ songId: null, title: ' ', artist: '' }] },
  ]) assert.throws(() => validatePassport({ ...passport, ...patch }, catalog));
  for (const date of ['', '2024-02', '2024-02-29', '0001-01-01']) assert.equal(isPassportDate(date), true);
  for (const date of ['2025-02-29', '2024-02-30', '2024-00', '2024-13', '0000-01', '2024', '2024-1', null]) {
    assert.equal(isPassportDate(date), false);
  }
});

test('V1 migrates losslessly including the signature song and survives a V2 backup round trip', () => {
  const legacy = {
    version: 1, nickname: passport.nickname, sinceDate: passport.sinceDate, oshiIds: passport.oshiIds,
    signatureSong: '  My first live cover  ', checkedReleases: passport.checkedReleases, attendedLives: passport.attendedLives,
    themeStyle: passport.themeStyle, note: passport.note,
  };
  const migrated = importPassport(JSON.stringify(legacy), catalog);
  const { signatureSong, ...oldFields } = legacy;
  assert.deepEqual(migrated, {
    ...emptyPassport(), ...oldFields, version: 2, signatureSongs: [{ songId: null, title: signatureSong, artist: '' }],
  });
  assert.deepEqual(importPassport(exportPassport(migrated), catalog), migrated);
  assert.deepEqual(validatePassport({ ...legacy, signatureSong: '' }).signatureSongs, []);
});

test('background paths are whitelisted and nested objects reject prototype pollution', () => {
  const raw = exportPassport(passport, catalog);
  assert.deepEqual(importPassport(raw, catalog), passport);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => importPassport(raw.replace('{', `{"${key}":{},`), catalog));
    assert.throws(() => importPassport(raw.replace('"s-one"', `"${key}"`), catalog));
    assert.throws(() => importPassport(raw.replace('"background": {', `"background": {"${key}":{"polluted":true},`), catalog));
  }
  const custom = 'https://gallery.example';
  const validateBackground = (src, patch) => validatePassport({
    ...passport, background: { ...passport.background, src, ...patch },
  }, catalog, custom);
  for (const src of ['', '/images/artists/理 芽.png', 'https://images.kamitsubaki.wiki/gallery/a/b',
    'https://gallery.example/api/gallery/thumbnails/960/gallery/a/b']) {
    assert.equal(validateBackground(src).background.src, src);
  }
  for (const src of [
    'javascript:alert(1)', 'data:image/png;base64,AA', '//images.kamitsubaki.wiki/gallery/a',
    '/images/../bad.png', '/images/%2e%2e/bad.png', '/images/a%252f..%252fsecret.png',
    '/images/x.svg', '/images/a.png?redirect=1', 'https://placehold.co/images/test.png',
    'https://images.kamitsubaki.wiki.example/gallery/a', 'https://images.kamitsubaki.wiki@elsewhere.example/gallery/a',
    'https://gallery.example/api/gallery/items/a', 'https://gallery.example/api/gallery/thumbnails/777/gallery/a',
  ]) assert.throws(() => validateBackground(src), src);
  for (const patch of [{ dim: 19 }, { dim: 85.2 }, { focusX: -1 }, { focusY: 101 }, { credit: '\x00' }]) {
    assert.throws(() => validateBackground('/images/paper.png', patch));
  }
  assert.throws(() => importPassport(' '.repeat(PASSPORT_BACKUP_LIMIT + 1), catalog));
  assert.throws(() => validatePassport(Object.assign(Object.create({ polluted: true }), passport), catalog));
  assert.equal(Object.prototype.polluted, undefined);
});

test('a local backup keeps retired records when imported against a newer catalog', () => {
  const previous = { ...passport, oshiIds: ['retired-artist'], checkedReleases: ['retired-release'],
    attendedLives: { 'retired-live': 'onsite' } };
  assert.deepEqual(importPassport(exportPassport(previous), catalog), previous);
});

test('Passport catalog requests time out and leave an enabled retry control', async (t) => {
  const dom = new JSDOM(`<main data-passport data-copy="{}" data-catalog="/en/labs/passport-catalog.json">
    <p data-passport-loading hidden></p><div data-passport-load-error hidden>
      <button data-passport-retry></button></div><div data-passport-ready hidden></div></main>`);
  globalThis.document = dom.window.document;
  t.after(() => { delete globalThis.document; dom.window.close(); });
  const signal = AbortSignal.abort(new DOMException('Timed out', 'TimeoutError'));
  const timeout = t.mock.method(AbortSignal, 'timeout', () => signal);
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    options?.signal?.throwIfAborted();
    return new Response(null, { status: 503 });
  });
  t.mock.method(console, 'error', () => {});
  await import('../src/scripts/observerPassport.js');
  await new Promise(resolve => setImmediate(resolve));
  const retry = document.querySelector('[data-passport-retry]');
  assert.equal(retry.parentElement.hidden, false);
  assert.equal(retry.disabled, false);
  retry.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(timeout.mock.calls.map(({ arguments: args }) => args[0]), [15000, 15000]);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: args }) => args[1]?.signal), [signal, signal]);
});

test('completion and badges come from catalog records, including per-oshi releases', () => {
  const stats = passportStats({ ...passport, checkedReleases: ['r-one', 'retired'],
    attendedLives: { ...passport.attendedLives, retired: 'online' } }, catalog, { items: [{}, {}] });
  assert.deepEqual(stats.releases, { checked: 1, total: 3, percent: 33 });
  assert.deepEqual(stats.oshi.map(({ id, progress }) => [id, progress.checked, progress.total, progress.percent]), [
    ['a', 1, 2, 50], ['b', 0, 1, 0],
  ]);
  assert.deepEqual([stats.lives.onsite, stats.lives.online, stats.lives.percent, stats.favorites], [1, 1, 67, 2]);
  assert.deepEqual(stats.lives.badges.map(({ id, mode }) => [id, mode]), [['s-one', 'onsite'], ['s-two', 'online']]);
  assert.deepEqual(stats.resonance, { checked: 1, total: 3, percent: 33 });
  assert.deepEqual(stats.milestones, { firstRelease: true, firstOnsite: true, firstOnline: true,
    completeOshi: false, tenLives: false, collector: false });
  assert.equal(stats.rank, 2);
  assert.deepEqual(passportStats(emptyPassport(), { artists: [], releases: [], lives: [] }).releases,
    { checked: 0, total: 0, percent: 0 });
});

test('ten catalog shows, fifty releases and ten favorites reach the highest rank and all six milestones', () => {
  const catalog = {
    artists: [{ id: 'a' }],
    releases: Array.from({ length: 50 }, (_, i) => ({ id: `release-${i}`, primaryArtist: 'a' })),
    lives: Array.from({ length: 10 }, (_, i) => ({ id: `show-${i}` })),
  };
  const stats = passportStats({
    ...emptyPassport(), oshiIds: ['a'], checkedReleases: catalog.releases.map(({ id }) => id),
    attendedLives: Object.fromEntries(catalog.lives.map(({ id }, i) => [id, i ? 'online' : 'onsite'])),
  }, catalog, { items: Array(10).fill({}) });
  assert.equal(stats.rank, 4);
  assert.equal(stats.resonance.percent, 100);
  assert.ok(Object.values(stats.milestones).every(Boolean));
});

test('plain text card includes observer duration, both modes, every badge, and signature', () => {
  const today = new Date(2025, 2, 14);
  assert.equal(passportMonths(passport.sinceDate, today), 11);
  assert.equal(passportMonths('2024-03', today), 12);
  const output = formatPassportCard(passport, passportStats(passport, catalog), observerPassportCopy('en'), today);
  assert.equal(output, [
    'KAMITSUBAKI OBSERVER CARD', 'Observer A', 'Observer since · 2024-03-15 · 11 months observing',
    'Oshi · 甲 1/2 (50%) / 乙 0/1 (0%)', 'Release log · 1/3 (33%)', '• One (2024-05)',
    'Live attendance · Onsite 1 / Online 1', '• First show (2024-03-15) · Onsite', '• Second show · Online',
    'Wiki favorites · 0', 'Signature songs · A song — 甲 / A live cover', 'Observer message · Still observing.', 'kamitsubaki.wiki',
  ].join('\n'));
});

test('both 1600 × 900 sides render, with a CJK-safe front and a credited shared background', () => {
  const copy = observerPassportCopy('ja');
  const profile = { ...passport, aboutMe: '👩‍🎤'.repeat(20),
    background: { ...passport.background, src: '/images/artist.jpg', credit: 'Credit' } };
  const stats = passportStats(profile, catalog);
  const art = { image: { naturalWidth: 900, naturalHeight: 1600 }, title: 'Cover' };
  for (const [side, text] of [['front', /01 · IDENTITY/], ['back', /02 · RESONANCE & FOOTPRINTS/]]) {
    const drawn = [];
    const fills = [];
    const images = [];
    const ctx = {
      measureText: (text) => ({ width: [...text].length * 9 }),
      fillText: (...args) => drawn.push(args),
      fillRect: (...args) => fills.push(args),
      drawImage: (...args) => images.push(args),
      strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {},
      createLinearGradient: () => ({ addColorStop() {} }),
    };
    const canvas = { getContext: () => ctx };
    renderPassportPoster(canvas, profile, stats, copy, side, 'ja', art);
    assert.deepEqual([canvas.width, canvas.height], [1600, 900]);
    assert.deepEqual(fills[0], [0, 0, 1600, 900]);
    assert.equal(images.length, 1);
    assert.match(drawn[0][0], text);
    assert.ok(drawn.some(([value]) => value.includes('Observer A')));
    if (side === 'front') {
      assert.ok(drawn.some(([value]) => value === '観測者証 · 自己紹介'));
      assert.ok(drawn.some(([value]) => value === 'BG: Cover · Credit'));
      for (const [value] of drawn.filter(([value]) => value.includes('👩'))) {
        assert.doesNotMatch(value.replaceAll('👩‍🎤', ''), /👩|🎤|\u200d/);
      }
    } else {
      assert.ok(drawn.some(([value]) => value.includes('LV.02')));
      assert.ok(drawn.some(([value]) => value.includes('ONSITE')));
    }
  }
});

test('remote backgrounds request the 960px transform anonymously and fail closed to the grid', async () => {
  const image = {
    set src(url) {
      assert.equal(this.crossOrigin, 'anonymous');
      assert.equal(url, 'https://api.kamitsubaki.wiki/api/gallery/thumbnails/960/gallery/a/b');
      queueMicrotask(() => this.onerror());
    },
  };
  assert.equal(await loadPassportBackground('https://images.kamitsubaki.wiki/gallery/a/b', undefined, () => image), null);
  assert.equal(await loadPassportBackground('data:image/png;base64,AAAA', undefined, () => assert.fail('Unexpected image')), null);
});

test('song combobox prioritizes saved tracks and ignores Enter during composition', async () => {
  const dom = new JSDOM(`<main><input data-song-query><ul id="passport-song-options" hidden></ul>
    <p data-song-hint></p><ol data-songs></ol></main>`);
  const { document, Event, KeyboardEvent } = dom.window;
  const original = globalThis.document;
  globalThis.document = document;
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  let selected = [];
  try {
    const root = document.querySelector('main');
    const input = root.querySelector('input');
    const picker = mountPassportSongs(root, {
      catalog, artists: new Map(catalog.artists.map((artist) => [artist.id, artist])), copy: observerPassportCopy('en'),
      getSongs: () => selected, getLibrary: () => ({ items: [{ path: '/zh/old-track/' }] }),
      update: (songs) => { selected = songs; picker.sync(); },
      action: () => document.createElement('button'),
    });
    const press = (key, options = {}) => input.dispatchEvent(new KeyboardEvent('keydown', { key, ...options }));
    press('ArrowDown');
    assert.match(root.querySelector('[aria-selected="true"]').textContent, /^Old/);
    input.dispatchEvent(new Event('compositionstart'));
    input.value = '甲';
    input.dispatchEvent(new Event('input'));
    press('Enter', { isComposing: true });
    assert.equal(selected.length, 0);
    input.dispatchEvent(new Event('compositionend'));
    assert.match(root.querySelector('[role="option"]').textContent, /A song — 甲 · 2024/);
    press('ArrowDown');
    press('Enter');
    assert.equal(selected[0].songId, 'track');
    input.value = 'Unlisted cover';
    input.dispatchEvent(new Event('input'));
    assert.match(root.querySelector('[role="option"]').textContent, /Unlisted cover/);
    press('Enter');
    assert.deepEqual(selected[1], { songId: null, title: 'Unlisted cover', artist: '' });
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
    dom.window.close();
  }
});
