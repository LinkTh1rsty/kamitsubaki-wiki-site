import { GALLERY_PUBLIC_ORIGIN } from './galleryConfig.mjs';
import { galleryPreviewAttributes } from './galleryPreviewImage.mjs';

export const PASSPORT_KEY = 'kamitsubaki-observer-passport-v1';
export const PASSPORT_BACKUP_LIMIT = 1024 * 1024;
export const PASSPORT_LIMITS = Object.freeze({
  nickname: 32, pronounsOrTag: 24, ageGroup: 20, region: 24, faction: 32,
  originStory: 72, hobbies: 40, favoriteProject: 40, aboutMe: 100, note: 100,
});
export const PASSPORT_SONG_LIMIT = 300;
export const PASSPORT_MAX_SONGS = 3;
export const PASSPORT_MAX_OSHI = 5;
export const PASSPORT_DEFAULT_ACCENT = '#dedede';
export const PASSPORT_HEADING = 'KAMITSUBAKI OBSERVER CARD';
export const PASSPORT_WATERMARK = 'kamitsubaki.wiki';
export const PASSPORT_GALLERY_API = 'https://api.kamitsubaki.wiki';
export const PASSPORT_PANEL_OPACITY_RANGE = Object.freeze({ min: 15, max: 95, default: 76 });
export const PASSPORT_DIM_RANGE = Object.freeze({ min: 0, max: 90, frontDefault: 38, backDefault: 72 });
export const PASSPORT_ZOOM_RANGE = Object.freeze({ min: 100, max: 180, default: 100 });

const artistTypes = new Set(['person', 'virtual-avatar', 'unit', 'software-voice']);
const hexColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
const themeColor = (value) => typeof value === 'string' && hexColor.test(value) ? value : null;

/**
 * @typedef {{ title: string, mediaType: string, entityIds: string[], sourceUrl?: string, author?: string, sourceTitle?: string }} PublicationMetadata
 * @typedef {{ id: string, sourceUrl: string, metadata: PublicationMetadata }} GalleryPublication
 * @typedef {{ id: string, image: string | null, name: string, labels?: Record<string, string> }} GalleryEntity
 */
/** @param {{ publications?: GalleryPublication[], galleryEntities?: GalleryEntity[] }} [sources] */
export function buildPassportCatalog(registry, locale, sources = {}) {
  const { publications = [], galleryEntities = [] } = sources;
  const catalog = { artists: [], releases: [], lives: [], songs: [], projects: [], backgrounds: [] };
  for (const { data, url } of registry.list(locale)) {
    const { id, entityType, presentation } = data;
    if (artistTypes.has(entityType)) {
      const theme = presentation?.theme;
      catalog.artists.push({
        id, name: data.name, romanized: data.romanizedName ?? '', entityType, url,
        accentColor: themeColor(theme?.accentColor) ?? PASSPORT_DEFAULT_ACCENT,
        mutedColor: themeColor(theme?.mutedColor), surfaceColor: themeColor(theme?.surfaceColor),
      });
    } else if (entityType === 'work-release') {
      catalog.releases.push({
        id, title: data.title, releaseType: data.releaseType, releaseDate: data.releaseDate ?? null,
        primaryArtist: data.primaryArtist ?? null, trackCount: data.tracks.length, url,
      });
    } else if (entityType === 'live-event') {
      const venue = data.venue;
      catalog.lives.push({
        id, title: data.title ?? data.name ?? id, eventType: data.eventType,
        date: data.dateRange?.start ?? null, headliners: data.headliners, url,
        venue: venue ? { name: venue.name, city: venue.city ?? null, isVirtual: venue.isVirtual ?? null } : null,
      });
    } else if (entityType === 'work-track') {
      catalog.songs.push({
        id, title: data.title, romanized: data.romanizedTitle ?? '',
        artistIds: (data.performers ?? []).map((performer) => performer.entity).filter(Boolean),
        releaseDate: data.releaseDate ?? null, url,
      });
    } else if (entityType === 'project') {
      catalog.projects.push({ id, title: data.title ?? data.name ?? id, url });
    }
  }
  catalog.artists.sort((a, b) => a.name.localeCompare(b.name, locale));
  catalog.releases.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || a.id.localeCompare(b.id));
  catalog.lives.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id));
  catalog.songs.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || a.id.localeCompare(b.id));
  catalog.projects.sort((a, b) => a.title.localeCompare(b.title, locale) || a.id.localeCompare(b.id));

  const releaseByCover = new Map(catalog.releases.map((release) => [release.url, release]));
  const coversPerSubject = new Map();
  const backgrounds = new Map();
  function add(item) {
    if (!item.src?.startsWith('/images/') || backgrounds.has(item.src)) return;
    const background = passportGalleryItem(item);
    if (background) backgrounds.set(background.src, background);
  }
  for (const { id, sourceUrl: src, metadata } of publications) {
    const { mediaType, entityIds, sourceUrl, title } = metadata;
    if (mediaType === 'cover') {
      if (!src.startsWith('/images/albums/')) continue;
      const subject = entityIds?.[0] ?? src.split('/')[3];
      const release = releaseByCover.get(sourceUrl?.replace(/^https?:\/\/[^/]+\/(zh|ja|en)\//, `/${locale}/`));
      const live = release?.releaseType === 'live-album' || /\blive\b|公演|ライブ/i.test(title);
      const key = `${subject}:${live ? 'live' : 'cover'}`;
      if ((coversPerSubject.get(key) ?? 0) >= (live ? 1 : 2)) continue;
      coversPerSubject.set(key, (coversPerSubject.get(key) ?? 0) + 1);
      add({ ...metadata, id, src, mediaType: live ? 'event' : 'cover' });
    } else if (['portrait', 'promo', 'live'].includes(mediaType)) {
      add({ ...metadata, id, src, mediaType: mediaType === 'live' ? 'event' : mediaType });
    }
  }
  for (const { id, image: src, name, labels } of galleryEntities) {
    add({ id: `entity-${id}`, src, title: labels?.[locale] ?? name, mediaType: 'portrait', entityIds: [id], sourceTitle: name });
  }
  const visualOrder = ['portrait', 'promo', 'event', 'cover'];
  catalog.backgrounds = [...backgrounds.values()].sort((a, b) =>
    visualOrder.indexOf(a.mediaType) - visualOrder.indexOf(b.mediaType) || a.title.localeCompare(b.title, locale));
  return catalog;
}

export const emptySideBackground = (side = 'front') => ({
  src: '', credit: '', dim: side === 'back' ? PASSPORT_DIM_RANGE.backDefault : PASSPORT_DIM_RANGE.frontDefault,
  zoom: PASSPORT_ZOOM_RANGE.default, focusX: 50, focusY: 25,
});
export const emptyPassport = () => ({
  version: 3, nickname: '', pronounsOrTag: '', ageGroup: '', region: '', faction: '',
  oshiIds: [], sinceDate: '', originStory: '', hobbies: '', favoriteProject: '',
  signatureSongs: [], aboutMe: '', note: '', themeStyle: 'obsidian',
  backgrounds: { front: emptySideBackground(), back: emptySideBackground('back') },
  panelOpacity: PASSPORT_PANEL_OPACITY_RANGE.default,
  checkedReleases: [], attendedLives: {},
});

const fields = Object.keys(emptyPassport());
const legacyFields = ['version', 'nickname', 'sinceDate', 'oshiIds', 'signatureSong', 'checkedReleases', 'attendedLives', 'themeStyle', 'note'];
const v2Fields = [...fields.filter((key) => key !== 'backgrounds' && key !== 'panelOpacity'), 'background'];
const backgroundFields = Object.keys(emptySideBackground());
const v2BackgroundFields = backgroundFields.filter((key) => key !== 'zoom');
const isRecord = (value) => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exactFields = (value, keys) => isRecord(value) && Reflect.ownKeys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
const reservedIds = new Set(['__proto__', 'prototype', 'constructor']);
const isId = (id) => typeof id === 'string' && id.length <= 160 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && !reservedIds.has(id);
const controlChars = /[\u0000-\u001f\u007f-\u009f]/u;
const safeText = (value, limit) => typeof value === 'string' && value.length <= limit && !controlChars.test(value);
const inRange = (number, min, max) => Number.isInteger(number) && number >= min && number <= max;
const rasterExtension = /\.(?:avif|gif|jpe?g|png|webp)$/i;
const galleryPath = '\\/(?:gallery\\/[\\w/-]+(?:\\.(?:png|jpe?g|webp|gif))?|community-activities\\/assets\\/[\\w/-]+\\.(?:png|jpe?g|webp|gif))';
const imagePath = new RegExp(`^${galleryPath}$`, 'i');
const thumbnailPath = new RegExp(`^/api/gallery/thumbnails/(?:192|480|960)${galleryPath}$`, 'i');

export function isPassportBackgroundSrc(src, api = PASSPORT_GALLERY_API) {
  if (src === '') return true;
  if (!safeText(src, 1024) || /[\\?#]/.test(src) || /placehold\.co/i.test(src)) return false;
  try {
    const decoded = decodeURIComponent(src);
    if (controlChars.test(decoded) || /[\\?#]/.test(decoded) || /%(?:25|2f)/i.test(src) ||
        decoded.split('/').some((part) => part === '.' || part === '..')) return false;
    if (src.startsWith('/images/')) return rasterExtension.test(decoded);
    const url = new URL(src, 'https://card.invalid');
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return false;
    return (src.startsWith(`${GALLERY_PUBLIC_ORIGIN}/`) && (imagePath.test(url.pathname) || rasterExtension.test(decoded))) ||
      (src.startsWith(`${api.replace(/\/$/, '')}/api/gallery/thumbnails/`) && thumbnailPath.test(url.pathname));
  } catch {
    return false;
  }
}

export function passportGalleryItem(item, api) {
  if (!item || typeof item.id !== 'string' || !item.src || !isPassportBackgroundSrc(item.src, api)) return null;
  const clean = (value, limit) => typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim().slice(0, limit) : '';
  const title = clean(item.title, 160) || clean(item.name, 160);
  const credit = clean(item.author, 200) || clean(item.sourceTitle, 200) || clean(item.setSourceTitle, 200);
  const entityIds = Array.isArray(item.entityIds) ? item.entityIds.filter(isId) : [];
  if (!entityIds.length && isId(item.character)) entityIds.push(item.character);
  return { id: item.id, src: item.src, title: title || credit || item.id, mediaType: clean(item.mediaType, 40), entityIds, credit };
}

export function passportBackgroundPreview(src, api = PASSPORT_GALLERY_API, size = 960) {
  if (!src || !isPassportBackgroundSrc(src, api)) return '';
  return galleryPreviewAttributes(src, { api, widths: [size] }).src;
}

export function isPassportDate(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}(?:-\d{2})?$/.test(value) || value.startsWith('0000')) return false;
  const date = value.length === 7 ? `${value}-01` : value;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function validateBackground(bg, api, legacy = false) {
  const { min, max } = PASSPORT_DIM_RANGE;
  if (!exactFields(bg, legacy ? v2BackgroundFields : backgroundFields) ||
      !isPassportBackgroundSrc(bg.src, api) || !safeText(bg.credit, 200) ||
      !inRange(bg.dim, legacy ? 20 : min, legacy ? 85 : max) ||
      !inRange(bg.focusX, 0, 100) || !inRange(bg.focusY, 0, 100) ||
      (!legacy && !inRange(bg.zoom, PASSPORT_ZOOM_RANGE.min, PASSPORT_ZOOM_RANGE.max))) {
    throw new Error('Invalid card background');
  }
  return { src: bg.src, credit: bg.credit, dim: bg.dim, zoom: legacy ? PASSPORT_ZOOM_RANGE.default : bg.zoom,
    focusX: bg.focusX, focusY: bg.focusY };
}

export function validatePassport(value, catalog, api = PASSPORT_GALLERY_API) {
  if (exactFields(value, legacyFields) && value.version === 1) {
    const { signatureSong, ...legacy } = value;
    if (!safeText(signatureSong, 60)) throw new Error('Invalid legacy signature song');
    value = {
      ...emptyPassport(), ...legacy, version: 3,
      signatureSongs: signatureSong.trim() ? [{ songId: null, title: signatureSong, artist: '' }] : [],
    };
  }
  if (exactFields(value, v2Fields) && value.version === 2) {
    const { background, ...v2 } = value;
    const front = validateBackground(background, api, true);
    const back = { ...front, dim: front.src ? front.dim : PASSPORT_DIM_RANGE.backDefault };
    value = { ...v2, version: 3, backgrounds: { front, back }, panelOpacity: PASSPORT_PANEL_OPACITY_RANGE.default };
  }
  if (!exactFields(value, fields) || value.version !== 3) {
    throw new Error('Invalid passport schema');
  }
  const result = emptyPassport();
  for (const [field, limit] of Object.entries(PASSPORT_LIMITS)) {
    const text = value[field];
    if (!safeText(text, limit)) {
      throw new Error(`Invalid passport ${field}`);
    }
    result[field] = text;
  }
  if (!isPassportDate(value.sinceDate) || !['obsidian', 'paper'].includes(value.themeStyle)) {
    throw new Error('Invalid passport date or theme');
  }
  result.sinceDate = value.sinceDate;
  result.themeStyle = value.themeStyle;

  const knownIds = (key) => catalog?.[key] && new Set(catalog[key].map(({ id }) => id));
  const validateIds = (ids, limit, known) => {
    if (!Array.isArray(ids) || ids.length > limit || new Set(ids).size !== ids.length ||
      [...ids].some((id) => !isId(id) || (known && !known.has(id)))) {
      throw new Error('Invalid passport IDs');
    }
    return [...ids];
  };
  result.oshiIds = validateIds(value.oshiIds, PASSPORT_MAX_OSHI, knownIds('artists'));
  result.checkedReleases = validateIds(value.checkedReleases, 2000, knownIds('releases'));
  if (!isRecord(value.attendedLives)) throw new Error('Invalid passport Live records');
  const liveIds = validateIds(Reflect.ownKeys(value.attendedLives), 2000, knownIds('lives'));
  for (const id of liveIds) {
    const mode = value.attendedLives[id];
    if (mode !== 'onsite' && mode !== 'online') throw new Error('Invalid passport Live attendance');
    result.attendedLives[id] = mode;
  }
  const songIds = new Set();
  const knownSongs = knownIds('songs');
  if (!Array.isArray(value.signatureSongs) || value.signatureSongs.length > PASSPORT_MAX_SONGS) {
    throw new Error('Invalid signature songs');
  }
  for (const song of value.signatureSongs) {
    if (!exactFields(song, ['songId', 'title', 'artist']) || !safeText(song.title, PASSPORT_SONG_LIMIT) ||
        !song.title.trim() || !safeText(song.artist, PASSPORT_SONG_LIMIT) ||
        (song.songId !== null && (!isId(song.songId) || songIds.has(song.songId) ||
          (knownSongs && !knownSongs.has(song.songId))))) throw new Error('Invalid signature song');
    if (song.songId !== null) songIds.add(song.songId);
    result.signatureSongs.push({ songId: song.songId, title: song.title, artist: song.artist });
  }
  if (!exactFields(value.backgrounds, ['front', 'back'])) throw new Error('Invalid card backgrounds');
  for (const side of ['front', 'back']) result.backgrounds[side] = validateBackground(value.backgrounds[side], api);
  if (!inRange(value.panelOpacity, PASSPORT_PANEL_OPACITY_RANGE.min, PASSPORT_PANEL_OPACITY_RANGE.max)) {
    throw new Error('Invalid card panel opacity');
  }
  result.panelOpacity = value.panelOpacity;
  return result;
}

export function importPassport(json, catalog, api) {
  if (typeof json !== 'string' || json.length > PASSPORT_BACKUP_LIMIT) throw new Error('Invalid passport backup');
  if (!catalog) throw new Error('Passport catalog required');
  // A catalog can retire records after the backup was created.
  return validatePassport(JSON.parse(json), undefined, api);
}

export function exportPassport(value, catalog, api) {
  return `${JSON.stringify(validatePassport(value, catalog, api), null, 2)}\n`;
}

function progress(checked, total) {
  return { checked, total, percent: total ? Math.round(checked / total * 100) : 0 };
}

export function passportStats(passport, catalog, library) {
  const checked = new Set(passport.checkedReleases);
  const artists = new Map(catalog.artists.map((artist) => [artist.id, artist]));
  const oshi = passport.oshiIds.map((id) => artists.get(id)).filter(Boolean).map((artist) => {
    const releases = catalog.releases.filter(({ primaryArtist }) => primaryArtist === artist.id);
    return { ...artist, progress: progress(releases.filter(({ id }) => checked.has(id)).length, releases.length) };
  });
  const badges = catalog.lives.filter(({ id }) => Object.hasOwn(passport.attendedLives, id))
    .map((live) => ({ ...live, mode: passport.attendedLives[live.id] }));
  const onsite = badges.filter(({ mode }) => mode === 'onsite').length;
  const online = badges.length - onsite;
  const checkedReleases = catalog.releases.filter(({ id }) => checked.has(id));
  const resonance = progress(oshi.reduce((total, artist) => total + artist.progress.checked, 0),
    oshi.reduce((total, artist) => total + artist.progress.total, 0));
  const favorites = library?.items.length ?? 0;
  const milestones = {
    firstRelease: checkedReleases.length >= 1,
    firstOnsite: onsite >= 1,
    firstOnline: online >= 1,
    completeOshi: oshi.some(({ progress: record }) => record.total > 0 && record.checked === record.total),
    tenLives: badges.length >= 10,
    collector: favorites >= 10,
  };
  const rank = checkedReleases.length >= 50 && badges.length >= 10 ? 4
    : checkedReleases.length >= 20 && badges.length >= 3 ? 3
    : checkedReleases.length >= 5 || badges.length > 0 ? 2 : 1;
  return {
    releases: progress(checkedReleases.length, catalog.releases.length), checkedReleases,
    lives: { ...progress(badges.length, catalog.lives.length), onsite, online, badges },
    oshi, resonance, favorites, milestones, rank,
  };
}

export function passportMonths(sinceDate, today = new Date()) {
  if (!sinceDate || !isPassportDate(sinceDate)) return null;
  const [year, month, day = 1] = sinceDate.split('-').map(Number);
  return Math.max(0, (today.getFullYear() - year) * 12 + today.getMonth() + 1 - month - Number(today.getDate() < day));
}

export function passportSince(sinceDate, copy, today) {
  if (!sinceDate) return '—';
  const months = passportMonths(sinceDate, today);
  return `${sinceDate} · ${months ? copy.months.replace('{n}', months) : copy.firstMonth}`;
}

export function formatPassportCard(passport, stats, copy, today) {
  const completion = ({ checked, total, percent }) => `${checked}/${total} (${percent}%)`;
  return [
    PASSPORT_HEADING,
    passport.nickname.trim() || copy.anonymous,
    ...['pronounsOrTag', 'ageGroup', 'region', 'faction', 'originStory', 'hobbies', 'favoriteProject', 'aboutMe']
      .map((key) => passport[key].trim() && `${copy[key]} · ${passport[key].trim()}`),
    passport.sinceDate && `${copy.since} · ${passportSince(passport.sinceDate, copy, today)}`,
    stats.oshi.length > 0 && `${copy.oshi} · ${stats.oshi.map((artist) => `${artist.name} ${completion(artist.progress)}`).join(' / ')}`,
    `${copy.releases} · ${completion(stats.releases)}`,
    ...stats.checkedReleases.map(({ title, releaseDate }) => `• ${title}${releaseDate ? ` (${releaseDate})` : ''}`),
    `${copy.lives} · ${copy.onsite} ${stats.lives.onsite} / ${copy.online} ${stats.lives.online}`,
    ...stats.lives.badges.map(({ title, date, mode }) => `• ${title}${date ? ` (${date})` : ''} · ${copy[mode]}`),
    `${copy.favorites} · ${stats.favorites}`,
    passport.signatureSongs.length && `${copy.signature} · ${passport.signatureSongs.map(signatureSongLabel).join(' / ')}`,
    passport.note.trim() && `${copy.note} · ${passport.note.trim()}`,
    PASSPORT_WATERMARK,
  ].filter(Boolean).join('\n');
}

export const signatureSongLabel = ({ title, artist }) => artist ? `${title} — ${artist}` : title;
