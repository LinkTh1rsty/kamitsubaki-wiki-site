// Local development server for the nearby API. It runs the same shared router
// as Cloudflare Pages Functions, backed by node:sqlite, so the browser can
// exercise real requests without production credentials.
//
// Usage:
//   node scripts/nearby-dev-server.mjs            # local database with the initial community group
//   node scripts/nearby-dev-server.mjs --seed     # demo users (clearly marked DEV)
//   node scripts/nearby-dev-server.mjs --reset --seed
// The initial community group is seeded by default. `--seed` adds nearby demo users.
import http from 'node:http';
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { createSqliteAdapter, applySchema } from '../src/lib/nearby/db.mjs';
import { createNearbyHttpHandler } from '../src/lib/nearby/http.mjs';
import { AMAP_SERVICE_PATH, handleAmapService } from '../src/lib/nearby/amapService.mjs';
import { createCommunityGroupsHttpHandler } from '../src/lib/communityGroups/http.mjs';
import { seedInitialCommunityGroups } from '../src/lib/communityGroups/initialGroups.mjs';
import { decodeGeohashCenter, encodeGeohash } from '../src/lib/nearby/geohash.mjs';

const root = resolve(import.meta.dirname, '..');
// Map proxy bindings (AMAP_*) live in the untracked .env.local; variables already set in the shell win.
const localEnv = join(root, '.env.local');
if (existsSync(localEnv)) process.loadEnvFile(localEnv);
const args = new Set(process.argv.slice(2));
const port = Number(process.env.NEARBY_DEV_PORT || 8788);
const host = process.env.NEARBY_DEV_HOST || '127.0.0.1';
const loopback = host === '127.0.0.1' || host === '::1';
if (!loopback && process.env.NEARBY_DEV_AUTH === 'true') {
  throw new Error('NEARBY_DEV_AUTH requires a loopback bind address.');
}
const devAuth = loopback && process.env.NEARBY_DEV_AUTH !== 'false';
const devOrigins = 'http://127.0.0.1:4321,http://localhost:4321,http://127.0.0.1:4322,http://localhost:4322,http://127.0.0.1:8080,http://127.0.0.1:8099';
const databasePath = process.env.NEARBY_DEV_DATABASE || join(root, '.local', 'nearby-dev.sqlite');
const schemaSql = readFileSync(join(root, 'nearby-service', 'migrations', '0001_nearby.sql'), 'utf8');

if (args.has('--reset') && existsSync(databasePath)) rmSync(databasePath);
mkdirSync(join(root, '.local'), { recursive: true });
const database = new DatabaseSync(databasePath);
await applySchema(createSqliteAdapter(database), schemaSql);

const seedLat = Number(process.env.NEARBY_SEED_LAT || 31.2304);
const seedLng = Number(process.env.NEARBY_SEED_LNG || 121.4737);

function cellAt(latitude, longitude) {
  const hash = encodeGeohash(latitude, longitude, 7);
  const center = decodeGeohashCenter(hash);
  return { cell: hash, lat: center.lat, lng: center.lng };
}

function offset(latitude, longitude, northMeters, eastMeters) {
  const lat = latitude + northMeters / 111320;
  const lng = longitude + eastMeters / (111320 * Math.cos((latitude * Math.PI) / 180));
  return { lat, lng };
}

function insertShare(db, userId, point, { name, accuracy = 80, source = 'device', updatedAt = Date.now() }) {
  const cell = cellAt(point.lat, point.lng);
  db.prepare(
    `INSERT INTO nearby_shares
      (user_id, cell, prefix4, prefix5, prefix6, center_lat, center_lng, accuracy_m, source,
       consent_version, display_name, avatar_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'v1', ?, NULL, ?, ?)`,
  ).run(userId, cell.cell, cell.cell.slice(0, 4), cell.cell.slice(0, 5), cell.cell.slice(0, 6), cell.lat, cell.lng, accuracy, source, name, updatedAt, updatedAt);
  db.prepare(
    `INSERT INTO nearby_consents (user_id, version, granted, updated_at) VALUES (?, 'v1', 1, ?)
     ON CONFLICT(user_id) DO UPDATE SET granted = 1, updated_at = excluded.updated_at`,
  ).run(userId, updatedAt);
}

function insertPresence(db, userId, sessionId, online, at = Date.now()) {
  db.prepare('DELETE FROM nearby_presence WHERE session_id = ?').run(sessionId);
  db.prepare(
    'INSERT INTO nearby_presence (session_id, user_id, started_at, last_seen_at, ended_at) VALUES (?, ?, ?, ?, ?)',
  ).run(sessionId, userId, at - 60000, online ? at : at - 10 * 60 * 1000, online ? null : at - 10 * 60 * 1000);
}

if (args.has('--seed')) {
  const adapter = createSqliteAdapter(database);
  const at = Date.now();
  const demo = [
    ['dev-self', offset(seedLat, seedLng, 0, 0), '你（演示账号）', 60, 'device', true],
    ['dev-a', offset(seedLat, seedLng, 80, 20), '观测者 A', 60, 'device', true],
    ['dev-b', offset(seedLat, seedLng, 95, 35), '观测者 B（同一模糊单元）', 120, 'device', false],
    ['dev-c', offset(seedLat, seedLng, 0, 420), '观测者 C', 80, 'device', true],
    ['dev-d', offset(seedLat, seedLng, -1100, 240), '观测者 D', 200, 'manual', false],
    ['dev-e', offset(seedLat, seedLng, 0, -7400), '观测者 E', 1000, 'device', true],
    ['dev-f', offset(seedLat, seedLng, 21000, 0), '观测者 F（范围外）', 1500, 'device', false],
  ];
  for (const [userId, point, name, accuracy, source, online] of demo) {
    await adapter.run('DELETE FROM nearby_presence WHERE user_id = ?', [userId]);
    await adapter.run('DELETE FROM nearby_shares WHERE user_id = ?', [userId]);
    await adapter.run('DELETE FROM nearby_consents WHERE user_id = ?', [userId]);
    insertShare(database, userId, point, { name, accuracy, source, updatedAt: at - (userId === 'dev-b' ? 3 * 60 * 60 * 1000 : 60 * 1000) });
    insertPresence(database, userId, `seed-${userId}`, online, at);
  }
  console.log(`[nearby-dev] seeded ${demo.length} demo users around ${seedLat}, ${seedLng} (development only)`);
}

const handler = createNearbyHttpHandler({
  db: createSqliteAdapter(database),
  env: {
    NEARBY_DEV_AUTH: String(devAuth),
    NEARBY_DEV_USER: process.env.NEARBY_DEV_USER || 'dev-self',
    NEARBY_DEV_ORIGINS: devOrigins,
    NEARBY_ALLOWED_ORIGINS: devOrigins,
    NEARBY_ACCOUNT_API_BASE: process.env.NEARBY_ACCOUNT_API_BASE || 'https://api.kamitsubaki.wiki',
    NEARBY_DEV_REGION: process.env.NEARBY_DEV_REGION || 'CN',
    NEARBY_HEARTBEAT_SECONDS: process.env.NEARBY_HEARTBEAT_SECONDS,
    NEARBY_PRESENCE_TIMEOUT_SECONDS: process.env.NEARBY_PRESENCE_TIMEOUT_SECONDS,
  },
});
const groupsDb = createSqliteAdapter(database);
await applySchema(groupsDb, readFileSync(join(root, 'src', 'lib', 'communityGroups', 'schema.sql'), 'utf8'));
await seedInitialCommunityGroups(groupsDb);
const groupsHandler = createCommunityGroupsHttpHandler({
  db: groupsDb,
  local: devAuth,
  env: {NEARBY_ALLOWED_ORIGINS: devOrigins, NEARBY_ACCOUNT_API_BASE: process.env.NEARBY_ACCOUNT_API_BASE},
});

function requestHeaders(request) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(',') : String(value));
  }
  if (!headers.has('x-nearby-dev-user')) {
    const cookie = headers.get('cookie') || '';
    const match = cookie.match(/(?:^|;\s*)nearby_dev_user=([A-Za-z0-9_-]{1,64})/);
    if (match) headers.set('x-nearby-dev-user', match[1]);
  }
  const remote = request.socket?.remoteAddress;
  if (remote) headers.set('x-forwarded-for', remote);
  return headers;
}

const server = http.createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const url = `http://${request.headers.host || `${host}:${port}`}${request.url || '/'}`;
    const nextRequest = new Request(url, { method: request.method || 'GET', headers: requestHeaders(request), body });
    const path = new URL(url).pathname;
    const nextResponse = path.startsWith(`${AMAP_SERVICE_PATH}/`)
      ? await handleAmapService(nextRequest, process.env)
      : await (/^\/api\/community-groups(?:\/|$)/.test(path) ? groupsHandler : handler)(nextRequest);
    const headers = Object.fromEntries(nextResponse.headers.entries());
    response.writeHead(nextResponse.status, headers);
    response.end(Buffer.from(await nextResponse.arrayBuffer()));
  } catch (error) {
    console.error('[nearby-dev] request failed:', error?.name || 'Error');
    if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ error: { code: 'internal_error' } }));
  }
});

server.listen(port, host, () => {
  console.log(`[nearby-dev] http://${host}:${port}/api/nearby/  (database: ${databasePath})`);
  console.log('[nearby-dev] development identities only; never deploy this server or its data.');
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      database.close();
      process.exit(0);
    });
  });
}
