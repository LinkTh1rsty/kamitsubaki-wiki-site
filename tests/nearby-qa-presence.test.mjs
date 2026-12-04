// Independent QA tests for the site-wide presence client (src/scripts/nearbyPresence.js).
// The script is a classic browser script, so it is executed inside jsdom with a
// controlled fetch and timer harness. This covers BUG-1 (heartbeat did not start
// after an in-page sign-in following an anonymous 401) and its 503 retry follow-up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

let caseId = 0;

async function flush(times = 12) {
  for (let index = 0; index < times; index += 1) await new Promise((resolve) => setTimeout(resolve, 5));
}

function createFetch(state, calls) {
  return async (url, options = {}) => {
    const text = String(url);
    const method = (options.method || 'GET').toUpperCase();
    calls.push({ url: text, method, body: options.body });
    const respond = (status, payload) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => payload });
    if (text.endsWith('/api/nearby/me')) {
      if (state.meStatus === 200) return respond(200, { viewer: state.viewer, config: state.config });
      return respond(state.meStatus, { error: { code: state.meStatus === 503 ? 'account_unavailable' : 'unauthorized' } });
    }
    if (text.endsWith('/api/nearby/presence/heartbeat')) {
      const status = state.heartbeatStatus;
      return respond(status, status === 200 ? { ok: true, globalOnline: 1, ...state.heartbeatTiming } : { error: { code: status === 503 ? 'service_unavailable' : 'unauthorized' } });
    }
    if (text.endsWith('/api/nearby/presence/end')) return respond(200, { ok: true });
    return respond(404, { error: { code: 'not_found' } });
  };
}

async function createPresencePage(initial) {
  const dom = new JSDOM('<!doctype html><html><body><div data-nearby-presence data-api-base=""></div></body></html>', {
    url: 'https://kamitsubaki.wiki/zh/',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(window.document, 'visibilityState', { configurable: true, get: () => 'visible' });
  const calls = [];
  const state = { meStatus: 200, heartbeatStatus: 200, viewer: null, ...initial };
  const longTimers = [];
  const intervals = [];
  const originalSetTimeout = window.setTimeout.bind(window);
  const originalClearTimeout = window.clearTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => {
    if (ms >= 60000) {
      const record = { fn, ms, cleared: false };
      record.id = originalSetTimeout(() => {
        if (record.cleared) return;
        record.fn(...args);
      }, ms);
      longTimers.push(record);
      return record.id;
    }
    return originalSetTimeout(fn, ms, ...args);
  };
  window.clearTimeout = (id) => {
    for (const record of longTimers) if (record.id === id) record.cleared = true;
    return originalClearTimeout(id);
  };
  window.setInterval = (fn, ms) => {
    const entry = { fn, ms, cancelled: false, id: intervals.length + 1 };
    intervals.push(entry);
    return entry.id;
  };
  window.clearInterval = (id) => {
    intervals[id - 1].cancelled = true;
  };
  window.fetch = createFetch(state, calls);

  const saved = {};
  for (const key of ['window', 'document', 'fetch', 'AbortController', 'Event', 'CustomEvent']) saved[key] = globalThis[key];
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.fetch = window.fetch;
  globalThis.AbortController = AbortController;
  globalThis.Event = window.Event;
  globalThis.CustomEvent = window.CustomEvent;
  await import(`../src/scripts/nearbyPresence.js?qa=${++caseId}`);
  await flush();

  const heartbeats = () => calls.filter((call) => call.url.endsWith('/presence/heartbeat'));
  const ends = () => calls.filter((call) => call.url.endsWith('/presence/end'));
  const meCalls = () => calls.filter((call) => call.url.endsWith('/me'));
  return {
    window,
    document: window.document,
    state,
    calls,
    longTimers,
    intervals,
    heartbeats,
    ends,
    meCalls,
    async cleanup() {
      window.dispatchEvent(new window.Event('pagehide'));
      await flush(4);
      window.close();
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      }
    },
  };
}

test('heartbeat uses the server interval and reschedules when a later response changes it', async () => {
  const page=await createPresencePage({viewer:{id:'self'},config:{heartbeatSeconds:45,presenceTimeoutSeconds:120}});
  try {
    assert.equal(page.intervals.at(-1).ms,45000);
    page.state.heartbeatTiming={intervalSeconds:40,timeoutSeconds:90};
    page.intervals[0].fn();
    await flush();
    assert.equal(page.intervals[0].cancelled,true);
    assert.equal(page.intervals.at(-1).ms,40000);
    page.state.heartbeatTiming={intervalSeconds:90,timeoutSeconds:90};
    page.intervals.at(-1).fn();
    await flush();
    assert.equal(page.intervals.length,2);
  } finally { await page.cleanup(); }
});

test('a signed-in page sends one heartbeat with a session id only and ends it on pagehide', async () => {
  const page = await createPresencePage({ meStatus: 200, viewer: { id: 'user-1' } });
  try {
    const heartbeats = page.heartbeats();
    assert.equal(heartbeats.length, 1, 'exactly one heartbeat per page load');
    assert.equal(page.meCalls().length, 1, 'exactly one viewer probe per page load');
    const payload = JSON.parse(heartbeats[0].body);
    assert.deepEqual(Object.keys(payload), ['sessionId']);
    assert.match(payload.sessionId, /^[A-Za-z0-9_-]{16,64}$/);
    assert.doesNotMatch(heartbeats[0].url, /latitude|longitude|lat=|lng=/, 'heartbeat request carries no coordinates');
    page.window.dispatchEvent(new page.window.Event('pagehide'));
    await flush(6);
    assert.equal(page.ends().length, 1, 'pagehide ends the online session');
    assert.equal(JSON.parse(page.ends()[0].body).sessionId, payload.sessionId);
  } finally {
    await page.cleanup();
  }
});

test('an anonymous page probes login once and never sends a heartbeat', async () => {
  const page = await createPresencePage({ meStatus: 401, viewer: null });
  try {
    assert.equal(page.meCalls().length, 1);
    assert.equal(page.heartbeats().length, 0);
    await flush(6);
    assert.equal(page.heartbeats().length, 0, 'still no heartbeat after settling');
  } finally {
    await page.cleanup();
  }
});

test('BUG-1 regression: in-page sign-in after an anonymous 401 starts the heartbeat', async () => {
  const page = await createPresencePage({ meStatus: 401, viewer: null });
  try {
    assert.equal(page.heartbeats().length, 0);
    page.state.meStatus = 200;
    page.state.viewer = { id: 'user-2' };
    page.window.dispatchEvent(new page.window.CustomEvent('kamitsubaki-account-state', { detail: { viewer: { userId: 'user-2' } } }));
    await flush();
    assert.equal(page.heartbeats().length, 1, 'heartbeat must start after the account becomes available');
    assert.equal(new Set(page.heartbeats().map((call) => call.body)).size, 1, 'only one presence session is created');
    page.window.dispatchEvent(new page.window.Event('kamitsubaki-auth-changed'));
    await flush();
    assert.equal(page.heartbeats().length, 1, 'auth-changed must not duplicate the heartbeat');
  } finally {
    await page.cleanup();
  }
});

test('an initial 503 schedules one 60s retry and recovers when the service returns', async () => {
  const page = await createPresencePage({ meStatus: 503, viewer: null });
  try {
    assert.equal(page.heartbeats().length, 0);
    assert.equal(page.longTimers.length, 1, 'one retry timer is scheduled');
    assert.equal(page.longTimers[0].ms, 60000);
    page.state.meStatus = 200;
    page.state.viewer = { id: 'user-3' };
    const retry = page.longTimers[0];
    assert.equal(retry.cleared, false);
    retry.fn();
    await flush();
    assert.equal(page.heartbeats().length, 1, 'the retry starts the heartbeat after recovery');
  } finally {
    await page.cleanup();
  }
});

test('a heartbeat-stage 503 also schedules a 60s retry and recovers', async () => {
  const page = await createPresencePage({ meStatus: 200, viewer: { id: 'user-4' }, heartbeatStatus: 503 });
  try {
    assert.equal(page.heartbeats().length, 1, 'the first heartbeat was attempted');
    await flush(6);
    assert.equal(page.longTimers.length, 1, 'a failed heartbeat also schedules the 60s retry');
    assert.equal(page.longTimers[0].ms, 60000);
    page.state.heartbeatStatus = 200;
    page.longTimers[0].fn();
    await flush();
    const successful = page.heartbeats().filter((call) => JSON.parse(call.body).sessionId);
    assert.ok(successful.length >= 2, 'the retry sends a new heartbeat');
  } finally {
    await page.cleanup();
  }
});

test('pagehide clears a pending retry timer', async () => {
  const page = await createPresencePage({ meStatus: 503, viewer: null });
  try {
    assert.equal(page.longTimers.length, 1);
    page.window.dispatchEvent(new page.window.Event('pagehide'));
    await flush(4);
    assert.equal(page.longTimers[0].cleared, true, 'a pending retry must not fire after leaving the page');
  } finally {
    await page.cleanup();
  }
});

test('returning to a visible tab sends an immediate heartbeat without duplicating sessions', async () => {
  const page = await createPresencePage({ meStatus: 200, viewer: { id: 'user-5' } });
  try {
    assert.equal(page.heartbeats().length, 1);
    page.document.dispatchEvent(new page.window.Event('visibilitychange'));
    await flush();
    assert.equal(page.heartbeats().length, 2, 'visibilitychange triggers a catch-up heartbeat');
    assert.equal(page.heartbeats()[0].body, page.heartbeats()[1].body, 'the same presence session is reused');
  } finally {
    await page.cleanup();
  }
});
