import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getEntityRegistry } from '../src/lib/entityRegistry.mjs';
import { supportedLocales } from '../src/lib/i18n.mjs';
import { observerPassportCopy } from '../src/lib/observerPassportCopy.mjs';
import { featuresFor } from '../src/lib/siteFeatures.mjs';
import {
  PASSPORT_DEFAULT_ACCENT, buildPassportCatalog, emptyPassport, exportPassport, formatPassportCard,
  importPassport, isPassportDate, passportMonths, passportStats, validatePassport,
} from '../src/lib/observerPassport.mjs';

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
  { id: 'track', entityType: 'work-track', title: 'A song' },
];
const catalog = buildPassportCatalog({ list: (locale) => entries.map((data) => ({ data, url: `/${locale}/${data.id}/`, body: 'never serialized' })) }, 'en');
const passport = {
  ...emptyPassport(), nickname: 'Observer A', oshiIds: ['a', 'b'], sinceDate: '2024-03-15',
  signatureSong: 'A song', note: 'Still observing.', checkedReleases: ['r-one'],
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
  assert.doesNotMatch(JSON.stringify(catalog), /never serialized|songId|country|A song/);
});

test('all five localized catalogs use real registry IDs and provide a LABs entry', async () => {
  const registry = await getEntityRegistry();
  const collections = ['artists', 'releases', 'lives'];
  const canonical = buildPassportCatalog(registry, 'zh');
  assert.ok(canonical.releases.length > 0 && canonical.lives.length > 0 && canonical.artists.length > 0);
  for (const locale of supportedLocales) {
    const localized = buildPassportCatalog(registry, locale);
    for (const key of collections) {
      assert.deepEqual(new Set(localized[key].map(({ id }) => id)), new Set(canonical[key].map(({ id }) => id)));
      assert.ok(localized[key].every(({ url }) => url.startsWith(`/${locale}/`)));
    }
    assert.ok(Buffer.byteLength(JSON.stringify(localized)) < 96 * 1024);
    assert.equal(featuresFor(locale, 'labs').find(({ id }) => id === 'passport').href, `/${locale}/labs/passport/`);
  }
});

test('validation enforces limits, exact fields, known IDs, and Live modes', () => {
  assert.deepEqual(validatePassport(passport, catalog), passport);
  for (const patch of [
    { nickname: 'x'.repeat(33) }, { signatureSong: 'x'.repeat(61) }, { note: 'x'.repeat(81) },
    { note: '\nline' }, { themeStyle: 'bright' }, { extra: true }, { version: 2 }, { oshiIds: ['a', 'a'] },
    { oshiIds: ['a', 'b', 'c', 'd', 'e', 'f'] }, { oshiIds: ['unknown-artist'] },
    { checkedReleases: ['s-one'] }, { checkedReleases: ['/r-one'] },
    { attendedLives: [] }, { attendedLives: { 's-one': 'both' } }, { attendedLives: { 'r-one': 'online' } },
  ]) assert.throws(() => validatePassport({ ...passport, ...patch }, catalog));
  for (const date of ['', '2024-02', '2024-02-29', '0001-01-01']) assert.equal(isPassportDate(date), true);
  for (const date of ['2025-02-29', '2024-02-30', '2024-00', '2024-13', '0000-01', '2024', '2024-1', null]) {
    assert.equal(isPassportDate(date), false);
  }
});

test('import rejects polluted objects and supports the exact schema v1 round trip', () => {
  const raw = exportPassport(passport, catalog);
  assert.deepEqual(importPassport(raw, catalog), passport);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => importPassport(raw.replace('{', `{"${key}":{},`), catalog));
    assert.throws(() => importPassport(raw.replace('"s-one"', `"${key}"`), catalog));
  }
  assert.throws(() => importPassport(' '.repeat(300_000), catalog));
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
  assert.deepEqual(passportStats(emptyPassport(), { artists: [], releases: [], lives: [] }).releases,
    { checked: 0, total: 0, percent: 0 });
});

test('plain text card includes observer duration, both modes, every badge, and signature', () => {
  const today = new Date(2025, 2, 14);
  assert.equal(passportMonths(passport.sinceDate, today), 11);
  assert.equal(passportMonths('2024-03', today), 12);
  const output = formatPassportCard(passport, passportStats(passport, catalog), observerPassportCopy('en'), today);
  assert.equal(output, [
    'OBSERVER PASSPORT // KAMITSUBAKI WIKI', 'Observer A', 'Observer since · 2024-03-15 · 11 months observing',
    'Oshi · 甲 1/2 (50%) / 乙 0/1 (0%)', 'Release catalog · 1/3 (33%)', 'Live shows · Onsite 1 / Online 1',
    '• First show (2024-03-15) · Onsite', '• Second show · Online', 'Signature song · A song',
    'Observer statement · Still observing.', 'kamitsubaki.wiki',
  ].join('\n'));
});
