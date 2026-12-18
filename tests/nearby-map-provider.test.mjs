import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_MARKER_LABELS,
  DEFAULT_TIMEOUT_MS,
  MAP_PROVIDERS,
  MapControllerError,
  createMapController,
} from '../src/lib/nearby/map/index.mjs';
import * as tianditu from '../src/lib/nearby/map/providers/tianditu.mjs';
import * as google from '../src/lib/nearby/map/providers/google.mjs';
import { createDom, createGoogleSdk, createStorage, createTiandituSdk } from './nearby-map-support.mjs';

const VIEW = { center: { lat: 31.2304, lng: 121.4737 }, zoom: 11 };

function baseOptions(sandbox, overrides = {}) {
  return {
    container: sandbox.container,
    document: sandbox.document,
    window: sandbox.window,
    storage: createStorage(),
    timeoutMs: 200,
    view: VIEW,
    ...overrides,
  };
}

test('provider order and timeout constant are part of the contract', () => {
  assert.deepEqual([...MAP_PROVIDERS], ['amap', 'google', 'tianditu']);
  assert.equal(Object.isFrozen(MAP_PROVIDERS), true);
  assert.equal(DEFAULT_TIMEOUT_MS, 8000);
  assert.equal(DEFAULT_MARKER_LABELS.cluster(3), '3', 'cluster label is language-neutral unless the page overrides it');
});

test('Tianditu load URL is official, HTTPS and key-encoded; keys are validated', () => {
  assert.equal(tianditu.isConfigured({ key: 'abc' }), true);
  assert.equal(tianditu.isConfigured({ key: '   ' }), false);
  assert.equal(tianditu.isConfigured({}), false);
  assert.equal(
    tianditu.buildLoadUrl({ key: 'a b&c' }),
    'https://api.tianditu.gov.cn/api?v=4.0&tk=a%20b%26c',
  );
  assert.throws(() => tianditu.buildLoadUrl({ key: '' }), (error) => error.code === 'not_configured');
  assert.equal(tianditu.ATTRIBUTION, '© 天地图');
});

test('Google load URL uses loading=async, v=weekly, callback and key restrictions params', () => {
  assert.equal(google.isConfigured({ key: 'abc' }), true);
  assert.equal(google.isConfigured({ key: '' }), false);
  const url = new URL(google.buildLoadUrl({ key: 'k&1', callback: 'initCb', language: 'zh-CN', region: 'CN' }));
  assert.equal(url.origin + url.pathname, 'https://maps.googleapis.com/maps/api/js');
  assert.equal(url.searchParams.get('key'), 'k&1');
  assert.equal(url.searchParams.get('v'), 'weekly');
  assert.equal(url.searchParams.get('loading'), 'async');
  assert.equal(url.searchParams.get('callback'), 'initCb');
  assert.equal(url.searchParams.get('language'), 'zh-CN');
  assert.equal(url.searchParams.get('region'), 'CN');
  assert.throws(() => google.buildLoadUrl({ key: '' }), (error) => error.code === 'not_configured');
  assert.equal(google.ATTRIBUTION, '© Google');
});

test('Tianditu SDK load times out with a structured error and removes its script tag', async () => {
  const sandbox = createDom();
  try {
    await assert.rejects(
      tianditu.load({ key: 'test-key', timeoutMs: 40, document: sandbox.document, window: sandbox.window }),
      (error) => {
        assert.equal(error.code, 'map_unavailable');
        assert.equal(error.provider, 'tianditu');
        assert.equal(error.reason, 'timeout');
        return true;
      },
    );
    assert.equal(sandbox.document.querySelectorAll('script[data-nearby-map-sdk="tianditu"]').length, 0);
  } finally {
    sandbox.close();
  }
});

test('Google SDK load times out, cleans its callback global and script tag', async () => {
  const sandbox = createDom();
  try {
    await assert.rejects(
      google.load({ key: 'test-key', timeoutMs: 40, document: sandbox.document, window: sandbox.window }),
      (error) => {
        assert.equal(error.code, 'map_unavailable');
        assert.equal(error.provider, 'google');
        assert.equal(error.reason, 'timeout');
        return true;
      },
    );
    assert.equal(sandbox.document.querySelectorAll('script[data-nearby-map-sdk="google"]').length, 0);
    assert.deepEqual(
      Object.getOwnPropertyNames(sandbox.window).filter((name) => name.startsWith('__nearbyGoogleMapsReady')),
      [],
    );
  } finally {
    sandbox.close();
  }
});

test('the first configured provider is used and no second SDK is loaded', async () => {
  const sandbox = createDom();
  try {
    const tiandituSdk = createTiandituSdk(sandbox.window);
    let googleLoadCalls = 0;
    const controller = await createMapController(baseOptions(sandbox, {
      providers: [
        { id: 'tianditu', key: 'tdt-key', load: async () => tiandituSdk.sdk },
        {
          id: 'google',
          key: 'g-key',
          load: async () => {
            googleLoadCalls += 1;
            return createGoogleSdk(sandbox.window).google;
          },
        },
      ],
    }));

    assert.equal(controller.provider, 'tianditu');
    assert.equal(controller.ready, true);
    assert.equal(controller.attribution, '© 天地图');
    assert.equal(googleLoadCalls, 0, 'the second SDK must not be loaded while the first provider works');
    assert.equal(tiandituSdk.instances.length, 1);
    assert.equal(sandbox.container.dataset.mapProvider, 'tianditu');
    assert.ok(sandbox.container.querySelector('[data-nearby-map-root]'));
    assert.deepEqual(controller.getView(), VIEW);
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('only the configured provider is loaded (Google-only deployment)', async () => {
  const sandbox = createDom();
  try {
    const googleSdk = createGoogleSdk(sandbox.window);
    const controller = await createMapController(baseOptions(sandbox, {
      providers: [{ id: 'google', key: 'g-key', load: async () => googleSdk.google }],
    }));
    assert.equal(controller.provider, 'google');
    assert.equal(controller.attribution, '© Google');
    assert.equal(googleSdk.calls.maps.length, 1);
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('the configured provider order is respected (Google-first test configuration)', async () => {
  const sandbox = createDom();
  try {
    const googleSdk = createGoogleSdk(sandbox.window);
    const tiandituSdk = createTiandituSdk(sandbox.window);
    const controller = await createMapController(baseOptions(sandbox, {
      providers: [
        { id: 'google', key: 'g-key', load: async () => googleSdk.google },
        { id: 'tianditu', key: 'tdt-key', load: async () => tiandituSdk.sdk },
      ],
    }));
    assert.equal(controller.provider, 'google');
    assert.equal(tiandituSdk.instances.length, 0);
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('a failing Tianditu load falls back to Google, reports the switch without persisting a failure', async () => {
  const sandbox = createDom();
  try {
    const googleSdk = createGoogleSdk(sandbox.window);
    const storage = createStorage();
    const errors = [];
    const switches = [];
    const controller = await createMapController(baseOptions(sandbox, {
      storage,
      providers: [
        {
          id: 'tianditu',
          key: 'tdt-key',
          load: async () => {
            throw new MapControllerError('map_unavailable', 'tianditu script failed', { provider: 'tianditu', reason: 'script_error' });
          },
        },
        { id: 'google', key: 'g-key', load: async () => googleSdk.google },
      ],
      onMapError: (error) => errors.push(error),
      onProviderChange: (change) => switches.push(change),
    }));

    assert.equal(controller.provider, 'google');
    assert.equal(switches.length, 1);
    assert.deepEqual(switches[0], { id: 'google', previousId: 'tianditu', reason: 'fallback' });
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'provider_failed', 'intermediate failures must not look terminal to the page');
    assert.equal(errors[0].provider, 'tianditu');
    assert.ok(errors.every((error) => error.code !== 'map_unavailable'));
    assert.deepEqual(storage.dump(), {});
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('manual provider switching loads only the chosen SDK, preserves view and retries a failed provider', async () => {
  const sandbox = createDom();
  try {
    const googleSdk = createGoogleSdk(sandbox.window);
    const tiandituSdk = createTiandituSdk(sandbox.window);
    const loads = [];
    const switches = [];
    const errors = [];
    let online = false;
    const controller = await createMapController(baseOptions(sandbox, {
      provider:'google',
      providers:[
        {id:'tianditu',key:'tdt',load:async()=>{
          loads.push('tianditu');
          if (!online) throw Error('temporary network failure');
          return tiandituSdk.sdk;
        }},
        {id:'google',key:'google',load:async()=>{loads.push('google');return googleSdk.google;}},
      ],
      onProviderChange:change=>switches.push(change),
      onMapError:error=>errors.push(error),
    }));
    assert.deepEqual(loads,['google']);
    const view={center:{lat:35,lng:139},zoom:9};
    controller.setView(view,{animate:false});
    controller.renderMarkers({points:[{id:'point',center:view.center,displayName:'Observer'}]});
    assert.equal(await controller.switchProvider('tianditu'),false);
    assert.equal(controller.ready,true,'a failed manual target must keep the healthy map usable');
    assert.equal(controller.provider,'google');
    assert.equal(googleSdk.calls.maps.length,1,'the working instance is not destroyed before the target SDK loads');
    assert.deepEqual(controller.getView(),view);
    assert.ok(sandbox.container.querySelector('[data-map-marker]'));
    assert.equal(errors.length,1);
    assert.equal(errors[0].code,'provider_failed');
    assert.equal(errors[0].provider,'tianditu');
    online=true;
    assert.equal(await controller.switchProvider('tianditu'),true);
    assert.deepEqual(loads,['google','tianditu','tianditu']);
    assert.deepEqual(controller.getView(),view);
    assert.equal(controller.attribution,'© 天地图');
    assert.ok(sandbox.container.querySelector('[data-map-marker]'));
    assert.equal(switches.at(-1).id,'tianditu');
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('a target that loads but fails to mount restores the previous map instance', async () => {
  const sandbox = createDom();
  try {
    const googleSdk = createGoogleSdk(sandbox.window);
    const tiandituSdk = createTiandituSdk(sandbox.window);
    const loads = [];
    const switches = [];
    const errors = [];
    let googleSdkReady = false;
    const controller = await createMapController(baseOptions(sandbox, {
      provider: 'tianditu',
      providers: [
        { id: 'tianditu', key: 'tdt', load: async () => { loads.push('tianditu'); return tiandituSdk.sdk; } },
        { id: 'google', key: 'g-key', load: async () => {
          loads.push('google');
          // The SDK script "loads" but exposes no usable Map constructor yet.
          return googleSdkReady ? googleSdk.google : {};
        } },
      ],
      onProviderChange: change => switches.push(change),
      onMapError: error => errors.push(error),
    }));
    const view = { center: { lat: 35, lng: 139 }, zoom: 9 };
    controller.setView(view, { animate: false });
    controller.renderMarkers({ points: [{ id: 'point', center: view.center, displayName: 'Observer' }] });
    assert.equal(await controller.switchProvider('google'), false);
    assert.equal(controller.ready, true, 'the previous instance is restored after a mount failure');
    assert.equal(controller.provider, 'tianditu');
    assert.equal(tiandituSdk.instances.length, 2, 'the old instance was torn down and the provider remounted');
    assert.deepEqual(controller.getView(), view);
    assert.ok(sandbox.container.querySelector('[data-map-marker]'));
    const failure = errors.find(error => error.provider === 'google');
    assert.ok(failure, 'the failed target is reported through onMapError');
    assert.equal(failure.code, 'provider_failed');
    assert.ok(switches.some(change => change.reason === 'restore' && change.id === 'tianditu'));
    assert.ok(!errors.some(error => error.code === 'map_unavailable'), 'a recoverable switch must not look terminal');
    googleSdkReady = true;
    assert.equal(await controller.switchProvider('google'), true);
    assert.equal(controller.provider, 'google');
    assert.deepEqual(controller.getView(), view);
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('Google waits for the async callback after script onload and keeps the script', async () => {
  const {window,document,close} = createDom();
  try {
    const loading=google.load({key:'test',window,document,timeoutMs:150});
    const script=document.querySelector('script[data-nearby-map-sdk="google"]');
    script.onload();
    await new Promise(resolve=>setTimeout(resolve,5));
    window.google=createGoogleSdk(window).google;
    window[new URL(script.src).searchParams.get('callback')]();
    await loading;
    assert.equal(script.isConnected,true);
  } finally {
    close();
  }
});

test('when every configured provider fails the controller throws map_unavailable', async () => {
  const sandbox = createDom();
  try {
    const errors = [];
    await assert.rejects(
      createMapController(baseOptions(sandbox, {
        providers: [
          { id: 'tianditu', key: 'tdt-key', load: async () => { throw new Error('tianditu offline'); } },
          { id: 'google', key: 'g-key', load: async () => { throw new Error('google offline'); } },
        ],
        onMapError: (error) => errors.push(error),
      })),
      (error) => {
        assert.equal(error instanceof MapControllerError, true);
        assert.equal(error.code, 'map_unavailable');
        assert.deepEqual(error.providersTried, ['tianditu', 'google']);
        assert.deepEqual(error.skippedProviders, []);
        assert.equal(error.cause && error.cause.code, 'map_unavailable');
        return true;
      },
    );
    assert.equal(errors.length, 2);
    assert.ok(errors.every((error) => error.code === 'provider_failed'));
    assert.equal(sandbox.container.querySelector('[data-nearby-map-root]'), null, 'failed mount must not leave a fake map behind');
  } finally {
    sandbox.close();
  }
});

test('no configured key throws not_configured and never injects a map', async () => {
  const sandbox = createDom();
  try {
    await assert.rejects(
      createMapController(baseOptions(sandbox, {
        providers: [{ id: 'tianditu', key: '' }, { id: 'google', key: '  ' }, { id: 'mapbox', key: 'x' }],
      })),
      (error) => {
        assert.equal(error.code, 'not_configured');
        assert.equal(error.name, 'MapControllerError');
        return true;
      },
    );
    assert.equal(sandbox.container.childElementCount, 0);
    assert.equal(sandbox.container.dataset.mapProvider, undefined);
  } finally {
    sandbox.close();
  }
});

test('unknown provider ids are ignored while a known configured provider still works', async () => {
  const sandbox = createDom();
  try {
    const googleSdk = createGoogleSdk(sandbox.window);
    const controller = await createMapController(baseOptions(sandbox, {
      providers: [
        { id: 'mapbox', key: 'x' },
        { id: 'google', key: 'g-key', load: async () => googleSdk.google },
      ],
    }));
    assert.equal(controller.provider, 'google');
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('a hanging custom loader is bounded by the controller timeout', async () => {
  const sandbox = createDom();
  try {
    const startedAt = Date.now();
    await assert.rejects(
      createMapController(baseOptions(sandbox, {
        timeoutMs: 20,
        providers: [
          { id: 'tianditu', key: 'tdt-key', load: () => new Promise(() => {}) },
          { id: 'google', key: 'g-key', load: () => new Promise(() => {}) },
        ],
      })),
      (error) => {
        assert.equal(error.code, 'map_unavailable');
        assert.deepEqual(error.providersTried, ['tianditu', 'google']);
        return true;
      },
    );
    assert.ok(Date.now() - startedAt < 3000, 'timeout must not wait for the 8s default');
  } finally {
    sandbox.close();
  }
});
