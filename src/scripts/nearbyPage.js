// Client controller for the nearby page. Raw geolocation coordinates stay in
// this module's memory only: they are quantized to a geohash-7 cell before any
// request, DOM update or storage write.
import { formatDistance, quantizeToCell } from '../lib/nearby/privacy.mjs';
import { formatNearbyCopy } from '../lib/nearbyCopy.mjs';
import { getLanguageTag } from '../lib/localeMeta.mjs';
import { confirmDialog } from '../lib/confirmDialog.mjs';

function bootNearbyPage() {
  const root = document.querySelector('[data-nearby]');
  if (!root || root.dataset.nearbyReady === 'true') return;
  root.dataset.nearbyReady = 'true';
  initNearbyPage(root);
}

bootNearbyPage();
document.addEventListener('astro:page-load', bootNearbyPage);

function initNearbyPage(root) {
  const $ = (selector, scope = root) => scope.querySelector(selector);
  const $$ = (selector, scope = root) => [...scope.querySelectorAll(selector)];
  const locale = root.dataset.locale || 'zh';
  const languageTag = getLanguageTag(locale);
  const apiBase = (root.dataset.apiBase || '').replace(/\/$/, '');
  const tiandituKey = root.dataset.tiandituKey || '';
  const googleKey = root.dataset.googleMapsKey || '';
  const amapKey = root.dataset.amapKey || '';
  const copy = (() => {
    try {
      return JSON.parse(root.dataset.copy || '{}');
    } catch {
      return {};
    }
  })();
  const CONSENT_KEY = 'kamitsubaki-nearby-consent-v1';
  const MAP_SOURCE_KEY = 'kamitsubaki.nearby.map-provider';
  const mapSources = { auto: copy.mapAuto, amap: 'AMap', google: 'Google Maps', tianditu: copy.mapTianditu };
  const pageEvents = new window.AbortController();
  let mapInit;
  let listRequest;
  let announceTimer;
  let mapPreference = 'auto';
  try {
    const saved = window.localStorage.getItem(MAP_SOURCE_KEY);
    if (Object.hasOwn(mapSources, saved)) mapPreference = saved;
  } catch { /* storage is optional */ }
  const usersActive = () => !pageEvents.signal.aborted && root.dataset.nearbyMode !== 'groups';

  const elements = {
    radiusButtons: $$('[data-radius]'),
    onlineOnly: $('[data-online-only]'),
    nearest: $('[data-nearest]'),
    recenter: $('[data-recenter]'),
    shareManagerOpen: $('[data-open-share-manager]'),
    globalOnline: $('[data-global-online-count]'),
    scopeOnline: $('[data-scope-online-count]'),
    mapContainer: $('[data-map-container]'),
    mapStatus: $('[data-map-status]'),
    mapRetry: $('[data-map-retry]'),
    mapRetryInline: $('[data-map-retry-inline]'),
    mapAutoInline: $('[data-map-auto-inline]'),
    mapAttribution: $('[data-map-attribution]'),
    mapSource: $('[data-map-source]'),
    mapSourceToggle: $('[data-map-source-toggle]'),
    mapSourceLabel: $('[data-map-source-label]'),
    mapSourceOptions: $('[data-map-source-options]'),
    providerButtons: $$('[data-provider-option]'),
    mapUnavailable: $('[data-map-unavailable]'),
    mapUnavailableTitle: $('[data-map-unavailable-title]'),
    mapUnavailableNote: $('[data-map-unavailable-note]'),
    panel: $('.nearby-side-panel'),
    panelBody: $('[data-panel-body]'),
    panelToggle: $('[data-panel-toggle]'),
    panelToggleLabel: $('[data-panel-toggle-label]'),
    panelToggleMobile: $('[data-panel-toggle-mobile]'),
    panelToggleMobileLabel: $('[data-panel-toggle-mobile-label]'),
    list: $('[data-list]'),
    resultCount: $('[data-result-count]'),
    onlineCount: $('[data-online-count]'),
    nearestResult: $('[data-nearest-result]'),
    statusLoading: $('[data-status-loading]'),
    statusLocation: $('[data-status-location]'),
    statusEmpty: $('[data-status-empty]'),
    statusError: $('[data-status-error]'),
    sync: $('[data-presence-sync]'),
    syncTime: $('[data-sync-time]'),
    devBadge: $('[data-dev-badge]'),
    devNote: $('[data-dev-note]'),
    live: $('[data-live]'),
    consentDialog: $('[data-consent-dialog]'),
    consentAgree: $('[data-consent-agree]'),
    consentDecline: $('[data-consent-decline]'),
    userCard: $('[data-user-card]'),
    userCardBody: $('[data-user-card-body]'),
    shareManager: $('[data-share-manager]'),
    shareCurrentCell: $('[data-share-current-cell]'),
    shareCurrentSource: $('[data-share-current-source]'),
    shareCurrentAccuracy: $('[data-share-current-accuracy]'),
    shareCurrentUpdated: $('[data-share-current-updated]'),
    shareDetails: $('[data-share-details]'),
    shareStatus: $('[data-share-status]'),
    shareUpdate: $('[data-share-update]'),
    shareManual: $('[data-share-manual]'),
    shareStop: $('[data-share-stop]'),
    manualPicker: $('[data-manual-picker]'),
    manualHint: $('[data-manual-hint]'),
    manualConfirm: $('[data-manual-confirm]'),
    manualCancel: $('[data-manual-cancel]'),
  };

  const dateTimeFormatter = new Intl.DateTimeFormat(languageTag, { dateStyle: 'medium', timeStyle: 'short' });
  const timeFormatter = new Intl.DateTimeFormat(languageTag, { timeStyle: 'medium' });
  const compactFormatter = new Intl.DateTimeFormat(languageTag, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  const initialUrl = new URL(window.location.href);
  const requestedRadius = Number(initialUrl.searchParams.get('radius'));
  const state = {
    viewer: null,
    share: null,
    consent: null,
    config: null,
    me: null,
    radius: [100, 500, 1000, 10000].includes(requestedRadius) ? requestedRadius : 1000,
    onlineOnly: initialUrl.searchParams.get('online') === '1',
    items: [],
    total: 0,
    onlineCount: 0,
    globalOnline: null,
    truncated: false,
    selectedId: null,
    highlightCell: null,
    nearest: null,
    focusedOutside: null,
    map: null,
    mapReady: false,
    mapProvider: null,
    mapLoading: false,
    mapUnavailableReason: null,
    manualPicking: false,
    manualPick: null,
    locationRevision: 0,
    locating: false,
    stoppingShare: false,
    lastLocateAttempt: 0,
    lastSync: 0,
    syncTimer: null,
    refreshTimer: null,
    refreshSeq: 0,
    listLoading: false,
    pendingRefresh: false,
    panelExpanded: false,
    loading: false,
    destroyed: false,
    dev: false,
    consentBusy: false,
    nearestBusy: false,
  };

  /* ---------------------------------------------------------------- */
  /* small helpers                                                     */
  /* ---------------------------------------------------------------- */

  function t(key, values) {
    return formatNearbyCopy(copy[key] || key, values);
  }

  function announce(message) {
    if (!elements.live || !message) return;
    elements.live.textContent = '';
    window.clearTimeout(announceTimer);
    announceTimer = window.setTimeout(() => {
      if (elements.live) elements.live.textContent = message;
    }, 30);
  }

  function setHidden(element, hidden) {
    if (!element) return;
    element.hidden = Boolean(hidden);
  }

  function clear(element) {
    if (element) element.replaceChildren();
  }

  function formatUpdated(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    try {
      return dateTimeFormatter.format(date);
    } catch {
      return date.toISOString();
    }
  }

  function formatCompact(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    try {
      return compactFormatter.format(date);
    } catch {
      return date.toISOString();
    }
  }

  function firstCharacter(name) {
    return Array.from(String(name || '').trim())[0] || '·';
  }

  function sourceLabel(source) {
    return source === 'manual' ? t('sourceManual') : t('sourceDevice');
  }

  function avatarNode(user) {
    const wrap = document.createElement('span');
    wrap.className = 'nearby-avatar';
    wrap.dataset.online = String(Boolean(user.online));
    const fallback = document.createElement('span');
    fallback.className = 'nearby-avatar-fallback';
    fallback.textContent = firstCharacter(user.displayName);
    fallback.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center;';
    wrap.style.position = 'relative';
    wrap.appendChild(fallback);
    if (user.avatarUrl) {
      const image = document.createElement('img');
      image.src = user.avatarUrl;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.style.cssText = 'position:relative;z-index:1;';
      image.addEventListener('error', () => image.remove(), { once: true });
      wrap.appendChild(image);
    }
    return wrap;
  }

  function stateBadge(online) {
    const wrap = document.createElement('span');
    wrap.className = 'nearby-user-status';
    const stateLabel = document.createElement('span');
    stateLabel.className = 'nearby-state-label';
    stateLabel.textContent = online ? t('online') : t('offline');
    wrap.appendChild(stateLabel);
    if (!online) {
      const offline = document.createElement('span');
      offline.className = 'nearby-offline-label';
      offline.dataset.offlineLabel = '';
      offline.textContent = t('offline');
      wrap.appendChild(offline);
    }
    return wrap;
  }

  function distanceLabel(item) {
    return formatDistance(Number(item.distanceM) || 0, locale);
  }

  function zoomForRadius(radius) {
    if (radius <= 100) return 16;
    if (radius <= 500) return 14;
    if (radius <= 1000) return 13;
    return 10;
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  /* ---------------------------------------------------------------- */
  /* API                                                               */
  /* ---------------------------------------------------------------- */

  function apiUrl(path) {
    return `${apiBase}/api/nearby${path}`;
  }

  async function request(path, { method = 'GET', body, timeout = 15000, signal } = {}) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (pageEvents.signal.aborted || signal?.aborted) cancel();
    pageEvents.signal.addEventListener('abort', cancel, {once:true});
    signal?.addEventListener('abort', cancel, {once:true});
    const timer = window.setTimeout(cancel, timeout);
    try {
      const response = await fetch(apiUrl(path), {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: {
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const error = new Error(data?.error?.code || `http_${response.status}`);
        error.status = response.status;
        error.code = data?.error?.code || `http_${response.status}`;
        error.data = data;
        throw error;
      }
      return data;
    } finally {
      window.clearTimeout(timer);
      pageEvents.signal.removeEventListener('abort', cancel);
      signal?.removeEventListener('abort', cancel);
    }
  }

  function errorMessage(error) {
    if (!error) return t('errorGeneric');
    if (error.code === 'unauthorized' || error.status === 401) return t('loginRequired');
    if (error.code === 'rate_limited' || error.status === 429) {
      const seconds = error.data?.retryAfterSeconds;
      return seconds ? formatNearbyCopy(t('errorRateLimitedSeconds'), { seconds }) : t('errorRateLimited');
    }
    if (error.code === 'not_configured' || error.status === 503) return t('errorService');
    if (error.name === 'AbortError') return t('errorNetwork');
    return t('errorGeneric');
  }

  /* ---------------------------------------------------------------- */
  /* status regions                                                    */
  /* ---------------------------------------------------------------- */

  function hideStatuses() {
    setHidden(elements.statusLoading, true);
    setHidden(elements.statusLocation, true);
    setHidden(elements.statusEmpty, true);
    setHidden(elements.statusError, true);
  }

  function actionNode(action) {
    const node = action.href ? document.createElement('a') : document.createElement('button');
    if (node instanceof HTMLButtonElement) node.type = 'button';
    node.textContent = action.label;
    if (action.href) node.href = action.href;
    if (action.disabled) {
      node.disabled = true;
      node.setAttribute('aria-disabled', 'true');
    }
    if (action.title) node.title = action.title;
    if (typeof action.onClick === 'function') node.addEventListener('click', action.onClick);
    return node;
  }

  function renderStatus(kind, { title, note, actions = [] } = {}) {
    hideStatuses();
    if (!kind) return;
    const target = {
      loading: elements.statusLoading,
      location: elements.statusLocation,
      empty: elements.statusEmpty,
      error: elements.statusError,
    }[kind];
    if (!target) return;
    target.replaceChildren();
    if (title) {
      const heading = document.createElement('h3');
      heading.textContent = title;
      target.appendChild(heading);
    }
    if (note) {
      const paragraph = document.createElement('p');
      paragraph.textContent = note;
      target.appendChild(paragraph);
    }
    if (actions.length) {
      const row = document.createElement('div');
      row.className = 'nearby-status-actions';
      row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;';
      for (const action of actions) row.appendChild(actionNode(action));
      target.appendChild(row);
    }
    setHidden(target, false);
  }

  function renderLoading(message = t('loadingUsers')) {
    renderStatus('loading', { title: message });
  }

  function renderError(error, { retry = () => void refreshList() } = {}) {
    renderStatus('error', {
      title: t('errorGeneric'),
      note: errorMessage(error),
      actions: [{ label: t('retry'), onClick: retry }],
    });
  }

  function renderLogin() {
    invalidateLocationActions();
    state.refreshSeq += 1;
    state.viewer = null;
    state.me = null;
    state.share = null;
    state.consent = null;
    state.items = [];
    state.focusedOutside = null;
    state.nearest = null;
    closeAllDialogs();
    clear(elements.list);
    updateMarkers();
    setHidden(elements.nearestResult, true);
    clear(elements.nearestResult);
    elements.resultCount.textContent = '';
    elements.onlineCount.textContent = '';
    if (elements.globalOnline) elements.globalOnline.textContent = '—';
    if (elements.scopeOnline) elements.scopeOnline.textContent = '—';
    state.lastSync = 0;
    renderSyncTime();
    setSync('idle');
    setMapStatus('unavailable', t('loginRequired'));
    showMapUnavailable(t('cellNote'), t('cellArea'), { showRetry: false });
    renderStatus('location', {
      title: t('loginRequired'),
      note: `${t('loginNote')} ${t('loginRetryNote')}`.trim(),
      actions: [
        {
          label: t('loginAction'),
          href: `/${locale}/account/?returnTo=${encodeURIComponent(window.location.href)}`,
        },
        { label: t('retry'), onClick: () => void loadPage() },
      ],
    });
  }

  function renderNoLocation() {
    clear(elements.list);
    setSync('idle');
    setHidden(elements.nearestResult, true);
    elements.resultCount.textContent = '';
    elements.onlineCount.textContent = '';
    if (elements.scopeOnline) elements.scopeOnline.textContent = '—';
    const actions = [];
    if (!state.consent?.granted) {
      actions.push({ label: t('consentAgree'), onClick: () => openConsent() });
    } else {
      actions.push({ label: t('locate'), onClick: () => requestLocation() });
      actions.push({ label: t('manualSetup'), onClick: () => startManualPick() });
    }
    renderStatus('location', { title: t('noLocationTitle'), note: t('noLocationNote'), actions });
  }

  function renderLocationError(kind) {
    const messages = {
      denied: t('locationDenied'),
      timeout: t('locationTimeout'),
      unsupported: t('locationUnsupported'),
      unavailable: t('locationUnavailable'),
      insecure: t('locationInsecure'),
      failed: t('locationFailedManual'),
    };
    const actions = [{ label: t('retry'), onClick: () => requestLocation() }];
    actions.push({ label: t('manualSetup'), onClick: () => startManualPick() });
    renderStatus('location', { title: t('noLocationTitle'), note: messages[kind] || t('locationUnavailable'), actions });
  }

  /* ---------------------------------------------------------------- */
  /* panel and dialogs                                                 */
  /* ---------------------------------------------------------------- */

  function setPanelExpanded(expanded) {
    state.panelExpanded = Boolean(expanded);
    const value = String(state.panelExpanded);
    root.dataset.panelExpanded = value;
    if (elements.panel) elements.panel.dataset.expanded = value;
    for (const toggle of [elements.panelToggle, elements.panelToggleMobile]) {
      if (toggle) toggle.setAttribute('aria-expanded', value);
    }
    const label = state.panelExpanded ? t('closePanel') : t('openPanel');
    if (elements.panelToggleLabel) elements.panelToggleLabel.textContent = label;
    if (elements.panelToggleMobileLabel) elements.panelToggleMobileLabel.textContent = label;
  }

  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) {
      try {
        dialog.close();
        return;
      } catch {
        /* fall through */
      }
    }
    dialog.removeAttribute('open');
  }

  function closeAllDialogs() {
    for (const dialog of [elements.consentDialog, elements.userCard, elements.shareManager]) closeDialog(dialog);
  }

  /* ---------------------------------------------------------------- */
  /* list, counts and markers                                          */
  /* ---------------------------------------------------------------- */

  function renderCounts() {
    const countText = state.total > 0 || state.items.length > 0
      ? formatNearbyCopy(t('resultsCount'), { count: state.total })
      : '';
    if (elements.resultCount) {
      elements.resultCount.textContent = state.truncated && countText ? `${countText}+` : countText;
      elements.resultCount.title = state.truncated ? t('truncatedNote') : '';
    }
    if (elements.onlineCount) {
      elements.onlineCount.textContent = formatNearbyCopy(t('onlineCountLabel'), { count: state.onlineCount });
    }
    if (elements.globalOnline && state.globalOnline != null) elements.globalOnline.textContent = String(state.globalOnline);
    if (elements.scopeOnline) elements.scopeOnline.textContent = String(state.onlineCount);
  }

  function renderList() {
    if (!elements.list) return;
    const fragment = document.createDocumentFragment();
    for (const item of state.items) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nearby-user';
      button.dataset.userId = item.id;
      button.dataset.online = String(Boolean(item.online));
      button.dataset.selected = String(item.id === state.selectedId);
      button.setAttribute('aria-selected', item.id === state.selectedId ? 'true' : 'false');
      button.setAttribute('aria-pressed', item.id === state.selectedId ? 'true' : 'false');
      button.setAttribute('aria-label', `${item.displayName} · ${item.online ? t('online') : t('offline')} · ${distanceLabel(item)}`);
      if (state.highlightCell && item.cell === state.highlightCell) button.dataset.clusterHighlight = 'true';

      button.appendChild(avatarNode(item));
      const text = document.createElement('div');
      text.className = 'nearby-user-text';
      const name = document.createElement('span');
      name.className = 'nearby-user-name';
      name.textContent = item.displayName;
      const meta = document.createElement('span');
      meta.className = 'nearby-user-meta';
      const stateLabel = document.createElement('span');
      stateLabel.className = 'nearby-state-label';
      stateLabel.textContent = item.online ? t('online') : t('offline');
      meta.appendChild(stateLabel);
      if (!item.online) {
        const offline = document.createElement('span');
        offline.className = 'nearby-offline-label';
        offline.dataset.offlineLabel = '';
        offline.textContent = t('offline');
        meta.appendChild(offline);
        const lastShared = document.createElement('span');
        lastShared.className = 'nearby-last-shared';
        lastShared.textContent = ` · ${t('lastShared')}`;
        meta.appendChild(lastShared);
      }
      text.append(name, meta);
      const updated = document.createElement('time');
      updated.className = 'nearby-user-time';
      updated.dateTime = item.updatedAt || '';
      updated.title = formatUpdated(item.updatedAt);
      updated.textContent = formatCompact(item.updatedAt);
      text.appendChild(updated);
      button.appendChild(text);

      const distance = document.createElement('span');
      distance.className = 'nearby-user-distance';
      distance.textContent = distanceLabel(item);
      button.appendChild(distance);

      button.addEventListener('click', () => selectItem(item));
      row.appendChild(button);
      fragment.appendChild(row);
    }
    elements.list.replaceChildren(fragment);
  }

  function renderListState() {
    if (!state.share) {
      renderNoLocation();
      return;
    }
    if (!state.items.length) {
      renderStatus('empty', {
        title: state.onlineOnly ? t('emptyFilteredTitle') : t('emptyTitle'),
        note: state.onlineOnly ? t('emptyFilteredNote') : t('emptyNote'),
        actions: state.onlineOnly
          ? [{ label: t('showAll'), onClick: () => setOnlineOnly(false) }]
          : [{ label: t('radius10km'), onClick: () => setRadius(10000) }],
      });
      return;
    }
    hideStatuses();
  }

  function selfCardItem() {
    if (!state.share) return null;
    return {
      id: state.viewer?.id || 'self',
      displayName: state.share.profile?.displayName || state.viewer?.displayName || t('you'),
      avatarUrl: state.share.profile?.avatarUrl || state.viewer?.avatarUrl || null,
      online: Boolean(state.me?.presence?.onlineSession),
      cell: state.share.cell,
      center: state.share.center,
      accuracyM: state.share.accuracyM,
      source: state.share.source,
      updatedAt: state.share.updatedAt,
      distanceM: 0,
      isSelf: true,
    };
  }

  function markerPayload() {
    const points = [];
    const self = selfCardItem();
    if (self) points.push({ ...self, isSelf: true });
    for (const item of state.items) points.push({ ...item, isSelf: false });
    if (state.focusedOutside && !state.items.some((item) => item.id === state.focusedOutside.id)) {
      points.push({ ...state.focusedOutside, isSelf: false });
    }

    const clusters = [];
    const byCell = new Map();
    for (const item of state.items) {
      if (!item.cell) continue;
      if (!byCell.has(item.cell)) byCell.set(item.cell, []);
      byCell.get(item.cell).push(item);
    }
    for (const [cell, members] of byCell) {
      if (members.length < 2) continue;
      clusters.push({
        cell,
        center: members[0].center,
        count: members.length,
        onlineCount: members.filter((member) => member.online).length,
        ids: members.map((member) => member.id),
      });
    }
    return { points, clusters, selectedId: state.selectedId, selfId: 'self' };
  }

  function updateMarkers() {
    if (!state.map || !state.mapReady) return;
    try {
      state.map.renderMarkers(markerPayload());
    } catch {
      /* marker rendering must never block list interactions */
    }
  }

  function clearClusterHighlight() {
    state.highlightCell = null;
    for (const button of $$('[data-cluster-highlight]')) delete button.dataset.clusterHighlight;
  }

  function selectItem(item, { center = true, openCard = true } = {}) {
    if (!item) return;
    state.focusedOutside = null;
    state.selectedId = item.id;
    clearClusterHighlight();
    for (const button of $$('[data-user-id]')) {
      const selected = button.dataset.userId === item.id;
      button.dataset.selected = String(selected);
      button.setAttribute('aria-selected', String(selected));
      button.setAttribute('aria-pressed', String(selected));
    }
    if (state.map && state.mapReady) {
      if (center) {
        const view = state.map.getView?.() || { zoom: 13 };
        state.map.setView({ center: item.center, zoom: Math.max(Number(view.zoom) || 13, 14) });
      }
      state.map.setActiveCell(item.cell || null);
    }
    updateMarkers();
    if (window.matchMedia('(max-width: 959px)').matches) setPanelExpanded(true);
    if (openCard) openUserCard(item);
  }

  function focusItem(item) {
    if (!item) return;
    const outside = !state.items.some((candidate) => candidate.id === item.id);
    selectItem(item, { center: false, openCard: false });
    state.focusedOutside = outside ? item : null;
    updateMarkers();
    if (state.map && state.mapReady) {
      state.map.setView({ center: item.center, zoom: Math.max(Number(state.map.getView?.().zoom) || 13, 14) });
      state.map.setActiveCell(item.cell || null);
    }
    setPanelExpanded(true);
    openUserCard(item);
    const button = $(`[data-user-id="${cssEscape(item.id)}"]`);
    if (button) button.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function cssEscape(value) {
    if (window.CSS?.escape) return window.CSS.escape(String(value));
    return String(value).replace(/["\\]/g, '\\$&');
  }

  /* ---------------------------------------------------------------- */
  /* user card                                                         */
  /* ---------------------------------------------------------------- */

  function renderUserCard(item) {
    const body = elements.userCardBody;
    if (!body) return;
    body.replaceChildren();
    const header = document.createElement('div');
    header.className = 'nearby-card-header';
    header.appendChild(avatarNode(item));
    const heading = document.createElement('h2');
    heading.id = 'nearby-card-title';
    heading.textContent = item.displayName;
    header.appendChild(heading);
    body.appendChild(header);

    const badge = stateBadge(Boolean(item.online));
    body.appendChild(badge);

    const details = document.createElement('dl');
    const rows = [];
    rows.push([t('estimatedDistance'), distanceLabel(item)]);
    if (item.isSelf) {
      rows.push([t('shareCurrent'), t('cellArea')]);
    } else if (!item.online) {
      rows.push([t('lastShared'), formatUpdated(item.updatedAt)]);
    }
    rows.push([t('updated'), formatUpdated(item.updatedAt)]);
    rows.push([t('shareSource'), item.source === 'manual' ? t('sourceManual') : t('sourceDevice')]);
    if (item.source !== 'manual') {
      rows.push([t('accuracyLabel'), item.accuracyM ? `${item.accuracyM} m` : '—']);
    }
    if (item.source !== 'manual' && Number(item.accuracyM) > 100) {
      rows.push([t('cellArea'), t('highAccuracyNote')]);
    }
    for (const [label, value] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      details.append(dt, dd);
    }
    body.appendChild(details);

    const actions = document.createElement('div');
    actions.className = 'nearby-dialog-actions';
    if (item.isSelf) {
      const link = document.createElement('a');
      link.href = `/${locale}/account/`;
      link.textContent = t('viewProfile');
      actions.appendChild(link);
    } else {
      const note = document.createElement('p');
      note.className = 'nearby-note';
      note.textContent = t('noPublicProfile');
      body.appendChild(note);
    }
    body.appendChild(actions);
  }

  function openUserCard(item) {
    renderUserCard(item);
    openDialog(elements.userCard);
  }

  /* ---------------------------------------------------------------- */
  /* nearest user                                                      */
  /* ---------------------------------------------------------------- */

  function renderNearest(data) {
    const container = elements.nearestResult;
    if (!container) return;
    container.replaceChildren();
    if (!data || !data.item) {
      const note = document.createElement('p');
      note.className = 'nearby-note';
      note.textContent = data?.reason === 'no_self_share' ? t('nearestNoLocation') : t('nearestNone');
      note.style.gridColumn = '1 / -1';
      container.appendChild(note);
      setHidden(container, false);
      return;
    }
    const item = data.item;
    container.appendChild(avatarNode(item));
    const text = document.createElement('div');
    text.className = 'nearby-user-text';
    const name = document.createElement('strong');
    name.className = 'nearby-user-name';
    name.textContent = item.displayName;
    const meta = document.createElement('p');
    meta.className = 'nearby-user-meta';
    meta.textContent = `${item.online ? t('online') : t('offline')} · ${distanceLabel(item)} · ${formatCompact(item.updatedAt)}`;
    text.append(name, meta);
    container.appendChild(text);
    const view = document.createElement('button');
    view.type = 'button';
    view.textContent = t('nearestView');
    view.addEventListener('click', () => focusItem(item));
    container.appendChild(view);

    const notes = [];
    if (data.outsideRadius) notes.push(t('nearestOutside'));
    if (!item.online) notes.push(t('nearestOfflineBasis'));
    for (const note of notes) {
      const paragraph = document.createElement('p');
      paragraph.className = 'nearby-note';
      paragraph.style.gridColumn = '1 / -1';
      paragraph.textContent = note;
      container.appendChild(paragraph);
    }
    setHidden(container, false);
  }

  async function queryNearest() {
    if (state.nearestBusy || state.stoppingShare) return;
    if (!state.share) {
      renderNoLocation();
      announce(t('nearestNoLocation'));
      return;
    }
    state.nearestBusy = true;
    const revision = state.locationRevision;
    if (elements.nearest) elements.nearest.disabled = true;
    renderStatus('loading', { title: t('nearestQuerying') });
    try {
      const data = await request(`/nearest?radius=${state.radius}&onlineOnly=${state.onlineOnly ? 1 : 0}`);
      if (revision !== state.locationRevision) return;
      state.nearest = data;
      if (data.globalOnline != null) state.globalOnline = data.globalOnline;
      if (data.onlineCount != null) state.onlineCount = data.onlineCount;
      renderCounts();
      renderNearest(data);
      hideStatuses();
      if (data.item) announce(formatNearbyCopy(t('nearestAnnounce'), { name: data.item.displayName, distance: distanceLabel(data.item) }));
      else announce(t('noNearestAnnounce'));
    } catch (error) {
      if (revision !== state.locationRevision) return;
      if (error.status === 401) {
        renderLogin();
        return;
      }
      renderStatus('error', {
        title: t('nearestError'),
        note: errorMessage(error),
        actions: [{ label: t('retry'), onClick: () => void queryNearest() }],
      });
      announce(t('nearestError'));
    } finally {
      if (revision === state.locationRevision) {
        state.nearestBusy = false;
        if (elements.nearest) elements.nearest.disabled = false;
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* sync status                                                       */
  /* ---------------------------------------------------------------- */

  function setSync(kind) {
    const element = elements.sync;
    if (!element) return;
    if (kind === 'idle') {
      element.dataset.syncState = 'idle';
      element.textContent = '';
      setHidden(element, true);
      return;
    }
    setHidden(element, false);
    element.dataset.syncState = kind;
    const label = {
      ok: t('syncOk'),
      syncing: t('syncSyncing'),
      stale: t('syncStale'),
      error: t('syncError'),
    }[kind] || t('syncStale');
    element.textContent = label;
  }

  function renderSyncTime() {
    if (!elements.syncTime) return;
    if (!state.lastSync) {
      elements.syncTime.textContent = '';
      elements.syncTime.removeAttribute('datetime');
      return;
    }
    const date = new Date(state.lastSync);
    elements.syncTime.dateTime = date.toISOString();
    elements.syncTime.textContent = timeFormatter.format(date);
  }

  function checkSyncAge() {
    if (!usersActive()) return;
    if (!state.lastSync) return;
    if (state.syncTimer) return;
    state.syncTimer = window.setInterval(() => {
      if (state.destroyed) return;
      if (document.hidden) {
        setSync('stale');
        return;
      }
      if (state.lastSync && Date.now() - state.lastSync > 90000) setSync('stale');
    }, 15000);
  }

  /* ---------------------------------------------------------------- */
  /* loading / refreshing                                              */
  /* ---------------------------------------------------------------- */

  function applyMe(me) {
    const nextRegion = String(me?.region?.country || '');
    const regionChanged = mapPreference === 'auto' && state.mapReady && state.mapRegion !== nextRegion;
    state.mapRegion = nextRegion;
    state.me = me;
    state.viewer = me.viewer || null;
    state.share = me.share || null;
    state.consent = me.consent || { granted: false, version: null, updatedAt: null };
    state.config = me.config || {};
    state.globalOnline = me.globalOnline ?? me.config?.globalOnline ?? null;
    state.dev = Boolean(me.development);
    if (elements.devBadge) setHidden(elements.devBadge, !state.dev);
    if (elements.devNote) {
      elements.devNote.textContent = state.dev ? t('devNote') : '';
      setHidden(elements.devNote, !state.dev);
    }
    if (elements.globalOnline) elements.globalOnline.textContent = state.globalOnline == null ? '—' : String(state.globalOnline);
    if (state.dev) announce(t('devMode'));
    if (regionChanged && state.mapReady) void initMap(true);
  }

  async function loadPage() {
    if (!usersActive()) return;
    const revision = state.locationRevision;
    state.loading = true;
    setSync('syncing');
    renderLoading();
    try {
      const me = await request('/me');
      if (revision !== state.locationRevision) return;
      if (!me?.viewer) {
        renderLogin();
        return;
      }
      applyMe(me);
      if (state.share) {
        setPanelExpanded(window.matchMedia('(max-width: 959px)').matches ? false : state.panelExpanded);
        await Promise.all([initMap(), refreshList()]);
      } else {
        renderNoLocation();
        void initMap();
        maybeOpenConsent();
      }
    } catch (error) {
      if (revision !== state.locationRevision) return;
      if (error.status === 401) {
        renderLogin();
        return;
      }
      setSync('error');
      if (error.code === 'not_configured' || error.status === 503) {
        renderStatus('error', {
          title: t('errorService'),
          note: errorMessage(error),
          actions: [{ label: t('retry'), onClick: () => void loadPage() }],
        });
        void initMap();
      } else {
        renderError(error, { retry: () => void loadPage() });
        void initMap();
      }
    } finally {
      state.loading = false;
      checkSyncAge();
    }
  }

  async function refreshList({ quiet = false } = {}) {
    if (!usersActive()) return;
    if (!state.share) {
      renderNoLocation();
      return;
    }
    if (state.listLoading) {
      state.pendingRefresh = true;
      return;
    }
    state.listLoading = true;
    setSync('syncing');
    const sequence = ++state.refreshSeq;
    const controller = listRequest = new AbortController();
    try {
      const data = await request(`/list?radius=${state.radius}&onlineOnly=${state.onlineOnly ? 1 : 0}`, {signal:controller.signal});
      if (controller.signal.aborted || sequence !== state.refreshSeq || !usersActive()) return;
      state.items = Array.isArray(data.items) ? data.items : [];
      if (state.focusedOutside && state.items.some((item) => item.id === state.focusedOutside.id)) state.focusedOutside = null;
      state.total = Number(data.total) || 0;
      state.onlineCount = Number(data.onlineCount) || 0;
      state.globalOnline = data.globalOnline ?? state.globalOnline;
      state.truncated = Boolean(data.truncated);
      renderList();
      renderCounts();
      renderListState();
      updateMarkers();
      state.lastSync = Date.now();
      setSync('ok');
      renderSyncTime();
      // One message: a second announce() replaces the first before it is read.
      announce([
        formatNearbyCopy(t('listAnnounce'), { count: state.total }),
        formatNearbyCopy(t('onlineCountAnnounce'), { count: state.onlineCount }),
      ].join(' · '));
    } catch (error) {
      if (controller.signal.aborted || sequence !== state.refreshSeq || !usersActive()) return;
      if (error.status === 401) {
        renderLogin();
        return;
      }
      setSync('error');
      if (!quiet || !state.items.length) renderError(error, { retry: () => void refreshList() });
    } finally {
      if (listRequest === controller) listRequest = undefined;
      state.listLoading = false;
      if (state.pendingRefresh && state.share) {
        state.pendingRefresh = false;
        void refreshList({ quiet: true });
      }
      scheduleRefresh();
    }
  }

  function scheduleRefresh() {
    if (!usersActive()) return;
    if (state.refreshTimer) {
      window.clearTimeout(state.refreshTimer);
      state.refreshTimer = null;
    }
    if (document.hidden || !state.share || state.destroyed || root.dataset.nearbyMode === 'groups') return;
    state.refreshTimer = window.setTimeout(() => void refreshList({ quiet: true }), 60000);
  }

  /* ---------------------------------------------------------------- */
  /* map                                                               */
  /* ---------------------------------------------------------------- */

  function mapView() {
    if (state.share) return { center: { ...state.share.center }, zoom: zoomForRadius(state.radius) };
    return { center: { lat: 20, lng: 0 }, zoom: 2 };
  }

  function setMapStatus(kind, label) {
    if (!elements.mapStatus) return;
    elements.mapStatus.dataset.state = kind;
    elements.mapStatus.textContent = label;
    if (elements.mapRetry) setHidden(elements.mapRetry, !['error', 'unavailable'].includes(kind));
  }

  function showMapUnavailable(note, title = t('mapUnavailableTitle'), { showRetry = true } = {}) {
    if (elements.mapUnavailable) setHidden(elements.mapUnavailable, false);
    if (elements.mapUnavailableTitle) elements.mapUnavailableTitle.textContent = title;
    if (elements.mapUnavailableNote) elements.mapUnavailableNote.textContent = note || t('mapFallback');
    if (elements.mapRetryInline) setHidden(elements.mapRetryInline, !showRetry);
    if (elements.mapRetry) setHidden(elements.mapRetry, !showRetry);
    if (elements.mapAutoInline) setHidden(elements.mapAutoInline, !showRetry || mapPreference === 'auto');
  }

  function hideMapUnavailable() {
    if (elements.mapUnavailable) setHidden(elements.mapUnavailable, true);
    if (elements.mapRetry) setHidden(elements.mapRetry, true);
  }

  function updateMapSource(map = state.map) {
    state.mapProvider = map?.provider || null;
    state.mapReady = Boolean(map?.ready);
    const current = state.mapProvider || mapPreference;
    const label = mapSources[current];
    if (elements.mapSourceLabel) elements.mapSourceLabel.textContent = label;
    elements.mapSourceToggle?.setAttribute('aria-label', `${t('mapSource')} · ${label}`);
    for (const button of elements.providerButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.providerOption === mapPreference));
      button.toggleAttribute('data-active-provider', button.dataset.providerOption === state.mapProvider);
    }
    if (elements.mapAttribution) {
      elements.mapAttribution.textContent = map?.attribution || '';
      elements.mapAttribution.hidden = !map?.attribution;
    }
  }

  function handleMapError(error) {
    if (!usersActive()) return;
    if (error?.code === 'provider_failed') {
      // A failed manual target keeps the healthy map: hint in the status bar only.
      if (!state.map?.ready) return;
      const message = t('mapSourceFailed', { name: mapSources[error?.provider] || mapSources[mapPreference] });
      setMapStatus('error', message);
      announce(message);
      return;
    }
    const message = mapPreference === 'auto'
      ? t(error?.code === 'not_configured' ? 'mapNoKey' : 'mapFallback')
      : t('mapSourceFailed', { name: mapSources[mapPreference] });
    setMapStatus(error?.code === 'not_configured' ? 'unavailable' : 'error', message);
    if (!state.map?.ready) showMapUnavailable(message);
    announce(message);
  }

  async function initMap(force = false) {
    if (!usersActive() || !elements.mapContainer || state.mapLoading) return;
    if (state.mapReady && !force) {
      // Signing out covers the map with a notice; clear it for the next session.
      setMapStatus('ready', t('mapReady'));
      hideMapUnavailable();
      return;
    }
    const country = String(state.me?.region?.country || '').toUpperCase();
    const order = country === 'CN' ? ['amap', 'google', 'tianditu'] : ['google', 'amap', 'tianditu'];
    const keys = { amap: amapKey, google: googleKey, tianditu: tiandituKey };
    const providers = order.filter(id => keys[id]).map(id => ({id, key: keys[id]}));
    state.mapLoading = true;
    for (const button of elements.providerButtons) button.disabled = true;
    setMapStatus('loading', t('mapLoading'));
    hideMapUnavailable();
    const init = mapInit = new AbortController();
    try {
      if (state.map) {
        const switched = await state.map.switchProvider(mapPreference, {order});
        if (init.signal.aborted || !usersActive()) return;
        if (!switched && mapPreference !== 'auto' && state.map.provider) {
          mapPreference = state.map.provider;
          try { window.localStorage.setItem(MAP_SOURCE_KEY, mapPreference); } catch { /* optional */ }
        }
        updateMapSource();
        if (!switched) return;
      } else {
        const { createMapController } = await import('../lib/nearby/map/index.mjs');
        if (init.signal.aborted) return;
        const map = await createMapController({
          container: elements.mapContainer,
          theme: currentTheme(),
          view: mapView(),
          providers,
          provider: mapPreference,
          signal: init.signal,
          timeoutMs: 8000,
          language: locale,
          labels: {
            offline: t('offline'),
            online: t('online'),
            self: t('self'),
            cluster: count => formatNearbyCopy(copy.clusterLabel, {count}),
          },
          onProviderChange: ({id, reason}) => {
            if (!state.map || !usersActive()) return;
            updateMapSource();
            if (!id) return;
            hideMapUnavailable();
            const message = reason === 'manual' ? t('mapReady') : t('mapProviderSwitched');
            setMapStatus('ready', message);
            announce(message);
          },
          onMapError: handleMapError,
        });
        if (init.signal.aborted || !usersActive()) { map.destroy(); return; }
        state.map = map;
        updateMapSource(map);
        if (state.manualPicking) map.setManualPickMode(true, onManualPick);
      }
      setMapStatus('ready', t('mapReady'));
      updateMarkers();
    } catch (error) {
      if (!init.signal.aborted) {
        updateMapSource();
        handleMapError(error);
      }
    } finally {
      if (mapInit === init) {
        state.mapLoading = false;
        for (const button of elements.providerButtons) button.disabled = false;
      }
    }
  }

  function retryMap() {
    void initMap(true);
  }

  function showSourceOptions(open) {
    if (!elements.mapSourceOptions) return;
    elements.mapSourceOptions.hidden = !open;
    elements.mapSourceToggle.setAttribute('aria-expanded', String(open));
  }

  function onManualPick({ lat, lng }) {
    if (!state.manualPicking) return;
    const quantized = quantizeToCell({ latitude: lat, longitude: lng });
    state.manualPick = quantized;
    if (elements.manualHint) {
      elements.manualHint.textContent = `${t('manualMarked')} · ${t('cellArea')}`;
    }
    if (elements.manualConfirm) setHidden(elements.manualConfirm, false);
    if (window.matchMedia('(max-width: 959px)').matches) setPanelExpanded(true);
    if (elements.manualConfirm) elements.manualConfirm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (state.map && state.mapReady) state.map.setActiveCell(quantized.cell);
    announce(t('manualMarked'));
  }

  /* ---------------------------------------------------------------- */
  /* share / consent / location                                        */
  /* ---------------------------------------------------------------- */

  function saveConsentDecision(value) {
    try {
      window.localStorage.setItem(CONSENT_KEY, value);
    } catch {
      /* localStorage is optional */
    }
  }

  function consentDecision() {
    try {
      return window.localStorage.getItem(CONSENT_KEY);
    } catch {
      return null;
    }
  }

  function maybeOpenConsent() {
    if (state.consent?.granted) return;
    if (consentDecision() === 'declined' || consentDecision() === 'dismissed') return;
    if (state.consent?.updatedAt) return;
    window.setTimeout(() => {
      if (!state.destroyed && state.viewer && !state.share) openConsent();
    }, 260);
  }

  function openConsent() {
    if (!elements.consentDialog || root.dataset.nearbyMode === 'groups') return;
    openDialog(elements.consentDialog);
  }

  function setConsentBusy(busy) {
    state.consentBusy = Boolean(busy);
    for (const button of [elements.consentAgree, elements.consentDecline]) {
      if (button) button.disabled = state.consentBusy;
    }
  }

  function invalidateLocationActions() {
    state.locationRevision += 1;
    state.locating = false;
    state.stoppingShare = false;
    state.lastLocateAttempt = 0;
    state.nearestBusy = false;
    if (elements.nearest) elements.nearest.disabled = false;
    setConsentBusy(false);
    if (state.manualPicking) cancelManualPick();
  }

  function showConsentError(message) {
    if (!elements.consentDialog) return;
    let region = $('[data-consent-error]', elements.consentDialog);
    if (!region) {
      region = document.createElement('p');
      region.className = 'nearby-note';
      region.dataset.consentError = '';
      region.setAttribute('role', 'alert');
      const actions = $('.nearby-dialog-actions', elements.consentDialog);
      if (actions) actions.before(region);
      else elements.consentDialog.appendChild(region);
    }
    region.textContent = message;
  }

  async function agreeConsent() {
    if (!state.viewer || state.consentBusy || state.stoppingShare) return;
    const revision = state.locationRevision;
    setConsentBusy(true);
    const version = state.config?.consentVersion || 'v1';
    try {
      const result = await request('/consent', { method: 'POST', body: { granted: true, consentVersion: version } });
      if (revision !== state.locationRevision) return;
      state.consent = result.consent || { granted: true, version, updatedAt: new Date().toISOString() };
      saveConsentDecision('granted');
      closeDialog(elements.consentDialog);
      requestLocation();
    } catch (error) {
      if (revision === state.locationRevision) showConsentError(errorMessage(error) || t('consentFailed'));
    } finally {
      if (revision === state.locationRevision) setConsentBusy(false);
    }
  }

  async function declineConsent() {
    if (!state.viewer || state.consentBusy || state.stoppingShare) return;
    const revision = state.locationRevision;
    setConsentBusy(true);
    try {
      const version = state.config?.consentVersion || 'v1';
      const result = await request('/consent', { method: 'POST', body: { granted: false, consentVersion: version } }).catch(() => null);
      if (revision !== state.locationRevision) return;
      if (result?.consent) state.consent = result.consent;
      saveConsentDecision('declined');
      closeDialog(elements.consentDialog);
      renderNoLocation();
      announce(t('consentDecline'));
    } finally {
      if (revision === state.locationRevision) setConsentBusy(false);
    }
  }

  function requestLocation() {
    if (!state.viewer || state.locating || state.stoppingShare) return;
    if (!state.consent?.granted) {
      openConsent();
      return;
    }
    if (!('geolocation' in navigator)) {
      renderLocationError('unsupported');
      return;
    }
    if (!window.isSecureContext) {
      renderLocationError('insecure');
      return;
    }
    const now = Date.now();
    if (now - state.lastLocateAttempt < 8000) return;
    state.lastLocateAttempt = now;
    state.locating = true;
    const revision = state.locationRevision;
    renderStatus('loading', { title: t('locating'), note: t('consentPermissionNote') });
    const timeout = 12000;
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (revision !== state.locationRevision) return;
          const latitude = position?.coords?.latitude;
          const longitude = position?.coords?.longitude;
          const accuracy = position?.coords?.accuracy;
          // The precise values are used only for this call and are not stored.
          let quantized;
          try {
            quantized = quantizeToCell({ latitude, longitude });
          } catch {
            state.locating = false;
            state.lastLocateAttempt = 0;
            renderLocationError('failed');
            return;
          }
          void saveShare({ cell: quantized.cell, accuracyM: accuracy, source: 'device' });
        },
        (error) => {
          if (revision !== state.locationRevision) return;
          state.locating = false;
          // The interval limits repeated updates; the retry button must work after a failure.
          state.lastLocateAttempt = 0;
          const kind = error?.code === 1 ? 'denied' : error?.code === 3 ? 'timeout' : 'unavailable';
          renderLocationError(kind);
          announce(kind === 'denied' ? t('locationDenied') : t('locationUnavailable'));
        },
        { enableHighAccuracy: false, timeout, maximumAge: 300000 },
      );
    } catch {
      state.locating = false;
      state.lastLocateAttempt = 0;
      renderLocationError('failed');
    }
  }

  async function saveShare({ cell, accuracyM = 0, source = 'device' }) {
    if (!state.viewer || !state.consent?.granted || state.stoppingShare) return;
    const revision = state.locationRevision;
    try {
      const result = await request('/share', {
        method: 'PUT',
        body: {
          cell,
          accuracyM,
          source,
          consentVersion: state.config?.consentVersion || 'v1',
        },
      });
      if (revision !== state.locationRevision) return;
      const firstShare = !state.share;
      state.share = result.share;
      state.consent = { ...(state.consent || {}), granted: true, version: result.share?.consentVersion || state.config?.consentVersion || 'v1' };
      state.locating = false;
      saveConsentDecision('granted');
      state.selectedId = null;
      state.focusedOutside = null;
      state.manualPick = null;
      state.manualPicking = false;
      setHidden(elements.manualPicker, true);
      if (elements.manualPicker) elements.manualPicker.dataset.state = '';
      if (state.map && state.mapReady) {
        state.map.setManualPickMode(false, null);
        state.map.setActiveCell(null);
        if (firstShare) state.map.setView({ center: { ...state.share.center }, zoom: zoomForRadius(state.radius) }, { animate: false });
      }
      closeAllDialogs();
      renderShareDetails();
      await refreshList();
      if (!state.mapReady) void initMap();
      announce(t(source === 'manual' ? 'manualMarked' : 'locationUpdated'));
    } catch (error) {
      if (revision !== state.locationRevision) return;
      state.locating = false;
      state.lastLocateAttempt = 0;
      renderStatus('error', {
        title: t('errorGeneric'),
        note: errorMessage(error),
        actions: [
          { label: t('retry'), onClick: () => void (source === 'manual' ? confirmManualPick() : requestLocation()) },
          { label: t('manualSetup'), onClick: () => startManualPick() },
        ],
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* share manager / manual picker                                     */
  /* ---------------------------------------------------------------- */

  function renderShareDetails() {
    const share = state.share;
    if (elements.shareCurrentCell) elements.shareCurrentCell.textContent = share ? t('cellArea') : t('shareNone');
    if (elements.shareCurrentSource) elements.shareCurrentSource.textContent = share ? sourceLabel(share.source) : '—';
    if (elements.shareCurrentAccuracy) {
      elements.shareCurrentAccuracy.textContent = share
        ? share.source === 'manual'
          ? t('sourceManual')
          : share.accuracyM
            ? `${share.accuracyM} m${Number(share.accuracyM) > 100 ? ` · ${t('highAccuracyNote')}` : ''}`
            : '—'
        : '—';
    }
    if (elements.shareCurrentUpdated) {
      elements.shareCurrentUpdated.textContent = share ? formatUpdated(share.updatedAt) : '—';
      elements.shareCurrentUpdated.dateTime = share?.updatedAt || '';
    }
    if (elements.shareStop) elements.shareStop.disabled = !share;
    if (elements.shareUpdate) elements.shareUpdate.disabled = !state.viewer;
    if (elements.shareManual) {
      elements.shareManual.disabled = !state.viewer;
      elements.shareManual.title = '';
    }
    if (elements.shareStatus) {
      elements.shareStatus.textContent = '';
      setHidden(elements.shareStatus, true);
    }
  }

  function openShareManager() {
    if (!state.viewer) {
      renderLogin();
      announce(t('loginRequired'));
      return;
    }
    renderShareDetails();
    openDialog(elements.shareManager);
  }

  function setShareStatus(message) {
    if (!elements.shareStatus) return;
    elements.shareStatus.textContent = message;
    setHidden(elements.shareStatus, !message);
  }

  async function stopSharing() {
    if (!state.share || state.stoppingShare) return;
    const beforeConfirmation = state.locationRevision;
    closeDialog(elements.shareManager);
    const accepted = await confirmDialog(t('stopShareConfirm'), {
      title: t('shareManagerTitle'),
      accept: t('stopShareConfirmYes'),
      cancel: t('stopShareConfirmNo'),
    }).catch(() => false);
    if (beforeConfirmation !== state.locationRevision) return;
    if (!accepted) {
      openDialog(elements.shareManager);
      return;
    }
    invalidateLocationActions();
    const revision = state.locationRevision;
    state.stoppingShare = true;
    try {
      await request('/share?revokeConsent=1', { method: 'DELETE' });
      if (revision !== state.locationRevision) return;
      state.refreshSeq += 1;
      state.share = null;
      state.nearest = null;
      state.selectedId = null;
      state.focusedOutside = null;
      state.items = [];
      state.consent = { granted: false, version: state.config?.consentVersion || 'v1', updatedAt: new Date().toISOString() };
      saveConsentDecision('declined');
      clear(elements.list);
      setHidden(elements.nearestResult, true);
      elements.resultCount.textContent = '';
      elements.onlineCount.textContent = '';
      if (elements.scopeOnline) elements.scopeOnline.textContent = '—';
      updateMarkers();
      renderShareDetails();
      closeDialog(elements.shareManager);
      renderNoLocation();
      announce(t('shareStopped'));
    } catch (error) {
      if (revision !== state.locationRevision) return;
      openDialog(elements.shareManager);
      setShareStatus(errorMessage(error) || t('shareStopFailed'));
    } finally {
      if (revision === state.locationRevision) state.stoppingShare = false;
    }
  }

  function startManualPick() {
    if (!state.consent?.granted) {
      openConsent();
      return;
    }
    if (!state.map || !state.mapReady) {
      announce(t('mapUnavailableNote'));
      retryMap();
      return;
    }
    state.manualPicking = true;
    state.manualPick = null;
    closeAllDialogs();
    setPanelExpanded(!window.matchMedia('(max-width: 959px)').matches);
    setHidden(elements.manualPicker, false);
    if (elements.manualHint) elements.manualHint.textContent = t('manualHint');
    if (elements.manualConfirm) setHidden(elements.manualConfirm, true);
    if (elements.manualPicker) {
      elements.manualPicker.dataset.state = 'picking';
      elements.manualPicker.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    state.map.setManualPickMode(true, onManualPick);
    state.map.setActiveCell(null);
    announce(t('manualPickHint'));
  }

  function cancelManualPick() {
    state.manualPicking = false;
    state.manualPick = null;
    setHidden(elements.manualPicker, true);
    if (elements.manualPicker) elements.manualPicker.dataset.state = '';
    if (state.map && state.mapReady) {
      state.map.setManualPickMode(false, null);
      state.map.setActiveCell(state.share?.cell || null);
    }
    if (!state.share) renderNoLocation();
    else updateMarkers();
  }

  async function confirmManualPick() {
    if (!state.manualPick) return;
    if (elements.manualConfirm) elements.manualConfirm.disabled = true;
    try {
      await saveShare({ cell: state.manualPick.cell, accuracyM: 0, source: 'manual' });
    } finally {
      if (elements.manualConfirm) elements.manualConfirm.disabled = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* filters                                                           */
  /* ---------------------------------------------------------------- */

  function syncRadiusButtons() {
    for (const button of elements.radiusButtons) {
      const active = Number(button.dataset.radius) === state.radius;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function updateUrl() {
    const url = new URL(window.location.href);
    if (state.radius !== 1000) url.searchParams.set('radius', String(state.radius));
    else url.searchParams.delete('radius');
    if (state.onlineOnly) url.searchParams.set('online', '1');
    else url.searchParams.delete('online');
    try {
      window.history.replaceState(window.history.state, '', url);
    } catch {
      /* history is optional */
    }
  }

  function setRadius(radius) {
    if (![100, 500, 1000, 10000].includes(Number(radius))) return;
    state.radius = Number(radius);
    state.focusedOutside = null;
    syncRadiusButtons();
    updateUrl();
    if (state.share && state.map && state.mapReady) {
      state.map.setView({ center: { ...state.share.center }, zoom: zoomForRadius(state.radius) });
    }
    announce(formatNearbyCopy(t('filtersAnnounce'), { radius: t({ 100: 'radius100', 500: 'radius500', 1000: 'radius1km', 10000: 'radius10km' }[state.radius]) }));
    void refreshList();
  }

  function setOnlineOnly(value) {
    state.onlineOnly = Boolean(value);
    state.focusedOutside = null;
    if (elements.onlineOnly) elements.onlineOnly.checked = state.onlineOnly;
    updateUrl();
    void refreshList();
  }

  /* ---------------------------------------------------------------- */
  /* events                                                            */
  /* ---------------------------------------------------------------- */

  function bindEvents() {
    for (const button of elements.radiusButtons) {
      button.addEventListener('click', () => setRadius(Number(button.dataset.radius)));
    }
    elements.onlineOnly?.addEventListener('change', () => setOnlineOnly(elements.onlineOnly.checked));
    elements.nearest?.addEventListener('click', () => void queryNearest());
    elements.recenter?.addEventListener('click', () => {
      if (!state.share || !state.map || !state.mapReady) return;
      state.map.setView({ center: { ...state.share.center }, zoom: zoomForRadius(state.radius) });
      state.map.setActiveCell(null);
      state.selectedId = null;
      state.focusedOutside = null;
      clearClusterHighlight();
      for (const button of $$('[data-user-id]')) {
        button.dataset.selected = 'false';
        button.setAttribute('aria-selected', 'false');
        button.setAttribute('aria-pressed', 'false');
      }
      updateMarkers();
    });
    elements.mapSourceToggle?.addEventListener('click', () => {
      showSourceOptions(elements.mapSourceOptions.hidden);
    });
    elements.mapSource?.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || elements.mapSourceOptions.hidden) return;
      showSourceOptions(false);
      elements.mapSourceToggle.focus();
    });
    document.addEventListener('click', event => {
      if (elements.mapSource && !elements.mapSource.contains(event.target)) showSourceOptions(false);
    }, {signal: pageEvents.signal});
    for (const button of elements.providerButtons) {
      button.addEventListener('click', () => {
        mapPreference = button.dataset.providerOption;
        try { window.localStorage.setItem(MAP_SOURCE_KEY, mapPreference); } catch { /* optional */ }
        showSourceOptions(false);
        elements.mapSourceToggle?.focus();
        retryMap();
      });
    }
    elements.shareManagerOpen?.addEventListener('click', () => openShareManager());
    elements.mapRetry?.addEventListener('click', () => retryMap());
    elements.mapRetryInline?.addEventListener('click', () => retryMap());
    elements.mapAutoInline?.addEventListener('click', () => {
      mapPreference = 'auto';
      try { window.localStorage.setItem(MAP_SOURCE_KEY, mapPreference); } catch { /* optional */ }
      retryMap();
    });
    elements.panelToggle?.addEventListener('click', () => setPanelExpanded(!state.panelExpanded));
    elements.panelToggleMobile?.addEventListener('click', () => setPanelExpanded(!state.panelExpanded));
    elements.consentAgree?.addEventListener('click', () => void agreeConsent());
    elements.consentDecline?.addEventListener('click', () => void declineConsent());
    elements.shareUpdate?.addEventListener('click', () => {
      closeDialog(elements.shareManager);
      requestLocation();
    });
    elements.shareManual?.addEventListener('click', () => {
      closeDialog(elements.shareManager);
      startManualPick();
    });
    elements.shareStop?.addEventListener('click', () => void stopSharing());
    elements.manualConfirm?.addEventListener('click', () => void confirmManualPick());
    elements.manualCancel?.addEventListener('click', () => cancelManualPick());

    for (const [dialog, closeSelector] of [
      [elements.consentDialog, '[data-dialog-close]'],
      [elements.userCard, '[data-user-card-close]'],
      [elements.shareManager, '[data-share-manager-close]'],
    ]) {
      if (!dialog) continue;
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
          closeDialog(dialog);
        }
      });
      dialog.querySelector(closeSelector)?.addEventListener('click', () => {
        if (dialog === elements.consentDialog) saveConsentDecision(consentDecision() || 'dismissed');
        closeDialog(dialog);
      });
    }

    elements.consentDialog?.addEventListener('close', () => {
      if (!consentDecision()) saveConsentDecision('dismissed');
    });

    elements.manualPicker?.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.manualPicking) {
        event.preventDefault();
        cancelManualPick();
      }
    });

    elements.mapContainer?.addEventListener('nearby-map-user-select', (event) => {
      const id = event.detail?.id;
      if (id === 'self') {
        const self = selfCardItem();
        if (self) openUserCard(self);
        return;
      }
      const item = state.items.find((candidate) => candidate.id === id);
      if (item) selectItem(item);
      else if (state.focusedOutside && state.focusedOutside.id === id) openUserCard(state.focusedOutside);
    });

    elements.mapContainer?.addEventListener('nearby-map-cluster-select', (event) => {
      const cell = event.detail?.cell;
      if (!cell) return;
      state.highlightCell = cell;
      state.selectedId = null;
      renderList();
      setPanelExpanded(true);
      if (state.map && state.mapReady) state.map.setActiveCell(cell);
      const first = state.items.find((item) => item.cell === cell);
      if (first) {
        const button = $(`[data-user-id="${cssEscape(first.id)}"]`);
        if (button) button.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      announce(formatNearbyCopy(t('clusterAnnounce') || t('cellNote'), { count: event.detail?.count || 0 }));
    });

    window.addEventListener('kamitsubaki-account-state', (event) => {
      // The local demo identity is independent of the site account.
      if (state.dev) return;
      const viewer = event.detail?.viewer;
      if (!viewer) {
        // An unreachable account service says nothing about whether the user is signed in.
        if (event.detail && !['checking', 'unavailable'].includes(event.detail.auth) && usersActive()) renderLogin();
      } else if (state.viewer?.id && viewer.userId !== state.viewer.id) {
        renderLogin();
        window.location.reload();
      }
    }, {signal: pageEvents.signal});
    window.addEventListener('kamitsubaki-auth-changed', () => {
      if (!state.viewer && usersActive()) void loadPage();
    }, {signal: pageEvents.signal});

    document.addEventListener('visibilitychange', () => {
      if (!state.viewer || !state.share || !usersActive()) return;
      if (document.hidden) {
        if (state.refreshTimer) {
          window.clearTimeout(state.refreshTimer);
          state.refreshTimer = null;
        }
        setSync('stale');
        return;
      }
      if (!state.lastSync || Date.now() - state.lastSync > 60000) {
        void refreshList({ quiet: true });
      } else {
        setSync('ok');
      }
      scheduleRefresh();
    }, {signal: pageEvents.signal});

    const observer = new MutationObserver(() => {
      if (state.map && state.mapReady) {
        try {
          state.map.setTheme(currentTheme());
        } catch {
          /* theme switching is best effort */
        }
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const pause = () => {
      listRequest?.abort();
      state.pendingRefresh = false;
      window.clearTimeout(announceTimer);
      window.clearTimeout(state.refreshTimer);
      window.clearInterval(state.syncTimer);
      state.refreshTimer = null;
      state.syncTimer = null;
    };
    window.addEventListener('pagehide', pause, {signal: pageEvents.signal});
    window.addEventListener('pageshow', event => {
      if (event.persisted && usersActive()) {
        checkSyncAge();
        if (state.share) void refreshList({quiet:true});
      }
    }, {signal: pageEvents.signal});
    document.addEventListener('astro:before-swap', () => {
      state.destroyed = true;
      invalidateLocationActions();
      state.refreshSeq++;
      pause();
      pageEvents.abort();
      mapInit?.abort();
      observer.disconnect();
      state.map?.destroy();
    }, {once:true, signal:pageEvents.signal});
  }

  /* ---------------------------------------------------------------- */
  /* boot                                                              */
  /* ---------------------------------------------------------------- */

  syncRadiusButtons();
  if (elements.onlineOnly) elements.onlineOnly.checked = state.onlineOnly;
  setPanelExpanded(false);
  updateMapSource();
  bindEvents();
  root.addEventListener('nearby-mode-change', () => {
    if (root.dataset.nearbyMode === 'users') {
      updateMapSource();
      void loadPage();
      return;
    }
    invalidateLocationActions();
    if (state.manualPicking) cancelManualPick();
    for (const dialog of [elements.consentDialog, elements.userCard, elements.shareManager]) {
      if (dialog?.open) closeDialog(dialog);
    }
    window.clearTimeout(state.refreshTimer);
    window.clearInterval(state.syncTimer);
    listRequest?.abort();
    state.pendingRefresh = false;
    state.refreshSeq++;
    state.refreshTimer = null;
    state.syncTimer = null;
    if (state.mapLoading && !state.map) {
      mapInit?.abort();
      state.mapLoading = false;
      for (const button of elements.providerButtons) button.disabled = false;
    }
    showSourceOptions(false);
  });
  renderCounts();
  void loadPage();
}
