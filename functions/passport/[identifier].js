// Root shortlink redirect: /passport/{identifier} -> /{preferredLocale}/passport/{identifier}/
import { resolveRequestLocale } from '../../src/lib/localePreference.mjs';

function redirectPassportShortlink({ params, request }) {
  const rawId = typeof params?.identifier === 'string' ? params.identifier.trim().replace(/^@+/, '') : '';
  const url = new URL(request.url);
  const locale = resolveRequestLocale(request);
  const pathname = rawId ? `/${locale}/passport/${encodeURIComponent(rawId)}/` : `/${locale}/passport/`;
  const target = new URL(pathname, url.origin);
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
  return redirectPassportShortlink(context);
}

export function onRequestHead(context) {
  return redirectPassportShortlink(context);
}
