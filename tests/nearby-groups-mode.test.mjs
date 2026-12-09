import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { initNearbyGroupsMode, groupCountLevel, readGroupsLocation, readNearbyMode } from '../src/scripts/nearbyGroupsMode.js';
import { nearbyCopy } from '../src/lib/nearbyCopy.mjs';
import { communityGroupsCopy } from '../src/lib/communityGroupsCopy.mjs';
import { activityGroupMapHref } from '../src/lib/activityPresentation.mjs';
import { isGroupSubdivision } from '../src/lib/communityGroupsSchema.mjs';
import { createDevCommunityGroupsHandler, devCommunityGroupActivities } from '../scripts/community-groups-dev.mjs';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const china = JSON.parse(await read('public/maps/community-groups/cn.json'));
const japan = JSON.parse(await read('public/maps/community-groups/jp.json'));
const seed = await createDevCommunityGroupsHandler();

test('the China map includes Hong Kong, Macao and Taiwan and the Japan map covers all 47 prefectures', () => {
  for (const [country, expected, map] of [['CN',34,china],['JP',47,japan]]) {
    assert.equal(map.regions.length, expected);
    assert.equal(new Set(map.regions.map(row => row.code)).size, expected);
    assert(map.regions.every(row => isGroupSubdivision(row.code, country) && row.path.startsWith('M')));
  }
  for (const code of ['CN-HK','CN-MO','CN-TW']) assert.ok(china.regions.some(region => region.code === code));
  assert.ok(china.inset.land && china.inset.lines && china.attribution && china.reference);
  assert.equal(china.inset.lines.split('M').length - 1, 10);
  assert.deepEqual([0,1,2,4,5,25].map(groupCountLevel), [0,1,2,2,3,3]);
});

test('route parameters give groups and activities the same ISO location keys', () => {
  for (const mode of ['offline','hybrid']) {
    const href = activityGroupMapHref({mode,country:'JP',subdivisionCode:'JP-13'},'ja');
    assert.equal(href, '/ja/nearby/?mode=groups&country=JP&subdivision=JP-13');
    assert.deepEqual(readGroupsLocation(new URL(href,'https://example.test').searchParams), {country:'JP',subdivision:'JP-13',q:'',platform:''});
  }
  assert.equal(activityGroupMapHref({mode:'online',country:'JP',subdivisionCode:'JP-13'},'ja'), '');
  assert.equal(readGroupsLocation(new URLSearchParams('country=JP&subdivision=CN-GD')).subdivision, '');
  assert.equal(readGroupsLocation(new URLSearchParams('country=online')).country, 'online');
  assert.equal(readGroupsLocation(new URLSearchParams('country=CN&subdivision=CN-TW')).country, 'TW');
  assert.equal(activityGroupMapHref({mode:'offline',country:'HK'},'zh'), '/zh/nearby/?mode=groups&country=HK');
});

test('only explicit user mode or legacy user filters opt into nearby observers', () => {
  for (const query of ['', 'country=HK', 'q=group', 'mode=groups&online=1&radius=100']) {
    assert.equal(readNearbyMode(new URLSearchParams(query)), 'groups', query);
  }
  for (const query of ['mode=users', 'radius=1000', 'online=0']) {
    assert.equal(readNearbyMode(new URLSearchParams(query)), 'users', query);
  }
});

test('CSS keeps the two modes scoped and fits the 320px viewport with shrinkable tracks and wrapping controls', async () => {
  const css = await read('src/styles/nearby.css');
  assert.match(css, /\.nearby-page\[data-nearby-mode='groups'\].*\.nearby-toolbar.*#nearby-radius-note.*\.nearby-layout/);
  assert.match(css, /\.nearby-page\[data-nearby-mode='users'\] \[data-groups-workspace\]/);
  assert.match(css, /\.nearby-groups-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s);
  assert.match(css, /@media \(min-width: 960px\)\s*\{\s*\.nearby-page \.nearby-groups-layout\s*\{\s*grid-template-columns: minmax\(0, 1fr\) var\(--nearby-side-width\)/);
  assert.match(css, /\.nearby-groups-controls\)\s*\{[^}]*flex-wrap:\s*wrap;/s);
  assert.match(css, /\.nearby-group-tiles\s*\{[^}]*minmax\(min\(100%, 9rem\), 1fr\)/s);
  assert.doesNotMatch(css, /#[a-f\d]{3,8}\b|rgba\(|:root|@font-face|@import|url\(|https?:|--(?:theme|ui)-[\w-]+\s*:/i);
  const page = await read('src/pages/[locale]/nearby.astro');
  assert.match(page, /import '\.\.\/\.\.\/scripts\/nearbyGroupsMode\.js'/);
});

const pause = () => new Promise(resolve => setTimeout(resolve, 15));
async function waitFor(condition) {
  for (let tries = 0; tries < 70; tries++) {if (condition()) return; await pause();}
  assert(condition(), 'responsive panel did not settle');
}
test('keyboard selectable provinces link the activity sidebar and cross-country search highlights results', async t => {
  const rootAttrs = ['data-nearby data-locale="en" data-nearby-mode="groups" data-nearby-ready="true" data-groups-api-base="https://groups.example/"', 'data-groups-workspace'];
  const attrs = ['country-wrap','territories','region-hint','legend','map-source','map-reference','list','event-list','status',
    'more','events-status','zoom','reset','matching','clear','activities','more-events','report-status','report-close'];
  const dom = new JSDOM(`<main ${rootAttrs[0]}><header class="workspace-header"><div class="workspace-heading"><h1></h1><p></p></div></header><div ${rootAttrs[1]}>
    <input data-group-search><select data-group-country></select>
    <button data-mode="groups"></button><button data-mode="users"></button>
    <button data-group-region="CN"></button><button data-group-region="JP"></button><button data-group-region="overseas"></button>
    <button data-group-region="online"></button><button data-group-platform=""></button>
    ${attrs.map(attr => `<div data-group-${attr}></div>`).join('')}
    <dialog data-group-report-dialog><form data-group-report-form><select name="reason"><option value="full"></option></select></form></dialog>
    </div></main>`, {url:'https://wiki.example/en/nearby/'});
  t.after(() => dom.window.close());
  const seen = [];
  const preserve = new Map();
  const assign = (name, value) => {
    preserve.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {configurable:true,writable:true,value});
  };
  t.after(() => {
    for (const [name, previous] of preserve) {
      if (previous) Object.defineProperty(globalThis,name,previous);
      else delete globalThis[name];
    }
  });
  for (const name of ['document','history','location','localStorage','Event','Option']) assign(name, dom.window[name]);
  assign('window', dom.window);
  assign('fetch', async (href, options) => {
    const url = new URL(href, dom.window.location.href);
    seen.push(url);
    if (url.pathname === '/maps/community-groups/cn.json') return Response.json(china);
    if (url.pathname === '/maps/community-groups/jp.json') return Response.json(japan);
    if (url.pathname.startsWith('/api/community-groups')) return seed(new Request(url,options));
    if (url.pathname === '/api/account-auth/me') return Response.json({viewer:{kind:'user',userId:'member'}});
    const activity = devCommunityGroupActivities(url.pathname,url.searchParams);
    if (activity) return Response.json(activity);
    return new Response(null, {status:404});
  });
  const query = selector => dom.window.document.querySelector(selector);
  initNearbyGroupsMode(query('main'));
  await waitFor(() => query('[data-subdivision="CN-GD"]'));
  assert.equal(query('[data-group-list]').children.length, 7);
  for (const code of ['HK','MO','TW']) {
    assert.equal(query(`[data-group-country] option[value="${code}"]`), null);
    assert.equal(query(`[data-subdivision="CN-${code}"]`).dataset.level, '1');
    assert.ok(seen.some(url => url.pathname === '/api/activity-center' && url.searchParams.get('country') === code));
  }
  assert.equal(query('main').dataset.nearbyMode, 'groups');
  assert.equal(dom.window.document.title, communityGroupsCopy('en').title);
  assert.equal(query('.workspace-heading p').textContent, communityGroupsCopy('en').intro);
  assert(seen.some(url => url.origin === 'https://groups.example' && url.pathname === '/api/community-groups'));
  const province = query('[data-subdivision="CN-GD"]');
  assert.equal(province.getAttribute('tabindex'), '0');
  assert.equal(province.getAttribute('role'), 'button');
  province.focus();
  assert.match(query('[data-group-region-hint]').textContent, /Guangdong · 2 groups/);
  province.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
  await waitFor(() => query('[data-subdivision="CN-GD"][aria-pressed="true"]'));
  assert.match(query('[data-group-more-events]').href, /country=CN&subdivisionCode=CN-GD&view=agenda&range=next/);
  assert(seen.some(url => url.pathname==='/api/activity-center' && url.searchParams.get('subdivisionCode') === 'GD'));
  await waitFor(() => query('[data-group-event-list] .activity-card'));
  assert.equal(query('[data-group-event-list] .activity-card')?.dataset.activityId, 'demo-event-CN-GD');
  const input = query('[data-group-search]');
  input.value = '@demo_taipei';
  input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  await waitFor(() => query('[data-group-list] button')?.textContent === '@demo_taipei');
  assert.match(query('[data-group-matching]').textContent,/TW-TPE/);
  query('[data-group-matching] button').click();
  await waitFor(() => query('[data-subdivision="CN-TW"][data-match][aria-pressed="true"]'));
  assert.equal(query('[data-group-region="CN"]').getAttribute('aria-pressed'), 'true');
  query('[data-group-region="CN"]').click();
  for (const country of ['HK','MO','TW']) {
    const before = seen.length;
    query(`[data-subdivision="CN-${country}"]`).dispatchEvent(new dom.window.Event('click'));
    await waitFor(() => seen.slice(before).some(url => url.pathname === '/api/community-groups'
      && url.searchParams.get('country') === country));
    await waitFor(() => query(`[data-subdivision="CN-${country}"][aria-pressed="true"]`));
    assert.equal(query('[data-group-region="CN"]').getAttribute('aria-pressed'), 'true');
    assert.equal(query('[data-group-country-wrap]').hidden, true);
  }
  query('[data-group-region="overseas"]').click();
  assert.equal(query('[data-group-country-wrap]').hidden, false);
  const online = query('[data-group-region="online"]');
  online.click();
  assert.equal(online.getAttribute('aria-pressed'), 'true');
  assert.equal(query('[data-group-country-wrap]').hidden, true);
  assert.equal(query('[data-group-activities]').hidden, true);
  input.value = 'cross-region';
  input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
  await waitFor(() => seen.some(url => url.pathname === '/api/community-groups' &&
    url.searchParams.get('scope') === 'online' && url.searchParams.get('q') === 'cross-region'));
  assert(!seen.some(url => url.pathname.startsWith('/api/nearby') || url.pathname === '/api/account-auth/me'));
  query('[data-mode="users"]').click();
  assert.equal(query('main').dataset.nearbyMode, 'users');
  assert.equal(query('.workspace-heading h1').textContent, nearbyCopy('en').title);
  assert.equal(dom.window.document.title, nearbyCopy('en').title);
  assert.equal(query('.workspace-heading p').textContent, nearbyCopy('en').intro);
  query('[data-mode="groups"]').click();
  assert.equal(query('.workspace-heading h1').textContent, communityGroupsCopy('en').title);
  assert.equal(query('.workspace-heading p').textContent, communityGroupsCopy('en').intro);
  await import('../src/scripts/nearbyPage.js');
});

test('legacy Hong Kong, Macao and Taiwan deep links still resolve on the China map', async t => {
  const attrs = ['country-wrap','territories','region-hint','legend','map-source','map-reference','list','event-list','status',
    'more','events-status','zoom','reset','matching','clear','activities','more-events','report-status','report-close'];
  for (const [query_, expected] of [['country=TW&subdivision=TW-TPE', {country: 'TW', subdivision: 'TW-TPE', event: 'demo-event-TW-TPE'}],
    ['country=HK', {country: 'HK', subdivision: '', event: 'demo-event-HK'}]]) {
    const dom = new JSDOM(`<main data-nearby data-locale="zh" data-nearby-mode="groups" data-nearby-ready="true" data-groups-api-base="https://groups.example/"><header class="workspace-header"><div class="workspace-heading"><h1></h1><p></p></div></header><div data-groups-workspace>
      <input data-group-search><select data-group-country></select>
      <button data-mode="groups"></button><button data-mode="users"></button>
      <button data-group-region="CN"></button><button data-group-region="JP"></button><button data-group-region="overseas"></button>
      <button data-group-region="online"></button><button data-group-platform=""></button>
      ${attrs.map(attr => `<div data-group-${attr}></div>`).join('')}
      <dialog data-group-report-dialog><form data-group-report-form><select name="reason"><option value="full"></option></select></form></dialog>
      </div></main>`, {url: 'https://wiki.example/zh/nearby/?mode=groups&' + query_});
    const preserve = new Map();
    const assign = (name, value) => {
      preserve.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, {configurable: true, writable: true, value});
    };
    for (const name of ['document','history','location','localStorage','Event','Option']) assign(name, dom.window[name]);
    assign('window', dom.window);
    const seen = [];
    assign('fetch', async (href, options) => {
      const url = new URL(href, dom.window.location.href);
      seen.push(url);
      if (url.pathname === '/maps/community-groups/cn.json') return Response.json(china);
      if (url.pathname === '/maps/community-groups/jp.json') return Response.json(japan);
      if (url.pathname.startsWith('/api/community-groups')) return seed(new Request(url, options));
      if (url.pathname === '/api/account-auth/me') return Response.json({viewer: {kind: 'user', userId: 'member'}});
      const activity = devCommunityGroupActivities(url.pathname, url.searchParams);
      if (activity) return Response.json(activity);
      return new Response(null, {status: 404});
    });
    try {
      const query = selector => dom.window.document.querySelector(selector);
      initNearbyGroupsMode(query('main'));
      const marker = 'CN-' + expected.country;
      await waitFor(() => query(`[data-subdivision="${marker}"][aria-pressed="true"]`));
      assert.equal(query('[data-group-region="CN"]').getAttribute('aria-pressed'), 'true');
      assert.equal(query('[data-group-country-wrap]').hidden, true);
      assert.ok(seen.some(url => url.pathname === '/api/community-groups'
        && url.searchParams.get('country') === expected.country
        && (url.searchParams.get('subdivisionCode') || '') === expected.subdivision));
      await waitFor(() => query('[data-group-event-list] .activity-card'));
      assert.equal(query('[data-group-event-list] .activity-card').dataset.activityId, expected.event);
      query('[data-group-clear]').click();
      await waitFor(() => seen.some(url => url.pathname === '/api/community-groups'
        && url.searchParams.get('country') === 'CN' && url.searchParams.get('chinaMap') === '1'
        && !url.searchParams.get('subdivisionCode')));
      for (let quiet = 0, last = seen.length; quiet < 4;) {
        await pause();
        quiet = seen.length === last ? quiet + 1 : 0;
        last = seen.length;
      }
    } finally {
      dom.window.close();
      for (const [name, previous] of preserve) {
        if (previous) Object.defineProperty(globalThis, name, previous);
        else delete globalThis[name];
      }
    }
  }
});
