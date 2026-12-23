// Lightweight helpers shared by ObserverPageBriefCard and ObserverSidebar
// so entry pages do not eagerly pull the full 86 KB ObserverSidebar runtime.

const SVG_NS = 'http://www.w3.org/2000/svg';
const BRIEF_CACHE_KEY = '__KAMITSUBAKI_OBSERVER_PAGE_BRIEF_CACHE__';
export const PAGE_BRIEF_ENDPOINT = '/api/ai/v2/observer/page-brief';

export function createKindGlyph(kind) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.45');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('obs-kind-glyph');

  const addPath = (d) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  };
  const addCircle = (cx, cy, r) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', String(cx));
    c.setAttribute('cy', String(cy));
    c.setAttribute('r', String(r));
    svg.append(c);
  };

  if (kind === 'work-track' || kind === 'work-release') {
    addCircle(10, 10, 6.2);
    addCircle(10, 10, 1.8);
    addPath('M10 3.8v1.2');
  } else if (kind === 'live-event') {
    addPath('M10 3.2l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z');
  } else if (kind === 'virtual-avatar' || kind === 'person' || kind === 'unit' || kind === 'software-voice') {
    addCircle(10, 7.2, 2.8);
    addPath('M4.8 16c.8-2.6 2.9-4 5.2-4s4.4 1.4 5.2 4');
  } else if (kind === 'project' || kind === 'lore-concept' || kind === 'organization') {
    addPath('M10 3.4L16.2 7v6L10 16.6 3.8 13V7z');
    addPath('M10 3.4v13.2M3.8 7l6.2 3.5L16.2 7');
  } else {
    addPath('M5 4.2h7.5L15 6.7v9.1H5z');
    addPath('M7.5 9.5h5M7.5 12.5h3.5');
  }
  return svg;
}

export function createEntityMediaSlot(item, className = 'obs-entity-card__media') {
  const slot = document.createElement('span');
  slot.className = className;
  slot.setAttribute('aria-hidden', 'true');

  const rawImage = typeof item?.image === 'string' ? item.image.trim() : '';
  if (rawImage && (/^\/[^/]/u.test(rawImage) || /^https?:\/\//iu.test(rawImage))) {
    const img = document.createElement('img');
    img.src = rawImage;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => {
      slot.replaceChildren(createKindGlyph(item?.kind));
      slot.classList.add('is-glyph');
    });
    slot.append(img);
  } else {
    slot.classList.add('is-glyph');
    slot.append(createKindGlyph(item?.kind));
  }
  return slot;
}

function getPageBriefCache() {
  if (!window[BRIEF_CACHE_KEY]) {
    window[BRIEF_CACHE_KEY] = new Map();
  }
  return window[BRIEF_CACHE_KEY];
}

export async function fetchObserverPageBrief(apiBase, locale, pageContext, endpoint = PAGE_BRIEF_ENDPOINT) {
  const key = `${locale}::${pageContext.url}::${pageContext.contentHash}`;
  const cache = getPageBriefCache();
  if (cache.has(key)) return cache.get(key);

  const pending = fetch(`${apiBase}${endpoint}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      ...pageContext,
      locale,
      text: String(pageContext.text || '').slice(0, 4500),
    }),
  })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);

  cache.set(key, pending);
  return pending;
}

export function jumpToArticleAnchor(anchor) {
  if (!anchor) return false;
  const cleanId = String(anchor).replace(/^#/, '');
  const decodedId = (() => {
    try {
      return decodeURIComponent(cleanId);
    } catch {
      return cleanId;
    }
  })();
  const target = document.getElementById(decodedId) || document.getElementById(cleanId);
  if (!target) return false;

  const parentDetails =
    target instanceof HTMLDetailsElement ? target : target.closest('details.reader-disclosure');
  if (parentDetails instanceof HTMLDetailsElement && !parentDetails.open) {
    parentDetails.open = true;
    parentDetails.dataset.expanded = 'true';
  }

  if (window.innerWidth < 1024 && document.documentElement.dataset.observerRailOpen === 'true') {
    window.dispatchEvent(new CustomEvent('wiki:close-observer', { detail: { restoreFocus: false } }));
  }

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const rect = target.getBoundingClientRect();
  const topOffset = 88;
  const destinationY = Math.max(0, window.scrollY + rect.top - topOffset);

  window.scrollTo({
    top: destinationY,
    behavior: reduced ? 'auto' : 'smooth',
  });

  target.classList.remove('obs-anchor-flash');
  void target.offsetWidth;
  target.classList.add('obs-anchor-flash');
  window.setTimeout(() => target.classList.remove('obs-anchor-flash'), 1800);
  return true;
}
