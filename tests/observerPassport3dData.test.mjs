import assert from 'node:assert/strict';
import test from 'node:test';
import { generateQrMatrix } from '../src/lib/qrMatrix.mjs';
import { emptyPassport, validatePassport } from '../src/lib/observerPassport.mjs';
import {
  ACCOUNT_MAX_PER_SURFACE,
  ACCOUNT_MAX_TOTAL_STICKERS,
  ACCOUNT_ONLY_COVER_COLORS,
  ACCOUNT_ONLY_FOIL_STYLES,
  COVER_STICKER_KEYS,
  GUEST_MAX_PER_SURFACE,
  GUEST_MAX_TOTAL_STICKERS,
  buildDemoDraft,
  buildMrzLines,
  buildPassportMediaMap,
  canPlaceStickerOnSurface,
  composePassportModel,
  defaultDesignConfig,
  getStickerQuota,
  isSafeOfficialImageUrl,
  lookupCyberEventStampByCode,
  normalizeDesignConfig,
  resolveCoverPalette,
  resolveFoilPalette,
  resolvePassportMediaEntry,
} from '../src/lib/observerPassport3dData.mjs';
import {
  decodePassportShareToken,
  encodePassportShareToken,
  extractShareTokenFromHash,
} from '../src/lib/observerPassport3dShare.mjs';
import { crc32, createZipBytes } from '../src/lib/simpleZip.mjs';

test('buildMrzLines produces 2 exact 44-char ICAO-style MRZ rows', () => {
  const [l1, l2] = buildMrzLines({
    handle: 'link_kaf',
    displayName: '林克',
    observerUid: '181018',
    sinceYear: 2021,
  });
  assert.equal(l1.length, 44);
  assert.equal(l2.length, 44);
  assert.ok(l1.startsWith('P<KMTBLINK<KAF'));
  assert.ok(l2.startsWith('181018<<<6KMB21'));
});

test('normalizeDesignConfig validates presets, stamps, and rejects unsafe avatar URLs', () => {
  const cfg = normalizeDesignConfig({
    coverColor: 'crimson',
    foilStyle: 'gold',
    deskTheme: 'wood',
    portraitStyle: 'mono',
    coverMotto: 'MY CAMELIA JOURNEY',
    selectedStamps: ['kaf', 'vwp', 'invalid-key', 'kaf'],
    customAvatarDataUrl: 'javascript:alert(1)',
  });
  assert.equal(cfg.coverColor, 'crimson');
  assert.equal(cfg.foilStyle, 'gold');
  assert.equal(cfg.deskTheme, 'wood');
  assert.equal(cfg.portraitStyle, 'mono');
  assert.deepEqual(cfg.selectedStamps, ['kaf', 'vwp']);
  assert.equal(cfg.customAvatarDataUrl, '');

  const oshiCover = resolveCoverPalette('oshi', '#e85d75');
  assert.match(oshiCover.top, /^#[\da-f]{6}$/);
  const oshiFoil = resolveFoilPalette('oshi', '#e85d75');
  assert.equal(oshiFoil.dot.length, 4);
});

test('composePassportModel builds evergreen 6-state customizable passport and merges local edits', () => {
  const catalog = {
    artists: [
      { id: 'kaf', name: '花譜', accentColor: '#e85d75', url: '/zh/database/people/kaf/' },
      { id: 'rim', name: '理芽', accentColor: '#4c82d8', url: '/zh/database/people/rim/' },
    ],
    songs: [{ id: 's1', title: '心臓と絡繰', artistIds: ['kaf'], url: '/zh/database/songs/s1/' }],
    releases: [{ id: 'r1', title: '観測α', releaseType: 'album', primaryArtist: 'kaf', url: '/zh/database/releases/r1/' }],
    lives: [{ id: 'l1', title: '不可解参(狂)', date: '2022-08-24', venue: { name: '日本武道館', city: '東京' } }],
    projects: [{ id: 'p1', title: '神椿市建設中' }],
    backgrounds: [{ id: 'b1', src: '/images/artists/kaf.jpg', mediaType: 'portrait', entityIds: ['kaf'] }],
  };

  // 1. Sample Demo mode when empty
  const demo = composePassportModel({ catalog, locale: 'zh' });
  assert.equal(demo.sourceMode, 'demo');
  assert.deepEqual(
    demo.spreads.map((s) => s.id),
    ['cover', 'identity', 'oshi', 'tracks', 'releases', 'lives', 'stamps', 'manifesto', 'back'],
  );

  // 2. Local custom edits override demo seamlessly
  const custom = composePassportModel({
    localCard: {
      nickname: '星海观测者',
      sinceDate: '2020-05',
      region: '上海',
      faction: '花譜亲卫队',
      oshiIds: ['rim', 'kaf'],
      signatureSongs: [{ songId: 's1', title: '心臓と絡繰', artist: '花譜' }],
      checkedReleases: ['r1'],
      attendedLives: { l1: 'onsite' },
      originStory: '从第一张专辑开始一直听到现在。',
    },
    designConfig: {
      ...defaultDesignConfig(),
      coverColor: 'forest',
      foilStyle: 'gold',
      selectedStamps: ['rim', 'live', 'collector'],
    },
    catalog,
    locale: 'zh',
  });
  assert.equal(custom.sourceMode, 'local');
  assert.equal(custom.identity.displayName, '星海观测者');
  assert.equal(custom.primaryOshi.id, 'rim');
  assert.equal(custom.identity.accentColor, '#4c82d8');
  assert.equal(custom.design.coverColor, 'forest');
  assert.equal(custom.design.foilStyle, 'gold');
  assert.equal(custom.liveSplit.onsite, 1);
  assert.deepEqual(custom.design.selectedStamps, ['rim', 'live', 'collector']);
});

test('createZipBytes generates valid ZIP headers and CRC-32', () => {
  const payload = new TextEncoder().encode('KAMITSUBAKI-PASSPORT');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const zip = createZipBytes([
    { name: 'page-00.png', data: payload },
    { name: 'page-01.png', data: payload },
  ]);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 12, true), 2);
});

test('demo draft merges cleanly into strict classic v3 observer passport schema', () => {
  const catalog = {
    artists: [{ id: 'kaf', name: '花譜', accentColor: '#e85d75' }],
    songs: [{ id: 'track-1', title: '糸', artistIds: ['kaf'] }],
    releases: [{ id: 'rel-1', title: '観測α', releaseType: 'album', primaryArtist: 'kaf' }],
    lives: [{ id: 'live-1', title: '不可解', date: '2019-08-01', venue: { name: 'LIQUIDROOM' } }],
    projects: [{ id: 'proj-1', title: '神椿市建設中' }],
    backgrounds: [],
  };
  const demo = buildDemoDraft(catalog, 'zh');
  const candidate = {
    ...emptyPassport(),
    nickname: demo.nickname,
    sinceDate: demo.sinceDate,
    region: demo.region,
    faction: demo.faction,
    oshiIds: demo.oshiIds,
    signatureSongs: demo.signatureSongs,
    checkedReleases: demo.checkedReleases,
    attendedLives: demo.attendedLives,
    favoriteProject: demo.favoriteProject,
    originStory: demo.originStory,
    note: demo.note,
  };
  const validated = validatePassport(candidate, catalog);
  assert.equal(validated.version, 3);
  assert.deepEqual(validated.oshiIds, ['kaf']);
  assert.equal(validated.attendedLives['live-1'], 'onsite');
});

test('share snapshot encoder/decoder round-trips custom passport safely and strips local avatar data', async () => {
  const card = {
    nickname: '星海观测者',
    sinceDate: '2020-08',
    region: '上海',
    faction: '花譜亲卫队',
    favoriteProject: '神椿市建設中',
    originStory: '深夜听到旋律入坑。',
    note: '深夜听到旋律入坑，观测继续。',
    oshiIds: ['kaf', 'rim'],
    signatureSongs: [{ songId: 'track-1', title: '糸', artist: '花譜' }],
    checkedReleases: ['rel-1', 'rel-2'],
    attendedLives: { 'live-1': 'onsite', 'live-2': 'online' },
  };
  const design = {
    ...defaultDesignConfig(),
    coverColor: 'crimson',
    foilStyle: 'gold',
    deskTheme: 'wood',
    portraitStyle: 'color',
    coverEmblem: 'star',
    cornerHardware: 'brass',
    elasticBand: 'black',
    bookmarkRibbon: 'gold',
    paperStyle: 'grid',
    polaroidFrame: 'washi',
    washiStyle: 'stars',
    stampInk: 'vermilion',
    placedStickers: [
      { id: 's1', surface: 'cover', kind: 'art', key: 'kaf-bloom', x: 0.22, y: 0.31, scale: 1.15, rot: -12, flipX: false },
      { id: 's2', surface: 'cover', kind: 'image', src: '/images/artists/kaf.jpg', label: '花譜', frame: 'badge', x: 0.76, y: 0.34, scale: 1.05, rot: 9, flipX: false },
      { id: 's3', surface: 'identity:R', kind: 'image', src: '/images/albums/anmc/『ムーンレスムーン』BGM-Soundtrack-1781196523.jpg', label: 'ムーンレスムーン', frame: 'vinyl', x: 0.52, y: 0.78, scale: 0.9, rot: -6, flipX: true },
      // Unsafe external URL & path traversal should be stripped cleanly
      { id: 's4', surface: 'cover', kind: 'image', src: 'https://evil.example/a.png', label: 'bad', frame: 'badge', x: 0.5, y: 0.5, scale: 1, rot: 0, flipX: false },
      { id: 's5', surface: 'cover', kind: 'image', src: '/images/../secret.png', label: 'bad2', frame: 'badge', x: 0.5, y: 0.5, scale: 1, rot: 0, flipX: false },
    ],
    coverMotto: 'KAMITSUBAKI FOREVER',
    customUid: '202008',
    helloName: 'LINK',
    selectedStamps: ['kaf', 'vwp', 'live', 'creator'],
    customAvatarDataUrl: 'data:image/png;base64,AAAA',
  };

  const token = await encodePassportShareToken({ card, design });
  assert.ok(token.startsWith('z.') || token.startsWith('u.'));
  assert.ok(token.length < 900, `expected compact share token, got length ${token.length}`);

  assert.equal(extractShareTokenFromHash(`#s=${token}`), token);

  const decoded = await decodePassportShareToken(token);
  assert.ok(decoded);
  assert.equal(decoded.card.nickname, '星海观测者');
  assert.equal(decoded.card.sinceDate, '2020-08');
  assert.deepEqual(decoded.card.oshiIds, ['kaf', 'rim']);
  assert.deepEqual(decoded.card.attendedLives, { 'live-1': 'onsite', 'live-2': 'online' });
  assert.equal(decoded.design.coverColor, 'crimson');
  assert.equal(decoded.design.foilStyle, 'gold');
  assert.equal(decoded.design.deskTheme, 'wood');
  assert.equal(decoded.design.coverEmblem, 'star');
  assert.equal(decoded.design.cornerHardware, 'brass');
  assert.equal(decoded.design.elasticBand, 'black');
  assert.equal(decoded.design.bookmarkRibbon, 'gold');
  assert.equal(decoded.design.paperStyle, 'grid');
  assert.equal(decoded.design.polaroidFrame, 'washi');
  assert.equal(decoded.design.washiStyle, 'stars');
  assert.equal(decoded.design.stampInk, 'vermilion');
  assert.equal(decoded.design.placedStickers.length, 3);
  assert.equal(decoded.design.placedStickers[0].key, 'kaf-bloom');
  assert.equal(decoded.design.placedStickers[1].src, '/images/artists/kaf.jpg');
  assert.equal(decoded.design.placedStickers[1].frame, 'badge');
  assert.equal(decoded.design.placedStickers[2].surface, 'identity:R');
  assert.equal(decoded.design.placedStickers[2].frame, 'vinyl');
  assert.equal(decoded.design.placedStickers[2].flipX, true);
  assert.equal(decoded.design.customAvatarDataUrl, '');
  assert.deepEqual(decoded.design.selectedStamps, ['kaf', 'vwp', 'live', 'creator']);

  // Malformed or malicious tokens safely return null
  assert.equal(await decodePassportShareToken('invalid-token!!!'), null);
  assert.equal(await decodePassportShareToken('z.not-valid-deflate'), null);
});

test('sticker catalog has 40 original stickers, dual-tier quotas enforce limits, and account avatar sync works', () => {
  assert.equal(COVER_STICKER_KEYS.length, 40);
  assert.deepEqual(ACCOUNT_ONLY_COVER_COLORS, ['velvet', 'aurora']);
  assert.deepEqual(ACCOUNT_ONLY_FOIL_STYLES, ['holo']);

  const guestQ = getStickerQuota(false);
  assert.equal(guestQ.maxTotal, GUEST_MAX_TOTAL_STICKERS);
  assert.equal(guestQ.maxPerSurface, GUEST_MAX_PER_SURFACE);

  const accQ = getStickerQuota(true);
  assert.equal(accQ.maxTotal, ACCOUNT_MAX_TOTAL_STICKERS);
  assert.equal(accQ.maxTotal, 100);
  assert.equal(accQ.maxPerSurface, ACCOUNT_MAX_PER_SURFACE);
  assert.equal(accQ.maxPerSurface, 24);

  // Per-surface cap blocks the 9th sticker for guest on the same surface
  const eightOnCover = Array.from({ length: 8 }, (_, i) => ({
    id: `g_${i}`,
    surface: 'cover',
    kind: 'art',
    key: COVER_STICKER_KEYS[i],
  }));
  const guestSurfaceCheck = canPlaceStickerOnSurface(eightOnCover, 'cover', false);
  assert.equal(guestSurfaceCheck.ok, false);
  assert.equal(guestSurfaceCheck.reason, 'surface');

  // Same 8 stickers still allowed for signed-in account (up to 24 per surface, 100 total)
  assert.equal(canPlaceStickerOnSurface(eightOnCover, 'cover', true).ok, true);

  // Moving an existing sticker onto a non-full surface succeeds when ignoring its own id
  assert.equal(canPlaceStickerOnSurface(eightOnCover, 'identity:R', false, { ignoreId: 'g_0' }).ok, true);

  // normalizeDesignConfig caps per-surface stickers at 24 and maps legacy archive:L -> releases:L
  const thirtyOnCover = Array.from({ length: 30 }, (_, i) => ({
    id: `ov_${i}`,
    surface: 'cover',
    kind: 'art',
    key: COVER_STICKER_KEYS[i % COVER_STICKER_KEYS.length],
    x: 0.5,
    y: 0.5,
    scale: 1,
    rot: 0,
  }));
  const normalized = normalizeDesignConfig({
    placedStickers: [
      ...thirtyOnCover,
      { id: 'leg_1', surface: 'archive:L', kind: 'art', key: 'kaf-bloom', x: 0.4, y: 0.5, scale: 1, rot: 0 },
    ],
    coverColor: 'velvet',
    foilStyle: 'holo',
  });
  assert.equal(normalized.placedStickers.filter((s) => s.surface === 'cover').length, 24);
  assert.equal(normalized.placedStickers.find((s) => s.id === 'leg_1')?.surface, 'releases:L');
  assert.equal(normalized.coverColor, 'velvet');
  assert.equal(normalized.foilStyle, 'holo');

  // Account avatar auto-syncs when no local custom override is set
  const synced = composePassportModel({
    accountProfile: {
      observerUid: '181018',
      displayName: '星海观测者',
      avatarUrl: 'https://images.kamitsubaki.wiki/avatars/demo.webp',
      observerProfile: {},
    },
    catalog: { artists: [], songs: [], releases: [], lives: [], projects: [], backgrounds: [] },
    locale: 'zh',
  });
  assert.equal(synced.identity.avatarUrl, 'https://images.kamitsubaki.wiki/avatars/demo.webp');
  assert.equal(synced.identity.accountAvatarUrl, 'https://images.kamitsubaki.wiki/avatars/demo.webp');
  assert.equal(synced.identity.avatarSource, 'account');
});

test('collage themes, custom background, cyber event stamp redemption, and custom unlisted lives work safely', () => {
  const tsubaki = lookupCyberEventStampByCode('tsubakio2026');
  assert.ok(tsubaki);
  assert.equal(tsubaki.id, 'tsubaki-only-2026');

  const cfg = normalizeDesignConfig({
    collageStyle: 'y2k',
    pageBgImage: '/images/artists/kaf.jpg',
    pageBgOpacity: 30,
    collageAccent: '#3649e0',
    eventStamps: [
      { id: 'tsubaki-only-2026', title: '椿O · 观测者集结', shape: 'octagon', color: '#d93854', date: '2026-10-18' },
    ],
    customLives: [
      { id: 'cl1', title: '椿O 线下专场', date: '2026-10-18', venue: '上海', mode: 'onsite' },
    ],
  });
  assert.equal(cfg.collageStyle, 'y2k');
  assert.equal(cfg.pageBgImage, '/images/artists/kaf.jpg');
  assert.equal(cfg.pageBgOpacity, 30);
  assert.equal(cfg.collageAccent, '#3649e0');
  assert.equal(cfg.eventStamps.length, 1);
  assert.equal(cfg.customLives.length, 1);

  const unsafeBg = normalizeDesignConfig({ pageBgImage: 'https://evil.example/x.png' });
  assert.equal(unsafeBg.pageBgImage, '');

  const model = composePassportModel({
    designConfig: cfg,
    catalog: {
      artists: [{ id: 'kaf', name: '花譜', accentColor: '#e85d75' }],
      songs: [],
      releases: [{ id: 'r1', title: '観測α', releaseType: 'album', primaryArtist: 'kaf', cover: '/images/albums/kaf/kansoku.jpg' }],
      lives: [],
      projects: [],
      backgrounds: [],
    },
    localCard: { checkedReleases: ['r1'], oshiIds: ['kaf'] },
    locale: 'zh',
  });
  assert.equal(model.identity.accentColor, '#3649e0');
  assert.equal(model.releases[0].cover, '/images/albums/kaf/kansoku.jpg');
  assert.equal(model.eventStamps.length, 1);
  assert.equal(model.lives.length, 1);
  assert.equal(model.lives[0].isCustom, true);
  assert.equal(model.liveSplit.onsite, 1);
});

test('artist portraits, track covers, and release covers map strictly 1:1 and remain stable across reordering', () => {
  const catalog = {
    artists: [
      { id: 'rim', name: '理芽', romanized: 'RIM', accentColor: '#e92832' },
      { id: 'rime', name: '裏命', romanized: 'RIME', accentColor: '#e92832' },
      { id: 'kaf', name: '花譜', romanized: 'KAF', accentColor: '#e85d75' },
      { id: 'koko', name: '幸祜', romanized: 'KOKO', accentColor: '#4a6fe3' },
      { id: 'vwp', name: 'V.W.P', romanized: 'V.W.P', accentColor: '#7c3aed' },
    ],
    songs: [
      { id: 'vwp-song-track-1851346374', title: '閃光だった', artistIds: ['vwp', 'kaf', 'rim', 'koko'] },
      { id: 'koko-song-track-1711175742', title: 'ゲンフウケイ', artistIds: ['koko'] },
      { id: 'kaf-originals-track-1688351157', title: '不可解', artistIds: ['kaf'] },
      { id: 'unlisted-song', title: '无封面测试曲', artistIds: ['kaf'] },
    ],
    releases: [
      { id: 'koko-album-prayer', title: 'prayer', releaseType: 'album', releaseDate: '2022-02-26', primaryArtist: 'koko' },
      { id: 'missing-cover-album', title: '无封面专辑', releaseType: 'album', releaseDate: '2024-01-01', primaryArtist: 'koko' },
    ],
    lives: [],
    projects: [],
    // Deliberately include RIME portrait listing ["rime", "rim"] AFTER RIM, and V.W.P cover listing all members
    backgrounds: [
      { id: 'asset-rim', mediaType: 'portrait', title: '理芽', entityIds: ['rim', 'vwp', 'palow'], src: '/images/artists/rim.png' },
      { id: 'asset-rime', mediaType: 'portrait', title: '裏命', entityIds: ['rime', 'rim'], src: '/images/artists/rime.jpg' },
      { id: 'asset-vwp-cover', mediaType: 'cover', title: '繁殖', entityIds: ['vwp', 'koko', 'kaf', 'rim'], src: '/images/albums/vwp/proliferation.jpg' },
    ],
  };

  // Even without mediaMap, RIM must never be overwritten by RIME's related entityIds, and covers must not mismatch!
  const noMapModel = composePassportModel({
    catalog,
    localCard: {
      oshiIds: ['rim', 'rime'],
      signatureSongs: [
        { songId: 'vwp-song-track-1851346374', title: '閃光だった', artist: 'V.W.P' },
        { songId: 'koko-song-track-1711175742', title: 'ゲンフウケイ', artist: '幸祜' },
      ],
      checkedReleases: ['koko-album-prayer'],
    },
    locale: 'zh',
  });
  assert.equal(noMapModel.oshiList[0].image, '/images/artists/rim.png');
  assert.equal(noMapModel.oshiList[1].image, '/images/artists/rime.jpg');
  assert.equal(noMapModel.signatureSongs[0].cover, null);
  assert.equal(noMapModel.releases[0].cover, null);

  // Build deduplicated exact mediaMap from mock registry
  const fakeRegistry = {
    list: () => [
      { data: { id: 'rim', entityType: 'virtual-avatar', presentation: { image: '/images/artists/rim.png' } } },
      { data: { id: 'rime', entityType: 'software-voice', presentation: { image: '/images/artists/rime.jpg' } } },
      {
        data: {
          id: 'koko',
          entityType: 'virtual-avatar',
          presentation: {
            image: 'https://images.kamitsubaki.wiki/gallery/entry-assets/9c52a52ef3c08fc876c82af599a87d2edfa040a6686a4ce0d25f385f082a4108.jpg',
          },
        },
      },
      { data: { id: 'guiano', entityType: 'person', presentation: { image: 'https://placehold.co/1200x800' } } },
      {
        data: {
          id: 'koko-album-prayer',
          entityType: 'work-release',
          presentation: { image: '/images/albums/koko/prayer.jpg' },
          tracks: [{ songId: 'koko-song-track-1711175742' }],
        },
      },
      {
        data: {
          id: 'vwp-song-track-1851346374',
          entityType: 'work-track',
          presentation: { image: '/images/albums/vwp/virtual-city-record.jpg' },
        },
      },
      {
        data: {
          id: 'koko-song-track-1711175742',
          entityType: 'work-track',
          presentation: { image: '/images/songs/koko/single-1711175741.jpg' },
        },
      },
      {
        data: {
          id: 'kaf-originals-track-1688351157',
          entityType: 'work-track',
          presentation: { image: '/images/albums/kaf/kansoku.jpg' },
        },
      },
    ],
  };

  const mediaMap = buildPassportMediaMap(fakeRegistry);
  assert.equal(resolvePassportMediaEntry(mediaMap, 'artists', 'guiano'), null);
  assert.equal(resolvePassportMediaEntry(mediaMap, 'artists', 'rim'), '/images/artists/rim.png');
  assert.equal(resolvePassportMediaEntry(mediaMap, 'artists', 'rime'), '/images/artists/rime.jpg');
  assert.equal(resolvePassportMediaEntry(mediaMap, 'releases', 'koko-album-prayer'), '/images/albums/koko/prayer.jpg');

  const songsOrderA = [
    { songId: 'vwp-song-track-1851346374', title: '閃光だった', artist: 'V.W.P' },
    { songId: 'koko-song-track-1711175742', title: 'ゲンフウケイ', artist: '幸祜' },
    { songId: 'kaf-originals-track-1688351157', title: '不可解', artist: '花譜' },
  ];
  const songsOrderB = [songsOrderA[2], songsOrderA[0], songsOrderA[1]];

  const modelA = composePassportModel({
    catalog,
    mediaMap,
    localCard: {
      oshiIds: ['rim', 'rime', 'koko'],
      signatureSongs: songsOrderA,
      checkedReleases: ['koko-album-prayer', 'missing-cover-album'],
    },
    locale: 'zh',
  });
  const modelB = composePassportModel({
    catalog,
    mediaMap,
    localCard: {
      oshiIds: ['rim', 'rime', 'koko'],
      signatureSongs: songsOrderB,
      checkedReleases: ['koko-album-prayer', 'missing-cover-album'],
    },
    locale: 'zh',
  });

  // Exact 1:1 portraits
  assert.equal(modelA.oshiList[0].image, '/images/artists/rim.png');
  assert.equal(modelA.oshiList[1].image, '/images/artists/rime.jpg');
  assert.match(modelA.oshiList[2].image, /^https:\/\/images\.kamitsubaki\.wiki\//);

  // Exact 1:1 release cover, and null when release genuinely has no artwork (never V.W.P fallback!)
  assert.equal(modelA.releases[0].cover, '/images/albums/koko/prayer.jpg');
  assert.equal(modelA.releases[1].cover, null);

  // Exact 1:1 song covers, invariant under reordering
  assert.deepEqual(
    modelA.signatureSongs.map((s) => [s.songId, s.cover]),
    [
      ['vwp-song-track-1851346374', '/images/albums/vwp/virtual-city-record.jpg'],
      ['koko-song-track-1711175742', '/images/songs/koko/single-1711175741.jpg'],
      ['kaf-originals-track-1688351157', '/images/albums/kaf/kansoku.jpg'],
    ],
  );
  assert.deepEqual(
    modelB.signatureSongs.map((s) => [s.songId, s.cover]),
    [
      ['kaf-originals-track-1688351157', '/images/albums/kaf/kansoku.jpg'],
      ['vwp-song-track-1851346374', '/images/albums/vwp/virtual-city-record.jpg'],
      ['koko-song-track-1711175742', '/images/songs/koko/single-1711175741.jpg'],
    ],
  );
});

test('security: rejects all unmoderated data:image uploads while allowing audited site & gallery visuals and account-only avatar sync', async () => {
  const fakeDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const auditedGalleryUrl = 'https://images.kamitsubaki.wiki/gallery/entry-assets/9c52a52ef3c08fc876c82af599a87d2edfa040a6686a4ce0d25f385f082a4108.jpg';

  assert.equal(isSafeOfficialImageUrl(fakeDataUrl), false);
  assert.equal(isSafeOfficialImageUrl('https://evil.example/a.png'), false);
  assert.equal(isSafeOfficialImageUrl('https://placehold.co/1200x800/a.png'), false);
  assert.equal(isSafeOfficialImageUrl('/images/artists/rim.png'), true);
  assert.equal(isSafeOfficialImageUrl(auditedGalleryUrl), true);

  const normalized = normalizeDesignConfig({
    customAvatarDataUrl: fakeDataUrl,
    pageBgImage: fakeDataUrl,
    avatarPresetSrc: '/images/artists/rim.png',
    placedStickers: [
      { id: 'bad1', surface: 'cover', kind: 'image', src: fakeDataUrl, x: 0.5, y: 0.5, scale: 1, rot: 0 },
      { id: 'ok1', surface: 'cover', kind: 'image', src: auditedGalleryUrl, x: 0.4, y: 0.5, scale: 1, rot: 0 },
    ],
  });
  assert.equal(normalized.customAvatarDataUrl, '');
  assert.equal(normalized.pageBgImage, '');
  assert.equal('avatarPresetSrc' in normalized, false);
  assert.equal(normalized.placedStickers.length, 1);
  assert.equal(normalized.placedStickers[0].src, auditedGalleryUrl);

  const officialDesign = normalizeDesignConfig({
    pageBgImage: auditedGalleryUrl,
    pageBgOpacity: 24,
    collageAccent: '#3649e0',
  });
  assert.equal(officialDesign.pageBgImage, auditedGalleryUrl);
  assert.equal(officialDesign.pageBgOpacity, 24);

  // Guest avatar defaults to null (default emblem); signed-in avatar strictly syncs from accountProfile
  const guestModel = composePassportModel({
    designConfig: officialDesign,
    catalog: { artists: [], songs: [], releases: [], lives: [], projects: [], backgrounds: [] },
    locale: 'zh',
  });
  assert.equal(guestModel.identity.avatarUrl, null);
  assert.equal(guestModel.identity.avatarSource, 'none');

  const signedModel = composePassportModel({
    accountProfile: {
      observerUid: '181018',
      displayName: '星海观测者',
      avatarUrl: 'https://images.kamitsubaki.wiki/avatars/demo.webp',
      observerProfile: {},
    },
    designConfig: officialDesign,
    catalog: { artists: [], songs: [], releases: [], lives: [], projects: [], backgrounds: [] },
    locale: 'zh',
  });
  assert.equal(signedModel.identity.avatarUrl, 'https://images.kamitsubaki.wiki/avatars/demo.webp');
  assert.equal(signedModel.identity.avatarSource, 'account');

  const token = await encodePassportShareToken({ card: emptyPassport(), design: officialDesign });
  const unpacked = await decodePassportShareToken(token);
  assert.equal(unpacked.design.pageBgImage, auditedGalleryUrl);
  assert.equal(unpacked.design.pageBgOpacity, 24);
  assert.equal(unpacked.design.collageAccent, '#3649e0');
});

test('pure ESM QR matrix matches ISO/IEC 18004 qrcode reference bit-for-bit across passport share URLs', async () => {
  const { default: QRCode } = await import('qrcode');
  for (const url of [
    'https://kamitsubaki.wiki/zh/passport/',
    'https://kamitsubaki.wiki/passport/link_local',
    'https://kamitsubaki.wiki/passport/191018',
  ]) {
    const ours = generateQrMatrix(url);
    let exactMatch = false;
    for (let m = 0; m < 8; m++) {
      const ref = QRCode.create([{ data: url, mode: 'byte' }], { errorCorrectionLevel: 'M', maskPattern: m });
      if (ref.modules.size !== ours.size) continue;
      let diff = 0;
      for (let i = 0; i < ours.modules.length; i++) {
        if ((ref.modules.data[i] ? 1 : 0) !== ours.modules[i]) diff++;
      }
      if (diff === 0) {
        exactMatch = true;
        break;
      }
    }
    assert.equal(exactMatch, true, `QR matrix must match ISO/IEC 18004 bit-for-bit for ${url}`);
  }
});
