// Server-side account bridge. The browser's account session lives on the
// account API origin; this module forwards the request Cookie for one identity
// check and never logs or stores it.
import { NearbyError } from './privacy.mjs';

export const DEFAULT_ACCOUNT_API = 'https://api.kamitsubaki.wiki';
const DEV_USER_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function normalizeAccountBase(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new NearbyError('not_configured', 503);
  }
  const local = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new NearbyError('not_configured', 503);
  return url.origin;
}

function isLoopbackRequest(request, devOrigins) {
  const url = new URL(request.url);
  if (LOOPBACK_HOSTS.has(url.hostname)) return true;
  const origin = request.headers.get('origin') || '';
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return LOOPBACK_HOSTS.has(parsed.hostname) || devOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

function cleanViewer(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!trimmed || trimmed.length > 256) return null;
  return trimmed;
}

/**
 * @param {object} options
 * @param {string} [options.accountApiBase]
 * @param {boolean} [options.devAuth] only enable on a local machine
 * @param {string} [options.devUser]
 * @param {string[]} [options.devOrigins]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.timeoutMs]
 */
export function createAccountAuth({
  accountApiBase = DEFAULT_ACCOUNT_API,
  devAuth = false,
  devUser = 'dev-self',
  devOrigins = [],
  fetchImpl = globalThis.fetch,
  timeoutMs = 12_000,
  siteOrigin = '',
} = {}) {
  const base = accountApiBase ? normalizeAccountBase(accountApiBase) : null;
  const allowedDevOrigins = devOrigins.filter((origin) => typeof origin === 'string' && /^https?:\/\//.test(origin));

  return {
    accountApiBase: base,
    devAuth,
    async authenticate(request) {
      const url = new URL(request.url);
      if (devAuth && isLoopbackRequest(request, allowedDevOrigins)) {
        const requested = cleanViewer(request.headers.get('x-nearby-dev-user'));
        const candidate = requested || cleanViewer(devUser);
        if (candidate && DEV_USER_PATTERN.test(candidate)) {
          return { userId: candidate, displayName: `DEV ${candidate}`, avatarUrl: null, development: true };
        }
      }
      if (!base) throw new NearbyError('not_configured', 503);
      const cookie = request.headers.get('cookie');
      if (!cookie) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        response = await fetchImpl(`${base}/api/account-auth/me`, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            accept: 'application/json',
            cookie,
            origin: siteOrigin || request.headers.get('origin') || url.origin,
          },
          signal: controller.signal,
        });
      } catch {
        throw new NearbyError('account_unavailable', 503);
      } finally {
        clearTimeout(timer);
      }
      if (response.status === 401 || response.status === 403) return null;
      if (!response.ok) {
        await response.body?.cancel();
        throw new NearbyError('account_unavailable', 503);
      }
      let data;
      try {
        data = await response.json();
      } catch {
        throw new NearbyError('account_unavailable', 503);
      }
      const viewer = data?.viewer;
      if (!viewer || viewer.kind !== 'user' || typeof viewer.userId !== 'string' || !viewer.userId) return null;
      return {
        userId: viewer.userId,
        displayName: typeof viewer.displayName === 'string' ? viewer.displayName : null,
        avatarUrl: typeof viewer.avatarUrl === 'string' ? viewer.avatarUrl : null,
      };
    },
  };
}
