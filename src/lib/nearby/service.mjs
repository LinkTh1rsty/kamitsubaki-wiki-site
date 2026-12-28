// Nearby service business rules. Runs unchanged on Cloudflare D1 and local
// node:sqlite. The service never accepts or stores a raw browser coordinate.
import {
  CELL_APPROX_METERS,
  candidatePrefixes,
  decodeGeohashCenter,
  haversineMeters,
  latitudeDeltaForMeters,
  longitudeDeltaForMeters,
} from './geohash.mjs';
import {
  CONSENT_VERSION,
  DEFAULT_RADIUS,
  NearbyError,
  RADIUS_OPTIONS,
  sanitizeAvatarUrl,
  sanitizeDisplayName,
  validateConsentRequest,
  validateRadius,
  validateSessionId,
  validateShareRequest,
} from './privacy.mjs';
import { DEFAULT_PRESENCE_TIMING, PRESENCE_RETENTION_SECONDS } from './presenceConfig.mjs';

export const NEARBY_DEFAULTS = Object.freeze({
  radiusOptions: RADIUS_OPTIONS,
  defaultRadius: DEFAULT_RADIUS,
  maxResults: 50,
  candidateLimit: 500,
  nearestSearchMeters: 40000,
  shareMinIntervalMs: 20_000,
  ...DEFAULT_PRESENCE_TIMING,
  sessionRetentionMs: PRESENCE_RETENTION_SECONDS * 1000,
  maxActiveSessionsPerUser: 20,
  development: false,
  handleSecret: '',
  rateLimits: Object.freeze({
    me: { windowMs: 60_000, max: 240 },
    list: { windowMs: 60_000, max: 30 },
    nearest: { windowMs: 60_000, max: 10 },
    summary: { windowMs: 60_000, max: 30 },
    share: { windowMs: 60_000, max: 12 },
    consent: { windowMs: 60_000, max: 6 },
    revokeConsent: { windowMs: 60_000, max: 12 },
    deleteShare: { windowMs: 60_000, max: 12 },
    heartbeat: { windowMs: 60_000, max: 30 },
    presenceEnd: { windowMs: 60_000, max: 10 },
  }),
});

function mergeConfig(config = {}) {
  return {
    ...NEARBY_DEFAULTS,
    ...config,
    rateLimits: { ...NEARBY_DEFAULTS.rateLimits, ...(config.rateLimits || {}) },
  };
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function assertUser(ctx) {
  const userId = ctx?.viewer?.userId;
  if (typeof userId !== 'string' || !userId) throw new NearbyError('unauthorized', 401);
  return userId;
}

function requireDb(db) {
  if (!db) throw new NearbyError('not_configured', 503);
}

/** Stable public fallback name that does not reveal the account identifier. */
export function fallbackDisplayName(userId) {
  let hash = 2166136261;
  for (const character of String(userId)) {
    hash ^= character.codePointAt(0) || 0;
    hash = Math.imul(hash, 16777619);
  }
  const code = (hash >>> 0).toString(36).slice(0, 6).padStart(6, '0');
  return `Observer-${code}`;
}

const HANDLE_PREFIX = 'n_';
const HANDLE_SALT = 'kamitsubaki-nearby-public-handle-v1';
const UPDATE_CONSENT = `ON CONFLICT(user_id) DO UPDATE SET version = excluded.version, granted = excluded.granted,
  updated_at = MAX(excluded.updated_at, nearby_consents.updated_at + 1)`;
const SAVE_CONSENT = `INSERT INTO nearby_consents (user_id, version, granted, updated_at) VALUES (?, ?, ?, ?) ${UPDATE_CONSENT}`;
const GRANT_CONSENT = `INSERT INTO nearby_consents (user_id, version, granted, updated_at)
  SELECT ?, ?, 1, ? WHERE (SELECT updated_at FROM nearby_consents WHERE user_id = ?) IS ?
  ${UPDATE_CONSENT} RETURNING *`;
const DELETE_SHARE = 'DELETE FROM nearby_shares WHERE user_id = ?';

function handleFromDigest(bytes) {
  return `${HANDLE_PREFIX}${[...new Uint8Array(bytes)].slice(0, 12).map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function displayNameFrom(row) {
  return sanitizeDisplayName(row.display_name) || fallbackDisplayName(row.user_id);
}

function safeAvatar(value) {
  try {
    return sanitizeAvatarUrl(value);
  } catch {
    return null;
  }
}

function publicShare(row, { includeProfile = true } = {}) {
  const center = decodeGeohashCenter(row.cell);
  const share = {
    cell: row.cell,
    center: { lat: center.lat, lng: center.lng },
    accuracyM: Number(row.accuracy_m),
    source: row.source,
    consentVersion: row.consent_version,
    updatedAt: iso(Number(row.updated_at)),
    approximate: true,
    cellApproxMeters: CELL_APPROX_METERS,
  };
  if (includeProfile) {
    share.profile = {
      displayName: displayNameFrom(row),
      avatarUrl: safeAvatar(row.avatar_url),
    };
  }
  return share;
}

function itemFrom(row, { selfCenter, online }) {
  const center = decodeGeohashCenter(row.cell);
  const distanceM = haversineMeters(selfCenter, center);
  const item = {
    displayName: displayNameFrom(row),
    avatarUrl: safeAvatar(row.avatar_url),
    online,
    cell: row.cell,
    center: { lat: center.lat, lng: center.lng },
    accuracyM: Number(row.accuracy_m),
    source: row.source,
    updatedAt: iso(Number(row.updated_at)),
    distanceM: Math.max(0, Math.round(distanceM)),
    approximate: true,
    isSelf: false,
  };
  Object.defineProperty(item, '_userId', { value: row.user_id, enumerable: false });
  return item;
}

export function createNearbyService({ db, auth = null, now = () => Date.now(), config = {} } = {}) {
  const settings = mergeConfig(config);
  const handleCache = new Map();

  async function publicHandle(userId) {
    if (handleCache.has(userId)) return handleCache.get(userId);
    const secret = settings.handleSecret || HANDLE_SALT;
    const input = new TextEncoder().encode(`${secret}:${userId}`);
    let handle;
    if (globalThis.crypto?.subtle) {
      try {
        handle = handleFromDigest(await crypto.subtle.digest('SHA-256', input));
      } catch {
        handle = null;
      }
    }
    if (!handle) {
      let hash = 2166136261;
      for (const byte of input) {
        hash ^= byte;
        hash = Math.imul(hash, 16777619);
      }
      handle = `${HANDLE_PREFIX}${(hash >>> 0).toString(16).padStart(8, '0')}`;
    }
    handleCache.set(userId, handle);
    return handle;
  }

  async function countOnline(at = now()) {
    requireDb(db);
    const row = await db.first(
      'SELECT COUNT(DISTINCT user_id) AS count FROM nearby_presence WHERE ended_at IS NULL AND last_seen_at > ?',
      [at - settings.presenceTimeoutSeconds * 1000],
    );
    return Number(row?.count || 0);
  }

  async function onlineUserIds(at = now()) {
    requireDb(db);
    const rows = await db.all(
      'SELECT DISTINCT user_id FROM nearby_presence WHERE ended_at IS NULL AND last_seen_at > ?',
      [at - settings.presenceTimeoutSeconds * 1000],
    );
    return new Set(rows.map((row) => row.user_id));
  }

  async function hasActiveSession(userId, at = now()) {
    const rows = await db.all(
      'SELECT 1 AS active FROM nearby_presence WHERE user_id = ? AND ended_at IS NULL AND last_seen_at > ? LIMIT 1',
      [userId, at - settings.presenceTimeoutSeconds * 1000],
    );
    return rows.length > 0;
  }

  async function maybeCleanupRateLimits(at) {
    if (Math.random() > 0.02) return;
    await db.run('DELETE FROM nearby_rate_limits WHERE window_start < ?', [at - 60 * 60 * 1000]);
  }

  async function consumeRateLimit(ctx, action) {
    const limits = settings.rateLimits[action];
    if (!limits) return;
    requireDb(db);
    const at = now();
    const subject = ctx?.viewer?.userId || ctx?.clientKey || 'anonymous';
    const bucket = `${action}:${subject}`;
    const cutoff = at - limits.windowMs;
    const bucketState = await db.first(
      `INSERT INTO nearby_rate_limits (bucket, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(bucket) DO UPDATE SET
         window_start = CASE WHEN nearby_rate_limits.window_start <= ? THEN excluded.window_start ELSE nearby_rate_limits.window_start END,
         count = CASE WHEN nearby_rate_limits.window_start <= ? THEN 1 ELSE nearby_rate_limits.count + 1 END
       WHERE nearby_rate_limits.window_start <= ? OR nearby_rate_limits.count < ?
       RETURNING count`,
      [bucket, at, cutoff, cutoff, cutoff, limits.max],
    );
    if (!bucketState) {
      const row = await db.first('SELECT window_start FROM nearby_rate_limits WHERE bucket = ?', [bucket]);
      const retryAfterSeconds = row ? Math.max(1, Math.ceil((Number(row.window_start) - cutoff) / 1000)) : 1;
      throw new NearbyError('rate_limited', 429, { retryAfterSeconds });
    }
    if (Number(bucketState.count) === 1) await maybeCleanupRateLimits(at);
  }

  async function getShareRow(userId) {
    return db.first('SELECT * FROM nearby_shares WHERE user_id = ?', [userId]);
  }

  async function getConsentRow(userId) {
    return db.first('SELECT * FROM nearby_consents WHERE user_id = ?', [userId]);
  }

  function consentShape(row) {
    return row
      ? { granted: Number(row.granted) === 1, version: row.version, updatedAt: iso(Number(row.updated_at)) }
      : { granted: false, version: null, updatedAt: null };
  }

  function publicConfig() {
    return {
      serverTime: iso(now()),
      radiusOptions: [...settings.radiusOptions],
      defaultRadius: settings.defaultRadius,
      cellApproxMeters: CELL_APPROX_METERS,
      heartbeatSeconds: settings.heartbeatSeconds,
      presenceTimeoutSeconds: settings.presenceTimeoutSeconds,
      consentVersion: CONSENT_VERSION,
    };
  }

  /** Candidate rows for a radius around an owned share row. */
  async function nearbyCandidates(selfRow, radius, {nearestAt, onlineOnly = false} = {}) {
    const center = decodeGeohashCenter(selfRow.cell);
    const prefixes = candidatePrefixes(center.lat, center.lng, radius);
    const prefixLength = prefixes[0].length;
    const prefixColumn = `prefix${prefixLength}`;
    const latitudeDelta = latitudeDeltaForMeters(radius) * 1.15 + 0.002;
    const longitudeDelta = longitudeDeltaForMeters(center.lat, radius) * 1.15 + 0.002;
    const latitudeMin = Math.max(-90, center.lat - latitudeDelta);
    const latitudeMax = Math.min(90, center.lat + latitudeDelta);
    let longitudeMin = center.lng - longitudeDelta;
    let longitudeMax = center.lng + longitudeDelta;
    let longitudeCondition = 'center_lng BETWEEN ? AND ?';
    let longitudeParams;
    if (longitudeMin < -180) {
      // The query box crosses the antimeridian; use two wrapped ranges instead
      // of a single min>max BETWEEN that can never match.
      longitudeMin += 360;
      longitudeCondition = '(center_lng BETWEEN ? AND 180 OR center_lng BETWEEN -180 AND ?)';
      longitudeParams = [longitudeMin, longitudeMax];
    } else if (longitudeMax > 180) {
      longitudeMax -= 360;
      longitudeCondition = '(center_lng BETWEEN ? AND 180 OR center_lng BETWEEN -180 AND ?)';
      longitudeParams = [longitudeMin, longitudeMax];
    } else {
      longitudeParams = [longitudeMin, longitudeMax];
    }
    const placeholders = prefixes.map(() => '?').join(',');
    const rankNearest = nearestAt !== undefined;
    const presenceSql = `EXISTS (SELECT 1 FROM nearby_presence
      WHERE nearby_presence.user_id = nearby_shares.user_id AND ended_at IS NULL AND last_seen_at > ?)`;
    const activeSince = nearestAt - settings.presenceTimeoutSeconds * 1000;
    const order = rankNearest
      ? 'ABS(center_lat - ?) + MIN(ABS(center_lng - ?), 360 - ABS(center_lng - ?)) * ?, user_id'
      : 'updated_at DESC';
    const rows = await db.all(
      `SELECT * ${rankNearest ? `, ${presenceSql} AS is_online` : ''} FROM nearby_shares
       WHERE ${prefixColumn} IN (${placeholders})
         AND user_id <> ?
         AND center_lat BETWEEN ? AND ?
         AND ${longitudeCondition}
         ${rankNearest && onlineOnly ? `AND ${presenceSql}` : ''}
       ORDER BY ${order}
       LIMIT ?`,
      [
        ...(rankNearest ? [activeSince] : []), ...prefixes, selfRow.user_id, latitudeMin, latitudeMax,
        ...longitudeParams, ...(rankNearest && onlineOnly ? [activeSince] : []),
        ...(rankNearest ? [center.lat, center.lng, center.lng, Math.cos(center.lat * Math.PI / 180)] : []),
        settings.candidateLimit,
      ],
    );
    return { rows, center, truncated: rows.length >= settings.candidateLimit };
  }

  return {
    settings,
    async authenticate(request) {
      if (!auth?.authenticate) return null;
      return auth.authenticate(request);
    },

    async me(ctx) {
      const userId = assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, 'me');
      const at = now();
      const [shareRow, consentRow] = await Promise.all([getShareRow(userId), getConsentRow(userId)]);
      const viewer = ctx.viewer || {};
      return {
        viewer: {
          id: userId,
          displayName: sanitizeDisplayName(viewer.displayName) || null,
          avatarUrl: safeAvatar(viewer.avatarUrl),
        },
        share: shareRow ? publicShare(shareRow) : null,
        consent: consentShape(consentRow),
        presence: { onlineSession: await hasActiveSession(userId, at) },
        region: ctx.region || { source: 'unknown', country: null },
        globalOnline: await countOnline(at),
        config: publicConfig(),
        development: Boolean(settings.development),
      };
    },

    async saveConsent(ctx, body) {
      const userId = assertUser(ctx);
      requireDb(db);
      const consent = validateConsentRequest(body);
      const at = now();
      if (consent.granted) {
        const previous = await getConsentRow(userId);
        await consumeRateLimit(ctx, 'consent');
        const saved = await db.first(GRANT_CONSENT, [userId, consent.consentVersion, at, userId, previous?.updated_at ?? null]);
        if (!saved) throw new NearbyError('consent_required', 409);
        return { consent: consentShape(saved), serverTime: iso(at) };
      } else {
        await consumeRateLimit(ctx, 'revokeConsent');
        await db.batch([
          [SAVE_CONSENT, [userId, consent.consentVersion, 0, at]],
          [DELETE_SHARE, [userId]],
        ]);
      }
      return { consent: { granted: consent.granted, version: consent.consentVersion, updatedAt: iso(at) }, serverTime: iso(at) };
    },

    async updateShare(ctx, body) {
      const userId = assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, 'share');
      const consentRow = await getConsentRow(userId);
      if (Number(consentRow?.granted) !== 1 || consentRow.version !== CONSENT_VERSION) {
        throw new NearbyError('consent_required', 409);
      }
      const shareBody = body && typeof body === 'object' && !Array.isArray(body) ? {...body} : body;
      if (shareBody && typeof shareBody === 'object' && !Array.isArray(shareBody)) delete shareBody.profile;
      const parsed = validateShareRequest(shareBody);
      const at = now();
      const center = decodeGeohashCenter(parsed.cell);
      const displayName = sanitizeDisplayName(ctx.viewer?.displayName) || fallbackDisplayName(userId);
      const avatarUrl = safeAvatar(ctx.viewer?.avatarUrl);
      // A grant's timestamp distinguishes a new grant from a withdrawn one at the same policy version.
      const saved = await db.first(
        `INSERT INTO nearby_shares
          (user_id, cell, prefix4, prefix5, prefix6, center_lat, center_lng, accuracy_m, source,
           consent_version, display_name, avatar_url, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM nearby_consents WHERE user_id = ? AND granted = 1 AND version = ? AND updated_at = ?)
         ON CONFLICT(user_id) DO UPDATE SET
           cell = excluded.cell,
           prefix4 = excluded.prefix4,
           prefix5 = excluded.prefix5,
           prefix6 = excluded.prefix6,
           center_lat = excluded.center_lat,
           center_lng = excluded.center_lng,
           accuracy_m = excluded.accuracy_m,
           source = excluded.source,
           consent_version = excluded.consent_version,
           display_name = excluded.display_name,
           avatar_url = excluded.avatar_url,
           updated_at = excluded.updated_at
         WHERE nearby_shares.updated_at <= ?
         RETURNING *`,
        [
          userId,
          parsed.cell,
          parsed.cell.slice(0, 4),
          parsed.cell.slice(0, 5),
          parsed.cell.slice(0, 6),
          center.lat,
          center.lng,
          parsed.accuracyM,
          parsed.source,
          parsed.consentVersion,
          displayName,
          avatarUrl,
          at,
          at,
          userId,
          parsed.consentVersion,
          consentRow.updated_at,
          at - settings.shareMinIntervalMs,
        ],
      );
      if (saved) return { share: publicShare(saved), throttled: false, serverTime: iso(at), config: publicConfig() };
      const current = await db.first(
        `SELECT s.* FROM nearby_shares AS s JOIN nearby_consents AS c ON c.user_id = s.user_id
         WHERE s.user_id = ? AND c.granted = 1 AND c.version = ? AND c.updated_at = ?`,
        [userId, parsed.consentVersion, consentRow.updated_at],
      );
      if (!current) throw new NearbyError('consent_required', 409);
      if (current.cell === parsed.cell) {
        return { share: publicShare(current), throttled: true, serverTime: iso(at), config: publicConfig() };
      }
      throw new NearbyError('rate_limited', 429, {
        retryAfterSeconds: Math.max(1, Math.ceil((settings.shareMinIntervalMs - (at - Number(current.updated_at))) / 1000)),
      });
    },

    async deleteShare(ctx, { revokeConsent = false } = {}) {
      const userId = assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, revokeConsent ? 'revokeConsent' : 'deleteShare');
      const at = now();
      if (revokeConsent) {
        await db.batch([
          [SAVE_CONSENT, [userId, CONSENT_VERSION, 0, at]],
          [DELETE_SHARE, [userId]],
        ]);
      } else {
        await db.run(DELETE_SHARE, [userId]);
      }
      return { ok: true, share: null, serverTime: iso(at) };
    },

    /** Account deletion hook: removes every nearby record belonging to the account. */
    async deleteAccountData(ctx) {
      const userId = assertUser(ctx);
      requireDb(db);
      await db.batch([
        [DELETE_SHARE, [userId]],
        ['DELETE FROM nearby_consents WHERE user_id = ?', [userId]],
        ['DELETE FROM nearby_presence WHERE user_id = ?', [userId]],
      ]);
      return { ok: true, serverTime: iso(now()) };
    },

    async listNearby(ctx, query = {}) {
      const userId = assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, 'list');
      const at = now();
      const radius = query.radius == null ? settings.defaultRadius : validateRadius(query.radius);
      const onlineOnly = query.onlineOnly === true || query.onlineOnly === '1' || query.onlineOnly === 'true';
      const selfRow = await getShareRow(userId);
      const globalOnline = await countOnline(at);
      if (!selfRow) {
        return {
          items: [],
          total: 0,
          truncated: false,
          radius,
          scope: null,
          onlineCount: 0,
          globalOnline,
          serverTime: iso(at),
          presenceTimeoutSeconds: settings.presenceTimeoutSeconds,
          reason: 'no_self_share',
        };
      }
      const { rows, center, truncated } = await nearbyCandidates(selfRow, radius);
      const online = await onlineUserIds(at);
      const matched = [];
      for (const row of rows) {
        const item = itemFrom(row, { selfCenter: center, online: online.has(row.user_id) });
        if (item.distanceM > radius) continue;
        if (onlineOnly && !item.online) continue;
        matched.push(item);
      }
      matched.sort((left, right) => left.distanceM - right.distanceM || left.displayName.localeCompare(right.displayName));
      const onlineCount = matched.reduce((count, item) => count + (item.online ? 1 : 0), 0);
      const visible = matched.slice(0, settings.maxResults);
      for (const item of visible) item.id = await publicHandle(item._userId);
      return {
        items: visible,
        total: matched.length,
        truncated: truncated || matched.length > settings.maxResults,
        radius,
        scope: { center: { lat: center.lat, lng: center.lng }, cell: selfRow.cell },
        onlineCount,
        globalOnline,
        serverTime: iso(at),
        presenceTimeoutSeconds: settings.presenceTimeoutSeconds,
      };
    },

    async nearest(ctx, query = {}) {
      const userId = assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, 'nearest');
      const at = now();
      const radius = query.radius == null ? settings.defaultRadius : validateRadius(query.radius);
      const onlineOnly = query.onlineOnly === true || query.onlineOnly === '1' || query.onlineOnly === 'true';
      const selfRow = await getShareRow(userId);
      const globalOnline = await countOnline(at);
      if (!selfRow) {
        return {
          item: null,
          outsideRadius: false,
          radius,
          reason: 'no_self_share',
          onlineCount: 0,
          globalOnline,
          serverTime: iso(at),
        };
      }
      const { rows, center: selfCenter } = await nearbyCandidates(selfRow, settings.nearestSearchMeters, {nearestAt: at, onlineOnly});
      const candidates = [];
      for (const row of rows) {
        const item = itemFrom(row, { selfCenter, online: Boolean(row.is_online) });
        if (item.distanceM > settings.nearestSearchMeters) continue;
        candidates.push(item);
      }
      candidates.sort((left, right) => left.distanceM - right.distanceM || left.displayName.localeCompare(right.displayName));
      const nearest = candidates[0] || null;
      if (nearest) nearest.id = await publicHandle(nearest._userId);
      return {
        item: nearest,
        outsideRadius: Boolean(nearest && nearest.distanceM > radius),
        radius,
        reason: nearest ? null : 'no_candidates',
        onlineCount: candidates.reduce((count, item) => count + (item.distanceM <= radius && item.online ? 1 : 0), 0),
        globalOnline,
        serverTime: iso(at),
      };
    },

    async summary(ctx, query = {}) {
      assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, 'summary');
      const at = now();
      const radius = query.radius == null ? settings.defaultRadius : validateRadius(query.radius);
      const userId = ctx.viewer.userId;
      const selfRow = await getShareRow(userId);
      let nearbyOnline = 0;
      if (selfRow) {
        const { rows, center } = await nearbyCandidates(selfRow, radius);
        const online = await onlineUserIds(at);
        for (const row of rows) {
          if (!online.has(row.user_id)) continue;
          const distance = haversineMeters(center, decodeGeohashCenter(row.cell));
          if (distance <= radius) nearbyOnline += 1;
        }
      }
      return {
        globalOnline: await countOnline(at),
        nearbyOnline,
        timeoutSeconds: settings.presenceTimeoutSeconds,
        serverTime: iso(at),
      };
    },

    async heartbeat(ctx, body) {
      const userId = assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, 'heartbeat');
      const sessionId = validateSessionId(body?.sessionId);
      const at = now();
      const existing = await db.first('SELECT user_id,last_seen_at FROM nearby_presence WHERE session_id = ?', [sessionId]);
      if (existing && existing.user_id !== userId) throw new NearbyError('invalid_session', 403);
      const active = await db.all(
        'SELECT session_id FROM nearby_presence WHERE user_id = ? AND ended_at IS NULL AND last_seen_at > ? ORDER BY last_seen_at ASC',
        [userId, at - settings.presenceTimeoutSeconds * 1000],
      );
      if (!existing && active.length >= settings.maxActiveSessionsPerUser) {
        const oldest = active[0];
        if (oldest) await db.run('UPDATE nearby_presence SET ended_at = ? WHERE session_id = ?', [at, oldest.session_id]);
      }
      const updated = await db.run(
        `INSERT INTO nearby_presence (session_id, user_id, started_at, last_seen_at, ended_at)
         VALUES (?, ?, ?, ?, NULL)
         ON CONFLICT(session_id) DO UPDATE SET last_seen_at = excluded.last_seen_at, ended_at = NULL
         WHERE nearby_presence.user_id = excluded.user_id`,
        [sessionId, userId, at, at],
      );
      if (updated.changes === 0) throw new NearbyError('invalid_session', 403);
      if (!existing || Math.floor(existing.last_seen_at / 300000) !== Math.floor(at / 300000)) {
        await db.run(`DELETE FROM nearby_presence WHERE session_id IN (
          SELECT session_id FROM nearby_presence WHERE last_seen_at < ? ORDER BY last_seen_at LIMIT 100
        )`, [at - settings.sessionRetentionMs]);
      }
      return {
        ok: true,
        globalOnline: await countOnline(at),
        timeoutSeconds: settings.presenceTimeoutSeconds,
        intervalSeconds: settings.heartbeatSeconds,
        serverTime: iso(at),
      };
    },

    async endPresence(ctx, body) {
      const userId = assertUser(ctx);
      requireDb(db);
      await consumeRateLimit(ctx, 'presenceEnd');
      const sessionId = validateSessionId(body?.sessionId);
      const at = now();
      await db.run(
        'UPDATE nearby_presence SET ended_at = ? WHERE session_id = ? AND user_id = ? AND ended_at IS NULL',
        [at, sessionId, userId],
      );
      return { ok: true, serverTime: iso(at) };
    },
  };
}
