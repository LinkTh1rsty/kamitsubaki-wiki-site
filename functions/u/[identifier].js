// Root shortlink redirect: /u/{identifier} -> /{preferredLocale}/u/{identifier}/
import { resolveRequestLocale } from '../../src/lib/localePreference.mjs';

function redirectProfileShortlink({ params, request }) {
  const rawId = typeof params?.identifier === 'string' ? params.identifier.trim() : '';
  const url = new URL(request.url);
  const locale = resolveRequestLocale(request);
  const pathname = rawId ? `/${locale}/u/${encodeURIComponent(rawId)}/` : `/${locale}/u/`;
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
  return redirectProfileShortlink(context);
}

export function onRequestHead(context) {
  return redirectProfileShortlink(context);
}
