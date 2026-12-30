// Shared cross-locale view count formatting and canonical target key helpers.
// Browser-safe and Pages-Function-safe (no Node-only dependencies).

const DATABASE_DIRECTORY_PATHS = new Set([
  'artists',
  'artists/solo',
  'artists/groups',
  'creators',
  'staff',
  'isotopes',
  'projects',
  'lives',
  'studios',
  'lore',
  'music',
  'music/songs',
  'music/albums',
  'music/atlas',
  'people',
  'releases',
  'units',
  'organizations',
]);

const DOC_BOOK_INDEXES = new Set(['site', 'contribute', 'develop', 'repowiki']);
const SAFE_SEGMENT = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const SAFE_SUBPATH = /^[a-z0-9][a-z0-9._/-]{0,159}$/;

function stripLocalePrefix(pathname) {
  const lower = pathname.toLowerCase();
  for (const prefix of ['/zh-tw/', '/zh-hk/', '/zh/', '/ja/', '/en/']) {
    if (lower.startsWith(prefix)) return lower.slice(prefix.length - 1);
  }
  return lower;
}

/**
 * Convert a public wiki pathname (e.g. `/zh/database/artists/solo/kaf/` or `/ja/articles/read/article-1/`)
 * into its canonical cross-locale view target key (`entry:artists/solo/kaf`, `article:article-1`, etc.).
 */
export function resolveViewTargetKeyFromPath(rawPath) {
  if (typeof rawPath !== 'string') return '';
  let value = rawPath.trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) {
    try {
      value = new URL(value).pathname;
    } catch {
      return '';
    }
  }
  value = value.split(/[?#]/)[0] || '';
  if (!value) return '';
  try {
    value = decodeURIComponent(value);
  } catch {
    return '';
  }
  if (!value.startsWith('/')) value = `/${value}`;
  value = value.replace(/\/{2,}/g, '/');
  if (value.length > 1 && value.endsWith('/')) value = value.slice(0, -1);
  if (value.includes('..') || value.length > 200) return '';

  const stripped = stripLocalePrefix(value);

  if (stripped.startsWith('/articles/read/')) {
    const id = stripped.slice('/articles/read/'.length);
    if (!id || id.includes('/') || !SAFE_SEGMENT.test(id)) return '';
    return `article:${id}`;
  }

  if (stripped.startsWith('/database/')) {
    const subpath = stripped.slice('/database/'.length);
    if (!subpath || DATABASE_DIRECTORY_PATHS.has(subpath) || !SAFE_SUBPATH.test(subpath)) return '';
    return `entry:${subpath}`;
  }

  if (stripped.startsWith('/docs/')) {
    const subpath = stripped.slice('/docs/'.length);
    if (!subpath || DOC_BOOK_INDEXES.has(subpath) || !SAFE_SUBPATH.test(subpath)) return '';
    return `doc:${subpath}`;
  }

  if (stripped.startsWith('/logs/')) {
    const subpath = stripped.slice('/logs/'.length);
    if (!subpath || !SAFE_SUBPATH.test(subpath)) return '';
    return `log:${subpath}`;
  }

  if (stripped.startsWith('/community/activities/')) {
    const id = stripped.slice('/community/activities/'.length);
    if (!id || id.includes('/') || id === 'apply' || id === 'read' || !SAFE_SEGMENT.test(id)) return '';
    return `activity:${id}`;
  }

  if (stripped.startsWith('/community/series/')) {
    const id = stripped.slice('/community/series/'.length);
    if (!id || id.includes('/') || id === 'read' || !SAFE_SEGMENT.test(id)) return '';
    return `series:${id}`;
  }

  return '';
}

export function normalizeViewNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

export function formatViewNumber(count, locale = 'zh', { compact = false } = {}) {
  const safe = normalizeViewNumber(count);
  const tag =
    locale === 'ja'
      ? 'ja-JP'
      : locale === 'en'
        ? 'en-US'
        : locale === 'zh-tw'
          ? 'zh-TW'
          : locale === 'zh-hk'
            ? 'zh-HK'
            : 'zh-CN';
  if (compact && safe >= 10000 && locale !== 'en') {
    const wan = (safe / 10000).toFixed(safe >= 100000 ? 0 : 1).replace(/\.0$/, '');
    return locale === 'ja' ? `${wan}万` : locale === 'zh-tw' || locale === 'zh-hk' ? `${wan}萬` : `${wan}万`;
  }
  if (compact && safe >= 1000 && locale === 'en') {
    try {
      return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(safe);
    } catch {
      return String(safe);
    }
  }
  try {
    return new Intl.NumberFormat(tag).format(safe);
  } catch {
    return String(safe);
  }
}

export function formatViewLabel(count, locale = 'zh', { compact = false } = {}) {
  const safe = normalizeViewNumber(count);
  const num = formatViewNumber(safe, locale, { compact });
  if (locale === 'en') return safe === 1 ? `${num} view` : `${num} views`;
  if (locale === 'ja') return `${num} 回閲覧`;
  if (locale === 'zh-tw' || locale === 'zh-hk') return `${num} 次閱讀`;
  return `${num} 次阅读`;
}

export function viewCountTitleLabel(locale = 'zh') {
  if (locale === 'en') return 'Views';
  if (locale === 'ja') return '閲覧数';
  if (locale === 'zh-tw' || locale === 'zh-hk') return '瀏覽量';
  return '浏览量';
}
