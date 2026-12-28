// Shared lightweight on-demand CSS loader & idle scheduler for deferred UI drawers/modals.

const stylesheetPromises = new Map();
const prefetchedUrls = new Set();

export function ensureStylesheet(href, key = href) {
  if (typeof document === 'undefined' || !href) return Promise.resolve();
  if (stylesheetPromises.has(key)) return stylesheetPromises.get(key);

  const existing = document.querySelector(`link[data-lazy-style="${key}"]`);
  if (existing) {
    if (existing.dataset.loaded === 'true' || existing.sheet) {
      const resolved = Promise.resolve();
      stylesheetPromises.set(key, resolved);
      return resolved;
    }
    const p = new Promise((resolve) => {
      const done = () => {
        existing.dataset.loaded = 'true';
        resolve();
      };
      existing.addEventListener('load', done, { once: true });
      existing.addEventListener('error', done, { once: true });
      window.setTimeout(done, 3000);
    });
    stylesheetPromises.set(key, p);
    return p;
  }

  const promise = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.lazyStyle = key;
    const done = () => {
      link.dataset.loaded = 'true';
      resolve();
    };
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', done, { once: true });
    document.head.append(link);
    window.setTimeout(done, 3000);
  });

  stylesheetPromises.set(key, promise);
  return promise;
}

export function prefetchStylesheet(href) {
  if (typeof document === 'undefined' || !href || prefetchedUrls.has(href)) return;
  prefetchedUrls.add(href);
  const link = document.createElement('link');
  link.rel = 'prefetch';
  link.as = 'style';
  link.href = href;
  document.head.append(link);
}

export function scheduleIdle(callback, timeout = 2500) {
  if (typeof window === 'undefined') return;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(callback, { timeout });
  } else {
    window.setTimeout(callback, 450);
  }
}
