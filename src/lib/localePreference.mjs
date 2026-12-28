export const LOCALE_COOKIE_NAME = 'kwiki_locale';
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const SUPPORTED_PREFERRED_LOCALES = new Set(['zh', 'zh-tw', 'zh-hk', 'ja', 'en']);

export function normalizePreferredLocale(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase().replaceAll('_', '-');
  if (!normalized) return null;
  if (SUPPORTED_PREFERRED_LOCALES.has(normalized)) return normalized;
  const subtags = normalized.split('-');
  const primary = subtags[0];
  if (primary === 'ja') return 'ja';
  if (primary === 'en') return 'en';
  if (primary === 'zh') {
    const rest = subtags.slice(1);
    if (rest.includes('hans')) return 'zh';
    if (rest.includes('hk') || rest.includes('mo')) return 'zh-hk';
    if (rest.includes('tw') || rest.includes('hant')) return 'zh-tw';
    return 'zh';
  }
  return null;
}

export function readLocaleCookie(cookieString = '') {
  const matched = String(cookieString || '')
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${LOCALE_COOKIE_NAME}=`));
  if (!matched) return null;
  try {
    const value = decodeURIComponent(matched.slice(LOCALE_COOKIE_NAME.length + 1)).trim().toLowerCase();
    return SUPPORTED_PREFERRED_LOCALES.has(value) ? value : null;
  } catch {
    return null;
  }
}

export function resolveClientRootLocale({ cookie = '', languages = [], language = '' } = {}) {
  const fromCookie = readLocaleCookie(cookie);
  if (fromCookie) return fromCookie;
  const candidates = Array.isArray(languages) && languages.length > 0 ? languages : [language];
  for (const tag of candidates) {
    const matched = normalizePreferredLocale(tag);
    if (matched) return matched;
  }
  return 'en';
}

export function buildLocaleCookieHeader(locale, { secure = true } = {}) {
  const normalized = typeof locale === 'string' ? locale.trim().toLowerCase() : '';
  if (!SUPPORTED_PREFERRED_LOCALES.has(normalized)) return null;
  return `${LOCALE_COOKIE_NAME}=${encodeURIComponent(normalized)}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}
