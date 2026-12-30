import {
  LOCALE_COOKIE_NAME,
  resolveAcceptLanguageLocale,
  resolveCountryFallbackLocale,
  resolveRequestLocale,
} from '../src/lib/localePreference.mjs';

export function resolveRootRequestLocale(request) {
  return resolveRequestLocale(request);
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

export { LOCALE_COOKIE_NAME, resolveAcceptLanguageLocale, resolveCountryFallbackLocale };
