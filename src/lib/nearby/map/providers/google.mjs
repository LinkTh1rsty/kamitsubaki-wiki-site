/**
 * Google Maps JavaScript API provider adapter.
 *
 * Official references (fetched 2026-11-15, see docs/nearby/map-provider-research.md):
 *   - Load the Maps JS API .../javascript/load-maps-js-api
 *       <script src="https://maps.googleapis.com/maps/api/js?key=YOUR_API_KEY&loading=async&callback=initMap">
 *   - Map color scheme .../javascript/mapcolorscheme
 *       colorScheme (LIGHT/DARK/FOLLOW_SYSTEM) is an initialization-only option.
 *   - Advanced markers .../javascript/advanced-markers/overview
 *       AdvancedMarkerElement requires a map ID; clustering is a separate
 *       @googlemaps/markerclusterer package. This adapter therefore does not
 *       depend on either: markers are DOM elements owned by index.mjs and the
 *       projection comes from google.maps.OverlayView.
 *   - Error handling .../javascript/error-handling
 *
 * Dark theme: Google has an official dark color scheme but it can only be set
 * when the map instance is created ("setting this option after the map is
 * created will have no effect"). setTheme() therefore recreates the map
 * instance; the controller keeps view/markers/selection and re-applies them.
 */

import { MapControllerError, MAP_ERROR_CODES } from '../errors.mjs';

export const id = 'google';

/** Attribution shown by the page; the SDK keeps its own logo/copyright. */
export const ATTRIBUTION = '© Google';

export const SCRIPT_ORIGIN = 'https://maps.googleapis.com/maps/api/js';

let callbackCounter = 0;
/** @type {Promise<any>|null} */
let inflightLoad = null;

export function isConfigured(params = {}) {
  const { key } = params || {};
  return typeof key === 'string' && key.trim().length > 0;
}

/**
 * Build the official direct-script-loading URL.
 * @param {{key:string, callback?:string, language?:string, region?:string}} params
 */
export function buildLoadUrl(params = {}) {
  const { key, callback, language, region } = params;
  if (!isConfigured({ key })) {
    throw new MapControllerError(MAP_ERROR_CODES.NOT_CONFIGURED, 'Google Maps requires an API key.', { provider: id, reason: 'missing_key' });
  }
  const query = new URLSearchParams();
  query.set('key', String(key).trim());
  query.set('v', 'weekly');
  query.set('loading', 'async');
  if (callback) query.set('callback', callback);
  if (language) query.set('language', language);
  if (region) query.set('region', region);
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
  return Boolean(win && win.google && win.google.maps && typeof win.google.maps.Map === 'function');
}

/**
 * Load the Google Maps JS API on demand. Resolves with the `google` namespace.
 * @param {{key:string, timeoutMs?:number, language?:string, region?:string,
 *          document?:Document, window?:Window}} options
 * @returns {Promise<any>}
 */
export async function load(options = {}) {
  const { key, timeoutMs = 8000, language, region } = options;
  const win = resolveWindow(options);
  const doc = resolveDocument(options);

  if (isSdkReady(win)) return win.google;
  if (inflightLoad) return inflightLoad;

  if (!doc || typeof doc.createElement !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Google Maps cannot load: document is not available.', { provider: id, reason: 'no_document' });
  }

  inflightLoad = new Promise((resolve, reject) => {
    let settled = false;
    /** @type {any} */
    let script = null;
    /** @type {ReturnType<typeof setTimeout>|null} */
    let timer = null;
    const callbackName = `__nearbyGoogleMapsReady${Date.now().toString(36)}${callbackCounter++}`;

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
      resolve(win.google);
    };

    timer = setTimeout(() => {
      fail('timeout', `Google Maps SDK did not load within ${timeoutMs} ms.`);
    }, timeoutMs);

    try {
      win[callbackName] = succeed;
      script = doc.createElement('script');
      script.async = true;
      script.defer = true;
      script.src = buildLoadUrl({ key, callback: callbackName, language, region });
      script.setAttribute('data-nearby-map-sdk', 'google');
      script.onload = succeed;
      script.onerror = () => fail('script_error', 'Google Maps SDK script failed to load (network/CSP/key).');
      const host = doc.head || doc.body || doc.documentElement;
      host.appendChild(script);
    } catch (error) {
      fail('script_error', 'Google Maps SDK script could not be injected.', error);
    }
  });

  return inflightLoad;
}

function toLiteral(latLng) {
  if (!latLng) return null;
  if (typeof latLng.lat === 'function' && typeof latLng.lng === 'function') {
    const lat = Number(latLng.lat());
    const lng = Number(latLng.lng());
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }
  const lat = Number(latLng.lat);
  const lng = Number(latLng.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

/**
 * Mount a Google map into `container` (the SDK-owned element).
 * @returns {Promise<any>} adapter used by src/lib/nearby/map/index.mjs
 */
export async function mount(options = {}) {
  const { sdk, container, theme = 'light', view, callbacks = {}, window: injectedWindow } = options;
  const win = injectedWindow || resolveWindow(options);
  const doc = resolveDocument(options);

  if (!sdk || !sdk.maps || typeof sdk.maps.Map !== 'function') {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Google Maps SDK is missing google.maps.Map.', { provider: id, reason: 'invalid_sdk' });
  }
  if (!container) {
    throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Google map container is missing.', { provider: id, reason: 'missing_container' });
  }

  const maps = sdk.maps;
  const events = maps.event || (win.google && win.google.maps && win.google.maps.event) || {};
  const initialCenter = view && view.center ? { lat: view.center.lat, lng: view.center.lng } : { lat: 39.9042, lng: 116.4074 };
  const initialZoom = Number.isFinite(view && view.zoom) ? view.zoom : 4;

  let themeState = theme === 'dark' ? 'dark' : 'light';
  let viewState = { center: { ...initialCenter }, zoom: initialZoom };
  /** @type {any} */
  let map = null;
  /** @type {any} */
  let host = null;
  /** @type {any} */
  let overlay = null;
  /** @type {Array<any>} */
  let mapListeners = [];
  /** @type {any} */
  let pickListener = null;
  let manualPick = null;
  let authFailureHandler = null;
  let previousAuthFailure = null;
  let destroyed = false;

  const notifyView = () => {
    if (destroyed) return;
    try {
      callbacks.onViewChange && callbacks.onViewChange();
    } catch {
      /* rendering callbacks must never break map events */
    }
  };

  const applyFallbackFilter = () => {
    const ColorScheme = maps.ColorScheme;
    const hasOfficialDark = Boolean(ColorScheme && ColorScheme.DARK);
    if (!host || !host.style) return;
    // Official dark mode is colorScheme-based; the CSS filter is only a last
    // resort for SDK builds that do not expose google.maps.ColorScheme.
    if (themeState === 'dark' && !hasOfficialDark) {
      host.style.filter = 'invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.9)';
      host.style.backgroundColor = '#0b0e13';
    } else {
      host.style.filter = '';
      host.style.backgroundColor = '';
    }
  };

  const detachPick = () => {
    if (!pickListener) return;
    try {
      if (pickListener.remove) pickListener.remove();
      else if (events.removeListener) events.removeListener(pickListener);
    } catch {
      /* ignore teardown races */
    }
    pickListener = null;
  };

  const attachPick = () => {
    if (!manualPick || !map || pickListener) return;
    pickListener = map.addListener('click', (event) => {
      const literal = toLiteral(event && event.latLng);
      if (!literal || !manualPick) return;
      manualPick(literal);
    });
  };

  const detachMapListeners = () => {
    for (const listener of mapListeners) {
      try {
        if (listener && listener.remove) listener.remove();
        else if (events.removeListener) events.removeListener(listener);
      } catch {
        /* ignore teardown races */
      }
    }
    mapListeners = [];
  };

  const destroyMap = () => {
    detachPick();
    detachMapListeners();
    try {
      if (overlay && typeof overlay.setMap === 'function') overlay.setMap(null);
    } catch {
      /* ignore teardown races */
    }
    overlay = null;
    map = null;
    if (host && host.parentNode) host.parentNode.removeChild(host);
    host = null;
  };

  const createMap = (nextTheme) => {
    themeState = nextTheme === 'dark' ? 'dark' : 'light';
    destroyMap();
    host = doc.createElement('div');
    host.className = 'nearby-map-google-canvas';
    host.style.cssText = 'position:absolute;inset:0;';
    while (container.firstChild) container.removeChild(container.firstChild);
    container.appendChild(host);

    /** @type {Record<string, any>} */
    const mapOptions = {
      center: { ...viewState.center },
      zoom: viewState.zoom,
      clickableIcons: false,
      fullscreenControl: false,
      mapTypeControl: false,
      streetViewControl: false,
      gestureHandling: 'greedy',
    };
    const ColorScheme = maps.ColorScheme;
    if (themeState === 'dark' && ColorScheme && ColorScheme.DARK) {
      mapOptions.colorScheme = ColorScheme.DARK;
    }

    try {
      map = new maps.Map(host, mapOptions);
    } catch (error) {
      throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Google map could not be instantiated.', { provider: id, reason: 'mount_failed', cause: error });
    }
    if (!map) {
      throw new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, 'Google map instance was not created.', { provider: id, reason: 'mount_failed' });
    }

    applyFallbackFilter();
    mapListeners.push(map.addListener('idle', notifyView));
    mapListeners.push(map.addListener('zoom_changed', notifyView));
    mapListeners.push(map.addListener('bounds_changed', notifyView));
    mapListeners.push(map.addListener('drag', notifyView));
    mapListeners.push(map.addListener('dragend', notifyView));

    if (typeof maps.OverlayView === 'function') {
      overlay = new maps.OverlayView();
      overlay.onAdd = () => {};
      overlay.onRemove = () => {};
      overlay.draw = () => notifyView();
      overlay.setMap(map);
    }
    attachPick();
  };

  // gm_authFailure is Google's documented-in-the-field hook for key/referrer
  // failures (it is not listed on the current Error handling page; see the
  // research doc). We chain any pre-existing handler and restore on destroy.
  const installAuthFailure = () => {
    if (!win) return;
    previousAuthFailure = win.gm_authFailure;
    authFailureHandler = () => {
      try {
        callbacks.onRuntimeError && callbacks.onRuntimeError(new MapControllerError(
          MAP_ERROR_CODES.MAP_UNAVAILABLE,
          'Google Maps authentication failed (gm_authFailure).',
          { provider: id, reason: 'auth_failure' },
        ));
      } catch {
        /* never throw from a global error hook */
      }
    };
    win.gm_authFailure = function nearbyAuthFailureHook(...args) {
      authFailureHandler();
      if (typeof previousAuthFailure === 'function') {
        try {
          previousAuthFailure.apply(this, args);
        } catch {
          /* keep the page alive */
        }
      }
    };
  };

  const removeAuthFailure = () => {
    if (!win || !authFailureHandler) return;
    if (win.gm_authFailure === authFailureHandler || (win.gm_authFailure && win.gm_authFailure.name === 'nearbyAuthFailureHook')) {
      win.gm_authFailure = previousAuthFailure;
    }
    authFailureHandler = null;
    previousAuthFailure = null;
  };

  installAuthFailure();
  createMap(themeState);

  return {
    provider: id,
    attribution: ATTRIBUTION,
    /** Google colorScheme is initialization-only, so setTheme recreates the map. */
    supportsThemeSwitch: false,
    getView() {
      try {
        const center = toLiteral(map && map.getCenter && map.getCenter());
        const zoom = map && map.getZoom ? Number(map.getZoom()) : NaN;
        if (center && Number.isFinite(zoom)) {
          viewState = { center, zoom };
          return { center: { ...center }, zoom };
        }
      } catch {
        /* fall through to cached view */
      }
      return { center: { ...viewState.center }, zoom: viewState.zoom };
    },
    setView(next, { animate = true } = {}) {
      const center = next && next.center ? { lat: next.center.lat, lng: next.center.lng } : viewState.center;
      const zoom = Number.isFinite(next && next.zoom) ? next.zoom : viewState.zoom;
      viewState = { center: { ...center }, zoom };
      try {
        if (!map) return;
        if (animate) {
          map.panTo({ ...center });
          map.setZoom(zoom);
        } else {
          map.setCenter({ ...center });
          map.setZoom(zoom);
        }
      } catch {
        /* view updates are best effort */
      }
      notifyView();
    },
    fitBounds(points, { padding = 48, maxZoom = 14 } = {}) {
      const list = Array.isArray(points) ? points.filter((point) => point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) : [];
      if (list.length === 0 || !map) return;
      try {
        if (list.length === 1) {
          viewState = { center: { ...list[0] }, zoom: Math.min(maxZoom, 18) };
          map.setCenter({ ...list[0] });
          map.setZoom(viewState.zoom);
        } else if (typeof maps.LatLngBounds === 'function') {
          const bounds = new maps.LatLngBounds();
          for (const point of list) bounds.extend(point);
          const clamp = () => {
            try {
              if (map.getZoom() > maxZoom) map.setZoom(maxZoom);
            } catch {
              /* ignore */
            }
          };
          // Register the clamp before fitBounds: fitBounds may settle asynchronously
          // in the real SDK, and must stay bounded by maxZoom in either case.
          if (events && typeof events.addListenerOnce === 'function') events.addListenerOnce(map, 'idle', clamp);
          map.fitBounds(bounds, { top: padding, right: padding, bottom: padding, left: padding });
          if (!(events && typeof events.addListenerOnce === 'function')) clamp();
        }
      } catch {
        /* fitBounds is best effort */
      }
      notifyView();
    },
    setTheme(nextTheme) {
      const normalized = nextTheme === 'dark' ? 'dark' : 'light';
      if (normalized === themeState) return;
      createMap(normalized);
      notifyView();
    },
    setManualPickMode(enabled, onPick) {
      manualPick = enabled ? onPick : null;
      detachPick();
      if (enabled) attachPick();
    },
    setActiveCell() {
      /* active-cell highlight is rendered by the shared DOM marker layer */
    },
    project(point) {
      if (!point || !overlay) return null;
      try {
        const projection = overlay.getProjection && overlay.getProjection();
        if (!projection) return null;
        const pixel = projection.fromLatLngToContainerPixel({ lat: point.lat, lng: point.lng });
        if (!pixel) return null;
        const x = Number(pixel.x);
        const y = Number(pixel.y);
        return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
      } catch {
        return null;
      }
    },
    resize() {
      try {
        if (events && typeof events.trigger === 'function' && map) events.trigger(map, 'resize');
      } catch {
        /* resize is best effort */
      }
      notifyView();
    },
    destroy() {
      destroyed = true;
      destroyMap();
      removeAuthFailure();
    },
  };
}
