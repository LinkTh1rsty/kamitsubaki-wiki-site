import { foldCjkSearchText } from './cjkSearch.mjs';
import { entityCompleteness } from './entityCompleteness.mjs';
import { entityTypes } from './entityContract.mjs';
import { entityEditTarget } from './editorSource.mjs';

export const radarTiers = ['complete', 'good', 'brief', 'stub'];
export const radarSorts = ['recommended', 'score-asc', 'score-desc', 'title'];
export const radarHeadlineIssues = [
  'stub', 'missing-translation', 'missing-summary', 'missing-sources',
  'missing-credits', 'missing-lyrics-sources', 'missing-image',
];

const issueByField = {
  summary: 'missing-summary',
  sources: 'missing-sources',
  credits: 'missing-credits',
  lyricsSources: 'missing-lyrics-sources',
  'presentation.image': 'missing-image',
  roles: 'missing-roles',
  'lifecycle.startedAt': 'missing-start-date',
  officialLinks: 'missing-official-links',
  performers: 'missing-performers',
  releaseDate: 'missing-release-date',
  tracks: 'missing-tracks',
  primaryArtist: 'missing-primary-artist',
};
export const radarIssues = [...new Set([...radarHeadlineIssues, ...Object.values(issueByField)])];

const priorityTypes = new Set(['person', 'virtual-avatar', 'unit', 'work-release', 'live-event', 'lore-concept']);

export function radarImpact(entityType, missingFields, { stub = false, translation = false } = {}) {
  return missingFields.reduce((total, item) => total + item.weight, 0)
    + (priorityTypes.has(entityType) ? 2 : 0) + (stub ? 2 : 0) + (translation ? 2 : 0);
}

export function buildRadarIndex(resolvedEntries) {
  const tiers = Object.fromEntries(radarTiers.map(tier => [tier, 0]));
  const issues = Object.fromEntries(radarIssues.map(issue => [issue, 0]));
  const entries = [];

  for (const { data, url, filePath, fallback } of resolvedEntries) {
    const { score, tier, missing: missingFields } = entityCompleteness(data);
    tiers[tier]++;
    const stub = data.contentStatus === 'stub';
    const missing = missingFields.map(({ field }) => issueByField[field]).filter(Boolean);
    if (fallback) missing.unshift('missing-translation');
    if (stub) missing.unshift('stub');
    if (!missing.length) continue;

    for (const issue of missing) issues[issue]++;
    const { id, entityType } = data;
    const title = data.title || data.name || id;
    const romanized = data.romanizedTitle || data.romanizedName || '';
    const editTarget = entityEditTarget(filePath);
    if (!editTarget) throw new Error(`Invalid radar edit target for ${id}: ${filePath}`);
    const search = foldCjkSearchText([...new Set([title, romanized, id, ...(data.aliases || [])])].join(' '));
    entries.push({
      id, title, romanized, entityType, url, editTarget, status: stub ? 'stub' : 'published',
      score, tier, missing, impact: radarImpact(entityType, missingFields, { stub, translation: fallback }), search,
    });
  }

  return { version: 1, summary: { total: resolvedEntries.length, tiers, issues }, entries };
}

const filterOptions = {
  type: entityTypes,
  issue: radarIssues,
  tier: radarTiers,
  sort: radarSorts,
};
export const radarQueryLimit = 120;

function normalizeFilters(filters) {
  const q = typeof filters.q === 'string' ? filters.q.slice(0, radarQueryLimit) : '';
  const clean = { q: /[<>\p{Cc}]/u.test(q.normalize('NFKC')) ? '' : q.trim() };
  for (const [key, options] of Object.entries(filterOptions)) {
    clean[key] = options.includes(filters[key]) ? filters[key] : key === 'sort' ? radarSorts[0] : '';
  }
  return { ...clean, stubs: filters.stubs === true || filters.stubs === '1' };
}

const queryKeys = ['q', ...Object.keys(filterOptions), 'stubs'];

export function readRadarQuery(search = '') {
  const params = new URLSearchParams(search);
  const filters = Object.fromEntries(queryKeys.map(key => [key, params.getAll(key).length === 1 ? params.get(key) : '']));
  return normalizeFilters(filters);
}

export function writeRadarQuery(search, filters) {
  const params = new URLSearchParams(search);
  const clean = normalizeFilters(filters);
  for (const key of queryKeys) {
    const value = key === 'stubs' ? (clean.stubs ? '1' : '') : clean[key];
    if (value && !(key === 'sort' && value === radarSorts[0])) params.set(key, value);
    else params.delete(key);
  }
  return params;
}

export function filterRadarEntries(entries, filters = {}, locale = 'zh') {
  const { q, type, issue, tier, sort, stubs } = normalizeFilters(filters);
  const terms = foldCjkSearchText(q).split(' ').filter(Boolean);
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const compare = {
    recommended: (a, b) => b.impact - a.impact || a.score - b.score,
    'score-asc': (a, b) => a.score - b.score,
    'score-desc': (a, b) => b.score - a.score,
    title: () => 0,
  }[sort];

  return entries.filter(entry => (!type || entry.entityType === type)
    && (!issue || entry.missing.includes(issue)) && (!tier || entry.tier === tier)
    && (!stubs || entry.status === 'stub') && terms.every(term => entry.search.includes(term)))
    .sort((a, b) => compare(a, b) || collator.compare(a.title, b.title) || a.id.localeCompare(b.id, 'en'));
}

/** The most recent draw comes first in recentIds. */
export function pickRadarTask(entries, { recentIds = [], random = Math.random } = {}) {
  if (!entries.length) return null;
  const recent = new Set(recentIds);
  const fresh = entries.filter(entry => !recent.has(entry.id));
  const alternatives = fresh.length ? fresh : entries.filter(entry => entry.id !== recentIds[0]);
  const available = alternatives.length ? alternatives : entries;
  const quick = available.filter(entry => entry.missing.length <= 2);
  const pool = quick.length ? quick : available;
  return pool[Math.floor(random() * pool.length)];
}
