import { CHINA_GROUP_REGIONS, GROUP_LOCALES, GROUP_PLATFORMS, GROUP_REPORT_REASONS, GROUP_SCOPES, GROUP_SIZE_TIERS, GROUP_SUBMISSION_KINDS, GROUP_TAGS,
  GroupValidationError, isGroupCountry, isGroupSubdivision, isValidGroupTag, normalizeGroupTag, normalizeGroupTags, validateCommunityGroup } from '../communityGroupsSchema.mjs';
import { convertChineseValue } from '../traditionalChinese.mjs';
import { communityGroupsCopy } from '../communityGroupsCopy.mjs';
import { NearbyError } from '../nearby/privacy.mjs';

const publicFields = {
  sourceLocale: 'source_locale', name: 'name', summary: 'summary', translations: 'translations_json',
  platform: 'platform', groupCode: 'group_code', inviteUrl: 'invite_url', joinMode: 'join_mode',
  joinPrompt: 'join_prompt', scope: 'scope', locationPrecision: 'location_precision', country: 'country',
  subdivisionCode: 'subdivision_code', subdivision: 'subdivision', cityId: 'city_id', city: 'city',
  avatarUrl: 'avatar_url', tags: 'tags_json', relatedEntities: 'related_entities_json', sizeTier: 'size_tier',
};
const columns = Object.values(publicFields);
const jsonFields = new Set(['translations_json', 'tags_json', 'related_entities_json']);
const placeholders = values => values.map(() => '?').join(', ');
const jsonValues = payload => Object.entries(publicFields).map(([key, column]) =>
  jsonFields.has(column) ? JSON.stringify(payload[key]) : payload[key]);
const active = "status IN ('published', 'stale')";
const day = 86400000;
const reportWindow = 14 * day;
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const idempotencyKeyPattern = /^[a-zA-Z0-9_.:-]{8,128}$/;
export const IDEMPOTENT_REPLAY = Symbol('communityGroups.idempotentReplay');
export const isIdempotentReplay = value => Boolean(value && value[IDEMPOTENT_REPLAY]);
const dateString = millis => millis == null ? null : new Date(millis).toISOString();
const bounded = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const fault = (code, status = 400, extra) => { throw new NearbyError(code, status, extra); };
const canEdit = status => ['draft', 'changes', 'withdrawn'].includes(status);

function markIdempotentReplay(value) {
  Object.defineProperty(value, IDEMPOTENT_REPLAY, { value: true, enumerable: false });
  return value;
}

async function deriveIdempotentRevisionId(userId, idempotencyKey) {
  const bytes = new TextEncoder().encode(`community-group-submission:${userId}:${idempotencyKey}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return `idem_${hex.slice(0, 32)}`;
}

function publicGroup(row) {
  const fields = Object.fromEntries(Object.entries(publicFields).map(([name, column]) =>
    [name, jsonFields.has(column) ? JSON.parse(row[column]) : row[column]]));
  return {id: row.id, status: row.status, ...fields, staleHint: row.status === 'stale' || row.recent_reports >= 3,
    verifiedAt: dateString(row.verified_at), updatedAt: dateString(row.updated_at)};
}
function privateRevision(row, admin) {
  return {id: row.id, groupId: row.group_id, submissionKind: row.submission_kind, payload: JSON.parse(row.payload_json),
    version: row.version, status: row.status, consentConfirmed: Boolean(row.consent_confirmed),
    createdAt: dateString(row.created_at), updatedAt: dateString(row.updated_at), submittedAt: dateString(row.submitted_at),
    ...(admin ? {reviewContact: row.review_contact, ownershipProof: row.ownership_proof} : {})};
}
function draftPayload(value) {
  const payload = value && typeof value === 'object' ? value : {};
  const result = Object.fromEntries(Object.keys(publicFields).filter(key => typeof payload[key] === 'string')
    .map(key => [key, bounded(payload[key], 2048)]));
  result.tags = normalizeGroupTags(payload.tags, { strict: false });
  result.relatedEntities = (Array.isArray(payload.relatedEntities) ? payload.relatedEntities : [])
    .filter(id => typeof id === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(id)).slice(0, 16);
  result.translations = Object.fromEntries(GROUP_LOCALES.filter(locale => payload.translations?.[locale]).map(locale => [
    locale, Object.fromEntries(['name', 'summary', 'joinPrompt'].map(key => [key, bounded(payload.translations[locale][key], 280)])),
  ]));
  return result;
}
function searchFilter(query) {
  const clauses = [active], args = [];
  const q = bounded(query.get('q'), 140).normalize('NFKC').toLowerCase();
  const country = query.get('country');
  const subdivision = query.get('subdivisionCode');
  const chinaMap = query.get('chinaMap') === '1';
  if (country && !isGroupCountry(country)) fault('invalid_filter');
  if (country === 'CN' && chinaMap && !subdivision && !q) {
    clauses.push(`country IN (${placeholders(CHINA_GROUP_REGIONS)})`);
    args.push(...CHINA_GROUP_REGIONS);
  } else if (country && (!q || subdivision || chinaMap && CHINA_GROUP_REGIONS.includes(country) && country !== 'CN')) {
    clauses.push('country = ?');
    args.push(country);
  }
  const regionGroup = (query.get('regionGroup') || '').trim();
  if (regionGroup) {
    if (regionGroup === 'cn') {
      clauses.push(`scope <> 'online' AND country IN (${placeholders(CHINA_GROUP_REGIONS)})`);
      args.push(...CHINA_GROUP_REGIONS);
    } else if (regionGroup === 'jp') {
      clauses.push(`scope <> 'online' AND country = 'JP'`);
    } else if (regionGroup === 'overseas') {
      clauses.push(`scope <> 'online' AND country <> '' AND country NOT IN (${placeholders([...CHINA_GROUP_REGIONS, 'JP'])})`);
      args.push(...CHINA_GROUP_REGIONS, 'JP');
    } else if (regionGroup === 'cross_region') {
      clauses.push(`(scope = 'online' OR country = '')`);
    } else {
      fault('invalid_filter');
    }
  }
  const filters = [
    ['subdivisionCode', 'subdivision_code', isGroupSubdivision],
    ['cityId', 'city_id', value => /^[A-Za-z0-9_.:-]{1,120}$/.test(value)],
    ['platform', 'platform', value => GROUP_PLATFORMS.includes(value)],
    ['scope', 'scope', value => GROUP_SCOPES.includes(value)],
    ['sizeTier', 'size_tier', value => GROUP_SIZE_TIERS.includes(value)],
    ['tag', '(SELECT value FROM json_each(tags_json) WHERE lower(value) = lower(?) LIMIT 1)', isValidGroupTag],
  ];
  for (const [key, column, valid] of filters) {
    const value = query.get(key);
    if (!value) continue;
    if (!valid(value)) fault('invalid_filter');
    if (key === 'tag') {
      clauses.push(`${column} IS NOT NULL`);
      args.push(normalizeGroupTag(value));
    } else {
      clauses.push(`${column} = ?`);
      args.push(value);
    }
  }
  if (q) {
    if (/^\d{5,12}$|^@[a-z0-9_]{5,32}$/.test(q)) {
      clauses.push('lower(group_code) = ?');
      args.push(q);
    } else {
      const tags = GROUP_TAGS.filter(tag => tag.includes(q) ||
        GROUP_LOCALES.some(locale => (communityGroupsCopy(locale)[tag] || '').toLowerCase().includes(q)));
      const forms = /[\u3400-\u9fff]/.test(q)
        ? [...new Set([q, ...['zh', 'zh-tw', 'zh-hk'].map(locale => convertChineseValue(q, locale))])] : [q];
      const text = "lower(name || ' ' || summary || ' ' || city || ' ' || subdivision || ' ' || ifnull((SELECT group_concat(json_extract(value, '$.name'), ' ') FROM json_each(translations_json)), ''))";
      // Use instr with bound values so punctuation and SQL wildcard characters stay literal.
      const matches = [
        'lower(group_code) = ?',
        ...forms.map(() => `instr(${text}, ?) > 0`),
        ...forms.map(() => `EXISTS (SELECT 1 FROM json_each(tags_json) WHERE instr(lower(value), ?) > 0)`),
      ];
      if (tags.length) matches.push(`EXISTS (SELECT 1 FROM json_each(tags_json) WHERE value IN (${placeholders(tags)}))`);
      clauses.push('(' + matches.join(' OR ') + ')');
      args.push(q, ...forms, ...forms, ...tags);
    }
  }
  return [clauses.join(' AND '), args];
}
function integer(query, key, fallback, max) {
  const raw = query.get(key);
  return /^\d+$/.test(raw || '') ? Math.min(Number(raw), max) : fallback;
}

export function createCommunityGroupsService({ db, now = Date.now }) {
  const selectedFields = ['id', 'status', ...columns, 'verified_at', 'updated_at'].join(', ');
  const recentReports = `(SELECT count(DISTINCT client_hash) FROM community_group_reports
        WHERE group_id = community_groups.id AND created_at > ?) AS recent_reports`;
  const groupItem = async (id, publishedOnly = true) => db.first(
    `SELECT ${selectedFields}, 0 AS recent_reports FROM community_groups WHERE id = ?${publishedOnly ? ' AND ' + active : ''}`, [id]);

  async function list(query) {
    const [where, args] = searchFilter(query);
    const offset = integer(query, 'offset', 0, 1000000);
    const limit = Math.max(1, integer(query, 'limit', 24, 100));
    const [rows, count, matching] = await Promise.all([
      db.all(`SELECT ${selectedFields}, ${recentReports}
        FROM community_groups WHERE ${where} ORDER BY updated_at DESC, id LIMIT ? OFFSET ?`, [now() - reportWindow, ...args, limit, offset]),
      db.first(`SELECT count(*) AS total FROM community_groups WHERE ${where}`, args),
      query.get('q') ? db.all(`SELECT DISTINCT CASE WHEN subdivision_code = '' AND country IN (${placeholders(CHINA_GROUP_REGIONS.slice(1))})
        THEN 'CN-' || country ELSE subdivision_code END AS subdivision_code FROM community_groups
        WHERE ${where} AND (subdivision_code <> '' OR country IN (${placeholders(CHINA_GROUP_REGIONS.slice(1))})) ORDER BY subdivision_code`,
      [...CHINA_GROUP_REGIONS.slice(1), ...args, ...CHINA_GROUP_REGIONS.slice(1)]) : [],
    ]);
    return {items: rows.map(publicGroup), total: count.total, nextOffset: offset + limit < count.total ? offset + limit : null,
      matchedSubdivisions: matching.map(row => row.subdivision_code)};
  }

  async function facets(query) {
    const country = query.get('country') || '';
    const platform = query.get('platform') || '';
    if (country && !isGroupCountry(country) || platform && !GROUP_PLATFORMS.includes(platform)) fault('invalid_filter');
    const rows = await db.all(`SELECT country, subdivision_code, max(subdivision) AS subdivision, city_id,
      max(city) AS city, count(*) AS group_count FROM community_groups WHERE ${active}${platform ? ' AND platform = ?' : ''}
      GROUP BY country, subdivision_code, city_id, CASE WHEN city_id = '' THEN city ELSE '' END`, platform ? [platform] : []);
    const countries = new Map(), subdivisions = new Map();
    let totalGroups = 0, onlineGroupCount = 0;
    for (const row of rows) {
      const {country: code, subdivision_code: subdivisionCode, group_count: groupCount} = row;
      totalGroups += groupCount;
      if (!code) { onlineGroupCount += groupCount; continue; }
      countries.set(code, (countries.get(code) || 0) + groupCount);
      if (code !== country || !subdivisionCode) continue;
      if (!subdivisions.has(subdivisionCode)) subdivisions.set(subdivisionCode, {subdivisionCode, subdivision: row.subdivision, groupCount: 0, cities: []});
      const region = subdivisions.get(subdivisionCode);
      region.groupCount += groupCount;
      if (row.city) region.cities.push({cityId: row.city_id, city: row.city, groupCount});
    }
    const tagRows = await db.all(
      `SELECT tags_json FROM community_groups WHERE ${active}${platform ? ' AND platform = ?' : ''}`,
      platform ? [platform] : [],
    );
    const tagCounts = new Map();
    for (const row of tagRows) {
      let parsed = [];
      try { parsed = JSON.parse(row.tags_json || '[]'); } catch {}
      for (const tag of Array.isArray(parsed) ? parsed : []) {
        if (typeof tag === 'string' && tag.trim()) {
          tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
        }
      }
    }
    const tags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 32)
      .map(([tag, groupCount]) => ({ tag, groupCount }));
    return {totalGroups, onlineGroupCount, countries: [...countries].map(([countryCode, groupCount]) => ({country: countryCode, groupCount})),
      subdivisions: [...subdivisions.values()], tags};
  }

  async function report(id, client, reason) {
    if (typeof reason !== 'string' || reason.length > 32 || !GROUP_REPORT_REASONS.includes(reason)) fault('invalid_reason');
    if (!await groupItem(id)) fault('not_found', 404);
    const time = now();
    const result = await db.run(`INSERT INTO community_group_reports (id, group_id, client_hash, reason, created_at)
      SELECT ?, id, ?, ?, ? FROM community_groups WHERE id = ? AND ${active}
      AND (SELECT count(*) FROM community_group_reports WHERE client_hash = ? AND created_at > ?) < 5`,
    [crypto.randomUUID(), client, reason, time, id, client, time - 60000]);
    if (!result.changes) {
      if (!await groupItem(id)) fault('not_found', 404);
      fault('rate_limited', 429, {retryAfterSeconds: 60});
    }
    await db.run(`UPDATE community_groups SET stale_reports_count = (SELECT count(DISTINCT client_hash)
      FROM community_group_reports WHERE group_id = ? AND created_at > ?) WHERE id = ?`, [id, time - reportWindow, id]);
    return {accepted: true};
  }

  async function readRevision(actor, id) {
    const row = await db.first('SELECT * FROM community_group_revisions WHERE id = ?', [id]);
    if (!row || row.author_user_id !== actor.userId && (!actor.admin || !row.submitted_at)) fault('not_found', 404);
    return row;
  }
  function requireVersion(row, version) {
    if (!Number.isInteger(version) || row.version !== version) fault('version_conflict', 409);
  }
  const getSubmission = async (actor, id) => privateRevision(await readRevision(actor, id), actor.admin);

  async function limitWrite(actor, action, max) {
    const time = now();
    const windowStart = Math.floor(time / 60000) * 60000;
    const key = action + ':' + actor.userId;
    const result = await db.run(`INSERT INTO community_group_write_limits (bucket, window_start, count)
      VALUES (?, ?, 1)
      ON CONFLICT(bucket) DO UPDATE SET window_start=excluded.window_start,
        count=CASE WHEN window_start=excluded.window_start THEN count+1 ELSE 1 END
      WHERE window_start<>excluded.window_start OR count<?`, [key, windowStart, max]);
    if (!result.changes) fault('rate_limited', 429, {retryAfterSeconds: Math.ceil((windowStart + 60000 - time) / 1000)});
    await db.run(`DELETE FROM community_group_write_limits WHERE bucket IN (
      SELECT bucket FROM community_group_write_limits WHERE window_start<? ORDER BY window_start LIMIT 20
    )`, [windowStart - day]);
  }

  async function findDuplicateActiveGroup(payload, excludeId = '') {
    const groupCode = payload.groupCode || '';
    const inviteUrl = payload.inviteUrl || '';
    if (!groupCode && !inviteUrl) return null;
    return db.first(
      `SELECT id, name FROM community_groups
        WHERE status <> 'archived'
          AND (? = '' OR id <> ?)
          AND platform = ?
          AND (
            (? <> '' AND group_code <> '' AND lower(group_code) = lower(?))
            OR (? <> '' AND invite_url <> '' AND invite_url = ?)
          )
        LIMIT 1`,
      [excludeId, excludeId, payload.platform, groupCode, groupCode, inviteUrl, inviteUrl],
    );
  }

  async function findDuplicatePendingRevision(payload, excludeId = '') {
    const groupCode = payload.groupCode || '';
    const inviteUrl = payload.inviteUrl || '';
    if (!groupCode && !inviteUrl) return null;
    return db.first(
      `SELECT id, author_user_id FROM community_group_revisions
        WHERE status = 'submitted'
          AND submission_kind = 'create'
          AND (? = '' OR id <> ?)
          AND json_extract(payload_json, '$.platform') = ?
          AND (
            (? <> '' AND coalesce(json_extract(payload_json, '$.groupCode'), '') <> ''
              AND lower(json_extract(payload_json, '$.groupCode')) = lower(?))
            OR (? <> '' AND coalesce(json_extract(payload_json, '$.inviteUrl'), '') <> ''
              AND json_extract(payload_json, '$.inviteUrl') = ?)
          )
        ORDER BY updated_at DESC, id
        LIMIT 1`,
      [excludeId, excludeId, payload.platform, groupCode, groupCode, inviteUrl, inviteUrl],
    );
  }

  async function save(actor, body, options = {}) {
    const {action, id, version} = body;
    if (!['save', 'submit', 'withdraw'].includes(action)) fault('invalid_action');
    const rawIdempotencyKey = typeof options.idempotencyKey === 'string' ? options.idempotencyKey.trim() : '';
    if (rawIdempotencyKey && !idempotencyKeyPattern.test(rawIdempotencyKey)) {
      fault('invalid_idempotency_key', 400);
    }
    await limitWrite(actor, 'submission', 30);
    const row = id ? await readRevision(actor, id) : null;
    if (row && row.author_user_id !== actor.userId) fault('forbidden', 403);
    if (row) requireVersion(row, version);
    const time = now();
    if (action === 'withdraw') {
      if (row?.status !== 'submitted') fault('invalid_state', 409);
      const result = await db.run(`UPDATE community_group_revisions SET status='withdrawn', version=version+1, updated_at=?
        WHERE id=? AND author_user_id=? AND version=? AND status='submitted'`, [time, id, actor.userId, version]);
      if (result.changes < 1) fault('version_conflict', 409);
      return getSubmission(actor, id);
    }
    if (row && !canEdit(row.status)) fault('invalid_state', 409);
    const kind = body.submissionKind;
    if (!GROUP_SUBMISSION_KINDS.includes(kind)) fault('invalid_submission_kind');
    const groupId = kind === 'create' ? null : bounded(body.groupId, 100);
    if (row?.submitted_at && (row.submission_kind !== kind || row.group_id !== groupId)) fault('invalid_state', 409);
    const group = groupId ? await groupItem(groupId) : null;
    if (kind !== 'create' && !group && (body.groupId || action === 'submit')) fault('not_found', 404);
    const reviewContact = bounded(body.reviewContact, 500) || row?.review_contact || '';
    const ownershipProof = bounded(body.ownershipProof, 2048) || row?.ownership_proof || '';
    const consent = body.consentConfirmed === true ? 1 : 0;
    let payload = kind === 'archive' && group ? publicGroup(group) : draftPayload(body.payload);
    if (action === 'submit') {
      if (!consent || !reviewContact || !ownershipProof) fault('evidence_required');
      // Validate the original input at the publish boundary. Drafts may be incomplete.
      payload = validateCommunityGroup(kind === 'archive' ? payload : body.payload);
    }
    const nextStatus = action === 'submit' ? 'submitted' : row?.status || 'draft';
    const nextVersion = (row?.version || 0) + 1;
    const idempotentId = !row && rawIdempotencyKey
      ? await deriveIdempotentRevisionId(actor.userId, rawIdempotencyKey)
      : '';
    if (idempotentId) {
      const existingByKey = await db.first('SELECT * FROM community_group_revisions WHERE id = ?', [idempotentId]);
      if (existingByKey) {
        if (
          existingByKey.author_user_id === actor.userId
          && existingByKey.submission_kind === kind
          && existingByKey.status === nextStatus
        ) {
          return markIdempotentReplay(privateRevision(existingByKey, actor.admin));
        }
        fault('idempotency_conflict', 409);
      }
    }
    if (action === 'submit') {
      if (kind === 'create') {
        const duplicateGroup = await findDuplicateActiveGroup(payload);
        if (duplicateGroup) fault('duplicate_group', 409, { duplicateId: duplicateGroup.id });
        const duplicatePending = await findDuplicatePendingRevision(payload, id || '');
        if (duplicatePending) {
          if (!id && duplicatePending.author_user_id === actor.userId) {
            return markIdempotentReplay(await getSubmission(actor, duplicatePending.id));
          }
          fault('duplicate_pending', 409);
        }
      } else if (kind === 'update' && group) {
        const duplicateGroup = await findDuplicateActiveGroup(payload, group.id);
        if (duplicateGroup) fault('duplicate_group', 409, { duplicateId: duplicateGroup.id });
      }
    }
    const key = id || idempotentId || crypto.randomUUID();
    const payloadJson = JSON.stringify(payload);
    const values = [group?.id ?? null, kind, payloadJson, reviewContact, ownershipProof, consent,
      nextStatus, group?.updated_at ?? null, time, action === 'submit' ? time : row?.submitted_at ?? null];
    const write = row
      ? [`UPDATE community_group_revisions SET group_id=?, submission_kind=?, payload_json=?, review_contact=?, ownership_proof=?,
        consent_confirmed=?, status=?, base_group_updated_at=?, updated_at=?, submitted_at=?, version=version+1
        WHERE id=? AND author_user_id=? AND version=? AND status=?`, [...values, id, actor.userId, version, row.status]]
      : ['INSERT INTO community_group_revisions (id, author_user_id, created_at, group_id, submission_kind, payload_json, review_contact, ownership_proof, consent_confirmed, status, base_group_updated_at, updated_at, submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [key, actor.userId, time, ...values]];
    try {
      if (action === 'submit') {
        // A competing submission already has a snapshot for this revision and version.
        const results = await db.batch([write, [`INSERT INTO community_group_review_versions (revision_id, version, payload_json, created_at)
          SELECT id, version, payload_json, updated_at FROM community_group_revisions WHERE id=? AND version=? AND status='submitted'
          ON CONFLICT(revision_id, version) DO NOTHING`, [key, nextVersion]]]);
        if (results.length !== 2 || results.some(result => result.changes < 1)) fault('version_conflict', 409);
      } else {
        const result = await db.run(...write);
        if (result.changes < 1) fault('version_conflict', 409);
      }
    } catch (error) {
      if (idempotentId && /unique constraint/i.test(String(error?.message || error))) {
        const raced = await db.first('SELECT * FROM community_group_revisions WHERE id = ?', [idempotentId]);
        if (
          raced
          && raced.author_user_id === actor.userId
          && raced.submission_kind === kind
          && raced.status === nextStatus
        ) {
          return markIdempotentReplay(privateRevision(raced, actor.admin));
        }
        fault('idempotency_conflict', 409);
      }
      throw error;
    }
    const saved = await getSubmission(actor, key);
    if (saved.version !== nextVersion || saved.status !== nextStatus || JSON.stringify(saved.payload) !== payloadJson) fault('version_conflict', 409);
    return saved;
  }

  async function decide(actor, id, body) {
    if (!actor.admin) fault('forbidden', 403);
    await limitWrite(actor, 'decision', 30);
    const row = await readRevision(actor, id);
    requireVersion(row, body.version);
    const status = body.status;
    const note = bounded(body.note, 5000);
    if (row.status !== 'submitted' || !['approved', 'changes', 'rejected'].includes(status)) fault('invalid_state', 409);
    if (status !== 'approved' && !note) fault('note_required');
    const time = now();
    const groupId = row.group_id || crypto.randomUUID();
    const statements = [];
    const submitted = "id=? AND version=? AND status='submitted'";
    const versionArgs = [id, row.version];
    let decisionGuard = submitted;
    let decisionArgs = versionArgs;
    let updateGroup;
    if (status === 'approved') {
      const payload = validateCommunityGroup(JSON.parse(row.payload_json));
      if (row.submission_kind === 'create') {
        // The revision has a foreign key to the new group. The generated ID ties
        // the decision to this batch's insert.
        statements.push([`INSERT INTO community_groups (id, status, ${columns.join(', ')}, verified_at, updated_at)
          SELECT ?, 'published', ${placeholders(columns)}, ?, ?
          WHERE EXISTS (SELECT 1 FROM community_group_revisions WHERE ${submitted})`,
        [groupId, ...jsonValues(payload), time, time, ...versionArgs]]);
        decisionGuard += ' AND EXISTS (SELECT 1 FROM community_groups WHERE id=?)';
        decisionArgs = [...versionArgs, groupId];
      } else {
        const groupAtBaseVersion = `id=? AND updated_at=? AND ${active}`;
        const groupArgs = [groupId, row.base_group_updated_at];
        decisionGuard += ` AND EXISTS (SELECT 1 FROM community_groups WHERE ${groupAtBaseVersion})`;
        decisionArgs = [...versionArgs, ...groupArgs];
        const fields = row.submission_kind === 'archive' ? [] : jsonValues(payload);
        const assignments = fields.length ? columns.map(column => column + '=?').join(', ') + ', verified_at=?, ' : '';
        const params = fields.length ? [...fields, time] : [];
        // Approval requires the base group version, and a completed group update
        // consumes that version so a competing batch cannot repeat the write.
        updateGroup = [`UPDATE community_groups SET ${assignments}status=?, updated_at=?
          WHERE ${groupAtBaseVersion} AND EXISTS (
            SELECT 1 FROM community_group_revisions WHERE id=? AND version=? AND status='approved' AND group_id=?
          )`, [...params, fields.length ? 'published' : 'archived', Math.max(time, row.base_group_updated_at + 1),
          ...groupArgs, id, row.version + 1, groupId]];
      }
    }
    // Notes share the decision's preconditions and roll back with it.
    if (note) statements.push([`INSERT INTO community_group_review_events (revision_id, version, note)
      SELECT id, version+1, ? FROM community_group_revisions WHERE ${decisionGuard}`, [note, ...decisionArgs]]);
    statements.push([`UPDATE community_group_revisions SET status=?, version=version+1, updated_at=?, reviewed_at=?, group_id=?
      WHERE ${decisionGuard}`, [status, time, time, status === 'approved' ? groupId : row.group_id, ...decisionArgs]]);
    if (updateGroup) statements.push(updateGroup);
    try {
      const results = await db.batch(statements);
      if (results.length !== statements.length || results.some(result => result.changes < 1)) fault('version_conflict', 409);
    } catch (error) {
      if (/unique constraint/i.test(error.message)) fault('duplicate_group', 409);
      throw error;
    }
    const decided = await getSubmission(actor, id);
    if (decided.version !== row.version + 1 || decided.status !== status || status === 'approved' && decided.groupId !== groupId) fault('version_conflict', 409);
    return decided;
  }

  async function reviewList(actor, query) {
    const offset = integer(query, 'offset', 0, 1000000);
    const rows = await db.all(`SELECT id, status, submission_kind, payload_json, author_user_id, updated_at FROM community_group_revisions
      WHERE ${actor.admin ? "(author_user_id = ? OR status = 'submitted')" : 'author_user_id = ?'} AND submitted_at IS NOT NULL
      ORDER BY updated_at DESC, id LIMIT 25 OFFSET ?`, [actor.userId, offset]);
    return {items: rows.slice(0, 24).map(row => {
      const payload = JSON.parse(row.payload_json);
      return {id: row.id, status: row.status, kind: 'groups', submissionKind: row.submission_kind,
        platform: payload.platform || '', title: payload.name || '', updated_at: dateString(row.updated_at),
        moderation: row.author_user_id !== actor.userId};
    }),
      nextOffset: rows.length > 24 ? offset + 24 : null};
  }

  async function reviewDetail(actor, id) {
    const row = await readRevision(actor, id);
    if (!row.submitted_at) fault('not_found', 404);
    const [versions, events, messages, published] = await Promise.all([
      db.all('SELECT * FROM community_group_review_versions WHERE revision_id=? ORDER BY version DESC', [id]),
      db.all('SELECT note FROM community_group_review_events WHERE revision_id=? ORDER BY version', [id]),
      db.all('SELECT thread_id, actor_name, body, created_at FROM community_group_review_messages WHERE revision_id=? ORDER BY created_at, rowid', [id]),
      row.submission_kind !== 'create' && row.group_id ? groupItem(row.group_id, false) : null,
    ]);
    const threads = new Map();
    for (const {thread_id, actor_name, body, created_at} of messages) {
      if (!threads.has(thread_id)) threads.set(thread_id, {id: thread_id, created_at: dateString(created_at), messages: []});
      threads.get(thread_id).messages.push({actor_name, body, created_at: dateString(created_at)});
    }
    return {
      request: {id, status: row.status, kind: 'groups', title: JSON.parse(row.payload_json).name,
        submissionKind: row.submission_kind, groupId: row.group_id, updated_at: dateString(row.updated_at),
        submitted_at: dateString(row.submitted_at)},
      currentGroup: published ? publicGroup(published) : null,
      editor: row.author_user_id === actor.userId ? {resourceId: id} : null,
      events: events.map(data => ({data})), threads: [...threads.values()],
      revisions: versions.map(({version, payload_json, created_at}) => {
        const content = JSON.parse(payload_json);
        return {round: version, snapshot: {title: content.name, content, sourceCreatedAt: dateString(created_at)}};
      }),
      ...(actor.admin ? {moderation: {version: row.version, reviewContact: row.review_contact, ownershipProof: row.ownership_proof}} : {}),
    };
  }

  async function reply(actor, id, body) {
    const row = await readRevision(actor, id);
    if (!row.submitted_at) fault('not_found', 404);
    const message = bounded(body.body, 10000);
    const op = body.operationId ?? '';
    if (!message || !idPattern.test(op)) fault('invalid_message');
    await limitWrite(actor, 'discussion', 20);
    const thread = body.threadId || op;
    if (body.threadId && !await db.first('SELECT 1 FROM community_group_review_messages WHERE revision_id=? AND thread_id=?', [id, thread])) fault('not_found', 404);
    await db.run(`INSERT INTO community_group_review_messages
      (revision_id, operation_id, thread_id, actor_user_id, actor_name, body, created_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(revision_id, operation_id) DO NOTHING`,
    [id, op, thread, actor.userId, actor.displayName || (actor.admin ? 'Moderator' : 'Contributor'), message, now()]);
    const stored = await db.first('SELECT actor_user_id, body, thread_id FROM community_group_review_messages WHERE revision_id=? AND operation_id=?', [id, op]);
    if (stored.actor_user_id !== actor.userId || stored.body !== message || stored.thread_id !== thread) fault('version_conflict', 409);
    return {ok: true};
  }

  return {list, facets, report, getItem: async id => {
    const row = await db.first(`SELECT ${selectedFields}, ${recentReports} FROM community_groups WHERE id = ? AND ${active}`,
      [now() - reportWindow, id]);
    if (!row) fault('not_found', 404);
    return publicGroup(row);
  }, getSubmission, save, decide, reviewList, reviewDetail, reply, limitResolve: actor => limitWrite(actor, 'qq_resolve', 20)};
}

export { GroupValidationError };
