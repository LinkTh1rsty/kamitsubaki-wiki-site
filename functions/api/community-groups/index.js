import { createD1Adapter } from '../../../src/lib/nearby/db.mjs';
import { createCommunityGroupsHttpHandler } from '../../../src/lib/communityGroups/http.mjs';
import { proxyToUpstream } from '../../../src/lib/nearby/proxy.mjs';
import { groupReportProxyHeaders } from '../../../src/lib/communityGroups/reportClient.mjs';

export async function onRequest({request, env}) {
  const upstream = env.COMMUNITY_GROUPS_UPSTREAM_URL?.trim() || env.NEARBY_UPSTREAM_URL?.trim();
  if (upstream) return proxyToUpstream(request, upstream, {
    extraHeaders: ['x-community-group-account'], forwardClientIp: true,
    proxyHeaders: await groupReportProxyHeaders(request, env.COMMUNITY_GROUPS_PROXY_SECRET),
  });
  const binding = env.COMMUNITY_GROUPS_DB || env.NEARBY_DB;
  const db = binding ? createD1Adapter(binding) : null;
  return createCommunityGroupsHttpHandler({db, env})(request);
}
