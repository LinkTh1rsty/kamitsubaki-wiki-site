import mapRegionNames from '../data/community-group-map-names.json' with {type:'json'};
import { communityGroupRegionNames, communityGroupsCopy } from '../lib/communityGroupsCopy.mjs';
import { communityGroupsApi } from '../lib/communityGroups/client.mjs';
import { nearbyCopy } from '../lib/nearbyCopy.mjs';
import { communityGroupCard, groupButton, groupElement } from '../lib/communityGroupCard.js';
import { CHINA_GROUP_REGIONS, isGroupCountry, isGroupSubdivision, isValidGroupTag, groupSubdivisionCode, GROUP_PLATFORMS, GROUP_SIZE_TIERS, GROUP_TAGS } from '../lib/communityGroupsSchema.mjs';
import { convertChineseValue } from '../lib/traditionalChinese.mjs';
import { addDays } from '../lib/activityCenterState.mjs';
import { activityCopy } from '../lib/activityCopy.mjs';
import { activityCard, getActivities, observeActivities } from '../lib/activityClient.js';
import { catalogLocationName } from '../lib/communityLocationFormat.mjs';

const mapData = new Map();
const mapBounds = new WeakMap();
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const vectorCountries = ['CN', 'JP'];
const chinaTerritories = CHINA_GROUP_REGIONS.slice(1);
const quickRegions = new Set([...vectorCountries, ...chinaTerritories, 'online', 'all']);
const HIDDEN_OVERSEAS_SUBDIVISIONS = new Set(['US-AA', 'US-AE', 'US-AP']);
const OVERSEAS_ZH_NAMES = Object.freeze({
  'US-AS': '美属萨摩亚',
  'US-GU': '关岛',
  'US-MP': '北马里亚纳群岛',
  'US-PR': '波多黎各',
  'US-UM': '美国本土外小岛屿',
  'US-VI': '美属维尔京群岛',
  'US-DC': '华盛顿哥伦比亚特区',
});
const VALID_REGION_GROUPS = new Set(['cn', 'jp', 'overseas', 'cross_region']);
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
const onlineLocation = /^(?:テレビ|ラジオ)[^\s()]*$|\b(?:youtube|bilibili|radiko|z-an|zaiko|singular\s*live|fanicon|online)\b|オンライン|配信|生放送|テレビ放送|ラジオ放送|メンバーシップ限定|ファンクラブ限定/i;
const chainWideLocation = /全店舗|全国各地|全国の店舗|全国门店|全國門店/u;
const overseasLocations = {
  KR: /韩国|韓國|韓国|한국|\bkorea\b/iu,
  'KR-11': /首尔|首爾|ソウル|弘大|서울|홍대|\b(?:seoul|hongdae)\b/iu,
  MY: /马来西亚|馬來西亞|マレーシア|\bmalaysia\b/iu,
  'MY-14': /吉隆坡|クアラルンプール|\bkuala\s+lumpur\b/iu,
  US: /美国|美國|アメリカ(?!村)|米国|\b(?:united states(?: of america)?|usa|america)\b/iu,
  'US-CA': /加利福尼亚|加利福尼亞|加州|カリフォルニア|洛杉矶|洛杉磯|ロサンゼルス|サンフランシスコ|旧金山|舊金山|\b(?:california|los angeles|san francisco)\b/iu,
  SG: /新加坡|シンガポール|\bsingapore\b/iu,
  TH: /泰国|泰國|曼谷|(?:^|[\s(、,])タイ(?:$|[\s)、,])|バンコク|\b(?:thailand|bangkok)\b/iu,
  FR: /法国|法國|フランス|巴黎|パリ|\b(?:france|paris)\b/iu,
  GB: /英国|英國|イギリス|倫敦|伦敦|ロンドン|\b(?:united kingdom|uk|england|london)\b/iu,
  DE: /德国|德國|ドイツ|柏林|ベルリン|\b(?:germany|deutschland|berlin)\b/iu,
  AU: /澳大利亚|澳大利亞|澳洲|オーストラリア|悉尼|雪梨|シドニー|墨尔本|墨爾本|メルボルン|\b(?:australia|sydney|melbourne)\b/iu,
  CA: /加拿大|カナダ|多伦多|多倫多|トロント|温哥华|溫哥華|バンクーバー|\b(?:canada|toronto|vancouver)\b/iu,
};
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
function subdivisionMatches(index, location, country) {
  const haystack = foldName(location);
  const hits = new Set();
  const words = String(location ?? '').normalize('NFKC').toLowerCase().match(/\b[a-z]+(?:['’.-][a-z]+)*\b/g) || [];
  const latinSpans = new Set();
  for (let start = 0; start < words.length; start++) {
    let joined = '';
    for (const word of words.slice(start, start + 8)) {
      joined += word;
      latinSpans.add(joined);
    }
  }
  if (haystack.length < 2) return hits;
  for (const [name, codes] of index) {
    const latin = /^[a-z][a-z'’.\-]*$/.test(name);
    if (name.length < 2 || !(latin ? latinSpans.has(name) : haystack.includes(name))) continue;
    for (const code of codes) {
      if (!country || country === (territoryCountry(code) || code.slice(0, 2))) hits.add(code);
    }
  }
  return hits;
}
function subdivisionMatch(index, location, country) {
  const hits = subdivisionMatches(index, location, country);
  return hits.size === 1 ? [...hits][0] : '';
}

function locationParts(location) {
  const text = String(location ?? '').normalize('NFKC');
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (text[i] === '/' || text[i] === '・')) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, text.slice(start)].map(part => part.replace(/\([^()]*\)/g, note => onlineLocation.test(note) ? '' : note).trim())
    .filter(part => part && !onlineLocation.test(part));
}
/** Resolve the physical part of an official event location to one division. */
export function locateOfficial(index, location) {
  const physical = locationParts(location);
  if (!physical.length || physical.some(part => chainWideLocation.test(part))) return null;
  const countries = new Set(), codes = new Set();
  for (const part of physical) {
    for (const code of subdivisionMatches(index, part)) {
      const territory = territoryCountry(code);
      countries.add(territory || code.slice(0, 2));
      if (!territory) codes.add(code);
    }
    for (const [place, pattern] of Object.entries(overseasLocations)) {
      if (!pattern.test(part)) continue;
      countries.add(place.slice(0, 2));
      if (place.length > 2) codes.add(place);
    }
  }
  if (countries.size !== 1 || codes.size > 1) return null;
  return {country: [...countries][0], code: [...codes][0] || ''};
}

function dateInZone(date, timeZone) {
  const calendarDate = (zone) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({type,value}) => [type,value]));
    return [values.year, values.month, values.day].join('-');
  };
  try {
    return calendarDate(timeZone);
  } catch {
    return calendarDate(DEFAULT_OFFICIAL_TIME_ZONE);
  }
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
    const start = new Date(schedule.startAt);
    const end = schedule.endAt ? new Date(schedule.endAt) : start;
    if (!Number.isFinite(start.valueOf())) return null;
    return {firstDay:dateInZone(start,timeZone), lastDay:dateInZone(end >= start ? end : start,timeZone), timeZone};
  }
  return null;
}

/** Combine official occurrences of the same event across nearby calendar days. */
export function mergeOfficialMultiDayEvents(entries, now = new Date()) {
  const groups = new Map();
  const result = [];
  for (const entry of entries) {
    const {item, country, code} = entry;
    const days = officialScheduleDays(item.schedule);
    if (!days) {
      result.push(entry);
      continue;
    }
    const key = [foldName(item.title), foldName(item.location), country, code, days.timeZone].join('\0');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({entry, ...days});
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.firstDay.localeCompare(b.firstDay));
    for (let start = 0; start < group.length;) {
      const {entry, firstDay, timeZone} = group[start];
      let lastDay = group[start].lastDay;
      const today = typeof now === 'string' ? now : dateInZone(now, timeZone);
      let end = start + 1;
      while (end < group.length && group[end].firstDay <= addDays(lastDay, OFFICIAL_EVENT_GAP_DAYS)) {
        const occurrence = group[end++];
        if (occurrence.lastDay > lastDay) lastDay = occurrence.lastDay;
      }
      if (firstDay < lastDay) {
        result.push({...entry, item: {...entry.item,
          schedule: {kind: 'allDay', timeZone, startDate: firstDay, endDate: lastDay},
          status: today > lastDay ? 'ended' : today >= firstDay ? 'ongoing' : 'upcoming',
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
  const viewAll = params.get('view') === 'all' || rawCountry === 'all';
  const requestedCountry = viewAll ? 'all'
    : rawCountry === 'online' || isGroupCountry(rawCountry) ? rawCountry
    : isGroupSubdivision(rawSubdivision) ? rawSubdivision.slice(0, 2) : 'CN';
  const country = (requestedCountry === 'CN' && territoryCountry(rawSubdivision)) || requestedCountry;
  return {country, subdivision: isGroupSubdivision(rawSubdivision, country) ? rawSubdivision : '',
    q: (params.get('q') || '').slice(0, 140), platform: GROUP_PLATFORMS.includes(params.get('platform')) ? params.get('platform') : ''};
}
function readGroupsExtraFilters(params, country) {
  const rawRegionGroup = params.get('regionGroup') || '';
  const regionGroup = VALID_REGION_GROUPS.has(rawRegionGroup)
    ? rawRegionGroup
    : country === 'online' ? 'cross_region' : '';
  const rawSize = params.get('sizeTier') || '';
  const sizeTier = GROUP_SIZE_TIERS.includes(rawSize) ? rawSize : '';
  const rawTag = params.get('tag') || '';
  const tag = isValidGroupTag(rawTag) ? rawTag : '';
  return {regionGroup, sizeTier, tag};
}

async function request(api, path, params, signal) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value != null));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, {once:true});
  const timeout = setTimeout(cancel, 12000);
  try {
    const response = await fetch(api + path + (query.size ? '?' + query : ''), {
      credentials: 'omit', headers: {Accept: 'application/json'}, signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      throw Object.assign(Error(data?.error?.code || 'groups_unavailable'), {status:response.status, data});
    }
    return data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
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
function pathBounds(path) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [, x, y] of path.matchAll(/(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/g)) {
    minX = Math.min(minX, Number(x));
    minY = Math.min(minY, Number(y));
    maxX = Math.max(maxX, Number(x));
    maxY = Math.max(maxY, Number(y));
  }
  return {minX, minY, maxX, maxY};
}

function subdivisionBounds(data) {
  if (!mapBounds.has(data)) {
    const bounds = new Map();
    for (const region of data.regions) {
      const [x, y] = region.point;
      let minX = x - 18, minY = y - 18, maxX = x + 18, maxY = y + 18;
      const parts = [...region.path.matchAll(/M[^M]+/g)].map(([path]) => pathBounds(path));
      const nearby = parts.filter(box => Math.hypot(
        Math.max(box.minX - x, x - box.maxX, 0), Math.max(box.minY - y, y - box.maxY, 0),
      ) <= 24);
      for (const box of nearby.length ? nearby : parts) {
        minX = Math.min(minX, box.minX);
        minY = Math.min(minY, box.minY);
        maxX = Math.max(maxX, box.maxX);
        maxY = Math.max(maxY, box.maxY);
      }
      bounds.set(region.code, {minX, minY, maxX, maxY});
    }
    mapBounds.set(data, bounds);
  }
  return mapBounds.get(data);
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
  const resultsSection = get('[data-group-results-section]');
  const groupSkeleton = get('[data-group-skeleton]');
  const activitiesSection = get('[data-group-activities]');
  const eventsSkeleton = get('[data-group-events-skeleton]');
  const more = get('[data-group-more]');
  const moreEvents = get('[data-group-more-events]');
  const eventsStatus = get('[data-group-events-status]');
  const zoomToggle = get('[data-group-zoom]');
  const reset = get('[data-group-reset]');
  const matching = get('[data-group-matching]');
  const clear = get('[data-group-clear]');
  const registerLinks = [...root.querySelectorAll('[data-group-register], [data-group-empty-register]')];
  const emptyCta = get('[data-group-empty-cta]');
  const layoutEl = get('[data-groups-layout]');
  const mapPanel = get('[data-group-map-panel]');
  const allFiltersWrap = get('[data-group-all-filters]');
  const regionGroupSelect = get('[data-group-region-group]');
  const sizeTierSelect = get('[data-group-size-tier]');
  const tagFiltersWrap = get('[data-group-tag-filters]');
  const resetFiltersBtn = get('[data-group-reset-filters]');
  const initial = new URL(location.href).searchParams;
  let state = readGroupsLocation(initial);
  let filters = readGroupsExtraFilters(initial, state.country);
  if (state.country === 'online' && allFiltersWrap) {
    state = {...state, country: 'all', subdivision: ''};
    filters = {...filters, regionGroup: filters.regionGroup || 'cross_region'};
  }
  let lastOverseasContext = null;
  let usersLoading, groupsStarted = false;
  let listController, eventsController, eventsKey, stopObserving, nextOffset = null, searchTimer;
  let activeReport, zoomLocked = true, mapCanvas, geometry, viewBox, glide, drag, suppressClick = false;
  let outline, badgeLayer, hovered, focusedRegion, pointerX, pointerY;
  const subdivisionButtons = new Map();
  let overseas = quickRegions.has(state.country) ? 'US' : state.country;
  const emptyFacets = {subdivisions: [], countries: [], onlineGroupCount: 0, tags: []};
  const knownEvents = new Map();
  const communityEvents = new Map();
  const cityLookups = new Map();
  const subdivisionCatalogs = new Map();
  let eventCounts = new Map();
  let officialEventsPromise = null;
  const eventWindow = () => {
    const today = dateInZone(new Date(), DEFAULT_OFFICIAL_TIME_ZONE);
    return {from: addDays(today, -1), to: addDays(today, EVENT_WINDOW_DAYS)};
  };

  const isDirectoryAll = () => state.country === 'all';

  function writeUrl() {
    const url = new URL(location.href);
    const paramsMap = {
      mode: root.dataset.nearbyMode,
      view: isDirectoryAll() ? 'all' : '',
      country: isDirectoryAll() ? '' : state.country,
      subdivision: isDirectoryAll() ? '' : state.subdivision,
      q: state.q,
      platform: state.platform,
      regionGroup: isDirectoryAll() ? filters.regionGroup : '',
      sizeTier: isDirectoryAll() ? filters.sizeTier : '',
      tag: isDirectoryAll() ? filters.tag : '',
    };
    for (const [key, value] of Object.entries(paramsMap)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(history.state, '', url);
  }
  function mode(next, updateUrl = true) {
    const previous = root.dataset.nearbyMode;
    root.dataset.nearbyMode = next;
    if (next !== 'groups') stopMapInteraction();
    if (pageHeading) pageHeading.querySelector('p:last-child').textContent = (next === 'users' ? usersCopy : c).intro;
    for (const button of root.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === next));
    if (updateUrl) writeUrl();
    if (next === 'users' && !usersLoading) usersLoading = import('./nearbyPage.js');
    if (previous !== next) root.dispatchEvent(new Event('nearby-mode-change'));
    if (next === 'groups' && !groupsStarted) {
      groupsStarted = true;
      void refresh();
    }
  }
  function countLabel(n) { return (n === 1 ? c.countOne : c.count).replace('{n}', n); }
  function eventLabel(n) { return (n === 1 ? c.eventCountOne : c.eventCount).replace('{n}', n); }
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
  const selectedCode = () => mapSubdivision(state.country, state.subdivision);
  function updateLocation(next) {
    const previousMap = mapCountry(state.country);
    const previousCode = selectedCode();
    state = next;
    if (previousMap !== mapCountry(next.country)) {
      discardMap();
    } else if (mapCanvas && previousCode !== selectedCode()) {
      const previous = subdivisionButtons.get(previousCode);
      const selected = subdivisionButtons.get(selectedCode());
      previous?.node.setAttribute('aria-pressed', 'false');
      selected?.node.setAttribute('aria-pressed', 'true');
      if (focusedRegion !== selected) focusedRegion = null;
      finishDrag();
      animateViewTo(selectionView());
    }
  }

  function select(country, subdivision = '', keepQuery = false) {
    updateLocation({...state, country, subdivision, q: keepQuery ? state.q : ''});
    if (!quickRegions.has(country)) overseas = country;
    search.value = state.q;
    clearTimeout(searchTimer);
    writeUrl();
    void refresh();
  }

  function setHint(label, count, events = 0) {
    hint.hidden = !mapCanvas;
    hint.textContent = mapCanvas && label ? describe(label, count, events) : '';
    for (const chip of legend.querySelectorAll('[data-level]')) chip.toggleAttribute('data-current', Boolean(label) && Number(chip.dataset.level) === groupCountLevel(count));
  }

  function updateHighlight(preview = !glide) {
    const selected = subdivisionButtons.get(selectedCode());
    const active = (preview && (hovered || focusedRegion)) || selected;
    if (outline) {
      const paths = new Set([selected?.path, focusedRegion?.path, hovered?.path].filter(Boolean));
      outline.setAttribute('d', [...paths].join(' '));
    }
    setHint(active?.label, active?.count, active?.eventCount);
  }

  function trackMapHover(event) {
    if (event.currentTarget !== mapCanvas || event.pointerType === 'touch') return;
    if (event.clientX === pointerX && event.clientY === pointerY) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (glide || drag?.dragged) return;
    const node = event.target.closest('[data-subdivision]');
    const next = subdivisionButtons.get(node?.dataset.subdivision);
    if (hovered === next) return;
    hovered = next;
    updateHighlight();
  }

  const fullView = () => ({x: 0, y: 0, w: geometry.width, h: geometry.height});
  const currentZoom = () => geometry.width / viewBox.w;
  const isZoomed = () => currentZoom() > 1.01;

  function boundedView(x, y, w, h) {
    return {x: clamp(x, 0, geometry.width - w), y: clamp(y, 0, geometry.height - h), w, h};
  }

  function selectionView() {
    const bounds = subdivisionBounds(geometry).get(selectedCode());
    if (!bounds) return fullView();
    const {minX, minY, maxX, maxY} = bounds;
    const {width, height} = geometry;
    const zoom = clamp(Math.min(width / (maxX - minX), height / (maxY - minY)) / 2.2, 1.8, 3.6);
    const w = width / zoom, h = height / zoom;
    return boundedView((minX + maxX - w) / 2, (minY + maxY - h) / 2, w, h);
  }

  function setViewBox(box) {
    viewBox = box;
    const {x, y, w, h} = box;
    mapCanvas.setAttribute('viewBox', [x, y, w, h].join(' '));
    mapCanvas.toggleAttribute('data-zoomed', isZoomed());
    reset.disabled = !isZoomed();
    for (const entry of subdivisionButtons.values()) positionBadges(entry);
  }

  function cancelGlide() {
    if (!glide) return;
    window.cancelAnimationFrame?.(glide.frame);
    glide = null;
  }

  function animateViewTo(target) {
    cancelGlide();
    hovered = null;
    updateHighlight(false);
    const start = viewBox;
    if (Object.keys(target).every(key => target[key] === start[key])) return;
    if (root.dataset.nearbyMode !== 'groups' || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
        || !window.requestAnimationFrame) {
      setViewBox(target);
      return;
    }
    const animation = {target, frame: null};
    const startedAt = window.performance.now();
    glide = animation;
    function step(now) {
      if (glide !== animation) return;
      const t = clamp((now - startedAt) / 440, 0, 1);
      if (t === 1) {
        glide = null;
        setViewBox(target);
        return;
      }
      const easing = 1 - Math.pow(1 - t, 4);
      setViewBox({x: start.x + (target.x - start.x) * easing, y: start.y + (target.y - start.y) * easing,
        w: start.w + (target.w - start.w) * easing, h: start.h + (target.h - start.h) * easing});
      animation.frame = window.requestAnimationFrame(step);
    }
    animation.frame = window.requestAnimationFrame(step);
  }

  function stopMapInteraction() {
    const target = glide?.target;
    cancelGlide();
    if (target) setViewBox(target);
    finishDrag();
    suppressClick = false;
  }

  function discardMap() {
    cancelGlide();
    finishDrag();
    suppressClick = false;
    mapCanvas = geometry = viewBox = null;
    outline = badgeLayer = hovered = focusedRegion = null;
    pointerX = pointerY = undefined;
    subdivisionButtons.clear();
  }

  function screenScale(rect, box) {
    // The SVG centers its viewBox if the CSS height cap leaves extra space on either side.
    return Math.min(rect.width / box.w, rect.height / box.h);
  }

  function zoomAtPointer(event) {
    if (event.currentTarget !== mapCanvas || zoomLocked || !event.deltaY) return;
    const rect = mapCanvas.getBoundingClientRect();
    const scale = screenScale(rect, viewBox);
    if (!scale) return;
    event.preventDefault();
    cancelGlide();
    finishDrag();
    const {x, y, w, h} = viewBox;
    const u = clamp((event.clientX - rect.left - (rect.width - w * scale) / 2) / (w * scale), 0, 1);
    const v = clamp((event.clientY - rect.top - (rect.height - h * scale) / 2) / (h * scale), 0, 1);
    const zoom = clamp(currentZoom() * (event.deltaY < 0 ? 1.15 : 1 / 1.15), 1, 5);
    const nextW = geometry.width / zoom, nextH = geometry.height / zoom;
    setViewBox(boundedView(x + u * (w - nextW), y + v * (h - nextH), nextW, nextH));
  }

  function startDrag(event) {
    if (event.currentTarget !== mapCanvas || event.button !== 0 || drag) return;
    suppressClick = false;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (!isZoomed() && (zoomLocked || event.pointerType === 'touch')) return;
    cancelGlide();
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, box: viewBox, dragged: false};
  }

  function moveDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.dragged && Math.hypot(dx, dy) <= 5) return;
    const scale = screenScale(mapCanvas.getBoundingClientRect(), drag.box);
    if (!scale) return;
    if (!drag.dragged) {
      drag.dragged = true;
      hovered = null;
      updateHighlight(false);
      mapCanvas.setAttribute('data-dragging', '');
      mapCanvas.setPointerCapture?.(drag.id);
    }
    const {x, y, w, h} = drag.box;
    setViewBox(boundedView(x - dx / scale, y - dy / scale, w, h));
  }

  function finishDrag() {
    if (!drag) return;
    const {id} = drag;
    drag = null;
    mapCanvas.removeAttribute('data-dragging');
    if (mapCanvas.hasPointerCapture?.(id)) mapCanvas.releasePointerCapture?.(id);
  }

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (event.type === 'lostpointercapture' && event.target !== mapCanvas) return;
    suppressClick = drag.dragged && event.type !== 'pointercancel';
    finishDrag();
  }

  function syncBadge(entry, node, value, attribute, before = null) {
    if (!value) {
      node?.remove();
      return null;
    }
    if (!node) {
      node = svg('g', {'data-map-region': entry.code, [attribute]: ''});
      node.append(svg('circle'), svg('text', {'text-anchor': 'middle', y: 3.5}));
      badgeLayer.insertBefore(node, before);
    }
    const label = value > 99 ? '99+' : String(value);
    if (node.lastElementChild.textContent !== label) {
      node.firstElementChild.setAttribute('r', value > 99 ? '11' : '9');
      node.lastElementChild.textContent = label;
    }
    return node;
  }

  function positionBadges(entry) {
    if (!entry.point) return;
    const [x, y] = entry.point;
    const scale = viewBox ? Math.max(0.36, Math.pow(currentZoom(), -0.75)) : 1;
    const transform = `translate(${x} ${y}) scale(${scale})`;
    entry.marker?.setAttribute('transform', transform);
    entry.groupBadge?.setAttribute('transform', transform);
    entry.eventBadge?.setAttribute('transform', entry.count
      ? `translate(${x + 15 * scale} ${y - 11 * scale}) scale(${scale})` : transform);
  }

  function syncBadges(entry) {
    entry.groupBadge = syncBadge(entry, entry.groupBadge, entry.count, 'data-map-badge', entry.eventBadge);
    entry.eventBadge = syncBadge(entry, entry.eventBadge, entry.eventCount, 'data-map-event-badge');
    positionBadges(entry);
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
    if (lastOverseasContext && !mapCanvas && !isDirectoryAll() && state.country !== 'online') {
      const {facets, results, catalog} = lastOverseasContext;
      drawTerritories(null, facets, results, catalog);
      return;
    }
    for (const entry of subdivisionButtons.values()) paint(entry);
    updateHighlight();
  }

  function bindSubdivision(node, code, label, count, hits, extra = {}) {
    node.dataset.subdivision = code;
    const marker = extra.marker ? svg('circle', {r: 12, fill: 'transparent', 'data-map-marker': ''}) : null;
    if (marker) node.append(marker);
    const entry = {node, code, label, path: extra.path, point: extra.point, marker, groupBadge: null, eventBadge: null};
    updateSubdivision(entry, count, hits);
    node.onfocus = () => {
      if (entry.path && !node.matches(':focus-visible')) return;
      focusedRegion = entry;
      updateHighlight();
    };
    node.onblur = () => {
      if (focusedRegion === entry) focusedRegion = null;
      updateHighlight();
    };
    if (!entry.path) {
      node.onpointerenter = () => { hovered = entry; updateHighlight(); };
      node.onpointerleave = () => { hovered = null; updateHighlight(); };
    }
    activate(node, () => {
      if (subdivisionButtons.get(code) !== entry) return;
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

  function updateSubdivision(entry, count, hits) {
    entry.count = count;
    entry.node.dataset.level = String(groupCountLevel(count));
    entry.node.setAttribute('aria-pressed', String(entry.code === selectedCode()));
    entry.node.toggleAttribute('data-match', hits.has(entry.code));
    paint(entry);
  }

  function drawMap(data, areas, hits) {
    if (mapCanvas && geometry === data) {
      for (const entry of subdivisionButtons.values()) updateSubdivision(entry, areas.get(entry.code)?.groupCount || 0, hits);
      return;
    }
    discardMap();
    const canvas = svg('svg', {viewBox: `0 0 ${data.width} ${data.height}`, role: 'group', 'aria-label': regionName(mapCountry(state.country))});
    canvas.classList.add('nearby-groups-vector');
    outline = svg('path', {'data-map-active-outline': '', 'aria-hidden': 'true'});
    badgeLayer = svg('g', {'data-map-badges': '', 'aria-hidden': 'true'});
    if (data.context) canvas.append(svg('path', {d: data.context, 'data-map-context': '', 'aria-hidden': 'true'}));
    for (const region of data.regions) {
      const count = areas.get(region.code)?.groupCount || 0;
      const area = svg('g', {tabindex: 0, role: 'button'});
      const label = localName(region);
      area.append(svg('path', {d: region.path}));
      bindSubdivision(area, region.code, label, count, hits, region);
      canvas.append(area);
    }
    canvas.append(outline);
    if (data.inset) {
      const {x, y, width, height, land, lines} = data.inset;
      const inset = svg('svg', {x, y, width, height, 'data-map-inset': '', role: 'img', 'aria-label': c.southSea});
      const title = svg('title'); title.textContent = c.southSea;
      const name = svg('text', {x: width - 8, y: height - 8, 'text-anchor': 'end'}); name.textContent = c.southSea;
      inset.append(title, svg('rect', {x: 1, y: 1, width: width - 2, height: height - 2}),
        svg('path', {d: land, 'data-map-context': ''}), svg('path', {d: lines, 'data-inset-lines': ''}), name);
      canvas.append(inset);
    }
    canvas.append(badgeLayer);
    mapCanvas = canvas;
    geometry = data;
    setViewBox(selectionView());
    canvas.addEventListener('wheel', zoomAtPointer, {passive: false});
    canvas.addEventListener('pointermove', trackMapHover);
    canvas.addEventListener('pointerleave', () => {
      if (canvas !== mapCanvas || !hovered) return;
      hovered = null;
      updateHighlight();
    });
    canvas.addEventListener('pointerdown', startDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
    canvas.addEventListener('click', event => {
      if (canvas !== mapCanvas || !suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }, {capture: true});
    source.href = data.source;
    source.textContent = c.source + ' · ' + data.attribution;
    source.hidden = false;
    reference.hidden = !data.reference;
    if (data.reference) {
      reference.href = data.reference;
      reference.hidden = false;
    }
    territories.replaceChildren(canvas);
  }

  function localizedOverseasName(code, region, fallback) {
    if (locale.startsWith('zh') && OVERSEAS_ZH_NAMES[code]) {
      return convertChineseValue(OVERSEAS_ZH_NAMES[code], locale);
    }
    return catalogLocationName(region, locale) || fallback || code;
  }

  function renderTagFilters(facets) {
    if (!tagFiltersWrap) return;
    if (!isDirectoryAll()) {
      tagFiltersWrap.hidden = true;
      return;
    }
    const facetTags = Array.isArray(facets?.tags) ? facets.tags : [];
    const seen = new Set();
    const list = [];
    for (const entry of facetTags) {
      if (!entry?.tag || seen.has(entry.tag)) continue;
      seen.add(entry.tag);
      list.push({tag: entry.tag, count: entry.groupCount || 0});
    }
    for (const preset of GROUP_TAGS) {
      if (!seen.has(preset)) {
        seen.add(preset);
        list.push({tag: preset, count: 0});
      }
    }
    const visible = list.filter(item => item.count > 0 || item.tag === filters.tag).slice(0, 14);
    const itemsToShow = visible.length ? visible : GROUP_TAGS.slice(0, 8).map(tag => ({tag, count: 0}));
    const buttons = [];
    const allBtn = groupButton(c.all);
    allBtn.dataset.groupTag = '';
    allBtn.setAttribute('aria-pressed', String(!filters.tag));
    allBtn.onclick = () => {
      filters = {...filters, tag: ''};
      writeUrl();
      void refresh();
    };
    buttons.push(allBtn);
    for (const {tag, count} of itemsToShow) {
      const label = (c[tag] || tag) + (count > 0 ? ` (${count})` : '');
      const btn = groupButton(label);
      btn.dataset.groupTag = tag;
      btn.setAttribute('aria-pressed', String(filters.tag === tag));
      btn.onclick = () => {
        filters = {...filters, tag: filters.tag === tag ? '' : tag};
        writeUrl();
        void refresh();
      };
      buttons.push(btn);
    }
    tagFiltersWrap.replaceChildren(...buttons);
    tagFiltersWrap.hidden = false;
  }

  function drawTerritories(map, facets, results, catalog) {
    const focused = document.activeElement?.dataset.subdivision;
    const directoryAll = isDirectoryAll();
    const regions = !directoryAll && state.country !== 'online';
    const hasMap = Boolean(map) && !directoryAll;
    if (layoutEl) {
      layoutEl.dataset.layout = hasMap ? 'map' : 'directory';
    }
    if (mapPanel) {
      mapPanel.hidden = directoryAll;
    }
    if (!hasMap) {
      discardMap();
      source.hidden = reference.hidden = true;
    }
    if (hasMap || directoryAll) lastOverseasContext = null;
    zoomToggle.hidden = reset.hidden = !hasMap;
    legend.hidden = !hasMap;
    clear.hidden = directoryAll || (!state.subdivision && !chinaTerritories.includes(state.country));
    const hitCodes = directoryAll ? [] : results.matchedSubdivisions.filter(code => isGroupSubdivision(code));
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
    if (directoryAll) {
      territories.replaceChildren();
      renderTagFilters(facets);
      updateHighlight();
      return;
    }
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
      lastOverseasContext = {facets, results, catalog};
      for (const region of catalog || []) {
        const code = groupSubdivisionCode(mapCountry(state.country), region.code);
        if (!code || HIDDEN_OVERSEAS_SUBDIVISIONS.has(code)) continue;
        areas.set(code, {subdivisionCode: code, groupCount: areas.get(code)?.groupCount || 0,
          subdivision: localizedOverseasName(code, region, areas.get(code)?.subdivision)});
      }
      const allRows = [...areas.values()]
        .filter(row => !HIDDEN_OVERSEAS_SUBDIVISIONS.has(row.subdivisionCode))
        .sort((a, b) => {
          const aScore = (a.groupCount || 0) * 10 + (eventCounts.get(a.subdivisionCode) || 0);
          const bScore = (b.groupCount || 0) * 10 + (eventCounts.get(b.subdivisionCode) || 0);
          if (bScore !== aScore) return bScore - aScore;
          return (a.subdivision || a.subdivisionCode).localeCompare(b.subdivision || b.subdivisionCode, locale);
        });
      const activeRows = allRows.filter(row =>
        (row.groupCount || 0) > 0
        || (eventCounts.get(row.subdivisionCode) || 0) > 0
        || hits.has(row.subdivisionCode)
        || row.subdivisionCode === state.subdivision,
      );
      const inactiveRows = allRows.filter(row => !activeRows.includes(row));
      if (!allRows.length) {
        territories.replaceChildren(groupElement('p', catalog === undefined ? c.loading : c.noRegions));
      } else {
        const wrapper = groupElement('div', null, 'nearby-overseas-regions');
        if (activeRows.length) {
          const tiles = groupElement('div', null, 'nearby-group-tiles');
          for (const row of activeRows) {
            const label = row.subdivision || row.subdivisionCode;
            const button = groupButton(label);
            bindSubdivision(button, row.subdivisionCode, label, row.groupCount, hits);
            tiles.append(button);
          }
          wrapper.append(tiles);
        } else {
          wrapper.append(groupElement('p', c.noActiveSubdivisions, 'nearby-overseas-empty-note'));
        }
        if (inactiveRows.length) {
          const pickerLabel = groupElement('label', null, 'nearby-overseas-subdivision-picker');
          pickerLabel.append(groupElement('span', c.otherSubdivisions));
          const pickerSelect = groupElement('select', null, 'workspace-control dui-control');
          pickerSelect.dataset.groupSubdivisionPicker = '';
          pickerSelect.setAttribute('aria-label', c.otherSubdivisions);
          pickerSelect.append(new Option(c.searchSubdivision, ''));
          for (const row of inactiveRows) {
            pickerSelect.append(new Option(row.subdivision || row.subdivisionCode, row.subdivisionCode));
          }
          pickerSelect.onchange = () => {
            if (!pickerSelect.value) return;
            select(mapCountry(state.country), pickerSelect.value, Boolean(state.q));
          };
          pickerLabel.append(pickerSelect);
          wrapper.append(pickerLabel);
        }
        territories.replaceChildren(wrapper);
      }
    } else territories.replaceChildren(groupElement('p', countLabel(facets.onlineGroupCount)));
    updateHighlight();
    if (focused) subdivisionButtons.get(focused)?.node.focus({preventScroll: true});
  }

  function applyHrefForState() {
    const base = `/${locale}/community/groups/apply/`;
    const params = new URLSearchParams();
    if (state.country === 'online' || (isDirectoryAll() && filters.regionGroup === 'cross_region')) {
      params.set('scope', 'online');
    } else if (isGroupCountry(state.country)) {
      params.set('country', state.country);
      if (state.subdivision) {
        params.set('scope', 'subdivision');
        params.set('subdivision', state.subdivision);
      }
    }
    if (state.platform) params.set('platform', state.platform);
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  function updateControls() {
    const country = state.country;
    const directoryAll = isDirectoryAll();
    const overseasActive = !directoryAll && !quickRegions.has(country);
    const activeRegionBtn = directoryAll ? 'all' : overseasActive ? 'overseas' : mapCountry(country);
    for (const button of root.querySelectorAll('[data-group-region]')) button.setAttribute('aria-pressed',
      String(button.dataset.groupRegion === activeRegionBtn));
    for (const button of root.querySelectorAll('[data-group-platform]')) button.setAttribute('aria-pressed', String(button.dataset.groupPlatform === state.platform));
    get('[data-group-country-wrap]').hidden = !overseasActive;
    if (allFiltersWrap) allFiltersWrap.hidden = !directoryAll;
    if (regionGroupSelect) regionGroupSelect.value = filters.regionGroup;
    if (sizeTierSelect) sizeTierSelect.value = filters.sizeTier;
    if (resetFiltersBtn) {
      resetFiltersBtn.hidden = !(filters.regionGroup || filters.sizeTier || filters.tag || state.platform || state.q.trim());
    }
    const href = applyHrefForState();
    for (const link of registerLinks) link.href = href;
  }

  function setGroupsLoading(loading) {
    if (resultsSection) {
      if (loading) resultsSection.dataset.loading = 'true';
      else delete resultsSection.dataset.loading;
    }
    if (loading) products.setAttribute('aria-busy', 'true');
    else products.removeAttribute('aria-busy');
    if (groupSkeleton) groupSkeleton.hidden = !loading;
  }

  function setEventsLoading(loading) {
    if (activitiesSection) {
      if (loading) activitiesSection.dataset.loading = 'true';
      else delete activitiesSection.dataset.loading;
    }
    if (loading) activities.setAttribute('aria-busy', 'true');
    else activities.removeAttribute('aria-busy');
    if (eventsSkeleton) eventsSkeleton.hidden = !loading;
  }

  function cards(data, append = false) {
    setGroupsLoading(false);
    const nodes = data.items.map(group => communityGroupCard(group, {locale, onReport: showReport}));
    if (append) products.append(...nodes);
    else products.replaceChildren(...nodes);
    status.textContent = data.total ? (state.q && !state.subdivision ? c.searchResults + ' · ' : '') + countLabel(data.total) : c.noGroups;
    status.dataset.state = data.total ? 'ready' : 'empty';
    if (emptyCta) emptyCta.hidden = Boolean(data.total);
    nextOffset = data.nextOffset;
    more.hidden = nextOffset === null;
    more.textContent = c.next;
  }

  const apiBase = root.dataset.activityApi || location.origin;
  async function locationCatalog(country, signal, q = '') {
    if (country && !q && subdivisionCatalogs.has(country)) return {subdivisions: subdivisionCatalogs.get(country)};
    const url = new URL('/api/community-activities/locations', apiBase);
    if (country) url.searchParams.set('country', country);
    if (q) url.searchParams.set('q', q);
    const response = await fetch(url, {signal, credentials: 'omit'});
    if (!response.ok) return {};
    const data = await response.json();
    if (country && !q && Array.isArray(data.subdivisions)) subdivisionCatalogs.set(country, data.subdivisions);
    return data;
  }
  let catalogCountries;
  async function refresh(append = false) {
    if (!append) {
      listController?.abort();
      listController = new AbortController();
      updateControls();
      products.replaceChildren();
      if (emptyCta) emptyCta.hidden = true;
      more.hidden = true;
      status.textContent = c.loading;
      status.dataset.state = 'loading';
      setGroupsLoading(true);
      void loadEvents();
    }
    const controller = listController;
    const {country, subdivision, platform, q} = state;
    const directoryAll = isDirectoryAll();
    const mapRegion = mapCountry(country);
    const online = country === 'online';
    const params = directoryAll
      ? {
          platform,
          q: q.trim(),
          regionGroup: filters.regionGroup,
          sizeTier: filters.sizeTier,
          tag: filters.tag,
          locale,
          offset: append ? nextOffset : 0,
        }
      : {
          country: online ? '' : country,
          subdivisionCode: subdivision,
          platform,
          q: q.trim(),
          chinaMap: mapRegion === 'CN' ? '1' : '',
          scope: online ? 'online' : '',
          locale,
          offset: append ? nextOffset : 0,
        };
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
        request(groupsApi, '/facets', {country: online || directoryAll ? '' : mapRegion, platform, locale}, controller.signal).catch(() => null),
        !directoryAll && vectorCountries.includes(mapRegion) ? loadMap(mapRegion).catch(() => null) : null,
      ]);
      if (controller.signal.aborted) return;
      const result = groupResult.value || {matchedSubdivisions: []};
      const facets = facetResult || emptyFacets;
      const catalog = subdivisionCatalogs.get(mapRegion);
      drawTerritories(map, facets, result, catalog);
      function fillCountries(codes) {
        const countsByCountry = new Map((facets.countries || []).map(row => [row.country, row.groupCount]));
        const all = [...new Set([overseas, country, ...facets.countries.map(row => row.country), ...codes])]
          .filter(code => isGroupCountry(code) && !quickRegions.has(code));
        const featured = all.filter(code => (countsByCountry.get(code) || 0) > 0)
          .sort((a, b) => (countsByCountry.get(b) || 0) - (countsByCountry.get(a) || 0) || regionName(a).localeCompare(regionName(b), locale));
        const others = all.filter(code => !(countsByCountry.get(code) || 0))
          .sort((a, b) => regionName(a).localeCompare(regionName(b), locale));
        countryPicker.replaceChildren();
        const makeOpt = code => {
          const cnt = countsByCountry.get(code) || 0;
          const label = cnt > 0 ? `${regionName(code)} (${cnt})` : regionName(code);
          return new Option(label, code, false, code === country);
        };
        if (featured.length) {
          const grp = document.createElement('optgroup');
          grp.label = c.overseasFeatured;
          grp.append(...featured.map(makeOpt));
          countryPicker.append(grp);
        }
        if (others.length) {
          if (featured.length) {
            const grp = document.createElement('optgroup');
            grp.label = c.overseasOthers;
            grp.append(...others.map(makeOpt));
            countryPicker.append(grp);
          } else {
            countryPicker.append(...others.map(makeOpt));
          }
        }
      }
      fillCountries(catalogCountries || []);
      if (!online && !directoryAll && !map && catalog === undefined) {
        void locationCatalog(mapRegion, controller.signal).catch(() => ({})).then(data => {
          if (!controller.signal.aborted) drawTerritories(null, facets, result, data.subdivisions || []);
        });
      }
      if (!online && !directoryAll && !map && !catalogCountries) void locationCatalog('', controller.signal).then(data => {
        if (controller.signal.aborted || !data.countries) return;
        catalogCountries = data.countries.map(item => item.code);
        fillCountries(catalogCountries);
      }).catch(() => {});
      if (!groupResult.value) throw Error('groups_unavailable');
      cards(result);
    } catch {
      if (controller.signal.aborted) return;
      setGroupsLoading(false);
      status.textContent = c.error;
      status.dataset.state = 'error';
      more.textContent = c.retry;
      more.hidden = false;
    } finally {
      if (!controller.signal.aborted) {
        setGroupsLoading(false);
        more.disabled = false;
      }
    }
  }
  const regionIndex = new Map();
  for (const region of mapRegionNames) {
    for (const name of regionNames(region)) {
      const key = foldName(name);
      if (key.length < 2) continue;
      if (!regionIndex.has(key)) regionIndex.set(key, new Set());
      regionIndex.get(key).add(region.code);
    }
  }
  const cityQueue = [];
  let activeCityLookups = 0;
  function drainCityQueue() {
    while (activeCityLookups < 4 && cityQueue.length) {
      const {task, resolve, reject} = cityQueue.shift();
      activeCityLookups++;
      void Promise.resolve().then(task).then(resolve, reject).finally(() => {
        activeCityLookups--;
        drainCityQueue();
      });
    }
  }
  function queueCityLookup(task) {
    return new Promise((resolve,reject) => {
      cityQueue.push({task, resolve, reject});
      drainCityQueue();
    });
  }
  const lookupCity = (country, city) => {
    const name = foldName(city);
    const key = country + ':' + name;
    const builtIn = citySubdivisions.get(country + ':' + name.replace(/市$/u, ''));
    if (builtIn) return builtIn;
    if (!cityLookups.has(key)) {
      cityLookups.set(key, queueCityLookup(() => locationCatalog(country, AbortSignal.timeout(12000), city)).then(data => {
        const codes = new Set();
        for (const row of data.cities || []) {
          if (row.country && row.country !== country) continue;
          const names = [row.name, row.native, ...Object.values(row.translations || {}), ...(row.aliases || [])];
          if (!names.some(candidate => foldName(candidate) === name)) continue;
          const code = groupSubdivisionCode(country, row.subdivisionCode);
          if (code) codes.add(code);
        }
        return codes.size === 1 ? [...codes][0] : '';
      }).catch(() => { cityLookups.delete(key); return ''; }));
    }
    return cityLookups.get(key);
  };
  async function communityEvent(item, country) {
    let code = groupSubdivisionCode(country, item.subdivisionCode);
    if (!code && !chinaTerritories.includes(country)) {
      const city = item.city?.trim();
      if (city) code = await lookupCity(country, city);
      if (!code && city && regionIndex.has(foldName(city))) {
        code = subdivisionMatch(regionIndex, city, country);
      }
      if (!code) {
        for (const field of [item.subdivision, item.venue, item.title]) {
          code = subdivisionMatch(regionIndex, field, country);
          if (code) break;
        }
      }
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
      const {from, to} = eventWindow();
      const data = await getActivities(apiBase, {source: 'official', from, to, locale});
      const entries = [];
      for (const item of data.items || []) {
        if (isCancelled(item) || (item.mode && !isOfflineEvent(item))) continue;
        const place = locateOfficial(regionIndex, item.location);
        if (place) entries.push({item, country: place.country, code: place.code});
      }
      // Today's opening hours may be over even while the exhibition itself continues.
      return mergeOfficialMultiDayEvents(entries).filter(({item}) => isLiveEvent(item));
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
    moreEvents.hidden = true;
    moreEvents.onclick = null;
    moreEvents.setAttribute('aria-expanded', 'false');
    moreEvents.textContent = c.moreEvents;
    get('[data-group-activities]').hidden = country === 'online' || isDirectoryAll();
    if (country === 'online' || isDirectoryAll()) {
      setEventsLoading(false);
      return;
    }
    eventsStatus.textContent = c.loading;
    eventsStatus.dataset.state = 'loading';
    setEventsLoading(true);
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
        const code = mapSubdivision(entry.country, entry.code) || entry.country;
        eventCounts.set(code, (eventCounts.get(code) || 0) + 1);
      }
      refreshEventDecorations();
      const list = [...knownEvents.values()]
        .filter(entry => filterCountries.includes(entry.country) && (!subdivision || entry.code === subdivision))
        .sort((a, b) => startsAt(a.item).localeCompare(startsAt(b.item)));
      const partial = responses.some(response => response.status === 'rejected');
      setEventsLoading(false);
      eventsStatus.textContent = partial ? c.eventsPartial : list.length ? '' : c.noEvents;
      eventsStatus.dataset.state = partial ? 'warning' : list.length ? 'ready' : 'empty';
      if (partial) {
        const retry = groupButton(c.retry);
        retry.onclick = () => { eventsKey = null; void loadEvents(); };
        eventsStatus.append(' ', retry);
      }
      const options = {locale, copy: activityCopy(locale), base: apiBase, placement: 'map', compact: true};
      const visibleCount = 8;
      activities.replaceChildren(...list.slice(0, visibleCount).map(({item}) => activityCard(item, options)));
      moreEvents.hidden = list.length <= visibleCount;
      if (!moreEvents.hidden) moreEvents.onclick = () => {
        const expand = moreEvents.getAttribute('aria-expanded') === 'false';
        if (expand) activities.append(...list.slice(visibleCount).map(({item}) => activityCard(item, options)));
        else for (const card of [...activities.children].slice(visibleCount)) card.remove();
        moreEvents.setAttribute('aria-expanded', String(expand));
        moreEvents.textContent = expand ? c.fewerEvents : c.moreEvents;
        stopObserving?.();
        stopObserving = observeActivities(activities, apiBase, 'map');
      };
      stopObserving = observeActivities(activities, apiBase, 'map');
    } catch {
      if (!controller.signal.aborted) {
        setEventsLoading(false);
        eventsKey = null;
        eventsStatus.textContent = c.error;
        eventsStatus.dataset.state = 'error';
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
        method: 'POST', credentials: 'include', headers: {'content-type': 'application/json'},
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
  for (const button of root.querySelectorAll('[data-group-region]')) button.onclick = () => {
    const target = button.dataset.groupRegion;
    if (target === 'all') {
      select('all', '', true);
      return;
    }
    select(target === 'overseas' ? overseas : target);
  };
  for (const button of root.querySelectorAll('[data-group-platform]')) button.onclick = () => {
    state.platform = button.dataset.groupPlatform;
    writeUrl();
    void refresh();
  };
  if (regionGroupSelect) {
    regionGroupSelect.onchange = () => {
      filters = {...filters, regionGroup: regionGroupSelect.value};
      writeUrl();
      void refresh();
    };
  }
  if (sizeTierSelect) {
    sizeTierSelect.onchange = () => {
      filters = {...filters, sizeTier: sizeTierSelect.value};
      writeUrl();
      void refresh();
    };
  }
  if (resetFiltersBtn) {
    resetFiltersBtn.onclick = () => {
      filters = {regionGroup: '', sizeTier: '', tag: ''};
      state = {...state, platform: '', q: ''};
      search.value = '';
      writeUrl();
      void refresh();
    };
  }
  countryPicker.onchange = () => select(countryPicker.value);
  clear.onclick = () => {
    if (mapCanvas && !selectedCode()) {
      finishDrag();
      animateViewTo(fullView());
    }
    select(mapCountry(state.country), '', true);
  };
  zoomToggle.onclick = () => {
    zoomLocked = !zoomLocked;
    zoomToggle.setAttribute('aria-pressed', String(!zoomLocked));
    zoomToggle.textContent = zoomLocked ? c.unlock : c.lock;
  };
  reset.onclick = () => {
    if (!mapCanvas) return;
    finishDrag();
    animateViewTo(fullView());
  };
  more.onclick = () => void refresh(nextOffset !== null && more.textContent !== c.retry);
  search.value = state.q;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      updateLocation({...state, country: mapCountry(state.country), q: search.value, subdivision: ''});
      writeUrl();
      void refresh();
    }, 220);
  });
  function restoreLocation() {
    const params = new URL(location.href).searchParams;
    const restored = readGroupsLocation(params);
    filters = readGroupsExtraFilters(params, restored.country);
    if (restored.country === 'online' && allFiltersWrap) {
      updateLocation({...restored, country: 'all', subdivision: ''});
      filters = {...filters, regionGroup: filters.regionGroup || 'cross_region'};
    } else {
      updateLocation(restored);
    }
    search.value = state.q;
    const next = readNearbyMode(params);
    const alreadyStarted = groupsStarted;
    mode(next, false);
    if (next === 'groups' && alreadyStarted) void refresh();
  }

  window.addEventListener('popstate', restoreLocation);
  window.addEventListener('pointermove', moveDrag, true);
  window.addEventListener('pointerup', endDrag, true);
  window.addEventListener('pointercancel', endDrag, true);
  window.addEventListener('pagehide', stopMapInteraction);
  document.addEventListener('astro:before-swap', () => {
    discardMap();
    clearTimeout(searchTimer);
    listController?.abort();
    eventsController?.abort();
    stopObserving?.();
    window.removeEventListener('popstate', restoreLocation);
    window.removeEventListener('pointermove', moveDrag, true);
    window.removeEventListener('pointerup', endDrag, true);
    window.removeEventListener('pointercancel', endDrag, true);
    window.removeEventListener('pagehide', stopMapInteraction);
  }, {once: true});

  mode(readNearbyMode(initial), false);
}

const root = typeof document === 'undefined' ? null : document.querySelector('[data-nearby]');
if (root?.querySelector('[data-groups-workspace]')) initNearbyGroupsMode(root);
