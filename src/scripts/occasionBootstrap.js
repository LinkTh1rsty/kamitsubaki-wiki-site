import {
  OCCASION_DATE_STORAGE_KEY,
  OCCASION_PREVIEW_STORAGE_KEY,
  OCCASION_STORAGE_KEY,
} from '../lib/occasions/schedule.mjs';
import { resolveActiveOccasion } from '../lib/occasions/resolver.mjs';

const OCCASION_LOADERS = {
  christmas: () => import('./occasions/christmas.js').then((mod) => mod.mountChristmasOccasion),
};

let activeUnmount = null;
let activeId = null;
let activePreview = false;
let mountToken = 0;

function readStorage(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage, key, value) {
  try {
    if (value == null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Ignore storage errors in privacy-restricted browsing contexts.
  }
}

function resolvePageLocale() {
  const fromBody = document.body?.dataset?.locale;
  if (fromBody) return fromBody;
  const pathMatch = /^\/(zh-tw|zh-hk|zh|ja|en)(?:\/|$)/i.exec(window.location.pathname);
  if (pathMatch) return pathMatch[1].toLowerCase();
  return document.documentElement.lang || 'zh';
}

function syncDocumentAttributes(resolved) {
  const root = document.documentElement;
  root.dataset.occasionPreference = resolved.preference;
  if (resolved.occasion) {
    root.dataset.occasion = resolved.occasion.id;
  } else {
    delete root.dataset.occasion;
  }
  if (resolved.isPreview) {
    root.dataset.occasionPreview = 'true';
  } else {
    delete root.dataset.occasionPreview;
  }
}

function stripPreviewParamsFromUrl() {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    if (url.searchParams.has('occasion')) {
      url.searchParams.delete('occasion');
      changed = true;
    }
    if (url.searchParams.has('occasion_date')) {
      url.searchParams.delete('occasion_date');
      changed = true;
    }
    if (changed) {
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // Ignore history API restrictions.
  }
}

function unmountActive() {
  if (typeof activeUnmount === 'function') {
    try {
      activeUnmount();
    } catch {
      // Ensure cleanup errors do not break page interaction.
    }
  }
  activeUnmount = null;
  activeId = null;
  activePreview = false;
}

function disableOccasion() {
  writeStorage(window.localStorage, OCCASION_STORAGE_KEY, 'off');
  writeStorage(window.sessionStorage, OCCASION_PREVIEW_STORAGE_KEY, null);
  writeStorage(window.sessionStorage, OCCASION_DATE_STORAGE_KEY, null);
  stripPreviewParamsFromUrl();
  window.dispatchEvent(new CustomEvent('kamitsubaki-occasion-preference-change', {
    detail: { preference: 'off' },
  }));
}

function exitPreview() {
  writeStorage(window.sessionStorage, OCCASION_PREVIEW_STORAGE_KEY, null);
  writeStorage(window.sessionStorage, OCCASION_DATE_STORAGE_KEY, null);
  stripPreviewParamsFromUrl();
  void syncOccasionRuntime();
}

async function syncOccasionRuntime() {
  const resolved = resolveActiveOccasion({
    now: new Date(),
    preference: readStorage(window.localStorage, OCCASION_STORAGE_KEY) || 'on',
    search: window.location.search,
    storedPreviewId: readStorage(window.sessionStorage, OCCASION_PREVIEW_STORAGE_KEY),
    storedPreviewDate: readStorage(window.sessionStorage, OCCASION_DATE_STORAGE_KEY),
  });

  if (resolved.previewAction === 'clear') {
    writeStorage(window.sessionStorage, OCCASION_PREVIEW_STORAGE_KEY, null);
    writeStorage(window.sessionStorage, OCCASION_DATE_STORAGE_KEY, null);
  } else if (resolved.previewAction === 'set-id' && resolved.previewId) {
    writeStorage(window.sessionStorage, OCCASION_PREVIEW_STORAGE_KEY, resolved.previewId);
    writeStorage(window.sessionStorage, OCCASION_DATE_STORAGE_KEY, null);
  } else if (resolved.previewAction === 'set-date' && resolved.previewDate) {
    writeStorage(window.sessionStorage, OCCASION_DATE_STORAGE_KEY, resolved.previewDate);
    writeStorage(window.sessionStorage, OCCASION_PREVIEW_STORAGE_KEY, null);
  }

  syncDocumentAttributes(resolved);

  const nextId = resolved.occasion?.id ?? null;
  if (!nextId) {
    mountToken += 1;
    unmountActive();
    return;
  }

  if (nextId === activeId && resolved.isPreview === activePreview && activeUnmount) {
    return;
  }

  const loader = OCCASION_LOADERS[nextId];
  if (!loader) {
    unmountActive();
    return;
  }

  const currentToken = ++mountToken;
  unmountActive();

  try {
    const mount = await loader();
    if (currentToken !== mountToken) return;
    if (typeof mount !== 'function') return;
    activeId = nextId;
    activePreview = resolved.isPreview;
    activeUnmount = mount({
      occasion: resolved.occasion,
      locale: resolvePageLocale(),
      isPreview: resolved.isPreview,
      disableOccasion,
      exitPreview,
    });
  } catch {
    if (currentToken === mountToken) {
      unmountActive();
    }
  }
}

function scheduleOccasionSync() {
  const run = () => {
    void syncOccasionRuntime();
  };
  const whenIdle = () => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 4000 });
    } else {
      window.setTimeout(run, 350);
    }
  };
  // Decoration must never compete with the page's own CSS, fonts and images.
  if (document.readyState === 'complete') whenIdle();
  else window.addEventListener('load', whenIdle, { once: true });
}

function initializeOccasions() {
  scheduleOccasionSync();

  window.addEventListener('kamitsubaki-occasion-preference-change', () => {
    void syncOccasionRuntime();
  });

  window.addEventListener('storage', (event) => {
    if (!event.key || event.key === OCCASION_STORAGE_KEY) {
      void syncOccasionRuntime();
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeOccasions, { once: true });
} else {
  initializeOccasions();
}
