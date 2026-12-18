const requestHeaders = ['accept', 'content-type', 'cookie', 'origin', 'access-control-request-method', 'access-control-request-headers'];
const corsResponseHeaders = ['access-control-allow-origin', 'access-control-allow-credentials', 'access-control-allow-methods',
  'access-control-allow-headers', 'access-control-max-age', 'vary', 'retry-after'];

export function unavailable(code = 'not_configured') {
  return new Response(JSON.stringify({ error: { code } }), {
    status: 503,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

export async function proxyToUpstream(request, upstream, { extraHeaders = [], forwardClientIp = false, proxyHeaders = {} } = {}) {
  let base;
  try {
    base = new URL(upstream);
  } catch {
    return unavailable();
  }
  if (base.protocol !== 'https:' || base.username || base.password) return unavailable();
  const incoming = new URL(request.url);
  const target = new URL(`${base.origin}${base.pathname.replace(/\/$/, '')}${incoming.pathname}${incoming.search}`);
  if (target.origin === incoming.origin && target.pathname === incoming.pathname) return unavailable();
  const headers = new Headers(proxyHeaders);
  for (const name of [...requestHeaders, ...extraHeaders]) {
    if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  }
  const clientIp = request.headers.get('cf-connecting-ip');
  if (forwardClientIp && clientIp) headers.set('x-real-ip', clientIp);
  headers.set('x-forwarded-host', incoming.host);
  headers.set('x-forwarded-proto', incoming.protocol.replace(':', ''));
  let response;
  try {
    response = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      duplex: 'half',
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return unavailable('service_unavailable');
  }
  const noBody = response.status === 204 || response.status === 205;
  const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if ((response.status >= 300 && response.status < 400) || (!noBody && contentType !== 'application/json')) {
    await response.body?.cancel();
    return unavailable('service_unavailable');
  }
  const responseHeaders = new Headers({
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  });
  if (!noBody) responseHeaders.set('content-type', 'application/json; charset=utf-8');
  for (const name of corsResponseHeaders) {
    if (response.headers.has(name)) responseHeaders.set(name, response.headers.get(name));
  }
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}
