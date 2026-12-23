import test from 'node:test';
import assert from 'node:assert/strict';

import { MAP_PROVIDERS, createMapController } from '../src/lib/nearby/map/index.mjs';
import * as amap from '../src/lib/nearby/map/providers/amap.mjs';
import { gcj02ToWgs84, isInsideChina, wgs84ToGcj02 } from '../src/lib/nearby/map/coords.mjs';
import { createAmapSdk, createDom, createGoogleSdk, createStorage } from './nearby-map-support.mjs';

const FIXED_NOW = () => new Date(2026, 10, 15, 20, 30, 0);
const WGS_BEIJING = { lat: 39.9087, lng: 116.3975 };
const WGS_SHANGHAI = { lat: 31.2304, lng: 121.4737 };
const WGS_VIEW = { center: { ...WGS_SHANGHAI }, zoom: 11 };

function approx(actual, expected, tolerance = 1e-6, label = '') {
  assert.ok(Number.isFinite(actual), `${label}: expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual} (tolerance ${tolerance})`);
}

function approxPoint(actual, expected, tolerance = 1e-6, label = '') {
  approx(actual.lat, expected.lat, tolerance, `${label} lat`);
  approx(actual.lng, expected.lng, tolerance, `${label} lng`);
}

function metersBetween(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const radius = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

test('provider catalogue includes AMap, and WGS84 <-> GCJ-02 round-trips inside China', () => {
  assert.deepEqual([...MAP_PROVIDERS], ['amap', 'google', 'tianditu']);
  assert.equal(isInsideChina(WGS_BEIJING.lat, WGS_BEIJING.lng), true);
  assert.equal(isInsideChina(35.6762, 139.6503), false, 'Tokyo is outside the GCJ-02 box');

  const gcj = wgs84ToGcj02(WGS_SHANGHAI);
  const offset = metersBetween(WGS_SHANGHAI, gcj);
  assert.ok(offset > 100 && offset < 2000, `urban China offset should be a few hundred metres, got ${offset}`);

  const back = gcj02ToWgs84(gcj);
  approxPoint(back, WGS_SHANGHAI, 1e-7, 'round-trip');
  approxPoint(wgs84ToGcj02(WGS_BEIJING), wgs84ToGcj02(WGS_BEIJING), 0, 'deterministic');

  // Outside China both conversions are the identity (AMap still works abroad).
  assert.deepEqual(wgs84ToGcj02({ lat: 35.6762, lng: 139.6503 }), { lat: 35.6762, lng: 139.6503 });
  assert.deepEqual(gcj02ToWgs84({ lat: 35.6762, lng: 139.6503 }), { lat: 35.6762, lng: 139.6503 });

  // Inputs are never mutated.
  const source = { lat: 30.2741, lng: 120.1551 };
  wgs84ToGcj02(source);
  assert.deepEqual(source, { lat: 30.2741, lng: 120.1551 });

  assert.throws(() => wgs84ToGcj02({ lat: Number.NaN, lng: 0 }), TypeError);
  assert.throws(() => gcj02ToWgs84({ lat: 91, lng: 200 }), TypeError);
});

test('AMap load URL, security config and validation follow the official loading guide', async () => {
  assert.equal(amap.ATTRIBUTION, '© 高德地图');
  assert.equal(amap.isConfigured({ key: 'k' }), true);
  assert.equal(amap.isConfigured({ key: '' }), false);
  assert.throws(() => amap.buildLoadUrl({ key: '' }), (error) => error.code === 'not_configured');

  const url = new URL(amap.buildLoadUrl({ key: 'a b&c', callback: 'initAmap' }));
  assert.equal(url.origin + url.pathname, 'https://webapi.amap.com/maps');
  assert.equal(url.searchParams.get('v'), '2.0');
  assert.equal(url.searchParams.get('key'), 'a b&c');
  assert.equal(url.searchParams.get('callback'), 'initAmap');

  const sandbox = createDom();
  try {
    sandbox.window.fetch = async () => ({ status: 503 });
    await assert.rejects(
      amap.load({ key: 'only-key', timeoutMs: 40, document: sandbox.document, window: sandbox.window }),
      (error) => {
        assert.equal(error.code, 'map_unavailable');
        assert.equal(error.provider, 'amap');
        assert.equal(error.reason, 'proxy_unavailable');
        return true;
      },
    );
    assert.equal(sandbox.window._AMapSecurityConfig, undefined, 'no partial security config for invalid credentials');
    assert.equal(sandbox.document.querySelectorAll('script[data-nearby-map-sdk="amap"]').length, 0);

    // The security config must be installed BEFORE the script, and the timeout
    // must clean up both the script tag and the global callback.
    const appended = [];
    const head = sandbox.document.head;
    const originalAppend = head.appendChild.bind(head);
    sandbox.window.fetch = async (url, options) => {
      assert.equal(url.pathname, '/_AMapService/_ready');
      assert.equal(url.searchParams.get('key'), 'k');
      assert.equal(options.credentials, 'omit');
      return { status: 204 };
    };
    sandbox.window._AMapSecurityConfig = { securityJsCode: 'legacy' };
    head.appendChild = (node) => {
      if (node.tagName === 'SCRIPT') {
        assert.deepEqual(sandbox.window._AMapSecurityConfig, { serviceHost: `${sandbox.window.location.origin}/_AMapService` });
        appended.push(node.getAttribute('src'));
      }
      return originalAppend(node);
    };
    await assert.rejects(
      amap.load({ key: 'k', timeoutMs: 40, document: sandbox.document, window: sandbox.window }),
      (error) => error.reason === 'timeout',
    );
    head.appendChild = originalAppend;
    assert.equal(appended.length, 1);
    assert.match(appended[0], /v=2\.0/);
    assert.match(appended[0], /key=k/);
    assert.match(appended[0], /callback=__nearbyAmapReady/);
    assert.equal(sandbox.document.querySelectorAll('script[data-nearby-map-sdk="amap"]').length, 0);
    assert.deepEqual(
      Object.getOwnPropertyNames(sandbox.window).filter((name) => name.startsWith('__nearbyAmapReady')),
      [],
    );

    // An SDK already loaded with the same-origin proxy can be reused.
    sandbox.window.AMap = { Map: function FakeMap() {} };
    const loaded = await amap.load({ key: 'k', document: sandbox.document, window: sandbox.window });
    assert.equal(loaded, sandbox.window.AMap);
    assert.equal(sandbox.window._AMapSecurityConfig.securityJsCode, undefined);
  } finally {
    sandbox.close();
  }
});

test('AMap controller converts WGS84 to GCJ-02 at the SDK boundary and keeps WGS84 outside', async () => {
  const sandbox = createDom();
  const amapFake = createAmapSdk();
  let captured = null;
  let googleLoadCalls = 0;
  try {
    const controller = await createMapController({
      container: sandbox.container,
      document: sandbox.document,
      window: sandbox.window,
      storage: createStorage(),
      timeoutMs: 300,
      now: FIXED_NOW,
      view: WGS_VIEW,
      theme: 'dark',
      labels: { offline: '离线', online: '在线', self: '你', cluster: (count) => `${count} 位用户` },
      providers: [
        {
          id: 'amap',
          key: 'amap-key',
          load: async (params) => {
            captured = params;
            return amapFake.sdk;
          },
        },
        {
          id: 'google',
          key: 'google-key',
          load: async () => {
            googleLoadCalls += 1;
            return createGoogleSdk(sandbox.window).google;
          },
        },
      ],
    });

    assert.equal(controller.provider, 'amap');
    assert.equal(controller.attribution, '© 高德地图');
    assert.equal(googleLoadCalls, 0, 'only one SDK is loaded');
    assert.equal(captured.key, 'amap-key');
    assert.equal(sandbox.container.dataset.mapProvider, 'amap');

    const map = amapFake.instances[0];
    assert.equal(map.options.mapStyle, 'amap://styles/dark');
    assert.equal(map.options.zoom, WGS_VIEW.zoom);
    approxPoint(map.options.center, wgs84ToGcj02(WGS_SHANGHAI), 1e-9, 'initial AMap center is GCJ-02');

    approxPoint(controller.getView().center, WGS_SHANGHAI, 1e-6, 'controller view is WGS84');
    assert.equal(controller.getView().zoom, WGS_VIEW.zoom);

    controller.renderMarkers({
      points: [{ id: 'u1', displayName: 'Kaf', online: true, center: WGS_BEIJING, cell: 'c1' }],
      clusters: [],
      selfId: 'self',
    });
    assert.equal(amapFake.calls.projections.length, 1);
    approxPoint(amapFake.calls.projections[0], wgs84ToGcj02(WGS_BEIJING), 1e-9, 'projection input is GCJ-02');

    // Event names as fired by the real 2.0 SDK while a pan or zoom is still running.
    for (const type of ['mapmove', 'dragging', 'zoomchange']) {
      const before = amapFake.calls.projections.length;
      map.emit(type);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.ok(amapFake.calls.projections.length > before, `${type} keeps markers on the map`);
    }
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('AMap setView/fitBounds/theme/manual pick/destroy preserve WGS84 and convert internally', async () => {
  const sandbox = createDom();
  const amapFake = createAmapSdk();
  try {
    const controller = await createMapController({
      container: sandbox.container,
      document: sandbox.document,
      window: sandbox.window,
      storage: createStorage(),
      timeoutMs: 300,
      now: FIXED_NOW,
      view: WGS_VIEW,
      theme: 'light',
      providers: [{ id: 'amap', key: 'amap-key', load: async () => amapFake.sdk }],
    });
    const map = amapFake.instances[0];

    const target = { lat: 22.5431, lng: 114.0579 };
    controller.setView({ center: target, zoom: 13 }, { animate: false });
    approxPoint(map.center, wgs84ToGcj02(target), 1e-9, 'setView converts to GCJ-02');
    assert.equal(map.lastImmediately, true, 'animate:false disables the AMap transition');
    assert.equal(map.zoom, 13);
    approxPoint(controller.getView().center, target, 1e-6, 'getView converts back to WGS84');

    const gcjTarget = wgs84ToGcj02(target);
    assert.ok(Math.abs(controller.getView().center.lng - gcjTarget.lng) > 1e-4, 'GCJ-02 must not leak into the view state');

    // fitBounds converts all points first, then clamps the resulting zoom.
    controller.fitBounds(
      [{ lat: 31.1, lng: 121.1 }, { lat: 31.4, lng: 121.6 }],
      { maxZoom: 12 },
    );
    const converted = [{ lat: 31.1, lng: 121.1 }, { lat: 31.4, lng: 121.6 }].map((point) => wgs84ToGcj02(point));
    const minLng = Math.min(...converted.map((point) => point.lng));
    const maxLng = Math.max(...converted.map((point) => point.lng));
    const minLat = Math.min(...converted.map((point) => point.lat));
    const maxLat = Math.max(...converted.map((point) => point.lat));
    approx(map.bounds.southWest.lng, minLng, 1e-9, 'bounds sw lng');
    approx(map.bounds.southWest.lat, minLat, 1e-9, 'bounds sw lat');
    approx(map.bounds.northEast.lng, maxLng, 1e-9, 'bounds ne lng');
    approx(map.bounds.northEast.lat, maxLat, 1e-9, 'bounds ne lat');
    assert.equal(map.zoom, 12, 'fitBounds clamps to maxZoom');

    // Theme uses the official AMap built-in dark style, no map recreation.
    controller.setTheme('dark');
    assert.equal(map.mapStyle, 'amap://styles/dark');
    controller.setTheme('light');
    assert.equal(map.mapStyle, 'amap://styles/normal');
    assert.equal(amapFake.instances.length, 1);

    // Manual pick callbacks hand WGS84 to the page, never GCJ-02.
    const picks = [];
    controller.setManualPickMode(true, (point) => picks.push(point));
    const gcjPick = wgs84ToGcj02({ lat: 30.2741, lng: 120.1551 });
    map.emit('click', { lnglat: new amapFake.sdk.LngLat(gcjPick.lng, gcjPick.lat) });
    assert.equal(picks.length, 1);
    approxPoint(picks[0], { lat: 30.2741, lng: 120.1551 }, 1e-6, 'manual pick');
    controller.setManualPickMode(false);
    map.emit('click', { lnglat: new amapFake.sdk.LngLat(gcjPick.lng, gcjPick.lat) });
    assert.equal(picks.length, 1, 'disabled pick mode detaches the click listener');

    controller.destroy();
    assert.equal(map.destroyed, true);
    assert.equal(map.listenerCount(), 0);
    assert.equal(sandbox.container.querySelector('[data-nearby-map-root]'), null);
    assert.doesNotThrow(() => {
      controller.setView(WGS_VIEW);
      controller.setTheme('dark');
      controller.renderMarkers({ points: [], clusters: [] });
    });
  } finally {
    sandbox.close();
  }
});

test('unavailable AMap service falls back to Google (CN order)', async () => {
  const sandbox = createDom();
  sandbox.window.fetch = async () => ({ status: 503 });
  const googleFake = createGoogleSdk(sandbox.window);
  const storage = createStorage();
  const switches = [];
  const errors = [];
  try {
    const controller = await createMapController({
      container: sandbox.container,
      document: sandbox.document,
      window: sandbox.window,
      storage,
      timeoutMs: 300,
      now: FIXED_NOW,
      view: WGS_VIEW,
      theme: 'dark',
      providers: [
        { id: 'amap', key: 'amap-key' },
        { id: 'google', key: 'google-key', load: async () => googleFake.google },
      ],
      onProviderChange: (change) => switches.push(change),
      onMapError: (error) => errors.push(error),
    });

    assert.equal(controller.provider, 'google');
    assert.deepEqual(switches, [{ id: 'google', previousId: 'amap', reason: 'fallback' }]);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'provider_failed');
    assert.equal(errors[0].provider, 'amap');
    assert.equal(errors[0].reason, 'proxy_unavailable');
    assert.deepEqual(storage.dump(), {});
    assert.equal(googleFake.calls.maps[0].options.colorScheme, 'DARK', 'theme survives the fallback');
    approxPoint(controller.getView().center, WGS_SHANGHAI, 1e-6);
    controller.destroy();

    // Next controller the same day skips AMap entirely.
    let amapLoadCalls = 0;
    const retry = await createMapController({
      container: sandbox.container,
      document: sandbox.document,
      window: sandbox.window,
      storage,
      timeoutMs: 300,
      now: FIXED_NOW,
      view: WGS_VIEW,
      providers: [
        { id: 'amap', key: 'amap-key', load: async () => { amapLoadCalls += 1; return createAmapSdk().sdk; } },
        { id: 'google', key: 'google-key', load: async () => createGoogleSdk(sandbox.window).google },
      ],
    });
    assert.equal(amapLoadCalls, 1);
    assert.equal(retry.provider, 'amap');
    retry.destroy();
  } finally {
    sandbox.close();
  }
});

test('overseas preference order (Google first) never loads AMap', async () => {
  const sandbox = createDom();
  const googleFake = createGoogleSdk(sandbox.window);
  let amapLoadCalls = 0;
  try {
    const controller = await createMapController({
      container: sandbox.container,
      document: sandbox.document,
      window: sandbox.window,
      storage: createStorage(),
      timeoutMs: 300,
      now: FIXED_NOW,
      view: WGS_VIEW,
      providers: [
        { id: 'google', key: 'google-key', load: async () => googleFake.google },
        { id: 'amap', key: 'amap-key', load: async () => { amapLoadCalls += 1; return createAmapSdk().sdk; } },
      ],
    });
    assert.equal(controller.provider, 'google');
    assert.equal(amapLoadCalls, 0);
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('AMap waits for the late SDK callback and retains the successfully loaded script', async () => {
  const {window,document,close}=createDom();
  try {
    window.fetch=async()=>({status:204});
    const loading=amap.load({key:'late',window,document,timeoutMs:150});
    await new Promise(resolve=>setTimeout(resolve,0));
    const script=document.querySelector('script[data-nearby-map-sdk="amap"]');
    script.onload();
    await new Promise(resolve=>setTimeout(resolve,5));
    window.AMap={Map:function Map(){}};
    window[new URL(script.src).searchParams.get('callback')]();
    assert.equal(await loading,window.AMap);
    assert.equal(script.isConnected,true);
  } finally {close();}
});
