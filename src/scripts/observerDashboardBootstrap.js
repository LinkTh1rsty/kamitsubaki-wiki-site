// Lightweight trigger shell for ObserverDashboard.
// Keeps the floating launcher visible immediately while deferring activityCenter.css,
// observerDashboard.css (1,690 lines) and observerDashboard.js until intent or idle.
import activityCenterCssUrl from '../styles/activityCenter.css?url';
import observerDashboardCssUrl from '../styles/observerDashboard.css?url';
import { ensureStylesheet, prefetchStylesheet, scheduleIdle } from '../lib/lazyAsset.js';

let runtimePromise = null;
let loaded = false;

function loadDashboardRuntime() {
  if (!runtimePromise) {
    runtimePromise = Promise.all([
      ensureStylesheet(activityCenterCssUrl, 'activity-center'),
      ensureStylesheet(observerDashboardCssUrl, 'observer-dashboard'),
      import('./observerDashboard.js'),
    ]).then(([, , mod]) => {
      loaded = true;
      document.querySelectorAll('[data-observer-dashboard]').forEach((root) => {
        mod.initObserverDashboard(root);
      });
      return mod;
    }).catch((err) => {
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

function installBootstrap() {
  if (typeof window === 'undefined' || window.__KAMITSUBAKI_DASHBOARD_BOOTSTRAP__) return;
  window.__KAMITSUBAKI_DASHBOARD_BOOTSTRAP__ = true;

  revealLaunchers();

  const onClick = (event) => {
    if (loaded) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const openBtn = target.closest('[data-dashboard-open]');
    if (openBtn) {
      event.preventDefault();
      event.stopImmediatePropagation();
      void loadDashboardRuntime().then(() => {
        if (openBtn instanceof HTMLElement) openBtn.click();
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

  document.addEventListener('click', onClick, true);
  document.addEventListener('pointerover', onPointerOver, { passive: true });
  window.addEventListener('hashchange', onHashOrSection);
  window.addEventListener('wiki-dashboard-section', onSectionEvent);
  document.addEventListener('astro:page-load', revealLaunchers);

  if (location.hash === '#social-contact') {
    void loadDashboardRuntime();
  } else {
    scheduleIdle(() => {
      if (!loaded) {
        prefetchStylesheet(activityCenterCssUrl);
        prefetchStylesheet(observerDashboardCssUrl);
      }
    }, 4000);
  }
}

installBootstrap();
