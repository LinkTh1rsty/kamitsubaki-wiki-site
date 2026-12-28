import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqliteAdapter, applySchema } from '../src/lib/nearby/db.mjs';
import { createNearbyHttpHandler } from '../src/lib/nearby/http.mjs';
import { createAccountAuth } from '../src/lib/nearby/auth.mjs';

const schema = readFileSync(new URL('../nearby-service/migrations/0001_nearby.sql', import.meta.url), 'utf8');

async function handler(env = {}) {
  const database = new DatabaseSync(':memory:');
  const db = createSqliteAdapter(database);
  await applySchema(db, schema);
  return createNearbyHttpHandler({
    db,
    env: {
      NEARBY_DEV_AUTH: 'true',
      NEARBY_DEV_USER: 'dev-self',
      NEARBY_DEV_ORIGINS: 'http://127.0.0.1:4321',
      ...env,
    },
  });
}

function request(url, { method = 'GET', body, headers = {} } = {}) {
  return new Request(`http://127.0.0.1${url}`, {
    method,
    headers: {
      ...(headers.origin ? { origin: headers.origin } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...Object.fromEntries(Object.entries(headers).filter(([key]) => key !== 'origin')),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function dev(headers = {}) {
  return { 'x-nearby-dev-user': 'dev-a', ...headers };
}

test('anonymous requests are rejected without touching the account API', async () => {
  const handle = await handler({ NEARBY_DEV_AUTH: 'false' });
  const response = await handle(request('/api/nearby/me'));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('cache-control').includes('no-store'), true);
  assert.deepEqual(await response.json(), { error: { code: 'unauthorized' } });
});

test('dev authentication is available for loopback local verification', async () => {
  const handle = await handler();
  const response = await handle(request('/api/nearby/me', { headers: dev() }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.viewer.id, 'dev-a');
  assert.equal(data.development, true);
  const regional = await handler({ NEARBY_DEV_REGION: 'CN' });
  const regionalResponse = await regional(request('/api/nearby/me', { headers: dev() }));
  const regionalData = await regionalResponse.json();
  assert.equal(regionalData.region.country, 'CN');
  assert.equal(regionalData.region.source, 'development');
  const edge = await handler();
  const edgeResponse = await edge(request('/api/nearby/me', { headers: dev({ 'cf-ipcountry': 'CN' }) }));
  const edgeData = await edgeResponse.json();
  assert.equal(edgeData.region.country, 'CN');
  assert.equal(edgeData.region.source, 'edge');
});

test('consent, share, list and nearest round-trip through the HTTP router', async () => {
  const handle = await handler();
  const consent = await handle(request('/api/nearby/consent', {
    method: 'POST',
    headers: dev(),
    body: { granted: true, consentVersion: 'v1' },
  }));
  assert.equal(consent.status, 200);

  const shared = await handle(request('/api/nearby/share', {
    method: 'PUT',
    headers: dev(),
    body: { cell: 'wtw3sjq', accuracyM: 80, source: 'device', consentVersion: 'v1', profile: { displayName: 'HTTP user' } },
  }));
  assert.equal(shared.status, 200);
  const saved = await shared.json();
  assert.equal(saved.share.cell, 'wtw3sjq');
  assert.equal(saved.share.profile.displayName, 'DEV dev-a');

  const list = await handle(request('/api/nearby/list?radius=1000', { headers: dev() }));
  assert.equal(list.status, 200);
  const data = await list.json();
  assert.equal(data.items.length, 0);
  assert.equal(data.reason, undefined);

  const nearest = await handle(request('/api/nearby/nearest?radius=1000', { headers: dev() }));
  assert.equal(nearest.status, 200);
  assert.equal((await nearest.json()).item, null);
});

test('raw coordinates cannot be smuggled through an accepted JSON request', async () => {
  const handle = await handler();
  await handle(request('/api/nearby/consent', { method: 'POST', headers: dev(), body: { granted: true, consentVersion: 'v1' } }));
  const response = await handle(request('/api/nearby/share', {
    method: 'PUT',
    headers: dev(),
    body: { cell: 'wtw3sjq', accuracyM: 80, source: 'device', consentVersion: 'v1', latitude: 31.2304 },
  }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'raw_coordinates_rejected');
});

test('content type, payload size and unknown routes fail closed', async () => {
  const handle = await handler();
  const wrongType = await handle(new Request('http://127.0.0.1/api/nearby/consent', {
    method: 'POST',
    headers: { ...dev(), 'content-type': 'text/plain' },
    body: 'granted=true',
  }));
  assert.equal(wrongType.status, 415);

  const huge = await handle(request('/api/nearby/consent', {
    method: 'POST',
    headers: dev(),
    body: { granted: true, consentVersion: 'v1', pad: 'x'.repeat(20000) },
  }));
  assert.equal(huge.status, 413);

  const missing = await handle(request('/api/nearby/nope', { headers: dev() }));
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'not_found');
});

test('nearby enforces the JSON limit in bytes and cancels oversized streams', async () => {
  const handle = await handler();
  const body = JSON.stringify({ granted: true, consentVersion: 'v1', pad: '日'.repeat(6000) });
  let cancelled = false;
  let chunk = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (chunk === 2) { controller.close(); return; }
      controller.enqueue(new TextEncoder().encode(body.slice(chunk++ * 4000, chunk * 4000)));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const response = await handle(new Request('http://127.0.0.1/api/nearby/consent', {
    method: 'POST', headers: { ...dev(), 'content-type': 'application/json' }, body: stream, duplex: 'half',
  }));
  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
});

test('account identity lookup keeps the cookie on its configured origin', async () => {
  let call;
  const auth = createAccountAuth({ fetchImpl: async (url, init) => {
    call = { url, init };
    return new Response(null, { status: 302 });
  } });
  await assert.rejects(auth.authenticate(request('/api/nearby/me', { headers: { cookie: 'session=fixture' } })),
    { code: 'account_unavailable' });
  assert.equal(call.url, 'https://api.kamitsubaki.wiki/api/account-auth/me');
  assert.equal(call.init.headers.cookie, 'session=fixture');
  assert.equal(call.init.redirect, 'manual');
});

test('CORS is only emitted for configured origins', async () => {
  const handle = await handler({ NEARBY_ALLOWED_ORIGINS: 'http://127.0.0.1:4321' });
  const allowed = await handle(request('/api/nearby/me', { headers: dev({ origin: 'http://127.0.0.1:4321' }) }));
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://127.0.0.1:4321');
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');

  const blocked = await handle(request('/api/nearby/me', { headers: dev({ origin: 'https://evil.example' }) }));
  assert.equal(blocked.status, 403);
});

test('presence heartbeat and end work through the router', async () => {
  const handle = await handler();
  const heartbeat = await handle(request('/api/nearby/presence/heartbeat', {
    method: 'POST',
    headers: dev(),
    body: { sessionId: 'session-http-0123456789' },
  }));
  assert.equal(heartbeat.status, 200);
  const started = await heartbeat.json();
  assert.equal(started.ok, true);
  assert.equal(started.globalOnline, 1);

  const end = await handle(request('/api/nearby/presence/end', {
    method: 'POST',
    headers: dev(),
    body: { sessionId: 'session-http-0123456789' },
  }));
  assert.equal(end.status, 200);
  assert.equal((await end.json()).ok, true);

  const summary = await handle(request('/api/nearby/presence/summary', { headers: dev() }));
  assert.equal(summary.status, 200);
  assert.equal((await summary.json()).globalOnline, 0);
});

test('credentialed callers can read a validation error and its CORS headers', async () => {
  const origin='https://wiki.example';
  const handle=await handler({NEARBY_ALLOWED_ORIGINS:origin});
  const response=await handle(request('/api/nearby/presence/heartbeat',{
    method:'POST',body:{sessionId:'bad'},headers:dev({origin}),
  }));
  assert.equal(response.status,400);
  assert.equal(response.headers.get('access-control-allow-origin'),origin);
  assert.equal(response.headers.get('access-control-allow-credentials'),'true');
  assert.equal((await response.json()).error.code,'invalid_session');
});
