// Root shortlink redirect: /u/{identifier} -> /{preferredLocale}/u/{identifier}/
export function onRequestGet(context) {
  const { params, request } = context;
  const rawId = typeof params?.identifier === 'string' ? params.identifier.trim() : '';
  const url = new URL(request.url);
  if (!rawId) {
    return Response.redirect(`${url.origin}/zh/u/`, 302);
  }
  const accept = (request.headers.get('Accept-Language') || '').toLowerCase();
  const locale = accept.startsWith('ja')
    ? 'ja'
    : accept.startsWith('en')
      ? 'en'
      : accept.includes('zh-tw') || accept.includes('zh-hant')
        ? 'zh-tw'
        : accept.includes('zh-hk')
          ? 'zh-hk'
          : 'zh';
  const target = new URL(`/${locale}/u/${encodeURIComponent(rawId)}/`, url.origin);
  url.searchParams.forEach((v, k) => target.searchParams.set(k, v));
  return Response.redirect(target.href, 302);
}
