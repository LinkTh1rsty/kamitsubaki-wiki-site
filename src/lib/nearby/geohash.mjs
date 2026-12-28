// WGS84 geohash utilities for the nearby feature.
// The geohash cell is the only location representation that leaves this module.
// No function here accepts or returns raw device coordinates from the server side.

export const CELL_PRECISION = 7;
// geohash-7 is about 152.9m x 152.2m at the equator. At latitude 31.2° the
// east-west edge is about 130.7m; the cell centre is at most half the cell
// diagonal away from any point inside it (about 108m at the equator).
export const CELL_APPROX_METERS = 153;
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const BASE32_SET = new Set(BASE32.split(''));
const EARTH_RADIUS_METERS = 6371008.8;

export function isLatitude(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isLongitude(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= -180 && value <= 180;
}

export function isGeohash(value, precision = CELL_PRECISION) {
  return typeof value === 'string'
    && value.length === precision
    && [...value].every((character) => BASE32_SET.has(character));
}

export function encodeGeohash(latitude, longitude, precision = CELL_PRECISION) {
  if (!isLatitude(latitude) || !isLongitude(longitude)) throw new RangeError('geohash requires WGS84 latitude/longitude');
  if (!Number.isInteger(precision) || precision < 1 || precision > 12) throw new RangeError('unsupported geohash precision');
  let latitudeMin = -90;
  let latitudeMax = 90;
  let longitudeMin = -180;
  let longitudeMax = 180;
  let hash = '';
  let bit = 0;
  let character = 0;
  let even = true;
  while (hash.length < precision) {
    if (even) {
      const middle = (longitudeMin + longitudeMax) / 2;
      if (longitude >= middle) {
        character = (character << 1) | 1;
        longitudeMin = middle;
      } else {
        character <<= 1;
        longitudeMax = middle;
      }
    } else {
      const middle = (latitudeMin + latitudeMax) / 2;
      if (latitude >= middle) {
        character = (character << 1) | 1;
        latitudeMin = middle;
      } else {
        character <<= 1;
        latitudeMax = middle;
      }
    }
    even = !even;
    bit += 1;
    if (bit === 5) {
      hash += BASE32[character];
      bit = 0;
      character = 0;
    }
  }
  return hash;
}

export function decodeGeohashCenter(hash) {
  if (!isGeohash(hash, hash.length)) throw new RangeError('invalid geohash');
  let latitudeMin = -90;
  let latitudeMax = 90;
  let longitudeMin = -180;
  let longitudeMax = 180;
  let even = true;
  for (const character of hash) {
    const index = BASE32.indexOf(character);
    for (let mask = 16; mask >= 1; mask >>= 1) {
      if (even) {
        const middle = (longitudeMin + longitudeMax) / 2;
        if (index & mask) longitudeMin = middle;
        else longitudeMax = middle;
      } else {
        const middle = (latitudeMin + latitudeMax) / 2;
        if (index & mask) latitudeMin = middle;
        else latitudeMax = middle;
      }
      even = !even;
    }
  }
  return {
    lat: (latitudeMin + latitudeMax) / 2,
    lng: (longitudeMin + longitudeMax) / 2,
    latErr: (latitudeMax - latitudeMin) / 2,
    lngErr: (longitudeMax - longitudeMin) / 2,
  };
}

/** Return the 3x3 block of cells sharing the same precision, including the input cell. */
export function geohashNeighbors(hash) {
  const { lat, lng, latErr, lngErr } = decodeGeohashCenter(hash);
  const latitudeStep = latErr * 2;
  const longitudeStep = lngErr * 2;
  const cells = new Set();
  for (let row = -1; row <= 1; row += 1) {
    for (let column = -1; column <= 1; column += 1) {
      const latitude = Math.min(90, Math.max(-90, lat + row * latitudeStep));
      let longitude = lng + column * longitudeStep;
      if (longitude > 180) longitude -= 360;
      if (longitude < -180) longitude += 360;
      cells.add(encodeGeohash(latitude, longitude, hash.length));
    }
  }
  return [...cells];
}

/** Prefixes covering a radius. Stored prefixes are indexed for candidate lookup. */
export function prefixLengthForRadius(radiusMeters) {
  if (radiusMeters <= 500) return 6;
  if (radiusMeters <= 1000) return 5;
  return 4;
}

// D1 allows 100 bound parameters per query; the candidate query needs about a dozen others.
const MAX_CANDIDATE_PREFIXES = 80;

/** Geohash prefixes (same length) covering every point within a radius. */
export function candidatePrefixes(latitude, longitude, radiusMeters) {
  const length = prefixLengthForRadius(radiusMeters);
  const { latErr, lngErr } = decodeGeohashCenter(encodeGeohash(latitude, longitude, length));
  const latitudeStep = latErr * 2;
  const longitudeStep = lngErr * 2;
  const rowCount = Math.round(180 / latitudeStep);
  const columnCount = Math.round(360 / longitudeStep);
  const latitudeDelta = latitudeDeltaForMeters(radiusMeters);
  // Meridians converge towards the poles, so measure the width at the outer edge.
  const longitudeDelta = longitudeDeltaForMeters(Math.abs(latitude) + latitudeDelta, radiusMeters);
  const firstRow = Math.max(0, Math.floor((latitude - latitudeDelta + 90) / latitudeStep));
  const lastRow = Math.min(rowCount - 1, Math.floor((latitude + latitudeDelta + 90) / latitudeStep));
  const firstColumn = Math.floor((longitude - longitudeDelta + 180) / longitudeStep);
  const lastColumn = Math.min(firstColumn + columnCount - 1, Math.floor((longitude + longitudeDelta + 180) / longitudeStep));
  const cells = [];
  for (let row = firstRow; row <= lastRow; row += 1) {
    for (let column = firstColumn; column <= lastColumn; column += 1) {
      const center = {
        lat: -90 + (row + 0.5) * latitudeStep,
        lng: -180 + ((column + columnCount) % columnCount + 0.5) * longitudeStep,
      };
      cells.push({
        prefix: encodeGeohash(center.lat, center.lng, length),
        distance: haversineMeters({ lat: latitude, lng: longitude }, center),
      });
    }
  }
  // Only reachable close to the poles, where the closest cells matter most.
  cells.sort((left, right) => left.distance - right.distance);
  return cells.slice(0, MAX_CANDIDATE_PREFIXES).map((cell) => cell.prefix);
}

export function haversineMeters(a, b) {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const deltaLat = lat2 - lat1;
  const deltaLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(deltaLat / 2);
  const sinLng = Math.sin(deltaLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function longitudeDeltaForMeters(latitude, meters) {
  const cosine = Math.max(0.01, Math.cos((Math.max(-89.9, Math.min(89.9, latitude)) * Math.PI) / 180));
  return (meters / (EARTH_RADIUS_METERS * cosine)) * (180 / Math.PI);
}

export function latitudeDeltaForMeters(meters) {
  return (meters / EARTH_RADIUS_METERS) * (180 / Math.PI);
}
