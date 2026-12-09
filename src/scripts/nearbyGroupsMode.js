import { communityGroupRegionNames, communityGroupsCopy } from '../lib/communityGroupsCopy.mjs';
import { communityGroupsApi } from '../lib/communityGroups/client.mjs';
import { nearbyCopy } from '../lib/nearbyCopy.mjs';
import { communityGroupCard, groupButton, groupElement } from '../lib/communityGroupCard.js';
import { CHINA_GROUP_REGIONS, isGroupCountry, isGroupSubdivision, groupSubdivisionCode, GROUP_PLATFORMS } from '../lib/communityGroupsSchema.mjs';
import { convertChineseValue } from '../lib/traditionalChinese.mjs';
import { addDays } from '../lib/activityCenterState.mjs';
import { activityCopy } from '../lib/activityCopy.mjs';
import { activityCard, getActivities, observeActivities } from '../lib/activityClient.js';

const mapData = new Map();
const vectorCountries = ['CN', 'JP'];
const chinaTerritories = CHINA_GROUP_REGIONS.slice(1);
const quickRegions = new Set([...vectorCountries, ...chinaTerritories, 'online']);
const mapCountry = country => chinaTerritories.includes(country) ? 'CN' : country;
const territoryCountry = code => code?.startsWith('CN-') && chinaTerritories.includes(code.slice(3)) ? code.slice(3) : '';
const mapSubdivision = (country, subdivision) => chinaTerritories.includes(country) ? `CN-${country}` : subdivision;
const EVENT_WINDOW_DAYS = 180;
const OFFICIAL_EVENT_GAP_DAYS = 7;
const DEFAULT_OFFICIAL_TIME_ZONE = 'Asia/Tokyo';
const foldName = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const startsAt = item => item.schedule?.startDate || item.schedule?.startAt || '';
const isCancelled = item => item.eventStatus === 'cancelled' || item.status === 'cancelled';
const isLiveEvent = item => !isCancelled(item) && item.status !== 'ended';
const isOfflineEvent = item => ['offline', 'hybrid'].includes(item.mode);
const onlineLocation = /\b(?:youtube|bilibili|radiko|z-an|zaiko|singular\s*live|fanicon|online)\b|オンライン|配信|生放送|テレビ放送|ラジオ放送|メンバーシップ限定|ファンクラブ限定/i;
const chainWideLocation = /全店舗|全国各地|全国の店舗|全国门店|全國門店/u;
const regionLandmarks = {
  'JP-13': ['秋葉原', 'Akihabara', '渋谷', 'Shibuya', '新宿', 'Shinjuku', '浅草橋', '六本木', 'Roppongi',
    '恵比寿', 'お台場', '原宿', '北参道', '後楽園', 'Tokyo Dome City', 'Kanadevia Hall'],
  'JP-14': ['横浜', 'Yokohama', 'パシフィコ横浜', 'ぴあアリーナMM', '川崎', 'Kawasaki', 'Club Citta'],
  'JP-12': ['幕張', 'Makuhari', '幕張メッセ'],
  'JP-08': ['水戸', 'Mito'],
  'CN-BJ': ['五棵松'],
  'CN-SH': ['东方明珠', '梅赛德斯-奔驰文化中心'],
  'CN-GD': ['广州塔', '深圳湾体育中心'],
};
const citySubdivisions = new Map(Object.entries({
  'CN-GD': ['广州', '廣州', 'Guangzhou', '深圳', 'Shenzhen', '东莞', '東莞', 'Dongguan', '珠海', 'Zhuhai'],
  'CN-SC': ['成都', 'Chengdu', '绵阳', '綿陽', 'Mianyang'],
  'CN-ZJ': ['杭州', 'Hangzhou', '宁波', '寧波', 'Ningbo'],
  'CN-HB': ['武汉', '武漢', 'Wuhan'],
  'CN-JS': ['南京', 'Nanjing', '苏州', '蘇州', 'Suzhou'],
  'CN-SN': ['西安', 'Xi’an', "Xi'an", 'Xian'],
  'CN-HN': ['长沙', '長沙', 'Changsha'],
  'CN-FJ': ['福州', 'Fuzhou', '厦门', '廈門', 'Xiamen'],
  'CN-SD': ['济南', '濟南', 'Jinan', '青岛', '青島', 'Qingdao'],
  'JP-14': ['横浜', '横濱', 'Yokohama', '川崎', 'Kawasaki'],
  'JP-23': ['名古屋', 'Nagoya'],
  'JP-01': ['札幌', 'Sapporo'],
  'JP-04': ['仙台', 'Sendai'],
  'JP-28': ['神戸', 'Kobe'],
}).flatMap(([code, names]) => names.map(name => [code.slice(0, 2) + ':' + foldName(name), code])));

/** Deterministic aliases for one first-level division and its landmarks. */
export function regionNames(region) {
  const names = new Set([region.native, region.en].filter(Boolean));
  for (const name of [...names]) {
    const bare = name
      .replace(/(特别行政区|自治区|省|市|都|府|県|县)$/u, '')
      .replace(/,\s*(China|Japan)$/iu, '')
      .replace(/\s+(Province|Prefecture|SAR|Region|Do|Fu|Ken)$/iu, '');
    if (bare.length > 1) names.add(bare);
    const local = bare.replace(/^中国/u, '');
    if (local.length > 1) names.add(local);
  }
  for (const name of regionLandmarks[region.code] || []) names.add(name);
  for (const name of [...names]) {
    if (!/\p{Script=Han}/u.test(name)) continue;
    names.add(convertChineseValue(name, 'zh-tw'));
    names.add(convertChineseValue(name, 'zh-hk'));
  }
  return names;
}
function subdivisionMatch(index, location, country) {
  const haystack = foldName(location);
  if (haystack.length < 2) return '';
  const hits = new Set();
  for (const [name, codes] of index) {
    if (name.length < 2 || !haystack.includes(name)) continue;
    for (const code of codes) {
      if (!country || country === (territoryCountry(code) || code.slice(0, 2))) hits.add(code);
    }
  }
  return hits.size === 1 ? [...hits][0] : '';
}
/** Resolve the physical part of an official event location to one division. */
export function locateOfficial(index, location) {
  const physical = String(location ?? '').normalize('NFKC').split('/')
    .map(part => part.trim()).filter(part => part && !onlineLocation.test(part));
  if (!physical.length || physical.some(part => chainWideLocation.test(part))) return null;
  const code = subdivisionMatch(index, physical.join(' / '));
  if (!code) return null;
  const territory = territoryCountry(code);
  return {country: territory || code.slice(0, 2), code: territory ? '' : code};
}

function officialScheduleDays(schedule) {
  const timeZone = schedule?.timeZone || DEFAULT_OFFICIAL_TIME_ZONE;
  if (schedule?.kind === 'allDay') {
    const firstDay = schedule.startDate;
    const lastDay = schedule.endDate || firstDay;
    const isDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day));
    if (isDay(firstDay) && isDay(lastDay) && firstDay <= lastDay) return {firstDay, lastDay, timeZone};
  }
  if (schedule?.kind === 'timed') {
    try {
      const format = new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'});
      const day = format.format(new Date(schedule.startAt));
      return {firstDay: day, lastDay: day, timeZone};
    } catch {
      return null;
    }
  }
  return null;
}

/** Combine official occurrences of the same event across nearby calendar days. */
export function mergeOfficialMultiDayEvents(entries, today) {
  const groups = new Map();
  const result = [];
  for (const entry of entries) {
    const {item, country, code} = entry;
    const days = officialScheduleDays(item.schedule);
    if (!days) {
      result.push(entry);
      continue;
    }
    const key = [foldName(item.title), foldName(item.location), country, code].join('\0');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({entry, ...days});
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.firstDay.localeCompare(b.firstDay));
    for (let start = 0; start < group.length;) {
      const {entry, firstDay, timeZone} = group[start];
      let lastDay = group[start].lastDay;
      let ongoing = entry.item.status === 'ongoing';
      let end = start + 1;
      while (end < group.length && group[end].firstDay <= addDays(lastDay, OFFICIAL_EVENT_GAP_DAYS)) {
        const occurrence = group[end++];
        if (occurrence.lastDay > lastDay) lastDay = occurrence.lastDay;
        ongoing ||= occurrence.entry.item.status === 'ongoing';
      }
      if (firstDay < lastDay) {
        result.push({...entry, item: {...entry.item,
          schedule: {kind: 'allDay', timeZone, startDate: firstDay, endDate: lastDay},
          status: ongoing || (today >= firstDay && today <= lastDay) ? 'ongoing' : 'upcoming',
        }});
      } else {
        for (let i = start; i < end; i++) result.push(group[i].entry);
      }
      start = end;
    }
  }
  return result;
}
const svgNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};
export const groupCountLevel = count => count >= 5 ? 3 : count >= 2 ? 2 : count > 0 ? 1 : 0;
export function readNearbyMode(params) {
  const mode = params.get('mode');
  if (mode === 'groups' || mode === 'users') return mode;
  return params.has('radius') || params.has('online') ? 'users' : 'groups';
}
export function readGroupsLocation(params) {
  const rawCountry = params.get('country');
  const rawSubdivision = params.get('subdivision') || '';
  const requestedCountry = rawCountry === 'online' || isGroupCountry(rawCountry) ? rawCountry
    : isGroupSubdivision(rawSubdivision) ? rawSubdivision.slice(0, 2) : 'CN';
  const country = (requestedCountry === 'CN' && territoryCountry(rawSubdivision)) || requestedCountry;
  return {country, subdivision: isGroupSubdivision(rawSubdivision, country) ? rawSubdivision : '',
    q: (params.get('q') || '').slice(0, 140), platform: GROUP_PLATFORMS.includes(params.get('platform')) ? params.get('platform') : ''};
}

function request(api, path, params, signal) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value != null));
  return fetch(api + path + (query.size ? '?' + query : ''), {
    credentials: 'omit', headers: {Accept: 'application/json'}, signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  }).then(response => {
    if (!response.ok) throw Error('groups_unavailable');
    return response.json();
  });
}
function loadMap(country) {
  if (!mapData.has(country)) {
    const promise = fetch('/maps/community-groups/' + country.toLowerCase() + '.json', {signal: AbortSignal.timeout(12000)}).then(response => {
      if (!response.ok) throw Error('map_unavailable');
      return response.json();
    }).catch(error => { mapData.delete(country); throw error; });
    mapData.set(country, promise);
  }
  return mapData.get(country);
}
function activate(node, callback) {
  node.addEventListener('click', callback);
  if (node.namespaceURI !== svgNS) return;
  node.addEventListener('keydown', event => {
    if (!['Enter', ' '].includes(event.key) || event.repeat) return;
    event.preventDefault();
    callback();
  });
}

export function initNearbyGroupsMode(root) {
  const get = selector => root.querySelector(selector);
  const locale = root.dataset.locale || 'zh';
  const groupsApi = communityGroupsApi(root.dataset.groupsApiBase);
  const c = communityGroupsCopy(locale);
  const usersCopy = nearbyCopy(locale);
  const pageHeading = root.closest('main')?.querySelector('.workspace-header .workspace-heading');
  const regionName = communityGroupRegionNames(locale);
  const search = get('[data-group-search]');
  const countryPicker = get('[data-group-country]');
  const territories = get('[data-group-territories]');
  const hint = get('[data-group-region-hint]');
  const legend = get('[data-group-legend]');
  const source = get('[data-group-map-source]');
  const reference = get('[data-group-map-reference]');
  const products = get('[data-group-list]');
  const activities = get('[data-group-event-list]');
  const status = get('[data-group-status]');
  const more = get('[data-group-more]');
  const eventsStatus = get('[data-group-events-status]');
  const zoomToggle = get('[data-group-zoom]');
  const reset = get('[data-group-reset]');
  const matching = get('[data-group-matching]');
  const clear = get('[data-group-clear]');
  const initial = new URL(location.href).searchParams;
  let state = readGroupsLocation(initial);
  let usersLoading, groupsStarted = false;
  let listController, eventsController, eventsKey, stopObserving, nextOffset = null, searchTimer;
  let activeReport, zoomLocked = true, zoom = 1, focusPoint = null, mapCanvas, geometry, subdivisionButtons = new Map();
  let overseas = quickRegions.has(state.country) ? 'US' : state.country;
  const emptyFacets = {subdivisions: [], countries: [], onlineGroupCount: 0};
  const knownEvents = new Map();
  const communityEvents = new Map();
  const cityLookups = new Map();
  let eventCounts = new Map();
  let officialEventsPromise = null, regionIndexPromise = null;
  const eventWindow = () => {
    const today = new Intl.DateTimeFormat('en-CA', {year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
    return {from: today, to: addDays(today, EVENT_WINDOW_DAYS)};
  };

  function writeUrl() {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({mode: root.dataset.nearbyMode, ...state})) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(history.state, '', url);
  }
  function mode(next, updateUrl = true) {
    const previous = root.dataset.nearbyMode;
    root.dataset.nearbyMode = next;
    const {title, intro} = next === 'users' ? usersCopy : c;
    document.title = title;
    if (pageHeading) {
      pageHeading.querySelector('h1').textContent = title;
      pageHeading.querySelector('p:last-child').textContent = intro;
    }
    for (const button of root.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === next));
    if (updateUrl) writeUrl();
    if (next === 'users' && !usersLoading) usersLoading = import('./nearbyPage.js');
    if (previous !== next) root.dispatchEvent(new Event('nearby-mode-change'));
    if (next === 'groups' && !groupsStarted) {
      groupsStarted = true;
      void refresh();
    }
  }
  function countLabel(n) { return c.count.replace('{n}', n); }
  function eventLabel(n) { return c.eventCount.replace('{n}', n); }
  function describe(label, count, events) {
    return label + ' · ' + countLabel(count) + (events ? ' · ' + eventLabel(events) : '');
  }
  function localName(region) {
    if (!region) return '';
    const territory = territoryCountry(region.code);
    if (territory) return regionName(territory);
    if (locale === 'en') return region.en || region.native;
    if (region.code.startsWith('CN-') || locale.startsWith('zh')) return convertChineseValue(region.native, locale);
    return region.native;
  }
  function select(country, subdivision = '', keepQuery = false) {
    if (mapCountry(country) !== mapCountry(state.country)) {zoom = 1; focusPoint = null; geometry = null;}
    state = {...state, country, subdivision, q: keepQuery ? state.q : ''};
    if (!quickRegions.has(country)) overseas = country;
    search.value = state.q;
    clearTimeout(searchTimer);
    writeUrl();
    void refresh();
  }

  function setHint(label, count, events = 0) {
    hint.textContent = label ? describe(label, count, events) : '';
    for (const chip of legend.querySelectorAll('[data-level]')) chip.toggleAttribute('data-current', Boolean(label) && Number(chip.dataset.level) === groupCountLevel(count));
  }

  function setView() {
    if (!mapCanvas || !geometry) return;
    const {width, height} = geometry;
    const w = width / zoom, h = height / zoom;
    const [cx, cy] = focusPoint || [width / 2, height / 2];
    const x = Math.max(0, Math.min(width - w, cx - w / 2));
    const y = Math.max(0, Math.min(height - h, cy - h / 2));
    mapCanvas.setAttribute('viewBox', [x, y, w, h].join(' '));
  }

  function badge(x, y, value, attribute) {
    const node = svg('g', {transform: `translate(${x} ${y})`, 'aria-hidden': 'true', [attribute]: ''});
    const text = svg('text', {'text-anchor': 'middle', y: 3.5});
    text.textContent = value > 99 ? '99+' : String(value);
    node.append(svg('circle', {r: value > 99 ? 11 : 9}), text);
    return node;
  }
  function syncBadges(entry) {
    if (!entry.point) return;
    for (const node of entry.node.querySelectorAll('[data-map-marker], [data-map-badge], [data-map-event-badge]')) node.remove();
    const [x, y] = entry.point;
    if (entry.marker) entry.node.append(svg('circle', {cx: x, cy: y, r: 12, fill: 'transparent', 'data-map-marker': ''}));
    if (entry.count) entry.node.append(badge(x, y, entry.count, 'data-map-badge'));
    if (entry.eventCount) entry.node.append(badge(entry.count ? x + 15 : x, entry.count ? y - 11 : y, entry.eventCount, 'data-map-event-badge'));
  }
  function paint(entry) {
    const events = eventCounts.get(entry.code) || 0;
    entry.eventCount = events;
    entry.node.dataset.eventCount = String(events);
    entry.node.toggleAttribute('data-has-events', events > 0);
    entry.node.setAttribute('aria-label', describe(entry.label, entry.count, events));
    if (entry.point) syncBadges(entry);
    else entry.node.textContent = describe(entry.label, entry.count, events);
  }
  function refreshEventDecorations() {
    for (const entry of subdivisionButtons.values()) paint(entry);
    const selected = subdivisionButtons.get(mapSubdivision(state.country, state.subdivision));
    setHint(selected?.label, selected?.count, selected?.eventCount);
  }

  function bindSubdivision(node, code, label, count, hits, extra = {}) {
    node.dataset.subdivision = code;
    node.dataset.level = String(groupCountLevel(count));
    node.setAttribute('aria-pressed', String(code === mapSubdivision(state.country, state.subdivision)));
    node.toggleAttribute('data-match', hits.has(code));
    const entry = {node, code, label, count, eventCount: 0, point: extra.point || null, marker: Boolean(extra.marker)};
    paint(entry);
    node.onpointerenter = node.onfocus = () => setHint(label, count, entry.eventCount);
    node.onpointerleave = node.onblur = () => {
      const selected = subdivisionButtons.get(mapSubdivision(state.country, state.subdivision));
      setHint(selected?.label, selected?.count, selected?.eventCount);
    };
    activate(node, () => {
      const country = territoryCountry(code);
      if (country) {
        select(state.country === country && !state.subdivision ? 'CN' : country, '', Boolean(state.q));
        return;
      }
      const region = code.slice(0, 2);
      if (mapCountry(region) !== mapCountry(state.country)) return;
      select(region, state.subdivision === code ? '' : code, Boolean(state.q));
    });
    subdivisionButtons.set(code, entry);
  }

  function drawMap(data, areas, hits) {
    const canvas = svg('svg', {viewBox: `0 0 ${data.width} ${data.height}`, role: 'group', 'aria-label': regionName(mapCountry(state.country))});
    canvas.classList.add('nearby-groups-vector');
    if (data.context) canvas.append(svg('path', {d: data.context, 'data-map-context': '', 'aria-hidden': 'true'}));
    for (const region of data.regions) {
      const count = areas.get(region.code)?.groupCount || 0;
      const area = svg('g', {tabindex: 0, role: 'button'});
      const label = localName(region);
      area.append(svg('path', {d: region.path}));
      bindSubdivision(area, region.code, label, count, hits, {point: region.point, marker: region.marker});
      canvas.append(area);
    }
    if (data.inset) {
      const {x, y, width, height, land, lines} = data.inset;
      const inset = svg('svg', {x, y, width, height, 'data-map-inset': '', role: 'img', 'aria-label': c.southSea});
      const title = svg('title'); title.textContent = c.southSea;
      const name = svg('text', {x: width - 8, y: height - 8, 'text-anchor': 'end'}); name.textContent = c.southSea;
      inset.append(title, svg('rect', {x: 1, y: 1, width: width - 2, height: height - 2}),
        svg('path', {d: land, 'data-map-context': ''}), svg('path', {d: lines, 'data-inset-lines': ''}), name);
      canvas.append(inset);
    }
    mapCanvas = canvas;
    geometry = data;
    setView();
    canvas.addEventListener('wheel', event => {
      if (zoomLocked) return;
      event.preventDefault();
      const matrix = canvas.getScreenCTM();
      if (matrix) {
        const cursor = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        focusPoint = [cursor.x, cursor.y];
      }
      zoom = Math.max(1, Math.min(4, zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15)));
      setView();
    }, {passive: false});
    source.href = data.source;
    source.textContent = c.source + ' · ' + data.attribution;
    source.hidden = false;
    if (data.reference) {
      reference.href = data.reference;
      reference.hidden = false;
    }
    territories.replaceChildren(canvas);
  }

  function drawTerritories(map, facets, results, catalog = []) {
    const focused = document.activeElement?.dataset.subdivision;
    subdivisionButtons = new Map();
    mapCanvas = null;
    source.hidden = true;
    reference.hidden = true;
    hint.textContent = '';
    const regions = state.country !== 'online';
    const hasMap = Boolean(map);
    zoomToggle.hidden = reset.hidden = !hasMap;
    legend.hidden = !regions;
    clear.hidden = !state.subdivision && !chinaTerritories.includes(state.country);
    const hitCodes = results.matchedSubdivisions.filter(code => isGroupSubdivision(code));
    const hits = new Set(hitCodes.map(code => mapSubdivision(code.slice(0, 2), code)));
    matching.hidden = !hitCodes.length;
    matching.replaceChildren(...hitCodes.map(code => {
      const local = map?.regions.find(row => row.code === code);
      const button = groupButton(localName(local) || code);
      button.addEventListener('click', () => {
        const territory = territoryCountry(code);
        select(territory || code.slice(0, 2), territory ? '' : code, true);
      });
      return button;
    }));
    const areas = new Map(facets.subdivisions.map(row => [row.subdivisionCode, row]));
    if (mapCountry(state.country) === 'CN') {
      for (const country of chinaTerritories) {
        const subdivisionCode = mapSubdivision(country, '');
        areas.set(subdivisionCode, {subdivisionCode, subdivision: regionName(country),
          groupCount: facets.countries.find(row => row.country === country)?.groupCount || 0});
      }
      for (const code of areas.keys()) if (chinaTerritories.includes(code.slice(0, 2))) areas.delete(code);
    }
    if (hasMap) drawMap(map, areas, hits);
    else if (regions) {
      for (const region of catalog) {
        const code = groupSubdivisionCode(mapCountry(state.country), region.code);
        if (code && !areas.has(code)) areas.set(code, {subdivisionCode: code, groupCount: 0, subdivision: region.translations?.[locale] || region.native || region.name});
      }
      const tiles = groupElement('div', null, 'nearby-group-tiles');
      for (const row of areas.values()) {
        const label = row.subdivision || row.subdivisionCode;
        const button = groupButton(label);
        bindSubdivision(button, row.subdivisionCode, label, row.groupCount, hits);
        tiles.append(button);
      }
      territories.replaceChildren(areas.size ? tiles : groupElement('p', c.noRegions));
    } else territories.replaceChildren(groupElement('p', countLabel(facets.onlineGroupCount)));
    const selected = subdivisionButtons.get(mapSubdivision(state.country, state.subdivision));
    setHint(selected?.label, selected?.count, selected?.eventCount);
    if (focused) subdivisionButtons.get(focused)?.node.focus({preventScroll: true});
  }

  function updateControls() {
    const country = state.country;
    const overseasActive = !quickRegions.has(country);
    for (const button of root.querySelectorAll('[data-group-region]')) button.setAttribute('aria-pressed',
      String(button.dataset.groupRegion === (overseasActive ? 'overseas' : mapCountry(country))));
    for (const button of root.querySelectorAll('[data-group-platform]')) button.setAttribute('aria-pressed', String(button.dataset.groupPlatform === state.platform));
    get('[data-group-country-wrap]').hidden = !overseasActive;
  }

  function cards(data, append = false) {
    const nodes = data.items.map(group => communityGroupCard(group, {locale, onReport: showReport}));
    if (append) products.append(...nodes);
    else products.replaceChildren(...nodes);
    status.textContent = data.total ? (state.q && !state.subdivision ? c.searchResults + ' · ' : '') + countLabel(data.total) : c.noGroups;
    nextOffset = data.nextOffset;
    more.hidden = nextOffset === null;
    more.textContent = c.next;
  }

  const apiBase = root.dataset.activityApi || location.origin;
  async function locationCatalog(country, signal, q = '') {
    const url = new URL('/api/community-activities/locations', apiBase);
    if (country) url.searchParams.set('country', country);
    if (q) url.searchParams.set('q', q);
    const response = await fetch(url, {signal, credentials: 'omit'});
    if (!response.ok) return {};
    return response.json();
  }
  let catalogCountries;
  async function refresh(append = false) {
    if (!append) {
      listController?.abort();
      listController = new AbortController();
      updateControls();
      products.replaceChildren();
      more.hidden = true;
      status.textContent = c.loading;
      void loadEvents();
    }
    const controller = listController;
    const {country, subdivision, platform, q} = state;
    const mapRegion = mapCountry(country);
    const online = country === 'online';
    const params = {country: online ? '' : country, subdivisionCode: subdivision, platform, q: q.trim(),
      chinaMap: mapRegion === 'CN' ? '1' : '', scope: online ? 'online' : '', locale, offset: append ? nextOffset : 0};
    more.disabled = true;
    try {
      const resultPromise = request(groupsApi, '', params, controller.signal);
      if (append) {
        const result = await resultPromise;
        if (!controller.signal.aborted) cards(result, true);
        return;
      }
      const [groupResult, facetResult, map] = await Promise.all([
        resultPromise.then(value => ({value}), () => ({})),
        request(groupsApi, '/facets', {country: online ? '' : mapRegion, platform, locale}, controller.signal).catch(() => null),
        vectorCountries.includes(mapRegion) ? loadMap(mapRegion).catch(() => null) : null,
      ]);
      if (controller.signal.aborted) return;
      const result = groupResult.value || {matchedSubdivisions: []};
      const facets = facetResult || emptyFacets;
      drawTerritories(map, facets, result);
      function fillCountries(codes) {
        const all = [...new Set([overseas, country, ...facets.countries.map(row => row.country), ...codes])]
          .filter(code => isGroupCountry(code) && !quickRegions.has(code));
        all.sort((a, b) => regionName(a).localeCompare(regionName(b), locale));
        countryPicker.replaceChildren(...all.map(code => new Option(regionName(code), code, false, code === country)));
      }
      fillCountries(catalogCountries || []);
      if (!online && !map) void locationCatalog(mapRegion, controller.signal).then(data => {
        if (!controller.signal.aborted && data.subdivisions?.length) drawTerritories(null, facets, result, data.subdivisions);
      }).catch(() => {});
      if (!online && !map && !catalogCountries) void locationCatalog('', controller.signal).then(data => {
        if (controller.signal.aborted || !data.countries) return;
        catalogCountries = data.countries.map(item => item.code);
        fillCountries(catalogCountries);
      }).catch(() => {});
      if (!groupResult.value) throw Error('groups_unavailable');
      cards(result);
    } catch {
      if (controller.signal.aborted) return;
      status.textContent = c.error;
      more.textContent = c.retry;
      more.hidden = false;
    } finally {
      if (!controller.signal.aborted) more.disabled = false;
    }
  }
  const regionIndex = () => {
    regionIndexPromise ||= Promise.allSettled(vectorCountries.map(loadMap)).then(results => {
      const index = new Map();
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        for (const region of result.value.regions) {
          for (const name of regionNames(region)) {
            const key = foldName(name);
            if (key.length < 2) continue;
            if (!index.has(key)) index.set(key, new Set());
            index.get(key).add(region.code);
          }
        }
      }
      return index;
    }).catch(() => new Map());
    return regionIndexPromise;
  };
  const lookupCity = (country, city) => {
    const name = foldName(city);
    const key = country + ':' + name;
    const builtIn = citySubdivisions.get(country + ':' + name.replace(/市$/u, ''));
    if (builtIn) return builtIn;
    if (!cityLookups.has(key)) {
      cityLookups.set(key, locationCatalog(country, AbortSignal.timeout(12000), city).then(data => {
        const codes = new Set();
        for (const row of data.cities || []) {
          if (row.country && row.country !== country) continue;
          const names = [row.name, row.native, ...Object.values(row.translations || {}), ...(row.aliases || [])];
          if (!names.some(candidate => foldName(candidate) === name)) continue;
          const code = groupSubdivisionCode(country, row.subdivisionCode);
          if (code) codes.add(code);
        }
        return codes.size === 1 ? [...codes][0] : '';
      }).catch(() => ''));
    }
    return cityLookups.get(key);
  };
  async function communityEvent(item, country) {
    let code = groupSubdivisionCode(country, item.subdivisionCode);
    if (!code && !chinaTerritories.includes(country)) {
      const index = await regionIndex();
      for (const field of [item.subdivision, item.city, item.venue, item.title]) {
        code = subdivisionMatch(index, field, country);
        if (code) break;
      }
      const city = item.city?.trim();
      if (!code && city) code = await lookupCity(country, city);
    }
    return {item, country, code};
  }
  const loadCommunityEvents = country => {
    if (!communityEvents.has(country)) {
      const {from, to} = eventWindow();
      communityEvents.set(country, getActivities(apiBase, {source: 'community', country, from, to, locale})
        .then(data => Promise.all((data.items || [])
          .filter(item => isLiveEvent(item) && isOfflineEvent(item) && item.country === country)
          .map(item => communityEvent(item, country))))
        .catch(error => { communityEvents.delete(country); throw error; }));
    }
    return communityEvents.get(country);
  };
  const loadOfficialEvents = () => {
    officialEventsPromise ||= (async () => {
      const index = await regionIndex();
      if (!index.size) return [];
      const {from, to} = eventWindow();
      const data = await getActivities(apiBase, {source: 'official', from, to, locale});
      const entries = [];
      for (const item of data.items || []) {
        if (isCancelled(item) || (item.mode && !isOfflineEvent(item))) continue;
        const place = locateOfficial(index, item.location);
        if (place) entries.push({item, country: place.country, code: place.code});
      }
      // Today's opening hours may be over even while the exhibition itself continues.
      return mergeOfficialMultiDayEvents(entries, from).filter(({item}) => isLiveEvent(item));
    })().catch(error => { officialEventsPromise = null; throw error; });
    return officialEventsPromise;
  };
  async function loadEvents() {
    const {country, subdivision} = state;
    const key = country + ':' + subdivision;
    if (key === eventsKey) return;
    eventsKey = key;
    eventsController?.abort();
    const controller = eventsController = new AbortController();
    stopObserving?.();
    activities.replaceChildren();
    get('[data-group-activities]').hidden = country === 'online';
    if (country === 'online') return;
    const link = get('[data-group-more-events]');
    link.href = `/${locale}/community/activities/?` + new URLSearchParams({
      source: 'community', country, ...(subdivision && {subdivisionCode: subdivision}), view: 'agenda', range: 'next',
    });
    link.hidden = true;
    eventsStatus.textContent = c.loading;
    const fetchCountries = mapCountry(country) === 'CN' ? CHINA_GROUP_REGIONS : [country];
    const filterCountries = subdivision ? [subdivision.slice(0, 2)] : chinaTerritories.includes(country) ? [country] : fetchCountries;
    try {
      const responses = await Promise.allSettled([...fetchCountries.map(loadCommunityEvents), loadOfficialEvents()]);
      if (controller.signal.aborted) return;
      if (responses.every(response => response.status === 'rejected')) throw Error('activities_unavailable');
      for (const response of responses) {
        if (response.status !== 'fulfilled') continue;
        for (const entry of response.value) {
          const id = (entry.item.source || 'community') + ':' + entry.item.id;
          if (!knownEvents.has(id)) knownEvents.set(id, entry);
        }
      }
      eventCounts = new Map();
      for (const entry of knownEvents.values()) {
        const code = mapSubdivision(entry.country, entry.code);
        if (!code) continue;
        eventCounts.set(code, (eventCounts.get(code) || 0) + 1);
      }
      refreshEventDecorations();
      const list = [...knownEvents.values()]
        .filter(entry => filterCountries.includes(entry.country) && (!subdivision || entry.code === subdivision))
        .sort((a, b) => startsAt(a.item).localeCompare(startsAt(b.item)));
      eventsStatus.textContent = list.length ? '' : c.noEvents;
      activities.replaceChildren(...list.slice(0, 8).map(entry => activityCard(entry.item, {locale, copy: activityCopy(locale), base: apiBase, placement: 'map', compact: true})));
      link.hidden = list.length <= 8;
      stopObserving = observeActivities(activities, apiBase, 'map');
    } catch {
      if (!controller.signal.aborted) {
        eventsKey = null;
        eventsStatus.textContent = c.error;
        const retry = groupButton(c.retry);
        retry.onclick = () => void loadEvents();
        activities.replaceChildren(retry);
      }
    }
  }

  const dialog = get('[data-group-report-dialog]');
  const reportForm = get('[data-group-report-form]');
  const reportStatus = get('[data-group-report-status]');
  function showReport(group, feedback) {
    activeReport = {group, feedback};
    reportStatus.textContent = '';
    reportForm.reset();
    reportForm.elements.reason.value = group.groupCode ? 'invalid_code' : 'expired_link';
    dialog.showModal();
  }
  get('[data-group-report-close]').onclick = () => dialog.close();
  reportForm.addEventListener('submit', async event => {
    event.preventDefault();
    const report = activeReport;
    const submit = event.submitter || reportForm.querySelector('[type="submit"]');
    if (!report || submit.disabled) return;
    submit.disabled = true;
    try {
      const response = await fetch(groupsApi + '/' + encodeURIComponent(report.group.id) + '/reports', {
        method: 'POST', credentials: 'omit', headers: {'content-type': 'application/json'},
        body: JSON.stringify({reason: reportForm.elements.reason.value}), signal: AbortSignal.timeout(12000),
      });
      if (report !== activeReport) return;
      if (response.ok) {
        report.feedback.textContent = c.reportSent;
        dialog.close();
      } else reportStatus.textContent = response.status === 429 ? c.reportLimit : c.error;
    } catch { if (report === activeReport) reportStatus.textContent = c.error; }
    finally { submit.disabled = false; }
  });

  for (const button of root.querySelectorAll('[data-mode]')) button.onclick = () => mode(button.dataset.mode);
  for (const button of root.querySelectorAll('[data-group-region]')) button.onclick = () => select(
    button.dataset.groupRegion === 'overseas' ? overseas : button.dataset.groupRegion);
  for (const button of root.querySelectorAll('[data-group-platform]')) button.onclick = () => {
    state.platform = button.dataset.groupPlatform;
    writeUrl();
    void refresh();
  };
  countryPicker.onchange = () => select(countryPicker.value);
  clear.onclick = () => select(mapCountry(state.country), '', true);
  zoomToggle.onclick = () => {
    zoomLocked = !zoomLocked;
    zoomToggle.setAttribute('aria-pressed', String(zoomLocked));
    zoomToggle.textContent = zoomLocked ? c.unlock : c.lock;
  };
  reset.onclick = () => {zoom = 1; focusPoint = null; setView();};
  more.onclick = () => void refresh(nextOffset !== null && more.textContent !== c.retry);
  search.value = state.q;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state = {...state, country: mapCountry(state.country), q: search.value, subdivision: ''};
      writeUrl();
      void refresh();
    }, 220);
  });
  window.addEventListener('popstate', () => {
    const params = new URL(location.href).searchParams;
    state = readGroupsLocation(params);
    search.value = state.q;
    const next = readNearbyMode(params);
    const alreadyStarted = groupsStarted;
    mode(next, false);
    if (next === 'groups' && alreadyStarted) void refresh();
  });

  mode(readNearbyMode(initial), false);
}

const root = typeof document === 'undefined' ? null : document.querySelector('[data-nearby]');
if (root?.querySelector('[data-groups-workspace]')) initNearbyGroupsMode(root);
