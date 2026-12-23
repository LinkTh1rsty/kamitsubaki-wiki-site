// Lightweight trigger shell for SupportDialog.
// Defers supportDialog.css, supportQr.css, and supportDialog.js until the user clicks a support trigger.
import supportDialogCssUrl from '../styles/supportDialog.css?url';
import supportQrCssUrl from '../styles/supportQr.css?url';
import { ensureStylesheet, prefetchStylesheet } from '../lib/lazyAsset.js';

let runtimePromise = null;
let loaded = false;

function loadSupportRuntime() {
  if (!runtimePromise) {
    runtimePromise = Promise.all([
      ensureStylesheet(supportDialogCssUrl, 'support-dialog'),
      ensureStylesheet(supportQrCssUrl, 'support-qr'),
      import('./supportDialog.js'),
    ]).then(([, , mod]) => {
      loaded = true;
      mod.initializeSupportDialog(document);
      return mod;
    }).catch((err) => {
      runtimePromise = null;
      throw err;
    });
  }
  return runtimePromise;
}

function installBootstrap() {
  if (typeof window === 'undefined' || window.__KAMITSUBAKI_SUPPORT_BOOTSTRAP__) return;
  window.__KAMITSUBAKI_SUPPORT_BOOTSTRAP__ = true;

  document.addEventListener('click', (event) => {
    if (loaded) return;
    const button = event.target instanceof Element ? event.target.closest('[data-support-open]') : null;
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void loadSupportRuntime().then(() => {
      if (button instanceof HTMLElement) button.click();
    });
  }, true);

  document.addEventListener('pointerover', (event) => {
    if (loaded) return;
    const button = event.target instanceof Element ? event.target.closest('[data-support-open]') : null;
    if (button) {
      prefetchStylesheet(supportDialogCssUrl);
      prefetchStylesheet(supportQrCssUrl);
    }
  }, { passive: true });
}

installBootstrap();
