import { communityGroupsCopy } from '../lib/communityGroupsCopy.mjs';
import { communityGroupsApi } from '../lib/communityGroups/client.mjs';
import { nearbyCopy } from '../lib/nearbyCopy.mjs';
import { communityGroupCard, groupButton, groupElement } from '../lib/communityGroupCard.js';
import { isGroupCountry, isGroupSubdivision, groupSubdivisionCode, GROUP_PLATFORMS } from '../lib/communityGroupsSchema.mjs';
import { convertChineseValue } from '../lib/traditionalChinese.mjs';
import { addDays } from '../lib/activityCenterState.mjs';
import { activityCopy } from '../lib/activityCopy.mjs';
import { activityCard, getActivities, observeActivities } from '../lib/activityClient.js';

const mapData = new Map();
const vectorCountries = ['CN', 'JP'];
const quickRegions = new Set([...vectorCountries, 'TW', 'HK', 'MO', 'online']);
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
  const country = rawCountry === 'online' || isGroupCountry(rawCountry) ? rawCountry
    : isGroupSubdivision(rawSubdivision) ? rawSubdivision.slice(0, 2) : 'CN';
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
  const regionNames = new Intl.DisplayNames([locale], {type: 'region'});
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
  function localName(region) {
    if (!region) return '';
    if (locale === 'en') return region.en || region.native;
    if (region.code.startsWith('CN-') || locale.startsWith('zh')) return convertChineseValue(region.native, locale);
    return region.native;
  }
  function select(country, subdivision = '', keepQuery = false) {
    if (country !== state.country) {zoom = 1; focusPoint = null; geometry = null;}
    state = {...state, country, subdivision, q: keepQuery ? state.q : ''};
    if (!quickRegions.has(country)) overseas = country;
    search.value = state.q;
    clearTimeout(searchTimer);
    writeUrl();
    void refresh();
  }

  function setHint(label, count) {
    hint.textContent = label ? label + ' · ' + countLabel(count) : '';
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

  function bindSubdivision(node, code, label, count, hits) {
    node.dataset.subdivision = code;
    node.dataset.level = String(groupCountLevel(count));
    node.setAttribute('aria-pressed', String(code === state.subdivision));
    node.setAttribute('aria-label', label + ' · ' + countLabel(count));
    node.toggleAttribute('data-match', hits.has(code));
    node.onpointerenter = node.onfocus = () => setHint(label, count);
    node.onpointerleave = node.onblur = () => {
      const selected = subdivisionButtons.get(state.subdivision);
      setHint(selected?.label, selected?.count);
    };
    activate(node, () => {
      if (!code.startsWith(state.country + '-')) return;
      select(state.country, state.subdivision === code ? '' : code, Boolean(state.q));
    });
    subdivisionButtons.set(code, {node, label, count});
  }

  function drawMap(data, areas, hits) {
    const canvas = svg('svg', {viewBox: `0 0 ${data.width} ${data.height}`, role: 'group', 'aria-label': regionNames.of(state.country)});
    canvas.classList.add('nearby-groups-vector');
    if (data.context) canvas.append(svg('path', {d: data.context, 'data-map-context': '', 'aria-hidden': 'true'}));
    for (const region of data.regions) {
      const count = areas.get(region.code)?.groupCount || 0;
      const area = svg('g', {tabindex: 0, role: 'button'});
      const label = localName(region);
      bindSubdivision(area, region.code, label, count, hits);
      area.append(svg('path', {d: region.path}));
      if (count) {
        const [x, y] = region.point;
        const badge = svg('g', {transform: `translate(${x} ${y})`, 'aria-hidden': 'true', 'data-map-badge': ''});
        const labelText = svg('text', {'text-anchor': 'middle', y: 3.5});
        labelText.textContent = count > 99 ? '99+' : String(count);
        badge.append(svg('circle', {r: count > 99 ? 11 : 9}), labelText);
        area.append(badge);
      }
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
    clear.hidden = !state.subdivision;
    const hits = new Set(results.matchedSubdivisions);
    const hitCodes = [...hits].filter(code => isGroupSubdivision(code));
    matching.hidden = !hitCodes.length;
    matching.replaceChildren(...hitCodes.map(code => {
      const local = code.startsWith(state.country + '-') ? map?.regions.find(row => row.code === code) : null;
      const button = groupButton(localName(local) || code);
      button.addEventListener('click', () => select(code.slice(0, 2), code, true));
      return button;
    }));
    const areas = new Map(facets.subdivisions.map(row => [row.subdivisionCode, row]));
    if (hasMap) drawMap(map, areas, hits);
    else if (regions) {
      for (const region of catalog) {
        const code = groupSubdivisionCode(state.country, region.code);
        if (code && !areas.has(code)) areas.set(code, {subdivisionCode: code, groupCount: 0, subdivision: region.translations?.[locale] || region.native || region.name});
      }
      const tiles = groupElement('div', null, 'nearby-group-tiles');
      for (const row of areas.values()) {
        const label = row.subdivision || row.subdivisionCode;
        const button = groupButton(label + ' · ' + row.groupCount);
        bindSubdivision(button, row.subdivisionCode, label, row.groupCount, hits);
        tiles.append(button);
      }
      territories.replaceChildren(areas.size ? tiles : groupElement('p', c.noRegions));
    } else territories.replaceChildren(groupElement('p', countLabel(facets.onlineGroupCount)));
    const selected = subdivisionButtons.get(state.subdivision);
    setHint(selected?.label, selected?.count);
    if (focused) subdivisionButtons.get(focused)?.node.focus({preventScroll: true});
  }

  function updateControls() {
    const country = state.country;
    const overseasActive = !quickRegions.has(country);
    for (const button of root.querySelectorAll('[data-group-region]')) button.setAttribute('aria-pressed',
      String(button.dataset.groupRegion === (overseasActive ? 'overseas' : country)));
    for (const button of root.querySelectorAll('[data-group-platform]')) button.setAttribute('aria-pressed', String(button.dataset.groupPlatform === state.platform));
    get('[data-group-country-wrap]').hidden = vectorCountries.includes(country) || country === 'online';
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
  async function locationCatalog(country, signal) {
    const url = new URL('/api/community-activities/locations', apiBase);
    if (country) url.searchParams.set('country', country);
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
    const online = country === 'online';
    const params = {country: online ? '' : country, subdivisionCode: subdivision, platform, q: q.trim(),
      scope: online ? 'online' : '', locale, offset: append ? nextOffset : 0};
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
        request(groupsApi, '/facets', {country: online ? '' : country, platform, locale}, controller.signal).catch(() => null),
        vectorCountries.includes(country) ? loadMap(country).catch(() => null) : null,
      ]);
      if (controller.signal.aborted) return;
      const result = groupResult.value || {matchedSubdivisions: []};
      const facets = facetResult || emptyFacets;
      drawTerritories(map, facets, result);
      function fillCountries(codes) {
        const all = [...new Set(['TW', 'HK', 'MO', overseas, country, ...facets.countries.map(row => row.country), ...codes])]
          .filter(code => isGroupCountry(code) && !vectorCountries.includes(code));
        all.sort((a, b) => regionNames.of(a).localeCompare(regionNames.of(b), locale));
        countryPicker.replaceChildren(...all.map(code => new Option(regionNames.of(code), code, false, code === country)));
      }
      fillCountries(catalogCountries || []);
      if (!online && !map) void locationCatalog(country, controller.signal).then(data => {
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
    const params = {source: 'community', country, subdivisionCode: subdivision};
    link.href = `/${locale}/community/activities/?` + new URLSearchParams({...params, view: 'agenda', range: 'next'});
    eventsStatus.textContent = c.loading;
    const today = new Intl.DateTimeFormat('en-CA', {year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
    try {
      const data = await getActivities(apiBase, {...params, from: today, to: addDays(today, 90), locale},
        {signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])});
      if (controller.signal.aborted) return;
      const list = data.items.filter(item => ['offline', 'hybrid'].includes(item.mode) && item.country === country
        && (!subdivision || groupSubdivisionCode(country, item.subdivisionCode) === subdivision)).slice(0, 4);
      eventsStatus.textContent = list.length ? '' : c.noEvents;
      activities.replaceChildren(...list.map(item => activityCard(item, {locale, copy: activityCopy(locale), base: apiBase, placement: 'map', compact: true})));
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
  clear.onclick = () => select(state.country, '', true);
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
      state = {...state, q: search.value, subdivision: ''};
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
