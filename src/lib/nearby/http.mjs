// Shared HTTP router for Cloudflare Pages Functions and the local Node server.
// Both transports use the same Request/Response objects and the same service,
// so local verification exercises the production code path.
import { createAccountAuth, DEFAULT_ACCOUNT_API } from './auth.mjs';
import { NearbyError } from './privacy.mjs';
import { createNearbyService } from './service.mjs';
import { DEFAULT_PRESENCE_TIMING, isValidPresenceTiming } from './presenceConfig.mjs';

const MAX_BODY_BYTES = 16 * 1024;
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store, max-age=0',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}

function errorResponse(error, cors) {
  if (error instanceof NearbyError) {
    const body = { error: { code: error.code }, ...(error.extra || {}) };
    const headers = error.status === 429 && error.extra?.retryAfterSeconds
      ? { 'retry-after': String(error.extra.retryAfterSeconds) }
      : {};
    return json(body, error.status, { ...cors, ...headers });
  }
  return json({ error: { code: 'internal_error' } }, 500, cors);
}

export async function readJson(request, maxBodyBytes = MAX_BODY_BYTES) {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'DELETE') return {};
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) throw new NearbyError('invalid_content_type', 415);
  if (!request.body) return {};
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        throw new NearbyError('payload_too_large', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  if (!text.trim()) return {};
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new NearbyError('invalid_json', 400);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new NearbyError('invalid_json', 400);
  return value;
}

export async function hashClient(request) {
  const raw = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-real-ip')
    || (request.headers.get('x-forwarded-for') || '').split(',')[0]
    || 'local';
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw.trim()));
    const hex = [...new Uint8Array(digest)].slice(0, 8).map((value) => value.toString(16).padStart(2, '0')).join('');
    return `ip-${hex}`;
  } catch {
    return 'ip-local';
  }
}

function requestRegion(request, env, devAuth) {
  const headerCountry = request.headers.get('cf-ipcountry');
  const edgeCountry = typeof request.cf?.country === 'string'
    ? request.cf.country.toUpperCase()
    : headerCountry && /^[A-Za-z]{2}$/.test(headerCountry) ? headerCountry.toUpperCase() : null;
  const devCountry = devAuth && typeof env.NEARBY_DEV_REGION === 'string' && /^[A-Za-z]{2}$/.test(env.NEARBY_DEV_REGION)
    ? env.NEARBY_DEV_REGION.toUpperCase()
    : null;
  return {
    source: devCountry ? 'development' : edgeCountry ? 'edge' : 'unknown',
    country: devCountry || edgeCountry || null,
  };
}

function splitOrigins(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function configuredPresenceTiming(env) {
  const heartbeatSeconds = Number(env.NEARBY_HEARTBEAT_SECONDS?.trim() || DEFAULT_PRESENCE_TIMING.heartbeatSeconds);
  const presenceTimeoutSeconds = Number(env.NEARBY_PRESENCE_TIMEOUT_SECONDS?.trim() || DEFAULT_PRESENCE_TIMING.presenceTimeoutSeconds);
  return isValidPresenceTiming(heartbeatSeconds, presenceTimeoutSeconds)
    ? { heartbeatSeconds, presenceTimeoutSeconds }
    : DEFAULT_PRESENCE_TIMING;
}

/**
 * @param {object} options
 * @param {object} options.db database adapter (createD1Adapter/createSqliteAdapter)
 * @param {Record<string,string|undefined>} [options.env]
 * @param {() => number} [options.now]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createNearbyHttpHandler({ db, env = {}, now = () => Date.now(), fetchImpl = globalThis.fetch } = {}) {
  const devAuth = env.NEARBY_DEV_AUTH === 'true';
  const devOrigins = splitOrigins(env.NEARBY_DEV_ORIGINS);
  const allowedOrigin = splitOrigins(env.NEARBY_ALLOWED_ORIGINS || env.NEARBY_ALLOWED_ORIGIN);
  const accountApiBase = env.NEARBY_ACCOUNT_API_BASE || DEFAULT_ACCOUNT_API;
  const auth = createAccountAuth({
    accountApiBase,
    devAuth,
    devUser: env.NEARBY_DEV_USER || 'dev-self',
    devOrigins,
    fetchImpl,
    siteOrigin: allowedOrigin[0] || '',
  });
  const service = createNearbyService({
    db,
    auth,
    now,
    config: { ...configuredPresenceTiming(env), development: devAuth, handleSecret: env.NEARBY_HANDLE_SECRET || '' },
  });

  function corsHeaders(request) {
    const origin = request.headers.get('origin');
    if (!origin) return {};
    if (allowedOrigin.length === 0) return {};
    if (!allowedOrigin.includes(origin)) return {};
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': 'content-type, x-nearby-dev-user',
      'access-control-max-age': '600',
      vary: 'Origin',
    };
  }

  return async function handle(request) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const cors = corsHeaders(request);

    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return json({ error: { code: 'not_found' } }, 404, cors);
    }
    if (!path.startsWith('/api/nearby/')) return json({ error: { code: 'not_found' } }, 404, cors);
    path = path.slice('/api/nearby/'.length).replace(/\/+$/, '');

    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (allowedOrigin.length && request.headers.get('origin') && !allowedOrigin.includes(request.headers.get('origin'))) {
      return json({ error: { code: 'origin_not_allowed' } }, 403, cors);
    }
    if (!db) return json({ error: { code: 'not_configured' } }, 503, cors);

    try {
      const viewer = await service.authenticate(request);
      if (!viewer) {
        return json({ error: { code: 'unauthorized' } }, 401, cors);
      }
      const ctx = {
        request,
        viewer,
        clientKey: await hashClient(request),
        region: requestRegion(request, env, devAuth),
      };
      const query = {
        radius: url.searchParams.get('radius'),
        onlineOnly: url.searchParams.get('onlineOnly'),
      };

      if (method === 'GET' && path === 'me') {
        return json(await service.me(ctx), 200, cors);
      }
      if (method === 'POST' && path === 'consent') {
        return json(await service.saveConsent(ctx, await readJson(request)), 200, cors);
      }
      if ((method === 'PUT' || method === 'POST') && path === 'share') {
        return json(await service.updateShare(ctx, await readJson(request)), 200, cors);
      }
      if (method === 'DELETE' && path === 'share') {
        return json(await service.deleteShare(ctx, { revokeConsent: url.searchParams.get('revokeConsent') === '1' }), 200, cors);
      }
      if (method === 'DELETE' && path === 'account') {
        return json(await service.deleteAccountData(ctx), 200, cors);
      }
      if (method === 'GET' && path === 'list') {
        return json(await service.listNearby(ctx, query), 200, cors);
      }
      if (method === 'GET' && path === 'nearest') {
        return json(await service.nearest(ctx, query), 200, cors);
      }
      if (method === 'GET' && path === 'presence/summary') {
        return json(await service.summary(ctx, query), 200, cors);
      }
      if (method === 'POST' && path === 'presence/heartbeat') {
        return json(await service.heartbeat(ctx, await readJson(request)), 200, cors);
      }
      if (method === 'POST' && path === 'presence/end') {
        return json(await service.endPresence(ctx, await readJson(request)), 200, cors);
      }
      return json({ error: { code: 'not_found' } }, 404, cors);
    } catch (error) {
      if (!(error instanceof NearbyError)) console.error(`nearby_api_error:${error?.name || 'Error'}`);
      return errorResponse(error, cors);
    }
  };
}
