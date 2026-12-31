// Unified first-party full-fidelity telemetry & journey SDK for KAMITSUBAKI Wiki.
// Collects: cross-subdomain anonymous_id + signed-in identity stitching, session timelines,
// accurate wall/visible/active dwell via 15s idempotent heartbeats, scroll depth, Core Web Vitals,
// frontend errors, search quality loop (queries, click rank, pogo-sticking), content intent
// (copy, music platform outbound, locale switches), community/editor funnels, and 3D/gallery/game events.

import { isPreviewRuntime } from '../lib/previewMode.mjs';

const PRIVATE_PREFIXES = ['/auth', '/admin', '/api', '/support/profile', '/_astro', '/_editor', '/_ui'];
const FIRST_DAY_STORAGE_KEY = 'kamitsubaki:wa:first-day';
const AID_STORAGE_KEY = 'kamitsubaki:wa:aid';
const SID_STORAGE_KEY = 'kamitsubaki:wa:sid';
const SEQ_STORAGE_KEY = 'kamitsubaki:wa:seq';
const PREV_PATH_STORAGE_KEY = 'kamitsubaki:wa:prev-path';
const LAST_LOCALE_STORAGE_KEY = 'kamitsubaki:wa:last-locale';
const LAST_SEARCH_CLICK_KEY = 'kamitsubaki:wa:last-search-click';
const AID_COOKIE_NAME = 'kfw_aid';
const SID_COOKIE_NAME = 'kfw_sid';

const SESSION_IDLE_MS = 30 * 60 * 1000;
const ACTIVE_WINDOW_MS = 30 * 1000;
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
const MAX_ERRORS_PER_PAGE = 3;

const IGNORED_RESOURCE_SRC_RE =
  /^https?:\/\/(?:static\.cloudflareinsights\.com|challenges\.cloudflare\.com)\//i;
const IGNORED_CLIENT_ERROR_RE =
  /ResizeObserver loop|Skipping view transition|Transition was skipped|AbortError:\s*(?:The user aborted|signal is aborted|Transition)/i;

let pageUnloading = false;

let lastTrackedPath = '';
let currentPageviewId = '';
let currentSeqNo = 0;
let currentPrevPath = '';
let pageEnteredAt = 0;
let visibleSince = 0;
let visibleAccumulatedMs = 0;
let activeAccumulatedMs = 0;
let lastInteractionAt = 0;
let maxScrollPct = 0;
let lastReportedActiveMs = 0;
let lastReportedVisibleMs = 0;
let lastReportedScrollPct = 0;
let vitalsDispatched = false;
let leaveSentForPageview = '';
let pageErrorsReported = 0;
let sessionUtmCampaign = '';
let searchDebounceTimer = 0;
let pendingSearchDetail = null;
let tickTimer = 0;
let heartbeatTimer = 0;
let editorEditedOnPage = false;

const collectedVitals = {
  LCP: null,
  INP: null,
  CLS: null,
  TTFB: null,
  FCP: null,
};

function generateId(prefix) {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    }
  } catch {
    /* fallback */
  }
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

function resolveCookieDomain() {
  try {
    const host = window.location.hostname.toLowerCase();
    if (host === 'kamitsubaki.wiki' || host.endsWith('.kamitsubaki.wiki')) {
      return '; Domain=.kamitsubaki.wiki';
    }
  } catch {
    /* ignore */
  }
  return '';
}

function readCookie(name) {
  try {
    const parts = document.cookie ? document.cookie.split(';') : [];
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      if (part.slice(0, idx).trim() === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
  } catch {
    /* ignore */
  }
  return '';
}

function writeCookie(name, value, maxAgeSeconds) {
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    const domain = resolveCookieDomain();
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}${domain}`;
  } catch {
    /* ignore */
  }
}

function resolveAnonymousId() {
  const valid = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{8,72}$/.test(v);
  let aid = readCookie(AID_COOKIE_NAME);
  if (!valid(aid)) {
    try {
      aid = window.localStorage.getItem(AID_STORAGE_KEY) || '';
    } catch {
      aid = '';
    }
  }
  if (!valid(aid)) {
    aid = generateId('aid');
  }
  writeCookie(AID_COOKIE_NAME, aid, 365 * 24 * 3600);
  try {
    window.localStorage.setItem(AID_STORAGE_KEY, aid);
  } catch {
    /* ignore */
  }
  return aid;
}

function resolveSessionId(touch = true) {
  const valid = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{8,72}$/.test(v);
  const now = Date.now();
  let sid = readCookie(SID_COOKIE_NAME);
  if (!valid(sid)) {
    try {
      const raw = window.sessionStorage.getItem(SID_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (valid(parsed?.id) && now - Number(parsed?.ts || 0) < SESSION_IDLE_MS) {
          sid = parsed.id;
        }
      }
    } catch {
      sid = '';
    }
  }
  if (!valid(sid)) {
    sid = generateId('sid');
    try {
      window.sessionStorage.setItem(SEQ_STORAGE_KEY, '0');
    } catch {
      /* ignore */
    }
  }
  if (touch) {
    writeCookie(SID_COOKIE_NAME, sid, Math.round(SESSION_IDLE_MS / 1000));
    try {
      window.sessionStorage.setItem(SID_STORAGE_KEY, JSON.stringify({ id: sid, ts: now }));
    } catch {
      /* ignore */
    }
  }
  return sid;
}

function nextSessionSeqNo() {
  try {
    const prev = Number(window.sessionStorage.getItem(SEQ_STORAGE_KEY) || '0');
    const next = Number.isFinite(prev) && prev >= 0 ? prev + 1 : 1;
    window.sessionStorage.setItem(SEQ_STORAGE_KEY, String(next));
    return next;
  } catch {
    currentSeqNo += 1;
    return currentSeqNo;
  }
}

function readAndSetPrevPath(nextPath) {
  let prev = currentPrevPath;
  try {
    const stored = window.sessionStorage.getItem(PREV_PATH_STORAGE_KEY) || '';
    if (stored && stored !== nextPath) prev = stored;
    window.sessionStorage.setItem(PREV_PATH_STORAGE_KEY, nextPath);
  } catch {
    /* ignore */
  }
  currentPrevPath = nextPath;
  return prev === nextPath ? '' : prev;
}

function stripLocalePrefix(path) {
  return path.replace(/^\/(?:zh-tw|zh-hk|zh|ja|en)(?=\/|$)/i, '') || '/';
}

function resolveApiOrigin() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return '';
  const body = document.body;
  const metaApi = document.querySelector('meta[name="wiki-api-origin"]')?.getAttribute('content') || '';
  const accountCfgApi =
    document.querySelector('[data-account-config]')?.getAttribute('data-api-base') || '';
  const raw =
    window.__KAMITSUBAKI_API_ORIGIN__ ||
    body?.dataset?.publicApi ||
    body?.dataset?.apiOrigin ||
    metaApi ||
    accountCfgApi ||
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

function detectPageEntity(path) {
  const dbMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/database\/([^/]+)\/(.+?)\/?$/i);
  if (dbMatch) {
    return { contentType: dbMatch[1].toLowerCase(), entityId: dbMatch[2].replace(/\/$/, '') };
  }
  const articleMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/articles\/read\/([^/]+)\/?$/i);
  if (articleMatch) return { contentType: 'article', entityId: articleMatch[1] };
  const profileMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/u\/([^/]+)\/?$/i);
  if (profileMatch) return { contentType: 'profile', entityId: profileMatch[1] };
  const passportUserMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/passport\/([^/]+)\/?$/i);
  if (passportUserMatch) {
    return { contentType: 'passport', entityId: `passport:${passportUserMatch[1]}` };
  }
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\/(?:passport|labs\/passport)(?:\/|$)/i.test(path)) {
    return { contentType: 'passport', entityId: 'observer-passport' };
  }
  const gameMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/games\/([^/]+)/i);
  if (gameMatch) return { contentType: 'game', entityId: gameMatch[1] };
  return {
    contentType: document.body?.dataset?.contentType || '',
    entityId: document.body?.dataset?.entityId || '',
  };
}

function classifyOutboundPlatform(hostname) {
  const h = hostname.toLowerCase();
  if (h.includes('bilibili.com') || h.includes('b23.tv')) return 'bilibili';
  if (h.includes('youtube.com') || h.includes('youtu.be')) return 'youtube';
  if (h.includes('music.163.com')) return 'netease';
  if (h.includes('y.qq.com')) return 'qqmusic';
  if (h.includes('spotify.com')) return 'spotify';
  if (h.includes('music.apple.com')) return 'apple_music';
  if (h.includes('nicovideo.jp')) return 'niconico';
  if (h === 'x.com' || h.endsWith('.x.com') || h.includes('twitter.com')) return 'x';
  if (h.includes('afdian.com')) return 'afdian';
  if (h.includes('github.com')) return 'github';
  return 'external';
}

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

function transmitPayload(endpoint, payload, preferBeacon = false) {
  const body = JSON.stringify(payload);
  if (!preferBeacon) {
    try {
      void fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body,
        keepalive: true,
        credentials: 'include',
        cache: 'no-store',
      }).catch(() => {});
      return;
    } catch {
      /* fall through to sendBeacon */
    }
  }
  try {
    if (typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon(endpoint, blob)) return;
    }
  } catch {
    /* fall through */
  }
  try {
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body,
      keepalive: true,
      credentials: 'include',
      cache: 'no-store',
    }).catch(() => {});
  } catch {
    /* ignore transport failures */
  }
}

function sendEvent(payload, { preferBeacon = false } = {}) {
  if (isPreviewRuntime()) return;
  const apiOrigin = resolveApiOrigin();
  if (!apiOrigin) return;
  const anonymousId = resolveAnonymousId();
  const sessionId = resolveSessionId(true);
  const enriched = {
    anonymousId,
    sessionId,
    pageviewId: currentPageviewId || undefined,
    appSurface: 'wiki_web',
    localHour: new Date().getHours(),
    ...payload,
  };
  transmitPayload(`${apiOrigin}/api/obs/pulse`, enriched, preferBeacon);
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

function markUserActive() {
  lastInteractionAt = Date.now();
}

function currentDwellSnapshot() {
  const now = Date.now();
  const wallMs = pageEnteredAt > 0 ? Math.max(0, now - pageEnteredAt) : 0;
  const liveVisible =
    visibleSince > 0 && document.visibilityState !== 'hidden' ? Math.max(0, now - visibleSince) : 0;
  const visibleMs = visibleAccumulatedMs + liveVisible;
  const activeMs = Math.min(visibleMs, activeAccumulatedMs);
  return {
    wallMs: Math.min(wallMs, 4 * 60 * 60 * 1000),
    visibleMs: Math.min(visibleMs, 2 * 60 * 60 * 1000),
    activeMs: Math.min(activeMs, 60 * 60 * 1000),
  };
}

function startActiveDwellTimers() {
  window.clearInterval(tickTimer);
  window.clearInterval(heartbeatTimer);

  tickTimer = window.setInterval(() => {
    if (!lastTrackedPath || document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastInteractionAt <= ACTIVE_WINDOW_MS) {
      activeAccumulatedMs += 1000;
    }
  }, 1000);

  heartbeatTimer = window.setInterval(() => {
    if (!lastTrackedPath || document.visibilityState === 'hidden') return;
    flushEngagement('heartbeat', false);
  }, HEARTBEAT_INTERVAL_MS);
}

function installWebVitalsObservers() {
  if (typeof PerformanceObserver !== 'function') return;

  let firstHiddenTime = document.visibilityState === 'hidden' ? 0 : Infinity;
  const recordFirstHidden = (event) => {
    if (document.visibilityState === 'hidden' && firstHiddenTime === Infinity) {
      firstHiddenTime = typeof event?.timeStamp === 'number' ? event.timeStamp : performance.now();
    }
  };
  document.addEventListener('visibilitychange', recordFirstHidden, { capture: true, passive: true });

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

function consumeVitalsPayload() {
  if (vitalsDispatched) return undefined;
  const out = {};
  let hasAny = false;
  for (const key of ['LCP', 'INP', 'CLS', 'TTFB', 'FCP']) {
    if (typeof collectedVitals[key] === 'number' && Number.isFinite(collectedVitals[key])) {
      out[key] = collectedVitals[key];
      hasAny = true;
    }
  }
  if (!hasAny) return undefined;
  vitalsDispatched = true;
  return out;
}

function flushEngagement(mode = 'heartbeat', force = false) {
  if (!lastTrackedPath || !currentPageviewId) return;
  if (mode === 'leave' && leaveSentForPageview === currentPageviewId) return;

  maxScrollPct = Math.max(maxScrollPct, computeScrollPercent());
  const { wallMs, visibleMs, activeMs } = currentDwellSnapshot();

  const activeDelta = activeMs - lastReportedActiveMs;
  const visibleDelta = visibleMs - lastReportedVisibleMs;
  const scrollDelta = maxScrollPct - lastReportedScrollPct;

  if (!force && mode === 'heartbeat' && activeDelta < 3000 && visibleDelta < 8000 && scrollDelta < 15) {
    return;
  }

  const vitals = mode === 'leave' || activeMs >= 5000 ? consumeVitalsPayload() : undefined;
  if (mode === 'leave') {
    leaveSentForPageview = currentPageviewId;
  }

  lastReportedActiveMs = Math.max(lastReportedActiveMs, activeMs);
  lastReportedVisibleMs = Math.max(lastReportedVisibleMs, visibleMs);
  lastReportedScrollPct = Math.max(lastReportedScrollPct, maxScrollPct);

  const entity = detectPageEntity(lastTrackedPath);
  sendEvent(
    {
      type: mode,
      path: lastTrackedPath,
      prevPath: currentPrevPath === lastTrackedPath ? '' : currentPrevPath,
      title: String(document.title || '').slice(0, 120),
      locale: document.body?.dataset?.locale || document.documentElement.lang || 'zh',
      seqNo: currentSeqNo || 1,
      contentType: entity.contentType,
      entityId: entity.entityId,
      wallMs,
      visibleMs,
      activeMs,
      durationMs: activeMs > 0 ? activeMs : Math.min(visibleMs, 60_000),
      scrollDepth: maxScrollPct,
      screenWidth: typeof window.innerWidth === 'number' ? Math.round(window.innerWidth) : 0,
      ...(vitals ? { vitals } : {}),
    },
    { preferBeacon: mode === 'leave' && document.visibilityState === 'hidden' },
  );
}

function checkLocaleSwitchAndSearchBounce(path, locale) {
  // 1. Detect same-content locale switch (especially ja/en fallback back to zh)
  try {
    const stripped = stripLocalePrefix(path);
    const raw = window.sessionStorage.getItem(LAST_LOCALE_STORAGE_KEY);
    if (raw) {
      const prev = JSON.parse(raw);
      if (prev?.stripped === stripped && prev?.locale && prev.locale !== locale) {
        sendEvent({
          type: 'event',
          path,
          eventName: 'locale_switch',
          eventKey: `${prev.locale}->${locale}`,
          eventLabel: `${prev.locale} → ${locale}`,
          eventProps: {
            fromLocale: prev.locale,
            toLocale: locale,
            isFallbackToZh: prev.locale !== 'zh' && locale === 'zh',
          },
        });
      }
    }
    window.sessionStorage.setItem(LAST_LOCALE_STORAGE_KEY, JSON.stringify({ stripped, locale }));
  } catch {}

  // 2. Detect search pogo-sticking (returned within 10s after clicking a search result)
  try {
    const rawClick = window.sessionStorage.getItem(LAST_SEARCH_CLICK_KEY);
    if (rawClick) {
      const click = JSON.parse(rawClick);
      const elapsed = Date.now() - Number(click?.ts || 0);
      if (elapsed > 0 && elapsed <= 10_000 && click?.targetPath && click.targetPath !== path) {
        window.sessionStorage.removeItem(LAST_SEARCH_CLICK_KEY);
        sendEvent({
          type: 'event',
          path,
          eventName: 'search_pogo_stick',
          eventKey: String(click.query || '').slice(0, 64),
          eventLabel: `搜索跳回 (${Math.round(elapsed / 1000)}s)`,
          eventProps: {
            query: click.query,
            bouncedFrom: click.targetPath,
            rank: click.rank,
            dwellMs: elapsed,
          },
        });
      } else if (elapsed > 15_000) {
        window.sessionStorage.removeItem(LAST_SEARCH_CLICK_KEY);
      }
    }
  } catch {}
}

function trackCurrentPage() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (document.visibilityState === 'prerender') return;

  const path = normalizeClientPath(window.location.pathname);
  if (!path || path === lastTrackedPath) return;

  if (lastTrackedPath && currentPageviewId) {
    if (visibleSince > 0) {
      visibleAccumulatedMs += Math.max(0, Date.now() - visibleSince);
      visibleSince = 0;
    }
    flushEngagement('leave', true);
  }

  const prevPath = readAndSetPrevPath(path);
  lastTrackedPath = path;
  currentPageviewId = generateId('pv');
  currentSeqNo = nextSessionSeqNo();
  leaveSentForPageview = '';
  editorEditedOnPage = false;
  pageEnteredAt = Date.now();
  visibleAccumulatedMs = 0;
  activeAccumulatedMs = 0;
  lastReportedActiveMs = 0;
  lastReportedVisibleMs = 0;
  lastReportedScrollPct = 0;
  maxScrollPct = computeScrollPercent();
  pageErrorsReported = 0;
  lastInteractionAt = document.visibilityState === 'hidden' ? 0 : pageEnteredAt;
  visibleSince = document.visibilityState === 'hidden' ? 0 : pageEnteredAt;

  const locale = document.body?.dataset?.locale || document.documentElement.lang || 'zh';
  const utm = extractUtmParams();
  const entity = detectPageEntity(path);
  const payload = {
    type: 'pageview',
    path,
    prevPath,
    seqNo: currentSeqNo,
    contentType: entity.contentType,
    entityId: entity.entityId,
    title: String(document.title || '').slice(0, 120),
    locale,
    referrer: String(document.referrer || '').slice(0, 240),
    screenWidth: typeof window.innerWidth === 'number' ? Math.round(window.innerWidth) : 0,
    screenHeight: typeof window.innerHeight === 'number' ? Math.round(window.innerHeight) : 0,
    network: getNetworkEffectiveType(),
    theme: document.documentElement.dataset.theme || '',
    accent: document.documentElement.dataset.interfaceAccent || '',
    firstVisitDay: resolveFirstVisitDay(),
    scrollDepth: maxScrollPct,
    ...utm,
  };

  const send = () => {
    sendEvent(payload);
    checkLocaleSwitchAndSearchBounce(path, locale);

    // Editor & feature-page entry milestones
    if (/\/contribute\/(?:edit|editor)(?:\/|$)/i.test(path)) {
      sendEvent({
        type: 'event',
        path,
        eventName: 'editor_open',
        eventKey: entity.entityId || path,
        eventLabel: '打开在线词条编辑器',
      });
    } else if (/\/(?:passport|labs\/passport)(?:\/|$)/i.test(path)) {
      sendEvent({
        type: 'event',
        path,
        eventName: 'passport_3d_view',
        eventKey: 'observer-passport',
        eventLabel: '查看 3D 观测者护照',
      });
    } else if (/\/(?:games\/memory-corridor|labs\/daily)(?:\/|$)/i.test(path)) {
      sendEvent({
        type: 'event',
        path,
        eventName: 'game_start',
        eventKey: entity.entityId || 'daily',
        eventLabel: String(document.title || '站内小游戏').slice(0, 64),
      });
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(send, { timeout: 1200 });
  } else {
    window.setTimeout(send, 180);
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
  let moveThrottled = 0;
  window.addEventListener(
    'pointermove',
    () => {
      const now = Date.now();
      if (now - moveThrottled > 2000) {
        moveThrottled = now;
        markUserActive();
      }
    },
    { passive: true },
  );
  for (const evt of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(evt, markUserActive, { passive: true });
  }

  let scrollQueued = false;
  window.addEventListener(
    'scroll',
    () => {
      markUserActive();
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

  // Content consumption intent: copy event (records target & length only, never clipboard content)
  let lastCopyAt = 0;
  document.addEventListener(
    'copy',
    () => {
      const now = Date.now();
      if (now - lastCopyAt < 4000) return;
      lastCopyAt = now;
      const path = lastTrackedPath || normalizeClientPath(window.location.pathname);
      if (!path) return;
      const selLen = Math.min(2000, String(window.getSelection?.()?.toString() || '').trim().length);
      if (selLen < 4) return;
      const entity = detectPageEntity(path);
      sendEvent({
        type: 'event',
        path,
        eventName: entity.contentType === 'songs' ? 'lyric_copy' : 'content_copy',
        eventKey: entity.entityId || path,
        eventLabel: String(document.title || path).slice(0, 80),
        eventProps: { charCount: selLen, contentType: entity.contentType || 'page' },
      });
    },
    { passive: true },
  );

  // Editor edit milestone & gallery filter changes
  let lastFilterAt = 0;
  document.addEventListener(
    'input',
    (event) => {
      markUserActive();
      const path = lastTrackedPath || normalizeClientPath(window.location.pathname) || '';
      if (!editorEditedOnPage && /\/contribute\/(?:edit|editor)(?:\/|$)/i.test(path)) {
        const t = event.target;
        if (t instanceof HTMLElement && t.closest('textarea, input, [contenteditable="true"], .cm-editor, .ProseMirror')) {
          editorEditedOnPage = true;
          sendEvent({
            type: 'event',
            path,
            eventName: 'editor_edit',
            eventKey: path,
            eventLabel: '开始编辑词条内容',
          });
        }
      }
    },
    { passive: true },
  );

  document.addEventListener(
    'change',
    (event) => {
      markUserActive();
      const path = lastTrackedPath || normalizeClientPath(window.location.pathname) || '';
      if (/\/gallery(?:\/|$)/i.test(path)) {
        const now = Date.now();
        if (now - lastFilterAt < 1200) return;
        lastFilterAt = now;
        const t = event.target;
        if (t instanceof HTMLSelectElement || t instanceof HTMLInputElement) {
          sendEvent({
            type: 'event',
            path,
            eventName: 'gallery_filter',
            eventKey: String(t.name || t.id || 'filter').slice(0, 64),
            eventLabel: String(t.value || '').slice(0, 80),
          });
        }
      }
    },
    { passive: true },
  );

  // Runtime JS errors & static asset load failures
  window.addEventListener(
    'error',
    (event) => {
      if (pageUnloading || document.visibilityState === 'hidden') return;
      const target = event.target;
      if (target && target !== window && target instanceof HTMLElement) {
        const tag = target.tagName.toLowerCase();
        if (tag === 'link') {
          const rel = (target.getAttribute('rel') || '').toLowerCase();
          if (rel === 'prefetch' || rel === 'preload' || rel === 'modulepreload') return;
        }
        if (tag === 'img' || tag === 'script' || tag === 'link' || tag === 'audio' || tag === 'video') {
          const src = target.getAttribute('src') || target.getAttribute('href') || '';
          if (src && !src.startsWith('data:') && !IGNORED_RESOURCE_SRC_RE.test(src)) {
            reportClientError('resource_error', `${tag.toUpperCase()} 资源加载失败`, src);
          }
        }
        return;
      }
      const msg = event.message || (event.error instanceof Error ? event.error.message : 'Script error');
      if (IGNORED_CLIENT_ERROR_RE.test(msg)) return;
      reportClientError('js_error', msg, event.filename || '');
    },
    true,
  );

  window.addEventListener('unhandledrejection', (event) => {
    if (pageUnloading) return;
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? `${reason.name}: ${reason.message}`
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    if (IGNORED_CLIENT_ERROR_RE.test(msg)) return;
    reportClientError('unhandled_rejection', msg, '');
  });

  // Site search & custom product events
  window.addEventListener('wiki:analytics-event', (event) => {
    const detail = event instanceof CustomEvent ? event.detail : null;
    if (!detail || typeof detail !== 'object') return;
    const path = lastTrackedPath || normalizeClientPath(window.location.pathname) || '/';
    const name = String(detail.name || detail.event || '').trim();
    if (!name) return;

    if (name === 'site_search') {
      const query = String(detail.query || '').trim();
      if (!query) return;
      pendingSearchDetail = {
        type: 'event',
        path,
        eventName: 'site_search',
        eventKey: query.slice(0, 64),
        resultCount: Number(detail.resultCount ?? 0),
        eventProps: { resultCount: Number(detail.resultCount ?? 0), kind: detail.kind || 'all' },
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

    if (name === 'search_select') {
      const query = String(detail.query || '').trim().slice(0, 64);
      const targetPath = String(detail.targetPath || detail.path || '').slice(0, 140);
      const rank = Number(detail.rank || 1);
      try {
        window.sessionStorage.setItem(
          LAST_SEARCH_CLICK_KEY,
          JSON.stringify({ query, targetPath, rank, ts: Date.now() }),
        );
      } catch {}
      sendEvent({
        type: 'event',
        path,
        eventName: 'search_select',
        eventKey: query || targetPath,
        eventLabel: `#${rank} ${String(detail.title || targetPath).slice(0, 80)}`,
        eventProps: { query, targetPath, rank },
      });
      return;
    }

    if (name === 'funnel' && detail.stage) {
      sendEvent({
        type: 'event',
        path,
        eventName: 'funnel',
        eventKey: String(detail.stage),
        eventLabel: String(detail.label || ''),
        utmCampaign: sessionUtmCampaign,
      });
      return;
    }

    sendEvent({
      type: 'event',
      path,
      eventName: name.slice(0, 48),
      eventKey: String(detail.entityId || detail.query || detail.key || '').slice(0, 120),
      eventLabel: String(detail.label || '').slice(0, 120),
      entityId: typeof detail.entityId === 'string' ? detail.entityId.slice(0, 120) : undefined,
      eventProps: detail.props && typeof detail.props === 'object' ? detail.props : undefined,
    });
  });

  // Identity stitch heartbeat once account state hydrates with a logged-in user
  let stitchedUserId = '';
  window.addEventListener('kamitsubaki-account-state', (event) => {
    const detail = event instanceof CustomEvent ? event.detail : null;
    const uid = detail?.viewer?.userId || detail?.userId || '';
    if (uid && uid !== stitchedUserId && lastTrackedPath && currentPageviewId) {
      stitchedUserId = String(uid);
      flushEngagement('heartbeat', true);
    }
  });

  // Delegated click tracking for outbound links, music platforms, gallery lightbox, editor & passport actions
  document.addEventListener(
    'click',
    (event) => {
      markUserActive();
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const path = lastTrackedPath || normalizeClientPath(window.location.pathname) || '/';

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

      // Gallery PhotoSwipe lightbox trigger
      const pswpTrigger = target.closest('[data-pswp-src], [data-gallery-lightbox], .gallery-card__media');
      if (pswpTrigger && /\/gallery(?:\/|$)/i.test(path)) {
        sendEvent({
          type: 'event',
          path,
          eventName: 'gallery_lightbox',
          eventKey: String(pswpTrigger.getAttribute('data-gallery-id') || path).slice(0, 120),
          eventLabel: '查看大图预览',
        });
      }

      // 3D Passport export / download buttons
      if (/\/(?:passport|labs\/passport)(?:\/|$)/i.test(path)) {
        const exportBtn = target.closest(
          '[data-passport-export], [data-export-zip], [data-export-png], [data-p3d-export-current], [data-p3d-export-all]',
        );
        if (exportBtn) {
          sendEvent({
            type: 'event',
            path,
            eventName: 'passport_3d_export',
            eventKey: exportBtn.hasAttribute('data-p3d-export-all') ? 'passport-zip' : 'passport-png',
            eventLabel: (exportBtn.textContent || '导出 3D 护照').trim().slice(0, 64),
          });
        }
      }

      // Editor save draft / submit buttons
      if (/\/contribute\/(?:edit|editor)(?:\/|$)/i.test(path)) {
        const btn = target.closest('button');
        if (btn) {
          const action = (btn.getAttribute('data-editor-action') || btn.textContent || '').trim();
          if (/草稿|draft|暂存/i.test(action)) {
            sendEvent({
              type: 'event',
              path,
              eventName: 'editor_save_draft',
              eventKey: path,
              eventLabel: '保存词条草稿',
            });
          } else if (/提交审核|提交修改|submit/i.test(action)) {
            sendEvent({
              type: 'event',
              path,
              eventName: 'editor_submit',
              eventKey: path,
              eventLabel: '提交词条审核',
            });
          }
        }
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
          const platform = classifyOutboundPlatform(host);
          sendEvent({
            type: 'event',
            path,
            eventName: 'outbound',
            eventKey: dest.href,
            eventLabel: (anchor.textContent || host).trim().slice(0, 80),
            eventProps: { platform, host },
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

  window.__KAMITSUBAKI_TRACK_EVENT__ = (eventName, detail = {}) => {
    const cleanName = String(eventName || '').trim().slice(0, 64);
    const path = lastTrackedPath || normalizeClientPath(window.location.pathname);
    if (!cleanName || !path) return;
    sendEvent({
      type: 'event',
      path,
      eventName: cleanName,
      eventKey: String(detail?.eventKey || detail?.key || 'observer-passport').slice(0, 120),
      eventLabel: String(detail?.eventLabel || detail?.label || cleanName).slice(0, 80),
      ...(detail?.eventProps && typeof detail.eventProps === 'object' ? { eventProps: detail.eventProps } : {}),
    });
  };

  installWebVitalsObservers();
  installGlobalTelemetryListeners();
  startActiveDwellTimers();
  trackCurrentPage();

  document.addEventListener('astro:before-swap', () => {
    pageUnloading = true;
    if (visibleSince > 0) {
      visibleAccumulatedMs += Math.max(0, Date.now() - visibleSince);
      visibleSince = 0;
    }
    flushEngagement('leave', true);
  });

  document.addEventListener('astro:page-load', () => {
    pageUnloading = false;
    trackCurrentPage();
  });

  window.addEventListener('beforeunload', () => {
    pageUnloading = true;
  });

  window.addEventListener('pageshow', () => {
    pageUnloading = false;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (visibleSince > 0) {
        visibleAccumulatedMs += Math.max(0, Date.now() - visibleSince);
        visibleSince = 0;
      }
      flushEngagement('heartbeat', true);
    } else if (lastTrackedPath) {
      visibleSince = Date.now();
      markUserActive();
    }
  });

  window.addEventListener('pagehide', () => {
    pageUnloading = true;
    if (visibleSince > 0) {
      visibleAccumulatedMs += Math.max(0, Date.now() - visibleSince);
      visibleSince = 0;
    }
    flushEngagement('leave', true);
  });
}

initSiteAnalytics();
