import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import worker from '../nearby-service/worker.mjs';
import { groupReportClient } from '../src/lib/communityGroups/reportClient.mjs';
import { hashClient } from '../src/lib/nearby/http.mjs';

const site = 'https://wiki.example';
const request = (path = '', init) => new Request(site + '/api/community-groups' + path, init);

function emptyCatalog() {
  return {prepare(sql) {
    assert.match(sql, /FROM community_groups/);
    assert.doesNotMatch(sql, /review_contact|ownership_proof|submitter_contact|verification_proof|community_group_revisions/);
    return {bind: () => ({all: async () => ({results: []}), first: async () => ({total: 0})})};
  }};
}

test('the reference Worker serves the cross-origin directory and Pages leaves those paths to the main API', async () => {
  const routes=JSON.parse(await readFile(new URL('../public/_routes.json',import.meta.url),'utf8'));
  assert.ok(!routes.include.some(route=>route.startsWith('/api/community-groups')));
  for (const env of [{COMMUNITY_GROUPS_DB:emptyCatalog()},{NEARBY_DB:emptyCatalog()}]) {
    const response=await worker.fetch(request(),env);
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{items:[],total:0,nextOffset:null,matchedSubdivisions:[]});
  }
});

test('the directory ignores unverified client hints', async () => {
  const incoming=request('/group-1/reports',{headers:{'cf-connecting-ip':'192.0.2.11','x-community-group-report-client':'unverified'}});
  assert.equal(await groupReportClient(incoming,'group-1','test signing fixture'),await hashClient(incoming));
});
