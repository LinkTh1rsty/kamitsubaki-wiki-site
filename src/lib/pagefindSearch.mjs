import { hydrateIdentityIndex, searchIdentityIndex } from './searchIdentity.mjs';

const legacyFuseByEngine = new WeakMap();
const identityIndexByKey = new Map();

async function loadIdentityIndex(identityIndexUrl) {
  if (!identityIndexUrl || typeof fetch !== 'function') return null;
  if (!identityIndexByKey.has(identityIndexUrl)) {
    const pending = fetch(identityIndexUrl, { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => (payload?.items ? hydrateIdentityIndex(payload) : null))
      .catch(() => null);
    identityIndexByKey.set(identityIndexUrl, pending);
  }
  return identityIndexByKey.get(identityIndexUrl);
}

async function legacyFuzzyIdentities(engine, query) {
  const characters = Array.from(query);
  const cjk = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(query);
  if ((cjk ? characters.length < 2 : characters.length < 4) || query.includes(' ')) return [];

  if (!legacyFuseByEngine.has(engine)) {
    legacyFuseByEngine.set(
      engine,
      Promise.all([engine.filters(), import('fuse.js/basic')]).then(([filters, { default: Fuse }]) => {
        const keys = Object.keys(filters.identity || {});
        if (!keys.length) return null;
        return new Fuse(keys, {
          includeScore: true,
          ignoreLocation: true,
          threshold: 0.5,
        });
      }),
    );
  }

  const fuse = await legacyFuseByEngine.get(engine);
  if (!fuse) return [];
  const threshold = (characters.length >= 9 ? 2 : 1) / characters.length;
  return fuse
    .search(query)
    .filter((result) => result.score <= threshold)
    .slice(0, 12)
    .map((result) => result.item);
}

function mergeIdentityAndPagefindResults(identityResults, pagefindResults, identityByUrl) {
  const merged = [];
  const seenIds = new Set();
  const seenUrls = new Set();

  for (const item of identityResults) {
    if (seenIds.has(item.id) || (item.url && seenUrls.has(item.url))) continue;
    seenIds.add(item.id);
    if (item.url) seenUrls.add(item.url);
    merged.push(item);
  }

  for (const item of pagefindResults) {
    if (seenIds.has(item.id)) continue;
    const wrapped = {
      ...item,
      source: 'pagefind',
      async data() {
        const resolved = await item.data();
        const metaId = resolved?.meta?.id;
        if (metaId && seenIds.has(metaId)) {
          return { ...resolved, __duplicate: true };
        }
        if (resolved?.url && identityByUrl.has(resolved.url)) {
          return { ...resolved, __duplicate: true };
        }
        return resolved;
      },
    };
    merged.push(wrapped);
  }

  return merged;
}

/**
 * Dual-engine search orchestrator:
 * 1. When `identityIndex` (or `identityIndexUrl`) is available — the production
 *    build path — runs zero-shard-blast in-memory identity/prefix/multi-token/
 *    typo-tolerant matching alongside clean kind-filtered `engine.search(query)`.
 *    Never calls `engine.search(null)` (which triggers 100-shard CJK downloads
 *    and pollutes WASM memory with 1,000+ single-char fallback noise hits).
 * 2. When invoked against a standalone minimal Pagefind index without an
 *    identity index (e.g. isolated unit tests), gracefully falls back to
 *    checking `engine.filters().identity`.
 */
export async function searchPagefind(engine, query, kinds, locale = 'zh', options = {}) {
  const filters = kinds ? { kind: { any: kinds } } : {};
  const normalizedQuery = String(query || '').trim();
  if (!normalizedQuery) return [];

  const identityIndex =
    options.identityIndex ||
    (options.identityIndexUrl ? await loadIdentityIndex(options.identityIndexUrl) : null);

  if (identityIndex) {
    const [identityHits, full] = await Promise.all([
      searchIdentityIndex(identityIndex, normalizedQuery, kinds),
      engine.search(normalizedQuery, { filters }),
    ]);

    let pagefindResults = full?.results || [];
    // Guard against Pagefind CJK prefix-truncation fallback (e.g. turning
    // "qzxy99" into "q" or a nonexistent long phrase into its first 2 chars).
    if (!identityHits.length && pagefindResults.length) {
      const latinTokens = normalizedQuery.match(/[a-z0-9]{4,}/giu) || [];
      if (latinTokens.length > 0) {
        const tokenChecks = await Promise.all(
          latinTokens.slice(0, 2).map((token) => engine.search(`"${token}"`, { filters })),
        );
        if (tokenChecks.some((check) => !(check?.results?.length > 0))) {
          pagefindResults = [];
        }
      }
    }

    const identityByUrl = new Set(identityHits.map((hit) => hit.url).filter(Boolean));
    return mergeIdentityAndPagefindResults(identityHits, pagefindResults, identityByUrl);
  }

  // Fallback path for isolated Pagefind-only instances without identity-index.json.
  const full = await engine.search(normalizedQuery, { filters });
  const availableFilters = typeof engine.filters === 'function' ? await engine.filters() : {};
  const hasLegacyIdentityFilter = Boolean(
    availableFilters?.identity && Object.keys(availableFilters.identity).length > 0,
  );

  let identities = [];
  if (hasLegacyIdentityFilter) {
    const exact = await engine.search(null, {
      filters: { ...filters, identity: normalizedQuery },
      sort: { identityPriority: 'desc' },
    });
    identities = exact.results || [];
    if (!identities.length && !(full.results || []).length) {
      const names = await legacyFuzzyIdentities(engine, normalizedQuery);
      if (names.length) {
        const fuzzy = await engine.search(null, {
          filters: { ...filters, identity: { any: names } },
          sort: { identityPriority: 'desc' },
        });
        identities = fuzzy.results || [];
      }
    }
  }

  const seen = new Set();
  return [...identities, ...(full.results || [])].filter((result) => {
    if (seen.has(result.id)) return false;
    seen.add(result.id);
    return true;
  });
}

export { loadIdentityIndex };
