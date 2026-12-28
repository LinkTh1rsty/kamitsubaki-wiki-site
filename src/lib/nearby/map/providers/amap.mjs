/**
 * 高德地图 AMap JavaScript API 2.0 provider adapter.
 *
 * Official references (fetched 2026-11-15, see docs/nearby/map-provider-research.md):
 *   - 加载 JS API / 安全密钥:
 *     https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/abc/load
 *     https://lbs.amap.com/api/javascript-api-v2/guide/abc/prepare
 *       window._AMapSecurityConfig = { serviceHost: 'https://wiki.example/_AMapService' };
 *       <script src="https://webapi.amap.com/maps?v=2.0&key=..."></script>
 *       URL supports `callback` (official example: &callback=onLoad).
 *   - 地图状态（setCenter/getCenter/setZoom/getZoom/setZoomAndCenter、moveend/zoomend）:
 *     https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/map/state
 *   - Bounds / setBounds:
 *     https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/abc/basetype
 *   - 容器坐标 <-> 经纬度:
 *     https://lbs.amap.com/api/javascript-api-v2/guide/transform/convert
 *   - 地图样式（amap://styles/dark = 幻影黑，setMapStyle）:
 *     https://lbs.amap.com/api/javascript-api-v2/guide/map/map-style
 *   - 销毁 / 事件解绑:
 *     https://mapsplatform.opnavi.com/api/maps-javascript-api/guide/map/lifecycle
 *
 * Coordinate system: AMap works in GCJ-02 while the site keeps WGS84. All
 * conversions happen inside this adapter (coords.mjs); GCJ-02 values never leave
 * this file except as arguments to the AMap SDK, and click callbacks are
 * converted back to WGS84 before they reach the page.
 */

import { MapControllerError, MAP_ERROR_CODES } from '../errors.mjs';
import { wgs84ToGcj02, gcj02ToWgs84 } from '../coords.mjs';
import { AMAP_SERVICE_PATH, AMAP_READY_PATH } from '../../amapService.mjs';

export const id = 'amap';

/** Attribution shown by the page; the SDK keeps its own logo/copyright. */
export const ATTRIBUTION = '© 高德地图';

export const SCRIPT_ORIGIN = 'https://webapi.amap.com/maps';
export const API_VERSION = '2.0';
export const STYLE_DARK = 'amap://styles/dark';
export const STYLE_LIGHT = 'amap://styles/normal';

let callbackCounter = 0;
/** @type {Promise<any>|null} */
let inflightLoad = null;

export function isConfigured(params = {}) {
  const { key } = params || {};
  return typeof key === 'string' && key.trim().length > 0;
}

/**
 * Build the official JS API 2.0 load URL.
 * @param {{key:string, callback?:string}} params
 */
export function buildLoadUrl(params = {}) {
  const { key, callback } = params;
  if (!isConfigured({ key })) {
    throw new MapControllerError(MAP_ERROR_CODES.NOT_CONFIGURED, 'AMap requires a JS API key.', { provider: id, reason: 'missing_key' });
  }
  const query = new URLSearchParams();
  query.set('v', API_VERSION);
  query.set('key', String(key).trim());
  if (callback) query.set('callback', callback);
  return `${SCRIPT_ORIGIN}?${query.toString()}`;
}

function resolveWindow(options) {
  if (options && options.window) return options.window;
  if (typeof window !== 'undefined') return window;
  return globalThis;
}

function resolveDocument(options) {
  if (options && options.document) return options.document;
  const win = resolveWindow(options);
  return win && win.document ? win.document : globalThis.document;
}

function isSdkReady(win) {
  return Boolean(win && win.AMap && typeof win.AMap.Map === 'function');
}

/**
 * Load the AMap 2.0 script on demand. Resolves with the `AMap` namespace.
 * @param {{key:string, timeoutMs?:number,
 *          document?:Document, window?:Window}} options
 * @returns {Promise<any>}
 */
export async function load(options = {}) {
  const { key, timeoutMs = 8000 } = options;
  const win = resolveWindow(options);
  const doc = resolveDocument(options);

  if (!isConfigured({ key })) {
    throw new MapControllerError(MAP_ERROR_CODES.NOT_CONFIGURED, 'AMap requires a JS API key.', { provider: id, reason: 'missing_key' });
  }
  if (isSdkReady(win) && win._AMapSecurityConfig?.serviceHost === `${win.location.origin}${AMAP_SERVICE_PATH}`) return win.AMap;
  if (inflightLoad) return inflightLoad;

  if (!doc || typeof doc.createElement !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'AMap cannot load: document is not available.', { provider: id, reason: 'no_document' });
  }

  const startedAt = Date.now();
  try {
    const ready = new URL(AMAP_READY_PATH, win.location.origin);
    ready.searchParams.set('key', key.trim());
    const response = await win.fetch(ready, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 204) throw new Error('AMap service is unavailable');
  } catch {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'AMap proxy is unavailable.', { provider: id, reason: 'proxy_unavailable' });
  }
  if (inflightLoad) return inflightLoad;
  // The SDK reads this configuration when its script initializes.
  win._AMapSecurityConfig = { serviceHost: `${win.location.origin}${AMAP_SERVICE_PATH}` };

  inflightLoad = new Promise((resolve, reject) => {
    let settled = false;
    /** @type {any} */
    let script = null;
    /** @type {ReturnType<typeof setTimeout>|null} */
    let timer = null;
    const callbackName = `__nearbyAmapReady${Date.now().toString(36)}${callbackCounter++}`;

    const cleanup = (removeScript = true) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (script) {
        script.onload = null;
        script.onerror = null;
        if (removeScript && script.parentNode) script.parentNode.removeChild(script);
      }
      try {
        delete win[callbackName];
      } catch {
        /* non-configurable global: ignore */
      }
    };

    const fail = (reason, message, cause) => {
      if (settled) return;
      settled = true;
      cleanup();
      inflightLoad = null;
      reject(new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, message, { provider: id, reason, cause }));
    };

    const succeed = () => {
      if (settled) return;
      if (!isSdkReady(win)) return;
      settled = true;
      cleanup(false);
      inflightLoad = null;
      resolve(win.AMap);
    };

    timer = setTimeout(() => {
      fail('timeout', `AMap SDK did not load within ${timeoutMs} ms.`);
    }, Math.max(0, timeoutMs - (Date.now() - startedAt)));

    try {
      win[callbackName] = succeed;
      script = doc.createElement('script');
      script.async = true;
      script.src = buildLoadUrl({ key, callback: callbackName });
      script.setAttribute('data-nearby-map-sdk', 'amap');
      script.onload = succeed;
      script.onerror = () => fail('script_error', 'AMap SDK script failed to load (network/CSP/key).');
      const host = doc.head || doc.body || doc.documentElement;
      host.appendChild(script);
    } catch (error) {
      fail('script_error', 'AMap SDK script could not be injected.', error);
    }
  });

  return inflightLoad;
}

function readNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Read an AMap.LngLat (getLng/getLat, .lng/.lat) or a [lng, lat] tuple. */
function readGcjLngLat(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const lng = Number(value[0]);
    const lat = Number(value[1]);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }
  const lng = readNumber(value.getLng ? value.getLng() : value.lng);
  const lat = readNumber(value.getLat ? value.getLat() : value.lat);
  return lng === null || lat === null ? null : { lat, lng };
}

function readPixel(value) {
  if (!value) return null;
  const x = readNumber(value.getX ? value.getX() : value.x);
  const y = readNumber(value.getY ? value.getY() : value.y);
  return x === null || y === null ? null : { x, y };
}

/**
 * Mount an AMap map into `container` (the SDK-owned element).
 * @returns {Promise<any>} adapter used by src/lib/nearby/map/index.mjs
 */
export async function mount(options = {}) {
  const { sdk, container, theme = 'light', view, callbacks = {} } = options;
  if (!sdk || typeof sdk.Map !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'AMap SDK is missing AMap.Map.', { provider: id, reason: 'invalid_sdk' });
  }
  if (!container) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'AMap map container is missing.', { provider: id, reason: 'missing_container' });
  }

  const initialCenter = view && view.center ? { lat: Number(view.center.lat), lng: Number(view.center.lng) } : { lat: 39.9042, lng: 116.4074 };
  const initialZoom = Number.isFinite(view && view.zoom) ? Math.min(20, Math.max(2, view.zoom)) : 4;
  let themeState = theme === 'dark' ? 'dark' : 'light';
  let viewState = { center: { ...initialCenter }, zoom: initialZoom };

  /** @type {any} */
  let map = null;
  const handlers = [];
  let manualPick = null;
  let pickHandler = null;

  // WGS84 (site) -> GCJ-02 (AMap) at the SDK boundary only.
  const toSdkLngLat = (point) => {
    const converted = wgs84ToGcj02({ lat: Number(point.lat), lng: Number(point.lng) });
    return new sdk.LngLat(converted.lng, converted.lat);
  };
  const toWgsCenter = (center) => {
    const gcj = readGcjLngLat(center);
    return gcj ? gcj02ToWgs84(gcj) : { ...viewState.center };
  };
  const toWgsPoint = (point) => {
    const gcj = readGcjLngLat(point);
    return gcj ? gcj02ToWgs84(gcj) : null;
  };
  const notifyView = () => {
    try {
      callbacks.onViewChange && callbacks.onViewChange();
    } catch {
      /* rendering callbacks must never break map events */
    }
  };
  const on = (type, handler) => {
    if (!map || typeof map.on !== 'function') return;
    map.on(type, handler);
    handlers.push([type, handler]);
  };
  const offAll = () => {
    for (const [type, handler] of handlers) {
      try {
        if (map && typeof map.off === 'function') map.off(type, handler);
      } catch {
        /* ignore teardown races */
      }
    }
    handlers.length = 0;
  };

  const mapStyleFor = (value) => (value === 'dark' ? STYLE_DARK : STYLE_LIGHT);

  try {
    map = new sdk.Map(container, {
      zoom: initialZoom,
      center: toSdkLngLat(initialCenter),
      mapStyle: mapStyleFor(themeState),
    });
  } catch (error) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'AMap map could not be instantiated.', { provider: id, reason: 'mount_failed', cause: error });
  }
  if (!map) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'AMap map instance was not created.', { provider: id, reason: 'mount_failed' });
  }

  // AMap 2.0 has no move/drag/zoom events; these are its continuous ones.
  on('mapmove', notifyView);
  on('dragging', notifyView);
  on('zoomchange', notifyView);
  on('moveend', notifyView);
  on('zoomend', notifyView);
  on('resize', notifyView);

  const detachPick = () => {
    if (!pickHandler) return;
    try {
      if (map && typeof map.off === 'function') map.off('click', pickHandler);
    } catch {
      /* ignore */
    }
    pickHandler = null;
  };

  /** Current view in WGS84 (AMap center/zoom are read and converted back). */
  const readView = () => {
    try {
      const center = toWgsCenter(map.getCenter && map.getCenter());
      const zoom = readNumber(map.getZoom && map.getZoom());
      if (Number.isFinite(zoom)) {
        viewState = { center, zoom };
        return { center: { ...center }, zoom };
      }
    } catch {
      /* fall through to cached view */
    }
    return { center: { ...viewState.center }, zoom: viewState.zoom };
  };

  return {
    provider: id,
    attribution: ATTRIBUTION,
    /** setMapStyle works after creation, so the map is not recreated for themes. */
    supportsThemeSwitch: true,
    getView() {
      return readView();
    },
    setView(next, { animate = true } = {}) {
      const center = next && next.center ? { lat: Number(next.center.lat), lng: Number(next.center.lng) } : viewState.center;
      const zoom = Number.isFinite(next && next.zoom) ? Math.min(20, Math.max(2, next.zoom)) : viewState.zoom;
      viewState = { center: { ...center }, zoom };
      try {
        if (!map) return;
        if (typeof map.setZoomAndCenter === 'function') {
          // Official signature: setZoomAndCenter(zoom, center, immediately, duration).
          map.setZoomAndCenter(zoom, toSdkLngLat(center), !animate, animate ? 300 : 0);
        } else {
          map.setCenter(toSdkLngLat(center));
          map.setZoom(zoom);
        }
      } catch {
        /* view updates are best effort */
      }
      notifyView();
    },
    fitBounds(points, { padding = 48, maxZoom = 14 } = {}) {
      const list = Array.isArray(points) ? points.filter((point) => point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng))) : [];
      if (list.length === 0 || !map) return;
      try {
        if (list.length === 1) {
          viewState = { center: { ...list[0] }, zoom: Math.min(maxZoom, 18) };
          map.setZoomAndCenter(viewState.zoom, toSdkLngLat(list[0]), true, 0);
        } else if (typeof sdk.Bounds === 'function' && typeof sdk.LngLat === 'function') {
          // Convert every WGS84 point first: GCJ-02 is a non-linear warp, so the
          // SW/NE corners must be taken from the converted set, not converted
          // independently from WGS84 corners.
          let minLat = Infinity;
          let maxLat = -Infinity;
          let minLng = Infinity;
          let maxLng = -Infinity;
          for (const point of list) {
            const converted = wgs84ToGcj02({ lat: Number(point.lat), lng: Number(point.lng) });
            minLat = Math.min(minLat, converted.lat);
            maxLat = Math.max(maxLat, converted.lat);
            minLng = Math.min(minLng, converted.lng);
            maxLng = Math.max(maxLng, converted.lng);
          }
          const southWest = new sdk.LngLat(minLng, minLat);
          const northEast = new sdk.LngLat(maxLng, maxLat);
          map.setBounds(new sdk.Bounds(southWest, northEast));
          const zoom = readNumber(map.getZoom && map.getZoom());
          if (zoom !== null && zoom > maxZoom) map.setZoom(maxZoom);
          viewState = readView();
        }
      } catch {
        /* fitBounds is best effort */
      }
      void padding;
      notifyView();
    },
    setTheme(nextTheme) {
      const normalized = nextTheme === 'dark' ? 'dark' : 'light';
      themeState = normalized;
      try {
        if (map && typeof map.setMapStyle === 'function') map.setMapStyle(mapStyleFor(normalized));
      } catch {
        /* theme is best effort */
      }
      notifyView();
    },
    setManualPickMode(enabled, onPick) {
      detachPick();
      manualPick = enabled && typeof onPick === 'function' ? onPick : null;
      if (!manualPick) return;
      pickHandler = (event) => {
        const gcj = readGcjLngLat(event && (event.lnglat || event.lngLat));
        if (!gcj || !manualPick) return;
        const wgs = gcj02ToWgs84(gcj);
        manualPick({ lat: wgs.lat, lng: wgs.lng });
      };
      if (map && typeof map.on === 'function') map.on('click', pickHandler);
    },
    setActiveCell() {
      /* active-cell highlight is rendered by the shared DOM marker layer */
    },
    project(point) {
      if (!point) return null;
      try {
        const pixel = map.lngLatToContainer(toSdkLngLat(point));
        return readPixel(pixel);
      } catch {
        return null;
      }
    },
    resize() {
      try {
        if (map && typeof map.resize === 'function') map.resize();
      } catch {
        /* resize is best effort */
      }
      notifyView();
    },
    destroy() {
      detachPick();
      offAll();
      try {
        if (map && typeof map.destroy === 'function') map.destroy();
      } catch {
        /* teardown is best effort */
      }
      map = null;
    },
  };
}
