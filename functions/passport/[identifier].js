// Root shortlink redirect: /passport/{identifier} -> /{preferredLocale}/passport/{identifier}/
export function onRequestGet(context) {
  const { params, request } = context;
  const rawId = typeof params?.identifier === 'string' ? params.identifier.trim().replace(/^@+/, '') : '';
  const url = new URL(request.url);
  if (!rawId) {
    return Response.redirect(`${url.origin}/zh/passport/`, 302);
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
  const target = new URL(`/${locale}/passport/${encodeURIComponent(rawId)}/`, url.origin);
  url.searchParams.forEach((v, k) => target.searchParams.set(k, v));
  return Response.redirect(target.href, 302);
}
