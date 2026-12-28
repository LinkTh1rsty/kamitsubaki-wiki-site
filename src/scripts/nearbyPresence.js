import { DEFAULT_PRESENCE_TIMING, isValidPresenceTiming } from '../lib/nearby/presenceConfig.mjs';

const leasePrefix = 'kamitsubaki.nearby.presence-lease:';

export function startNearbyPresence({apiBase, getViewer, win = window, doc = document, fetchImpl = fetch}) {
  const tabId = win.crypto.randomUUID().replaceAll('-', '');
  const url = apiBase.replace(/\/+$/, '') + '/api/nearby/presence/heartbeat';
  const listeners = new win.AbortController();
  let owner = null;
  let sessionId;
  let heartbeatMs;
  let timer;
  let inFlight;
  let disabled = false;
  let paused = false;
  let nextDue = 0;

  function readLease(key) {
    try { return JSON.parse(win.localStorage.getItem(key)); } catch { return null; }
  }

  function claimLease(key) {
    const previous = readLease(key);
    if (previous?.tabId !== tabId && previous?.until > Date.now()) return false;
    try {
      win.localStorage.setItem(key, JSON.stringify({tabId, until: Date.now() + heartbeatMs + 5000}));
      return readLease(key)?.tabId === tabId;
    } catch {
      return true;
    }
  }

  function releaseLease(userId) {
    const key = leasePrefix + userId;
    try {
      if (readLease(key)?.tabId === tabId) win.localStorage.removeItem(key);
    } catch { /* storage is optional */ }
  }

  function stop() {
    win.clearTimeout(timer);
    timer = undefined;
    inFlight?.abort();
    inFlight = undefined;
    if (owner) releaseLease(owner);
    owner = null;
    sessionId = undefined;
  }

  function schedule(ms) {
    win.clearTimeout(timer);
    nextDue = Date.now() + ms;
    if (owner && !disabled && !paused) timer = win.setTimeout(() => void tick(), ms);
  }

  async function tick() {
    if (!owner || disabled || paused || listeners.signal.aborted || inFlight) return;
    const userId = owner;
    const currentSession = sessionId;
    const key = leasePrefix + userId;
    let next = heartbeatMs;
    const send = async () => {
      if (owner !== userId || sessionId !== currentSession || !claimLease(key)) return;
      const request = inFlight = new win.AbortController();
      const timeout = win.setTimeout(() => request.abort(), 10000);
      try {
        const response = await fetchImpl(url, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {accept: 'application/json', 'content-type': 'application/json'},
          body: JSON.stringify({sessionId: currentSession}),
          signal: request.signal,
        });
        const data = await response.json().catch(() => null);
        if (sessionId !== currentSession) return;
        if (response.status === 404) {
          disabled = true;
          stop();
        } else if (response.status === 401 || response.status === 403) {
          // Wait for a verified account state change before trying again.
          win.clearTimeout(timer);
          releaseLease(userId);
          paused = true;
        } else if (response.status === 503 || response.status === 429) {
          const retry = Number(data?.retryAfterSeconds ?? response.headers.get('retry-after'));
          next = Math.max(60000, Number.isFinite(retry) ? retry * 1000 : 0);
        } else if (response.ok && isValidPresenceTiming(data?.intervalSeconds, data?.timeoutSeconds)) {
          heartbeatMs = next = data.intervalSeconds * 1000;
          claimLease(key);
        }
      } catch { /* the next scheduled heartbeat can recover */ }
      finally {
        win.clearTimeout(timeout);
        if (inFlight === request) inFlight = undefined;
      }
    };
    try {
      if (win.navigator.locks?.request) {
        await win.navigator.locks.request(key, {ifAvailable: true}, lock => lock && send());
      } else {
        await send();
      }
    } catch {
      // Lock acquisition can fail in a restricted browsing context.
    } finally {
      if (sessionId === currentSession) schedule(next);
    }
  }

  function onAccountState(event) {
    const userId = (event?.detail ? event.detail.viewer : getViewer())?.userId || null;
    if (userId === owner || disabled) return;
    stop();
    paused = false;
    if (!userId) return;
    owner = userId;
    sessionId = win.crypto.randomUUID().replaceAll('-', '');
    heartbeatMs = DEFAULT_PRESENCE_TIMING.heartbeatSeconds * 1000;
    void tick();
  }

  const options = {signal: listeners.signal};
  win.addEventListener('kamitsubaki-account-state', onAccountState, options);
  win.addEventListener('pagehide', stop, options);
  win.addEventListener('pageshow', event => { if (event.persisted) onAccountState(); }, options);
  doc.addEventListener('visibilitychange', () => {
    if (!doc.hidden && owner && !paused && Date.now() >= nextDue) schedule(0);
  }, options);
  onAccountState();
  return () => { listeners.abort(); stop(); };
}
