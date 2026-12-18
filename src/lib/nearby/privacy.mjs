// Privacy boundary for nearby sharing.
// Raw browser coordinates are only used inside `quantizeToCell`; everything
// exported to callers (requests, storage, UI) is a geohash cell and its centre.

import { CELL_PRECISION, decodeGeohashCenter, encodeGeohash, isGeohash, isLatitude, isLongitude } from './geohash.mjs';

export const CONSENT_VERSION = 'v1';
export const SHARE_SOURCES = Object.freeze(['device', 'manual']);
export const RADIUS_OPTIONS = Object.freeze([100, 500, 1000, 10000]);
export const DEFAULT_RADIUS = 1000;
// Fields that would leak a raw coordinate are explicitly rejected instead of
// being silently ignored, so a client bug cannot become a storage bug.
const FORBIDDEN_RAW_FIELDS = Object.freeze(['lat', 'lng', 'lon', 'latitude', 'longitude', 'accuracy', 'coords', 'coordinates', 'position']);

export class NearbyError extends Error {
  constructor(code, status = 400, extra = {}) {
    super(code);
    this.name = 'NearbyError';
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertNoRawCoordinates(input) {
  if (!isPlainObject(input)) throw new NearbyError('invalid_request');
  for (const key of Object.keys(input)) {
    if (FORBIDDEN_RAW_FIELDS.includes(key.toLowerCase())) throw new NearbyError('raw_coordinates_rejected');
  }
}

/** Turn a WGS84 point into a stable cell. The same point always yields the same cell. */
export function quantizeToCell(point, { precision = CELL_PRECISION } = {}) {
  const latitude = Number(point?.latitude ?? point?.lat);
  const longitude = Number(point?.longitude ?? point?.lng);
  if (!isLatitude(latitude) || !isLongitude(longitude)) throw new NearbyError('invalid_coordinates');
  const cell = encodeGeohash(latitude, longitude, precision);
  const center = decodeGeohashCenter(cell);
  return { cell, center: { lat: center.lat, lng: center.lng }, precision };
}

export function sanitizeAccuracy(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return Math.min(100000, Math.round(numeric / 10) * 10);
}

export function sanitizeDisplayName(value) {
  if (typeof value !== 'string') return '';
  // Control characters, bidi overrides and line breaks are not display names.
  const cleaned = value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  return [...cleaned].slice(0, 40).join('');
}

export function sanitizeAvatarUrl(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new NearbyError('invalid_avatar');
  const trimmed = value.trim();
  if (trimmed.length > 500) throw new NearbyError('invalid_avatar');
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('\\') || /[\u0000-\u0020]/.test(trimmed)) throw new NearbyError('invalid_avatar');
    return trimmed;
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new NearbyError('invalid_avatar');
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new NearbyError('invalid_avatar');
  return url.toString();
}

/** Strict request body for a share update. Unknown keys are rejected. */
export function validateShareRequest(body) {
  assertNoRawCoordinates(body);
  const allowed = new Set(['cell', 'accuracyM', 'source', 'consentVersion', 'profile']);
  for (const key of Object.keys(body)) if (!allowed.has(key)) throw new NearbyError('invalid_request');
  if (!isGeohash(body.cell, CELL_PRECISION)) throw new NearbyError('invalid_cell');
  const source = body.source === 'manual' ? 'manual' : body.source === 'device' ? 'device' : null;
  if (!source) throw new NearbyError('invalid_source');
  if (body.consentVersion !== CONSENT_VERSION) throw new NearbyError('consent_version_mismatch');
  const profile = body.profile == null ? {} : body.profile;
  if (!isPlainObject(profile)) throw new NearbyError('invalid_profile');
  for (const key of Object.keys(profile)) if (!['displayName', 'avatarUrl'].includes(key)) throw new NearbyError('invalid_profile');
  return {
    cell: body.cell,
    accuracyM: sanitizeAccuracy(body.accuracyM),
    source,
    consentVersion: CONSENT_VERSION,
    displayName: sanitizeDisplayName(profile.displayName),
    avatarUrl: sanitizeAvatarUrl(profile.avatarUrl),
  };
}

export function validateConsentRequest(body) {
  assertNoRawCoordinates(body);
  const allowed = new Set(['granted', 'consentVersion']);
  for (const key of Object.keys(body)) if (!allowed.has(key)) throw new NearbyError('invalid_request');
  if (body.consentVersion !== CONSENT_VERSION) throw new NearbyError('consent_version_mismatch');
  if (typeof body.granted !== 'boolean') throw new NearbyError('invalid_request');
  return { granted: body.granted, consentVersion: CONSENT_VERSION };
}

export function validateRadius(value) {
  const numeric = Number(value);
  if (!RADIUS_OPTIONS.includes(numeric)) throw new NearbyError('invalid_radius');
  return numeric;
}

export function validateSessionId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(value)) throw new NearbyError('invalid_session');
  return value;
}

export function distanceBucket(meters) {
  if (!Number.isFinite(meters) || meters < 0) return 'unknown';
  if (meters < 150) return 'near-100m';
  if (meters < 1000) return 'under-1km';
  return 'km';
}

// The displayed precision must not imply more accuracy than the cell has:
// below 150m we only say "about a 100m cell", below 1km we round to 10m, and
// above 1km we keep one decimal (0.1km). Never render "3m" or "0m".
export function formatDistance(meters, locale = 'zh') {
  const bucket = distanceBucket(meters);
  if (bucket === 'near-100m') {
    return ({
      zh: '很近，约 100 米级',
      'zh-tw': '很近，約 100 公尺級',
      'zh-hk': '很近，約 100 米級',
      ja: 'ごく近く（約100m単位）',
      en: 'Very close · about a 100 m cell',
    })[locale] || '很近，约 100 米级';
  }
  if (bucket === 'under-1km') {
    const rounded = Math.max(10, Math.round(meters / 10) * 10);
    const value = String(rounded);
    if (locale === 'en') return `About ${value} m`;
    return locale === 'zh-tw' || locale === 'ja' ? `約 ${value}m` : `约 ${value}m`;
  }
  const kilometers = Math.round(meters / 100) / 10;
  const value = kilometers >= 100 ? String(Math.round(kilometers)) : kilometers.toFixed(1);
  if (locale === 'en') return `About ${value} km`;
  return locale === 'zh-tw' || locale === 'ja' ? `約 ${value}km` : `约 ${value}km`;
}

export function isOnlineThreshold(now, lastSeenAt, timeoutSeconds) {
  return Number.isFinite(lastSeenAt) && lastSeenAt > now - timeoutSeconds * 1000;
}

export { CELL_PRECISION, decodeGeohashCenter, encodeGeohash, isGeohash };
