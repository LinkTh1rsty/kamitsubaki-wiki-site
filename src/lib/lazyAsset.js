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

// One IntersectionObserver per margin; each element is reported once, just before it is needed.
const nearObservers = new Map();

export function whenNear(element, callback, rootMargin = '300px') {
  if (typeof IntersectionObserver !== 'function') {
    callback();
    return () => {};
  }
  let shared = nearObservers.get(rootMargin);
  if (!shared) {
    const callbacks = new Map();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const run = entry.isIntersecting && callbacks.get(entry.target);
        if (!run) continue;
        callbacks.delete(entry.target);
        observer.unobserve(entry.target);
        run();
      }
    }, { rootMargin });
    shared = { callbacks, observer };
    nearObservers.set(rootMargin, shared);
  }
  shared.callbacks.set(element, callback);
  shared.observer.observe(element);
  return () => {
    if (shared.callbacks.get(element) !== callback) return;
    shared.callbacks.delete(element);
    shared.observer.unobserve(element);
  };
}

// Speculative warm-ups must not compete with the page's own CSS, fonts and images.
export function scheduleAfterLoad(callback, timeout = 2500) {
  if (typeof window === 'undefined' || navigator.connection?.saveData) return;
  if (document.readyState === 'complete') scheduleIdle(callback, timeout);
  else window.addEventListener('load', () => scheduleIdle(callback, timeout), { once: true });
}

export function scheduleIdle(callback, timeout = 2500) {
  if (typeof window === 'undefined') return;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(callback, { timeout });
  } else {
    window.setTimeout(callback, 450);
  }
}
