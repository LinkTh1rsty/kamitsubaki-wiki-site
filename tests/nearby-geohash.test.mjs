import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CELL_APPROX_METERS,
  candidatePrefixes,
  decodeGeohashCenter,
  encodeGeohash,
  geohashNeighbors,
  haversineMeters,
  isGeohash,
  latitudeDeltaForMeters,
  longitudeDeltaForMeters,
  prefixLengthForRadius,
} from '../src/lib/nearby/geohash.mjs';
import { distanceBucket, formatDistance, quantizeToCell, validateShareRequest } from '../src/lib/nearby/privacy.mjs';

const shanghai = { latitude: 31.2304, longitude: 121.4737 };

test('quantization is deterministic and keeps only a cell', () => {
  const first = quantizeToCell(shanghai);
  const second = quantizeToCell(shanghai);
  assert.equal(first.cell, second.cell);
  assert.deepEqual(first.center, second.center);
  assert.equal(first.cell.length, 7);
  assert.ok(isGeohash(first.cell));
  // The point is inside its cell, and the centre stays within ~110 m.
  assert.ok(haversineMeters({ lat: shanghai.latitude, lng: shanghai.longitude }, first.center) <= 110);
  // No random jitter: 200 repeats all resolve to the same cell and centre.
  const cells = new Set();
  for (let index = 0; index < 200; index += 1) cells.add(quantizeToCell(shanghai).cell);
  assert.equal(cells.size, 1);
});

test('nearby points can share a cell and the cell centre is stable', () => {
  const first = quantizeToCell(shanghai);
  const second = quantizeToCell({ latitude: shanghai.latitude + 0.0002, longitude: shanghai.longitude + 0.0002 });
  assert.equal(first.cell, second.cell);
  assert.deepEqual(first.center, second.center);
});

test('cell size is around 100 m at mid latitudes, with no degree truncation', () => {
  const cell = quantizeToCell(shanghai);
  const decoded = decodeGeohashCenter(cell.cell);
  const north = haversineMeters(cell.center, { lat: cell.center.lat + decoded.latErr * 2, lng: cell.center.lng });
  const east = haversineMeters(cell.center, { lat: cell.center.lat, lng: cell.center.lng + decoded.lngErr * 2 });
  assert.ok(north > 130 && north < 180, `north edge ${north}`);
  assert.ok(east > 110 && east < 180, `east edge ${east}`);
  assert.ok(CELL_APPROX_METERS === 153);
  // A raw decimal truncation would produce a grid of 0.0001 degrees (~11 m).
  // geohash-7 must not match that, which is what this check records.
  const nearby = quantizeToCell({ latitude: shanghai.latitude + 0.004, longitude: shanghai.longitude + 0.004 });
  assert.notEqual(nearby.cell, cell.cell);
});

test('neighbours cover a 3x3 block and never return invalid hashes', () => {
  const hash = encodeGeohash(31.2304, 121.4737);
  const neighbours = geohashNeighbors(hash);
  assert.ok(neighbours.includes(hash));
  assert.ok(neighbours.length >= 8 && neighbours.length <= 9);
  for (const neighbour of neighbours) assert.ok(isGeohash(neighbour));
  assert.equal(geohashNeighbors('wtw3sjq').length, 9);
});

test('radius candidate prefixes use bounded geohash precision', () => {
  assert.equal(prefixLengthForRadius(100), 6);
  assert.equal(prefixLengthForRadius(500), 6);
  assert.equal(prefixLengthForRadius(1000), 5);
  assert.equal(prefixLengthForRadius(10000), 4);
  const prefixes = candidatePrefixes(31.2304, 121.4737, 1000);
  assert.ok(prefixes.length >= 1 && prefixes.length <= 9);
  for (const prefix of prefixes) assert.ok(isGeohash(prefix, 5));
});

test('candidate prefixes cover the whole radius and stay within the query parameter limit', () => {
  for (const latitude of [0, 31.2304, -45, 65, 78.2]) {
    for (const longitude of [121.4737, 179.99, -179.99]) {
      for (const radius of [100, 500, 1000, 10000, 40000]) {
        const prefixes = candidatePrefixes(latitude, longitude, radius);
        assert.equal(new Set(prefixes).size, prefixes.length);
        assert.ok(prefixes.length <= 80);
        for (let step = 0; step < 72; step += 1) {
          const angle = (step / 72) * 2 * Math.PI;
          const lat = latitude + latitudeDeltaForMeters(radius * 0.98) * Math.cos(angle);
          const lng = longitude + longitudeDeltaForMeters(latitude, radius * 0.98) * Math.sin(angle);
          const point = { lat, lng: lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng };
          if (haversineMeters({ lat: latitude, lng: longitude }, point) > radius) continue;
          const prefix = encodeGeohash(point.lat, point.lng, prefixLengthForRadius(radius));
          assert.ok(prefixes.includes(prefix), `${latitude},${longitude} radius ${radius} step ${step}`);
        }
      }
    }
  }
  assert.ok(candidatePrefixes(89.9, 0, 40000).length <= 80);
});

test('haversine is symmetric and zero at the same point', () => {
  const a = { lat: 31.2304, lng: 121.4737 };
  const b = { lat: 31.2314, lng: 121.4747 };
  assert.equal(haversineMeters(a, a), 0);
  assert.ok(Math.abs(haversineMeters(a, b) - haversineMeters(b, a)) < 1e-9);
  assert.ok(haversineMeters(a, b) > 100 && haversineMeters(a, b) < 250);
});

test('distance deltas stay usable at high latitude', () => {
  assert.ok(latitudeDeltaForMeters(100) > 0);
  assert.ok(longitudeDeltaForMeters(60, 100) > longitudeDeltaForMeters(0, 100));
});

test('distance labels never imply sub-cell precision', () => {
  assert.equal(distanceBucket(0), 'near-100m');
  assert.equal(distanceBucket(149), 'near-100m');
  assert.equal(distanceBucket(150), 'under-1km');
  assert.equal(distanceBucket(999), 'under-1km');
  assert.equal(distanceBucket(1000), 'km');
  for (const locale of ['zh', 'zh-tw', 'zh-hk', 'ja', 'en']) {
    const zero = formatDistance(0, locale);
    const three = formatDistance(3, locale);
    assert.equal(zero, three, '0 m and 3 m must render the same 100 m-cell label');
    assert.doesNotMatch(zero, /\b(?:0|3)\s*(?:m|米|メートル)\b/);
    assert.match(formatDistance(320, locale), /(?:320|300|340|350)/);
    assert.match(formatDistance(1234, locale), /1[.,]2|1200/);
  }
  for (const locale of ['zh-tw', 'zh-hk', 'ja']) {
    assert.match(formatDistance(320, locale), /^約/);
    assert.match(formatDistance(1234, locale), /^約/);
  }
});

test('share validation rejects every raw coordinate field', () => {
  for (const field of ['lat', 'lng', 'latitude', 'longitude', 'accuracy', 'coords', 'position']) {
    assert.throws(
      () => validateShareRequest({ cell: 'wtw3sjq', accuracyM: 50, source: 'device', consentVersion: 'v1', [field]: 31.2 }),
      (error) => error.code === 'raw_coordinates_rejected',
    );
  }
  const valid = validateShareRequest({
    cell: 'wtw3sjq',
    accuracyM: 123,
    source: 'device',
    consentVersion: 'v1',
    profile: { displayName: '  Kaf  ', avatarUrl: 'https://example.com/avatar.png' },
  });
  assert.equal(valid.accuracyM, 120);
  assert.equal(valid.displayName, 'Kaf');
  assert.equal(valid.avatarUrl, 'https://example.com/avatar.png');
  assert.throws(() => validateShareRequest({ cell: '!!!!!!!', accuracyM: 10, source: 'device', consentVersion: 'v1' }), /invalid_cell/);
  assert.throws(() => validateShareRequest({
    cell: 'wtw3sjq', accuracyM: 10, source: 'device', consentVersion: 'v1',
    profile: { avatarUrl: 'data:text/html,<script>alert(1)</script>' },
  }), /invalid_avatar/);
});
