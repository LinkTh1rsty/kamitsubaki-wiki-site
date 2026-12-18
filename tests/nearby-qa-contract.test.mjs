// Independent QA contract tests for the nearby service and HTTP router.
// They exercise the same shared handler that Cloudflare Pages Functions use,
// backed by in-memory node:sqlite, and never touch product source files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqliteAdapter, applySchema } from '../src/lib/nearby/db.mjs';
import { createNearbyService, NEARBY_DEFAULTS } from '../src/lib/nearby/service.mjs';
import { createNearbyHttpHandler } from '../src/lib/nearby/http.mjs';
import { decodeGeohashCenter, encodeGeohash, haversineMeters } from '../src/lib/nearby/geohash.mjs';

const schema = readFileSync(new URL('../nearby-service/migrations/0001_nearby.sql', import.meta.url), 'utf8');
const BASE = { lat: 31.23456789012345, lng: 121.45678901234567 };
const FORBIDDEN_RAW_FIELDS = ['lat', 'lng', 'lon', 'latitude', 'longitude', 'accuracy', 'coords', 'coordinates', 'position'];

function offset(point, northMeters, eastMeters) {
  return {
    lat: point.lat + northMeters / 111320,
    lng: point.lng + eastMeters / (111320 * Math.cos((point.lat * Math.PI) / 180)),
  };
}

function wideRateLimits(max = 1000) {
  return Object.fromEntries(Object.keys(NEARBY_DEFAULTS.rateLimits).map((key) => [key, { windowMs: 60_000, max }]));
}

async function harness(overrides = {}) {
  const database = new DatabaseSync(':memory:');
  const db = createSqliteAdapter(database);
  await applySchema(db, schema);
  const clock = { now: Date.UTC(2026, 0, 2, 3, 4, 5) };
  const now = () => clock.now;
  const service = createNearbyService({ db, now, config: { rateLimits: wideRateLimits() } });
  const env = {
    NEARBY_DEV_AUTH: 'true',
    NEARBY_DEV_USER: 'dev-self',
    NEARBY_DEV_ORIGINS: 'http://127.0.0.1:4321',
    NEARBY_ALLOWED_ORIGINS: 'http://127.0.0.1:4321',
    ...overrides,
  };
  const handler = createNearbyHttpHandler({ db, env, now });
  return { database, db, clock, service, handler };
}

test('HTTP publishes one configured heartbeat and uses the same timeout for expiry', async () => {
  const {database,clock,handler}=await harness({NEARBY_HEARTBEAT_SECONDS:'45',NEARBY_PRESENCE_TIMEOUT_SECONDS:'120'});
  try {
    const me=await (await handler(request('self','/api/nearby/me'))).json();
    assert.deepEqual(me.viewer,{id:'self',displayName:'DEV self',avatarUrl:null});
    assert.equal(me.config.heartbeatSeconds,45);
    assert.equal(me.config.presenceTimeoutSeconds,120);
    const response=await handler(request('self','/api/nearby/presence/heartbeat',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sessionId:'qa-timing-session-1234'}),
    }));
    const heartbeat=await response.json();
    assert.equal(response.status,200);
    assert.equal(heartbeat.intervalSeconds,45);
    assert.equal(heartbeat.timeoutSeconds,120);
    clock.now+=119000;
    assert.equal((await (await handler(request('self','/api/nearby/me'))).json()).presence.onlineSession,true);
    clock.now+=1000;
    assert.equal((await (await handler(request('self','/api/nearby/me'))).json()).presence.onlineSession,false);
  } finally { database.close(); }
});

test('HTTP uses the default timings for a malformed or unsafe configuration', async () => {
  for (const overrides of [
    {NEARBY_HEARTBEAT_SECONDS:'50',NEARBY_PRESENCE_TIMEOUT_SECONDS:'90'},
    {NEARBY_HEARTBEAT_SECONDS:'bad'},
    {NEARBY_HEARTBEAT_SECONDS:'2.5'},
  ]) {
    const {database,handler}=await harness(overrides);
    try {
      const {config}=await (await handler(request('self','/api/nearby/me'))).json();
      assert.equal(config.heartbeatSeconds,NEARBY_DEFAULTS.heartbeatSeconds);
      assert.equal(config.presenceTimeoutSeconds,NEARBY_DEFAULTS.presenceTimeoutSeconds);
    } finally { database.close(); }
  }
});

function ctx(userId) {
  return { viewer: { userId, displayName: userId }, clientKey: 'ip-test' };
}

function bodyAt(point, source = 'device', accuracyM = 80) {
  return { cell: encodeGeohash(point.lat, point.lng, 7), accuracyM, source, consentVersion: 'v1', profile: {} };
}

async function share(service, userId, point, options = {}) {
  await service.saveConsent(ctx(userId), { granted: true, consentVersion: 'v1' });
  const actor=ctx(userId);
  Object.assign(actor.viewer,{displayName:options.name||userId,avatarUrl:options.avatarUrl??null});
  return service.updateShare(actor,bodyAt(point,options.source,options.accuracyM));
}

function request(user, path, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set('accept', 'application/json');
  if (user) headers.set('x-nearby-dev-user', user);
  return new Request(`http://127.0.0.1${path}`, { ...init, headers });
}

function collect(value, predicate, path = '$', out = []) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collect(item, predicate, `${path}[${index}]`, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (predicate(key)) out.push({ path: `${path}.${key}`, value: child });
      collect(child, predicate, `${path}.${key}`, out);
    }
  }
  return out;
}

test('no HTTP response exposes a raw browser coordinate; centres are geohash cell centres', async () => {
  const { service, handler } = await harness();
  await share(service, 'self', BASE, { name: 'Self', accuracyM: 80 });
  await share(service, 'other', offset(BASE, 240, 120), { name: 'Other', accuracyM: 120 });
  await service.heartbeat(ctx('self'), { sessionId: 'qa-http-self-0123456789' });
  await service.heartbeat(ctx('other'), { sessionId: 'qa-http-other-0123456789' });

  const paths = [
    '/api/nearby/me',
    '/api/nearby/list?radius=1000',
    '/api/nearby/list?radius=1000&onlineOnly=1',
    '/api/nearby/nearest?radius=100&onlineOnly=0',
    '/api/nearby/presence/summary?radius=1000',
  ];
  for (const path of paths) {
    const response = await handler(request('self', path));
    const text = await response.text();
    assert.equal(response.status, 200, `${path} should be 200`);
    assert.equal(text.includes(String(BASE.lat)), false, `${path} leaked the raw latitude`);
    assert.equal(text.includes(String(BASE.lng)), false, `${path} leaked the raw longitude`);
    const data = JSON.parse(text);
    const coordinateKeys = collect(data, (key) => /^(lat|lng|lon|latitude|longitude|coords|coordinates|position|accuracy)$/i.test(key));
    for (const entry of coordinateKeys) {
      assert.match(entry.path, /\.center\.(lat|lng)$/, `${path} has an unexpected coordinate-shaped key at ${entry.path}`);
    }
    const assertCentre = (owner, where) => {
      if (!owner) return;
      assert.ok(owner.center, `${path} ${where} has no centre`);
      assert.deepEqual(Object.keys(owner.center).sort(), ['lat', 'lng'], `${path} ${where} centre must only hold lat/lng`);
      const decoded = decodeGeohashCenter(owner.cell);
      assert.ok(haversineMeters(owner.center, decoded) < 0.01, `${path} ${where} centre is not the ${owner.cell} cell centre`);
    };
    assertCentre(data.share, 'share');
    assertCentre(data.item, 'nearest item');
    assertCentre(data.scope, 'scope');
    (data.items || []).forEach((item, index) => assertCentre(item, `items[${index}]`));
  }
});

test('raw coordinate fields are rejected explicitly and leave the stored share untouched', async () => {
  const { service, db, clock } = await harness();
  await share(service, 'self', BASE, { name: 'Self' });
  const before = await db.first('SELECT * FROM nearby_shares WHERE user_id = ?', ['self']);
  clock.now += 1000;
  for (const field of FORBIDDEN_RAW_FIELDS) {
    const payload = { ...bodyAt(BASE), [field]: field === 'accuracy' ? 5 : BASE.lat };
    await assert.rejects(service.updateShare(ctx('self'), payload), (error) => error.code === 'raw_coordinates_rejected', `${field} must be rejected`);
  }
  const after = await db.first('SELECT * FROM nearby_shares WHERE user_id = ?', ['self']);
  assert.equal(after.updated_at, before.updated_at, 'a rejected payload must not update the row');
  assert.equal(after.center_lat, decodeGeohashCenter(after.cell).lat);
  assert.equal(after.center_lng, decodeGeohashCenter(after.cell).lng);
});

test('HTTP rejects raw coordinates and unknown fields without changing the stored cell', async () => {
  const { service, handler, db } = await harness();
  await share(service, 'self', BASE, { name: 'Self' });
  const stored = await db.first('SELECT * FROM nearby_shares WHERE user_id = ?', ['self']);
  const raw = await handler(request('self', '/api/nearby/share', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...bodyAt(BASE), lat: BASE.lat, lng: BASE.lng }),
  }));
  assert.equal(raw.status, 400);
  assert.equal((await raw.json()).error.code, 'raw_coordinates_rejected');
  const unknown = await handler(request('self', '/api/nearby/share', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...bodyAt(BASE), extra: 1 }),
  }));
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).error.code, 'invalid_request');
  const after = await db.first('SELECT * FROM nearby_shares WHERE user_id = ?', ['self']);
  assert.equal(after.updated_at, stored.updated_at);
  assert.equal(after.accuracy_m, stored.accuracy_m);
});

test('same-cell uploads are idempotent inside the throttle window and create no duplicate row', async () => {
  const { service, db, clock } = await harness();
  const first = await share(service, 'self', BASE, { name: 'Self', accuracyM: 60 });
  clock.now += 1000;
  const repeat = await service.updateShare(ctx('self'), bodyAt(BASE, 'manual', 999));
  assert.equal(repeat.throttled, true);
  assert.equal(repeat.share.updatedAt, first.share.updatedAt);
  assert.deepEqual(repeat.share.center, first.share.center);
  assert.equal(repeat.share.cell, first.share.cell);
  assert.equal(repeat.share.accuracyM, 60, 'the idempotent replay must not rewrite accuracy');
  assert.equal(repeat.share.source, 'device', 'the idempotent replay must not rewrite the source');
  const rows = await db.all('SELECT * FROM nearby_shares WHERE user_id = ?', ['self']);
  assert.equal(rows.length, 1);
});

test('a different cell inside the throttle window returns 429 with retryAfter data', async () => {
  const { service, clock } = await harness();
  await share(service, 'self', BASE);
  clock.now += 5000;
  await assert.rejects(
    service.updateShare(ctx('self'), bodyAt(offset(BASE, 400, 0))),
    (error) => error.code === 'rate_limited' && error.status === 429 && error.extra.retryAfterSeconds >= 1,
  );
});

test('list, online-only, nearest outsideRadius and online counts stay consistent', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE);
  await share(service, 'near-online', offset(BASE, 60, 0), { name: 'Near Online' });
  await share(service, 'far-online', offset(BASE, 7000, 0), { name: 'Far Online' });
  await share(service, 'near-offline', offset(BASE, 300, 0), { name: 'Near Offline' });
  for (const [user, session] of [
    ['self', 'qa-list-self-0123456789'],
    ['near-online', 'qa-list-near-0123456789'],
    ['far-online', 'qa-list-far-0123456789'],
    ['near-offline', 'qa-list-off-0123456789'],
  ]) {
    await service.heartbeat(ctx(user), { sessionId: session });
  }
  await service.endPresence(ctx('near-offline'), { sessionId: 'qa-list-off-0123456789' });

  const small = await service.listNearby(ctx('self'), { radius: 100 });
  assert.deepEqual(small.items.map((item) => item.displayName), ['Near Online']);
  assert.equal(small.onlineCount, 1);
  assert.equal(small.globalOnline, 3, 'site-wide online includes users outside the radius');

  const online = await service.listNearby(ctx('self'), { radius: 10000, onlineOnly: true });
  assert.deepEqual(online.items.map((item) => item.displayName).sort(), ['Far Online', 'Near Online']);
  assert.ok(online.items.every((item) => item.online === true));

  const nearest = await service.nearest(ctx('self'), { radius: 100 });
  assert.equal(nearest.item.displayName, 'Near Online');
  assert.equal(nearest.outsideRadius, false);
  assert.equal(nearest.radius, 100, 'nearest must not rewrite the requested radius');

  await service.deleteShare(ctx('near-online'));
  const offlineNearest = await service.nearest(ctx('self'), { radius: 100 });
  assert.equal(offlineNearest.item.displayName, 'Near Offline');
  assert.equal(offlineNearest.outsideRadius, true);
  assert.equal(offlineNearest.radius, 100);
  const onlineOnlyNearest = await service.nearest(ctx('self'), { radius: 100, onlineOnly: true });
  assert.equal(onlineOnlyNearest.item.displayName, 'Far Online');
  assert.equal(onlineOnlyNearest.outsideRadius, true);
});

test('presence deduplicates accounts, keeps the share after sign-out and expires after the timeout', async () => {
  const { service, clock } = await harness();
  await share(service, 'self', BASE);
  await share(service, 'other', offset(BASE, 300, 0));
  const a = await service.heartbeat(ctx('self'), { sessionId: 'qa-pres-self-0123456789' });
  const b = await service.heartbeat(ctx('self'), { sessionId: 'qa-pres-self-9876543210' });
  assert.equal(a.globalOnline, 1);
  assert.equal(b.globalOnline, 1, 'two sessions from one account count once');
  await service.heartbeat(ctx('other'), { sessionId: 'qa-pres-other-0123456789' });
  assert.equal((await service.listNearby(ctx('self'), { radius: 1000 })).globalOnline, 2);

  await service.endPresence(ctx('self'), { sessionId: 'qa-pres-self-0123456789' });
  const otherView = await service.listNearby(ctx('other'), { radius: 1000 });
  assert.equal(otherView.items.find((item) => item.displayName === 'self').online, true, 'the remaining session keeps the account online');
  const me = await service.me(ctx('self'));
  assert.equal(me.share.cell, encodeGeohash(BASE.lat, BASE.lng, 7), 'signing out keeps the blurred share');
  assert.equal(me.presence.onlineSession, true);

  await service.endPresence(ctx('self'), { sessionId: 'qa-pres-self-9876543210' });
  const signedOut = await service.listNearby(ctx('other'), { radius: 1000 });
  assert.equal(signedOut.items.find((item) => item.displayName === 'self').online, false, 'offline after the last session ends');

  clock.now += NEARBY_DEFAULTS.presenceTimeoutSeconds * 1000 + 1000;
  const expired = await service.listNearby(ctx('other'), { radius: 1000 });
  assert.equal(expired.globalOnline, 0, 'both accounts are offline after the timeout');
  assert.equal(expired.items.find((item) => item.displayName === 'self').online, false);
  assert.ok(expired.items.some((item) => item.displayName === 'self'), 'the share stays visible when offline');
});

test('cross-account session ids are rejected and endPresence only ends the caller own session', async () => {
  const { service } = await harness();
  await share(service, 'a', BASE);
  await share(service, 'b', offset(BASE, 200, 0));
  await service.heartbeat(ctx('b'), { sessionId: 'qa-cross-b-0123456789' });
  await assert.rejects(
    service.heartbeat(ctx('a'), { sessionId: 'qa-cross-b-0123456789' }),
    (error) => error.code === 'invalid_session' && error.status === 403,
  );
  await service.endPresence(ctx('a'), { sessionId: 'qa-cross-b-0123456789' });
  const list = await service.listNearby(ctx('a'), { radius: 1000 });
  assert.equal(list.items.find((item) => item.displayName === 'b').online, true, 'another account cannot end the session');
});

test('revoking removes list/nearest hits and requires consent again before sharing', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE);
  await share(service, 'other', offset(BASE, 200, 0));
  await service.heartbeat(ctx('other'), { sessionId: 'qa-revoke-other-0123456789' });
  assert.ok((await service.listNearby(ctx('self'), { radius: 1000 })).items.some((item) => item.displayName === 'other'));
  await service.deleteShare(ctx('self'), { revokeConsent: true });
  const me = await service.me(ctx('self'));
  assert.equal(me.share, null);
  assert.equal(me.consent.granted, false);
  assert.equal((await service.listNearby(ctx('other'), { radius: 1000 })).items.some((item) => item.displayName === 'self'), false);
  assert.equal((await service.nearest(ctx('other'), { radius: 1000 })).reason, 'no_candidates');
  await assert.rejects(service.updateShare(ctx('self'), bodyAt(BASE)), (error) => error.code === 'consent_required' && error.status === 409);
  await service.saveConsent(ctx('self'), { granted: true, consentVersion: 'v1' });
  assert.equal((await service.updateShare(ctx('self'), bodyAt(BASE))).share.cell, encodeGeohash(BASE.lat, BASE.lng, 7));
});

test('HTTP status codes, headers, CORS and payload limits match the contract', async () => {
  const { handler } = await harness();
  const call = (path, init = {}, user = 'self') => handler(request(user, path, init));

  const anonymous = await handler(new Request('https://wiki.example.test/api/nearby/me'));
  assert.equal(anonymous.status, 401);
  assert.equal(await anonymous.text(), '{"error":{"code":"unauthorized"}}');

  const me = await call('/api/nearby/me');
  assert.equal(me.status, 200);
  assert.equal(me.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(me.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(me.headers.get('referrer-policy'), 'no-referrer');
  const meBody = await me.json();
  assert.deepEqual(meBody.config.radiusOptions, [100, 500, 1000, 10000]);
  assert.equal(meBody.config.defaultRadius, 1000);
  assert.equal(meBody.config.consentVersion, 'v1');
  assert.equal(meBody.development, true);
  assert.equal(meBody.viewer.id, 'self');
  assert.deepEqual(meBody.consent, { granted: false, version: null, updatedAt: null });
  assert.equal(meBody.share, null);

  const noConsentShare = await call('/api/nearby/share', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(bodyAt(BASE)),
  });
  assert.equal(noConsentShare.status, 409, 'a signed-in share without consent must be rejected');
  assert.equal((await noConsentShare.json()).error.code, 'consent_required');

  const wrongType = await call('/api/nearby/consent', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(wrongType.status, 415);
  const badJson = await call('/api/nearby/consent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error.code, 'invalid_json');
  const tooLarge = await call('/api/nearby/consent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ granted: true, consentVersion: 'v1', pad: 'x'.repeat(17_000) }),
  });
  assert.equal(tooLarge.status, 413);
  const notFound = await call('/api/nearby/nope');
  assert.equal(notFound.status, 404);
  const invalidRadius = await call('/api/nearby/list?radius=42');
  assert.equal(invalidRadius.status, 400);
  assert.equal((await invalidRadius.json()).error.code, 'invalid_radius');

  const noCors = await call('/api/nearby/me');
  assert.equal(noCors.headers.get('access-control-allow-origin'), null);
  const evilOrigin = await call('/api/nearby/me', { headers: { origin: 'https://evil.example' } });
  assert.equal(evilOrigin.status, 403);
  assert.equal((await evilOrigin.json()).error.code, 'origin_not_allowed');
  const goodOrigin = await call('/api/nearby/me', { headers: { origin: 'http://127.0.0.1:4321' } });
  assert.equal(goodOrigin.status, 200);
  assert.equal(goodOrigin.headers.get('access-control-allow-origin'), 'http://127.0.0.1:4321');
  assert.equal(goodOrigin.headers.get('access-control-allow-credentials'), 'true');
  const preflight = await call('/api/nearby/list', {
    method: 'OPTIONS',
    headers: { origin: 'http://127.0.0.1:4321', 'access-control-request-method': 'GET' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://127.0.0.1:4321');
});

test('heartbeat exposes the configured intervals and share throttling returns Retry-After', async () => {
  const { service, handler } = await harness();
  await share(service, 'self', BASE);
  const heartbeat = await handler(request('self', '/api/nearby/presence/heartbeat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 'qa-hb-self-0123456789' }),
  }));
  assert.equal(heartbeat.status, 200);
  const data = await heartbeat.json();
  assert.equal(data.ok, true);
  assert.equal(data.timeoutSeconds, NEARBY_DEFAULTS.presenceTimeoutSeconds);
  assert.equal(data.intervalSeconds, NEARBY_DEFAULTS.heartbeatSeconds);
  assert.ok(data.globalOnline >= 1);
  const ended = await handler(request('self', '/api/nearby/presence/end', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 'qa-hb-self-0123456789' }),
  }));
  assert.equal(ended.status, 200);
  assert.equal((await ended.json()).ok, true);

  const second = await handler(request('self', '/api/nearby/share', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(bodyAt(offset(BASE, 400, 0))),
  }));
  assert.equal(second.status, 429);
  const retryAfter = Number(second.headers.get('retry-after'));
  assert.ok(retryAfter >= 1, '429 must carry a Retry-After header');
  assert.equal((await second.json()).retryAfterSeconds, retryAfter);
});

test('list and nearest expose stable opaque handles, never the account id', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE, { name: 'Self' });
  await share(service, 'other', offset(BASE, 120, 0), { name: 'Other' });
  const list = await service.listNearby(ctx('self'), { radius: 1000 });
  const other = list.items.find((item) => item.displayName === 'Other');
  assert.ok(other, 'other user should be listed');
  assert.match(other.id, /^n_[0-9a-f]{8,}$/, `opaque handle expected, got ${other.id}`);
  assert.notEqual(other.id, 'other');
  assert.notEqual(other.id, 'self');
  const nearest = await service.nearest(ctx('self'), { radius: 1000 });
  assert.equal(nearest.item.id, other.id, 'the handle is stable across endpoints');
  const again = await service.listNearby(ctx('self'), { radius: 1000 });
  assert.equal(again.items.find((item) => item.displayName === 'Other').id, other.id, 'the handle is stable across requests');
  const me = await service.me(ctx('self'));
  assert.equal(me.viewer.id, 'self', 'the viewer still receives its own account id');
  const ids = again.items.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length, 'handles are unique per user');
});

test('HTTP heartbeat/end flows preserve the share and drop the online session', async () => {
  const { handler } = await harness();
  const consent = await handler(request('self', '/api/nearby/consent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ granted: true, consentVersion: 'v1' }),
  }));
  assert.equal(consent.status, 200);
  const saved = await handler(request('self', '/api/nearby/share', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...bodyAt(BASE), profile: { displayName: 'HTTP QA' } }),
  }));
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).share.profile.displayName, 'DEV self');
  const sessionId = 'qa-http-flow-0123456789';
  assert.equal((await handler(request('self', '/api/nearby/presence/heartbeat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId }),
  }))).status, 200);
  const online = await handler(request('self', '/api/nearby/me'));
  assert.equal((await online.json()).presence.onlineSession, true);
  const ended = await handler(request('self', '/api/nearby/presence/end', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId }),
  }));
  assert.equal(ended.status, 200);
  const after = await handler(request('self', '/api/nearby/me'));
  const body = await after.json();
  assert.equal(body.presence.onlineSession, false);
  assert.equal(body.share.cell, encodeGeohash(BASE.lat, BASE.lng, 7), 'signing out keeps the blurred share');
  const accounted = await handler(request('self', '/api/nearby/account', { method: 'DELETE' }));
  assert.equal(accounted.status, 200);
  const deleted = await handler(request('self', '/api/nearby/me'));
  const deletedBody = await deleted.json();
  assert.equal(deletedBody.share, null);
  assert.equal(deletedBody.consent.granted, false);
});
