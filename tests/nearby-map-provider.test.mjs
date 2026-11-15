import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_MARKER_LABELS,
  DEFAULT_TIMEOUT_MS,
  MAP_PROVIDERS,
  MapControllerError,
  createMapController,
  failedProviderStorageKey,
  localDateStamp,
} from '../src/lib/nearby/map/index.mjs';
import * as tianditu from '../src/lib/nearby/map/providers/tianditu.mjs';
import * as google from '../src/lib/nearby/map/providers/google.mjs';
import { createDom, createGoogleSdk, createStorage, createTiandituSdk } from './nearby-map-support.mjs';

const FIXED_NOW = () => new Date(2026, 10, 15, 12, 30, 0); // 2026-11-15 local
const TODAY = '2026-11-15';
const VIEW = { center: { lat: 31.2304, lng: 121.4737 }, zoom: 11 };

function baseOptions(sandbox, overrides = {}) {
  return {
    container: sandbox.container,
    document: sandbox.document,
    window: sandbox.window,
    storage: createStorage(),
    timeoutMs: 200,
    now: FIXED_NOW,
    view: VIEW,
    ...overrides,
  };
}

test('provider order, timeout constant and storage-key format are part of the contract', () => {
  assert.deepEqual([...MAP_PROVIDERS], ['amap', 'google', 'tianditu']);
  assert.equal(Object.isFrozen(MAP_PROVIDERS), true);
  assert.equal(DEFAULT_TIMEOUT_MS, 8000);
  assert.equal(localDateStamp(new Date(2026, 0, 2, 23, 59, 0)), '2026-01-02');
  assert.equal(failedProviderStorageKey('tianditu', new Date(2026, 10, 15)), 'nearby-map-provider-failed:tianditu:2026-11-15');
  assert.equal(failedProviderStorageKey('google', new Date(2026, 10, 15)), 'nearby-map-provider-failed:google:2026-11-15');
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

test('a failing Tianditu load falls back to Google, reports the switch and records the failure', async () => {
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
    assert.deepEqual(storage.dump(), { 'nearby-map-provider-failed:tianditu:2026-11-15': '1' });
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('a provider that failed earlier today is not retried on the same day', async () => {
  const sandbox = createDom();
  try {
    const googleSdk = createGoogleSdk(sandbox.window);
    const storage = createStorage({ 'nearby-map-provider-failed:tianditu:2026-11-15': '1' });
    let tiandituLoadCalls = 0;
    const controller = await createMapController(baseOptions(sandbox, {
      storage,
      providers: [
        {
          id: 'tianditu',
          key: 'tdt-key',
          load: async () => {
            tiandituLoadCalls += 1;
            return createTiandituSdk(sandbox.window).sdk;
          },
        },
        { id: 'google', key: 'g-key', load: async () => googleSdk.google },
      ],
    }));

    assert.equal(tiandituLoadCalls, 0, 'sessionStorage failure memo must skip the provider for the rest of the day');
    assert.equal(controller.provider, 'google');
    controller.destroy();

    // A fresh controller later the same day (e.g. the page retry button) also
    // skips Tianditu instead of flip-flopping between providers.
    const retry = await createMapController(baseOptions(sandbox, {
      storage,
      providers: [
        { id: 'tianditu', key: 'tdt-key', load: async () => { tiandituLoadCalls += 1; return createTiandituSdk(sandbox.window).sdk; } },
        { id: 'google', key: 'g-key', load: async () => createGoogleSdk(sandbox.window).google },
      ],
    }));
    assert.equal(tiandituLoadCalls, 0);
    assert.equal(retry.provider, 'google');
    retry.destroy();
  } finally {
    sandbox.close();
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
