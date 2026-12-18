/**
 * Shared fakes for tests/nearby-map-*.test.mjs.
 * Not a test file (the runner only picks up *.test.mjs).
 */

import { JSDOM } from 'jsdom';

export const CONTAINER_HTML = '<div data-map-container style="position:relative;width:640px;height:400px"></div>';

export function createDom(html = CONTAINER_HTML) {
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${html}</body></html>`, {
    url: 'https://wiki.example/zh/nearby/',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
  });
  return {
    dom,
    window: dom.window,
    document: dom.window.document,
    container: dom.window.document.querySelector('[data-map-container]'),
    close: () => dom.window.close(),
  };
}

export function createStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: (key) => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: (index) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Fake 天地图 4.0 SDK. The shape mirrors the documented API surface that the
 * adapter uses (Map, LngLat, events, panes, lngLatToContainerPoint).
 */
export function createTiandituSdk(win) {
  const instances = [];
  const calls = { constructed: 0, removed: 0 };

  class LngLat {
    constructor(lng, lat) {
      this.lng = lng;
      this.lat = lat;
    }
    getLng() {
      return this.lng;
    }
    getLat() {
      return this.lat;
    }
  }

  class TiandituMap {
    constructor(element) {
      if (!element) throw new Error('fake T.Map requires a container');
      this.element = element;
      this.center = { lat: 0, lng: 0 };
      this.zoom = 2;
      this.listeners = new Map();
      this.panes = { tilePane: win.document.createElement('div') };
      this.panes.tilePane.className = 'tdt-tile-pane';
      element.appendChild(this.panes.tilePane);
      this.viewport = null;
      this.resizeCalls = 0;
      this.removed = false;
      instances.push(this);
      calls.constructed += 1;
    }
    on(type, handler) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(handler);
      return this;
    }
    off(type, handler) {
      this.listeners.get(type)?.delete(handler);
      return this;
    }
    emit(type, payload = {}) {
      const event = { type, target: this, ...payload };
      for (const handler of [...(this.listeners.get(type) || [])]) handler(event);
    }
    listenerCount() {
      let total = 0;
      for (const set of this.listeners.values()) total += set.size;
      return total;
    }
    centerAndZoom(lngLat, zoom) {
      this.center = { lat: lngLat.lat, lng: lngLat.lng };
      this.zoom = zoom;
      this.emit('load');
      this.emit('moveend');
      this.emit('zoomend');
    }
    panTo(lngLat, zoom) {
      this.center = { lat: lngLat.lat, lng: lngLat.lng };
      if (Number.isFinite(zoom)) this.zoom = zoom;
      this.emit('moveend');
      this.emit('zoomend');
    }
    setZoom(zoom) {
      this.zoom = zoom;
      this.emit('zoomend');
    }
    setViewport(lngLats) {
      this.viewport = lngLats.map((item) => ({ lat: item.lat, lng: item.lng }));
      this.emit('moveend');
    }
    getCenter() {
      const center = this.center;
      return {
        lat: center.lat,
        lng: center.lng,
        getLat: () => center.lat,
        getLng: () => center.lng,
      };
    }
    getZoom() {
      return this.zoom;
    }
    lngLatToContainerPoint(lngLat) {
      return {
        x: 200 + (lngLat.lng - this.center.lng) * 1000,
        y: 150 - (lngLat.lat - this.center.lat) * 1000,
      };
    }
    getPanes() {
      return this.panes;
    }
    checkResize() {
      this.resizeCalls += 1;
    }
    remove() {
      this.removed = true;
      calls.removed += 1;
    }
  }

  return {
    sdk: { Map: TiandituMap, LngLat },
    instances,
    calls,
  };
}

/**
 * Fake Google Maps JS API (`google.maps.*` subset used by the adapter).
 */
export function createGoogleSdk(win) {
  const calls = { maps: [], removedListeners: [], authFailures: 0 };

  class LatLngBounds {
    constructor() {
      this.points = [];
    }
    extend(point) {
      this.points.push({ ...point });
      return this;
    }
  }

  class OverlayView {
    constructor() {
      this.map = null;
      this.projection = {
        fromLatLngToContainerPixel: ({ lat, lng }) => ({
          x: 240 + (lng - 0) * 1000,
          y: 180 - (lat - 0) * 1000,
        }),
      };
    }
    setMap(map) {
      this.map = map;
      if (map) {
        this.onAdd?.();
        this.draw?.();
      }
    }
    getProjection() {
      return this.map ? this.projection : null;
    }
  }

  class GMap {
    constructor(element, options = {}) {
      this.element = element;
      this.options = options;
      this.center = { ...(options.center || { lat: 0, lng: 0 }) };
      this.zoom = Number.isFinite(options.zoom) ? options.zoom : 2;
      this.ownListeners = new Map();
      this.pickClicks = 0;
      calls.maps.push(this);
    }
    addListener(type, handler) {
      if (!this.ownListeners.has(type)) this.ownListeners.set(type, new Set());
      this.ownListeners.get(type).add(handler);
      const listener = {
        type,
        handler,
        remove: () => {
          this.ownListeners.get(type)?.delete(handler);
          calls.removedListeners.push(type);
        },
      };
      return listener;
    }
    emit(type, payload = {}) {
      for (const handler of [...(this.ownListeners.get(type) || [])]) handler(payload);
    }
    listenerCount() {
      let total = 0;
      for (const set of this.ownListeners.values()) total += set.size;
      return total;
    }
    setCenter(center) {
      this.center = { lat: center.lat, lng: center.lng };
      this.emit('idle');
    }
    panTo(center) {
      this.center = { lat: center.lat, lng: center.lng };
      this.emit('idle');
    }
    setZoom(zoom) {
      this.zoom = zoom;
      this.emit('zoom_changed');
      this.emit('idle');
    }
    getCenter() {
      const center = this.center;
      return { lat: () => center.lat, lng: () => center.lng, toJSON: () => ({ ...center }) };
    }
    getZoom() {
      return this.zoom;
    }
    fitBounds(bounds, padding) {
      this.fitBoundsArgs = { bounds, padding };
      this.zoom = 13;
      this.emit('idle');
    }
  }

  const event = {
    removeListener: (listener) => listener?.remove?.(),
    addListenerOnce: (map, type, handler) => {
      const listener = map.addListener(type, (...args) => {
        listener.remove();
        handler(...args);
      });
      return listener;
    },
    trigger: (map, type) => map.emit(type),
  };

  const google = {
    maps: {
      Map: GMap,
      OverlayView,
      LatLngBounds,
      ColorScheme: { DARK: 'DARK', LIGHT: 'LIGHT', FOLLOW_SYSTEM: 'FOLLOW_SYSTEM' },
      event,
    },
  };

  return { google, calls };
}

function normalizeLngLat(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) return { lng: Number(value[0]), lat: Number(value[1]) };
  if (typeof value.getLng === 'function') return { lng: Number(value.getLng()), lat: Number(value.getLat()) };
  return { lng: Number(value.lng), lat: Number(value.lat) };
}

/**
 * Fake AMap JS API 2.0 (`AMap.*` subset used by the adapter).
 * Records exactly which coordinates the adapter hands to the SDK, so tests can
 * assert that GCJ-02 stays inside the adapter.
 */
export function createAmapSdk() {
  const instances = [];
  const calls = { constructed: 0, destroyed: 0, styles: [], projections: [] };

  class LngLat {
    constructor(lng, lat) {
      this.lng = lng;
      this.lat = lat;
    }
    getLng() {
      return this.lng;
    }
    getLat() {
      return this.lat;
    }
  }

  class Pixel {
    constructor(x, y) {
      this.x = x;
      this.y = y;
    }
    getX() {
      return this.x;
    }
    getY() {
      return this.y;
    }
  }

  class Bounds {
    constructor(southWest, northEast) {
      this.southWest = normalizeLngLat(southWest);
      this.northEast = normalizeLngLat(northEast);
    }
  }

  class AmapMap {
    constructor(element, options = {}) {
      if (!element) throw new Error('fake AMap.Map requires a container');
      this.element = element;
      this.options = options;
      this.center = normalizeLngLat(options.center) || { lng: 0, lat: 0 };
      this.zoom = Number.isFinite(options.zoom) ? options.zoom : 4;
      this.mapStyle = options.mapStyle;
      this.listeners = new Map();
      this.destroyed = false;
      this.resizeCalls = 0;
      this.bounds = null;
      instances.push(this);
      calls.constructed += 1;
    }
    on(type, handler) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(handler);
      return this;
    }
    off(type, handler) {
      this.listeners.get(type)?.delete(handler);
      return this;
    }
    emit(type, payload = {}) {
      const event = { type, target: this, ...payload };
      for (const handler of [...(this.listeners.get(type) || [])]) handler(event);
    }
    listenerCount() {
      let total = 0;
      for (const set of this.listeners.values()) total += set.size;
      return total;
    }
    setZoomAndCenter(zoom, center, immediately) {
      this.zoom = zoom;
      this.center = normalizeLngLat(center);
      this.lastImmediately = immediately;
      this.emit('moveend');
      this.emit('zoomend');
    }
    setCenter(center) {
      this.center = normalizeLngLat(center);
      this.emit('moveend');
    }
    setZoom(zoom) {
      this.zoom = zoom;
      this.emit('zoomend');
    }
    getCenter() {
      const center = this.center;
      return {
        lng: center.lng,
        lat: center.lat,
        getLng: () => center.lng,
        getLat: () => center.lat,
      };
    }
    getZoom() {
      return this.zoom;
    }
    setBounds(bounds) {
      this.bounds = bounds;
      this.zoom = 13;
      this.emit('moveend');
    }
    setMapStyle(style) {
      this.mapStyle = style;
      calls.styles.push(style);
    }
    lngLatToContainer(lngLat) {
      const point = normalizeLngLat(lngLat);
      calls.projections.push(point);
      return new Pixel(320 + (point.lng - this.center.lng) * 1000, 240 - (point.lat - this.center.lat) * 1000);
    }
    resize() {
      this.resizeCalls += 1;
    }
    destroy() {
      this.destroyed = true;
      calls.destroyed += 1;
    }
  }

  return {
    sdk: { Map: AmapMap, LngLat, Pixel, Bounds },
    instances,
    calls,
  };
}

export async function waitFor(predicate, { attempts = 100, delay = 5 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  throw new Error('condition was not met in time');
}
