/**
 * 天地图 (Tianditu) JavaScript API 4.0 provider adapter.
 *
 * Official references (fetched 2026-11-15, see docs/nearby/map-provider-research.md):
 *   - 入门指导  https://lbs.tianditu.gov.cn/api/js4.0/guide.html
 *   - 类参考    https://lbs.tianditu.gov.cn/api/js4.0/class.html
 *   - 代码示例  https://lbs.tianditu.gov.cn/api/js4.0/codeDemo/code4.html
 *       <script src="http://api.tianditu.gov.cn/api?v=4.0&tk=您的密钥"></script>
 *
 * Contract decisions:
 *   - Coordinates stay WGS84 / CGCS2000 (no GCJ-02 offset); T.LngLat takes
 *     (longitude, latitude) in that order.
 *   - The SDK injects its own copyright control (logo + "GS (...) - 甲测资字"
 *     string) into the map container. We never remove or cover it; the page's
 *     shared attribution line additionally shows ATTRIBUTION below the map.
 *   - There is no official dark basemap. The official class reference mentions
 *     Map.setStyle('black'|'indigo') but the delivered 4.0 bundle fetched on
 *     2026-11-15 contains no "indigo" implementation, so we do not rely on it.
 *     Instead the *tile pane* (map.getPanes().tilePane) gets a CSS filter. The
 *     marker overlay is a sibling of the SDK container, so markers, avatars and
 *     the attribution/zoom controls are NOT filtered.
 */

import { MapControllerError, MAP_ERROR_CODES } from '../errors.mjs';

export const id = 'tianditu';

/** Attribution shown by the page under/over the map. */
export const ATTRIBUTION = '© 天地图';

export const SCRIPT_ORIGIN = 'https://api.tianditu.gov.cn';
export const API_VERSION = '4.0';

/** No official dark tile layer exists; invert only the tile pane. */
const DARK_TILE_FILTER = 'invert(1) hue-rotate(180deg) brightness(0.92) contrast(0.9) saturate(0.85)';
const DARK_BACKGROUND = '#0b0e13';

/** @type {Promise<any>|null} */
let inflightLoad = null;

export function isConfigured(params = {}) {
  const { key } = params || {};
  return typeof key === 'string' && key.trim().length > 0;
}

/**
 * Build the official SDK load URL. The docs sample uses http://; the guide
 * states HTTP and HTTPS are both supported, so we always emit https:// to keep
 * pages from being downgraded / mixed-content blocked.
 * @param {{key:string}} params
 */
export function buildLoadUrl(params = {}) {
  const { key } = params;
  if (!isConfigured({ key })) {
    throw new MapControllerError(MAP_ERROR_CODES.NOT_CONFIGURED, 'Tianditu requires a tk (api key).', { provider: id, reason: 'missing_key' });
  }
  return `${SCRIPT_ORIGIN}/api?v=${API_VERSION}&tk=${encodeURIComponent(String(key).trim())}`;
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

/**
 * Load the Tianditu 4.0 script on demand.
 * Resolves with the `T` namespace; never loads twice for the same page.
 * @param {{key:string, timeoutMs?:number, document?:Document, window?:Window}} options
 * @returns {Promise<any>}
 */
export async function load(options = {}) {
  const { key, timeoutMs = 8000 } = options;
  const win = resolveWindow(options);
  const doc = resolveDocument(options);

  if (win.T && win.T.Map) return win.T;
  if (inflightLoad) return inflightLoad;

  if (!doc || typeof doc.createElement !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Tianditu cannot load: document is not available.', { provider: id, reason: 'no_document' });
  }

  inflightLoad = new Promise((resolve, reject) => {
    let settled = false;
    /** @type {any} */
    let script = null;
    /** @type {ReturnType<typeof setTimeout>|null} */
    let timer = null;

    const cleanup = (removeScript = true) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (script) {
        script.onload = null;
        script.onerror = null;
        if (removeScript && script.parentNode) script.parentNode.removeChild(script);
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
      const namespace = win.T;
      if (!namespace || typeof namespace.Map !== 'function') {
        fail('invalid_sdk', 'Tianditu script loaded but window.T.Map is missing.', namespace);
        return;
      }
      settled = true;
      cleanup(false);
      inflightLoad = null;
      resolve(namespace);
    };

    timer = setTimeout(() => {
      fail('timeout', `Tianditu SDK did not load within ${timeoutMs} ms.`);
    }, timeoutMs);

    try {
      script = doc.createElement('script');
      script.async = true;
      script.src = buildLoadUrl({ key });
      script.setAttribute('data-nearby-map-sdk', 'tianditu');
      script.onload = succeed;
      script.onerror = () => fail('script_error', 'Tianditu SDK script failed to load (network/CSP).');
      const host = doc.head || doc.body || doc.documentElement;
      host.appendChild(script);
    } catch (error) {
      fail('script_error', 'Tianditu SDK script could not be injected.', error);
    }
  });

  return inflightLoad;
}

function readNumber(candidate) {
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
}

function lngLatLiteral(lngLat) {
  if (!lngLat) return null;
  const lng = readNumber(lngLat.getLng ? lngLat.getLng() : lngLat.lng);
  const lat = readNumber(lngLat.getLat ? lngLat.getLat() : lngLat.lat);
  if (lng === null || lat === null) return null;
  return { lat, lng };
}

function pointLiteral(point) {
  if (!point) return null;
  const x = readNumber(point.getX ? point.getX() : point.x);
  const y = readNumber(point.getY ? point.getY() : point.y);
  if (x === null || y === null) return null;
  return { x, y };
}

function tilePaneOf(map) {
  try {
    const panes = map.getPanes ? map.getPanes() : null;
    if (panes && panes.tilePane) return panes.tilePane;
  } catch {
    /* pane access is optional; theme falls back to no-op */
  }
  return null;
}

/**
 * Mount a Tianditu map into `container` (the SDK-owned element).
 * @returns {Promise<any>} adapter used by src/lib/nearby/map/index.mjs
 */
export async function mount(options = {}) {
  const { sdk, container, theme = 'light', view, callbacks = {} } = options;
  if (!sdk || typeof sdk.Map !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Tianditu SDK is missing T.Map.', { provider: id, reason: 'invalid_sdk' });
  }
  if (!container) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Tianditu map container is missing.', { provider: id, reason: 'missing_container' });
  }

  const center = view && view.center ? view.center : { lat: 39.9042, lng: 116.4074 };
  const zoom = readNumber(view && view.zoom) ?? 4;
  const handlers = [];

  /** @type {any} */
  let map = null;
  try {
    map = new sdk.Map(container);
  } catch (error) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Tianditu map could not be instantiated.', { provider: id, reason: 'mount_failed', cause: error });
  }
  if (!map) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Tianditu map instance was not created.', { provider: id, reason: 'mount_failed' });
  }

  const toLngLat = ({ lat, lng }) => new sdk.LngLat(lng, lat);
  const notifyView = () => {
    try {
      callbacks.onViewChange && callbacks.onViewChange();
    } catch {
      /* rendering callbacks must never break map events */
    }
  };
  const on = (type, handler) => {
    if (typeof map.on !== 'function') return;
    map.on(type, handler);
    handlers.push([type, handler]);
  };

  let themeState = theme === 'dark' ? 'dark' : 'light';
  let manualPick = null;
  let pickHandler = null;
  let activeCell = null;

  const applyTheme = () => {
    const pane = tilePaneOf(map);
    if (pane && pane.style) {
      pane.style.filter = themeState === 'dark' ? DARK_TILE_FILTER : '';
    }
    if (container.style) {
      container.style.backgroundColor = themeState === 'dark' ? DARK_BACKGROUND : '';
    }
    container.setAttribute?.('data-map-theme', themeState);
  };

  try {
    map.centerAndZoom(toLngLat(center), zoom);
  } catch (error) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Tianditu map could not be initialized.', { provider: id, reason: 'mount_failed', cause: error });
  }

  applyTheme();
  on('load', () => applyTheme());
  on('move', notifyView);
  on('drag', notifyView);
  on('zoom', notifyView);
  on('moveend', notifyView);
  on('zoomend', notifyView);
  on('resize', notifyView);

  const detachPick = () => {
    if (pickHandler && typeof map.off === 'function') map.off('click', pickHandler);
    pickHandler = null;
  };

  return {
    provider: id,
    attribution: ATTRIBUTION,
    /** Tianditu is re-themed in place through the tile-pane CSS filter. */
    supportsThemeSwitch: true,
    getView() {
      try {
        const nextCenter = lngLatLiteral(map.getCenter && map.getCenter());
        const nextZoom = readNumber(map.getZoom && map.getZoom());
        return {
          center: nextCenter || { ...center },
          zoom: nextZoom ?? zoom,
        };
      } catch {
        return { center: { ...center }, zoom };
      }
    },
    setView(next, { animate = true } = {}) {
      const target = next && next.center ? next.center : center;
      const targetZoom = readNumber(next && next.zoom) ?? zoom;
      try {
        if (animate && typeof map.panTo === 'function') map.panTo(toLngLat(target), targetZoom);
        else map.centerAndZoom(toLngLat(target), targetZoom);
      } catch {
        /* view updates are best effort */
      }
      notifyView();
    },
    fitBounds(points, { padding = 48, maxZoom = 14 } = {}) {
      const list = Array.isArray(points) ? points.filter((point) => point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) : [];
      if (list.length === 0) return;
      try {
        if (list.length === 1) {
          map.centerAndZoom(toLngLat(list[0]), Math.min(maxZoom, 18));
        } else {
          // T.Map.setViewport keeps every point inside the view. Padding is not a
          // documented parameter of 4.0, so it is approximated by clamping zoom.
          map.setViewport(list.map((point) => toLngLat(point)));
          const currentZoom = readNumber(map.getZoom && map.getZoom());
          if (currentZoom !== null && currentZoom > maxZoom) map.setZoom(maxZoom);
        }
      } catch {
        /* fitBounds is best effort */
      }
      void padding;
      notifyView();
    },
    setTheme(nextTheme) {
      themeState = nextTheme === 'dark' ? 'dark' : 'light';
      applyTheme();
      notifyView();
    },
    setManualPickMode(enabled, onPick) {
      detachPick();
      manualPick = enabled ? onPick : null;
      if (!enabled) return;
      pickHandler = (event) => {
        if (!manualPick) return;
        const picked = lngLatLiteral(event && event.lnglat);
        if (!picked) return;
        manualPick({ lat: picked.lat, lng: picked.lng });
      };
      on('click', pickHandler);
    },
    setActiveCell(cell) {
      activeCell = cell || null;
      void activeCell;
    },
    project(point) {
      if (!point) return null;
      try {
        const pixel = map.lngLatToContainerPoint(toLngLat(point));
        return pointLiteral(pixel);
      } catch {
        return null;
      }
    },
    resize() {
      try {
        if (typeof map.checkResize === 'function') map.checkResize();
      } catch {
        /* resize is best effort */
      }
      notifyView();
    },
    destroy() {
      detachPick();
      for (const [type, handler] of handlers) {
        try {
          if (typeof map.off === 'function') map.off(type, handler);
        } catch {
          /* ignore teardown races */
        }
      }
      handlers.length = 0;
      // 天地图 4.0 has no documented dispose method. Live listeners are the
      // main leak; the controller also detaches the whole DOM subtree.
      for (const method of ['destroy', 'remove']) {
        try {
          if (typeof map[method] === 'function') {
            map[method]();
            break;
          }
        } catch {
          /* optional cleanup */
        }
      }
    },
  };
}
