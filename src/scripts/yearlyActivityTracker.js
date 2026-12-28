import { apiBase, state } from './accountStore.js';

const PING_CACHE_KEY = 'kamitsubaki-yearly-ping-v2';

function detectDeviceBucket() {
  const w = window.innerWidth || 0;
  if (w > 0 && w < 768) return 'mobile';
  if (w >= 768 && w < 1100) return 'tablet';
  return 'desktop';
}

function detectPageLocale() {
  const m = window.location.pathname.match(/^\/(zh-tw|zh-hk|zh|ja|en)(?:\/|$)/i);
  return m ? m[1].toLowerCase() : 'zh';
}

function detectPageActivity() {
  const path = window.location.pathname;
  const dbMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/database\/([^/]+)\/(.+?)\/?$/);
  if (dbMatch) {
    return { kind: 'entry_view', entityType: dbMatch[1], entityId: dbMatch[2].replace(/\/$/, '') };
  }
  const articleMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/articles\/read\/([^/]+)\/?$/);
  if (articleMatch) {
    return { kind: 'entry_view', entityType: 'article', entityId: articleMatch[1] };
  }
  const profileMatch = path.match(/^\/(?:zh|zh-tw|zh-hk|ja|en)\/u\/([^/]+)\/?$/);
  if (profileMatch) {
    return { kind: 'entry_view', entityType: 'profile_visit', entityId: profileMatch[1] };
  }
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\/gallery(?:\/|$)/.test(path)) {
    return { kind: 'entry_view', entityType: 'gallery' };
  }
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\/timeline(?:\/|$)/.test(path)) {
    return { kind: 'entry_view', entityType: 'timeline' };
  }
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\/(?:nearby|groups)(?:\/|$)/.test(path)) {
    return { kind: 'entry_view', entityType: 'nearby' };
  }
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\/observer(?:\/|$)/.test(path)) {
    return { kind: 'entry_view', entityType: 'observer' };
  }
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\/(?:community|events)(?:\/|$)/.test(path)) {
    return { kind: 'entry_view', entityType: 'community' };
  }
  if (/^\/(?:zh|zh-tw|zh-hk|ja|en)\/labs\/daily\/?$/.test(path)) {
    return { kind: 'daily_challenge' };
  }
  return { kind: 'visit', entityType: 'site' };
}

function sendActivityPing(payload) {
  if (!state.viewer?.userId) return;
  const enriched = {
    ...payload,
    localHour: new Date().getHours(),
    locale: detectPageLocale(),
    device: detectDeviceBucket(),
  };
  const url = `${apiBase.replace(/\/$/, '')}/api/account/activity-ping`;
  fetch(url, {
    method: 'POST',
    credentials: 'include',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(enriched),
  }).catch(() => {});
}

export function initYearlyActivityTracker() {
  if (window.__kamitsubakiActivityTracked) return;
  window.__kamitsubakiActivityTracked = true;

  let pagePingSent = false;
  let visibleSince = document.visibilityState === 'hidden' ? 0 : Date.now();
  let accumulatedMs = 0;
  let dwellFlushed = false;

  const maybeSendPageView = () => {
    if (pagePingSent || !state.viewer?.userId) return;
    const activity = detectPageActivity();
    if (!activity) return;

    const dedupeKey = `${state.viewer.userId}:${window.location.pathname}`;
    try {
      const seen = JSON.parse(sessionStorage.getItem(PING_CACHE_KEY) || '[]');
      if (Array.isArray(seen) && seen.includes(dedupeKey)) {
        pagePingSent = true;
        return;
      }
      const next = [...(Array.isArray(seen) ? seen.slice(-120) : []), dedupeKey];
      sessionStorage.setItem(PING_CACHE_KEY, JSON.stringify(next));
    } catch {}

    pagePingSent = true;
    sendActivityPing(activity);
  };

  const flushDwell = () => {
    if (dwellFlushed || !state.viewer?.userId) return;
    if (visibleSince > 0) {
      accumulatedMs += Math.max(0, Date.now() - visibleSince);
      visibleSince = 0;
    }
    const seconds = Math.min(300, Math.round(accumulatedMs / 1000));
    if (seconds < 3) return;
    dwellFlushed = true;
    sendActivityPing({ kind: 'dwell', dwellSeconds: seconds });
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (visibleSince > 0) {
        accumulatedMs += Math.max(0, Date.now() - visibleSince);
        visibleSince = 0;
      }
      flushDwell();
    } else {
      visibleSince = Date.now();
    }
  });
  window.addEventListener('pagehide', flushDwell);

  // Capture high-value in-site milestones for next-year Wrapped & product telemetry
  const featureThrottle = new Set();
  window.addEventListener('wiki:analytics-event', (event) => {
    if (!state.viewer?.userId) return;
    const detail = event instanceof CustomEvent ? event.detail || {} : {};
    const name = String(detail.name || detail.event || '').trim();
    if (!name) return;
    const mapped =
      name === 'search_submit' || name === 'search_select'
        ? 'search'
        : name === 'observer_ask' || name === 'ai_ask'
          ? 'ai_ask'
          : name === 'album_3d_inspect'
            ? 'album_3d_inspect'
            : name === 'group_copy' || name === 'group_join' || name === 'group_connect'
              ? 'group_connect'
              : name === 'profile_share'
                ? 'profile_share'
                : null;
    if (!mapped) return;
    const throttleKey = `${mapped}:${String(detail.entityId || '')}`;
    if (featureThrottle.has(throttleKey)) return;
    featureThrottle.add(throttleKey);
    sendActivityPing({
      kind: 'feature_use',
      feature: mapped,
      entityId: typeof detail.entityId === 'string' ? detail.entityId : undefined,
    });
  });

  window.addEventListener('kamitsubaki-account-state', maybeSendPageView);
  maybeSendPageView();
}
