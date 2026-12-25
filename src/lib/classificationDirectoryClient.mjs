// Pure browser-safe directory hydrator & record DOM builder.
// Mirrors ClassificationRecord.astro markup without bundling Node build helpers.

const SVG_NS = 'http://www.w3.org/2000/svg';
const rootDataCache = new Map();

export function clearDirectoryRootCache() {
  rootDataCache.clear();
}

export function fetchDirectoryRoot(src, fetchImpl = globalThis.fetch) {
  if (!src) return Promise.resolve(null);
  if (rootDataCache.has(src)) return rootDataCache.get(src);
  const promise = Promise.resolve()
    .then(() => fetchImpl(src, { headers: { Accept: 'application/json' } }))
    .then((response) => {
      if (!response.ok) throw new Error(`Directory payload error: ${response.status}`);
      return response.json();
    })
    .catch((error) => {
      rootDataCache.delete(src);
      throw error;
    });
  rootDataCache.set(src, promise);
  return promise;
}

function createChevronArrow(doc) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'site-icon record-arrow');
  svg.setAttribute('data-icon', 'chevron-right');
  if (doc.getElementById('wiki-icon-chevron-right')) {
    const use = doc.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#wiki-icon-chevron-right');
    svg.append(use);
  } else {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'm9 18 6-6-6-6');
    svg.append(path);
  }
  return svg;
}

export function createDirectoryRecordElement(item, index, copy = {}, options = {}) {
  const doc = options.document || document;
  const overflow = Boolean(options.overflow);
  const link = doc.createElement('a');
  link.className = `directory-record artist-row list-row ${overflow ? 'artist-row-collapsed' : 'reveal-up'}`;
  if (overflow) link.hidden = true;
  if (item.ip) link.dataset.img = item.ip;
  link.href = item.u || '#';
  if (item.a) link.dataset.archive = 'permanent';

  const indexSpan = doc.createElement('span');
  indexSpan.className = 'record-index';
  indexSpan.textContent = String(index + 1).padStart(2, '0');

  const coverSpan = doc.createElement('span');
  coverSpan.className = 'record-cover';
  coverSpan.setAttribute('aria-hidden', 'true');
  if (item.img?.src) {
    const img = doc.createElement('img');
    img.dataset.original = item.img.o || item.img.src;
    if (item.img.w) {
      img.dataset.originalWidth = String(item.img.w);
      img.width = item.img.w;
    }
    if (item.img.h) {
      img.dataset.originalHeight = String(item.img.h);
      img.height = item.img.h;
    }
    img.src = item.img.src;
    if (item.img.ss) img.srcset = item.img.ss;
    img.sizes = '48px';
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.className = 'record-image';
    coverSpan.append(img);
  } else {
    const monogram = doc.createElement('span');
    monogram.className = 'record-monogram';
    monogram.setAttribute('aria-hidden', 'true');
    monogram.textContent = String(item.t || '').slice(0, 1);
    coverSpan.append(monogram);
  }

  const textSpan = doc.createElement('span');
  textSpan.className = 'record-text';
  const strong = doc.createElement('strong');
  strong.textContent = item.t || '';
  const small = doc.createElement('small');
  small.textContent = item.s || '';
  textSpan.append(strong, small);
  if (item.a) {
    const em = doc.createElement('em');
    em.textContent = 'PERMANENT OBSERVATION';
    textSpan.append(em);
  }

  link.append(indexSpan, coverSpan, textSpan);

  if (item.p) {
    const status = doc.createElement('span');
    status.className = 'record-status';
    status.textContent = copy.placeholder || '';
    link.append(status);
  }
  if (item.v) {
    const status = doc.createElement('span');
    status.className = 'record-status';
    status.textContent = copy.verification || '';
    link.append(status);
  }

  link.append(createChevronArrow(doc));
  return link;
}

export async function hydrateDirectoryContainer(container, fetchImpl = globalThis.fetch) {
  if (!container || container.dataset.hydrated === 'true' || container.dataset.hydrating === 'true') {
    return;
  }
  const src = container.dataset.lazySrc;
  const branchId = container.dataset.lazyBranch || container.dataset.lazyOwn;
  if (!src || !branchId) return;
  const isOwn = Boolean(container.dataset.lazyOwn);
  const pageSize = Number(container.dataset.lazyPageSize || 8);
  container.dataset.hydrating = 'true';
  container.setAttribute('aria-busy', 'true');
  try {
    const payload = await fetchDirectoryRoot(src, fetchImpl);
    const branch = payload?.branches?.[branchId];
    const items = isOwn ? branch?.own || [] : (branch?.entries || []).slice(0, pageSize);
    const fragment = container.ownerDocument.createDocumentFragment();
    items.forEach((item, index) => {
      fragment.append(
        createDirectoryRecordElement(item, index, payload?.copy, {
          document: container.ownerDocument,
          overflow: false,
        }),
      );
    });
    container.replaceChildren(fragment);
    container.dataset.hydrated = 'true';
    const win = container.ownerDocument?.defaultView;
    if (typeof win?.__kfwObserveReveals === 'function') {
      win.__kfwObserveReveals(container);
    } else if (typeof win?.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => {
        win.requestAnimationFrame(() => {
          container.querySelectorAll('.reveal-up:not(.active)').forEach((el) => el.classList.add('active'));
        });
      });
    } else {
      container.querySelectorAll('.reveal-up:not(.active)').forEach((el) => el.classList.add('active'));
    }
  } finally {
    delete container.dataset.hydrating;
    container.removeAttribute('aria-busy');
  }
}

export async function hydrateVisibleDirectoryPanels(scope, fetchImpl = globalThis.fetch) {
  if (!scope) return;
  const containers = [...scope.querySelectorAll('[data-lazy-branch], [data-lazy-own]')].filter((el) => {
    if (el.dataset.hydrated === 'true') return false;
    let cursor = el;
    while (cursor && cursor !== scope.parentElement) {
      if (cursor.hidden) return false;
      cursor = cursor.parentElement;
    }
    return true;
  });
  if (!containers.length) return;
  await Promise.all(containers.map((container) => hydrateDirectoryContainer(container, fetchImpl)));
}
