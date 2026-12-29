import { detectInstallPlatform, isStandaloneMode } from '../lib/pwaInstall.mjs';

const INIT_FLAG = '__KAMITSUBAKI_SITE_PWA_INIT__';

let deferredPrompt = null;
let installed = false;
let installing = false;

function getDialog() {
  return document.querySelector('[data-pwa-dialog]');
}

function getTriggers() {
  return [...document.querySelectorAll('[data-pwa-install-trigger]')];
}

function showFeedback(text) {
  const statusEl = document.querySelector('[data-pwa-toast]');
  if (!(statusEl instanceof HTMLElement) || !text) return;
  statusEl.textContent = text;
  statusEl.hidden = false;
  statusEl.dataset.open = 'true';
  window.clearTimeout(Number(statusEl.dataset.timerId || 0));
  const timerId = window.setTimeout(() => {
    statusEl.dataset.open = 'false';
    window.setTimeout(() => {
      if (statusEl.dataset.open === 'false') statusEl.hidden = true;
    }, 220);
  }, 3400);
  statusEl.dataset.timerId = String(timerId);
}

function syncUi() {
  const standalone = installed || isStandaloneMode(window);
  document.documentElement.dataset.pwaDisplayMode = standalone ? 'standalone' : 'browser';
  const ready = !standalone && Boolean(deferredPrompt);

  for (const trigger of getTriggers()) {
    if (!(trigger instanceof HTMLElement)) continue;
    trigger.hidden = standalone;
    trigger.dataset.pwaReady = ready ? 'true' : 'false';
    const hint = trigger.querySelector('[data-pwa-hint]');
    if (hint instanceof HTMLElement) {
      const nextText = ready ? hint.dataset.readyText : hint.dataset.guideText;
      if (nextText) hint.textContent = nextText;
    }
  }

  const dialog = getDialog();
  if (dialog instanceof HTMLDialogElement) {
    const nativeBtn = dialog.querySelector('[data-pwa-native-install]');
    if (nativeBtn instanceof HTMLButtonElement) {
      nativeBtn.hidden = !ready;
      nativeBtn.disabled = installing;
    }
    if (standalone && dialog.open) {
      closeDialog(dialog);
    }
  }
}

function populatePlatformSteps(dialog) {
  const stepsContainer = dialog.querySelector('[data-pwa-steps]');
  if (!(stepsContainer instanceof HTMLOListElement)) return;
  let map = {};
  try {
    map = JSON.parse(dialog.dataset.stepsMap || '{}');
  } catch {
    map = {};
  }
  const platform = detectInstallPlatform(navigator.userAgent);
  const steps = Array.isArray(map[platform]) && map[platform].length ? map[platform] : map.other || [];
  stepsContainer.replaceChildren(
    ...steps.map((step) => {
      const li = document.createElement('li');
      li.textContent = step;
      return li;
    }),
  );
}

function openDialog(dialog) {
  if (!(dialog instanceof HTMLDialogElement)) return;
  populatePlatformSteps(dialog);
  syncUi();
  if (!dialog.open) {
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', '');
    }
  }
  document.documentElement.classList.add('pwa-modal-open');
}

function closeDialog(dialog) {
  if (!(dialog instanceof HTMLDialogElement)) return;
  if (dialog.open) {
    try {
      dialog.close();
    } catch {
      dialog.removeAttribute('open');
    }
  }
  document.documentElement.classList.remove('pwa-modal-open');
}

async function runNativeInstall(dialog) {
  const promptEvent = deferredPrompt;
  if (!promptEvent || installing) return 'unavailable';
  deferredPrompt = null;
  installing = true;
  syncUi();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    installing = false;
    if (choice?.outcome === 'accepted') {
      installed = true;
      if (dialog) closeDialog(dialog);
      showFeedback(dialog?.dataset.installedNotice || '');
    } else {
      showFeedback(dialog?.dataset.dismissedNotice || '');
    }
    syncUi();
    return choice?.outcome || 'dismissed';
  } catch {
    installing = false;
    syncUi();
    return 'unavailable';
  }
}

function registerServiceWorkerSilently() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const register = () => {
    void navigator.serviceWorker.register('/sw-push.js', { scope: '/' }).catch(() => {
      // Non-fatal: site works normally without SW.
    });
  };
  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}

function initializePwaRuntime() {
  if (typeof window === 'undefined' || window[INIT_FLAG]) return;
  window[INIT_FLAG] = true;
  installed = isStandaloneMode(window);
  syncUi();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    syncUi();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installed = true;
    installing = false;
    syncUi();
  });

  if (typeof window.matchMedia === 'function') {
    const onModeChange = () => {
      installed = isStandaloneMode(window);
      syncUi();
    };
    for (const query of ['(display-mode: standalone)', '(display-mode: window-controls-overlay)']) {
      window.matchMedia(query).addEventListener?.('change', onModeChange);
    }
  }

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const trigger = target.closest('[data-pwa-install-trigger]');
    if (trigger) {
      event.preventDefault();
      const openMenu = trigger.closest('details.home-chrome__menu');
      if (openMenu instanceof HTMLDetailsElement) openMenu.open = false;

      const dialog = getDialog();
      if (deferredPrompt) {
        void runNativeInstall(dialog).then((outcome) => {
          if (outcome === 'unavailable' && dialog) openDialog(dialog);
        });
      } else if (dialog) {
        openDialog(dialog);
      }
      return;
    }

    const nativeBtn = target.closest('[data-pwa-native-install]');
    if (nativeBtn) {
      event.preventDefault();
      void runNativeInstall(getDialog());
      return;
    }

    const closeBtn = target.closest('[data-pwa-close]');
    if (closeBtn) {
      event.preventDefault();
      closeDialog(getDialog());
      return;
    }

    const dialog = getDialog();
    if (dialog instanceof HTMLDialogElement && target === dialog) {
      closeDialog(dialog);
    }
  });

  document.addEventListener('close', (event) => {
    if (event.target instanceof HTMLDialogElement && event.target.hasAttribute('data-pwa-dialog')) {
      document.documentElement.classList.remove('pwa-modal-open');
    }
  }, true);

  registerServiceWorkerSilently();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializePwaRuntime, { once: true });
} else {
  initializePwaRuntime();
}
