import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { nearbyCopy } from '../src/lib/nearbyCopy.mjs';
import { encodeGeohash } from '../src/lib/nearby/geohash.mjs';
import { createTiandituSdk } from './nearby-map-support.mjs';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const bundle = await build({
  entryPoints: ['src/scripts/nearbyPage.js'],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  logLevel: 'silent',
});

const copy = nearbyCopy('en');
const raw = { latitude: 31.2304, longitude: 121.4737 };
const cell = encodeGeohash(raw.latitude, raw.longitude, 7);
const center = { lat: 31.230697631835938, lng: 121.47377014160156 };

function fixture() {
  return `<!doctype html><html><body>
  <div class="nearby-page" data-nearby data-locale="en" data-api-base="" data-tianditu-key="" data-google-maps-key=""
       data-copy='${JSON.stringify(copy).replace(/'/g, '&#39;')}' data-panel-expanded="false">
    <div class="nearby-toolbar">
      <div data-radius-group role="group">
        <button type="button" data-radius="100" aria-pressed="false">100m</button>
        <button type="button" data-radius="500" aria-pressed="false">500m</button>
        <button type="button" data-radius="1000" aria-pressed="true">1km</button>
        <button type="button" data-radius="10000" aria-pressed="false">10km</button>
      </div>
      <button type="button" data-nearest>Closest user</button>
      <button type="button" data-recenter>Recenter</button>
      <div data-map-source>
        <button data-map-source-toggle aria-expanded="false"><span data-map-source-label>Auto</span></button>
        <div data-map-source-options hidden>
          <button data-provider-option="auto" aria-pressed="true">Auto</button>
          <button data-provider-option="google" aria-pressed="false">Google Maps</button>
        </div>
      </div>
      <label data-nearby-online-only><input type="checkbox" data-online-only><span>Online only</span></label>
      <span data-global-online><strong data-global-online-count>—</strong></span>
      <span data-scope-online><strong data-scope-online-count>—</strong></span>
      <button type="button" data-open-share-manager>Location sharing</button>
    </div>
    <div class="nearby-layout">
      <section class="nearby-map-panel">
        <div data-map-container role="application" tabindex="0"></div>
        <div data-map-status data-state="loading">Loading map…</div>
        <button type="button" data-map-retry hidden>Retry map</button>
        <div data-map-attribution></div>
        <div data-map-unavailable hidden><h2>Map service unavailable</h2><p data-map-unavailable-note></p><button type="button" data-map-retry-inline>Retry</button><button type="button" data-map-auto-inline hidden>Switch back to auto</button></div>
      </section>
      <aside class="nearby-side-panel" data-expanded="false">
        <button type="button" data-panel-toggle aria-expanded="false" aria-controls="nearby-panel-body"><span data-panel-toggle-label>Expand</span></button>
        <div data-panel-body id="nearby-panel-body">
          <div class="nearby-panel-head"><h2>Nearby users</h2><p data-result-count></p><p data-online-count></p></div>
          <div data-nearest-result hidden></div>
          <div data-status-loading hidden></div>
          <div data-status-location hidden></div>
          <div data-status-empty hidden></div>
          <div data-status-error hidden></div>
          <ul data-list role="list"></ul>
          <div class="nearby-panel-meta"><span data-presence-sync data-sync-state="syncing">Syncing…</span><time data-sync-time></time><span data-dev-badge hidden>DEV</span></div>
          <p data-dev-note hidden></p>
        </div>
      </aside>
      <button type="button" data-panel-toggle-mobile aria-expanded="false" aria-controls="nearby-panel-body"><span data-panel-toggle-mobile-label>Expand</span></button>
    </div>
    <p data-live role="status" aria-live="polite"></p>
    <section data-manual-picker hidden><h3>Pick manually</h3><p data-manual-hint></p><div><button type="button" data-manual-confirm hidden>Use this area</button><button type="button" data-manual-cancel>Cancel</button></div></section>
    <dialog data-consent-dialog>
      <button type="button" data-dialog-close>Close</button>
      <h2>Share a blurred location?</h2><p>Consent</p>
      <div class="nearby-dialog-actions"><button type="button" data-consent-decline>Not now</button><button type="button" data-consent-agree>Allow</button></div>
    </dialog>
    <dialog data-user-card><button type="button" data-user-card-close>Close</button><div data-user-card-body></div></dialog>
    <dialog data-share-manager>
      <button type="button" data-share-manager-close>Close</button>
      <div data-share-status></div>
      <dl><dt>Current</dt><dd data-share-current-cell></dd><dt>Source</dt><dd data-share-current-source></dd><dt>Accuracy</dt><dd data-share-current-accuracy></dd><dt>Updated</dt><dd><time data-share-current-updated></time></dd></dl>
      <div class="nearby-dialog-actions"><button type="button" data-share-update>Update</button><button type="button" data-share-manual>Manual</button><button type="button" data-share-stop>Stop</button></div>
    </dialog>
  </div></body></html>`;
}

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

function createPage({ list, deferGeolocation = false, mapKeys = null } = {}) {
  const calls = [];
  const geoCalls = [];
  const dom = new JSDOM(fixture(), { url: 'https://kamitsubaki.wiki/en/nearby/', runScripts: 'outside-only', pretendToBeVisual: true });
  const window = dom.window;
  if (mapKeys) {
    const root = window.document.querySelector('[data-nearby]');
    for (const [attr, value] of Object.entries(mapKeys)) root.dataset[attr] = value;
  }
  window.Headers = Headers;
  window.Request = Request;
  window.Response = Response;
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.isSecureContext = true;
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
  window.HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.fetch = async (input, options = {}) => {
    const parsed = new URL(String(input), 'https://kamitsubaki.wiki');
    const path = parsed.pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, search: parsed.search, method: options.method || 'GET', body });
    if (path === '/api/nearby/me') {
      return response({
        viewer: { id: 'u1', displayName: 'Alice', avatarUrl: null },
        share: null,
        consent: { granted: false, version: null, updatedAt: null },
        presence: { onlineSession: false },
        globalOnline: 2,
        config: { consentVersion: 'v1', radiusOptions: [100, 500, 1000, 10000], defaultRadius: 1000, heartbeatSeconds: 30, presenceTimeoutSeconds: 90 },
        development: false,
      });
    }
    if (path === '/api/nearby/consent') {
      return response({ consent: { granted: Boolean(body?.granted), version: 'v1', updatedAt: new Date().toISOString() } });
    }
    if (path === '/api/nearby/share') {
      return response({
        share: {
          cell,
          center,
          accuracyM: 40,
          source: 'device',
          consentVersion: 'v1',
          updatedAt: new Date().toISOString(),
          profile: { displayName: 'Alice', avatarUrl: null },
        },
      });
    }
    if (path === '/api/nearby/list') {
      return response({
        items: list || [{
          id: 'u2',
          displayName: 'Bob',
          avatarUrl: null,
          online: false,
          cell,
          center,
          accuracyM: 80,
          source: 'device',
          updatedAt: new Date().toISOString(),
          distanceM: 40,
          approximate: true,
          isSelf: false,
        }],
        total: 1,
        truncated: false,
        radius: 1000,
        scope: { center, cell },
        onlineCount: 0,
        globalOnline: 2,
        serverTime: new Date().toISOString(),
        presenceTimeoutSeconds: 90,
      });
    }
    if (path === '/api/nearby/nearest') {
      return response({
        item: {
          id: 'u3', displayName: 'Carol', avatarUrl: null, online: false, cell, center,
          accuracyM: 80, source: 'manual', updatedAt: new Date().toISOString(), distanceM: 7000, approximate: true, isSelf: false,
        },
        outsideRadius: true,
        radius: 1000,
        reason: null,
        onlineCount: 0,
        globalOnline: 2,
        serverTime: new Date().toISOString(),
      });
    }
    if (path === '/api/nearby/presence/heartbeat' || path === '/api/nearby/presence/end') return response({ ok: true });
    return response({ error: { code: 'not_found' } }, 404);
  };
  Object.defineProperty(window.navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition(success, failure, options) {
        geoCalls.push({ success, failure, options });
        if (!deferGeolocation) success({ coords: { ...raw, accuracy: 42 } });
      },
    },
  });
  window.eval(bundle.outputFiles[0].text);
  return { dom, window, calls, geoCalls };
}

const tick = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));

test('a location result arriving after sign-out is discarded without a share request', async () => {
  const { dom, window, geoCalls, calls } = createPage({ deferGeolocation: true });
  try {
    await tick(400);
    window.document.querySelector('[data-consent-agree]').click();
    await tick();
    assert.equal(geoCalls.length, 1);
    window.dispatchEvent(new window.CustomEvent('kamitsubaki-account-state', { detail: { viewer: null } }));
    geoCalls[0].success({ coords: { ...raw, accuracy: 42 } });
    await tick();
    assert.equal(calls.some(({ path, method }) => path === '/api/nearby/share' && method === 'PUT'), false);
    assert.match(window.document.querySelector('[data-status-location]').textContent, /sign in/i);
  } finally {
    dom.window.close();
  }
});

test('no location request happens before the separate site consent is granted', async () => {
  const { dom, window, geoCalls, calls } = createPage();
  try {
    await tick(400);
    assert.equal(geoCalls.length, 0, 'geolocation must not be requested on load');
    const consent = window.document.querySelector('[data-consent-dialog]');
    assert.ok(consent.hasAttribute('open'), 'consent dialog opens for a first visit');
    assert.equal(window.document.querySelector('[data-map-unavailable]').hidden, false, 'without a key the map fallback is visible');
  } finally {
    dom.window.close();
  }
});

test('consent -> geolocation -> blurred share -> list renders without a raw coordinate', async () => {
  const { dom, window, calls, geoCalls } = createPage();
  try {
    await tick(400);
    window.document.querySelector('[data-consent-agree]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(250);
    assert.equal(geoCalls.length, 1);
    assert.equal(geoCalls[0].options.enableHighAccuracy, false);
    const consentCall = calls.find((call) => call.path === '/api/nearby/consent' && call.method === 'POST');
    assert.ok(consentCall, 'site consent is posted separately');
    const shareCall = calls.find((call) => call.path === '/api/nearby/share' && call.method === 'PUT');
    assert.ok(shareCall, 'blurred share is uploaded');
    assert.equal(shareCall.body.cell, cell);
    assert.ok(!('latitude' in shareCall.body));
    assert.ok(!('longitude' in shareCall.body));
    assert.ok(!('lat' in shareCall.body));
    assert.ok(!('lng' in shareCall.body));
    assert.equal(shareCall.body.accuracyM, 42);

    const listCall = calls.find((call) => call.path === '/api/nearby/list');
    assert.ok(listCall, 'list is fetched after sharing');
    assert.match(listCall.search, /radius=1000/);
    const item = window.document.querySelector('[data-user-id="u2"]');
    assert.ok(item, 'list item is rendered');
    assert.equal(item.dataset.online, 'false');
    assert.ok(item.querySelector('[data-offline-label]'));
    assert.match(item.textContent, /Very close|100 m cell/);
    assert.doesNotMatch(item.textContent, /(?:^|\D)0\s*m/);

    const storage = Object.keys(window.localStorage).map((key) => `${key}=${window.localStorage.getItem(key)}`).join('\n');
    assert.ok(!storage.includes(String(raw.latitude)));
    assert.ok(!storage.includes(String(raw.longitude)));
  } finally {
    dom.window.close();
  }
});

test('nearest outside the radius is reported without silently changing the filter', async () => {
  const { dom, window, calls } = createPage();
  try {
    await tick(400);
    window.document.querySelector('[data-consent-agree]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(250);
    window.document.querySelector('[data-nearest]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(150);
    const nearestCall = calls.find((call) => call.path.startsWith('/api/nearby/nearest'));
    assert.ok(nearestCall);
    assert.match(nearestCall.search, /radius=1000/);
    const result = window.document.querySelector('[data-nearest-result]');
    assert.match(result.textContent, /outside the current radius/i);
    const pressed = [...window.document.querySelectorAll('[data-radius]')].find((button) => button.getAttribute('aria-pressed') === 'true');
    assert.equal(pressed.dataset.radius, '1000', 'nearest does not change the active radius');
    const viewButton = result.querySelector('button');
    assert.ok(viewButton, 'nearest result offers a view action');
    viewButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(100);
    const card = window.document.querySelector('[data-user-card]');
    assert.ok(card.hasAttribute('open'));
    assert.match(card.textContent, /Carol/);
  } finally {
    dom.window.close();
  }
});

test('signing out clears the local list and asks for a retryable sign-in', async () => {
  const { dom, window } = createPage();
  try {
    await tick(400);
    window.document.querySelector('[data-consent-agree]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(250);
    assert.ok(window.document.querySelector('[data-user-id="u2"]'));
    window.dispatchEvent(new window.CustomEvent('kamitsubaki-account-state', { detail: { viewer: null } }));
    await tick(100);
    assert.equal(window.document.querySelectorAll('[data-list] li').length, 0);
    const status = window.document.querySelector('[data-status-location]');
    assert.equal(status.hidden, false);
    assert.match(status.textContent, /Sign in/);
  } finally {
    dom.window.close();
  }
});

test('an unreachable account service does not sign a loaded viewer out', async () => {
  const { dom, window } = createPage();
  try {
    await tick(400);
    window.document.querySelector('[data-consent-agree]').click();
    await tick(250);
    window.dispatchEvent(new window.CustomEvent('kamitsubaki-account-state', { detail: { viewer: null, auth: 'unavailable' } }));
    assert.ok(window.document.querySelector('[data-user-id="u2"]'));
    window.dispatchEvent(new window.CustomEvent('kamitsubaki-account-state', { detail: { viewer: null, auth: 'guest' } }));
    assert.equal(window.document.querySelector('[data-user-id="u2"]'), null);
  } finally {
    dom.window.close();
  }
});

test('without a map key the map degrades to a visible fallback while the page still loads', async () => {
  const { dom, window } = createPage();
  try {
    await tick(400);
    const unavailable = window.document.querySelector('[data-map-unavailable]');
    assert.equal(unavailable.hidden, false);
    assert.match(unavailable.textContent, /No map service key|Map service unavailable|Map/);
    const status = window.document.querySelector('[data-map-status]');
    assert.equal(status.dataset.state, 'unavailable');
  } finally {
    dom.window.close();
  }
});

test('map source menu persists a manual choice and leaves the list usable when its key is absent', async () => {
 const {dom,window}=createPage();
 try {
  await tick();
  const root=window.document;
  const toggle=root.querySelector('[data-map-source-toggle]');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'),'true');
  const google=root.querySelector('[data-provider-option="google"]');
  google.click();
  await tick();
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(google.getAttribute('aria-pressed'),'true');
  assert.equal(window.localStorage.getItem('kamitsubaki.nearby.map-provider'),'google');
  assert.match(root.querySelector('[data-map-unavailable-note]').textContent,/Google Maps/);
  assert.ok(root.querySelector('[data-radius="1000"]'));
  assert.equal(root.querySelectorAll('script[data-nearby-map-sdk]').length,0);
 } finally {dom.window.close();}
});

test('the full-screen map fallback offers a one-click return to auto when a manual source fails', async () => {
  const {dom, window} = createPage();
  try {
    await tick(400);
    const root = window.document;
    const autoButton = root.querySelector('[data-map-auto-inline]');
    assert.equal(autoButton.hidden, true, 'auto recovery stays hidden while auto is already selected');
    root.querySelector('[data-provider-option="google"]').click();
    await tick();
    assert.equal(root.querySelector('[data-map-unavailable]').hidden, false);
    assert.equal(autoButton.hidden, false, 'a failed manual source offers the auto recovery');
    autoButton.click();
    await tick();
    assert.equal(window.localStorage.getItem('kamitsubaki.nearby.map-provider'), 'auto');
    assert.equal(root.querySelector('[data-provider-option="auto"]').getAttribute('aria-pressed'), 'true');
    assert.equal(autoButton.hidden, true);
    assert.equal(root.querySelector('[data-map-unavailable]').hidden, false, 'without any key the fallback stays visible');
  } finally {dom.window.close();}
});

test('signing back in uncovers a map that was already loaded', async () => {
  const {dom, window} = createPage({mapKeys: {tiandituKey: 'tdt-key'}});
  try {
    const root = window.document;
    window.T = createTiandituSdk(window).sdk;
    await tick(400);
    const unavailable = root.querySelector('[data-map-unavailable]');
    assert.equal(root.querySelector('[data-map-status]').dataset.state, 'ready');
    window.dispatchEvent(new window.CustomEvent('kamitsubaki-account-state', { detail: { viewer: null } }));
    assert.equal(unavailable.hidden, false, 'signing out covers the map');
    window.dispatchEvent(new window.CustomEvent('kamitsubaki-auth-changed'));
    await tick(200);
    assert.equal(unavailable.hidden, true, 'an account without a share can still pick on the map');
    assert.equal(root.querySelector('[data-map-status]').dataset.state, 'ready');
  } finally {dom.window.close();}
});

test('the retry button asks for the location again right after a failure', async () => {
  const {dom, window, geoCalls} = createPage({deferGeolocation: true});
  try {
    await tick(400);
    window.document.querySelector('[data-consent-agree]').click();
    await tick();
    geoCalls[0].failure({code: 3});
    const retry = window.document.querySelector('[data-status-location] button');
    assert.equal(retry.textContent, copy.retry);
    retry.click();
    assert.equal(geoCalls.length, 2);
  } finally {dom.window.close();}
});

test('an account without a share is not left in the syncing state', async () => {
  const {dom, window} = createPage();
  try {
    await tick(400);
    const sync = window.document.querySelector('[data-presence-sync]');
    assert.equal(sync.dataset.syncState, 'idle');
    window.document.dispatchEvent(new window.Event('visibilitychange'));
    assert.equal(sync.dataset.syncState, 'idle');
  } finally {dom.window.close();}
});

test('a list update announces both the total and the online count', async () => {
  const {dom, window} = createPage();
  try {
    await tick(400);
    const live = window.document.querySelector('[data-live]');
    const messages = [];
    new window.MutationObserver(() => { if (live.textContent) messages.push(live.textContent); }).observe(live, {childList: true});
    window.document.querySelector('[data-consent-agree]').click();
    await tick(250);
    window.document.querySelector('[data-radius="500"]').click();
    await tick(250);
    assert.ok(messages.some(text => /list updated: 1/.test(text) && /0 online/.test(text)), messages.join('\n'));
  } finally {dom.window.close();}
});

test('a failed manual map source keeps the healthy map and only hints in the status bar', async () => {
  const {dom, window} = createPage({mapKeys: {tiandituKey: 'tdt-key', googleMapsKey: 'g-key'}});
  try {
    const root = window.document;
    const waitFor = async (fn, timeout = 4000) => {
      const start = Date.now();
      while (!fn()) {
        if (Date.now() - start > timeout) throw new Error('condition timed out');
        await tick(20);
      }
    };
    await waitFor(() => root.querySelector('script[data-nearby-map-sdk="google"]'));
    root.querySelector('script[data-nearby-map-sdk="google"]').onerror();
    await waitFor(() => root.querySelector('script[data-nearby-map-sdk="tianditu"]'));
    window.T = createTiandituSdk(window).sdk;
    root.querySelector('script[data-nearby-map-sdk="tianditu"]').onload();
    await waitFor(() => root.querySelector('[data-map-container]').dataset.mapProvider === 'tianditu');
    await waitFor(() => root.querySelector('[data-map-status]').dataset.state === 'ready');
    root.querySelector('[data-provider-option="google"]').click();
    await waitFor(() => root.querySelector('script[data-nearby-map-sdk="google"]'));
    root.querySelector('script[data-nearby-map-sdk="google"]').onerror();
    await waitFor(() => root.querySelector('[data-map-status]').dataset.state === 'error');
    assert.match(root.querySelector('[data-map-status]').textContent, /Could not load Google Maps/);
    assert.equal(root.querySelector('[data-map-container]').dataset.mapProvider, 'tianditu', 'the healthy instance stays mounted');
    assert.equal(root.querySelector('[data-map-unavailable]').hidden, true, 'no full-screen degradation while the map works');
    assert.equal(window.localStorage.getItem('kamitsubaki.nearby.map-provider'), 'tianditu', 'the preference reverts to the working source');
    assert.equal(root.querySelector('[data-provider-option="google"]').getAttribute('aria-pressed'), 'false');
  } finally {dom.window.close();}
});
