import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { handleAmapService } from '../src/lib/nearby/amapService.mjs';

const origin = 'https://wiki.example';
const env = { AMAP_JS_KEY: 'public-map-key', AMAP_SECURITY_CODE: 'server-only-fixture' };

test('Pages keeps the same-origin map service without forwarding the Nearby API', async () => {
  const routes = JSON.parse(await readFile(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert.ok(!routes.include.includes('/api/nearby/*'));
  assert.ok(routes.include.includes('/_AMapService/*'));
  const entry = await import('../functions/_AMapService/[[path]].js');
  const response = await entry.onRequest({
    request: new Request(`${origin}/_AMapService/_ready?key=public-map-key`, { headers: { 'sec-fetch-site': 'same-origin' } }),
    env,
  });
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
});

test('requests for the supported SDK endpoints use the matching server binding', async () => {
  for (const [path, expectedHost] of [['/v3/log/init', 'restapi.amap.com'], ['/v4/map/styles', 'webapi.amap.com']]) {
    const request = new Request(`${origin}/_AMapService${path}?key=public-map-key&jscode=client&JsCode=other&callback=mapReady`, {
      headers: { referer: `${origin}/zh/nearby/`, cookie: 'session=fake', authorization: 'Bearer fake' },
    });
    let forwarded = false;
    const response = await handleAmapService(request, env, async (url, options) => {
      forwarded = true;
      assert.equal(url.hostname, expectedHost);
      assert.equal(url.pathname, path);
      assert.deepEqual(url.searchParams.getAll('jscode'), [env.AMAP_SECURITY_CODE]);
      assert.equal(url.searchParams.has('JsCode'), false);
      assert.equal(url.searchParams.get('callback'), 'mapReady');
      assert.deepEqual(options.headers, { referer: `${origin}/` });
      assert.equal(options.redirect, 'manual');
      return new Response('mapReady({});', {
        headers: { 'content-type': 'application/javascript', 'set-cookie': 'provider=fake' },
      });
    });
    assert.equal(forwarded, true);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), 'mapReady({});');
  }
});

test('JSONP replies stay executable under nosniff whatever type the provider sends', async () => {
  const reply = async (query, type) => {
    const request = new Request(`${origin}/_AMapService/v3/log/init?key=public-map-key${query}`, {
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    const response = await handleAmapService(request, env, async () => new Response('body', { headers: { 'content-type': type } }));
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    return response.headers.get('content-type');
  };
  assert.match(await reply('&callback=jsonp_1_', 'application/octet-stream'), /^application\/javascript/);
  assert.match(await reply('&callback=jsonp_1_', 'application/json'), /^application\/javascript/);
  assert.equal(await reply('', 'application/json'), 'application/json');
  assert.equal(await reply('&callback=alert(1)//', 'application/json'), 'application/json');
});

test('a map provider redirect is rejected without returning the location', async () => {
  const request = new Request(`${origin}/_AMapService/v3/log/init?key=public-map-key`, {
    headers: { 'sec-fetch-site': 'same-origin' },
  });
  const response = await handleAmapService(request, env, async (_url, options) => {
    assert.equal(options.redirect, 'manual');
    return new Response(null, { status: 302, headers: { location: 'https://provider.example/' } });
  });
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('location'), null);
});

test('unconfigured service, unrelated paths and unauthorised browser origins fail without a provider request', async () => {
  const good = { headers: { 'sec-fetch-site': 'same-origin' } };
  const request = (path, init = good) => new Request(`${origin}/_AMapService${path}`, init);
  const cases = [
    [request('/_ready?key=public-map-key'), {}, 503],
    [request('/v3/log/init?key=different'), env, 403],
    [request('/v3/log/init?key=public-map-key&key=different'), env, 403],
    [request('/v3/log/init?key=public-map-key', { headers: { 'sec-fetch-site': 'cross-site' } }), env, 403],
    [request('/v3/place/text?key=public-map-key'), env, 404],
    [request('/v3/log/init?key=public-map-key', { ...good, method: 'POST' }), env, 405],
  ];
  for (const [req, bindings, status] of cases) {
    let contactedProvider = false;
    const result = await handleAmapService(req, bindings, async () => { contactedProvider = true; });
    assert.equal(contactedProvider, false);
    assert.equal(result.status, status);
    assert.equal(await result.text(), '');
  }
});
