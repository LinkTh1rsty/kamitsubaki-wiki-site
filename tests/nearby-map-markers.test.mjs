import test from 'node:test';
import assert from 'node:assert/strict';

import { createMapController } from '../src/lib/nearby/map/index.mjs';import {
  createDom,
  createGoogleSdk,
  createStorage,
  createTiandituSdk,
  waitFor,
} from './nearby-map-support.mjs';

const FIXED_NOW = () => new Date(2026, 10, 15, 12, 30, 0);
const VIEW = { center: { lat: 31.2304, lng: 121.4737 }, zoom: 11 };

const POINTS = [
  {
    id: 'u1',
    displayName: 'Kaf',
    avatarUrl: 'https://cdn.example.test/kaf.png',
    online: true,
    center: { lat: 31.24, lng: 121.48 },
    cell: 'c1',
    distanceM: 120,
  },
  {
    id: 'u2',
    displayName: '理芽',
    avatarUrl: '',
    online: false,
    center: { lat: 31.3, lng: 121.5 },
    cell: 'c2',
    distanceM: 900,
  },
  {
    id: 'self',
    displayName: '我',
    avatarUrl: '/avatar/me.png',
    online: true,
    isSelf: true,
    center: { lat: 31.22, lng: 121.46 },
    cell: 'c3',
  },
];

const CLUSTERS = [
  { cell: 'c1', center: { lat: 31.24, lng: 121.48 }, count: 2, onlineCount: 1, ids: ['u1', 'u9'] },
];

async function setupTianditu({ theme = 'light' } = {}) {
  const sandbox = createDom();
  const fake = createTiandituSdk(sandbox.window);
  const controller = await createMapController({
    container: sandbox.container,
    document: sandbox.document,
    window: sandbox.window,
    storage: createStorage(),
    timeoutMs: 300,
    now: FIXED_NOW,
    view: VIEW,
    theme,
    labels: {
      offline: '离线',
      online: '在线',
      self: '你',
      cluster: (count) => `${count} 位用户`,
    },
    providers: [{ id: 'tianditu', key: 'tdt-key', load: async () => fake.sdk }],
  });
  return {
    sandbox,
    fake,
    controller,
    close() {
      controller.destroy();
      sandbox.close();
    },
  };
}

function queryByUser(overlay, id) {
  return overlay.querySelector(`[data-marker-kind="user"][data-nearby-user-id="${id}"]`);
}

test('markers stack above the SDK layers and the container keeps its own styling', async () => {
  const context = await setupTianditu();
  try {
    const { container } = context.sandbox;
    const canvas = container.querySelector('.nearby-map-canvas');
    const overlay = container.querySelector('[data-nearby-map-overlay]');
    assert.equal(canvas.style.zIndex, '0', 'the canvas isolates SDK z-indexes');
    assert.ok(Number(overlay.style.zIndex) > 0);
    // nearby.css styles [data-map-attribution] as the corner badge.
    assert.equal(container.hasAttribute('data-map-attribution'), false);
  } finally {
    context.close();
  }
});

test('markers render avatar circles, grayscale offline badge, self label, cluster count and dedupe', async () => {
  const context = await setupTianditu();
  const { controller, sandbox } = context;
  try {
    controller.renderMarkers({ points: POINTS, clusters: CLUSTERS, selectedId: 'u2', selfId: 'self' });
    const overlay = sandbox.container.querySelector('[data-nearby-map-overlay]');
    assert.ok(overlay, 'marker overlay exists');

    const users = [...overlay.querySelectorAll('[data-marker-kind="user"]')];
    const clusters = [...overlay.querySelectorAll('[data-marker-kind="cluster"]')];
    assert.equal(users.length, 2, 'u1 is aggregated into the c1 cluster');
    assert.equal(clusters.length, 1);
    assert.equal(queryByUser(overlay, 'u1'), null);
    assert.ok(queryByUser(overlay, 'self'), 'self marker is never hidden by clustering');
    assert.ok(queryByUser(overlay, 'u2'));

    const offline = queryByUser(overlay, 'u2');
    assert.equal(offline.tagName, 'BUTTON', 'markers are focusable DOM buttons');
    assert.equal(offline.classList.contains('nearby-map-marker--offline'), true);
    assert.match(offline.getAttribute('aria-label'), /离线/);
    assert.equal(offline.getAttribute('data-map-marker'), '', 'UI stylesheet hook attribute');
    assert.equal(offline.getAttribute('data-online'), 'false');
    assert.equal(offline.querySelector('[data-offline-label]').hidden, false);
    assert.equal(offline.querySelector('[data-offline-label]').textContent, '离线');
    assert.match(offline.querySelector('.nearby-map-marker-avatar').style.filter, /grayscale/);
    assert.equal(offline.querySelector('.nearby-map-marker-initials').textContent, '理芽');
    assert.equal(offline.querySelector('.nearby-map-marker-initials').hidden, false);
    assert.equal(offline.querySelector('.nearby-map-marker-avatar-image').hidden, true);
    assert.equal(offline.getAttribute('aria-pressed'), 'true', 'selectedId drives aria-pressed');
    assert.equal(offline.classList.contains('nearby-map-marker--selected'), true);

    const self = queryByUser(overlay, 'self');
    assert.equal(self.classList.contains('nearby-map-marker--self'), true);
    assert.equal(self.querySelector('.nearby-map-marker-self').hidden, false);
    assert.equal(self.querySelector('.nearby-map-marker-self').textContent, '你');
    assert.equal(self.querySelector('[data-self-label]').hidden, false);
    assert.match(self.getAttribute('aria-label'), /你/);
    assert.equal(self.querySelector('.nearby-map-marker-avatar-image').getAttribute('src'), '/avatar/me.png');
    assert.match(self.style.transform, /translate\(-50%, -50%\) translate\(/);
    assert.equal(self.style.visibility, 'visible');

    const cluster = clusters[0];
    assert.match(cluster.getAttribute('aria-label'), /2 位用户/);
    assert.equal(cluster.querySelector('.nearby-map-cluster-count').textContent, '2');
    assert.equal(cluster.classList.contains('nearby-map-cluster--online'), true);
    assert.equal(cluster.dataset.clusterCell, 'c1');

    const events = [];
    sandbox.container.addEventListener('nearby-map-user-select', (event) => events.push(['user', event.detail]));
    sandbox.container.addEventListener('nearby-map-cluster-select', (event) => events.push(['cluster', event.detail]));
    queryByUser(overlay, 'u2').click();
    cluster.click();
    assert.deepEqual(events[0], ['user', { id: 'u2', cell: 'c2', self: false }]);
    assert.equal(events[1][0], 'cluster');
    assert.equal(events[1][1].cell, 'c1');
    assert.equal(events[1][1].count, 2);
    assert.deepEqual(events[1][1].ids, ['u1', 'u9']);

    // The page keys its own card off selfId ('self'), while the self point may
    // carry the account id: the select detail must be normalized to 'self'.
    queryByUser(overlay, 'self').click();
    assert.deepEqual(events[2], ['user', { id: 'self', cell: 'c3', self: true }]);

    // Stale markers are removed when the data set shrinks.
    controller.renderMarkers({ points: [POINTS[2]], clusters: [], selfId: 'self' });
    assert.equal(queryByUser(overlay, 'u2'), null);
    assert.equal(overlay.querySelectorAll('[data-marker-kind="cluster"]').length, 0);
  } finally {
    context.close();
  }
});

test('self marker select detail is normalized to selfId even when the point carries the account id', async () => {
  const context = await setupTianditu();
  const { controller, sandbox } = context;
  try {
    controller.renderMarkers({
      points: [{
        id: 'viewer-42',
        displayName: '我',
        online: true,
        isSelf: true,
        avatarUrl: '/avatar/me.png',
        center: { lat: 31.22, lng: 121.46 },
        cell: 'c3',
      }],
      clusters: [],
      selfId: 'self',
    });
    const overlay = sandbox.container.querySelector('[data-nearby-map-overlay]');
    const details = [];
    sandbox.container.addEventListener('nearby-map-user-select', (event) => details.push(event.detail));
    queryByUser(overlay, 'viewer-42').click();
    assert.deepEqual(details, [{ id: 'self', cell: 'c3', self: true }]);
  } finally {
    context.close();
  }
});

test('setActiveCell highlights the matching cluster and clears cleanly', async () => {
  const context = await setupTianditu();
  const { controller, sandbox } = context;
  try {
    controller.renderMarkers({ points: POINTS, clusters: CLUSTERS });
    const overlay = sandbox.container.querySelector('[data-nearby-map-overlay]');
    const cluster = overlay.querySelector('[data-marker-kind="cluster"]');
    controller.setActiveCell('c1');
    assert.equal(cluster.classList.contains('nearby-map-cluster--active'), true);
    assert.equal(cluster.getAttribute('aria-pressed'), 'true');
    controller.setActiveCell(null);
    assert.equal(cluster.classList.contains('nearby-map-cluster--active'), false);
    assert.equal(cluster.getAttribute('aria-pressed'), 'false');
  } finally {
    context.close();
  }
});

test('Tianditu dark theme filters only the tile pane; the marker overlay stays untouched', async () => {
  const context = await setupTianditu();
  const { controller, fake, sandbox } = context;
  try {
    controller.renderMarkers({ points: [POINTS[2]], clusters: [] });
    controller.setTheme('dark');
    const overlay = sandbox.container.querySelector('[data-nearby-map-overlay]');
    const tilePane = fake.instances[0].panes.tilePane;
    assert.match(tilePane.style.filter, /invert\(1\)/, 'basemap tiles get the CSS filter');
    assert.equal(overlay.style.filter, '', 'markers must not be filtered');
    assert.equal(overlay.contains(tilePane), false);
    assert.equal(tilePane.contains(overlay), false);
    assert.equal(sandbox.container.getAttribute('data-map-theme'), 'dark');
    assert.equal(sandbox.container.querySelector('[data-nearby-map-root]').classList.contains('nearby-map-root--dark'), true);
    assert.equal(overlay.querySelectorAll('[data-marker-kind="user"]').length, 1);

    controller.setTheme('light');
    assert.equal(tilePane.style.filter, '');
    assert.equal(sandbox.container.getAttribute('data-map-theme'), 'light');
  } finally {
    context.close();
  }
});

test('Google dark theme uses the official colorScheme and recreates the map with state preserved', async () => {
  const sandbox = createDom();
  const fake = createGoogleSdk(sandbox.window);
  try {
    const controller = await createMapController({
      container: sandbox.container,
      document: sandbox.document,
      window: sandbox.window,
      storage: createStorage(),
      timeoutMs: 300,
      now: FIXED_NOW,
      view: VIEW,
      theme: 'light',
      providers: [{ id: 'google', key: 'g-key', load: async () => fake.google }],
    });
    controller.renderMarkers({ points: [POINTS[2]], clusters: [], selfId: 'self' });
    controller.setView({ center: { lat: 22.5431, lng: 114.0579 }, zoom: 12 }, { animate: false });

    assert.equal(fake.calls.maps.length, 1);
    assert.equal(fake.calls.maps[0].options.colorScheme, undefined);

    controller.setTheme('dark');
    assert.equal(fake.calls.maps.length, 2, 'colorScheme is initialization-only, so the map is rebuilt');
    assert.equal(fake.calls.maps[1].options.colorScheme, 'DARK');
    assert.deepEqual(controller.getView(), { center: { lat: 22.5431, lng: 114.0579 }, zoom: 12 });
    assert.ok(sandbox.container.querySelector('[data-marker-kind="user"]'), 'markers survive the rebuild');

    controller.setTheme('light');
    assert.equal(fake.calls.maps.length, 3);
    assert.equal(fake.calls.maps[2].options.colorScheme, undefined);
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('manual pick mode forwards coordinate clicks only while enabled', async () => {
  const context = await setupTianditu();
  const { controller, fake } = context;
  try {
    const picks = [];
    controller.setManualPickMode(true, (point) => picks.push(point));
    fake.instances[0].emit('click', { lnglat: { lng: 120.123, lat: 30.456 } });
    assert.deepEqual(picks, [{ lat: 30.456, lng: 120.123 }]);
    controller.setManualPickMode(false);
    fake.instances[0].emit('click', { lnglat: { lng: 121, lat: 31 } });
    assert.equal(picks.length, 1);
  } finally {
    context.close();
  }
});

test('setView and fitBounds drive the provider view and clamp the max zoom', async () => {
  const context = await setupTianditu();
  const { controller, fake } = context;
  try {
    controller.setView({ center: { lat: 35.6762, lng: 139.6503 }, zoom: 9 }, { animate: false });
    assert.deepEqual(fake.instances[0].center, { lat: 35.6762, lng: 139.6503 });
    assert.equal(fake.instances[0].zoom, 9);

    controller.fitBounds([{ lat: 31.1, lng: 121.1 }], { maxZoom: 14 });
    assert.equal(fake.instances[0].zoom, 14);

    controller.fitBounds([
      { lat: 31.1, lng: 121.1 },
      { lat: 31.4, lng: 121.6 },
    ], { maxZoom: 13 });
    assert.deepEqual(fake.instances[0].viewport, [
      { lat: 31.1, lng: 121.1 },
      { lat: 31.4, lng: 121.6 },
    ]);

    controller.fitBounds([]);
    assert.equal(fake.instances[0].viewport.length, 2, 'empty fits are a no-op');
  } finally {
    context.close();
  }
});

test('Google fitBounds applies padding and clamps maxZoom on idle', async () => {
  const sandbox = createDom();
  const fake = createGoogleSdk(sandbox.window);
  try {
    const controller = await createMapController({
      container: sandbox.container,
      document: sandbox.document,
      window: sandbox.window,
      storage: createStorage(),
      timeoutMs: 300,
      now: FIXED_NOW,
      view: VIEW,
      providers: [{ id: 'google', key: 'g-key', load: async () => fake.google }],
    });
    const map = fake.calls.maps[0];
    controller.fitBounds([{ lat: 31.1, lng: 121.1 }, { lat: 31.3, lng: 121.4 }], { padding: 24, maxZoom: 12 });
    assert.deepEqual(map.fitBoundsArgs.padding, { top: 24, right: 24, bottom: 24, left: 24 });
    assert.equal(map.fitBoundsArgs.bounds.points.length, 2);
    assert.equal(map.zoom, 12, 'clamped to maxZoom');
    assert.equal(controller.getView().zoom, 12);
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

test('destroy cleans DOM, provider listeners and the Google auth hook', async () => {
  const context = await setupTianditu();
  const { controller, fake, sandbox } = context;
  try {
    controller.renderMarkers({ points: POINTS, clusters: CLUSTERS });
    controller.destroy();
    assert.equal(sandbox.container.querySelector('[data-nearby-map-root]'), null);
    assert.equal(fake.instances[0].removed, true);
    assert.equal(fake.instances[0].listenerCount(), 0, 'provider event listeners are detached');
    assert.equal(controller.ready, false);
    assert.doesNotThrow(() => {
      controller.renderMarkers({ points: POINTS, clusters: CLUSTERS });
      controller.setView(VIEW);
      controller.setTheme('dark');
      controller.setActiveCell('c1');
    });
  } finally {
    context.close();
  }

  const googleSandbox = createDom();
  const googleFake = createGoogleSdk(googleSandbox.window);
  try {
    const controller = await createMapController({
      container: googleSandbox.container,
      document: googleSandbox.document,
      window: googleSandbox.window,
      storage: createStorage(),
      timeoutMs: 300,
      now: FIXED_NOW,
      view: VIEW,
      providers: [{ id: 'google', key: 'g-key', load: async () => googleFake.google }],
    });
    assert.equal(typeof googleSandbox.window.gm_authFailure, 'function');
    controller.destroy();
    assert.equal(googleSandbox.window.gm_authFailure, undefined, 'destroy restores the page global');
    assert.equal(googleFake.calls.maps[0].listenerCount(), 0);
  } finally {
    googleSandbox.close();
  }
});

test('a runtime auth failure switches provider and preserves view/theme/markers/selection', async () => {
  const sandbox = createDom();
  const googleFake = createGoogleSdk(sandbox.window);
  const tiandituFake = createTiandituSdk(sandbox.window);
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
      view: VIEW,
      theme: 'light',
      providers: [
        { id: 'google', key: 'g-key', load: async () => googleFake.google },
        { id: 'tianditu', key: 'tdt-key', load: async () => tiandituFake.sdk },
      ],
      onProviderChange: (change) => switches.push(change),
      onMapError: (error) => errors.push(error),
    });

    switchView(controller);
    controller.renderMarkers({
      points: [
        { id: 'u2', displayName: '理芽', online: false, avatarUrl: '', center: { lat: 31.3, lng: 121.5 }, cell: 'c2' },
        { id: 'self', displayName: '我', online: true, isSelf: true, avatarUrl: '/avatar/me.png', center: { lat: 31.22, lng: 121.46 }, cell: 'c3' },
      ],
      clusters: [{ cell: 'c1', center: { lat: 31.24, lng: 121.48 }, count: 3, onlineCount: 2, ids: ['a', 'b', 'c'] }],
      selectedId: 'u2',
      selfId: 'self',
    });
    controller.setActiveCell('c1');
    controller.setTheme('dark');

    assert.equal(controller.provider, 'google');
    sandbox.window.gm_authFailure('referer blocked');
    await waitFor(() => controller.provider === 'tianditu');

    assert.deepEqual(switches.at(-1), { id: 'tianditu', previousId: 'google', reason: 'runtime_error' });
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'provider_failed', 'a successful runtime switch must not look terminal to the page');
    assert.equal(errors[0].provider, 'google');
    assert.equal(sandbox.container.dataset.mapProvider, 'tianditu');
    assert.deepEqual(controller.getView().center, { lat: 22.3, lng: 114.2 });
    assert.equal(controller.getView().zoom, 13);
    assert.equal(tiandituFake.instances.length, 1);
    assert.deepEqual(tiandituFake.instances[0].center, { lat: 22.3, lng: 114.2 });
    assert.equal(tiandituFake.instances[0].zoom, 13);

    const overlay = sandbox.container.querySelector('[data-nearby-map-overlay]');
    assert.equal(overlay.querySelectorAll('[data-marker-kind="user"]').length, 2);
    assert.equal(overlay.querySelectorAll('[data-marker-kind="cluster"]').length, 1);
    const offline = queryByUser(overlay, 'u2');
    assert.equal(offline.classList.contains('nearby-map-marker--offline'), true);
    assert.equal(offline.classList.contains('nearby-map-marker--selected'), true);
    assert.equal(overlay.querySelector('[data-marker-kind="cluster"]').classList.contains('nearby-map-cluster--active'), true);
    assert.equal(sandbox.container.getAttribute('data-map-theme'), 'dark');
    assert.match(tiandituFake.instances[0].panes.tilePane.style.filter, /invert\(1\)/);
    assert.deepEqual(storage.dump(), {});
    controller.destroy();
  } finally {
    sandbox.close();
  }
});

function switchView(controller) {
  controller.setView({ center: { lat: 22.3, lng: 114.2 }, zoom: 13 }, { animate: false });
}
