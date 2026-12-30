// Lightweight progressive-enhancement runtime for public cumulative content view counts.
// Discovers `[data-view-count-target]` elements on the page and fetches counts in a single
// batched request to `/api/public/v1/views` without blocking rendering or causing layout shift.
import { iconMarkup } from '../lib/icons.mjs';
import {
  formatViewLabel,
  formatViewNumber,
  normalizeViewNumber,
  resolveViewTargetKeyFromPath,
} from '../lib/viewCountPresentation.mjs';

const MAX_BATCH = 60;
const SESSION_SEEN_PREFIX = 'kamitsubaki:vc:seen:';
const viewsMemoryCache = new Map();
const inFlightRequests = new Map();

function resolveApiOrigin() {
  const raw =
    document.body?.dataset?.publicApi ||
    document.querySelector('[data-article-api]')?.getAttribute('data-article-api') ||
    '';
  return String(raw || '').trim().replace(/\/+$/, '');
}

function resolvePageLocale() {
  return document.body?.dataset?.locale || document.documentElement?.lang || 'zh';
}

function resolveElementTargetKey(el) {
  const raw = String(el.getAttribute('data-view-count-target') || '').trim();
  if (!raw || raw === 'auto') {
    return resolveViewTargetKeyFromPath(window.location.pathname);
  }
  if (raw.startsWith('/')) {
    return resolveViewTargetKeyFromPath(raw);
  }
  return raw.toLowerCase();
}

function markSeenInSession(targetKey) {
  try {
    const key = `${SESSION_SEEN_PREFIX}${targetKey}`;
    const already = window.sessionStorage.getItem(key) === '1';
    if (!already) window.sessionStorage.setItem(key, '1');
    return !already;
  } catch {
    return false;
  }
}

function renderViewNode(el, count, locale) {
  const isCurrent = el.getAttribute('data-view-count-current') === 'true';
  const compact = el.getAttribute('data-view-count-compact') === 'true';
  const numberOnly = el.getAttribute('data-view-count-mode') === 'number';
  const showZero = el.getAttribute('data-view-count-show-zero') === 'true';

  const safeCount = isCurrent ? Math.max(1, normalizeViewNumber(count)) : normalizeViewNumber(count);
  if (!isCurrent && !showZero && safeCount <= 0) {
    el.hidden = true;
    return;
  }

  const label = formatViewLabel(safeCount, locale, { compact });
  const text = numberOnly ? formatViewNumber(safeCount, locale, { compact }) : label;
  el.setAttribute('aria-label', formatViewLabel(safeCount, locale));
  el.title = formatViewLabel(safeCount, locale);
  el.innerHTML = `${iconMarkup('eye')}<span class="wiki-view-count__text">${text}</span>`;
  el.dataset.viewCountHydrated = 'true';
  el.hidden = false;
}

/**
 * @param {ParentNode} [root]
 * @param {{ force?: boolean }} [options]
 */
export async function hydrateContentViews(root = document, { force = false } = {}) {
  if (typeof window === 'undefined' || !root || typeof root.querySelectorAll !== 'function') return;
  const apiOrigin = resolveApiOrigin();
  if (!apiOrigin) return;

  const nodes = [...root.querySelectorAll('[data-view-count-target]')].filter((el) => {
    if (!force && el.dataset.viewCountHydrated === 'true') return false;
    if (el.parentElement?.closest('[hidden]')) return false;
    if (el.closest('details:not([open])')) return false;
    return true;
  });
  if (!nodes.length) return;

  const locale = resolvePageLocale();
  const buckets = new Map();
  const pendingWaiters = [];
  for (const el of nodes) {
    const key = resolveElementTargetKey(el);
    if (!key) continue;
    if (!force && viewsMemoryCache.has(key)) {
      renderViewNode(el, viewsMemoryCache.get(key), locale);
      continue;
    }
    if (!force && inFlightRequests.has(key)) {
      pendingWaiters.push(
        inFlightRequests.get(key).then(() => {
          if (viewsMemoryCache.has(key)) renderViewNode(el, viewsMemoryCache.get(key), locale);
        }),
      );
      continue;
    }
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(el);
  }
  const allKeys = [...buckets.keys()];
  if (!allKeys.length) {
    if (pendingWaiters.length) await Promise.all(pendingWaiters);
    return;
  }

  for (let i = 0; i < allKeys.length; i += MAX_BATCH) {
    const slice = allKeys.slice(i, i + MAX_BATCH);
    const job = (async () => {
      try {
        const url = `${apiOrigin}/api/public/v1/views?keys=${encodeURIComponent(slice.join(','))}`;
        const response = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
        });
        if (!response.ok) return;
        const payload = await response.json();
        const counts = payload?.data?.counts;
        if (!counts || typeof counts !== 'object') return;
        for (const key of slice) {
          const raw = normalizeViewNumber(counts[key]);
          const targets = buckets.get(key) || [];
          const hasCurrent = targets.some((el) => el.getAttribute('data-view-count-current') === 'true');
          const firstVisit = hasCurrent ? markSeenInSession(key) : false;
          const effectiveCount = firstVisit && raw === 0 ? 1 : raw;
          viewsMemoryCache.set(key, effectiveCount);
          for (const el of targets) {
            renderViewNode(el, effectiveCount, locale);
          }
        }
      } catch {
        // Progressive enhancement: never interrupt page reading on telemetry read errors.
      } finally {
        for (const key of slice) {
          if (inFlightRequests.get(key) === job) inFlightRequests.delete(key);
        }
      }
    })();
    for (const key of slice) inFlightRequests.set(key, job);
    pendingWaiters.push(job);
  }
  if (pendingWaiters.length) await Promise.all(pendingWaiters);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const boot = () => {
    void hydrateContentViews(document);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
  window.addEventListener('astro:page-load', boot);
}
