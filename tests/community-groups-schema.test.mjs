import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { createD1Adapter, createSqliteAdapter, applySchema } from '../src/lib/nearby/db.mjs';
import { communityGroupsApi } from '../src/lib/communityGroups/client.mjs';
import { createCommunityGroupsHttpHandler } from '../src/lib/communityGroups/http.mjs';
import { INITIAL_COMMUNITY_GROUPS, seedInitialCommunityGroups } from '../src/lib/communityGroups/initialGroups.mjs';
import { GROUP_COUNTRIES, GROUP_LOCALES, isGroupCountry, validateGroupCredentials, validateCommunityGroup } from '../src/lib/communityGroupsSchema.mjs';
import {
  extractQqGroupCodeFromUrl,
  isAutoQqGroupAvatarUrl,
  parseGroupShareText,
  qqGroupAvatarUrl,
  resolveGroupAvatarUrl,
  resolveQqShareInput,
} from '../src/lib/communityGroupsShare.mjs';
import { communityGroupCard } from '../src/lib/communityGroupCard.js';
import { JSDOM } from 'jsdom';
import { communityGroupsCopy, groupText, groupUsesOriginal } from '../src/lib/communityGroupsCopy.mjs';
import { reviewEditorPath } from '../src/lib/reviewEditor.mjs';

const schema = await readFile(new URL('../src/lib/communityGroups/schema.sql', import.meta.url), 'utf8');
const migration = await readFile(new URL('../nearby-service/migrations/0002_community_groups.sql', import.meta.url), 'utf8');
const sample = {platform:'qq', groupCode:'123456', sourceLocale:'zh', name:'广东观测者', summary:'演出与创作',
  joinMode:'open', scope:'city', country:'CN', subdivisionCode:'CN-GD', subdivision:'广东省',
  city:'广州', cityId:'cn-guangzhou', locationPrecision:'catalog', tags:['general','live']};
const submitted = {action:'submit', submissionKind:'create', payload:sample,
  consentConfirmed:true, reviewContact:'private@example.org', ownershipProof:'private proof'};

test('every locale has the whole vocabulary and nonempty translations precede Simplified-to-Traditional fallback', () => {
  const keys = Object.keys(communityGroupsCopy('zh'));
  for (const locale of GROUP_LOCALES) {
    assert.deepEqual(Object.keys(communityGroupsCopy(locale)), keys);
    assert(Object.values(communityGroupsCopy(locale)).every(value => value.trim()));
  }
  const group = {...sample, translations:{en:{name:'Guangdong Observers'}, 'zh-hk':{summary:'  '}}};
  assert.equal(groupText('name', group, 'en'), 'Guangdong Observers');
  assert.equal(groupText('name', group, 'zh-tw'), '廣東觀測者');
  assert.equal(groupText('summary', group, 'zh-hk'), '演出與創作');
  assert.equal(groupText('summary', group, 'ja'), '演出与创作');
  assert.equal(groupUsesOriginal('name', group, 'en'), false);
  assert.equal(groupUsesOriginal('summary', group, 'ja'), true);
  assert.equal(groupUsesOriginal('name', group, 'zh-hk'), false);
});

test('platform credential rules reject wrong paths, lookalike domains and third-party short links', () => {
  const allowed = [
    ['qq','12345',''], ['qq','123456','https://qm.qq.com/q/sample'],
    ['qq','123456','https://qun.qq.com/universal-share/share?ac=1&authKey=abc'],
    ['qq','123456','https://jq.qq.com/?_wv=1027&k=samplekey'],
    ['discord','','https://discord.gg/sample'], ['discord','','https://discord.com/invite/sample'],
    ['line','','https://line.me/ti/g2/sample'], ['telegram','@demo_user','https://t.me/demo_user'], ['telegram','','https://t.me/+sample'],
    ['kook','room','https://kook.top/join'], ['kook','','https://www.kookapp.cn/app/invite/sample'],
    ['other','','https://example.net/community']
  ];
  for (const args of allowed) assert.doesNotThrow(() => validateGroupCredentials(...args), args.join(' '));
  const denied = [
    ['qq','1234',''], ['qq','','https://qm.qq.com/q/sample'], ['qq','12345','https://qm.qq.com.evil.test/q/sample'],
    ['qq','12345','https://qun.qq.com.evil.test/universal-share/share?ac=1'],
    ['qq','12345','https://jq.qq.com/'],
    ['discord','12345','https://discord.gg/sample'], ['discord','','https://discord.com/channels/sample'],
    ['line','','https://line.me/ti/p/sample'], ['telegram','demo','https://t.me/demo_user'],
    ['telegram','','http://t.me/demo_user'], ['kook','','https://kookapp.cn/join'],
    ['other','','https://x.bit.ly/join'], ['other','','https://t.cn/join'], ['other','','https://bit.ly./join'],
    ['other','','https://user@example.net/join'], ['other','','javascript:alert(1)'],
  ];
  for (const args of denied) assert.throws(() => validateGroupCredentials(...args), undefined, args.join(' '));
  assert.throws(() => validateCommunityGroup({...sample, country:'XX'}), /country/);
  assert.throws(() => validateCommunityGroup({...sample, subdivisionCode:'JP-13'}), /subdivisionCode/);
  const online = validateCommunityGroup({...sample, scope:'online', authorUserId:'private', lat:35});
  assert.equal(online.locationPrecision, 'online');
  for (const key of ['country','subdivisionCode','city','cityId']) assert.equal(online[key], '');
  assert.equal(online.authorUserId, undefined);
  assert.equal(online.lat, undefined);
});

async function fixture(t, initialize = db => applySchema(db, schema), {resolveFetchImpl} = {}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const db = createSqliteAdapter(sqlite);
  await initialize(db);
  let now = Date.UTC(2026, 11, 9);
  const handler = createCommunityGroupsHttpHandler({
    db, now: () => now, env:{COMMUNITY_GROUPS_REVIEWERS:'staff', NEARBY_ALLOWED_ORIGINS:'https://mirror.example'},
    fetchImpl: async (_, request) => Response.json({viewer:{kind:'user',userId:request.headers.cookie.split('=')[1],displayName:'Test account'}}),
    resolveFetchImpl,
  });
  return {db, sqlite, handler, advance: ms => {now += ms;}, async call(path = '', {actor, body, ip = '127.0.0.1', origin, expected, idempotencyKey} = {}) {
    const headers = {'cf-connecting-ip':ip};
    if (actor) headers.cookie = 'session=' + actor;
    if (origin) headers.origin = origin;
    if (expected !== undefined) headers['x-community-group-account'] = expected;
    if (idempotencyKey !== undefined) headers['idempotency-key'] = idempotencyKey;
    if (body) headers['content-type'] = 'application/json';
    const response = await handler(new Request('https://wiki.example/api/community-groups' + path, {
      headers, ...(body ? {method:'POST',body:JSON.stringify(body)} : {}),
    }));
    return {status:response.status, headers:response.headers, body:await response.json()};
  }};
}

test('the sole initial group satisfies ordinary submission validation', () => {
  assert.deepEqual(INITIAL_COMMUNITY_GROUPS.map(group => group.id), ['kamitsubaki-wiki-qq-main']);
  for (const {id, status, ...payload} of INITIAL_COMMUNITY_GROUPS) {
    assert.equal(status, 'published', id);
    assert.deepEqual(validateCommunityGroup(payload), payload, id);
  }
});

const migrate = db => applySchema(db, migration);

test('review details distinguish an update and show the currently published group', async t => {
  const {call}=await fixture(t,migrate);
  const original=INITIAL_COMMUNITY_GROUPS[0];
  const result=await call('/submissions',{actor:'author',body:{
    ...submitted, submissionKind:'update', groupId:original.id,
    payload:{...original,name:'Proposed group name'},
  }});
  assert.ok(result.status===200||result.status===201);
  const review=await call('/reviews/'+result.body.id,{actor:'staff'});
  assert.equal(review.body.data.request.submissionKind,'update');
  assert.equal(review.body.data.request.groupId,original.id);
  assert.equal(review.body.data.currentGroup.name,original.name);
  assert.equal(review.body.data.revisions[0].snapshot.content.name,'Proposed group name');
});

test('changing an invite URL cannot publish a second active group with the same QQ code', async t => {
  const {call, sqlite}=await fixture(t,migrate);
  const original=INITIAL_COMMUNITY_GROUPS[0];
  // Rejected upfront at submission time with 409 duplicate_group
  const result=await call('/submissions',{actor:'author',body:{
    ...submitted, payload:{...sample,groupCode:original.groupCode,inviteUrl:'https://qm.qq.com/q/different'},
  }});
  assert.equal(result.status,409);
  assert.equal(result.body.error.code,'duplicate_group');

  // Even if a conflicting pending revision already exists before publication, approval enforces the DB unique index
  const now=Date.UTC(2026,11,9);
  const payload=JSON.stringify({...sample,groupCode:original.groupCode,inviteUrl:'https://qm.qq.com/q/different'});
  sqlite.prepare(`INSERT INTO community_group_revisions
    (id,author_user_id,created_at,group_id,submission_kind,payload_json,review_contact,ownership_proof,consent_confirmed,status,base_group_updated_at,updated_at,submitted_at)
    VALUES ('legacy-dup','author',?,NULL,'create',?,'c','p',1,'submitted',NULL,?,?)`).run(now,payload,now,now);
  const review=await call('/reviews/legacy-dup/decision',{actor:'staff',body:{version:1,status:'approved'}});
  assert.equal(review.status,409);
  assert.equal(review.body.error.code,'duplicate_group');
});
for (const [name, initialize, repeat] of [
  ['D1 migration', migrate, migrate],
  ['local seed', async db => {
    await applySchema(db, schema);
    await seedInitialCommunityGroups(db);
  }, seedInitialCommunityGroups],
]) {
  test(`${name} publishes one searchable group and preserves existing records on replay`, async t => {
    const {call, db} = await fixture(t, initialize);
    const [initial] = INITIAL_COMMUNITY_GROUPS;
    const listing = '?country=CN&chinaMap=1';
    const count = () => db.first('SELECT count(*) AS total FROM community_groups');
    const assertListed = async expected => {
      const {status, body} = await call(listing);
      assert.equal(status, 200);
      assert.equal(body.total, 1);
      assert.equal(body.items.length, 1);
      const {staleHint, verifiedAt, updatedAt, ...group} = body.items[0];
      assert.deepEqual(group, expected);
      assert.equal(staleHint, false);
      assert.ok(Number.isFinite(Date.parse(verifiedAt)));
      assert.ok(Number.isFinite(Date.parse(updatedAt)));
      assert.equal((await count()).total, 1);
    };
    await assertListed(initial);
    await repeat(db);
    await assertListed(initial);

    // An existing group can use a different invite URL and still own this QQ code.
    const existing = {...initial, id: 'existing-qq-group', inviteUrl: 'https://qm.qq.com/q/existing'};
    await db.run('UPDATE community_groups SET id = ?, invite_url = ? WHERE id = ?', [existing.id, existing.inviteUrl, initial.id]);
    await repeat(db);
    await assertListed(existing);
    await db.run('UPDATE community_groups SET id = ? WHERE id = ?', [initial.id, existing.id]);

    const review = async (submissionKind, payload) => {
      const revision = await call('/submissions', {actor: 'owner', body: {
        ...submitted, submissionKind, groupId: initial.id, payload,
      }});
      assert.equal(revision.status, 200);
      const decision = await call('/reviews/' + revision.body.id + '/decision', {actor: 'staff', body: {
        status: 'approved', version: revision.body.version,
      }});
      assert.equal(decision.status, 200);
    };
    const updated = {...existing, id: initial.id, name: '审核后群名'};
    await review('update', updated);
    await repeat(db);
    await assertListed(updated);

    await review('archive', updated);
    await repeat(db);
    assert.equal((await call(listing)).body.total, 0);
    assert.equal((await count()).total, 1);
    assert.equal((await db.first('SELECT status FROM community_groups WHERE id = ?', [initial.id])).status, 'archived');
  });
}

test('batch adapters preserve ordered affected-row counts, including zero-row writes', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const local = createSqliteAdapter(sqlite);
  await local.run('CREATE TABLE counts (id INTEGER PRIMARY KEY, value TEXT)');
  const d1 = createD1Adapter({
    prepare: sql => ({bind: (...params) => [sql, params]}),
    batch: async statements => (await local.batch(statements)).map(({changes}) => ({meta: {changes}})),
  });
  for (const [id, db] of [[1, local], [2, d1]]) {
    assert.deepEqual(await db.batch([
      ['INSERT INTO counts VALUES (?, ?)', [id, 'created']],
      ['UPDATE counts SET value=? WHERE id=?', ['ignored', 0]],
      ['UPDATE counts SET value=? WHERE id=?', ['updated', id]],
    ]), [{changes: 1}, {changes: 0}, {changes: 1}]);
    assert.deepEqual(await db.batch([]), []);
  }
});

test('credentialed CORS accepts only configured origins and checks the account header after Cookie auth', async t => {
  const {call, handler} = await fixture(t);
  assert.equal(communityGroupsApi('https://account.example/'), 'https://account.example/api/community-groups');
  assert.equal(communityGroupsApi(' '), '/api/community-groups');
  const preflight = await handler(new Request('https://wiki.example/api/community-groups/reviews', {
    method: 'OPTIONS', headers: {origin: 'https://mirror.example', 'access-control-request-method': 'GET',
      'access-control-request-headers': 'x-community-group-account'},
  }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://mirror.example');
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
  assert.match(preflight.headers.get('access-control-allow-headers'), /\bx-community-group-account\b/);
  assert.match(preflight.headers.get('vary'), /\bOrigin\b/);
  const allowed = await call('/submissions', {actor:'owner', body:submitted, origin:'https://mirror.example', expected:'owner'});
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://mirror.example');
  assert.equal((await call('/reviews/' + allowed.body.id, {expected:'staff'})).status, 401);
  assert.equal((await call('/reviews/' + allowed.body.id, {actor:'other', expected:'staff'})).status, 409);
  assert.equal((await call('/reviews/' + allowed.body.id, {actor:'owner', expected:''})).status, 409);
  const denied = await call('/reviews/' + allowed.body.id, {actor:'staff', origin:'https://other.example'});
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});

test('author draft, moderation, discussion, resubmission and public search preserve the private/public boundary', async t => {
  const {call, sqlite} = await fixture(t);
  const save = (body, actor = 'owner') => call('/submissions', {actor, body});
  const approve = (id, version) => call('/reviews/'+id+'/decision', {actor:'staff',body:{status:'approved',version}});
  assert.equal((await call('/submissions', {body:submitted})).status, 401);
  assert.equal((await call('/submissions', {body:submitted, actor:'owner', origin:'https://elsewhere.example'})).status, 403);
  assert.equal((await call('/submissions', {body:submitted, actor:'owner', expected:'different'})).status, 409);
  const draft = await save({...submitted, action:'save', payload:{platform:'qq', name:'草稿', authorUserId:'injected'}});
  const id = draft.body.id;
  assert.equal(draft.body.status, 'draft');
  assert.equal((await call('/submissions/'+id, {actor:'staff'})).status, 404);
  assert.equal((await call('/submissions/'+id, {actor:'other'})).status, 404);
  const first = await save({...submitted, id, version:1});
  assert.equal(first.status, 200);
  assert.equal(first.body.status, 'submitted');
  assert.equal(first.body.reviewContact, undefined);
  assert.equal((await save({...submitted, id, version:1})).status, 409);
  assert.equal((await call()).body.total, 0);
  const underReview = await call('/reviews/'+id, {actor:'staff'});
  assert.equal(underReview.body.data.moderation.reviewContact, submitted.reviewContact);
  assert.equal((await call('/reviews/'+id, {actor:'owner'})).body.data.moderation, undefined);
  assert.equal((await call('/reviews/'+id+'/decision', {actor:'owner',body:{status:'approved',version:2}})).status, 403);
  const revision = await call('/reviews/'+id+'/decision', {actor:'staff',body:{status:'changes',version:2,note:'Please clarify'}});
  assert.equal(revision.body.data.status, 'changes');
  const reply = {body:'Clarified',operationId:'reply-1'};
  await call('/reviews/'+id+'/messages', {actor:'owner',body:reply});
  await call('/reviews/'+id+'/messages', {actor:'owner',body:reply});
  assert.equal((await call('/reviews/'+id, {actor:'owner'})).body.data.threads[0].messages.length, 1);
  const resubmitted = await save({...submitted, id, version:3, reviewContact:'', ownershipProof:''});
  assert.equal(resubmitted.body.version, 4);
  const published = await approve(id, 4);
  assert.equal(published.body.data.status, 'approved');
  const groupId = published.body.data.groupId;
  const publicTable = sqlite.prepare('PRAGMA table_info(community_groups)').all().map(row => row.name);
  assert(!publicTable.some(name => /author|proof|contact/.test(name)));
  const detail = await call('/reviews/'+id, {actor:'owner'});
  assert.equal(detail.body.data.events[0].data.note, 'Please clarify');
  assert.equal(detail.body.data.revisions.length, 2);

  const jp = await save({...submitted,payload:{...sample, name:'東京观测者', groupCode:'555555', country:'JP',
    subdivisionCode:'JP-13',subdivision:'東京都',city:'東京',cityId:'jp-tokyo'}});
  assert.equal((await approve(jp.body.id, 1)).status, 200);
  const cross = await call('?q='+encodeURIComponent('觀測者')+'&country=CN&locale=zh-tw&limit=1');
  assert.equal(cross.body.total, 2);
  assert.equal(cross.body.nextOffset, 1);
  assert.deepEqual(cross.body.matchedSubdivisions, ['CN-GD','JP-13']);
  assert.equal((await call('?subdivisionCode=CN-GD&q='+encodeURIComponent('观测者'))).body.total, 1);
  assert.equal((await call('?q=123456')).body.items[0].id, groupId);
  assert.equal((await call('?q=12345')).body.total, 0);
  assert.equal((await call('?q='+encodeURIComponent('演出'))).body.total, 2);
  assert.equal((await call('?q='+encodeURIComponent('觀測者')+'&locale=en')).body.total, 2);
  assert.equal((await call('/facets?country=CN')).body.subdivisions[0].groupCount, 1);
  for (const publicResponse of [cross, await call('/items/'+groupId), await call('/facets?country=CN')]) {
    assert.doesNotMatch(JSON.stringify(publicResponse.body), /reviewContact|ownershipProof|authorUserId|private@example|private proof/);
  }
  // Duplicate of already-published group is rejected at submit time
  const duplicate = await save(submitted);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'duplicate_group');
  // Withdrawal of a fresh pending group works and blocks subsequent approval
  const withdrawable = await save({...submitted, payload:{...sample, name:'可撤回群', groupCode:'777888'}});
  assert.equal(withdrawable.status, 200);
  const withdrawal = await save({action:'withdraw',id:withdrawable.body.id,version:1});
  assert.equal(withdrawal.body.status, 'withdrawn');
  assert.equal((await approve(withdrawable.body.id, 1)).status, 409);
  const archives = await Promise.all([1,2].map(() => save({...submitted, submissionKind:'archive', groupId})));
  const archived = await Promise.all(archives.map(res => approve(res.body.id, 1)));
  assert.deepEqual(archived.map(row => row.status).sort(), [200,409]);
  assert.equal((await call('/items/'+groupId)).status, 404);
  assert.equal((await call('?country=CN')).body.total, 0);
});

test('contending submissions and review decisions persist only the winning snapshot and note', async t => {
  const {call, sqlite} = await fixture(t);
  const draft = await call('/submissions', {actor:'owner', body:{...submitted, action:'save'}});
  const id = draft.body.id;
  const submissions = await Promise.all(['案一', '案二'].map(name =>
    call('/submissions', {actor:'owner', body:{...submitted, id, version:1, payload:{...sample, name}}})));
  assert.deepEqual(submissions.map(row => row.status).sort(), [200, 409]);
  const snapshots = sqlite.prepare('SELECT payload_json FROM community_group_review_versions WHERE revision_id=?').all(id);
  assert.deepEqual(snapshots.map(row => JSON.parse(row.payload_json).name),
    [submissions.find(row => row.status === 200).body.payload.name]);
  const decisions = ['first note', 'second note'];
  const results = await Promise.all(decisions.map(note =>
    call('/reviews/'+id+'/decision', {actor:'staff', body:{status:'approved', version:2, note}})));
  assert.deepEqual(results.map(row => row.status).sort(), [200, 409]);
  assert.equal((await call()).body.total, 1);
  const events = sqlite.prepare('SELECT note FROM community_group_review_events WHERE revision_id=?').all(id);
  assert.deepEqual(events.map(row => row.note), [decisions[results.findIndex(row => row.status === 200)]]);
});

test('only independent recent IP hashes count toward the stale hint and reports are rate limited', async t => {
  const {call, advance, sqlite} = await fixture(t);
  const rev = await call('/submissions', {actor:'owner', body:submitted});
  const published = await call('/reviews/'+rev.body.id+'/decision', {actor:'staff',body:{status:'approved',version:1}});
  const id = published.body.data.groupId;
  const path = '/' + id + '/reports';
  const report = ip => call(path, {ip,body:{reason:'full'}});
  assert.equal((await call(path, {body:{reason:'x'.repeat(33)}})).status, 400);
  assert.equal((await call(path, {body:{reason:'x'.repeat(2000)}})).status, 413);
  for (let i=0;i<5;i++) assert.equal((await report('192.0.2.1')).status, 201);
  const blocked = await report('192.0.2.1');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('retry-after'), '60');
  assert.equal((await call()).body.items[0].staleHint, false);
  await report('192.0.2.2');
  assert.equal((await call('/items/'+id+'/report', {ip:'192.0.2.3',body:{reason:'full'}})).status, 201);
  const item = (await call()).body.items[0];
  assert.equal(item.staleHint, true);
  assert.equal((await call('/items/'+id)).body.staleHint, true);
  assert.equal(item.status, 'published');
  assert(sqlite.prepare('SELECT client_hash FROM community_group_reports').all().every(row => /^ip-[a-f0-9]{16}$/.test(row.client_hash)));
  advance(14*86400000 + 1);
  assert.equal((await call()).body.items[0].staleHint, false);
});

test('group review editor paths are localized and encode resource IDs', () => {
  for (const locale of GROUP_LOCALES) {
    assert.equal(reviewEditorPath(locale, 'groups', {resourceId:'r/1'}), '/' + locale + '/community/groups/apply/?revision=r%2F1');
  }
});

test('QQ and multi-platform share parser extracts fields, decodes busi_data safely and auto-derives QQ avatars', async t => {
  const shareText = '点击链接加入群聊【神椿观测站wiki交流群】：https://qm.qq.com/q/5xdXjKAUyQ';
  const parsed = parseGroupShareText(shareText);
  assert.equal(parsed.platform, 'qq');
  assert.equal(parsed.name, '神椿观测站wiki交流群');
  assert.equal(parsed.inviteUrl, 'https://qm.qq.com/q/5xdXjKAUyQ');
  assert.equal(parsed.groupCode, '');
  assert.equal(parsed.needsRemoteResolve, true);

  // Pure numeric QQ group code auto-generates avatar URL
  const fromCode = parseGroupShareText('1056086519');
  assert.equal(fromCode.platform, 'qq');
  assert.equal(fromCode.groupCode, '1056086519');
  assert.equal(fromCode.avatarUrl, 'https://p.qlogo.cn/gh/1056086519/1056086519/640');
  assert.equal(isAutoQqGroupAvatarUrl(fromCode.avatarUrl), true);
  assert.equal(isAutoQqGroupAvatarUrl('https://p.qlogo.cn/gh/1056086519/1056086519/'), true);
  assert.equal(isAutoQqGroupAvatarUrl('https://cdn.example.com/custom.png'), false);

  // busi_data extracts groupCode and ignores sharer uin
  const busi = Buffer.from(JSON.stringify({groupCode: '1056086519', uin: '999888777'})).toString('base64url');
  const universalUrl = `https://qun.qq.com/universal-share/share?ac=1&authKey=abc&busi_data=${busi}`;
  assert.equal(extractQqGroupCodeFromUrl(universalUrl), '1056086519');
  const parsedUniversal = parseGroupShareText(`加入群聊【上海同好群】${universalUrl}`);
  assert.equal(parsedUniversal.groupCode, '1056086519');
  assert.equal(parsedUniversal.name, '上海同好群');
  assert.equal(parsedUniversal.avatarUrl, qqGroupAvatarUrl('1056086519', 640));
  assert.equal(parsedUniversal.needsRemoteResolve, false);

  // Telegram & Discord recognition
  const tg = parseGroupShareText('欢迎加入 https://t.me/kamitsubaki_fans');
  assert.equal(tg.platform, 'telegram');
  assert.equal(tg.groupCode, '@kamitsubaki_fans');
  assert.equal(tg.inviteUrl, 'https://t.me/kamitsubaki_fans');

  const dc = parseGroupShareText('https://discord.gg/kamitsubaki');
  assert.equal(dc.platform, 'discord');
  assert.equal(dc.inviteUrl, 'https://discord.gg/kamitsubaki');

  // Remote redirect resolver extracts groupCode from whitelisted redirect and blocks non-QQ SSRF redirects
  const resolved = await resolveQqShareInput(shareText, {
    fetchImpl: async url => {
      if (String(url).startsWith('https://qm.qq.com/q/')) {
        return new Response(null, {status: 302, headers: {location: universalUrl}});
      }
      throw new Error('should not fetch beyond resolved code+name');
    },
  });
  assert.equal(resolved.groupCode, '1056086519');
  assert.equal(resolved.avatarUrl, 'https://p.qlogo.cn/gh/1056086519/1056086519/640');
  assert.equal(resolved.resolvedRemotely, true);

  let ssrfAttempted = false;
  const blocked = await resolveQqShareInput('https://qm.qq.com/q/evilhop', {
    fetchImpl: async url => {
      if (String(url).startsWith('https://qm.qq.com/')) {
        return new Response(null, {status: 302, headers: {location: 'https://169.254.169.254/latest/meta-data/'}});
      }
      ssrfAttempted = true;
      return new Response('secret', {status: 200});
    },
  });
  assert.equal(ssrfAttempted, false);
  assert.ok(blocked.warnings.includes('redirect_outside_qq'));

  // HTTP /resolve-qq endpoint enforces authentication and resolves QQ short link
  const {call} = await fixture(t, db => applySchema(db, schema), {
    resolveFetchImpl: async url => {
      if (String(url).startsWith('https://qm.qq.com/')) {
        return new Response(null, {status: 302, headers: {location: universalUrl}});
      }
      return new Response('', {status: 404});
    },
  });
  assert.equal((await call('/resolve-qq', {body: {text: shareText}})).status, 401);
  const ok = await call('/resolve-qq', {actor: 'owner', body: {text: shareText}});
  assert.equal(ok.status, 200);
  assert.equal(ok.body.groupCode, '1056086519');
  assert.equal(ok.body.name, '神椿观测站wiki交流群');
  assert.equal(ok.body.avatarUrl, 'https://p.qlogo.cn/gh/1056086519/1056086519/640');
});

test('communityGroupCard auto-falls back to QQ group avatar and displays size tier and joining note', () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    assert.equal(resolveGroupAvatarUrl({platform: 'qq', groupCode: '1056086519', avatarUrl: ''}), 'https://p.qlogo.cn/gh/1056086519/1056086519/640');
    const card = communityGroupCard({
      id: 'g1',
      platform: 'qq',
      groupCode: '1056086519',
      inviteUrl: 'https://qm.qq.com/q/5xdXjKAUyQ',
      avatarUrl: '',
      sourceLocale: 'zh',
      name: '神椿观测群',
      summary: '交流与演出拼车',
      joinMode: 'approval',
      joinPrompt: '请备注最喜欢的成员',
      sizeTier: 'm',
      tags: ['live'],
      scope: 'subdivision',
      subdivision: '上海市',
      translations: {},
      verifiedAt: '2026-12-20T00:00:00.000Z',
    }, {locale: 'zh', onReport: () => {}});
    const img = card.querySelector('.nearby-group-avatar img');
    assert.ok(img);
    assert.equal(img.src, 'https://p.qlogo.cn/gh/1056086519/1056086519/640');
    assert.equal(img.referrerPolicy, 'no-referrer');
    assert.match(card.textContent, /100–500 人/);
    assert.match(card.textContent, /入群说明：请备注最喜欢的成员/);
    assert.ok(card.querySelector('.nearby-group-code-btn code')?.textContent === '1056086519');
    assert.ok(card.querySelector('.nearby-group-join-btn')?.getAttribute('href') === 'https://qm.qq.com/q/5xdXjKAUyQ');
  } finally {
    globalThis.document = prevDoc;
    dom.window.close();
  }
});

test('D1 trigger total_changes semantics, duplicate pending guard and Idempotency-Key work in shared communityGroups service', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  await applySchema(createSqliteAdapter(sqlite), schema);
  sqlite.exec(`
    CREATE TABLE admin_metric_versions (key TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0);
    INSERT INTO admin_metric_versions(key, version) VALUES ('community-groups-pending', 0), ('community-groups-flagged', 0);
    CREATE TRIGGER trig_rev_ins AFTER INSERT ON community_group_revisions BEGIN
      UPDATE admin_metric_versions SET version = version + 1 WHERE key = 'community-groups-pending';
    END;
    CREATE TRIGGER trig_rev_upd AFTER UPDATE ON community_group_revisions BEGIN
      UPDATE admin_metric_versions SET version = version + 1 WHERE key = 'community-groups-pending';
    END;
    CREATE TRIGGER trig_grp_ins AFTER INSERT ON community_groups BEGIN
      UPDATE admin_metric_versions SET version = version + 1 WHERE key = 'community-groups-flagged';
    END;
    CREATE TRIGGER trig_grp_upd AFTER UPDATE ON community_groups BEGIN
      UPDATE admin_metric_versions SET version = version + 1 WHERE key = 'community-groups-flagged';
    END;
  `);

  // D1-like adapter whose meta.changes uses total_changes() delta (includes trigger side-effects -> 2)
  const d1Mock = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      let bound = [];
      return {
        bind(...params) { bound = params; return this; },
        async first() { return stmt.get(...bound) ?? null; },
        async all() { return { results: stmt.all(...bound) }; },
        async run() {
          const before = Number(sqlite.prepare('SELECT total_changes() AS n').get().n);
          stmt.run(...bound);
          const after = Number(sqlite.prepare('SELECT total_changes() AS n').get().n);
          return { meta: { changes: after - before } };
        },
      };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };

  let now = Date.UTC(2026, 11, 25);
  const handler = createCommunityGroupsHttpHandler({
    db: createD1Adapter(d1Mock),
    now: () => now,
    env: { COMMUNITY_GROUPS_REVIEWERS: 'staff' },
    fetchImpl: async (_, req) => Response.json({ viewer: { kind: 'user', userId: req.headers.cookie.split('=')[1], displayName: 'User' } }),
  });
  const call = async (path, { actor, body, idempotencyKey } = {}) => {
    const headers = { 'cf-connecting-ip': '127.0.0.1' };
    if (actor) headers.cookie = 'session=' + actor;
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    if (body) headers['content-type'] = 'application/json';
    const res = await handler(new Request('https://wiki.example/api/community-groups' + path, {
      headers,
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    }));
    return { status: res.status, headers: res.headers, body: await res.json() };
  };

  const draft = await call('/submissions', {
    actor: 'owner',
    idempotencyKey: 'site-cg-key-0001',
    body: { ...submitted, action: 'save' },
  });
  assert.equal(draft.status, 200);
  const draftReplay = await call('/submissions', {
    actor: 'owner',
    idempotencyKey: 'site-cg-key-0001',
    body: { ...submitted, action: 'save' },
  });
  assert.equal(draftReplay.status, 200);
  assert.equal(draftReplay.headers.get('x-idempotent-replay'), 'true');
  assert.equal(draftReplay.body.id, draft.body.id);

  const sub = await call('/submissions', {
    actor: 'owner',
    body: { ...submitted, id: draft.body.id, version: draft.body.version },
  });
  assert.equal(sub.status, 200);
  assert.equal(sub.body.status, 'submitted');

  // Same author repeating submit without id returns existing pending revision idempotently
  const sameAuthor = await call('/submissions', { actor: 'owner', body: submitted });
  assert.equal(sameAuthor.status, 200);
  assert.equal(sameAuthor.headers.get('x-idempotent-replay'), 'true');
  assert.equal(sameAuthor.body.id, sub.body.id);

  // Different author gets 409 duplicate_pending
  const otherAuthor = await call('/submissions', { actor: 'other', body: submitted });
  assert.equal(otherAuthor.status, 409);
  assert.equal(otherAuthor.body.error.code, 'duplicate_pending');

  // Withdraw -> re-submit -> approve all succeed under meta.changes === 2
  const withdrawn = await call('/submissions', { actor: 'owner', body: { action: 'withdraw', id: sub.body.id, version: sub.body.version } });
  assert.equal(withdrawn.status, 200);
  const resubmitted = await call('/submissions', { actor: 'owner', body: { ...submitted, id: withdrawn.body.id, version: withdrawn.body.version } });
  assert.equal(resubmitted.status, 200);
  const approved = await call(`/reviews/${resubmitted.body.id}/decision`, {
    actor: 'staff',
    body: { status: 'approved', version: resubmitted.body.version, note: 'ok' },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.status, 'approved');
});

test('expanded preset tags, custom tags, multi-dimensional filters, and localized card locations work end-to-end', async (t) => {
  const validated = validateCommunityGroup({
    ...sample,
    tags: ['general', 'meetup', 'merch', '花谱同好', '上海面基'],
    sizeTier: 'm',
  });
  assert.deepEqual(validated.tags, ['general', 'meetup', 'merch', '花谱同好', '上海面基']);
  assert.throws(() => validateCommunityGroup({ ...sample, tags: ['a', 'b', 'c', 'd', 'e', 'f'] }), /tags/);
  assert.throws(() => validateCommunityGroup({ ...sample, tags: ['<script>'] }), /tags/);
  assert.throws(() => validateCommunityGroup({ ...sample, tags: ['花谱', '花谱'] }), /tags/);

  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const card = communityGroupCard(
      { ...validated, id: 'custom-tag-card', subdivisionCode: 'CN-BJ', subdivision: 'Beijing', city: 'Beijing' },
      { locale: 'zh', preview: true },
    );
    const loc = card.querySelector('.nearby-group-loc')?.textContent || '';
    assert.equal(loc, '北京市', 'card location localizes CN-BJ and deduplicates Beijing / Beijing');
    const chips = [...card.querySelectorAll('.nearby-group-chip')].map((el) => el.textContent);
    assert.ok(chips.includes('线下聚会'));
    assert.ok(chips.includes('周边 / 谷子'));
    assert.ok(chips.includes('花谱同好'));
    assert.ok(chips.includes('上海面基'));
  } finally {
    globalThis.document = prevDoc;
    dom.window.close();
  }

  const { call } = await fixture(t, migrate);
  const sub = await call('/submissions', {
    actor: 'author',
    body: {
      ...submitted,
      payload: {
        ...sample,
        groupCode: '888999111',
        inviteUrl: 'https://qm.qq.com/q/customtags',
        tags: ['meetup', '花谱应援'],
        sizeTier: 'm',
      },
    },
  });
  assert.equal(sub.status, 200);
  const ok = await call(`/reviews/${sub.body.id}/decision`, {
    actor: 'staff',
    body: { status: 'approved', version: sub.body.version, note: 'ok' },
  });
  assert.equal(ok.status, 200);

  const byCustomTag = await call('?tag=' + encodeURIComponent('花谱应援') + '&sizeTier=m&regionGroup=cn');
  assert.equal(byCustomTag.status, 200);
  assert.equal(byCustomTag.body.items.length, 1);
  assert.equal(byCustomTag.body.items[0].groupCode, '888999111');

  const facetRes = await call('/facets');
  assert.equal(facetRes.status, 200);
  assert.ok(facetRes.body.tags.some((item) => item.tag === '花谱应援' && item.groupCount === 1));
});

test('GROUP_COUNTRIES exposes the complete 249 ISO 3166-1 alpha-2 country/region set matching isGroupCountry', () => {
  assert.equal(GROUP_COUNTRIES.length, 249);
  assert.equal(new Set(GROUP_COUNTRIES).size, 249);
  for (const code of GROUP_COUNTRIES) {
    assert.match(code, /^[A-Z]{2}$/);
    assert.equal(isGroupCountry(code), true, code);
  }
  for (const required of ['CN', 'JP', 'US', 'TW', 'HK', 'MO']) {
    assert.equal(GROUP_COUNTRIES.includes(required), true, required);
  }
  assert.equal(GROUP_COUNTRIES.includes('XK'), false);
});
