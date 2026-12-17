import { foldCjkSearchText } from './cjkSearch.mjs';
import { stableIdPattern } from './entityModel.mjs';

export const musicAtlasPath = '/database/music/atlas/';
export const atlasQueryLimit = 120;
export const atlasSorts = ['newest', 'oldest', 'live', 'title'];
export const atlasPresets = {
  duet: { duet: true },
  album: { album: true },
  composers: { role: 'composer', view: 'radar' },
};

const contributorTypes = new Set(['person', 'virtual-avatar', 'unit', 'software-voice']);
const albumTypes = new Set(['album', 'live-album']);
const vocalRoles = new Set(['lead-vocal', 'guest-vocal', 'backing-vocal', 'vocal', 'vocals', 'singer']);
const standardCreditRoles = ['composer', 'lyricist', 'arranger'];
const fold = foldCjkSearchText;
const unique = values => [...new Set(values)];
const terms = data => [data.title, data.name, data.romanizedTitle, data.romanizedName, ...(data.aliases || [])];
const searchText = values => unique(values.filter(Boolean).map(fold)).join('\n');
const normalizedRole = role => role.normalize('NFKC').trim().toLowerCase();

function durationSeconds(duration) {
  if (!duration) return undefined;
  const parts = duration.split(':').map(Number);
  if (parts.slice(1).some(part => part >= 60)) return undefined;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function label(entry) {
  return entry?.data.title || entry?.data.name;
}

function dictionaryEntry(entry, fallback, search) {
  return {
    name: label(entry) || fallback,
    url: entry?.url,
    accent: entry?.data.presentation?.theme?.accentColor,
    search,
  };
}

function creatorNames(entities) {
  const names = new Map();
  for (const [id, variants] of entities) {
    for (const { data } of variants.values()) {
      if (!contributorTypes.has(data.entityType)) continue;
      for (const name of [id, ...terms(data)].filter(Boolean).map(fold)) {
        if (!names.has(name)) names.set(name, id);
        else if (names.get(name) !== id) names.set(name, null);
      }
    }
  }
  return names;
}

// A single credit for the same role across authored translations can supply
// an alternate spelling. Multiple credits for a role provide no such pairing.
function creatorIdentities(entities) {
  const names = creatorNames(entities);
  const alternatives = [];
  for (const variants of entities.values()) {
    if (variants.size < 2) continue;
    const byRole = new Map();
    for (const { data } of variants.values()) {
      if (data.entityType !== 'work-track') continue;
      const localRoles = new Map();
      for (const credit of data.credits) {
        const role = normalizedRole(credit.role);
        if (!localRoles.has(role)) localRoles.set(role, []);
        localRoles.get(role).push(credit);
      }
      for (const [role, credits] of localRoles) {
        if (!byRole.has(role)) byRole.set(role, []);
        byRole.get(role).push(credits);
      }
    }
    for (const lists of byRole.values()) {
      if (lists.length < 2 || lists.some(credits => credits.length !== 1)) continue;
      alternatives.push(lists.flat());
    }
  }
  const identified = ({ entity, name }) => entity || names.get(fold(name));
  const claims = new Map();
  for (const credits of alternatives) {
    const ids = unique(credits.map(identified).filter(Boolean));
    if (ids.length !== 1) continue;
    for (const { entity, name } of credits) {
      const key = fold(name);
      if (entity || !key || names.has(key)) continue;
      if (!claims.has(key)) claims.set(key, new Set());
      claims.get(key).add(ids[0]);
    }
  }
  for (const [key, ids] of claims) names.set(key, ids.size === 1 ? [...ids][0] : null);

  const parents = new Map();
  function root(key) {
    while (parents.has(key)) key = parents.get(key);
    return key;
  }
  for (const credits of alternatives) {
    // Preserve explicit IDs and leave conflicting name matches independent.
    if (credits.some(({ entity, name }) => entity || names.has(fold(name)))) continue;
    const keys = unique(credits.map(({ name }) => root(fold(name))).filter(Boolean)).sort();
    for (const key of keys.slice(1)) parents.set(key, keys[0]);
  }
  return credit => identified(credit) || `name:${root(fold(credit.name))}`;
}

function reverseLinks(entries, field, trackIds) {
  const links = new Map();
  for (const { data } of entries) {
    for (const { songId } of data[field] || []) {
      if (!trackIds.has(songId)) continue;
      if (!links.has(songId)) links.set(songId, new Map());
      const counts = links.get(songId);
      counts.set(data.id, (counts.get(data.id) || 0) + 1);
    }
  }
  return links;
}

export function buildMusicAtlas(registry, locale) {
  const entries = registry.list(locale).filter(({ data }) => data.schemaVersion === 2);
  const byId = new Map(entries.map(entry => [entry.data.id, entry]));
  const ofType = type => entries.filter(({ data }) => data.entityType === type);
  const trackEntries = ofType('work-track');
  const trackIds = new Set(trackEntries.map(({ data }) => data.id));
  const releaseLinks = reverseLinks(ofType('work-release'), 'tracks', trackIds);
  const liveLinks = reverseLinks(ofType('live-event'), 'setlist', trackIds);
  const creatorKey = creatorIdentities(registry.entities);
  const rawVariants = id => [...(registry.entities.get(id)?.values() || [])].map(({ data }) => data);
  const artists = Object.create(null);
  const creators = Object.create(null);
  const releases = Object.create(null);
  const events = Object.create(null);
  const aliases = new Map();
  const creditRoles = new Set(standardCreditRoles);
  const performerRoles = new Set();

  const tracks = trackEntries.map(({ data, url }) => {
    const { id, title, romanizedTitle, releaseDate, genres } = data;
    const performers = data.performers.map(({ entity, role }) => {
      const key = normalizedRole(role);
      performerRoles.add(key);
      artists[entity] ??= dictionaryEntry(byId.get(entity), entity, searchText([entity, ...rawVariants(entity).flatMap(terms)]));
      return [entity, key];
    });
    const credits = data.credits.map(credit => {
      const id = creatorKey(credit);
      const role = normalizedRole(credit.role);
      const entry = byId.get(id);
      creditRoles.add(role);
      creators[id] ??= dictionaryEntry(entry, credit.name || id);
      if (!aliases.has(id)) aliases.set(id, [id, ...rawVariants(id).flatMap(terms)]);
      if (credit.name) aliases.get(id).push(credit.name);
      return [id, role];
    });
    const trackReleases = [...(releaseLinks.get(id)?.keys() || [])];
    for (const key of trackReleases) {
      const entry = byId.get(key);
      releases[key] ??= { ...dictionaryEntry(entry), type: entry.data.releaseType };
    }
    const lives = [...(liveLinks.get(id) || [])];
    for (const [key] of lives) events[key] ??= dictionaryEntry(byId.get(key));

    return {
      id, url, title, romanizedTitle, releaseDate,
      year: releaseDate ? Number(releaseDate.slice(0, 4)) : undefined,
      duration: durationSeconds(data.duration),
      performers, credits, genres,
      hasLyricsSources: Boolean(data.lyricsSources?.length),
      releases: trackReleases, lives,
      search: searchText([id, ...rawVariants(id).flatMap(terms), title, ...(genres || [])]),
    };
  });
  // Collect all authored spellings for the creators present in this locale.
  for (const { data } of trackEntries) {
    for (const variant of rawVariants(data.id)) {
      for (const credit of variant.credits) aliases.get(creatorKey(credit))?.push(credit.name);
    }
  }
  for (const [id, names] of aliases) creators[id].search = searchText(unique(names));
  return {
    version: 1, locale, tracks, artists, creators, releases, events,
    creditRoles: [...creditRoles].sort(), performerRoles: [...performerRoles].sort(),
  };
}

export function atlasTrackIsDuet(track) {
  return new Set(track.performers.filter(([, role]) => vocalRoles.has(role)).map(([id]) => id)).size > 1;
}

export const atlasLiveCount = track => track.lives.reduce((total, [, count]) => total + count, 0);

function knownKey(value, dictionary) {
  if (typeof value !== 'string' || !value || value.length > 300 || /[\u0000-\u001f\u007f]/u.test(value)) return '';
  if (dictionary) return Object.hasOwn(dictionary, value) ? value : '';
  return stableIdPattern.test(value) || /^name:\S/u.test(value) ? value : '';
}

function yearNumber(value) {
  return /^[1-9]\d{3}$/u.test(String(value ?? '')) ? Number(value) : null;
}

export function normalizeAtlasState(value = {}, atlas) {
  const q = typeof value.q === 'string' ? value.q.replace(/[\u0000-\u001f\u007f]/gu, ' ').slice(0, atlasQueryLimit).trim() : '';
  const artists = Array.isArray(value.artists)
    ? unique(value.artists.map(id => knownKey(id, atlas?.artists)).filter(id => stableIdPattern.test(id))).sort().slice(0, 250)
    : [];
  let from = yearNumber(value.from);
  let to = yearNumber(value.to);
  if (from && to && from > to) [from, to] = [to, from];
  const role = typeof value.role === 'string' && value.role.length <= 100 && !/[\u0000-\u001f\u007f]/u.test(value.role)
    && (!atlas || atlas.creditRoles.includes(value.role)) ? value.role : '';
  return {
    q, artists, mode: value.mode === 'or' ? 'or' : 'and',
    creator: knownKey(value.creator, atlas?.creators), role, from, to,
    live: value.live === true, album: value.album === true, duet: value.duet === true,
    release: knownKey(value.release, atlas?.releases), event: knownKey(value.event, atlas?.events),
    sort: atlasSorts.includes(value.sort) ? value.sort : 'newest',
    view: value.view === 'radar' ? 'radar' : 'tracks',
  };
}

export function parseAtlasQuery(query, atlas) {
  const p = new URLSearchParams(query);
  return normalizeAtlasState({
    q: p.get('q'), artists: (p.get('artists') || '').split(',', 250), mode: p.get('mode'),
    creator: p.get('creator'), role: p.get('role'), from: p.get('from'), to: p.get('to'),
    live: p.get('live') === '1', album: p.get('album') === '1', duet: p.get('duet') === '1',
    release: p.get('release'), event: p.get('event'), sort: p.get('sort'), view: p.get('view'),
  }, atlas);
}

export function serializeAtlasQuery(value, atlas) {
  const state = normalizeAtlasState(value, atlas);
  const defaults = normalizeAtlasState();
  const p = new URLSearchParams();
  for (const [key, entry] of Object.entries(state)) {
    if (key === 'artists') {
      if (entry.length) p.set(key, entry.join(','));
    } else if (entry !== defaults[key]) {
      p.set(key, entry === true ? '1' : String(entry));
    }
  }
  return p.toString();
}

export function filterMusicAtlas(atlas, value) {
  const state = normalizeAtlasState(value, atlas);
  const query = fold(state.q).split(' ').filter(Boolean);
  const tracks = atlas.tracks.filter(track => {
    const hasArtist = id => track.performers.some(([artist]) => id === artist);
    if (state.artists.length && !(state.mode === 'and' ? state.artists.every(hasArtist) : state.artists.some(hasArtist))) return false;
    if ((state.creator || state.role) && !track.credits.some(([id, role]) =>
      (!state.creator || state.creator === id) && (!state.role || state.role === role))) return false;
    if (state.from && !(track.year >= state.from) || state.to && !(track.year && track.year <= state.to)) return false;
    if (state.live && !track.lives.length || state.event && !track.lives.some(([id]) => id === state.event)) return false;
    if (state.release && !track.releases.includes(state.release)) return false;
    if (state.album && !track.releases.some(id => albumTypes.has(atlas.releases[id].type))) return false;
    if (state.duet && !atlasTrackIsDuet(track)) return false;
    return query.every(term => track.search.includes(term)
      || track.performers.some(([id]) => atlas.artists[id].search.includes(term))
      || track.credits.some(([id]) => atlas.creators[id].search.includes(term)));
  });

  const compareText = new Intl.Collator(atlas.locale, { numeric: true }).compare;
  const compareDate = (a, b) => {
    if (!a.releaseDate || !b.releaseDate) return Number(Boolean(b.releaseDate)) - Number(Boolean(a.releaseDate));
    const order = a.releaseDate < b.releaseDate ? -1 : Number(a.releaseDate > b.releaseDate);
    return state.sort === 'oldest' ? order : -order;
  };
  return tracks.sort((a, b) => {
    if (state.sort === 'title') return compareText(a.title, b.title) || compareText(a.id, b.id);
    const liveOrder = state.sort === 'live' ? atlasLiveCount(b) - atlasLiveCount(a) : 0;
    return liveOrder || compareDate(a, b) || compareText(a.title, b.title) || compareText(a.id, b.id);
  });
}

function increment(counts, key) {
  counts.set(key, (counts.get(key) || 0) + 1);
}

function ranked(counts, limit) {
  return [...counts].sort(([a, n], [b, m]) => m - n || String(a).localeCompare(String(b), 'en')).slice(0, limit);
}

export function summarizeMusicAtlas(tracks, { role = 'composer', artistLimit = 6, creatorLimit = 8, artists: selected = [], mode } = {}) {
  const years = new Map();
  const creators = new Map();
  const artists = new Map();
  const cells = new Map();
  for (const track of tracks) {
    if (track.year) increment(years, track.year);
    const trackArtists = unique(track.performers.map(([id]) => id)).filter(id =>
      mode !== 'or' || !selected.length || selected.includes(id));
    const trackCreators = unique(track.credits.filter(([, creditRole]) => creditRole === role).map(([id]) => id));
    for (const artist of trackArtists) increment(artists, artist);
    for (const creator of trackCreators) {
      increment(creators, creator);
      if (!cells.has(creator)) cells.set(creator, new Map());
      for (const artist of trackArtists) increment(cells.get(creator), artist);
    }
  }
  const topCreators = ranked(creators, creatorLimit);
  const coreArtists = ranked(artists, artistLimit);
  return {
    years: [...years].sort(([a], [b]) => a - b), creators: topCreators, artists: coreArtists,
    matrix: topCreators.map(([creator]) => coreArtists.map(([artist]) => cells.get(creator)?.get(artist) || 0)),
  };
}
