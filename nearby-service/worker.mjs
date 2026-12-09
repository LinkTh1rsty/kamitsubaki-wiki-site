// Optional deployment target for teams that must mount /api/nearby on the
// account API origin (api.kamitsubaki.wiki). It uses the same shared router as
// the Pages Function, so both entrypoints stay behaviourally identical.
import { createD1Adapter } from '../src/lib/nearby/db.mjs';
import { createNearbyHttpHandler } from '../src/lib/nearby/http.mjs';
import { createCommunityGroupsHttpHandler } from '../src/lib/communityGroups/http.mjs';
import { AMAP_SERVICE_PATH, handleAmapService } from '../src/lib/nearby/amapService.mjs';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(`${AMAP_SERVICE_PATH}/`)) return handleAmapService(request, env);
    if (pathname === '/api/community-groups' || pathname.startsWith('/api/community-groups/')) {
      const binding = env.COMMUNITY_GROUPS_DB || env.NEARBY_DB;
      return createCommunityGroupsHttpHandler({ db: binding ? createD1Adapter(binding) : null, env })(request);
    }
    if (!env.NEARBY_DB) {
      return new Response(JSON.stringify({ error: { code: 'not_configured' } }), {
        status: 503,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    const handler = createNearbyHttpHandler({ db: createD1Adapter(env.NEARBY_DB), env });
    return handler(request);
  },
};
