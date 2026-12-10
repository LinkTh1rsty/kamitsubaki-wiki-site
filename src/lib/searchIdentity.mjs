import { foldCjkSearchText } from './cjkSearch.mjs';

const COMPACT_DOT_PATTERN = /(?<=[a-z])\.(?=[a-z.])/giu;
const TRAILING_DOT_PATTERN = /\.(?=\s|$)/gu;
const PURE_CJK_PATTERN = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

export function compactSearchToken(value) {
  return String(value || '')
    .replace(COMPACT_DOT_PATTERN, '')
    .replace(TRAILING_DOT_PATTERN, '')
    .trim();
}

export function normalizeIdentityQuery(value) {
  return foldCjkSearchText(value);
}

/**
 * Compact wire format for `/pagefind/{locale}/identity-index.json`:
 * Each row is:
 * [0:id, 1:url, 2:title, 3:kind, 4:priority, 5:subtitle, 6:description, 7:identityKeys[], 8:aliasBag]
 */
export function buildIdentityIndexPayload(entries, locale, crossLocaleNamesByEntity = new Map()) {
  const artistKinds = new Set(['person', 'virtual-avatar', 'artist', 'unit', 'isotope']);
  const primaryKinds = new Set(['project', 'organization', 'work-release', 'live']);
  const items = [];

  for (const entry of entries) {
    const title = String(entry.title || '').trim();
    const url = String(entry.path || entry.url || '').trim();
    if (!title || !url) continue;

    const kind = String(entry.kind || '');
    const priority = artistKinds.has(kind) ? 2 : primaryKinds.has(kind) ? 1 : 0;
    const crossNames = crossLocaleNamesByEntity.get(entry.id) || [];

    const rawIdentityCandidates = [
      title,
      ...(Array.isArray(entry.identityAliases) ? entry.identityAliases : []),
      ...crossNames,
    ];

    const identitySet = new Set();
    for (const candidate of rawIdentityCandidates) {
      const folded = foldCjkSearchText(candidate);
      if (!folded) continue;
      identitySet.add(folded);
      const compact = compactSearchToken(folded);
      if (compact && compact !== folded) identitySet.add(compact);
    }

    const aliasParts = new Set();
    for (const alias of [
      ...rawIdentityCandidates,
      ...(Array.isArray(entry.aliases) ? entry.aliases : []),
      entry.subtitle || '',
    ]) {
      const folded = foldCjkSearchText(alias);
      if (!folded) continue;
      aliasParts.add(folded);
      const compact = compactSearchToken(folded);
      if (compact && compact !== folded) aliasParts.add(compact);
    }

    items.push([
      String(entry.id || ''),
      url,
      title,
      kind,
      priority,
      String(entry.subtitle || '').slice(0, 100),
      String(entry.description || '').slice(0, 220),
      [...identitySet].slice(0, 24),
      [...aliasParts].join(' ').slice(0, 520),
    ]);
  }

  return {
    version: 1,
    schema: 'kamitsubaki-wiki-identity-index',
    locale,
    total: items.length,
    items,
  };
}

export function hydrateIdentityIndex(payload) {
  const rawItems = Array.isArray(payload?.items) ? payload.items : [];
  const records = rawItems.map((row) => {
    const id = String(row[0] || '');
    const url = String(row[1] || '');
    const title = String(row[2] || '');
    const kind = String(row[3] || '');
    const priority = Number(row[4]) || 0;
    const subtitle = String(row[5] || '');
    const description = String(row[6] || '');
    const identityKeys = Array.isArray(row[7]) ? row[7].filter(Boolean) : [];
    const aliasBag = String(row[8] || '');
    const titleKey = identityKeys[0] || foldCjkSearchText(title);
    const haystack = `${titleKey} ${identityKeys.join(' ')} ${aliasBag}`.trim();

    return {
      id,
      url,
      title,
      kind,
      priority,
      subtitle,
      description,
      titleKey,
      identityKeys,
      aliasBag,
      haystack,
    };
  });

  const fuseKeys = [];
  const recordsByKey = new Map();
  for (const record of records) {
    for (const key of record.identityKeys) {
      let list = recordsByKey.get(key);
      if (!list) {
        list = [];
        recordsByKey.set(key, list);
        fuseKeys.push(key);
      }
      list.push(record);
    }
  }

  let fusePromise = null;
  const getFuse = async () => {
    if (!fusePromise) {
      fusePromise = import('fuse.js/basic').then(
        ({ default: Fuse }) =>
          new Fuse(fuseKeys, {
            includeScore: true,
            ignoreLocation: true,
            threshold: 0.5,
          }),
      );
    }
    return fusePromise;
  };

  return { records, recordsByKey, getFuse };
}

function toResultHandle(record, score, matchTier) {
  const cachedData = {
    url: record.url,
    excerpt: '',
    meta: {
      id: record.id,
      title: record.title,
      kind: record.kind,
      description: record.description,
      subtitle: record.subtitle,
    },
  };

  return {
    id: record.id,
    url: record.url,
    score,
    matchTier,
    source: 'identity',
    async data() {
      return cachedData;
    },
  };
}

export async function searchIdentityIndex(index, foldedQuery, kinds = null, limit = 36) {
  if (!index?.records?.length) return [];
  const normalized = String(foldedQuery || '').trim();
  if (!normalized) return [];

  const compact = compactSearchToken(normalized);
  const tokens = normalized.split(/\s+/u).filter(Boolean);
  const compactTokens = tokens.map((token) => compactSearchToken(token));
  const kindSet = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;

  const scored = [];

  for (const record of index.records) {
    if (kindSet && !kindSet.has(record.kind)) continue;

    let score = 0;
    let tier = 0;

    if (record.titleKey === normalized || (compact && record.titleKey === compact)) {
      score = 1200 + record.priority * 90;
      tier = 3;
    } else if (
      record.identityKeys.some((key) => key === normalized || (compact && key === compact))
    ) {
      score = 1050 + record.priority * 90;
      tier = 3;
    } else if (
      record.titleKey.startsWith(normalized) ||
      (compact && record.titleKey.startsWith(compact))
    ) {
      score = 760 + record.priority * 60 - Math.min(80, record.titleKey.length);
      tier = 2;
    } else if (
      record.identityKeys.some(
        (key) => key.startsWith(normalized) || (compact && key.startsWith(compact)),
      )
    ) {
      score = 680 + record.priority * 55;
      tier = 2;
    } else if (tokens.length > 1) {
      let matchedAll = true;
      let titleHits = 0;
      for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        const compactToken = compactTokens[i];
        const inTitle =
          record.titleKey.includes(token) ||
          (compactToken && record.titleKey.includes(compactToken)) ||
          record.identityKeys.some(
            (key) => key.includes(token) || (compactToken && key.includes(compactToken)),
          );
        if (inTitle) {
          titleHits += 1;
          continue;
        }
        const inBag =
          record.haystack.includes(token) ||
          (compactToken && record.haystack.includes(compactToken));
        if (!inBag) {
          matchedAll = false;
          break;
        }
      }
      if (matchedAll) {
        score = 540 + titleHits * 70 + record.priority * 35;
        tier = 2;
      }
    } else if (
      normalized.length >= 2 &&
      (record.titleKey.includes(normalized) ||
        (compact && record.titleKey.includes(compact)))
    ) {
      score = 460 + record.priority * 40 - Math.min(60, record.titleKey.length);
      tier = 1;
    } else if (
      normalized.length >= 2 &&
      record.identityKeys.some(
        (key) => key.includes(normalized) || (compact && key.includes(compact)),
      )
    ) {
      score = 400 + record.priority * 30;
      tier = 1;
    }

    if (score > 0) {
      scored.push({ record, score, tier });
    }
  }

  // Typo tolerance via Fuse.js runs directly against clean identity keys when
  // exact/prefix/substring identity matching found nothing (never blocked by
  // Pagefind CJK fallback noise).
  if (scored.length === 0 && !normalized.includes(' ')) {
    const characters = Array.from(normalized);
    const isPureCjk = PURE_CJK_PATTERN.test(normalized);
    if (isPureCjk ? characters.length >= 2 : characters.length >= 4) {
      const fuse = await index.getFuse();
      const maxScore = (characters.length >= 9 ? 2 : 1) / characters.length;
      const fuzzyHits = fuse
        .search(normalized)
        .filter((hit) => typeof hit.score === 'number' && hit.score <= maxScore)
        .slice(0, 12);

      const seenIds = new Set();
      for (const hit of fuzzyHits) {
        const matchedRecords = index.recordsByKey.get(hit.item) || [];
        for (const record of matchedRecords) {
          if (kindSet && !kindSet.has(record.kind)) continue;
          if (seenIds.has(record.id)) continue;
          seenIds.add(record.id);
          const fuzzyScore = 300 + Math.round((1 - (hit.score || 0)) * 120) + record.priority * 40;
          scored.push({ record, score: fuzzyScore, tier: 1 });
        }
      }
    }
  }

  scored.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return (
      left.record.title.length - right.record.title.length ||
      left.record.title.localeCompare(right.record.title)
    );
  });

  return scored.slice(0, limit).map((item) => toResultHandle(item.record, item.score, item.tier));
}
