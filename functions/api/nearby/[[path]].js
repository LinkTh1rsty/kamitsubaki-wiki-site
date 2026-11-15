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

function unavailable(code = 'not_configured') {
  return new Response(JSON.stringify({ error: { code } }), {
    status: 503,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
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
  if (base.protocol !== 'https:') return unavailable();
  const incoming = new URL(request.url);
  const target = new URL(`${base.origin}${base.pathname.replace(/\/$/, '')}${incoming.pathname.replace(/^\/api\/nearby/, '/api/nearby')}${incoming.search}`);
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('x-forwarded-host', incoming.host);
  headers.set('x-forwarded-proto', incoming.protocol.replace(':', ''));
  let response;
  try {
    response = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    });
  } catch {
    return unavailable('service_unavailable');
  }
  const responseHeaders = new Headers(response.headers);
  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}

export async function onRequest(context) {
  const { request, env } = context;
  if (env.NEARBY_UPSTREAM_URL) return proxyToUpstream(request, env);
  if (!env.NEARBY_DB) return unavailable();
  const handler = createNearbyHttpHandler({ db: createD1Adapter(env.NEARBY_DB), env });
  return handler(request);
}
