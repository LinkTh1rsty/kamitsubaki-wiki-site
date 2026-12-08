// Cloudflare Pages Function: /api/nearby/*
//
// Two deployment modes are supported:
// 1. Direct D1 mode (default): the Pages project binds NEARBY_DB.
// 2. Upstream mode: when NEARBY_UPSTREAM_URL is set, requests are forwarded to
//    the standalone nearby Worker with the browser's Cookie intact. This lets a
//    site account proxy a cross-origin Worker through the same origin, which is
//    required when the account session cookie cannot be sent to a workers.dev
//    hostname directly.
import { createD1Adapter } from '../../../src/lib/nearby/db.mjs';
import { createNearbyHttpHandler } from '../../../src/lib/nearby/http.mjs';

const requestHeaders = ['accept', 'content-type', 'cookie', 'origin', 'access-control-request-method', 'access-control-request-headers'];
const corsResponseHeaders = ['access-control-allow-origin', 'access-control-allow-credentials', 'access-control-allow-methods',
  'access-control-allow-headers', 'access-control-max-age', 'vary', 'retry-after'];

function unavailable(code = 'not_configured') {
  return new Response(JSON.stringify({ error: { code } }), {
    status: 503,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function proxyToUpstream(request, env) {
  let base;
  try {
    base = new URL(env.NEARBY_UPSTREAM_URL);
  } catch {
    return unavailable();
  }
  if (base.protocol !== 'https:' || base.username || base.password) return unavailable();
  const incoming = new URL(request.url);
  const target = new URL(`${base.origin}${base.pathname.replace(/\/$/, '')}${incoming.pathname}${incoming.search}`);
  const headers = new Headers();
  for (const name of requestHeaders) {
    if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  }
  headers.set('x-forwarded-host', incoming.host);
  headers.set('x-forwarded-proto', incoming.protocol.replace(':', ''));
  let response;
  try {
    response = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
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

export async function onRequest(context) {
  const { request, env } = context;
  if (env.NEARBY_UPSTREAM_URL) return proxyToUpstream(request, env);
  if (!env.NEARBY_DB) return unavailable();
  const handler = createNearbyHttpHandler({ db: createD1Adapter(env.NEARBY_DB), env });
  return handler(request);
}
