export const AMAP_SERVICE_PATH = '/_AMapService';
export const AMAP_READY_PATH = `${AMAP_SERVICE_PATH}/_ready`;

// Only the basemap's JS API endpoints use this proxy. Search, routing and
// other metered Web Service products are outside the nearby map's scope.
const mapEndpoints = new Map([
  ['/v3/log/init', 'https://restapi.amap.com'],
  ['/v3/vectormap', 'https://restapi.amap.com'],
  ['/v4/map/styles', 'https://webapi.amap.com'],
]);

function isSameOrigin(request, incoming) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const source = request.headers.get('origin') || request.headers.get('referer');
  try {
    return Boolean(source) && new URL(source).origin === incoming.origin;
  } catch {
    return false;
  }
}

function mapResponse(status, body = null, contentType = '') {
  const headers = new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  if (contentType) headers.set('content-type', contentType);
  return new Response(body, { status, headers });
}

export async function handleAmapService(request, env, fetchMap = fetch) {
  if (request.method !== 'GET') return mapResponse(405);
  const incoming = new URL(request.url);
  if (!isSameOrigin(request, incoming)) return mapResponse(403);

  const path = incoming.pathname;
  const endpoint = path.startsWith(`${AMAP_SERVICE_PATH}/`) ? path.slice(AMAP_SERVICE_PATH.length) : '';
  const upstream = mapEndpoints.get(endpoint);
  if (path !== AMAP_READY_PATH && !upstream) return mapResponse(404);

  const key = env.AMAP_JS_KEY?.trim();
  const secret = env.AMAP_SECURITY_CODE?.trim();
  if (!key || !secret) return mapResponse(503);
  const keys = incoming.searchParams.getAll('key');
  if (keys.length !== 1 || keys[0] !== key) return mapResponse(403);
  if (path === AMAP_READY_PATH) return mapResponse(204);

  const target = new URL(endpoint, upstream);
  target.search = incoming.search;
  for (const name of [...target.searchParams.keys()]) {
    if (name.toLowerCase() === 'jscode' && name !== 'jscode') target.searchParams.delete(name);
  }
  target.searchParams.set('jscode', secret);

  try {
    const result = await fetchMap(target, {
      headers: { referer: `${incoming.origin}/` },
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) {
      await result.body?.cancel();
      return mapResponse(502);
    }
    // AMap labels some JSONP replies as octet-stream or JSON, which nosniff keeps the browser from running.
    const jsonp = /^[\w$.]{1,128}$/.test(incoming.searchParams.get('callback') || '');
    const contentType = jsonp
      ? 'application/javascript; charset=utf-8'
      : result.headers.get('content-type') || 'application/octet-stream';
    return mapResponse(result.status, result.body, contentType);
  } catch {
    return mapResponse(502);
  }
}
