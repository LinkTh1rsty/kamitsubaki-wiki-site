import assert from 'node:assert/strict';
import test from 'node:test';
import { createEntityRegistry } from '../src/lib/entityRegistryCore.mjs';
import {
  atlasLiveCount, buildMusicAtlas, filterMusicAtlas, parseAtlasQuery, serializeAtlasQuery, summarizeMusicAtlas,
} from '../src/lib/musicAtlas.mjs';
import { musicAtlasEntryLinks } from '../src/lib/musicAtlasRegistry.mjs';
import { musicAtlasCopy } from '../src/lib/musicAtlasCopy.mjs';
import { featuresFor } from '../src/lib/siteFeatures.mjs';
import { supportedLocales } from '../src/lib/i18n.mjs';

const entry = (id, entityType, data, locale = 'zh') => ({ data: { schemaVersion: 2, id, entityType, locale, ...data } });
const performer = (entity, role = 'lead-vocal') => ({ entity, role });
const voice = (id, name, romanizedName, fields = {}, locale) => entry(id, 'person', { name, romanizedName, roles: ['vocalist'], ...fields }, locale);
const track = (id, data, locale) => entry(id, 'work-track', { title: id, romanizedTitle: id, performers: [], credits: [], ...data }, locale);
const composer = entity => ({ role: 'composer', entity });
const lyricist = name => ({ role: 'lyricist', name });

function fixture() {
  const twilight = {
    title: '暮色', romanizedTitle: 'Tasogare', aliases: ['夜明け'], releaseDate: '2022-04-17', duration: '3:42', genres: ['摇滚'],
    performers: [performer('a'), performer('a', 'guest-vocal'), performer('b')],
    credits: [composer('c'), { role: 'composer', name: 'ＭＩＭＩ' }, lyricist('雨音')],
    lyricsSources: [{ label: 'Lyrics', provider: 'source', href: 'https://example.com/', checkedAt: '2022' }],
  };
  const registry = createEntityRegistry([
    voice('a', '观测者', 'Kansokusha', { presentation: { theme: { accentColor: '#f12345' } } }),
    voice('b', '星', 'Hoshi'),
    voice('c', '春风', 'Harukaze'),
    voice('c', 'Haru Kaze', 'Harukaze', {}, 'en'),
    voice('mimi', 'MIMI', 'MIMI'),
    track('twilight', twilight),
    track('twilight', { ...twilight, title: 'Twilight', credits: [composer('c'), { role: 'composer', name: 'MIMI' }, lyricist('Amane')] }, 'en'),
    track('star', {
      title: '星座', releaseDate: '2021', performers: [performer('b'), performer('c', 'composer')],
      credits: [composer('mimi'), lyricist('春風')],
    }),
    track('bright', { title: '明天', releaseDate: '2024-03', performers: [performer('a')], credits: [composer('c')] }),
    track('bright', { title: 'Bright', releaseDate: '2024-03', performers: [performer('a')], credits: [{ role: 'composer', name: 'Kaze Haru' }] }, 'en'),
    track('missing-date', { title: 'Z', credits: [lyricist('雨音')] }),
    entry('collection', 'work-release', { title: '精选', releaseType: 'album', tracks: [{ songId: 'star' }, { songId: 'star' }, { songId: 'twilight' }, { title: 'bright' }] }),
    entry('short-release', 'work-release', { title: 'EP', releaseType: 'ep', tracks: [{ songId: 'bright' }] }),
    entry('event-one', 'live-event', { title: 'First live', eventType: 'oneman-live', setlist: [{ songId: 'star' }, { songId: 'star' }, { songId: 'twilight' }, { title: 'bright' }] }),
    entry('event-two', 'live-event', { title: 'Second live', eventType: 'joint-live', setlist: [{ songId: 'star' }, { songId: 'unknown-track' }] }),
  ]);
  return { registry, atlas: buildMusicAtlas(registry, 'zh') };
}

const ids = rows => rows.map(({ id }) => id);

test('builds a localized v2 index and unifies explicit and text-only credits', () => {
  const { registry, atlas } = fixture();
  const song = atlas.tracks.find(({ id }) => id === 'twilight');
  const star = atlas.tracks.find(({ id }) => id === 'star');
  const textCreator = song.credits.find(([, role]) => role === 'lyricist')[0];
  assert.equal(textCreator, 'name:amane');
  assert.deepEqual(song.credits, [['c', 'composer'], ['mimi', 'composer'], [textCreator, 'lyricist']]);
  assert.deepEqual(star.credits, [['mimi', 'composer'], ['c', 'lyricist']]);
  assert.equal(atlas.creators[textCreator].url, undefined);
  assert.equal(atlas.creators.mimi.name, 'MIMI');
  assert.equal(atlas.artists.a.accent, '#f12345');
  assert.equal(song.duration, 222);
  assert.equal(song.year, 2022);
  assert.equal(song.hasLyricsSources, true);
  assert.deepEqual(song.genres, ['摇滚']);
  assert.deepEqual(star.releases, ['collection']);
  assert.deepEqual(star.lives, [['event-one', 2], ['event-two', 1]]);
  assert.equal(atlasLiveCount(star), 3);
  assert.deepEqual(atlas.tracks.find(({ id }) => id === 'bright').lives, []);
  for (const locale of supportedLocales) {
    const localized = buildMusicAtlas(registry, locale);
    const localizedSong = localized.tracks.find(({ id }) => id === song.id);
    assert.match(localizedSong.url, new RegExp(`^/${locale}/database/music/songs/`));
    assert.equal(localizedSong.credits[2][0], textCreator);
    assert.equal(localized.tracks.find(({ id }) => id === 'bright').credits[0][0], 'c');
    assert.deepEqual(ids(filterMusicAtlas(localized, { q: '夜明け TASOGARE 觀測者' })), ['twilight']);
    assert.deepEqual(ids(filterMusicAtlas(localized, { q: 'Amane 夜明け' })), ['twilight']);
  }
  assert.equal(buildMusicAtlas(registry, 'zh-tw').artists.a.name, '觀測者');
});

test('filters artist combinations, matching credits, years, releases and live appearances', () => {
  const { atlas } = fixture();
  const query = state => ids(filterMusicAtlas(atlas, state));
  assert.deepEqual(query({ artists: ['a', 'b'] }), ['twilight']);
  assert.deepEqual(query({ artists: ['a', 'b'], mode: 'or' }), ['bright', 'twilight', 'star']);
  assert.deepEqual(query({ duet: true }), ['twilight']);
  assert.deepEqual(query({ creator: 'mimi', role: 'composer' }), ['twilight', 'star']);
  assert.deepEqual(query({ creator: 'mimi', role: 'lyricist' }), []);
  assert.deepEqual(query({ creator: 'name:amane' }), ['twilight', 'missing-date']);
  assert.deepEqual(query({ from: 2022, to: 2024, sort: 'oldest' }), ['twilight', 'bright']);
  assert.deepEqual(query({ sort: 'oldest' }), ['star', 'twilight', 'bright', 'missing-date']);
  assert.deepEqual(query({ album: true }), ['twilight', 'star']);
  assert.deepEqual(query({ release: 'short-release' }), ['bright']);
  assert.deepEqual(query({ live: true, sort: 'live' }), ['star', 'twilight']);
  assert.deepEqual(query({ event: 'event-two' }), ['star']);
  assert.deepEqual(query({ sort: 'title' }), [...atlas.tracks].sort((a, b) => a.title.localeCompare(b.title, 'zh')).map(row => row.id));
});

test('Credits Lineage counts distinct track, creator, artist and year combinations', () => {
  const { atlas } = fixture();
  const tracks = filterMusicAtlas(atlas, {});
  assert.deepEqual(summarizeMusicAtlas(tracks), {
    years: [[2021, 1], [2022, 1], [2024, 1]], creators: [['c', 2], ['mimi', 2]],
    artists: [['a', 2], ['b', 2], ['c', 1]], matrix: [[2, 1, 0], [1, 2, 1]],
  });
  assert.deepEqual(summarizeMusicAtlas(tracks, { role: 'lyricist' }).creators, [['name:amane', 2], ['c', 1]]);
  const selection = { artists: ['b', 'c'], mode: 'or' };
  const stats = summarizeMusicAtlas(filterMusicAtlas(atlas, selection), selection);
  assert.deepEqual(stats.artists, [['b', 2], ['c', 1]]);
  for (const [row, [creator]] of stats.creators.entries()) {
    for (const [column, [artist]] of stats.artists.entries()) {
      assert.equal(stats.matrix[row][column], filterMusicAtlas(atlas, { ...selection, artists: [artist], creator, role: 'composer' }).length);
    }
  }
});

test('the atlas navigation and Credits Lineage tab use the localized public names', () => {
  for (const [locale, title, lineage] of [
    ['zh', '音乐与创作谱系', '创作谱系'],
    ['ja', '音楽図譜と制作系譜', '制作系譜'],
    ['en', 'Music & Credits Atlas', 'Credits Lineage'],
  ]) {
    const feature = featuresFor(locale).find(({ id }) => id === 'music-atlas');
    assert.equal(feature.title, title);
    assert.equal(feature.href, `/${locale}/database/music/atlas/`);
    assert.equal(musicAtlasCopy(locale).radar, lineage);
  }
});

test('round-trips query state and discards unknown values, bad IDs, and prototype keys', () => {
  const { atlas } = fixture();
  const params = 'q=%E8%A7%80%E6%B8%AC%E8%80%85&artists=b,a,a&mode=or&creator=name:amane&role=lyricist&from=2024&to=2022&live=1&album=1&duet=1&release=collection&event=event-one&sort=live&view=radar';
  const state = parseAtlasQuery(params, atlas);
  assert.deepEqual(state, {
    q: '觀測者', artists: ['a', 'b'], mode: 'or', creator: 'name:amane', role: 'lyricist', from: 2022, to: 2024,
    live: true, album: true, duet: true, release: 'collection', event: 'event-one', sort: 'live', view: 'radar',
  });
  assert.deepEqual(parseAtlasQuery(serializeAtlasQuery(state, atlas), atlas), state);
  const malicious = 'artists=__proto__,a,missing,%3Cscript%3E&creator=constructor&role=%00&from=0x7e8&to=20299&sort=%3Cimg%3E&view=bad&live=true&release=unknown&event=constructor';
  assert.equal(serializeAtlasQuery(parseAtlasQuery(malicious, atlas), atlas), 'artists=a');
  assert.equal(parseAtlasQuery(`q=%00${'a'.repeat(500)}`, atlas).q.length, 119);
});

test('explore entry and contextual links open the corresponding atlas view', async () => {
  const { registry, atlas } = fixture();
  for (const locale of supportedLocales) {
    assert.equal(featuresFor(locale, 'explore').find(({ id }) => id === 'music-atlas').href, `/${locale}/database/music/atlas/`);
  }
  for (const [id, expected] of [['a', 'artists=a'], ['mimi', 'creator=mimi'], ['twilight', 'q=twilight'], ['collection', 'release=collection'], ['event-one', 'event=event-one']]) {
    const [link] = await musicAtlasEntryLinks(registry.resolveEntity(id).data, 'zh', registry);
    assert.equal(link.href, `/zh/database/music/atlas/?${expected}`);
    assert.ok(filterMusicAtlas(atlas, parseAtlasQuery(`?${expected}`, atlas)).length > 0);
  }
});
