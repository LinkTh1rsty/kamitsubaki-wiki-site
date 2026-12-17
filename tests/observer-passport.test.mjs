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
import { renderPassportPng, renderPassportPoster } from '../src/lib/observerPassportPoster.mjs';
import {
  PASSPORT_LOCAL_IMAGE_LIMIT, loadPassportBackground, mountPassportBackground, validateLocalPassportImage,
} from '../src/scripts/observerPassportBackground.js';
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
    assert.deepEqual(new Set(localized.backgrounds.map(({ mediaType }) => mediaType)), new Set(['portrait', 'promo', 'event', 'cover']));
    assert.deepEqual(Object.keys(observerPassportCopy(locale).imageTypes).sort(), ['cover', 'event', 'portrait', 'promo', 'setting']);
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
    { note: '\nline' }, { themeStyle: 'bright' }, { extra: true }, { version: 4 }, { oshiIds: ['a', 'a'] },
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

test('V1 migrates losslessly including the signature song and survives a V3 backup round trip', () => {
  const legacy = {
    version: 1, nickname: passport.nickname, sinceDate: passport.sinceDate, oshiIds: passport.oshiIds,
    signatureSong: '  My first live cover  ', checkedReleases: passport.checkedReleases, attendedLives: passport.attendedLives,
    themeStyle: passport.themeStyle, note: passport.note,
  };
  const migrated = importPassport(JSON.stringify(legacy), catalog);
  const { signatureSong, ...oldFields } = legacy;
  assert.deepEqual(migrated, {
    ...emptyPassport(), ...oldFields, version: 3, signatureSongs: [{ songId: null, title: signatureSong, artist: '' }],
  });
  assert.equal(migrated.panelOpacity, 76);
  assert.deepEqual(migrated.backgrounds, {
    front: { src: '', credit: '', dim: 38, zoom: 100, focusX: 50, focusY: 25 },
    back: { src: '', credit: '', dim: 72, zoom: 100, focusX: 50, focusY: 25 },
  });
  assert.deepEqual(importPassport(exportPassport(migrated), catalog), migrated);
  assert.deepEqual(validatePassport({ ...legacy, signatureSong: '' }).signatureSongs, []);
});

test('V2 validates its original schema and copies the shared image and composition to both sides', () => {
  const { backgrounds, panelOpacity, ...original } = passport;
  const background = { src: '/images/front.png', credit: 'Illustrator', dim: 29, focusX: 75, focusY: 6 };
  const legacy = { ...original, version: 2, background };
  const migrated = importPassport(JSON.stringify(legacy), catalog);
  const expected = { ...background, zoom: 100 };
  assert.deepEqual(migrated, { ...passport, backgrounds: { front: expected, back: expected } });
  assert.notEqual(migrated.backgrounds.front, migrated.backgrounds.back);
  const empty = validatePassport({ ...legacy, background: { ...background, src: '', credit: '' } }, catalog);
  assert.deepEqual([empty.backgrounds.front.dim, empty.backgrounds.back.dim], [29, 72]);
  for (const patch of [{ dim: 19 }, { dim: 86 }, { zoom: 100 }, { src: 'blob:https://wiki.example/x' }]) {
    assert.throws(() => validatePassport({ ...legacy, background: { ...background, ...patch } }, catalog));
  }
  assert.equal(backgrounds.front.zoom, 100);
  assert.equal(panelOpacity, 76);
  assert.throws(() => validatePassport({ ...legacy, panelOpacity }, catalog));
});

test('background paths are whitelisted and nested objects reject prototype pollution', () => {
  const raw = exportPassport(passport, catalog);
  assert.deepEqual(importPassport(raw, catalog), passport);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => importPassport(raw.replace('{', `{"${key}":{},`), catalog));
    assert.throws(() => importPassport(raw.replace('"s-one"', `"${key}"`), catalog));
    for (const field of ['backgrounds', 'front', 'back']) {
      assert.throws(() => importPassport(raw.replace(`"${field}": {`, `"${field}": {"${key}":{"polluted":true},`), catalog));
    }
  }
  const custom = 'https://gallery.example';
  const validateBackground = (side, src, patch) => validatePassport({
    ...passport, backgrounds: { ...passport.backgrounds, [side]: { ...passport.backgrounds[side], src, ...patch } },
  }, catalog, custom);
  for (const side of ['front', 'back']) {
    for (const src of ['', '/images/artists/理 芽.png', 'https://images.kamitsubaki.wiki/gallery/a/b',
      'https://gallery.example/api/gallery/thumbnails/960/gallery/a/b']) {
      assert.equal(validateBackground(side, src).backgrounds[side].src, src);
    }
    for (const src of [
      'javascript:alert(1)', 'data:image/png;base64,AA', 'blob:https://wiki.example/x', '//images.kamitsubaki.wiki/gallery/a',
      '/images/../bad.png', '/images/%2e%2e/bad.png', '/images/a%252f..%252fsecret.png',
      '/images/x.svg', '/images/a.png?redirect=1', 'https://placehold.co/images/test.png',
      'https://images.kamitsubaki.wiki.example/gallery/a', 'https://images.kamitsubaki.wiki@elsewhere.example/gallery/a',
      'https://gallery.example/api/gallery/items/a', 'https://gallery.example/api/gallery/thumbnails/777/gallery/a',
    ]) assert.throws(() => validateBackground(side, src), src);
    for (const patch of [{ dim: -1 }, { dim: 91 }, { dim: 85.2 }, { zoom: 99 }, { zoom: 180.5 },
      { zoom: 181 }, { focusX: -1 }, { focusY: 101 }, { credit: '\x00' }]) {
      assert.throws(() => validateBackground(side, '/images/paper.png', patch));
    }
  }
  const front = { ...passport.backgrounds.front, src: '/images/front.png', dim: 0, zoom: 180 };
  const back = { ...passport.backgrounds.back, src: '/images/back.jpg', dim: 90, zoom: 100 };
  for (const panelOpacity of [15, 95]) {
    const profile = { ...passport, panelOpacity, backgrounds: { front, back } };
    assert.deepEqual(importPassport(exportPassport(profile, catalog), catalog), profile);
  }
  for (const panelOpacity of [14, 96, 45.5, '76']) assert.throws(() => validatePassport({ ...passport, panelOpacity }, catalog));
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

function recordPoster({ blur = false } = {}) {
  const drawn = [];
  const fills = [];
  const images = [];
  const gradients = [];
  const ctx = {
    globalAlpha: 1,
    measureText: (text) => ({ width: [...text].length * 9 }),
    fillText: (...args) => drawn.push(args),
    fillRect: (...args) => fills.push([ctx.fillStyle, ...args]),
    drawImage: (...args) => images.push([ctx.globalAlpha, ...args]),
    clearRect() {}, save() {}, restore() { ctx.globalAlpha = 1; },
    strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {},
    createLinearGradient: () => {
      const stops = [];
      gradients.push(stops);
      return { addColorStop: (...args) => stops.push(args) };
    },
  };
  const canvas = { getContext: () => ctx };
  const offscreen = blur ? recordPoster() : null;
  if (offscreen) {
    ctx.filter = offscreen.ctx.filter = 'none';
    ctx.shadowBlur = 0;
    canvas.ownerDocument = { createElement: () => offscreen.canvas };
  }
  return { canvas, ctx, offscreen, drawn, fills, images, gradients };
}

test('both 1600 × 900 sides use their own image, composition, credit and translucent panels', () => {
  const copy = observerPassportCopy('ja');
  const profile = { ...passport, aboutMe: '👩‍🎤'.repeat(20), panelOpacity: 20, backgrounds: {
    front: { src: '/images/front.jpg', credit: 'Front credit', dim: 0, zoom: 150, focusX: 25, focusY: 75 },
    back: { src: '/images/back.jpg', credit: 'Back credit', dim: 26, zoom: 125, focusX: 50, focusY: 0 },
  } };
  const stats = passportStats(profile, catalog);
  const frontImage = { naturalWidth: 1600, naturalHeight: 900 };
  const backImage = { naturalWidth: 828, naturalHeight: 478 };
  const front = recordPoster({ blur: true });
  const back = recordPoster();
  renderPassportPoster(front.canvas, profile, stats, copy, 'front', 'ja', { image: frontImage, title: 'Front' });
  renderPassportPoster(back.canvas, profile, stats, copy, 'back', 'ja', { image: backImage, title: 'Back' });
  for (const { canvas, drawn } of [front, back]) {
    assert.deepEqual([canvas.width, canvas.height], [1600, 900]);
    assert.ok(drawn.some(([value]) => value.includes('Observer A')));
  }
  assert.deepEqual(front.images[0], [1, frontImage, -200, -337.5, 2400, 1350]);
  const [, blurImage, blurX, blurY, blurWidth, blurHeight] = front.offscreen.images[0];
  assert.equal(blurImage, frontImage);
  assert.ok(Math.abs(blurWidth - (1600 * 956 / 900 * 1.5)) < 1e-8);
  assert.equal(blurHeight, 1434);
  assert.ok(Math.abs(blurX - ((1656 - blurWidth) * .25 - 28)) < 1e-8);
  assert.equal(blurY, -386.5);
  assert.ok(Math.abs(front.images[1][0] - .22) < 1e-8);
  assert.deepEqual(front.images[1].slice(1), [front.offscreen.canvas, 52, 108, 444, 118, 52, 108, 444, 118]);
  assert.equal(front.gradients.length, 0);
  assert.equal(front.ctx.shadowBlur, 0);
  assert.deepEqual(front.fills.filter(([, x, y, w, h]) => x === 52 && y === 108 && w === 444 && h === 118), [
    ['rgba(250, 247, 242, 0.2)', 52, 108, 444, 118],
  ]);
  assert.deepEqual(back.images[0], [1, backImage, -235, -28, 2070, 1195]);
  assert.deepEqual(back.fills[1], ['rgba(244, 240, 232, 0.26)', 0, 0, 1600, 900]);
  assert.deepEqual(back.fills.filter(([style]) => style === 'rgba(250, 247, 242, 0.17)'), [
    ['rgba(250, 247, 242, 0.17)', 52, 126, 1496, 120],
    ['rgba(250, 247, 242, 0.17)', 40, 268, 704, 568],
    ['rgba(250, 247, 242, 0.17)', 768, 268, 792, 568],
  ]);
  assert.match(front.drawn[0][0], /01 · IDENTITY/);
  assert.match(back.drawn[0][0], /02 · RESONANCE & FOOTPRINTS/);
  assert.ok(front.drawn.some(([value]) => value === '観測者証 · 自己紹介'));
  assert.ok(front.drawn.some(([value]) => value === 'BG: Front · Front credit'));
  assert.ok(back.drawn.some(([value]) => value === 'BG: Back · Back credit'));
  assert.ok(back.drawn.some(([value]) => value === 'kamitsubaki.wiki'));
  assert.ok(back.drawn.some(([value]) => value.includes('LV.02')));
  assert.ok(back.drawn.some(([value]) => value.includes('ONSITE')));
  for (const [value] of front.drawn.filter(([value]) => value.includes('👩'))) {
    assert.doesNotMatch(value.replaceAll('👩‍🎤', ''), /👩|🎤|\u200d/);
  }

  for (const side of ['front', 'back']) {
    const local = recordPoster();
    renderPassportPoster(local.canvas, { ...profile, panelOpacity: 95 }, stats, copy, side, 'ja',
      { image: frontImage, title: 'private-photo.jpg', local: true });
    assert.ok(local.fills.some(([style]) => style === `rgba(250, 247, 242, ${side === 'front' ? .95 : .8075})`));
    assert.ok(local.drawn.every(([value]) => !/BG:|private-photo/.test(value)));
  }
});

test('passport export retries a tainted composite on fresh canvases and returns one full-size PNG', async () => {
  const copy = observerPassportCopy('en');
  const stats = passportStats(passport, catalog);
  const encoded = [];
  const document = {
    createElement() {
      const { canvas, ctx } = recordPoster();
      canvas.tainted = false;
      ctx.drawImage = (source) => { canvas.tainted ||= source.tainted; };
      canvas.toBlob = (done, type) => {
        encoded.push(canvas);
        if (canvas.tainted) throw new DOMException('Canvas is tainted', 'SecurityError');
        done(new Blob(['png'], { type }));
      };
      return canvas;
    },
  };
  const image = { naturalWidth: 1600, naturalHeight: 900, tainted: true };
  const { blob, usedFallback } = await renderPassportPng(document, passport, stats, copy,
    ['front', 'back'], 'en', [{ image }, {}]);
  assert.equal(usedFallback, true);
  assert.equal(blob.type, 'image/png');
  assert.equal(encoded.length, 2);
  assert.notEqual(encoded[0], encoded[1]);
  assert.deepEqual(encoded.map(({ width, height }) => [width, height]), [[1600, 1800], [1600, 1800]]);
  assert.deepEqual(encoded.map(({ tainted }) => tainted), [true, false]);
});

test('front redraws reuse the blur canvas and give long name and faction labels distinct space', () => {
  const front = recordPoster({ blur: true });
  let created = 0;
  front.canvas.ownerDocument.createElement = () => {
    created++;
    return front.offscreen.canvas;
  };
  const copy = { ...observerPassportCopy('en'), nickname: 'Nickname'.repeat(10) };
  const profile = { ...passport, faction: 'Faction'.repeat(10) };
  const stats = passportStats(profile, catalog);
  const art = { image: { naturalWidth: 1600, naturalHeight: 900 } };
  renderPassportPoster(front.canvas, profile, stats, copy, 'front', 'en', art);
  renderPassportPoster(front.canvas, profile, stats, copy, 'front', 'en', art);
  assert.equal(created, 1);
  const [name, faction] = front.drawn.filter(([, , y]) => y === 121);
  assert.match(name[0], /^NAME \/\/ .*…$/);
  assert.match(faction[0], /^Faction.*…$/);
  assert.ok(name[1] + front.ctx.measureText(name[0]).width < faction[1] - front.ctx.measureText(faction[0]).width);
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

const pngHeader = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

test('local image validation requires matching raster MIME, file length, and magic bytes', async () => {
  for (const [type, bytes] of [
    ['image/png', pngHeader], ['image/jpeg', Uint8Array.of(0xff, 0xd8, 0xff)],
    ['image/webp', 'RIFF\x00\x00\x00\x00WEBP'], ['image/gif', 'GIF87a'], ['image/gif', 'GIF89a'],
    ...['avif', 'avis', 'mif1'].map((brand) => ['image/avif', `\x00\x00\x00\x18ftyp${brand}`]),
  ]) await validateLocalPassportImage(new File([bytes], 'file', { type }));
  for (const [type, bytes] of [
    ['image/png', '<svg xmlns="http://www.w3.org/2000/svg"/>'], ['image/svg+xml', pngHeader],
    ['image/gif', 'GIF89'], ['image/jpeg', pngHeader], ['image/avif', '\x00\x00\x00\x18ftypheic'],
    ['image/webp', 'RIFFxxxxWAVE'], ['image/png', new Uint8Array(PASSPORT_LOCAL_IMAGE_LIMIT + 1)],
  ]) await assert.rejects(validateLocalPassportImage(new File([bytes], 'renamed.png', { type })));
  await assert.rejects(validateLocalPassportImage(null));
});

test('local backgrounds stay in memory, share by reference, and release URLs after the last side clears', async (t) => {
  const dom = new JSDOM(`<main>
    <button data-bg-side="front"></button><button data-bg-side="back"></button><button data-bg-copy-other></button>
    <div data-backgrounds></div><input data-image-search><select data-image-artist></select><select data-image-type></select>
    <input type="checkbox" data-image-oshi><button data-image-clear></button><button data-image-more></button>
    <p data-gallery-status></p><p data-background-status></p>
    <div data-image-adjust><input type="range" min="100" max="180" data-background-field="zoom"><output data-range-value="zoom"></output></div>
    <button data-local-image-trigger></button><input type="file" data-local-image-file>
    <div data-local-image-selection><span data-local-image-name></span><button data-local-image-remove></button></div>
    <p data-local-image-status></p></main>`);
  const { document, Event } = dom.window;
  globalThis.document = document;
  let pendingDecode;
  class TestImage {
    naturalWidth = 120;
    naturalHeight = 90;
    decode() {
      if (this.src.includes('slow')) return new Promise((resolve) => { pendingDecode = resolve; });
      if (this.src.includes('broken')) this.naturalWidth = 0;
      return Promise.resolve();
    }
    set src(value) {
      this.source = value;
      queueMicrotask(() => this.onload?.());
    }
    get src() { return this.source; }
  }
  globalThis.Image = TestImage;
  t.after(() => { delete globalThis.document; delete globalThis.Image; dom.window.close(); });
  const createUrl = t.mock.method(URL, 'createObjectURL', (file) => `blob:${file.name}`);
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {});
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ items: [] }));
  const copy = observerPassportCopy('en');
  const root = document.querySelector('main');
  const $ = (selector) => root.querySelector(selector);
  const siteImage = { id: 'gallery-card', src: '/images/card.png', title: 'Gallery cover', credit: 'Gallery artist', entityIds: [] };
  let profile = validatePassport({
    ...passport, backgrounds: { ...passport.backgrounds, front: {
      src: siteImage.src, credit: siteImage.credit, zoom: 150, focusX: 20, focusY: 85, dim: 0,
    } },
  }, catalog);
  const showSide = t.mock.fn();
  const background = mountPassportBackground(root, {
    api: 'https://gallery.example', catalog: { ...catalog, backgrounds: [siteImage] }, artists: new Map(), copy,
    getPassport: () => profile, update: (backgrounds) => { profile = validatePassport({ ...profile, backgrounds }, catalog); },
    changed() {}, showSide, action: (_text, handler) => {
      const button = document.createElement('button');
      button.addEventListener('click', handler);
      return button;
    },
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const removedUrls = () => revoke.mock.calls.map(({ arguments: [url] }) => url);
  const selectLocal = async (file) => {
    $('[data-local-image-trigger]').click();
    const input = $('[data-local-image-file]');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change'));
    await flush();
  };
  const png = (name) => new File([pngHeader], name, { type: 'image/png' });
  background.sync();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal((await background.snapshot('front')).title, siteImage.title);

  await selectLocal(png('front.png'));
  assert.equal(createUrl.mock.callCount(), 1);
  assert.equal($('[data-local-image-name]').textContent, 'Local image: front.png');
  assert.equal($('[data-image-adjust]').hidden, false);
  assert.deepEqual(profile.backgrounds.front, { src: '', credit: '', zoom: 150, focusX: 20, focusY: 85, dim: 0 });
  assert.doesNotMatch(exportPassport(profile), /blob:|data:|front\.png/);
  $('[data-bg-copy-other]').click();
  assert.deepEqual(profile.backgrounds.back, profile.backgrounds.front);
  assert.equal(background.preview('front').image, (await background.snapshot('back')).image);
  assert.equal((await background.snapshot('back')).local, true);
  $('[data-bg-side="back"]').click();
  assert.deepEqual(showSide.mock.calls[0].arguments, ['back']);
  const zoom = $('[data-background-field="zoom"]');
  zoom.value = '175';
  zoom.dispatchEvent(new Event('input'));
  assert.equal(profile.backgrounds.back.zoom, 175);
  assert.equal(profile.backgrounds.front.zoom, 150);
  assert.equal($('[data-range-value="zoom"]').value, '175%');
  await selectLocal(png('back.png'));
  assert.deepEqual(removedUrls(), []);
  $('[data-image-clear]').click();
  assert.equal($('[data-image-adjust]').hidden, true);
  assert.deepEqual(removedUrls(), ['blob:back.png']);
  assert.equal(background.preview('front').image.src, 'blob:front.png');

  $('[data-bg-side="front"]').click();
  $('[data-backgrounds] button').click();
  assert.deepEqual(removedUrls(), ['blob:back.png', 'blob:front.png']);
  assert.equal((await background.snapshot('front')).local, false);
  await selectLocal(png('broken.png'));
  assert.equal($('[data-local-image-status]').textContent, copy.localImageError);
  assert.equal(profile.backgrounds.front.src, siteImage.src);
  assert.equal(removedUrls().at(-1), 'blob:broken.png');

  await selectLocal(png('slow.png'));
  $('[data-bg-side="back"]').click();
  background.clearLocal();
  background.sync();
  pendingDecode();
  await flush();
  assert.equal(removedUrls().at(-1), 'blob:slow.png');
  assert.equal(background.preview('front').local, false);
  assert.equal(background.preview('back').local, false);
  assert.equal(fetch.mock.callCount(), 1);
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
