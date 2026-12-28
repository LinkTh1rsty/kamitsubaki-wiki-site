// Lightweight trigger shell for ObserverDashboard.
// Keeps the floating launcher visible immediately while deferring activityCenter.css,
// observerDashboard.css and observerDashboard.js until intent, unread auto-open, or idle.
import activityCenterCssUrl from '../styles/activityCenter.css?url';
import observerDashboardCssUrl from '../styles/observerDashboard.css?url';
import { ensureStylesheet, prefetchStylesheet, scheduleAfterLoad } from '../lib/lazyAsset.js';
import {
  dashboardDay,
  dashboardPreferences,
  dashboardShouldOpen,
  reminderKey,
} from '../lib/dashboardPolicy.mjs';

let runtimePromise = null;
let loaded = false;
let userInteracted = false;

function loadDashboardRuntime() {
  if (!runtimePromise) {
    runtimePromise = Promise.all([
      ensureStylesheet(activityCenterCssUrl, 'activity-center'),
      ensureStylesheet(observerDashboardCssUrl, 'observer-dashboard'),
      import('./observerDashboard.js'),
    ])
      .then(([, , mod]) => {
        loaded = true;
        document.querySelectorAll('[data-observer-dashboard]').forEach((root) => {
          mod.initObserverDashboard(root);
        });
        return mod;
      })
      .catch((err) => {
        runtimePromise = null;
        throw err;
      });
  }
  return runtimePromise;
}

function revealLaunchers() {
  document.querySelectorAll('[data-observer-dashboard] [data-dashboard-open]').forEach((btn) => {
    if (btn instanceof HTMLElement) btn.hidden = false;
  });
}

function syncBootstrapNoticeSignals(detail) {
  if (loaded) return;
  const root = document.querySelector('[data-observer-dashboard]');
  if (!(root instanceof HTMLElement)) return;
  const items = Array.isArray(detail?.announcements?.items) ? detail.announcements.items : [];
  const featuredId = detail?.announcements?.featuredId || items[0]?.id || '';
  const featured = items.find((item) => item && item.id === featuredId) || items[0] || null;
  const key = reminderKey(featured);
  const prefs = dashboardPreferences(window, root.dataset.preview === 'true');
  const stored = prefs.read();

  // Keep launcher unread dot live even while the dialog bundle stays unloaded.
  const dot = root.querySelector('[data-dashboard-dot]');
  if (dot instanceof HTMLElement) {
    dot.hidden = !key || stored?.reminder === key;
  }

  // Respect admin switch `display.announcementsAutoOpen` and yield when an independent site popup is active.
  const autoOpenAllowed =
    !detail?.siteConfig?.popup?.enabled &&
    detail?.siteConfig?.display?.announcementsAutoOpen !== false &&
    document.documentElement.dataset.sitePopupActive !== 'true' &&
    document.documentElement.dataset.announcementsAutoOpen !== 'false';
  if (!autoOpenAllowed) return;

  if (
    dashboardShouldOpen({
      home: root.dataset.home === 'true',
      hash: location.hash,
      visible: document.visibilityState === 'visible',
      intro: document.documentElement.classList.contains('site-intro-enabled'),
      interacted: userInteracted,
      stored,
      day: dashboardDay(),
      important: key,
    })
  ) {
    void loadDashboardRuntime();
  }
}

function installBootstrap() {
  if (typeof window === 'undefined' || window.__KAMITSUBAKI_DASHBOARD_BOOTSTRAP__) return;
  window.__KAMITSUBAKI_DASHBOARD_BOOTSTRAP__ = true;

  revealLaunchers();

  const markInteracted = (event) => {
    if (loaded) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-site-intro]')) return;
    userInteracted = true;
  };
  document.addEventListener('pointerdown', markInteracted, { capture: true, passive: true });
  document.addEventListener('wheel', markInteracted, { passive: true });

  const onClick = (event) => {
    if (loaded) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const openBtn = target.closest('[data-dashboard-open]');
    if (openBtn) {
      event.preventDefault();
      event.stopImmediatePropagation();
      void loadDashboardRuntime().then(() => {
        // On a first visit the runtime opens the panel by itself; a second click would close it again.
        if (openBtn instanceof HTMLElement && openBtn.getAttribute('aria-expanded') !== 'true') openBtn.click();
      });
      return;
    }
    const anchor = target.closest('a[href]');
    if (anchor instanceof HTMLAnchorElement) {
      try {
        const u = new URL(anchor.href);
        if (u.origin === location.origin && u.pathname === location.pathname && u.hash === '#social-contact') {
          event.preventDefault();
          history.pushState(null, '', u);
          void loadDashboardRuntime();
        }
      } catch {}
    }
  };

  const onPointerOver = (event) => {
    if (loaded) return;
    const btn = event.target instanceof Element ? event.target.closest('[data-dashboard-open]') : null;
    if (btn) {
      prefetchStylesheet(activityCenterCssUrl);
      prefetchStylesheet(observerDashboardCssUrl);
    }
  };

  const onHashOrSection = () => {
    if (loaded) return;
    if (location.hash === '#social-contact') {
      void loadDashboardRuntime();
    }
  };

  const onSectionEvent = (event) => {
    if (loaded) return;
    const detail = event instanceof CustomEvent ? event.detail : {};
    void loadDashboardRuntime().then(() => {
      window.dispatchEvent(new CustomEvent('wiki-dashboard-section', { detail }));
    });
  };

  const onBootstrapReady = (event) => {
    const detail = event instanceof CustomEvent ? event.detail : window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__;
    syncBootstrapNoticeSignals(detail);
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('pointerover', onPointerOver, { passive: true });
  window.addEventListener('hashchange', onHashOrSection);
  window.addEventListener('wiki-dashboard-section', onSectionEvent);
  window.addEventListener('wiki-public-bootstrap-ready', onBootstrapReady);
  window.addEventListener('wiki-site-intro-complete', () => {
    if (window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__) {
      syncBootstrapNoticeSignals(window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__) {
      syncBootstrapNoticeSignals(window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__);
    }
  });
  document.addEventListener('astro:page-load', revealLaunchers);

  if (window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__) {
    syncBootstrapNoticeSignals(window.__KAMITSUBAKI_PUBLIC_BOOTSTRAP__);
  }

  if (location.hash === '#social-contact') {
    void loadDashboardRuntime();
  } else {
    scheduleAfterLoad(() => {
      if (!loaded) {
        prefetchStylesheet(activityCenterCssUrl);
        prefetchStylesheet(observerDashboardCssUrl);
      }
    }, 4000);
  }
}

installBootstrap();
