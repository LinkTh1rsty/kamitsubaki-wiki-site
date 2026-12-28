import { createAccountAuth, DEFAULT_ACCOUNT_API } from '../nearby/auth.mjs';
import { readJson } from '../nearby/http.mjs';
import { NearbyError } from '../nearby/privacy.mjs';
import { resolveQqShareInput } from '../communityGroupsShare.mjs';
import { createCommunityGroupsService, GroupValidationError, isIdempotentReplay } from './service.mjs';
import { groupReportClient, groupReportId } from './reportClient.mjs';

const base = '/api/community-groups';
const accountHeader = 'x-community-group-account';
function json(value, status = 200, headers = {}) {
  return Response.json(value, {status, headers: {'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...headers}});
}

export function createCommunityGroupsHttpHandler({db, env = {}, now, fetchImpl, resolveFetchImpl, local = false} = {}) {
  const service = db && createCommunityGroupsService({db, now});
  const admins = new Set(String(env.COMMUNITY_GROUPS_REVIEWERS || '').split(',').map(id => id.trim()).filter(Boolean));
  const allowedOrigins = String(env.NEARBY_ALLOWED_ORIGINS || env.NEARBY_ALLOWED_ORIGIN || '').split(',').map(origin => origin.trim()).filter(Boolean);
  const auth = createAccountAuth({accountApiBase: env.NEARBY_ACCOUNT_API_BASE || DEFAULT_ACCOUNT_API,
    siteOrigin: allowedOrigins[0] || '',
    devAuth: local, devUser: 'dev-group-reviewer', fetchImpl});

  return async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const method = request.method;
    const origin = request.headers.get('origin');
    const originAllowed = !origin || origin === url.origin || allowedOrigins.includes(origin);
    const cors = {vary: 'Origin'};
    if (origin && originAllowed) Object.assign(cors, {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': `content-type, ${accountHeader}, idempotency-key`,
      'access-control-max-age': '600',
    });
    const respond = (value, status = 200, headers = {}) => json(value, status, {...cors, ...headers});
    try {
      if (!originAllowed) throw new NearbyError('origin_not_allowed', 403);
      if (method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
      if (!service) return respond({error: {code: 'not_configured'}}, 503);
      if (method === 'GET' && path === base) return respond(await service.list(url.searchParams));
      if (method === 'GET' && path === base + '/facets') return respond(await service.facets(url.searchParams));
      const item = /^\/api\/community-groups\/items\/([a-zA-Z0-9_-]{1,100})$/.exec(path);
      if (item && method === 'GET') return respond(await service.getItem(item[1]));
      const reportId = groupReportId(path);
      if (reportId && method === 'POST') {
        const body = await readJson(request, 1024);
        const client = await groupReportClient(request, reportId, env.COMMUNITY_GROUPS_PROXY_SECRET);
        return respond(await service.report(reportId, client, body.reason), 201);
      }
      const resolveQq = path === base + '/resolve-qq';
      const submission = /^\/api\/community-groups\/submissions(?:\/([a-zA-Z0-9_-]{1,100}))?$/.exec(path);
      const review = /^\/api\/community-groups\/reviews(?:\/([a-zA-Z0-9_-]{1,100})(?:\/(messages|decision))?)?$/.exec(path);
      if (!resolveQq && !submission && !review) throw new NearbyError('not_found', 404);
      const viewer = await auth.authenticate(request);
      if (!viewer) throw new NearbyError('unauthorized', 401);
      const expected = request.headers.get(accountHeader);
      if (expected !== null && expected !== viewer.userId) throw new NearbyError('account_changed', 409);
      const actor = {...viewer, admin: admins.has(viewer.userId) || Boolean(local && viewer.development)};
      if (resolveQq && method === 'POST') {
        await service.limitResolve(actor);
        const body = await readJson(request, 4096);
        const raw = typeof body.text === 'string' ? body.text : typeof body.url === 'string' ? body.url : '';
        if (!raw.trim()) throw new NearbyError('invalid_input', 400);
        return respond(await resolveQqShareInput(raw, {fetchImpl: resolveFetchImpl}));
      }
      if (submission && method === 'GET' && submission[1]) return respond(await service.getSubmission(actor, submission[1]));
      if (submission && method === 'POST' && !submission[1]) {
        const saved = await service.save(actor, await readJson(request, 65536), {
          idempotencyKey: request.headers.get('idempotency-key') || undefined,
        });
        return respond(saved, 200, isIdempotentReplay(saved) ? {'x-idempotent-replay': 'true'} : {});
      }
      if (review) {
        const [, id, action] = review;
        if (method === 'GET' && !action) return respond({data: id ? await service.reviewDetail(actor, id) : await service.reviewList(actor, url.searchParams)});
        if (method === 'POST' && action === 'messages') return respond({data: await service.reply(actor, id, await readJson(request, 65536))});
        if (method === 'POST' && action === 'decision') return respond({data: await service.decide(actor, id, await readJson(request, 32768))});
      }
      throw new NearbyError('not_found', 404);
    } catch (error) {
      if (error instanceof GroupValidationError) return respond({error: {code: 'invalid_group', field: error.field}}, 400);
      if (error instanceof NearbyError) {
        return respond({error: {code: error.code}}, error.status, error.status === 429 ? {'retry-after': String(error.extra.retryAfterSeconds)} : {});
      }
      console.error('community_groups_api_error', error?.name || 'Error');
      return respond({error: {code: 'internal_error'}}, 500);
    }
  };
}
