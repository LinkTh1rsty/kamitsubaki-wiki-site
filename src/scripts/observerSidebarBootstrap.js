// Lightweight (~1 KB) trigger shell for ObserverSidebar.
// Defers the 4,065-line observerSidebar.css and 86 KB observerSidebar.js runtime
// until the user hovers/opens the rail, presses Cmd/Ctrl+I, or returns from Studio.
import observerSidebarCssUrl from '../styles/observerSidebar.css?url';
import { ensureStylesheet, prefetchStylesheet, scheduleAfterLoad } from '../lib/lazyAsset.js';

const AUTO_OPEN_KEY = 'kamitsubaki:observer-auto-open:v1';
let runtimePromise = null;
let loaded = false;

export function loadObserverSidebarRuntime() {
  if (!runtimePromise) {
    runtimePromise = Promise.all([
      ensureStylesheet(observerSidebarCssUrl, 'obs-sidebar'),
      import('./observerSidebar.js'),
    ]).then(([, mod]) => {
      loaded = true;
      return mod;
    }).catch((err) => {
      runtimePromise = null;
      throw err;
    });
  }
  return runtimePromise;
}

function hasPendingAutoOpen() {
  try {
    return Boolean(window.sessionStorage.getItem(AUTO_OPEN_KEY));
  } catch {
    return false;
  }
}

function installBootstrap() {
  if (typeof window === 'undefined' || window.__KAMITSUBAKI_OBS_BOOTSTRAP__) return;
  window.__KAMITSUBAKI_OBS_BOOTSTRAP__ = true;

  if (document.querySelector('[data-obs-studio]')) return;

  const onClick = (event) => {
    if (loaded) return;
    const trigger = event.target instanceof Element ? event.target.closest('[data-obs-rail-open]') : null;
    if (!trigger) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void loadObserverSidebarRuntime().then(() => {
      window.dispatchEvent(new CustomEvent('wiki:open-observer', { detail: { trigger } }));
    });
  };

  const onPointerEnter = (event) => {
    if (loaded) return;
    const trigger = event.target instanceof Element ? event.target.closest('[data-obs-rail-open]') : null;
    if (trigger) prefetchStylesheet(observerSidebarCssUrl);
  };

  const onOpenEvent = (event) => {
    if (loaded) return;
    const detail = event instanceof CustomEvent ? event.detail : {};
    void loadObserverSidebarRuntime().then(() => {
      window.dispatchEvent(new CustomEvent('wiki:open-observer', { detail }));
    });
  };

  const onKeyDown = (event) => {
    if (loaded || event.defaultPrevented) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'i') {
      event.preventDefault();
      void loadObserverSidebarRuntime().then(() => {
        window.dispatchEvent(new CustomEvent('wiki:open-observer', { detail: {} }));
      });
    }
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('pointerover', onPointerEnter, { passive: true });
  window.addEventListener('wiki:open-observer', onOpenEvent);
  document.addEventListener('keydown', onKeyDown);

  if (hasPendingAutoOpen()) {
    void loadObserverSidebarRuntime();
  } else {
    // Silently warm CSS stylesheet in browser cache after initial render settles.
    scheduleAfterLoad(() => {
      if (!loaded) prefetchStylesheet(observerSidebarCssUrl);
    }, 3500);
  }
}

installBootstrap();
