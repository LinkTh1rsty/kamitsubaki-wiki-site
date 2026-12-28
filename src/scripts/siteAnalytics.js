// Enterprise first-party, cookie-free RUM + product analytics beacon for KAMITSUBAKI Wiki.
// Collects: pageviews, active duration, scroll depth, Core Web Vitals (LCP/INP/CLS/TTFB/FCP),
// frontend JS & resource errors, site search queries & zero-result gaps, funnel milestones,
// outbound clicks, UTM attribution, and display preferences (theme/accent/viewport/network).
// Strictly respects DNT/GPC, never writes cookies or user IDs, and avoids private paths.

import { isPreviewRuntime } from '../lib/previewMode.mjs';

const PRIVATE_PREFIXES = ['/auth', '/admin', '/api', '/support/profile', '/_astro', '/_editor', '/_ui'];
const FIRST_DAY_STORAGE_KEY = 'kamitsubaki:wa:first-day';
const MAX_ERRORS_PER_PAGE = 3;

let lastTrackedPath = '';
let visibleSince = 0;
let accumulatedMs = 0;
let maxScrollPct = 0;
let leaveSentForPath = '';
let pageErrorsReported = 0;
let sessionUtmCampaign = '';
let searchDebounceTimer = 0;
let pendingSearchDetail = null;

const collectedVitals = {
  LCP: null,
  INP: null,
  CLS: null,
  TTFB: null,
  FCP: null,
};

function isPrivacyOptedOut() {
  try {
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return true;
    if (navigator.globalPrivacyControl === true) return true;
  } catch {
    /* ignore */
  }
  return false;
}

function resolveApiOrigin() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return '';
  const body = document.body;
  const metaApi = document.querySelector('meta[name="wiki-api-origin"]')?.getAttribute('content') || '';
  const raw =
    window.__KAMITSUBAKI_API_ORIGIN__ ||
    body?.dataset?.publicApi ||
    body?.dataset?.apiOrigin ||
    metaApi ||
    document.querySelector('[data-observer-dashboard]')?.getAttribute('data-api') ||
    '';
  return String(raw || '').trim().replace(/\/+$/, '');
}

function normalizeClientPath(pathname) {
  let path = String(pathname || '/').split(/[?#]/)[0] || '/';
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  const lower = path.toLowerCase();
  if (PRIVATE_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`))) {
    return null;
  }
  return path.slice(0, 160);
}

// Store only an anonymous YYYY-MM-DD date stamp (no user ID or fingerprint) to compute retention cohorts.
function resolveFirstVisitDay() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const existing = window.localStorage.getItem(FIRST_DAY_STORAGE_KEY);
    if (existing && /^\d{4}-\d{2}-\d{2}$/.test(existing)) return existing;
    window.localStorage.setItem(FIRST_DAY_STORAGE_KEY, today);
  } catch {
    /* privacy mode without storage */
  }
  return today;
}

function extractUtmParams() {
  try {
    const sp = new URLSearchParams(window.location.search);
    const utmSource = (sp.get('utm_source') || '').trim().slice(0, 64);
    const utmMedium = (sp.get('utm_medium') || '').trim().slice(0, 64);
    const utmCampaign = (sp.get('utm_campaign') || '').trim().slice(0, 64);
    if (utmCampaign) sessionUtmCampaign = utmCampaign;
    return { utmSource, utmMedium, utmCampaign };
  } catch {
    return { utmSource: '', utmMedium: '', utmCampaign: '' };
  }
}

function getNetworkEffectiveType() {
  try {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return typeof conn?.effectiveType === 'string' ? conn.effectiveType : '';
  } catch {
    return '';
  }
}

function transmitBeacon(endpoint, payload) {
  const body = JSON.stringify(payload);
  try {
    if (typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon(endpoint, blob)) return;
    }
  } catch {
    /* fall through to keepalive fetch */
  }
  try {
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body,
      keepalive: true,
      credentials: 'omit',
      cache: 'no-store',
    }).catch(() => {});
  } catch {
    /* ignore transport failures */
  }
}

function sendEvent(payload) {
  if (isPrivacyOptedOut() || isPreviewRuntime()) return;
  const apiOrigin = resolveApiOrigin();
  if (!apiOrigin) return;
  transmitBeacon(`${apiOrigin}/api/analytics/collect`, payload);
}

function computeScrollPercent() {
  try {
    const doc = document.documentElement;
    const scrollHeight = Math.max(doc.scrollHeight || 0, document.body?.scrollHeight || 0);
    const viewport = window.innerHeight || doc.clientHeight || 0;
    if (scrollHeight <= viewport + 20) return 100;
    const scrolled = (window.scrollY || window.pageYOffset || 0) + viewport;
    return Math.max(0, Math.min(100, Math.round((scrolled / scrollHeight) * 100)));
  } catch {
    return 0;
  }
}

function installWebVitalsObservers() {
  if (typeof PerformanceObserver !== 'function') return;

  // Match Google web-vitals spec: ignore FCP/LCP painted after the tab was ever hidden
  // (e.g. background-opened tabs switched to foreground 20s later).
  let firstHiddenTime = document.visibilityState === 'hidden' ? 0 : Infinity;
  const recordFirstHidden = (event) => {
    if (document.visibilityState === 'hidden' && firstHiddenTime === Infinity) {
      firstHiddenTime = typeof event?.timeStamp === 'number' ? event.timeStamp : performance.now();
    }
  };
  document.addEventListener('visibilitychange', recordFirstHidden, { capture: true, passive: true });

  // Navigation TTFB & FCP
  try {
    const nav = performance.getEntriesByType?.('navigation')?.[0];
    if (nav && typeof nav.responseStart === 'number' && nav.responseStart >= 0) {
      collectedVitals.TTFB = Math.round(nav.responseStart);
    }
  } catch {}

  try {
    const paintObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint' && entry.startTime >= 0 && entry.startTime < firstHiddenTime) {
          collectedVitals.FCP = Math.round(entry.startTime);
        }
      }
    });
    paintObs.observe({ type: 'paint', buffered: true });
  } catch {}

  // LCP (final largest candidate before user interaction / pagehide / first hidden)
  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last && typeof last.startTime === 'number' && last.startTime >= 0 && last.startTime < firstHiddenTime) {
        collectedVitals.LCP = Math.round(last.startTime);
      }
    });
    lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {}

  // CLS (W3C session-window algorithm: 5s max window, 1s gap)
  try {
    let clsMax = 0;
    let sessionValue = 0;
    let sessionEntries = [];
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        const first = sessionEntries[0];
        const prev = sessionEntries[sessionEntries.length - 1];
        if (
          sessionValue &&
          prev &&
          first &&
          entry.startTime - prev.startTime < 1000 &&
          entry.startTime - first.startTime < 5000
        ) {
          sessionValue += entry.value;
          sessionEntries.push(entry);
        } else {
          sessionValue = entry.value;
          sessionEntries = [entry];
        }
        if (sessionValue > clsMax) {
          clsMax = sessionValue;
          collectedVitals.CLS = Number(clsMax.toFixed(4));
        }
      }
    });
    clsObs.observe({ type: 'layout-shift', buffered: true });
  } catch {}

  // INP (Interaction to Next Paint via Event Timing API)
  try {
    const interactionMap = new Map();
    const inpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const interactionId = entry.interactionId;
        if (!interactionId || typeof entry.duration !== 'number') continue;
        const prev = interactionMap.get(interactionId) || 0;
        if (entry.duration > prev) interactionMap.set(interactionId, entry.duration);
      }
      if (interactionMap.size > 0) {
        const durations = [...interactionMap.values()].sort((a, b) => b - a);
        const idx = Math.min(durations.length - 1, Math.floor(durations.length / 50));
        collectedVitals.INP = Math.round(durations[idx]);
      }
    });
    inpObs.observe({ type: 'event', buffered: true, durationThreshold: 40 });
  } catch {}
}

function buildVitalsPayload() {
  const out = {};
  let hasAny = false;
  for (const key of ['LCP', 'INP', 'CLS', 'TTFB', 'FCP']) {
    if (typeof collectedVitals[key] === 'number' && Number.isFinite(collectedVitals[key])) {
      out[key] = collectedVitals[key];
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function flushLeaveBundle() {
  if (!lastTrackedPath || leaveSentForPath === lastTrackedPath) return;
  if (visibleSince > 0) {
    accumulatedMs += Math.max(0, Date.now() - visibleSince);
    visibleSince = 0;
  }
  maxScrollPct = Math.max(maxScrollPct, computeScrollPercent());
  const vitals = buildVitalsPayload();
  if (accumulatedMs < 1000 && !vitals && maxScrollPct < 25) return;

  leaveSentForPath = lastTrackedPath;
  sendEvent({
    type: 'leave',
    path: lastTrackedPath,
    title: String(document.title || '').slice(0, 120),
    durationMs: Math.min(accumulatedMs, 30 * 60 * 1000),
    scrollDepth: maxScrollPct,
    screenWidth: typeof window.innerWidth === 'number' ? Math.round(window.innerWidth) : 0,
    ...(vitals ? { vitals } : {}),
  });
}

function trackCurrentPage() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (isPrivacyOptedOut()) return;
  if (document.visibilityState === 'prerender') return;

  const path = normalizeClientPath(window.location.pathname);
  if (!path || path === lastTrackedPath) return;

  if (lastTrackedPath) {
    flushLeaveBundle();
  }

  lastTrackedPath = path;
  leaveSentForPath = '';
  accumulatedMs = 0;
  maxScrollPct = computeScrollPercent();
  pageErrorsReported = 0;
  visibleSince = document.visibilityState === 'hidden' ? 0 : Date.now();

  const locale = document.body?.dataset?.locale || document.documentElement.lang || 'zh';
  const utm = extractUtmParams();
  const payload = {
    type: 'pageview',
    path,
    title: String(document.title || '').slice(0, 120),
    locale,
    referrer: String(document.referrer || '').slice(0, 240),
    screenWidth: typeof window.innerWidth === 'number' ? Math.round(window.innerWidth) : 0,
    screenHeight: typeof window.innerHeight === 'number' ? Math.round(window.innerHeight) : 0,
    network: getNetworkEffectiveType(),
    theme: document.documentElement.dataset.theme || '',
    accent: document.documentElement.dataset.interfaceAccent || '',
    firstVisitDay: resolveFirstVisitDay(),
    ...utm,
  };

  const send = () => sendEvent(payload);
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(send, { timeout: 1500 });
  } else {
    window.setTimeout(send, 250);
  }
}

function reportClientError(errorType, message, source) {
  if (pageErrorsReported >= MAX_ERRORS_PER_PAGE) return;
  const path = lastTrackedPath || normalizeClientPath(window.location.pathname);
  if (!path) return;
  pageErrorsReported++;
  sendEvent({
    type: 'error',
    path,
    errorType,
    errorMessage: String(message || 'Unknown error').slice(0, 200),
    errorSource: String(source || '').split(/[?#]/)[0].slice(0, 140),
    screenWidth: typeof window.innerWidth === 'number' ? Math.round(window.innerWidth) : 0,
  });
}

function installGlobalTelemetryListeners() {
  // Throttled scroll depth tracking
  let scrollQueued = false;
  window.addEventListener(
    'scroll',
    () => {
      if (scrollQueued) return;
      scrollQueued = true;
      window.requestAnimationFrame(() => {
        scrollQueued = false;
        const pct = computeScrollPercent();
        if (pct > maxScrollPct) maxScrollPct = pct;
      });
    },
    { passive: true },
  );

  // Runtime JS errors & static asset load failures (images/scripts/stylesheets)
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (target && target !== window && target instanceof HTMLElement) {
        const tag = target.tagName.toLowerCase();
        if (tag === 'img' || tag === 'script' || tag === 'link' || tag === 'audio' || tag === 'video') {
          const src = target.getAttribute('src') || target.getAttribute('href') || '';
          if (src && !src.startsWith('data:')) {
            reportClientError('resource_error', `${tag.toUpperCase()} 资源加载失败`, src);
          }
        }
        return;
      }
      const msg = event.message || (event.error instanceof Error ? event.error.message : 'Script error');
      reportClientError('js_error', msg, event.filename || '');
    },
    true,
  );

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? `${reason.name}: ${reason.message}`
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    reportClientError('unhandled_rejection', msg, '');
  });

  // Site search & custom product events (debounced for search queries)
  window.addEventListener('wiki:analytics-event', (event) => {
    const detail = event instanceof CustomEvent ? event.detail : null;
    if (!detail || typeof detail !== 'object') return;
    const path = lastTrackedPath || normalizeClientPath(window.location.pathname) || '/';
    if (detail.name === 'site_search') {
      const query = String(detail.query || '').trim();
      if (!query) return;
      pendingSearchDetail = {
        type: 'event',
        path,
        eventName: 'site_search',
        eventKey: query.slice(0, 64),
        resultCount: Number(detail.resultCount ?? 0),
      };
      window.clearTimeout(searchDebounceTimer);
      searchDebounceTimer = window.setTimeout(() => {
        if (pendingSearchDetail) {
          sendEvent(pendingSearchDetail);
          pendingSearchDetail = null;
        }
      }, 900);
      return;
    }
    if (detail.name === 'funnel' && detail.stage) {
      sendEvent({
        type: 'event',
        path,
        eventName: 'funnel',
        eventKey: String(detail.stage),
        eventLabel: String(detail.label || ''),
        utmCampaign: sessionUtmCampaign,
      });
    }
  });

  // Delegated click tracking for outbound links & high-intent feature triggers
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const path = lastTrackedPath || normalizeClientPath(window.location.pathname) || '/';

      // AI Observer rail trigger
      if (target.closest('[data-obs-rail-open]')) {
        sendEvent({
          type: 'event',
          path,
          eventName: 'funnel',
          eventKey: 'feature_use',
          eventLabel: '打开 AI 观测侧栏',
        });
        return;
      }

      // Support primary CTA or floating support trigger
      if (target.closest('[data-support-primary], [data-support-float]')) {
        sendEvent({
          type: 'event',
          path,
          eventName: 'funnel',
          eventKey: 'intent_action',
          eventLabel: '点击支持/发电入口',
          utmCampaign: sessionUtmCampaign,
        });
      }

      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const href = anchor.getAttribute('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;

      try {
        const dest = new URL(href, window.location.href);
        if (dest.protocol !== 'http:' && dest.protocol !== 'https:') return;
        const host = dest.hostname.toLowerCase();
        const currentHost = window.location.hostname.toLowerCase();
        if (host !== currentHost && host !== 'kamitsubaki.wiki' && !host.endsWith('.kamitsubaki.wiki')) {
          sendEvent({
            type: 'event',
            path,
            eventName: 'outbound',
            eventKey: dest.href,
            eventLabel: (anchor.textContent || host).trim().slice(0, 80),
            utmCampaign: sessionUtmCampaign,
          });
        } else if (dest.pathname.startsWith('/auth/')) {
          sendEvent({
            type: 'event',
            path,
            eventName: 'funnel',
            eventKey: 'intent_action',
            eventLabel: '进入登录/注册',
            utmCampaign: sessionUtmCampaign,
          });
        }
      } catch {
        /* ignore invalid href */
      }
    },
    { passive: true },
  );
}

export function initSiteAnalytics() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (isPreviewRuntime()) return;
  if (window.__KAMITSUBAKI_ANALYTICS_INIT__) return;
  window.__KAMITSUBAKI_ANALYTICS_INIT__ = true;

  installWebVitalsObservers();
  installGlobalTelemetryListeners();
  trackCurrentPage();

  document.addEventListener('astro:page-load', () => {
    trackCurrentPage();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushLeaveBundle();
    } else if (lastTrackedPath) {
      visibleSince = Date.now();
    }
  });

  window.addEventListener('pagehide', () => {
    flushLeaveBundle();
  });
}

initSiteAnalytics();
