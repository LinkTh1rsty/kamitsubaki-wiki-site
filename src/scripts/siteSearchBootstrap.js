// Lightweight trigger shell for SiteSearch.
// Defers siteSearch.css (498 lines), siteSearch.js and cjkSearch/Pagefind until the user
// clicks a search button, presses Cmd/Ctrl+K, or dispatches wiki:open-search.
import siteSearchCssUrl from '../styles/siteSearch.css?url';
import { getSearchShortcut } from '../lib/searchShortcut.mjs';
import { ensureStylesheet, prefetchStylesheet, scheduleAfterLoad } from '../lib/lazyAsset.js';

let runtimePromise = null;
let loaded = false;

function updateShortcutHints() {
  const shortcut = getSearchShortcut({
    platform: navigator.platform,
    userAgent: navigator.userAgent,
  });
  document.querySelectorAll('[data-search-shortcut]').forEach((hint) => {
    if (hint.textContent !== shortcut) hint.textContent = shortcut;
  });
}

function loadSearchRuntime() {
  if (!runtimePromise) {
    runtimePromise = Promise.all([
      ensureStylesheet(siteSearchCssUrl, 'site-search'),
      import('./siteSearch.js'),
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

function installBootstrap() {
  if (typeof window === 'undefined' || window.__KAMITSUBAKI_SEARCH_BOOTSTRAP__) return;
  window.__KAMITSUBAKI_SEARCH_BOOTSTRAP__ = true;

  updateShortcutHints();

  const onClick = (event) => {
    if (loaded) return;
    const trigger = event.target instanceof Element ? event.target.closest('[data-search-open]') : null;
    if (!trigger) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void loadSearchRuntime().then(() => {
      window.dispatchEvent(new CustomEvent('wiki:open-search', { detail: { trigger } }));
    });
  };

  const onPointerOver = (event) => {
    if (loaded) return;
    const trigger = event.target instanceof Element ? event.target.closest('[data-search-open]') : null;
    if (trigger) prefetchStylesheet(siteSearchCssUrl);
  };

  const onOpenSearch = (event) => {
    if (loaded) return;
    const detail = event instanceof CustomEvent ? event.detail : {};
    void loadSearchRuntime().then(() => {
      window.dispatchEvent(new CustomEvent('wiki:open-search', { detail }));
    });
  };

  const onKeyDown = (event) => {
    if (loaded || event.defaultPrevented) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      void loadSearchRuntime().then(() => {
        window.dispatchEvent(new CustomEvent('wiki:open-search', { detail: {} }));
      });
    }
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('pointerover', onPointerOver, { passive: true });
  window.addEventListener('wiki:open-search', onOpenSearch);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('astro:page-load', updateShortcutHints);

  scheduleAfterLoad(() => {
    if (!loaded) prefetchStylesheet(siteSearchCssUrl);
  }, 4200);
}

installBootstrap();
