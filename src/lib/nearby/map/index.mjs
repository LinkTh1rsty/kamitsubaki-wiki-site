import { sanitizeAvatarUrl } from '../privacy.mjs';
/**
 * Nearby map adapter layer — public contract (see .local/nearby-team/CONTRACT.md §5).
 *
 * `createMapController()` mounts one map provider (never two at the same time),
 * falls back to the next configured provider when the first one fails, and
 * keeps view/theme/markers/selection in this controller so a switch can restore
 * the same state on the new provider.
 *
 * Privacy: coordinates passed to this module only exist in browser memory; the
 * marker layer never writes them anywhere.
 *
 * Marker DOM: markers are real <button> elements in an overlay that is a
 * sibling of the provider SDK container, so they are not affected by the
 * provider's basemap CSS (e.g. the Tianditu dark-mode filter).
 *
 * Coordinates: view/markers/events stay in WGS84 everywhere in this module.
 * AMap needs GCJ-02, but the conversion is confined to providers/amap.mjs
 * (coords.mjs); GCJ-02 values are never written back to the page state, the
 * nearby API requests or storage.
 *
 * Select events (bubbles from the map container):
 *   - 'nearby-map-user-select'    detail: {id, cell}
 *   - 'nearby-map-cluster-select' detail: {cell, ids, count, center}
 * The page can listen for these to open the user card / zoom to a cell.
 */

import { MapControllerError, MAP_ERROR_CODES, toMapControllerError } from './errors.mjs';
import * as amap from './providers/amap.mjs';
import * as tianditu from './providers/tianditu.mjs';
import * as google from './providers/google.mjs';

// Re-exported so the page only needs to import from the map module.
export { MapControllerError, MAP_ERROR_CODES, isMapControllerError, toMapControllerError } from './errors.mjs';

/**
 * Known providers. The *preference order* is decided by the page via the
 * `providers` array (regional default): mainland China prefers AMap, other
 * regions prefer Google. This list is only the canonical catalogue order.
 */
export const MAP_PROVIDERS = Object.freeze(['amap', 'google', 'tianditu']);

/** SDK load / mount timeout (contract: 8s). */
export const DEFAULT_TIMEOUT_MS = 8000;

export const DEFAULT_MAP_VIEW = Object.freeze({
  center: Object.freeze({ lat: 39.9042, lng: 116.4074 }),
  zoom: 4,
});

export const DEFAULT_MARKER_LABELS = Object.freeze({
  offline: '离线',
  online: '在线',
  self: '你',
  // Language-neutral fallback; the page should pass its own localized
  // `labels.cluster(count, onlineCount)` (nearbyCopy has no cluster key yet).
  cluster: (count) => String(count),
});

const PROVIDER_MODULES = Object.freeze({ amap, tianditu, google });
const MARKER_SELECT_EVENT = 'nearby-map-user-select';
const CLUSTER_SELECT_EVENT = 'nearby-map-cluster-select';
const MARKER_SIZE = 44;
const AVATAR_SIZE = 36;
const CLUSTER_SIZE = 46;
const VIEW_MARGIN = 80;
const PALETTE = ['#6366f1', '#0ea5e9', '#14b8a6', '#f59e0b', '#ec4899', '#8b5cf6', '#22c55e', '#ef4444'];

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

function normalizeView(view) {
  const center = view && view.center && Number.isFinite(Number(view.center.lat)) && Number.isFinite(Number(view.center.lng))
    ? { lat: Number(view.center.lat), lng: Number(view.center.lng) }
    : { lat: DEFAULT_MAP_VIEW.center.lat, lng: DEFAULT_MAP_VIEW.center.lng };
  const zoomCandidate = Number(view && view.zoom);
  const zoom = Number.isFinite(zoomCandidate) ? Math.min(20, Math.max(1, zoomCandidate)) : DEFAULT_MAP_VIEW.zoom;
  return { center, zoom };
}

function normalizePoints(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const point of points) {
    if (!point) continue;
    const center = point.center || point;
    const lat = Number(center.lat);
    const lng = Number(center.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) out.push({ lat, lng });
  }
  return out;
}

function normalizeProviders(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const providerId = raw.id;
    const module = PROVIDER_MODULES[providerId];
    if (!module || seen.has(providerId)) continue;
    if (!module.isConfigured({ key: raw.key })) continue;
    seen.add(providerId);
    out.push({
      id: providerId,
      key: String(raw.key).trim(),
      load: typeof raw.load === 'function' ? raw.load : null,
    });
  }
  return out;
}

function withTimeout(promise, ms, providerId, phase) {
  const timeout = Number.isFinite(ms) ? Math.max(1, ms) : DEFAULT_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new MapControllerError(
        MAP_ERROR_CODES.MAP_UNAVAILABLE,
        `${providerId} ${phase} timed out after ${timeout} ms.`,
        { provider: providerId, reason: 'timeout' },
      ));
    }, timeout);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function safeAvatarUrl(value) {
  try { return sanitizeAvatarUrl(value); }
  catch { return null; }
}

function initialsOf(displayName) {
  const text = typeof displayName === 'string' ? displayName.trim() : '';
  if (!text) return '?';
  return Array.from(text).slice(0, 2).join('');
}

function paletteColor(seed) {
  const text = String(seed || '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

/* ------------------------------------------------------------------ */
/* DOM marker layer                                                    */
/* ------------------------------------------------------------------ */

function makeElement(doc, tagName, className, styleText) {
  const element = doc.createElement(tagName);
  if (className) element.className = className;
  if (styleText) element.style.cssText = styleText;
  return element;
}

function dispatchDomEvent(win, target, name, detail) {
  if (!target || typeof target.dispatchEvent !== 'function') return;
  const EventCtor = (win && win.CustomEvent) || (typeof CustomEvent === 'function' ? CustomEvent : null);
  if (!EventCtor) return;
  try {
    target.dispatchEvent(new EventCtor(name, { bubbles: true, detail }));
  } catch {
    /* events are an enhancement; never break rendering */
  }
}

/* ------------------------------------------------------------------ */
/* public factory                                                      */
/* ------------------------------------------------------------------ */

/**
 * @param {{
 *   container: HTMLElement,
 *   theme?: 'light'|'dark',
 *   view?: {center:{lat:number,lng:number}, zoom:number},
 *   providers: Array<{id:'amap'|'google'|'tianditu', key:string, load?:Function}>,
 *   timeoutMs?: number,
 *   storage?: Storage|null,
 *   labels?: {offline?:string, online?:string, self?:string, cluster?:(count:number, onlineCount:number)=>string},
 *   onProviderChange?: (change:{id:string, previousId:string|null, reason:string})=>void,
 *   onMapError?: (error:MapControllerError)=>void,
 *   onReady?: ()=>void,
 *   language?: string,
 *   region?: string,
 *   document?: Document,
 *   window?: Window,
 *   now?: ()=>Date,
 * }} options
 * @returns {Promise<object>} MapController (contract §5)
 */
export async function createMapController(options = {}) {
  const documentLike = options.document || (typeof document !== 'undefined' ? document : null);
  const windowLike = options.window || (typeof window !== 'undefined' ? window : globalThis);
  const container = options.container;

  if (!documentLike || typeof documentLike.createElement !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Map controller requires a DOM document.', { reason: 'no_document' });
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Map controller requires a container element.', { reason: 'missing_container' });
  }

  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(1, options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const labels = { ...DEFAULT_MARKER_LABELS, ...(options.labels || {}) };
  const configured = normalizeProviders(options.providers);

  if (configured.length === 0) {
    throw new MapControllerError(
      MAP_ERROR_CODES.NOT_CONFIGURED,
      'No map provider is configured: provide at least one of tianditu/google with an API key.',
      { providersTried: [], skippedProviders: [] },
    );
  }

  const onProviderChange = typeof options.onProviderChange === 'function' ? options.onProviderChange : null;
  const onMapError = typeof options.onMapError === 'function' ? options.onMapError : null;
  const onReady = typeof options.onReady === 'function' ? options.onReady : null;

  const state = {
    theme: options.theme === 'dark' ? 'dark' : 'light',
    view: normalizeView(options.view),
    provider: null,
    selectedId: null,
    selfId: null,
    activeCell: null,
    manualPick: null,
    markers: { points: [], clusters: [] },
  };

  let adapter = null;
  let destroyed = false;
  let switching = false;
  let resizeObserver = null;
  /** @type {Map<string, any>} */
  const markerRecords = new Map();

  const reportError = (error) => {
    if (!onMapError) return;
    try {
      onMapError(error);
    } catch {
      /* page callback errors must not break the map layer */
    }
  };

  /**
   * A single provider failed but the controller may still recover by switching.
   * The page treats `map_unavailable` as terminal (it degrades to the list), so
   * intermediate failures use `provider_failed` and only the terminal cases
   * (runtime switch exhausted, or the thrown creation error) use
   * `map_unavailable`.
   */
  const reportProviderFailure = (failure) => {
    reportError(new MapControllerError(
      'provider_failed',
      failure.message,
      {
        provider: failure.provider ?? null,
        reason: failure.reason ?? null,
        cause: failure,
      },
    ));
  };

  const notifyProviderChange = (change) => {
    if (!onProviderChange) return;
    try {
      onProviderChange(change);
    } catch {
      /* page callback errors must not break the map layer */
    }
  };

  /* --- DOM scaffolding ------------------------------------------- */

  const root = makeElement(documentLike, 'div', 'nearby-map-root', 'position:relative;width:100%;height:100%;overflow:hidden;');
  root.setAttribute('data-nearby-map-root', '');
  const canvas = makeElement(documentLike, 'div', 'nearby-map-canvas', 'position:absolute;inset:0;');
  const overlay = makeElement(documentLike, 'div', 'nearby-map-overlay', 'position:absolute;inset:0;pointer-events:none;z-index:2;');
  overlay.setAttribute('data-nearby-map-overlay', '');
  root.appendChild(canvas);
  root.appendChild(overlay);
  container.appendChild(root);
  container.setAttribute('data-map-theme', state.theme);

  /* --- marker rendering ------------------------------------------ */

  const dispatchUserSelect = (point) => {
    // The page identifies its own marker by `selfId` (usually the literal
    // 'self'), while the self point may carry the account id. Normalize the
    // detail id so the page's `id === 'self'` branch keeps working.
    const isSelf = Boolean(point.isSelf) || (state.selfId !== null && point.id === state.selfId);
    const id = isSelf ? (state.selfId ?? point.id) : point.id;
    dispatchDomEvent(windowLike, container, MARKER_SELECT_EVENT, { id, cell: point.cell || null, self: isSelf });
  };

  const dispatchClusterSelect = (cluster) => {
    dispatchDomEvent(windowLike, container, CLUSTER_SELECT_EVENT, {
      cell: cluster.cell || null,
      ids: Array.isArray(cluster.ids) ? [...cluster.ids] : [],
      count: Number(cluster.count) || 0,
      center: cluster.center ? { lat: cluster.center.lat, lng: cluster.center.lng } : null,
    });
  };

  const createUserMarker = (record) => {
    const button = makeElement(
      documentLike,
      'button',
      'nearby-map-marker',
      `position:absolute;left:0;top:0;width:${MARKER_SIZE}px;height:${MARKER_SIZE}px;padding:0;border:0;background:transparent;pointer-events:auto;cursor:pointer;will-change:transform;`,
    );
    button.type = 'button';
    button.setAttribute('data-marker-kind', 'user');
    // Hooks shared with src/styles/nearby.css (optional styling, not required).
    button.setAttribute('data-map-marker', '');

    const avatar = makeElement(
      documentLike,
      'span',
      'nearby-map-marker-avatar',
      `display:block;width:${AVATAR_SIZE}px;height:${AVATAR_SIZE}px;margin:4px;border-radius:50%;overflow:hidden;position:relative;box-sizing:border-box;border:2px solid var(--nearby-marker-online-border, #34d399);background:var(--nearby-marker-bg, #1f2937);`,
    );
    const image = makeElement(documentLike, 'img', 'nearby-map-marker-avatar-image', 'display:block;width:100%;height:100%;object-fit:cover;border-radius:50%;');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.hidden = true;
    const initials = makeElement(
      documentLike,
      'span',
      'nearby-map-marker-initials',
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:600 12px/1 system-ui,sans-serif;color:#fff;border-radius:50%;',
    );
    avatar.appendChild(image);
    avatar.appendChild(initials);

    const offlineBadge = makeElement(
      documentLike,
      'span',
      'nearby-map-marker-badge',
      'position:absolute;left:50%;bottom:-4px;transform:translateX(-50%);padding:0 4px;border-radius:6px;background:var(--nearby-marker-offline-bg, #4b5563);color:#fff;font:500 10px/14px system-ui,sans-serif;white-space:nowrap;',
    );
    offlineBadge.textContent = String(labels.offline);
    offlineBadge.setAttribute('data-offline-label', '');
    offlineBadge.hidden = true;

    const selfBadge = makeElement(
      documentLike,
      'span',
      'nearby-map-marker-self',
      'position:absolute;left:50%;top:-8px;transform:translateX(-50%);padding:0 4px;border-radius:6px;background:var(--nearby-marker-self-bg, #7c3aed);color:#fff;font:600 10px/14px system-ui,sans-serif;white-space:nowrap;',
    );
    selfBadge.textContent = String(labels.self);
    selfBadge.setAttribute('data-self-label', '');
    selfBadge.hidden = true;

    button.appendChild(avatar);
    button.appendChild(offlineBadge);
    button.appendChild(selfBadge);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (record.payload) dispatchUserSelect(record.payload);
    });

    record.el = button;
    record.avatar = avatar;
    record.image = image;
    record.initials = initials;
    record.offlineBadge = offlineBadge;
    record.selfBadge = selfBadge;
  };

  const updateUserMarker = (record, point) => {
    const online = point.online !== false;
    const isSelf = Boolean(point.isSelf) || (state.selfId !== null && point.id === state.selfId);
    const selected = state.selectedId !== null && point.id === state.selectedId;
    const name = typeof point.displayName === 'string' && point.displayName.trim() ? point.displayName.trim() : '';

    record.el.dataset.nearbyUserId = String(point.id ?? '');
    record.el.dataset.cell = String(point.cell ?? '');
    record.el.dataset.online = online ? 'true' : 'false';
    record.el.classList.toggle('nearby-map-marker--online', online);
    record.el.classList.toggle('nearby-map-marker--offline', !online);
    record.el.classList.toggle('nearby-map-marker--self', isSelf);
    record.el.classList.toggle('nearby-map-marker--selected', selected);
    record.el.setAttribute('aria-pressed', selected ? 'true' : 'false');
    record.el.setAttribute('aria-label', [name || labels.self, online ? labels.online : labels.offline, isSelf ? labels.self : ''].filter(Boolean).join('，'));
    if (name) record.el.title = name;
    else record.el.removeAttribute('title');

    record.offlineBadge.hidden = online;
    record.offlineBadge.textContent = String(labels.offline);
    record.selfBadge.hidden = !isSelf;
    record.selfBadge.textContent = String(labels.self);

    const avatarUrl = safeAvatarUrl(point.avatarUrl);
    record.initials.textContent = initialsOf(name);
    record.avatar.style.background = paletteColor(point.id ?? name);
    if (avatarUrl) {
      if (record.image.getAttribute('src') !== avatarUrl) {
        record.image.onerror = () => {
          record.image.hidden = true;
          record.initials.hidden = false;
        };
        record.image.hidden = false;
        record.image.setAttribute('src', avatarUrl);
      }
      record.initials.hidden = !record.image.hidden;
    } else {
      record.image.hidden = true;
      record.image.removeAttribute('src');
      record.initials.hidden = false;
    }

    // Offline = CSS grayscale on the avatar only (the "离线" text badge carries
    // the meaning for screen readers / no-CSS rendering as well).
    record.avatar.style.filter = online ? '' : 'grayscale(1) brightness(0.95)';
    record.el.style.borderRadius = '50%';
    record.el.style.outline = selected ? '2px solid var(--nearby-marker-selected-outline, #fbbf24)' : '';
    record.el.style.outlineOffset = selected ? '2px' : '';
    record.el.style.zIndex = selected ? '4' : isSelf ? '3' : '2';

    record.latlng = point.center ? { lat: Number(point.center.lat), lng: Number(point.center.lng) } : null;
    record.payload = point;
  };

  const createClusterMarker = (record) => {
    const button = makeElement(
      documentLike,
      'button',
      'nearby-map-marker nearby-map-cluster',
      `position:absolute;left:0;top:0;width:${CLUSTER_SIZE}px;height:${CLUSTER_SIZE}px;padding:0;border:0;border-radius:50%;pointer-events:auto;cursor:pointer;will-change:transform;background:var(--nearby-cluster-bg, #111827);color:var(--nearby-cluster-fg, #f9fafb);box-shadow:0 1px 4px rgb(0 0 0 / 40%);`,
    );
    button.type = 'button';
    button.setAttribute('data-marker-kind', 'cluster');
    button.setAttribute('data-map-marker', '');
    const count = makeElement(
      documentLike,
      'span',
      'nearby-map-cluster-count',
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:600 13px/1 system-ui,sans-serif;',
    );
    const dot = makeElement(
      documentLike,
      'span',
      'nearby-map-cluster-dot',
      'position:absolute;top:4px;right:4px;width:8px;height:8px;border-radius:50%;background:var(--nearby-cluster-online, #34d399);',
    );
    button.appendChild(dot);
    button.appendChild(count);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (record.payload) dispatchClusterSelect(record.payload);
    });
    record.el = button;
    record.count = count;
    record.dot = dot;
  };

  const updateClusterMarker = (record, cluster) => {
    const count = Number(cluster.count) || 0;
    const onlineCount = Number(cluster.onlineCount) || 0;
    const active = state.activeCell !== null && cluster.cell === state.activeCell;
    record.el.dataset.clusterCell = String(cluster.cell ?? '');
    record.el.dataset.count = String(count);
    record.el.classList.toggle('nearby-map-cluster--online', onlineCount > 0);
    record.el.classList.toggle('nearby-map-cluster--active', active);
    record.el.setAttribute('aria-label', String(labels.cluster(count, onlineCount)));
    record.el.setAttribute('aria-pressed', active ? 'true' : 'false');
    record.el.title = String(labels.cluster(count, onlineCount));
    record.count.textContent = String(count);
    record.dot.hidden = onlineCount === 0;
    record.el.style.border = active ? '2px solid var(--nearby-cluster-active-border, #fbbf24)' : '2px solid var(--nearby-cluster-border, transparent)';
    record.latlng = cluster.center ? { lat: Number(cluster.center.lat), lng: Number(cluster.center.lng) } : null;
    record.payload = cluster;
  };

  const positionMarkers = () => {
    if (destroyed || !adapter || typeof adapter.project !== 'function') return;
    const width = Number(container.clientWidth) || 0;
    const height = Number(container.clientHeight) || 0;
    for (const record of markerRecords.values()) {
      if (!record.latlng || !Number.isFinite(record.latlng.lat) || !Number.isFinite(record.latlng.lng)) {
        record.el.style.visibility = 'hidden';
        continue;
      }
      let pixel = null;
      try {
        pixel = adapter.project(record.latlng);
      } catch {
        pixel = null;
      }
      if (!pixel || !Number.isFinite(pixel.x) || !Number.isFinite(pixel.y)) {
        record.el.style.visibility = 'hidden';
        continue;
      }
      if (width > 0 && height > 0) {
        const outside = pixel.x < -VIEW_MARGIN || pixel.x > width + VIEW_MARGIN || pixel.y < -VIEW_MARGIN || pixel.y > height + VIEW_MARGIN;
        if (outside) {
          record.el.style.visibility = 'hidden';
          continue;
        }
      }
      // Lift the "you" marker slightly above its cell centre so a cluster of
      // other users in the same blurred cell stays visible underneath it. The
      // offset is visual only; distances and the stored cell centre are not
      // changed.
      const isSelf = record.kind === 'user' && record.payload && (record.payload.isSelf || (state.selfId !== null && record.payload.id === state.selfId));
      const offsetY = isSelf ? -26 : 0;
      record.el.style.visibility = 'visible';
      record.el.style.transform = `translate(-50%, -50%) translate(${Math.round(pixel.x)}px, ${Math.round(pixel.y + offsetY)}px)`;
    }
  };

  const applyActiveCell = () => {
    for (const record of markerRecords.values()) {
      if (record.kind !== 'cluster') continue;
      const active = state.activeCell !== null && record.payload && record.payload.cell === state.activeCell;
      record.el.classList.toggle('nearby-map-cluster--active', active);
      record.el.setAttribute('aria-pressed', active ? 'true' : 'false');
      record.el.style.border = active ? '2px solid var(--nearby-cluster-active-border, #fbbf24)' : '2px solid var(--nearby-cluster-border, transparent)';
    }
  };

  const renderMarkers = (input = {}) => {
    if (destroyed) return;
    const points = Array.isArray(input.points) ? input.points : [];
    const clusters = Array.isArray(input.clusters) ? input.clusters : [];
    if (Object.prototype.hasOwnProperty.call(input, 'selectedId')) state.selectedId = input.selectedId ?? null;
    if (Object.prototype.hasOwnProperty.call(input, 'selfId')) state.selfId = input.selfId ?? null;
    state.markers = { points, clusters };

    const clusteredIds = new Set();
    for (const cluster of clusters) {
      if (cluster && Array.isArray(cluster.ids)) {
        for (const id of cluster.ids) clusteredIds.add(id);
      }
    }

    const desired = new Map();
    for (const cluster of clusters) {
      if (!cluster) continue;
      const key = `c:${String(cluster.cell ?? '')}`;
      if (desired.has(key)) continue;
      desired.set(key, { kind: 'cluster', payload: cluster });
    }
    for (const point of points) {
      if (!point || point.id === undefined || point.id === null) continue;
      const isSelf = Boolean(point.isSelf) || (state.selfId !== null && point.id === state.selfId);
      if (clusteredIds.has(point.id) && !isSelf) continue;
      const key = `u:${String(point.id)}`;
      if (desired.has(key)) continue;
      desired.set(key, { kind: 'user', payload: point });
    }

    for (const [key, record] of [...markerRecords.entries()]) {
      if (!desired.has(key)) {
        record.el.remove();
        markerRecords.delete(key);
      }
    }

    for (const [key, item] of desired) {
      let record = markerRecords.get(key);
      if (!record) {
        record = { kind: item.kind, payload: item.payload, el: null, latlng: null };
        if (item.kind === 'cluster') createClusterMarker(record);
        else createUserMarker(record);
        markerRecords.set(key, record);
        overlay.appendChild(record.el);
      }
      if (item.kind === 'cluster') updateClusterMarker(record, item.payload);
      else updateUserMarker(record, item.payload);
    }

    applyActiveCell();
    positionMarkers();
  };

  /* --- provider lifecycle ---------------------------------------- */

  let frame = null;
  let mountSerial = 0;
  const schedulePositions = () => {
    if (frame !== null) return;
    if (!windowLike.requestAnimationFrame) { positionMarkers(); return; }
    frame = windowLike.requestAnimationFrame(() => {
      frame = null;
      positionMarkers();
    });
  };

  const loadProviderSdk = (config) => {
    const module = PROVIDER_MODULES[config.id];
    const loadSdk = config.load || module.load;
    return withTimeout(
      Promise.resolve().then(() => loadSdk({
        key: config.key,
        timeoutMs,
        document: documentLike,
        window: windowLike,
        language: options.language,
        region: options.region,
      })),
      timeoutMs + 250,
      config.id,
      'load',
    );
  };

  const mountWithSdk = (config, sdk) => {
    const serial = ++mountSerial;
    const module = PROVIDER_MODULES[config.id];
    return withTimeout(
      Promise.resolve().then(() => module.mount({
        sdk,
        container: canvas,
        theme: state.theme,
        view: state.view,
        callbacks: {
          onViewChange: schedulePositions,
          onRuntimeError: error => {
            if (serial === mountSerial && adapter && !switching) void handleRuntimeError(error);
          },
        },
        document: documentLike,
        window: windowLike,
      })),
      timeoutMs + 250,
      config.id,
      'mount',
    );
  };

  const mountProvider = async (config) => {
    const sdk = await loadProviderSdk(config);
    if (destroyed) throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Map controller was destroyed while loading.', { provider: config.id, reason: 'destroyed' });
    return mountWithSdk(config, sdk);
  };

  const applyControllerState = () => {
    if (!adapter) return;
    if (typeof adapter.setTheme === 'function' && adapter.supportsThemeSwitch !== false) adapter.setTheme(state.theme);
    if (typeof adapter.setManualPickMode === 'function') adapter.setManualPickMode(Boolean(state.manualPick), state.manualPick);
    if (typeof adapter.setActiveCell === 'function') adapter.setActiveCell(state.activeCell);
    renderMarkers({ points: state.markers.points, clusters: state.markers.clusters, selectedId: state.selectedId, selfId: state.selfId });
  };

  const activateProvider = (config, nextAdapter) => {
    adapter = nextAdapter;
    state.provider = config.id;
    container.setAttribute('data-map-provider', config.id);
    if (adapter.attribution) container.setAttribute('data-map-attribution', adapter.attribution);
    else container.removeAttribute('data-map-attribution');
    // mount() already received theme/view; manual pick and active cell are
    // app-level state that must be replayed on the fresh adapter.
    if (typeof adapter.setManualPickMode === 'function') adapter.setManualPickMode(Boolean(state.manualPick), state.manualPick);
    if (typeof adapter.setActiveCell === 'function') adapter.setActiveCell(state.activeCell);
  };

  let preference = options.provider || 'auto';
  const candidatesFor = (choice) => choice === 'auto'
    ? configured
    : configured.filter(config => config.id === choice);

  const detachAdapter = () => {
    if (adapter) {
      try { state.view = normalizeView(adapter.getView()); } catch { /* use cached view */ }
      try { adapter.destroy(); } catch { /* teardown races */ }
      adapter = null;
    }
    state.provider = null;
    container.removeAttribute('data-map-provider');
    container.removeAttribute('data-map-attribution');
  };

  const tryProviders = async (candidates) => {
    let cause;
    for (const config of candidates) {
      try {
        const next = await mountProvider(config);
        if (destroyed || options.signal?.aborted) {
          next.destroy();
          break;
        }
        activateProvider(config, next);
        return;
      } catch (error) {
        cause = toMapControllerError(error, {provider: config.id, reason: 'load_failed'});
        if (destroyed || options.signal?.aborted) break;
        reportProviderFailure(cause);
      }
    }
    throw new MapControllerError(
      candidates.length ? MAP_ERROR_CODES.MAP_UNAVAILABLE : MAP_ERROR_CODES.NOT_CONFIGURED,
      'The selected map provider could not be loaded.',
      {providersTried: candidates.map(config => config.id), provider: preference, skippedProviders: [], cause},
    );
  };

  const switchProvider = async (choice, reason = 'manual', previousId = state.provider) => {
    if (destroyed || switching) return false;
    const candidates = candidatesFor(choice).filter(config => reason !== 'runtime_error' || config.id !== previousId);
    preference = choice;
    switching = true;
    try {
      if (!candidates.length && reason !== 'runtime_error') {
        await tryProviders(candidates);
        return false;
      }
      // A manual pick while a healthy map is showing must never blank the view:
      // preload the target SDK first, and keep (or restore) the old adapter if
      // the chosen source cannot load or mount.
      if (reason === 'manual' && adapter && previousId && choice !== 'auto' && candidates.length && candidates[0].id !== previousId) {
        const config = candidates[0];
        let sdk;
        try {
          sdk = await loadProviderSdk(config);
        } catch (error) {
          preference = previousId;
          reportProviderFailure(toMapControllerError(error, {provider: config.id, reason: 'load_failed'}));
          return false;
        }
        if (destroyed || options.signal?.aborted) return false;
        detachAdapter();
        controller.ready = false;
        let next;
        try {
          next = await mountWithSdk(config, sdk);
        } catch (error) {
          const failure = toMapControllerError(error, {provider: config.id, reason: 'load_failed'});
          preference = previousId;
          try {
            await tryProviders(candidatesFor(previousId));
            controller.ready = true;
            applyControllerState();
            positionMarkers();
            notifyProviderChange({id: state.provider, previousId: config.id, reason: 'restore'});
          } catch (restoreError) {
            if (!destroyed) {
              reportError(toMapControllerError(restoreError, {provider: previousId, reason: 'restore_failed'}));
              if (!adapter) notifyProviderChange({id: null, previousId, reason});
            }
          }
          reportProviderFailure(failure);
          return false;
        }
        if (destroyed || options.signal?.aborted) {
          next.destroy();
          return false;
        }
        activateProvider(config, next);
        controller.ready = true;
        applyControllerState();
        positionMarkers();
        notifyProviderChange({id: state.provider, previousId, reason});
        return true;
      }
      detachAdapter();
      controller.ready = false;
      await tryProviders(candidates);
      controller.ready = true;
      applyControllerState();
      positionMarkers();
      notifyProviderChange({id: state.provider, previousId, reason});
      return true;
    } catch (error) {
      if (!destroyed) {
        reportError(error);
        if (!adapter) notifyProviderChange({id: null, previousId, reason});
      }
      return false;
    } finally {
      switching = false;
    }
  };

  const handleRuntimeError = async (error) => {
    const failure = toMapControllerError(error, {provider: state.provider, reason: 'runtime_error'});
    reportProviderFailure(failure);
    await switchProvider(preference, 'runtime_error');
  };

  try {
    await tryProviders(candidatesFor(preference));
  } catch (error) {
    root.remove();
    throw error;
  }

  /* --- controller facade ----------------------------------------- */

  const controller = {
    get provider() {
      return state.provider;
    },
    get attribution() {
      return adapter && adapter.attribution ? adapter.attribution : '';
    },
    ready: true,
    switchProvider(choice, {order} = {}) {
      if (Array.isArray(order) && !switching) {
        configured.sort((left,right) => order.indexOf(left.id) - order.indexOf(right.id));
      }
      return switchProvider(choice);
    },
    getView() {
      if (adapter && typeof adapter.getView === 'function') {
        try {
          state.view = normalizeView(adapter.getView());
          return { center: { ...state.view.center }, zoom: state.view.zoom };
        } catch {
          /* fall back to cached view */
        }
      }
      return { center: { ...state.view.center }, zoom: state.view.zoom };
    },
    setView(view, { animate = true } = {}) {
      if (destroyed) return;
      state.view = normalizeView(view);
      if (adapter && typeof adapter.setView === 'function') adapter.setView(state.view, { animate });
      positionMarkers();
    },
    fitBounds(points, { padding = 48, maxZoom = 14 } = {}) {
      if (destroyed) return;
      const normalized = normalizePoints(points);
      if (normalized.length === 0) return;
      if (adapter && typeof adapter.fitBounds === 'function') adapter.fitBounds(normalized, { padding, maxZoom });
      const nextView = adapter && typeof adapter.getView === 'function' ? adapter.getView() : null;
      if (nextView) state.view = normalizeView(nextView);
      positionMarkers();
    },
    setTheme(theme) {
      if (destroyed) return;
      const nextTheme = theme === 'dark' ? 'dark' : 'light';
      state.theme = nextTheme;
      container.setAttribute('data-map-theme', nextTheme);
      root.classList.toggle('nearby-map-root--dark', nextTheme === 'dark');
      if (adapter && typeof adapter.setTheme === 'function') adapter.setTheme(nextTheme);
      positionMarkers();
    },
    renderMarkers,
    setManualPickMode(enabled, onPick) {
      if (destroyed) return;
      state.manualPick = enabled && typeof onPick === 'function' ? onPick : null;
      root.classList.toggle('nearby-map-root--picking', Boolean(state.manualPick));
      container.setAttribute('data-map-picking', state.manualPick ? 'true' : 'false');
      if (adapter && typeof adapter.setManualPickMode === 'function') adapter.setManualPickMode(Boolean(state.manualPick), state.manualPick);
    },
    setActiveCell(cellId) {
      if (destroyed) return;
      state.activeCell = cellId || null;
      if (adapter && typeof adapter.setActiveCell === 'function') adapter.setActiveCell(state.activeCell);
      applyActiveCell();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (frame !== null) windowLike.cancelAnimationFrame?.(frame);
      controller.ready = false;
      if (resizeObserver) {
        try {
          resizeObserver.disconnect();
        } catch {
          /* ignore */
        }
        resizeObserver = null;
      }
      if (adapter && typeof adapter.destroy === 'function') {
        try {
          adapter.destroy();
        } catch {
          /* teardown is best effort */
        }
      }
      adapter = null;
      markerRecords.clear();
      while (overlay.firstChild) overlay.removeChild(overlay.firstChild);
      try {
        root.parentNode && root.parentNode.removeChild(root);
      } catch {
        /* ignore */
      }
      container.removeAttribute('data-map-provider');
      container.removeAttribute('data-map-picking');
      container.removeAttribute('data-map-attribution');
    },
  };

  activateProvider(configured.find((config) => config.id === state.provider), adapter);
  root.classList.toggle('nearby-map-root--dark', state.theme === 'dark');
  container.setAttribute('data-map-theme', state.theme);
  if (typeof windowLike.ResizeObserver === 'function') {
    try {
      resizeObserver = new windowLike.ResizeObserver(() => {
        if (adapter && typeof adapter.resize === 'function') adapter.resize();
      });
      resizeObserver.observe(container);
    } catch {
      resizeObserver = null;
    }
  }

  const firstConfiguredId = configured[0].id;
  if (state.provider !== firstConfiguredId) {
    notifyProviderChange({ id: state.provider, previousId: firstConfiguredId, reason: 'fallback' });
  }
  if (onReady) {
    try {
      onReady();
    } catch {
      /* page callback errors must not break the map layer */
    }
  }

  return controller;
}
