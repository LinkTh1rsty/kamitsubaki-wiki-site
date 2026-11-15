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
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const response = await onRequest({
      request: new Request('https://kamitsubaki.wiki/api/nearby/me?x=1', {
        headers: { cookie: 'kfw_auth_session=test', accept: 'application/json' },
      }),
      env: { NEARBY_UPSTREAM_URL: 'https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev' },
    });
    assert.equal(response.status, 200);
    assert.equal(captured.url, 'https://kamitsubaki-nearby-api.apikatsuwiki.workers.dev/api/nearby/me?x=1');
    const forwarded = new Headers(captured.init.headers);
    assert.equal(forwarded.get('cookie'), 'kfw_auth_session=test');
    assert.equal(forwarded.get('host'), null);
  } finally {
    globalThis.fetch = originalFetch;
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
