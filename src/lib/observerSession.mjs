/**
 * Shared cross-page session continuity & view-transition coordination
 * between the Home Command Bar, Observer Side Rail, and Full-Screen Research Studio.
 */

export const OBSERVER_SESSION_KEY = 'kamitsubaki:observer-session:v2';
export const OBSERVER_TRANSITION_KEY = 'kamitsubaki:observer-transition:v1';
export const OBSERVER_AUTOOPEN_KEY = 'kamitsubaki:observer-autoopen:v1';
export const OBSERVER_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
export const OBSERVER_TRANSITION_TTL_MS = 2500;
export const OBSERVER_AUTOOPEN_TTL_MS = 10_000;

const VALID_TRANSITION_KINDS = new Set(['rail-to-studio', 'studio-to-rail', 'home-to-studio']);

function resolveStorage(explicit) {
  if (explicit) return explicit;
  try {
    return globalThis.window?.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function resolveRootEl(explicit) {
  if (explicit) return explicit;
  return globalThis.document?.documentElement ?? null;
}

function resolveOrigin(explicit) {
  if (explicit) return explicit;
  return globalThis.window?.location?.origin || 'https://kamitsubaki.wiki';
}

export function clearObserverSession(storage) {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(OBSERVER_SESSION_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

export function writeObserverSession(payload, storage) {
  const store = resolveStorage(storage);
  if (!store || !payload || typeof payload !== 'object') return false;

  const hasTurns = Array.isArray(payload.turns) && payload.turns.length > 0;
  const hasHistory = Array.isArray(payload.history) && payload.history.length > 0;
  const hasDraft = typeof payload.draft === 'string' && payload.draft.trim().length > 0;
  const hasReturn = typeof payload.returnUrl === 'string' && payload.returnUrl.trim().length > 0;
  const hasBoundCtx = Boolean(payload.boundPageContext && payload.boundPageContext.title);
  const keepOpen = Boolean(payload.keepOpenOnNav);

  if (!hasTurns && !hasHistory && !hasDraft && !hasReturn && !hasBoundCtx && !keepOpen) {
    clearObserverSession(store);
    return false;
  }

  try {
    const normalized = {
      ...payload,
      updatedAt: Number(payload.updatedAt) || Date.now(),
    };
    store.setItem(OBSERVER_SESSION_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function readObserverSession(locale, storage, now = Date.now()) {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(OBSERVER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (locale && parsed.locale !== locale) return null;
    const updatedAt = Number(parsed.updatedAt || 0);
    if (!updatedAt || now - updatedAt > OBSERVER_SESSION_TTL_MS) {
      store.removeItem(OBSERVER_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function markObserverTransition(kind, meta = {}, options = {}) {
  if (!VALID_TRANSITION_KINDS.has(kind)) return false;
  const store = resolveStorage(options.storage);
  const rootEl = resolveRootEl(options.rootEl);

  if (rootEl && rootEl.dataset) {
    rootEl.dataset.observerTransition = kind;
  }

  if (!store) return false;
  try {
    store.setItem(
      OBSERVER_TRANSITION_KEY,
      JSON.stringify({
        kind,
        ts: Date.now(),
        ...(meta && typeof meta === 'object' ? meta : {}),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function consumeObserverTransition(
  maxAgeMs = OBSERVER_TRANSITION_TTL_MS,
  storage,
  now = Date.now(),
) {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(OBSERVER_TRANSITION_KEY);
    if (!raw) return null;
    store.removeItem(OBSERVER_TRANSITION_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || !VALID_TRANSITION_KINDS.has(parsed.kind)) return null;
    const ts = Number(parsed.ts || 0);
    if (!Number.isFinite(ts) || ts <= 0) return null;
    const age = now - ts;
    if (age < 0 || age > maxAgeMs) return null;
    return parsed;
  } catch {
    try {
      store.removeItem(OBSERVER_TRANSITION_KEY);
    } catch {
      // Ignore cleanup errors.
    }
    return null;
  }
}

export function resolveReturnTarget(session, locale = 'zh', currentOrigin) {
  const safeLocale = String(locale || 'zh').trim() || 'zh';
  const fallback = `/${safeLocale}/`;
  const rawReturn = typeof session?.returnUrl === 'string' ? session.returnUrl.trim() : '';
  if (!rawReturn) return fallback;

  const origin = resolveOrigin(currentOrigin);
  try {
    const parsed = new URL(rawReturn, origin);
    if (parsed.origin !== origin) return fallback;
    const normalizedPath = parsed.pathname.replace(/\/+$/u, '');
    if (
      normalizedPath === `/${safeLocale}/observer` ||
      /\/observer$/u.test(normalizedPath)
    ) {
      return fallback;
    }
    if (!parsed.pathname.startsWith('/')) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function markObserverAutoOpen(storage) {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(OBSERVER_AUTOOPEN_KEY, JSON.stringify({ ts: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function consumeObserverAutoOpen(
  maxAgeMs = OBSERVER_AUTOOPEN_TTL_MS,
  storage,
  now = Date.now(),
) {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    const raw = store.getItem(OBSERVER_AUTOOPEN_KEY);
    if (!raw) return false;
    store.removeItem(OBSERVER_AUTOOPEN_KEY);
    const parsed = JSON.parse(raw);
    const ts = Number(parsed?.ts || 0);
    if (!Number.isFinite(ts) || ts <= 0) return false;
    const age = now - ts;
    return age >= 0 && age <= maxAgeMs;
  } catch {
    try {
      store.removeItem(OBSERVER_AUTOOPEN_KEY);
    } catch {
      // Ignore cleanup errors.
    }
    return false;
  }
}
