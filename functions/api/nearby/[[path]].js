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
import { proxyToUpstream, unavailable } from '../../../src/lib/nearby/proxy.mjs';

export async function onRequest(context) {
  const { request, env } = context;
  if (env.NEARBY_UPSTREAM_URL) return proxyToUpstream(request, env.NEARBY_UPSTREAM_URL);
  if (!env.NEARBY_DB) return unavailable();
  const handler = createNearbyHttpHandler({ db: createD1Adapter(env.NEARBY_DB), env });
  return handler(request);
}
