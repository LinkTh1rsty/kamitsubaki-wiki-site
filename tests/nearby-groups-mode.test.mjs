import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { initNearbyGroupsMode, groupCountLevel, locateOfficial, mergeOfficialMultiDayEvents, readGroupsLocation, readNearbyMode, regionNames } from '../src/scripts/nearbyGroupsMode.js';
import { nearbyCopy } from '../src/lib/nearbyCopy.mjs';
import { communityGroupsCopy } from '../src/lib/communityGroupsCopy.mjs';
import { activityGroupMapHref } from '../src/lib/activityPresentation.mjs';
import { isGroupSubdivision } from '../src/lib/communityGroupsSchema.mjs';
import { trackActivity } from '../src/lib/activityClient.js';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const china = JSON.parse(await read('public/maps/community-groups/cn.json'));
const japan = JSON.parse(await read('public/maps/community-groups/jp.json'));

const fold = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
function buildRegionIndex() {
  const index = new Map();
  for (const data of [china, japan]) {
    for (const region of data.regions) {
      for (const name of regionNames(region)) {
        const key = fold(name);
        if (key.length < 2) continue;
        if (!index.has(key)) index.set(key, new Set());
        index.get(key).add(region.code);
      }
    }
  }
  return index;
}

test('the China map includes Hong Kong, Macao and Taiwan and the Japan map covers all 47 prefectures', () => {
  for (const [country, expected, map] of [['CN', 34, china], ['JP', 47, japan]]) {
    assert.equal(map.regions.length, expected);
    assert.equal(new Set(map.regions.map(row => row.code)).size, expected);
    assert(map.regions.every(row => isGroupSubdivision(row.code, country) && row.path.startsWith('M')));
  }
  for (const code of ['CN-HK', 'CN-MO', 'CN-TW']) assert.ok(china.regions.some(region => region.code === code));
  assert.ok(china.inset.land && china.inset.lines && china.attribution && china.reference);
  assert.equal(china.inset.lines.split('M').length - 1, 10);
  assert.deepEqual([0, 1, 2, 4, 5, 25].map(groupCountLevel), [0, 1, 2, 2, 3, 3]);
});

test('route parameters give groups and activities the same ISO location keys', () => {
  for (const mode of ['offline', 'hybrid']) {
    const href = activityGroupMapHref({mode, country: 'JP', subdivisionCode: 'JP-13'}, 'ja');
    assert.equal(href, '/ja/nearby/?mode=groups&country=JP&subdivision=JP-13');
    assert.deepEqual(readGroupsLocation(new URL(href, 'https://example.test').searchParams), {country: 'JP', subdivision: 'JP-13', q: '', platform: ''});
  }
  assert.equal(activityGroupMapHref({mode: 'online', country: 'JP', subdivisionCode: 'JP-13'}, 'ja'), '');
  assert.equal(readGroupsLocation(new URLSearchParams('country=JP&subdivision=CN-GD')).subdivision, '');
  assert.equal(readGroupsLocation(new URLSearchParams('country=online')).country, 'online');
  assert.equal(readGroupsLocation(new URLSearchParams('country=CN&subdivision=CN-TW')).country, 'TW');
  assert.equal(activityGroupMapHref({mode: 'offline', country: 'HK'}, 'zh'), '/zh/nearby/?mode=groups&country=HK');
});

test('only explicit user mode or legacy user filters opt into nearby observers', () => {
  for (const query of ['', 'country=HK', 'q=group', 'mode=groups&online=1&radius=100']) {
    assert.equal(readNearbyMode(new URLSearchParams(query)), 'groups', query);
  }
  for (const query of ['mode=users', 'radius=1000', 'online=0']) {
    assert.equal(readNearbyMode(new URLSearchParams(query)), 'users', query);
  }
});

test('official locations resolve to exactly one division or are skipped', () => {
  const index = buildRegionIndex();
  assert.deepEqual(locateOfficial(index, '上海市'), {country: 'CN', code: 'CN-SH'});
  assert.deepEqual(locateOfficial(index, '广东'), {country: 'CN', code: 'CN-GD'});
  assert.deepEqual(locateOfficial(index, '廣東'), {country: 'CN', code: 'CN-GD'});
  assert.deepEqual(locateOfficial(index, '中国香港'), {country: 'HK', code: ''});
  assert.deepEqual(locateOfficial(index, '澳門百老匯'), {country: 'MO', code: ''});
  assert.deepEqual(locateOfficial(index, '臺灣'), {country: 'TW', code: ''});
  assert.deepEqual(locateOfficial(index, 'Tokyo'), {country: 'JP', code: 'JP-13'});
  assert.deepEqual(locateOfficial(index, 'IMAGINARY BASE AKIHABARA'), {country: 'JP', code: 'JP-13'});
  assert.deepEqual(locateOfficial(index, 'Kanadevia Hall（TOKYO DOME CITY HALL） ／ SINGULAR LIVE（online）'), {country: 'JP', code: 'JP-13'});
  assert.deepEqual(locateOfficial(index, 'ぴあアリーナMM'), {country: 'JP', code: 'JP-14'});
  assert.deepEqual(locateOfficial(index, '幕張メッセ'), {country: 'JP', code: 'JP-12'});
  assert.deepEqual(locateOfficial(index, '水戸'), {country: 'JP', code: 'JP-08'});
  assert.equal(locateOfficial(index, 'テレビ愛知（テレビ放送） ／ radiko'), null);
  assert.equal(locateOfficial(index, 'カラオケ館 全店舗'), null);
  assert.equal(locateOfficial(index, '新宿 / 横浜'), null);
  assert.equal(locateOfficial(index, 'Online stream'), null);
  assert.equal(locateOfficial(index, ''), null);
});

test('official hybrid venues and multilingual overseas locations resolve to the physical region', () => {
  const index = buildRegionIndex();
  const examples = [
    ['お台場海浜公園（東京）・YouTube（online）', 'JP', 'JP-13'],
    ['会場（東京・恵比寿）／YouTube（online）', 'JP', 'JP-13'],
    ['会場（茨城・水戸）・YouTube', 'JP', 'JP-08'],
    ['한국', 'KR'], ['アニメイト（韓国・ソウル弘大）', 'KR', 'KR-11'], ['Animate Hongdae, Korea', 'KR', 'KR-11'], ['韩国首尔', 'KR', 'KR-11'],
    ['Malaysia', 'MY'], ['马来西亚吉隆坡', 'MY', 'MY-14'], ['マレーシア（クアラルンプール）', 'MY', 'MY-14'], ['Kuala Lumpur, Malaysia', 'MY', 'MY-14'],
    ['USA', 'US'], ['美国洛杉矶', 'US', 'US-CA'], ['Los Angeles, USA', 'US', 'US-CA'],
    ['新加坡', 'SG'], ['タイ・バンコク', 'TH'], ['Paris, France', 'FR'], ['ロンドン', 'GB'],
    ['Deutschland', 'DE'], ['Melbourne, Australia', 'AU'], ['Toronto, Canada', 'CA'],
  ];
  for (const [location, country, code = ''] of examples) assert.deepEqual(locateOfficial(index, location), {country, code}, location);
  assert.deepEqual(locateOfficial(index, '서울（YouTube配信）'), {country:'KR',code:'KR-11'});
  assert.equal(locateOfficial(index, 'São Paulo'), null);
  assert.equal(locateOfficial(index, 'Seoul / Tokyo'), null);
});

function officialOccurrence(id, day, overrides = {}) {
  return {id, source: 'official', title: 'Gallery Exhibition', location: 'IMAGINARY BASE AKIHABARA',
    status: 'upcoming', artist: 'KAF', sourceUrl: 'https://example.test/' + id,
    schedule: {kind: 'allDay', startDate: day, endDate: day, timeZone: 'Asia/Tokyo'}, ...overrides};
}

test('official occurrences merge by local day across gaps up to seven days and preserve the first record', () => {
  const first = officialOccurrence('first', '2026-12-09', {
    poster: 'https://example.test/gallery.jpg',
    schedule: {kind: 'allDay', startDate: '2026-12-09', endDate: '2026-12-10', timeZone: 'Asia/Tokyo'},
  });
  const tokyoMidnight = officialOccurrence('second', '', {
    title: 'ＧＡＬＬＥＲＹ exhibition', location: 'Imaginary Base Akihabara',
    schedule: {kind: 'timed', startAt: '2026-12-13T16:00:00Z'},
  });
  const last = officialOccurrence('last', '2026-12-21');
  const later = officialOccurrence('later', '2026-12-29');
  const otherVenue = officialOccurrence('other-venue', '2026-12-15', {location: '新宿バルト9'});
  const sameDayShows = ['01', '05'].map(hour => officialOccurrence('show-' + hour, '', {
    title: 'Matinee',
    schedule: {kind: 'timed', startAt: '2026-12-10T' + hour + ':00:00Z', timeZone: 'Asia/Tokyo'},
  }));
  const entries = [later, last, tokyoMidnight, first, otherVenue, ...sameDayShows].map(item => ({item, country: 'JP', code: 'JP-13'}));
  const merged = mergeOfficialMultiDayEvents(entries, '2026-12-12').map(entry => entry.item);
  assert.deepEqual(merged, [{
    ...first, status: 'ongoing',
    schedule: {kind: 'allDay', timeZone: 'Asia/Tokyo', startDate: '2026-12-09', endDate: '2026-12-21'},
  }, later, otherVenue, ...sameDayShows]);
  assert.equal(first.schedule.endDate, '2026-12-10');
  assert.equal(mergeOfficialMultiDayEvents(entries, '2026-12-08')[0].item.status, 'upcoming');
});

test('CSS keeps the two modes scoped and fits the 320px viewport with shrinkable tracks and wrapping controls', async () => {
  const css = await read('src/styles/nearby.css');
  assert.match(css, /\.nearby-page\[data-nearby-mode='groups'\].*\.nearby-toolbar.*#nearby-radius-note.*\.nearby-layout/);
  assert.match(css, /\.nearby-page\[data-nearby-mode='users'\] \[data-groups-workspace\]/);
  assert.match(css, /\.nearby-groups-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s);
  assert.match(css, /@media \(min-width: 960px\)\s*\{\s*\.nearby-page \.nearby-groups-layout\s*\{\s*grid-template-columns: minmax\(0, 1fr\) var\(--nearby-side-width\)/);
  assert.match(css, /\.nearby-groups-controls\)\s*\{[^}]*flex-wrap:\s*wrap;/s);
  assert.match(css, /\.nearby-group-tiles\s*\{[^}]*minmax\(min\(100%, 9rem\), 1fr\)/s);
  assert.match(css, /\[data-map-event-badge\] circle \{ fill: var\(--ui-color-accent\);/, 'offline events use the accent token');
  assert.doesNotMatch(css, /#[a-f\d]{3,8}\b|rgba\(|:root|@font-face|@import|url\(|https?:|--(?:theme|ui)-[\w-]+\s*:/i);
  const page = await read('src/pages/[locale]/nearby.astro');
  assert.match(page, /import '\.\.\/\.\.\/scripts\/nearbyGroupsMode\.js'/);
  assert.match(page, /data-event-legend/, 'the legend explains the offline event marker');
});

const pause = () => new Promise(resolve => setTimeout(resolve, 15));
async function waitFor(condition) {
  for (let tries = 0; tries < 70; tries++) { if (condition()) return; await pause(); }
  assert(condition(), 'responsive panel did not settle');
}

const attrs = ['country-wrap', 'territories', 'region-hint', 'legend', 'map-source', 'map-reference', 'list', 'event-list', 'status',
  'more', 'events-status', 'matching', 'clear', 'activities', 'report-status', 'report-close'];
const emptyCatalog = {
  list: {items: [], total: 0, nextOffset: null, matchedSubdivisions: []},
  facets: {totalGroups: 0, onlineGroupCount: 0, countries: [], subdivisions: []},
};
const oneGroupCatalog = {
  list: {items: [{
    id: 'group-guangzhou', status: 'published', name: 'Guangzhou observers', summary: 'Local meetup group.',
    platform: 'qq', groupCode: '518760001', inviteUrl: '', joinMode: 'open', tags: ['general'],
    country: 'CN', subdivisionCode: 'CN-GD', subdivision: '广东省', city: '广州', sourceLocale: 'en', translations: {},
  }], total: 1, nextOffset: null, matchedSubdivisions: []},
  facets: {totalGroups: 1, onlineGroupCount: 0, countries: [{country: 'CN', groupCount: 1}],
    subdivisions: [{subdivisionCode: 'CN-GD', subdivision: '广东省', groupCount: 1, cities: []}]},
};
function activitiesFor(params) {
  if (params.get('source') === 'official') {
    return {items: [
      {id: 'official-shanghai', source: 'official', title: 'Official Shanghai live', artist: 'KAF', location: '上海市',
        sourceUrl: 'https://example.test/official-shanghai', status: 'scheduled',
        schedule: {kind: 'allDay', startDate: '2026-12-20', endDate: '2026-12-20', timeZone: 'Asia/Shanghai'}},
      {id: 'official-stream', source: 'official', title: 'Online stream', location: '配信', mode: 'online',
        sourceUrl: 'https://example.test/official-stream', status: 'scheduled',
        schedule: {kind: 'allDay', startDate: '2026-12-21', endDate: '2026-12-21', timeZone: 'Asia/Shanghai'}},
      {id: 'official-unknown', source: 'official', title: 'Unplaced show', location: 'Somewhere else',
        sourceUrl: 'https://example.test/official-unknown', status: 'scheduled',
        schedule: {kind: 'allDay', startDate: '2026-12-22', endDate: '2026-12-22', timeZone: 'Asia/Shanghai'}},
    ]};
  }
  if (params.get('country') === 'CN') {
    return {items: [
      {id: 'community-guangzhou', source: 'community', mode: 'offline', title: 'Guangzhou meetup', country: 'CN',
        subdivisionCode: 'GD', subdivision: '广东省', city: '广州', sourceLocale: 'en', status: 'scheduled',
        schedule: {kind: 'allDay', startDate: '2026-12-18', endDate: '2026-12-18', timeZone: 'Asia/Shanghai'}},
      {id: 'community-cancelled', source: 'community', mode: 'offline', title: 'Cancelled meetup', country: 'CN',
        subdivisionCode: 'GD', subdivision: '广东省', sourceLocale: 'en', eventStatus: 'cancelled', status: 'scheduled',
        schedule: {kind: 'allDay', startDate: '2026-12-19', endDate: '2026-12-19', timeZone: 'Asia/Shanghai'}},
    ]};
  }
  if (params.get('country') === 'HK') {
    return {items: [
      {id: 'community-hong-kong', source: 'community', mode: 'offline', title: 'Hong Kong meetup', country: 'HK',
        subdivisionCode: '', sourceLocale: 'en', status: 'scheduled',
        schedule: {kind: 'allDay', startDate: '2026-12-25', endDate: '2026-12-25', timeZone: 'Asia/Hong_Kong'}},
    ]};
  }
  return {items: []};
}

function harness({url = 'https://wiki.example/en/nearby/', locale = 'en', catalog = emptyCatalog, activities = activitiesFor, locations} = {}) {
  const dom = new JSDOM(`<main data-nearby data-locale="${locale}" data-nearby-mode="groups" data-nearby-ready="true" data-activity-api="https://wiki.example" data-groups-api-base="https://groups.example/"><header class="workspace-header"><div class="workspace-heading"><h1>${communityGroupsCopy(locale).title}</h1><p></p></div></header><div data-groups-workspace>
    <input data-group-search><select data-group-country></select>
    <button data-mode="groups"></button><button data-mode="users"></button>
    <button data-group-region="CN"></button><button data-group-region="JP"></button><button data-group-region="overseas"></button>
    <button data-group-region="online"></button><button data-group-platform=""></button>
    ${attrs.map(attr => `<div data-group-${attr}></div>`).join('')}
    <button data-group-zoom aria-pressed="false"></button><button data-group-reset disabled></button>
    <button data-group-more-events hidden></button>
    <dialog data-group-report-dialog><form data-group-report-form><select name="reason"><option value="full"></option></select></form></dialog>
    </div></main>`, {url});
  const preserve = new Map();
  const assign = (name, value) => {
    preserve.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {configurable: true, writable: true, value});
  };
  for (const name of ['document', 'history', 'location', 'localStorage', 'Event', 'Option']) assign(name, dom.window[name]);
  assign('window', dom.window);
  const seen = [];
  const metrics = [];
  assign('fetch', async (href, options) => {
    const target = new URL(href, dom.window.location.href);
    seen.push(target);
    if (target.pathname === '/api/activity-center/metrics') {
      metrics.push(JSON.parse(options.body));
      return new Response(null, {status: 204});
    }
    if (target.pathname === '/maps/community-groups/cn.json') return Response.json(china);
    if (target.pathname === '/maps/community-groups/jp.json') return Response.json(japan);
    if (target.pathname === '/api/community-groups/facets') return Response.json(catalog.facets);
    if (target.pathname === '/api/community-groups') return Response.json(catalog.list);
    if (target.pathname === '/api/account-auth/me') return Response.json({viewer: {kind: 'user', userId: 'member'}});
    if (target.pathname === '/api/activity-center') {
      const payload = activities(target.searchParams);
      if (payload) return Response.json(payload);
    }
    if (target.pathname === '/api/community-activities/locations' && locations) return Response.json(await locations(target.searchParams));
    return new Response(null, {status: 404});
  });
  const query = selector => dom.window.document.querySelector(selector);
  const settle = async () => {
    for (let quiet = 0, last = seen.length; quiet < 4;) {
      await pause();
      quiet = seen.length === last ? quiet + 1 : 0;
      last = seen.length;
    }
  };
  const close = async () => {
    await settle();
    dom.window.close();
    for (const [name, previous] of preserve) {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    }
  };
  return {dom, query, seen, metrics, settle, close};
}

const mapBadge = (code, attribute = 'data-map-event-badge') => `[data-map-badges] [${attribute}][data-map-region="${code}"]`;

test('an empty group catalog still shows offline events on the map and in the sidebar', async () => {
  const {dom, query, seen, close} = harness();
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-subdivision="CN-GD"]'));
    assert.equal(query('[data-group-list]').children.length, 0);
    assert.equal(query('[data-group-status]').textContent, communityGroupsCopy('en').noGroups);
    await waitFor(() => query('[data-subdivision="CN-GD"][data-has-events]'));
    assert.equal(query('[data-subdivision="CN-GD"]').dataset.eventCount, '1');
    assert.equal(query('[data-subdivision="CN-GD"]').dataset.level, '0');
    assert.ok(query(mapBadge('CN-GD')));
    assert.equal(query('[data-subdivision="CN-SH"]').dataset.eventCount, '1');
    assert.equal(query('[data-subdivision="CN-HK"]').dataset.eventCount, '1');
    assert.equal(query('[data-subdivision="CN-BJ"]').dataset.eventCount, '0');
    assert.equal(query('[data-subdivision="CN-BJ"]').hasAttribute('data-has-events'), false);
    assert.equal(query('[data-subdivision="CN-SH"]').getAttribute('aria-label'), 'Shanghai · 0 groups · 1 offline event');
    assert.ok(seen.some(url => url.pathname === '/api/activity-center' && url.searchParams.get('source') === 'official'));
    assert.ok(seen.some(url => url.pathname === '/api/activity-center' && url.searchParams.get('country') === 'HK'));
    await waitFor(() => query('[data-group-event-list] .activity-card'));
    const cards = [...query('[data-group-event-list]').querySelectorAll('.activity-card')];
    assert.deepEqual(cards.map(card => card.dataset.activityId), ['community-guangzhou', 'official-shanghai', 'community-hong-kong']);
    assert.equal(query('[data-group-more-events]').hidden, true);
    const province = query('[data-subdivision="CN-SH"]');
    province.focus();
    assert.equal(query('[data-group-region-hint]').textContent, 'Shanghai · 0 groups · 1 offline event');
    province.dispatchEvent(new dom.window.Event('click'));
    await waitFor(() => query('[data-subdivision="CN-SH"][aria-pressed="true"]'));
    await waitFor(() => query('[data-group-event-list] .activity-card'));
    assert.deepEqual([...query('[data-group-event-list]').querySelectorAll('.activity-card')].map(card => card.dataset.activityId), ['official-shanghai']);
    assert.equal(query('[data-group-more-events]').hidden, true);

    query('[data-subdivision="CN-HK"]').dispatchEvent(new dom.window.Event('click'));
    await waitFor(() => query('[data-subdivision="CN-HK"][aria-pressed="true"]'));
    await waitFor(() => query('[data-group-event-list] .activity-card'));
    assert.deepEqual([...query('[data-group-event-list]').querySelectorAll('.activity-card')].map(card => card.dataset.activityId), ['community-hong-kong']);
    for (const code of ['CN-SH', 'CN-GD']) {
      assert.equal(query(`[data-subdivision="${code}"]`).dataset.eventCount, '1');
      assert.ok(query(mapBadge(code)));
    }
    const hongKong = query('g[data-subdivision="CN-HK"]');
    assert.deepEqual([...hongKong.children].map(node => node.localName), ['path', 'circle']);
    assert.ok(query(mapBadge('CN-HK')));
    const params = new URL(dom.window.location.href).searchParams;
    assert.equal(params.get('country'), 'HK');
    assert.equal(params.has('subdivisionCode'), false);
  } finally {
    await close();
  }
});

test('manual community events use the administrative index, built-in cities and cached exact catalogue matches', async () => {
  const manual = (id, city, title, venue = '') => ({id, city, title, venue, country: 'CN', source: 'community', mode: 'offline',
    locationPrecision: 'manual', subdivisionCode: '', subdivision: '', sourceLocale: 'zh', status: 'upcoming',
    schedule: {kind: 'allDay', startDate: '2026-12-20', endDate: '2026-12-20', timeZone: 'Asia/Shanghai'}});
  const items = [
    manual('shanghai', '上海', '上海神椿ONLY「叁」', '广东路'),
    manual('guangzhou', '广州', '广州神椿ONLY'),
    manual('foshan-a', '佛山', '观测者茶会'),
    manual('foshan-b', ' 佛 山 ', '观测者交流会'),
    manual('unplaced', '未收录城市', '東京同好会'),
  ];
  const {dom, query, seen, close} = harness({
    activities: params => ({items: params.get('country') === 'CN' ? items : []}),
    locations: params => ({cities: params.get('q') === '佛山' ? [
      {name: 'Foshan', native: '', translations: {zh: '佛山市'}, aliases: ['佛山'], subdivisionCode: 'GD'},
      {name: '佛山镇', subdivisionCode: 'HN'},
    ] : []}),
  });
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-subdivision="CN-SH"][data-has-events]'));
    assert.equal(query('[data-subdivision="CN-SH"]').dataset.eventCount, '1');
    assert.equal(query('[data-subdivision="CN-GD"]').dataset.eventCount, '3');
    assert.equal(query('[data-subdivision="CN-HN"]').dataset.eventCount, '0');
    for (const [code, expected] of [['CN-SH', ['shanghai']], ['CN-GD', ['guangzhou', 'foshan-a', 'foshan-b']]]) {
      query(`[data-subdivision="${code}"]`).dispatchEvent(new dom.window.Event('click'));
      await waitFor(() => query(`[data-subdivision="${code}"][aria-pressed="true"]`));
      await waitFor(() => query('[data-group-event-list] .activity-card'));
      assert.deepEqual([...query('[data-group-event-list]').querySelectorAll('.activity-card')].map(card => card.dataset.activityId), expected);
    }
    const lookups = seen.filter(url => url.pathname === '/api/community-activities/locations');
    assert.deepEqual(lookups.map(url => [url.searchParams.get('country'), url.searchParams.get('q')]), [['CN', '上海'], ['CN', '佛山'], ['CN', '未收录城市']]);
  } finally {
    await close();
  }
});

test('the map and sidebar count a multi-day official exhibition once and skip broadcasts', async () => {
  const jstDay = offset => {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit'})
      .formatToParts(new Date(Date.now() + offset * 86_400_000));
    const pick = type => parts.find(p => p.type === type).value;
    return `${pick('year')}-${pick('month')}-${pick('day')}`;
  };
  const firstDay = jstDay(-1), today = jstDay(0), midDay = jstDay(1), lastDay = jstDay(2);
  const [y1, m1, d1] = firstDay.split('-').map(Number);
  const [y2, m2, d2] = lastDay.split('-').map(Number);
  const expectedRange = y1 === y2
    ? `${y1}年${m1}月${d1}日 — ${m2}月${d2}日`
    : `${y1}年${m1}月${d1}日 — ${y2}年${m2}月${d2}日`;
  const items = [
    officialOccurrence('exhibition-last', lastDay),
    officialOccurrence('exhibition-first', firstDay, {status: 'ended'}),
    officialOccurrence('exhibition-second', today, {status: 'ongoing'}),
    officialOccurrence('broadcast', midDay, {title: 'テレビ番組', location: 'テレビ愛知（テレビ放送）'}),
    officialOccurrence('ended-show', firstDay, {title: 'One-day concert', status: 'ended'}),
  ];
  const {query, close} = harness({
    url: 'https://wiki.example/zh/nearby/?country=JP&subdivision=JP-13',
    locale: 'zh',
    activities: params => ({items: params.get('source') === 'official' ? items : []}),
  });
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-subdivision="JP-13"][data-has-events]'));
    assert.equal(query('[data-subdivision="JP-13"]').dataset.eventCount, '1');
    assert.equal(query('[data-subdivision="JP-23"]').dataset.eventCount, '0');
    const cards = [...query('[data-group-event-list]').querySelectorAll('.activity-card')];
    assert.deepEqual(cards.map(card => card.dataset.activityId), ['exhibition-first']);
    assert.equal(cards[0].querySelector('.activity-date').textContent, expectedRange);
    assert.equal(cards[0].querySelector('[data-state="ongoing"]').dataset.state, 'ongoing');
  } finally {
    await close();
  }
});

const viewOf = canvas => canvas.getAttribute('viewBox').split(' ').map(Number);
const fireClick = (dom, node) => node.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true}));

function assertFocus(canvas, data, code) {
  const [x, y, w, h] = viewOf(canvas);
  const {point: [px, py], path} = data.regions.find(region => region.code === code);
  assert.ok(w < data.width && h < data.height);
  assert.ok(data.width / w >= 1.8 && data.width / w <= 3.6);
  assert.ok(Math.abs(w / h - data.width / data.height) < 1e-9);
  assert.ok(x >= 0 && y >= 0 && x + w <= data.width + 1e-9 && y + h <= data.height + 1e-9);
  assert.ok(px - 18 >= x && px + 18 <= x + w && py - 18 >= y && py + 18 <= y + h);
  const coordinates = path.match(/-?\d+(?:\.\d+)?/g).map(Number);
  for (let i = 0; i < coordinates.length; i += 2) {
    assert.ok(coordinates[i] >= x && coordinates[i] <= x + w && coordinates[i + 1] >= y && coordinates[i + 1] <= y + h);
  }
}

function mockFrames(window) {
  const frames = new Map();
  let now = 0, nextId = 0;
  window.performance.now = () => now;
  window.requestAnimationFrame = callback => {
    const id = nextId++;
    frames.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = id => frames.delete(id);
  return {frames, advance(ms) {
    now += ms;
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(now);
  }};
}

test('same-map selection reuses the SVG and path while focus scales the badges above it', async () => {
  const {dom, query, close} = harness({catalog: oneGroupCatalog});
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-group-list] .nearby-group-card'));
    assert.equal(query('[data-group-list] .nearby-group-card h3').textContent, 'Guangzhou observers');
    await waitFor(() => query('[data-subdivision="CN-GD"][data-has-events]'));
    const guangdong = query('[data-subdivision="CN-GD"]');
    assert.equal(guangdong.dataset.level, '1');
    assert.equal(guangdong.dataset.eventCount, '1');
    const groupBadge = query(mapBadge('CN-GD', 'data-map-badge'));
    const eventBadge = query(mapBadge('CN-GD'));
    assert.ok(groupBadge && eventBadge);
    assert.equal(guangdong.getAttribute('aria-label'), 'Guangdong · 1 group · 1 offline event');
    assert.equal(query('[data-group-status]').textContent, '1 group');
    const canvas = query('.nearby-groups-vector');
    const [path] = guangdong.children;
    const subdivisions = [...canvas.querySelectorAll('[data-subdivision]')];
    const outline = query('[data-map-active-outline]');
    assert.equal(outline.previousElementSibling, subdivisions.at(-1));
    assert.equal(outline.nextElementSibling, query('[data-map-inset]'));
    assert.equal(canvas.lastElementChild, query('[data-map-badges]'));
    assert.equal(canvas.lastElementChild.getAttribute('aria-hidden'), 'true');
    assert.equal(query('[data-group-reset]').disabled, true);
    const zoom = query('[data-group-zoom]');
    assert.equal(zoom.getAttribute('aria-pressed'), 'false');
    zoom.click();
    assert.equal(zoom.getAttribute('aria-pressed'), 'true');
    zoom.click();
    assert.equal(zoom.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(viewOf(canvas), [0, 0, 760, 520]);
    fireClick(dom, guangdong);
    const selected = 'g[data-subdivision="CN-GD"][aria-pressed="true"]';
    assert.equal(query(selected), guangdong);
    assert.equal(outline.getAttribute('d'), path.getAttribute('d'));
    assert.equal(query('[data-group-reset]').disabled, false);
    assertFocus(canvas, china, 'CN-GD');
    const scale = Math.max(0.36, (760 / viewOf(canvas)[2]) ** -0.75);
    const [px, py] = china.regions.find(region => region.code === 'CN-GD').point;
    assert.equal(groupBadge.getAttribute('transform'), `translate(${px} ${py}) scale(${scale})`);
    assert.equal(eventBadge.getAttribute('transform'), `translate(${px + 15 * scale} ${py - 11 * scale}) scale(${scale})`);
    await waitFor(() => query('[data-group-list] .nearby-group-card'));
    assert.equal(query('.nearby-groups-vector'), canvas);
    assert.deepEqual([...canvas.querySelectorAll('[data-subdivision]')], subdivisions);
    assert.equal(query(selected).firstElementChild, path);
    assert.equal(query(mapBadge('CN-GD', 'data-map-badge')), groupBadge);
    assert.equal(query(mapBadge('CN-GD')), eventBadge);

    fireClick(dom, guangdong);
    assert.equal(query(selected), null);
    assert.equal(outline.getAttribute('d'), '');
    assert.deepEqual(viewOf(canvas), [0, 0, 760, 520]);
    fireClick(dom, guangdong);
    query('[data-group-reset]').click();
    assert.deepEqual(viewOf(canvas), [0, 0, 760, 520]);
    assert.equal(query(selected), guangdong);
    query('[data-group-clear]').click();
    assert.equal(query(selected), null);
    assert.equal(query('.nearby-groups-vector'), canvas);
  } finally {
    await close();
  }
});

test('left-button dragging stays under the pointer and suppresses only the following click while wheel zoom is locked', async () => {
  const {dom, query, close} = harness({url: 'https://wiki.example/en/nearby/?country=CN&subdivision=CN-SH'});
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('.nearby-groups-vector[data-zoomed]'));
    const canvas = query('.nearby-groups-vector');
    const shanghai = query('[data-subdivision="CN-SH"]');
    const guangdong = query('[data-subdivision="CN-GD"]');
    canvas.getBoundingClientRect = () => ({left: 0, top: 0, width: 380, height: 260});
    const captures = [];
    canvas.setPointerCapture = id => captures.push(id);
    const pointer = (type, x, y, button = 0) => {
      const event = new dom.window.MouseEvent(type, {clientX: x, clientY: y, button, bubbles: true});
      Object.defineProperty(event, 'pointerId', {value: 7});
      guangdong.dispatchEvent(event);
    };
    const [x, y, w, h] = viewOf(canvas);
    pointer('pointerdown', 150, 110, 2);
    pointer('pointermove', 180, 130);
    pointer('pointerup', 180, 130);
    assert.deepEqual(viewOf(canvas), [x, y, w, h]);
    pointer('pointerdown', 150, 110);
    pointer('pointermove', 153, 114);
    assert.deepEqual(viewOf(canvas), [x, y, w, h]);
    assert.equal(canvas.hasAttribute('data-dragging'), false);
    pointer('pointermove', 180, 130);
    assert.equal(canvas.hasAttribute('data-dragging'), true);
    assert.deepEqual(captures, [7]);
    assert.deepEqual(viewOf(canvas), [x - 30 * (w / 380), y - 20 * (h / 260), w, h]);
    pointer('pointerup', 180, 130);
    assert.equal(canvas.hasAttribute('data-dragging'), false);
    assert.equal(fireClick(dom, guangdong), false);
    assert.equal(shanghai.getAttribute('aria-pressed'), 'true');
    assert.equal(guangdong.getAttribute('aria-pressed'), 'false');
    assert.equal(fireClick(dom, guangdong), true);
    assert.equal(shanghai.getAttribute('aria-pressed'), 'false');
    assert.equal(guangdong.getAttribute('aria-pressed'), 'true');
  } finally {
    await close();
  }
});

test('search hits retarget an in-flight glide and facet refreshes preserve the current frame', async () => {
  const catalog = {facets: emptyCatalog.facets, list: {...emptyCatalog.list, matchedSubdivisions: ['CN-XJ']}};
  const {dom, query, close} = harness({catalog});
  const {frames, advance} = mockFrames(dom.window);
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('.nearby-groups-vector'));
    const canvas = query('.nearby-groups-vector');
    fireClick(dom, query('[data-subdivision="CN-SH"]'));
    assert.equal(frames.size, 1);
    assert.deepEqual(viewOf(canvas), [0, 0, 760, 520]);
    const neighbour = query('[data-subdivision="CN-ZJ"]');
    const moveOverNeighbour = x => neighbour.dispatchEvent(new dom.window.MouseEvent('pointermove', {bubbles: true, clientX: x, clientY: 80}));
    moveOverNeighbour(110);
    assert.match(query('[data-group-region-hint]').textContent, /^Shanghai/);
    advance(110);
    const frame = viewOf(canvas);
    moveOverNeighbour(110);
    assert.match(query('[data-group-region-hint]').textContent, /^Shanghai/);
    assert.ok(frame[2] < 760 && frame[2] > 760 / 3.6);
    await waitFor(() => query('[data-group-status]').textContent === communityGroupsCopy('en').noGroups);
    query('[data-group-platform]').click();
    await waitFor(() => query('[data-group-status]').textContent === communityGroupsCopy('en').noGroups);
    assert.deepEqual(viewOf(canvas), frame);
    assert.equal(query('.nearby-groups-vector'), canvas);
    assert.equal(frames.size, 1);

    query('[data-group-matching] button').click();
    assert.deepEqual(viewOf(canvas), frame);
    assert.equal(frames.size, 1);
    advance(110);
    assert.notDeepEqual(viewOf(canvas), frame);
    advance(330);
    assertFocus(canvas, china, 'CN-XJ');
    assert.ok(760 / viewOf(canvas)[2] <= 2);
    assert.equal(query('[data-subdivision="CN-XJ"]').getAttribute('aria-pressed'), 'true');
    moveOverNeighbour(110);
    assert.match(query('[data-group-region-hint]').textContent, /^Xinjiang/);
    moveOverNeighbour(115);
    assert.match(query('[data-group-region-hint]').textContent, /^Zhejiang/);

    query('[data-group-reset]').click();
    advance(110);
    assert.ok(viewOf(canvas)[2] < 760);
    assert.equal(frames.size, 1);
    dom.window.document.dispatchEvent(new dom.window.Event('astro:before-swap'));
    assert.equal(frames.size, 0);
  } finally {
    await close();
  }
});

test('Tokyo focuses on its mainland while the selection outline preserves the island geometry', async () => {
  const {query, close} = harness({url: 'https://wiki.example/en/nearby/?country=JP&subdivision=JP-13'});
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-subdivision="JP-13"][aria-pressed="true"]'));
    const region = japan.regions.find(({code}) => code === 'JP-13');
    const [px, py] = region.point;
    const [x, y, w, h] = viewOf(query('.nearby-groups-vector'));
    assert.ok(Math.abs(x + w / 2 - px) < 10);
    assert.ok(Math.abs(y + h / 2 - py) < 12);
    assert.ok(px - 18 >= x && px + 18 <= x + w && py - 18 >= y && py + 18 <= y + h);
    assert.ok(Math.abs(760 / w - 3.6) < 1e-9);
    assert.equal(query('[data-map-active-outline]').getAttribute('d'), region.path);
  } finally {
    await close();
  }
});

test('overseas maps use catalog translations and canonical names and display matched official activities', async () => {
  const records = [
    officialOccurrence('la-pop-up', '2026-12-23', {location: 'Animate, Los Angeles（USA）'}),
    officialOccurrence('seoul-live', '2026-12-24', {title: 'NIGHT HIKE TOURS 2026 in Seoul', location: 'ライブハウス（韓国・ソウル弘大）'}),
    officialOccurrence('kl-live', '2026-12-25', {location: 'Kuala Lumpur, Malaysia'}),
  ];
  const {query, close} = harness({
    locale: 'zh', url: 'https://wiki.example/zh/nearby/?country=US',
    catalog: {...emptyCatalog, facets: {...emptyCatalog.facets, subdivisions: [{subdivisionCode: 'US-AK', subdivision: 'Down', groupCount: 2}]}},
    activities: params => ({items: params.get('source') === 'official' ? records : []}),
    locations: params => ({US: {subdivisions: [
      {code: 'AK', name: 'Alaska', native: 'Down'}, {code: 'AR', name: 'Arkansas', native: 'Arkansa'},
      {code: 'OK', name: 'Oklahoma', native: 'Oklahola'}, {code: 'CA', name: 'California', native: '加州', translations: {zh: '加利福尼亚州'}},
      {code: 'NY', name: 'New York', native: '纽约州'}, {code: 'AE', name: 'Armed Forces Europe'},
    ]}, KR: {subdivisions: [{code: '11', name: 'Seoul'}, {code: '26', name: 'Busan'}]},
    MY: {subdivisions: [{code: '14', name: 'Kuala Lumpur'}, {code: '10', name: 'Selangor'}]},
    })[params.get('country')] || {countries: [{code: 'US'}, {code: 'KR'}, {code: 'MY'}]},
  });
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-subdivision="US-CA"][data-has-events]'));
    const labels = [...query('[data-group-territories]').querySelectorAll('[data-subdivision]')].map(node => node.textContent.split(' · ')[0]);
    assert.deepEqual(labels, ['Alaska', '加利福尼亚州']);
    const otherPicker = query('[data-group-subdivision-picker]');
    assert.ok(otherPicker, 'zero-result subdivisions are collapsed into a compact selector');
    const collapsedOptions = [...otherPicker.options].map(opt => opt.textContent);
    assert.ok(collapsedOptions.includes('Arkansas') && collapsedOptions.includes('纽约州'));
    assert.ok(!collapsedOptions.includes('Armed Forces Europe'), 'military postal codes are excluded');
    assert.equal(query('[data-subdivision="US-AK"]').dataset.level, '2');
    const picker = query('[data-group-country]');
    await waitFor(() => picker.querySelector('[value="KR"]'));
    query('[data-subdivision="US-CA"]').click();
    await waitFor(() => query('[data-group-event-list] [data-activity-id="la-pop-up"]'));
    for (const [country, division, event] of [['KR', 'KR-11', 'seoul-live'], ['MY', 'MY-14', 'kl-live']]) {
      picker.value = country;
      picker.dispatchEvent(new Event('change'));
      const selector = `[data-subdivision="${division}"][data-has-events]`;
      await waitFor(() => query(selector));
      const tile = query(selector);
      assert.equal(tile.dataset.eventCount, '1');
      tile.click();
      await waitFor(() => query(`[data-subdivision="${division}"][aria-pressed="true"]`));
      await waitFor(() => query(`[data-group-event-list] [data-activity-id="${event}"]`));
      assert.equal(query('[data-group-event-list]').children.length, 1);
    }
  } finally {
    await close();
  }
});

test('overseas selection reuses cached tiles and only vector maps show the region hint', async () => {
  const copy = communityGroupsCopy('en');
  const response = Promise.withResolvers();
  const {dom, query, seen, settle, close} = harness({
    url: 'https://wiki.example/en/nearby/?country=US',
    locations: params => params.get('country') ? response.promise : {countries: [{code: 'US'}]},
  });
  const tiles = query('[data-group-territories]');
  const hint = query('[data-group-region-hint]');
  const hasTile = code => query(`[data-subdivision="US-${code}"]`);
  const emptyStates = [];
  const observer = new dom.window.MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeName === 'P') emptyStates.push(node.textContent);
    }
  });
  try {
    query('[data-group-legend]').innerHTML = '<span data-level="0"></span>';
    initNearbyGroupsMode(query('main'));
    await waitFor(() => tiles.textContent === copy.loading);
    assert.equal(hint.hidden, true);
    response.resolve({subdivisions: [{code: 'CA', name: 'California'}, {code: 'NY', name: 'New York'}]});
    await waitFor(() => query('[data-group-subdivision-picker]'));
    assert.equal(hasTile('CA'), null, 'zero-result subdivisions stay out of tile buttons until selected');
    const subPicker = query('[data-group-subdivision-picker]');
    subPicker.value = 'US-CA';
    subPicker.dispatchEvent(new dom.window.Event('change'));
    await waitFor(() => hasTile('CA')?.getAttribute('aria-pressed') === 'true');
    await settle();
    assert.equal(hint.hidden, true);
    assert.equal(hint.textContent, '');
    assert.equal(seen.filter(url => url.pathname.endsWith('/locations') && url.searchParams.get('country') === 'US').length, 1);

    query('[data-group-region="online"]').click();
    await waitFor(() => !query('.nearby-group-tiles'));
    assert.equal(hint.hidden, true);
    assert.equal(hint.textContent, '');
    query('[data-group-region="JP"]').click();
    await waitFor(() => query('.nearby-groups-vector'));
    assert.equal(hint.hidden, false);
    query('[data-subdivision="JP-13"]').dispatchEvent(new dom.window.MouseEvent('pointermove', {bubbles: true, clientX: 30, clientY: 30}));
    assert.match(hint.textContent, /^Tokyo/);
  } finally {
    response.resolve({subdivisions: []});
    observer.disconnect();
    await close();
  }
});

test('the sidebar expands official-only results in place and metrics accept the map placement', async () => {
  const items = Array.from({length: 10}, (_, i) => officialOccurrence(`jp-live-${i}`, '2026-12-18', {
    title: `Live show ${i}`, mode: 'hybrid', location: 'お台場海浜公園（東京）・YouTube（online）',
  }));
  const {dom, query, metrics, close} = harness({url: 'https://wiki.example/en/nearby/?country=JP&subdivision=JP-13',
    activities: params => ({items: params.get('source') === 'official' ? items : []}),
  });
  try {
    initNearbyGroupsMode(query('main'));
    const more = query('[data-group-more-events]');
    const list = query('[data-group-event-list]');
    await waitFor(() => !more.hidden);
    assert.equal(query('[data-subdivision="JP-13"]').dataset.eventCount, '10');
    assert.equal(list.children.length, 8);
    const first = list.firstElementChild;
    const url = dom.window.location.href;
    more.click();
    assert.equal(more.getAttribute('aria-expanded'), 'true');
    assert.equal(list.children.length, 10);
    assert.equal(list.firstElementChild, first);
    assert.equal(dom.window.location.href, url);
    trackActivity(dom.window.location.origin, items[0], 'map', 'impression');
    trackActivity(dom.window.location.origin, items[1], 'map', 'outbound');
    assert.deepEqual(metrics.map(({placement, event}) => [placement, event]), [['map', 'impression'], ['map', 'outbound']]);
    more.click();
    assert.equal(more.getAttribute('aria-expanded'), 'false');
    assert.equal(list.children.length, 8);
  } finally {
    await close();
  }
});

test('reduced motion jumps to focus and country switches mount a fresh full-map viewport', async () => {
  const {dom, query, close} = harness();
  const {frames} = mockFrames(dom.window);
  dom.window.matchMedia = query => ({matches: query === '(prefers-reduced-motion: reduce)'});
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('.nearby-groups-vector'));
    const canvas = query('.nearby-groups-vector');
    fireClick(dom, query('[data-subdivision="CN-MO"]'));
    assertFocus(canvas, china, 'CN-MO');
    assert.equal(frames.size, 0);
    query('[data-group-region="JP"]').click();
    await waitFor(() => query('[data-subdivision="JP-01"]'));
    const japanCanvas = query('.nearby-groups-vector');
    assert.notEqual(japanCanvas, canvas);
    assert.deepEqual(viewOf(japanCanvas), [0, 0, 760, 520]);
    fireClick(dom, query('[data-subdivision="JP-01"]'));
    assertFocus(japanCanvas, japan, 'JP-01');
    assert.ok(760 / viewOf(japanCanvas)[2] <= 2.1);
    assert.equal(frames.size, 0);
  } finally {
    await close();
  }
});

test('a mainland province deep link loads event markers for the whole China map', async () => {
  const {query, seen, close} = harness({url: 'https://wiki.example/en/nearby/?country=CN&subdivision=CN-GD'});
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-subdivision="CN-GD"][aria-pressed="true"]'));
    assertFocus(query('.nearby-groups-vector'), china, 'CN-GD');
    await waitFor(() => query('[data-group-event-list] .activity-card'));
    assert.deepEqual([...query('[data-group-event-list]').querySelectorAll('.activity-card')].map(card => card.dataset.activityId), ['community-guangzhou']);
    assert.equal(query('[data-subdivision="CN-HK"]').dataset.eventCount, '1');
    assert.ok(query(mapBadge('CN-HK')));
    const fetched = seen.filter(url => url.pathname === '/api/activity-center' && url.searchParams.get('source') === 'community');
    assert.deepEqual(fetched.map(url => url.searchParams.get('country')).sort(), ['CN', 'HK', 'MO', 'TW']);
  } finally {
    await close();
  }
});

test('a failing activity center never blocks the map or the group catalog', async () => {
  const {query, close} = harness({catalog: oneGroupCatalog, activities: () => null});
  try {
    initNearbyGroupsMode(query('main'));
    await waitFor(() => query('[data-subdivision="CN-GD"]'));
    await waitFor(() => query('[data-group-list] .nearby-group-card'));
    await waitFor(() => query('[data-group-event-list] button'));
    assert.equal(query('[data-group-events-status]').textContent, communityGroupsCopy('en').error);
    assert.equal(query('[data-group-event-list] button').textContent, communityGroupsCopy('en').retry);
    assert.equal(query('[data-subdivision="CN-GD"]').hasAttribute('data-has-events'), false);
    assert.equal(query('main').dataset.nearbyMode, 'groups');
    assert.equal(query('.workspace-heading h1').textContent, communityGroupsCopy('en').title);
    assert.equal(query('.workspace-heading p').textContent, communityGroupsCopy('en').intro);
    assert.equal(query('.workspace-heading p').textContent, communityGroupsCopy('en').intro);
    assert.notEqual(query('.workspace-heading h1').textContent, nearbyCopy('en').title);
  } finally {
    await close();
  }
});

test('legacy Hong Kong, Macao and Taiwan deep links still resolve on the China map', async () => {
  for (const [search, expected] of [['country=TW&subdivision=TW-TPE', {country: 'TW', subdivision: 'TW-TPE'}], ['country=HK', {country: 'HK', subdivision: ''}]]) {
    const {query, seen, close} = harness({url: 'https://wiki.example/zh/nearby/?mode=groups&' + search, locale: 'zh'});
    try {
      initNearbyGroupsMode(query('main'));
      const marker = 'CN-' + expected.country;
      await waitFor(() => query(`[data-subdivision="${marker}"][aria-pressed="true"]`));
      const canvas = query('.nearby-groups-vector');
      assertFocus(canvas, china, marker);
      if (expected.country === 'HK') {
        assert.match(query('[data-subdivision="CN-HK"] [data-map-marker]').getAttribute('transform'), /scale\(0\./);
      }
      assert.equal(query('[data-group-region="CN"]').getAttribute('aria-pressed'), 'true');
      assert.equal(query('[data-group-country-wrap]').hidden, true);
      assert.ok(seen.some(url => url.pathname === '/api/community-groups'
        && url.searchParams.get('country') === expected.country
        && (url.searchParams.get('subdivisionCode') || '') === expected.subdivision));
      query('[data-group-clear]').click();
      assert.deepEqual(viewOf(canvas), [0, 0, 760, 520]);
      await waitFor(() => seen.some(url => url.pathname === '/api/community-groups'
        && url.searchParams.get('country') === 'CN' && url.searchParams.get('chinaMap') === '1'
        && !url.searchParams.get('subdivisionCode')));
    } finally {
      await close();
    }
  }
});

test('Latin venue substrings and optional stream labels preserve the physical region', () => {
  const index=buildRegionIndex();
  assert.deepEqual(locateOfficial(index,'Tokyo Premiere (生配信あり)'),{country:'JP',code:'JP-13'});
  assert.deepEqual(locateOfficial(index,'東京 Lumiere Sagamihara (生配信あり)'),{country:'JP',code:'JP-13'});
  assert.deepEqual(locateOfficial(index,'Mie'),{country:'JP',code:'JP-24'});
});

test('merged days include timed endAt and expire in the event timezone', () => {
  const item=officialOccurrence('overnight','',{
    schedule:{kind:'timed',startAt:'2026-12-09T14:00:00Z',endAt:'2026-12-09T17:00:00Z',timeZone:'Asia/Tokyo'},
  });
  const entries=[{item,country:'JP',code:'JP-13'}];
  for(const [now,status] of [['2026-12-10T14:59:00Z','ongoing'],['2026-12-10T15:01:00Z','ended']]){
    const result=mergeOfficialMultiDayEvents(entries,new Date(now))[0].item;
    assert.equal(result.schedule.endDate,'2026-12-10');
    assert.equal(result.status,status);
  }
});
