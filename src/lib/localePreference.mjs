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

export function resolveAcceptLanguageLocale(header) {
  if (!header) return null;
  const candidates = [];
  const parts = String(header).split(',');
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index].trim();
    if (!part) continue;
    const segments = part.split(';').map((segment) => segment.trim());
    const tag = segments[0];
    if (!tag || tag === '*') continue;
    let q = 1;
    let valid = true;
    for (const param of segments.slice(1)) {
      const match = /^q\s*=\s*([0-9]+(?:\.[0-9]+)?)$/i.exec(param);
      if (!match) continue;
      const parsed = Number(match[1]);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        valid = false;
        break;
      }
      q = parsed;
    }
    if (!valid || q <= 0) continue;
    candidates.push({ tag, q, index });
  }
  candidates.sort((a, b) => (b.q !== a.q ? b.q - a.q : a.index - b.index));
  for (const candidate of candidates) {
    const matched = normalizePreferredLocale(candidate.tag);
    if (matched) return matched;
  }
  return null;
}

export function resolveCountryFallbackLocale(country) {
  if (typeof country !== 'string') return null;
  const code = country.trim().toUpperCase();
  if (code === 'JP') return 'ja';
  if (code === 'TW') return 'zh-tw';
  if (code === 'HK' || code === 'MO') return 'zh-hk';
  if (code === 'CN' || code === 'SG') return 'zh';
  return null;
}

function readRequestHeader(request, name) {
  const headers = request?.headers;
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return headers.get(name) || '';
  }
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? value.join(', ') : String(value || '');
}

export function resolveRequestLocale(request, { fallback = 'en' } = {}) {
  const fromCookie = readLocaleCookie(readRequestHeader(request, 'Cookie'));
  if (fromCookie) return fromCookie;

  const acceptLanguage = readRequestHeader(request, 'Accept-Language');
  const fromHeader = resolveAcceptLanguageLocale(acceptLanguage);
  if (fromHeader) return fromHeader;

  const hasExplicitLanguageTag = Boolean(
    acceptLanguage
      ?.split(',')
      .map((part) => part.split(';')[0]?.trim())
      .some((tag) => Boolean(tag) && tag !== '*'),
  );
  if (!hasExplicitLanguageTag) {
    const fromCountry = resolveCountryFallbackLocale(request?.cf?.country);
    if (fromCountry) return fromCountry;
  }

  return fallback;
}
