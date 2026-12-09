import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { onRequest } from '../functions/api/community-groups/index.js';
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

test('Pages matches the bare and nested paths, and both direct bindings and the Worker expose the directory', async () => {
  const routes = JSON.parse(await readFile(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert(routes.include.includes('/api/community-groups'));
  assert(routes.include.includes('/api/community-groups/*'));
  for (const env of [{COMMUNITY_GROUPS_DB: emptyCatalog()}, {NEARBY_DB: emptyCatalog()}]) {
    const direct = await onRequest({request: request(), env});
    const standalone = await worker.fetch(request(), env);
    for (const response of [direct, standalone]) {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {items: [], total: 0, nextOffset: null, matchedSubdivisions: []});
    }
  }
});

test('the community groups upstream takes priority, forwards only allowed headers, and preserves CORS and JSON errors', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({error: {code: 'account_changed'}}, {
    status: 409,
    headers: {'access-control-allow-origin': site, 'access-control-allow-credentials': 'true', 'vary': 'Origin',
      'set-cookie': 'fixture=1', 'cache-control': 'public'},
  }));
  const env = {COMMUNITY_GROUPS_UPSTREAM_URL: 'https://groups.example', NEARBY_UPSTREAM_URL: 'https://nearby.example'};
  for (const [expected, config] of [['groups', env], ['nearby', {...env, COMMUNITY_GROUPS_UPSTREAM_URL: ''}]]) {
    const response = await onRequest({env: config, request: request('/reviews?offset=2', {
      headers: {cookie: 'session=fixture', origin: site, 'x-community-group-account': 'viewer',
        'authorization': 'Bearer fixture', 'x-nearby-dev-user': 'staff', 'x-forwarded-host': 'attacker.example'},
    })});
    assert.equal(response.status, 409);
    assert.equal(response.headers.get('access-control-allow-origin'), site);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {error: {code: 'account_changed'}});
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url.href, `https://${expected}.example/api/community-groups/reviews?offset=2`);
    assert.equal(init.headers.get('cookie'), 'session=fixture');
    assert.equal(init.headers.get('x-community-group-account'), 'viewer');
    assert.equal(init.headers.get('x-forwarded-host'), 'wiki.example');
    assert.equal(init.headers.get('authorization'), null);
    assert.equal(init.headers.get('x-nearby-dev-user'), null);
    assert.equal(init.redirect, 'manual');
  }
  for (const reply of [Response.redirect('https://other.example'), new Response('<html>error</html>', {
    headers: {'content-type': 'text/html'},
  })]) {
    fetch.mock.mockImplementationOnce(async () => reply);
    const response = await onRequest({env, request: request()});
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {error: {code: 'service_unavailable'}});
  }
  assert.equal((await onRequest({env: {COMMUNITY_GROUPS_UPSTREAM_URL: 'http://groups.example'}, request: request()})).status, 503);
});

test('cross-zone report forwarding preserves the verified client hash and replaces untrusted hints', async t => {
  const env = {COMMUNITY_GROUPS_UPSTREAM_URL: 'https://groups.example', COMMUNITY_GROUPS_PROXY_SECRET: 'test signing fixture'};
  const visitor = request('/group-1/reports', {
    method: 'POST', body: '{"reason":"full"}',
    headers: {'cf-connecting-ip': '192.0.2.11', 'x-real-ip': '192.0.2.22', 'x-community-group-report-client': 'forged',
      'content-type': 'application/json'},
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({accepted: true}, {status: 201}));
  assert.equal((await onRequest({env, request: visitor})).status, 201);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(init.headers.get('x-real-ip'), '192.0.2.11');
  assert.equal(await new Response(init.body).text(), '{"reason":"full"}');
  const upstreamHeaders = new Headers(init.headers);
  upstreamHeaders.set('cf-connecting-ip', '2a06:98c0:3600::103');
  const upstream = new Request(url, {headers: upstreamHeaders});
  assert.equal(await groupReportClient(upstream, 'group-1', env.COMMUNITY_GROUPS_PROXY_SECRET), await hashClient(visitor));
  assert.equal(await groupReportClient(upstream, 'other-group', env.COMMUNITY_GROUPS_PROXY_SECRET), await hashClient(upstream));
  upstream.headers.set('x-community-group-report-client', 'forged');
  assert.equal(await groupReportClient(upstream, 'group-1', env.COMMUNITY_GROUPS_PROXY_SECRET), await hashClient(upstream));
});
