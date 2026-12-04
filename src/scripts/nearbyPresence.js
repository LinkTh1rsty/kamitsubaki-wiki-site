// Site-wide nearby presence heartbeat. Reuses the nearby service's session
// heartbeat; it is deliberately separate from location sharing and sends only a
// random per-tab session id.
import { DEFAULT_PRESENCE_TIMING, isValidPresenceTiming } from '../lib/nearby/presenceConfig.mjs';

const root = document.querySelector('[data-nearby-presence]');
if (root) startPresence(root);

function startPresence(root) {
  const apiBase = (root.dataset.apiBase || '').replace(/\/$/, '');
  const SESSION_KEY = 'kamitsubaki-nearby-presence-session-v1';
  let heartbeatMs = DEFAULT_PRESENCE_TIMING.heartbeatSeconds * 1000;
  let timer = null;
  let sessionId = null;
  let activeUserId = null;
  let stopped = false;
  let pendingSession = null;
  let disabled = false;
  let retryTimer = null;

  const url = (path) => `${apiBase}/api/nearby/${path}`;

  function randomSession() {
    try {
      if (window.crypto?.randomUUID) return window.crypto.randomUUID().replace(/-/g, '');
    } catch {
      /* fall through */
    }
    const values = new Uint8Array(16);
    try {
      window.crypto.getRandomValues(values);
    } catch {
      for (let index = 0; index < values.length; index += 1) values[index] = Math.floor(Math.random() * 256);
    }
    return [...values].map((value) => value.toString(16).padStart(2, '0')).join('');
  }

  function readSession() {
    try {
      const saved = window.sessionStorage.getItem(SESSION_KEY);
      return saved && /^[A-Za-z0-9_-]{16,64}$/.test(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  function storeSession(value) {
    try {
      if (value) window.sessionStorage.setItem(SESSION_KEY, value);
      else window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* sessionStorage is optional */
    }
  }

  async function fetchJson(path, options = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url(path), {
        credentials: 'include',
        cache: 'no-store',
        headers: { accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}) },
        ...options,
        signal: controller.signal,
      });
      if (!response.ok) {
        const error = new Error(`presence_${response.status}`);
        error.status = response.status;
        throw error;
      }
      return response.status === 204 ? null : response.json().catch(() => null);
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function determineViewer() {
    try {
      const data = await fetchJson('me', { method: 'GET' });
      updateTiming(data?.config?.heartbeatSeconds, data?.config?.presenceTimeoutSeconds);
      return data?.viewer?.id || null;
    } catch (error) {
      // A missing endpoint is a permanent deployment condition; a 503 is
      // transient, and 401/403 simply means no signed-in session yet.
      if (error.status === 404) disabled = true;
      if (error.status === 503) scheduleRetry();
      return null;
    }
  }

  async function sendHeartbeat() {
    if (stopped || !sessionId || pendingSession === sessionId || !activeUserId) return;
    const sendingSession = sessionId;
    pendingSession = sendingSession;
    try {
      const data = await fetchJson('presence/heartbeat', { method: 'POST', body: JSON.stringify({ sessionId: sendingSession }) });
      if (sessionId === sendingSession) updateTiming(data?.intervalSeconds, data?.timeoutSeconds);
    } catch (error) {
      if (sessionId !== sendingSession) return;
      if (error.status === 404) disabled = true;
      if (error.status === 503) scheduleRetry();
      if (error.status === 401 || error.status === 403 || error.status === 404 || error.status === 503) {
        stopHeartbeat();
      }
    } finally {
      if (pendingSession === sendingSession) pendingSession = null;
    }
  }

  function scheduleRetry() {
    if (retryTimer || stopped || disabled) return;
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      void boot();
    }, 60000);
  }

  function schedule() {
    if (timer) window.clearInterval(timer);
    timer = window.setInterval(() => void sendHeartbeat(), heartbeatMs);
  }

  function updateTiming(intervalSeconds, timeoutSeconds) {
    if (!isValidPresenceTiming(intervalSeconds, timeoutSeconds)) return;
    const next = intervalSeconds * 1000;
    if (next === heartbeatMs) return;
    heartbeatMs = next;
    if (timer) schedule();
  }

  async function startHeartbeat(userId) {
    if (stopped || disabled || !userId) return;
    if (activeUserId === userId) return;
    if (activeUserId) await stopHeartbeat();
    activeUserId = userId;
    sessionId = readSession() || randomSession();
    storeSession(sessionId);
    await sendHeartbeat();
    if (activeUserId === userId) schedule();
  }

  async function stopHeartbeat() {
    if (!activeUserId || !sessionId) {
      activeUserId = null;
      return;
    }
    const ending = { sessionId };
    const currentUser = activeUserId;
    activeUserId = null;
    sessionId = null;
    storeSession(null);
    if (timer) {
      window.clearInterval(timer);
      timer = null;
    }
    try {
      await fetch(url('presence/end'), {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        keepalive: true,
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(ending),
      });
    } catch {
      /* heartbeat timeout on the server is the fallback */
    }
    return currentUser;
  }

  function onAccountState(event) {
    const viewer = event.detail?.viewer;
    if (viewer?.userId) {
      disabled = false;
      if (viewer.userId !== activeUserId) void startHeartbeat(viewer.userId);
      return;
    }
    void stopHeartbeat();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && activeUserId) void sendHeartbeat();
  });

  window.addEventListener('kamitsubaki-account-state', onAccountState);
  window.addEventListener('kamitsubaki-auth-changed', () => {
    if (!activeUserId) void boot();
  });
  window.addEventListener('pagehide', () => {
    if (retryTimer) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    void stopHeartbeat();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && !activeUserId) void boot();
  });

  async function boot() {
    const viewerId = await determineViewer();
    if (!viewerId) {
      if (stopped || disabled) return;
      return;
    }
    await startHeartbeat(viewerId);
  }

  void boot();
}
