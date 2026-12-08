export const PASSPORT_KEY = 'kamitsubaki-observer-passport-v1';
export const PASSPORT_BACKUP_LIMIT = 256 * 1024;
export const PASSPORT_LIMITS = Object.freeze({ nickname: 32, signatureSong: 60, note: 80 });
export const PASSPORT_MAX_OSHI = 5;
export const PASSPORT_DEFAULT_ACCENT = '#dedede';
export const PASSPORT_HEADING = 'OBSERVER PASSPORT // KAMITSUBAKI WIKI';
export const PASSPORT_WATERMARK = 'kamitsubaki.wiki';

const artistTypes = new Set(['person', 'virtual-avatar', 'unit', 'software-voice']);
const hexColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
const themeColor = (value) => typeof value === 'string' && hexColor.test(value) ? value : null;

export function buildPassportCatalog(registry, locale) {
  const catalog = { artists: [], releases: [], lives: [] };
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
    }
  }
  catalog.artists.sort((a, b) => a.name.localeCompare(b.name, locale));
  catalog.releases.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || a.id.localeCompare(b.id));
  catalog.lives.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id));
  return catalog;
}

export const emptyPassport = () => ({
  version: 1, nickname: '', sinceDate: '', oshiIds: [], signatureSong: '',
  checkedReleases: [], attendedLives: {}, themeStyle: 'obsidian', note: '',
});

const fields = Object.keys(emptyPassport());
const isRecord = (value) => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const reservedIds = new Set(['__proto__', 'prototype', 'constructor']);
const isId = (id) => typeof id === 'string' && id.length <= 160 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && !reservedIds.has(id);

export function isPassportDate(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}(?:-\d{2})?$/.test(value) || value.startsWith('0000')) return false;
  const date = value.length === 7 ? `${value}-01` : value;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function validatePassport(value, catalog) {
  if (!isRecord(value) || Reflect.ownKeys(value).length !== fields.length ||
      !fields.every((field) => Object.hasOwn(value, field)) || value.version !== 1) {
    throw new Error('Invalid passport schema');
  }
  const result = emptyPassport();
  for (const [field, limit] of Object.entries(PASSPORT_LIMITS)) {
    const text = value[field];
    if (typeof text !== 'string' || text.length > limit || /[\u0000-\u001f\u007f-\u009f]/u.test(text)) {
      throw new Error(`Invalid passport ${field}`);
    }
    result[field] = text;
  }
  if (!isPassportDate(value.sinceDate) || !['obsidian', 'paper'].includes(value.themeStyle)) {
    throw new Error('Invalid passport date or theme');
  }
  result.sinceDate = value.sinceDate;
  result.themeStyle = value.themeStyle;

  const knownIds = (key) => catalog && new Set(catalog[key].map(({ id }) => id));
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
  return result;
}

export function importPassport(json, catalog) {
  if (typeof json !== 'string' || json.length > PASSPORT_BACKUP_LIMIT) throw new Error('Invalid passport backup');
  if (!catalog) throw new Error('Passport catalog required');
  // A catalog can retire records after the backup was created.
  return validatePassport(JSON.parse(json));
}

export function exportPassport(value, catalog) {
  return `${JSON.stringify(validatePassport(value, catalog), null, 2)}\n`;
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
  return {
    releases: progress(catalog.releases.filter(({ id }) => checked.has(id)).length, catalog.releases.length),
    lives: { ...progress(badges.length, catalog.lives.length), onsite, online: badges.length - onsite, badges },
    oshi, favorites: library?.items.length ?? null,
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
    passport.sinceDate && `${copy.since} · ${passportSince(passport.sinceDate, copy, today)}`,
    stats.oshi.length > 0 && `${copy.oshi} · ${stats.oshi.map((artist) => `${artist.name} ${completion(artist.progress)}`).join(' / ')}`,
    `${copy.releases} · ${completion(stats.releases)}`,
    `${copy.lives} · ${copy.onsite} ${stats.lives.onsite} / ${copy.online} ${stats.lives.online}`,
    ...stats.lives.badges.map(({ title, date, mode }) => `• ${title}${date ? ` (${date})` : ''} · ${copy[mode]}`),
    stats.favorites !== null && `${copy.favorites} · ${stats.favorites}`,
    passport.signatureSong.trim() && `${copy.signature} · ${passport.signatureSong.trim()}`,
    passport.note.trim() && `${copy.note} · ${passport.note.trim()}`,
    PASSPORT_WATERMARK,
  ].filter(Boolean).join('\n');
}
