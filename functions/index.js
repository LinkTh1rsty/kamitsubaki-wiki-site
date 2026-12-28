import { LOCALE_COOKIE_NAME, normalizePreferredLocale, readLocaleCookie } from '../src/lib/localePreference.mjs';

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

export function resolveRootRequestLocale(request) {
  const fromCookie = readLocaleCookie(request.headers.get('Cookie') || '');
  if (fromCookie) return fromCookie;

  const acceptLanguage = request.headers.get('Accept-Language');
  const fromHeader = resolveAcceptLanguageLocale(acceptLanguage);
  if (fromHeader) return fromHeader;

  const hasExplicitLanguageTag = Boolean(
    acceptLanguage
      ?.split(',')
      .map((part) => part.split(';')[0]?.trim())
      .some((tag) => Boolean(tag) && tag !== '*'),
  );
  if (!hasExplicitLanguageTag) {
    const fromCountry = resolveCountryFallbackLocale(request.cf?.country);
    if (fromCountry) return fromCountry;
  }

  return 'en';
}

function redirectRoot(request) {
  const url = new URL(request.url);
  const locale = resolveRootRequestLocale(request);
  const target = new URL(`/${locale}/`, url.origin);
  target.search = url.search;
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      Vary: 'Accept-Language, Cookie',
      'Cache-Control': 'private, no-store',
    },
  });
}

export function onRequestGet(context) {
  return redirectRoot(context.request);
}

export function onRequestHead(context) {
  return redirectRoot(context.request);
}

export { LOCALE_COOKIE_NAME };
