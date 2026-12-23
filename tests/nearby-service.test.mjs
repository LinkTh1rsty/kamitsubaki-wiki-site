import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqliteAdapter, applySchema } from '../src/lib/nearby/db.mjs';
import { createNearbyService } from '../src/lib/nearby/service.mjs';
import { decodeGeohashCenter, encodeGeohash, haversineMeters } from '../src/lib/nearby/geohash.mjs';

const schema = readFileSync(new URL('../nearby-service/migrations/0001_nearby.sql', import.meta.url), 'utf8');
const BASE = { lat: 31.2304, lng: 121.4737 };

function offset(point, northMeters, eastMeters) {
  return {
    lat: point.lat + northMeters / 111320,
    lng: point.lng + eastMeters / (111320 * Math.cos((point.lat * Math.PI) / 180)),
  };
}

async function harness(overrides = {}) {
  const database = new DatabaseSync(':memory:');
  const db = createSqliteAdapter(database);
  await applySchema(db, schema);
  const clock = { now: Date.UTC(2026, 0, 2, 3, 4, 5) };
  const service = createNearbyService({
    db,
    now: () => clock.now,
    config: {
      rateLimits: {
        list: { windowMs: 60000, max: 1000 },
        nearest: { windowMs: 60000, max: 1000 },
        heartbeat: { windowMs: 60000, max: 1000 },
        share: { windowMs: 60000, max: 1000 },
        consent: { windowMs: 60000, max: 1000 },
        me: { windowMs: 60000, max: 1000 },
        summary: { windowMs: 60000, max: 1000 },
        presenceEnd: { windowMs: 60000, max: 1000 },
      },
      ...overrides,
    },
  });
  return { database, db, clock, service };
}

function ctx(userId) {
  return { viewer: { userId, displayName: userId }, clientKey: 'ip-test' };
}

function bodyAt(point, source = 'device', accuracyM = 80) {
  return {
    cell: encodeGeohash(point.lat, point.lng, 7),
    accuracyM,
    source,
    consentVersion: 'v1',
    profile: { avatarUrl: null },
  };
}

async function share(service, userId, point, options = {}) {
  await service.saveConsent(ctx(userId), { granted: true, consentVersion: 'v1' });
  const context=ctx(userId);
  Object.assign(context.viewer,{displayName:options.name||userId,avatarUrl:options.avatarUrl||null});
  return service.updateShare(context,bodyAt(point,options.source,options.accuracyM));
}

async function heartbeat(service, userId, sessionId) {
  return service.heartbeat(ctx(userId), { sessionId });
}

test('a share requires site consent and stores only the blurred cell', async () => {
  const { service, db } = await harness();
  await assert.rejects(service.updateShare(ctx('a'), bodyAt(BASE)), (error) => error.code === 'consent_required');
  const saved = await share(service, 'a', BASE, { name: 'Alice' });
  assert.equal(saved.share.cell, encodeGeohash(BASE.lat, BASE.lng, 7));
  const row = await db.first('SELECT * FROM nearby_shares WHERE user_id = ?', ['a']);
  const columnNames = Object.keys(row).map((name) => name.toLowerCase());
  assert.ok(!columnNames.some((name) => ['lat', 'lng', 'latitude', 'longitude', 'accuracy'].includes(name)));
  assert.ok(columnNames.includes('cell'));
  assert.ok(columnNames.includes('accuracy_m'));
  const decoded = decodeGeohashCenter(row.cell);
  assert.equal(row.center_lat, decoded.lat);
  assert.equal(row.center_lng, decoded.lng);
});

test('repeating the same cell is idempotent and creates no random point', async () => {
  const { service, clock } = await harness();
  const first = await share(service, 'a', BASE);
  const firstUpdatedAt = first.share.updatedAt;
  clock.now += 1000;
  const repeat = await service.updateShare(ctx('a'), bodyAt(BASE));
  assert.equal(repeat.throttled, true);
  assert.equal(repeat.share.updatedAt, firstUpdatedAt);
  assert.deepEqual(repeat.share.center, first.share.center);
  clock.now += 19000;
  const moved = await service.updateShare(ctx('a'), bodyAt(offset(BASE, 250, 250)));
  assert.equal(moved.throttled, false);
  assert.notEqual(moved.share.cell, first.share.cell);
});

test('a different cell inside the throttle window is rejected with retryAfter', async () => {
  const { service, clock } = await harness();
  await share(service, 'a', BASE);
  clock.now += 5000;
  await assert.rejects(
    service.updateShare(ctx('a'), bodyAt(offset(BASE, 250, 250))),
    (error) => error.code === 'rate_limited' && error.extra.retryAfterSeconds >= 1,
  );
});

test('list excludes self, keeps offline users, sorts by estimated distance and filters by radius', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE);
  await share(service, 'near-online', offset(BASE, 300, 0), { name: 'Near Online' });
  await share(service, 'near-offline', offset(BASE, 600, 0), { name: 'Near Offline' });
  await share(service, 'far', offset(BASE, 7000, 0), { name: 'Far' });
  await heartbeat(service, 'self', 'session-self-0123456789');
  await heartbeat(service, 'near-online', 'session-near-0123456789');
  await heartbeat(service, 'near-offline', 'session-offline-0123456');
  await service.endPresence(ctx('near-offline'), { sessionId: 'session-offline-0123456' });

  const small = await service.listNearby(ctx('self'), { radius: 1000 });
  assert.equal(small.items.length, 2);
  assert.equal(small.items[0].displayName, 'Near Online');
  assert.ok(small.items[0].distanceM < small.items[1].distanceM);
  assert.equal(small.items[1].displayName, 'Near Offline');
  assert.equal(small.items.some((item) => item.id === 'self'), false);
  assert.ok(small.items.every((item) => /^n_[0-9a-f]{8,24}$/.test(item.id)));
  assert.equal(small.items[0].id, (await service.listNearby(ctx('self'), { radius: 1000 })).items[0].id, 'opaque ids stay stable within a deployment');
  assert.equal(small.onlineCount, 1);
  assert.equal(small.globalOnline, 2);

  const online = await service.listNearby(ctx('self'), { radius: 1000, onlineOnly: true });
  assert.equal(online.items.length, 1);
  assert.equal(online.items[0].displayName, 'Near Online');

  const wide = await service.listNearby(ctx('self'), { radius: 10000 });
  assert.equal(wide.items.length, 3);
  assert.equal(wide.items.at(-1).displayName, 'Far');
  assert.ok(wide.items.at(-1).distanceM > 6000 && wide.items.at(-1).distanceM < 8000);
});

test('unshared online users count site-wide but never appear on the map list', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE);
  await heartbeat(service, 'self', 'session-self-0123456789');
  await heartbeat(service, 'unshared', 'session-unshared-0123456');
  const list = await service.listNearby(ctx('self'), { radius: 1000 });
  assert.equal(list.items.length, 0);
  assert.equal(list.globalOnline, 2);
  assert.equal(list.onlineCount, 0);
});

test('nearest ignores the radius for selection and reports outsideRadius without changing the radius', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE);
  await share(service, 'far', offset(BASE, 7000, 0), { name: 'Far' });
  await share(service, 'near-offline', offset(BASE, 400, 0), { name: 'Near Offline' });
  await heartbeat(service, 'self', 'session-self-0123456789');
  await heartbeat(service, 'far', 'session-far-0123456789');
  await service.endPresence(ctx('near-offline'), { sessionId: 'session-offline-0123456' });

  const nearest = await service.nearest(ctx('self'), { radius: 100 });
  assert.equal(nearest.item.displayName, 'Near Offline');
  assert.equal(nearest.item.online, false);
  assert.equal(nearest.outsideRadius, true);
  assert.equal(nearest.radius, 100);

  const onlineOnly = await service.nearest(ctx('self'), { radius: 1000, onlineOnly: true });
  assert.equal(onlineOnly.item.displayName, 'Far');
  assert.equal(onlineOnly.outsideRadius, true);
});

test('nearest finds users anywhere inside its 40 km search range', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE);
  await share(service, 'north', offset(BASE, 38000, 0));
  const nearest = await service.nearest(ctx('self'), { radius: 1000 });
  assert.equal(nearest.item?.displayName, 'north');
  assert.equal(nearest.outsideRadius, true);
});

test('nearest reports missing self location and empty candidate states', async () => {
  const { service } = await harness();
  const noSelf = await service.nearest(ctx('self'), { radius: 1000 });
  assert.equal(noSelf.item, null);
  assert.equal(noSelf.reason, 'no_self_share');
  await share(service, 'self', BASE);
  const noCandidates = await service.nearest(ctx('self'), { radius: 1000 });
  assert.equal(noCandidates.item, null);
  assert.equal(noCandidates.reason, 'no_candidates');
});

test('presence is deduplicated per account and multiple sessions keep the account online', async () => {
  const { service, clock } = await harness();
  await share(service, 'a', BASE);
  await share(service, 'b', offset(BASE, 200, 0));
  const first = await heartbeat(service, 'a', 'session-a-0123456789aa');
  assert.equal(first.globalOnline, 1);
  const second = await heartbeat(service, 'a', 'session-a-0123456789bb');
  assert.equal(second.globalOnline, 1);
  const other = await heartbeat(service, 'b', 'session-b-0123456789cc');
  assert.equal(other.globalOnline, 2);
  await service.endPresence(ctx('a'), { sessionId: 'session-a-0123456789aa' });
  assert.equal((await service.listNearby(ctx('b'), { radius: 1000 })).globalOnline, 2);
  await service.endPresence(ctx('a'), { sessionId: 'session-a-0123456789bb' });
  assert.equal((await service.listNearby(ctx('b'), { radius: 1000 })).globalOnline, 1);
  clock.now += 91_000;
  assert.equal((await service.listNearby(ctx('b'), { radius: 1000 })).globalOnline, 0);
});

test('signing out keeps the last blurred location and shows the user offline', async () => {
  const { service } = await harness();
  await share(service, 'a', BASE, { name: 'Alice' });
  await share(service, 'b', offset(BASE, 400, 0), { name: 'Bob' });
  await heartbeat(service, 'a', 'session-a-0123456789aa');
  await heartbeat(service, 'b', 'session-b-0123456789bb');
  await service.endPresence(ctx('a'), { sessionId: 'session-a-0123456789aa' });
  const list = await service.listNearby(ctx('b'), { radius: 1000 });
  const alice = list.items.find((item) => item.displayName === 'Alice');
  assert.ok(alice);
  assert.equal(alice.online, false);
  assert.equal(alice.displayName, 'Alice');
  assert.equal((await service.me(ctx('a'))).share.cell, encodeGeohash(BASE.lat, BASE.lng, 7));
});

test('revoking sharing removes the location from list and nearest responses', async () => {
  const { service } = await harness();
  await share(service, 'a', BASE);
  await share(service, 'b', offset(BASE, 300, 0));
  await heartbeat(service, 'b', 'session-b-0123456789bb');
  assert.equal((await service.listNearby(ctx('b'), { radius: 1000 })).items.length, 1);
  const revoked = await service.deleteShare(ctx('a'), { revokeConsent: true });
  assert.equal(revoked.share, null);
  const list = await service.listNearby(ctx('b'), { radius: 1000 });
  assert.equal(list.items.length, 0);
  assert.equal((await service.nearest(ctx('b'), { radius: 1000 })).reason, 'no_candidates');
  const me = await service.me(ctx('a'));
  assert.equal(me.share, null);
  assert.equal(me.consent.granted, false);
});

test('account deletion clears shares, consents and presence', async () => {
  const { service } = await harness();
  await share(service, 'a', BASE);
  await heartbeat(service, 'a', 'session-a-0123456789aa');
  await share(service, 'b', offset(BASE, 200, 0));
  await service.deleteAccountData(ctx('a'));
  const list = await service.listNearby(ctx('b'), { radius: 1000 });
  assert.equal(list.items.length, 0);
  assert.equal(list.globalOnline, 0);
  const me = await service.me(ctx('a'));
  assert.equal(me.share, null);
  assert.equal(me.consent.granted, false);
});

test('raw coordinates are rejected at the service boundary', async () => {
  const { service } = await harness();
  await share(service, 'a', BASE);
  await assert.rejects(
    service.updateShare(ctx('a'), { cell: encodeGeohash(BASE.lat, BASE.lng, 7), accuracyM: 10, source: 'device', consentVersion: 'v1', latitude: BASE.lat }),
    (error) => error.code === 'raw_coordinates_rejected',
  );
});

test('share snapshots use only the verified viewer profile and sanitize optional avatars', async () => {
  const {service}=await harness();
  const context=ctx('a');
  Object.assign(context.viewer,{displayName:'x'.repeat(100),avatarUrl:'//untrusted.example/avatar.png'});
  await service.saveConsent(context,{granted:true,consentVersion:'v1'});
  const saved=await service.updateShare(context,{
    ...bodyAt(BASE),
    profile:{displayName:'Another viewer',avatarUrl:'https://other.example/avatar.png'},
  });
  assert.equal(saved.share.profile.displayName,'x'.repeat(40));
  assert.equal(saved.share.profile.avatarUrl,null);
});

test('query and share endpoints are rate limited', async () => {
  const { service } = await harness({ rateLimits: { list: { windowMs: 60000, max: 2 }, share: { windowMs: 60000, max: 1 } } });
  await share(service, 'a', BASE);
  await service.listNearby(ctx('a'), { radius: 1000 });
  await service.listNearby(ctx('a'), { radius: 1000 });
  await assert.rejects(service.listNearby(ctx('a'), { radius: 1000 }), (error) => error.code === 'rate_limited');
  await assert.rejects(service.updateShare(ctx('a'), bodyAt(BASE)), (error) => error.code === 'rate_limited');
});

test('concurrent requests cannot consume the same final rate-limit slot', async () => {
  const { service } = await harness({ rateLimits: { me: { windowMs: 60000, max: 1 } } });
  const results = await Promise.allSettled(Array.from({ length: 3 }, () => service.me(ctx('a'))));
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.deepEqual(results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.code),
    ['rate_limited', 'rate_limited']);
});

test('concurrent location writes respect the share interval and preserve the accepted location', async () => {
  const { service, db } = await harness();
  const viewer = ctx('a');
  await service.saveConsent(viewer, { granted: true, consentVersion: 'v1' });
  const first = bodyAt(BASE);
  const other = bodyAt(offset(BASE, 400, 0));
  const results = await Promise.allSettled([service.updateShare(viewer, first), service.updateShare(viewer, other)]);
  const [accepted] = results.filter(({ status }) => status === 'fulfilled');
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.deepEqual(results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.code), ['rate_limited']);
  assert.equal((await db.first('SELECT cell FROM nearby_shares WHERE user_id = ?', ['a'])).cell, accepted.value.share.cell);
});

test('withdrawal takes precedence over an already-pending grant', async () => {
  const { db, clock, service } = await harness();
  const viewer = ctx('a');
  const grant = { granted: true, consentVersion: 'v1' };
  let beforeWrite;
  const waiting = new Promise(resolve => { beforeWrite = resolve; });
  let proceed;
  const resume = new Promise(resolve => { proceed = resolve; });
  const pause = async (method, sql, args) => {
    if (sql.startsWith('INSERT INTO nearby_consents')) { beforeWrite(); await resume; }
    return db[method](sql, args);
  };
  const pending = createNearbyService({ db: { ...db,
    first: (sql, args) => pause('first', sql, args), run: (sql, args) => pause('run', sql, args),
  }, now: () => clock.now });
  const result = assert.rejects(pending.saveConsent(viewer, grant), { code: 'consent_required' });
  await waiting;
  try {
    await service.saveConsent(viewer, { ...grant, granted: false });
  } finally {
    proceed();
  }
  await result;
  assert.equal((await service.me(viewer)).consent.granted, false);
  assert.equal((await service.saveConsent(viewer, grant)).consent.granted, true);
});

test('a new grant does not let a pending write from the withdrawn grant resume', async () => {
  const { db, clock } = await harness();
  const viewer = ctx('a');
  const grant = { granted: true, consentVersion: 'v1' };
  const service = createNearbyService({ db, now: () => clock.now });
  await service.saveConsent(viewer, grant);
  let pauseWrite;
  const waiting = new Promise(resolve => { pauseWrite = resolve; });
  let proceed;
  const resume = new Promise(resolve => { proceed = resolve; });
  const pending = createNearbyService({ db: { ...db, async first(sql, args) {
    if (sql.startsWith('INSERT INTO nearby_shares')) { pauseWrite(); await resume; }
    return db.first(sql, args);
  } }, now: () => clock.now });
  const result = assert.rejects(pending.updateShare(viewer, bodyAt(BASE)), { code: 'consent_required' });
  await waiting;
  await service.saveConsent(viewer, { ...grant, granted: false });
  await service.saveConsent(viewer, grant);
  proceed();
  await result;
  assert.equal((await service.me(viewer)).share, null);
  assert.equal((await service.updateShare(viewer, bodyAt(BASE))).share.cell, bodyAt(BASE).cell);
});

test('a list response never includes another user\'s precise browser coordinate', async () => {
  const { service } = await harness();
  await share(service, 'self', BASE);
  await share(service, 'other', offset(BASE, 315, 0));
  const list = await service.listNearby(ctx('self'), { radius: 1000 });
  const item = list.items[0];
  assert.ok(!('latitude' in item));
  assert.ok(!('longitude' in item));
  assert.ok(!('accuracy' in item));
  assert.deepEqual(Object.keys(item.center).sort(), ['lat', 'lng']);
  const cellCenter = decodeGeohashCenter(item.cell);
  assert.ok(haversineMeters(item.center, cellCenter) < 0.001);
});

test('withdrawing consent clears a previously shared location', async () => {
  const { service } = await harness();
  await share(service, 'a', BASE);
  assert.ok(await service.listNearby(ctx('b'), { radius: 1000 }).then(() => true));
  await service.saveConsent(ctx('a'), { granted: false, consentVersion: 'v1' });
  const me = await service.me(ctx('a'));
  assert.equal(me.share, null);
  assert.equal(me.consent.granted, false);
});

test('concurrent position updates and consent withdrawal leave no shared location', async () => {
  const { service, db, clock } = await harness();
  for (const withdraw of [
    (viewer) => service.saveConsent(viewer, { granted: false, consentVersion: 'v1' }),
    (viewer) => service.deleteShare(viewer, { revokeConsent: true }),
  ]) {
    const viewer = ctx('a');
    await share(service, 'a', BASE);
    clock.now += 21_000;
    const [update, withdrawal] = await Promise.allSettled([
      service.updateShare(viewer, bodyAt(offset(BASE, 250, 0))),
      withdraw(viewer),
    ]);
    assert.equal(withdrawal.status, 'fulfilled');
    if (update.status === 'rejected') assert.equal(update.reason.code, 'consent_required');
    assert.equal((await service.me(viewer)).consent.granted, false);
    assert.equal(await db.first('SELECT * FROM nearby_shares WHERE user_id = ?', ['a']), null);
  }
});

test('share and grant rate limits leave the viewer able to stop sharing and withdraw consent', async () => {
  const { service } = await harness({
    rateLimits: {
      share: {windowMs: 60_000, max: 1},
      consent: {windowMs: 60_000, max: 1},
    },
  });
  const a = ctx('a');
  await share(service, 'a', BASE);
  await assert.rejects(service.updateShare(a, bodyAt(BASE)), {code: 'rate_limited'});
  assert.equal((await service.deleteShare(a)).ok, true);
  assert.equal((await service.me(a)).share, null);
  assert.equal((await service.me(a)).consent.granted, true);
  await assert.rejects(service.saveConsent(a, {granted: true, consentVersion: 'v1'}), {code: 'rate_limited'});
  assert.equal((await service.saveConsent(a, {granted: false, consentVersion: 'v1'})).consent.granted, false);

  const b = ctx('b');
  await share(service, 'b', BASE);
  assert.equal((await service.deleteShare(b, {revokeConsent: true})).ok, true);
  const me = await service.me(b);
  assert.equal(me.share, null);
  assert.equal(me.consent.granted, false);
});

test('a nearby user across the antimeridian is included', async () => {
  const { service } = await harness();
  await share(service, 'self', { lat: 0, lng: 179.9999 });
  await share(service, 'other', { lat: 0, lng: -179.9999 });
  const list = await service.listNearby(ctx('self'), { radius: 1000 });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].displayName, 'other');
  assert.ok(list.items[0].distanceM < 300);
});
