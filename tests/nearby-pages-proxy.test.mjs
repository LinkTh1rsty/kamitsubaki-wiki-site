import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const moduleUrl = pathToFileURL(resolve('functions/api/nearby/[[path]].js')).href;
const { onRequest } = await import(moduleUrl);

test('the Pages Function can proxy to the standalone Worker with cookies intact', async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init };
    return Response.json({ ok: true }, { headers: { 'set-cookie': 'worker=example', 'cache-control': 'public' } });
  };
  try {
    const response = await onRequest({
      request: new Request('https://kamitsubaki.wiki/api/nearby/me?x=1', {
        headers: { cookie: 'kfw_auth_session=test', accept: 'application/json', authorization: 'Bearer fixture', 'x-nearby-dev-user': 'fixture' },
      }),
      env: { NEARBY_UPSTREAM_URL: 'https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev' },
    });
    assert.equal(response.status, 200);
    assert.equal(captured.url, 'https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev/api/nearby/me?x=1');
    const forwarded = new Headers(captured.init.headers);
    assert.equal(forwarded.get('cookie'), 'kfw_auth_session=test');
    assert.equal(forwarded.get('host'), null);
    assert.equal(forwarded.get('authorization'), null);
    assert.equal(forwarded.get('x-nearby-dev-user'), null);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.match(response.headers.get('cache-control'), /no-store/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('upstream redirects and HTML are withheld from the Nearby API origin', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  for (const reply of [Response.redirect('https://worker.example/'), new Response('<p>Unavailable</p>', { headers: { 'content-type': 'text/html' } })]) {
    globalThis.fetch = async () => reply;
    const response = await onRequest({
      request: new Request('https://kamitsubaki.wiki/api/nearby/me'),
      env: { NEARBY_UPSTREAM_URL: 'https://worker.example' },
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('location'), null);
    assert.equal((await response.json()).error.code, 'service_unavailable');
  }
});

test('the Pages Function requires either an upstream URL or a D1 binding', async () => {
  const response = await onRequest({
    request: new Request('https://kamitsubaki.wiki/api/nearby/me'),
    env: {},
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'not_configured');
});

test('the Pages Function rejects non-HTTPS upstream URLs', async () => {
  const response = await onRequest({
    request: new Request('https://kamitsubaki.wiki/api/nearby/me'),
    env: { NEARBY_UPSTREAM_URL: 'http://example.com' },
  });
  assert.equal(response.status, 503);
});
