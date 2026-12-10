export function communityGroupsApi(base = '') {
  return base.trim().replace(/\/+$/, '') + '/api/community-groups';
}
