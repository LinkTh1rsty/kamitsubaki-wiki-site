import { sampleRandom } from '../lib/homeMusicCatalog.mjs';

function setOptionalText(element, value) {
  if (!(element instanceof HTMLElement)) return;
  element.textContent = value || '';
  element.hidden = !value;
}

function renderItem(template, item) {
  const fragment = template.content.cloneNode(true);
  const link = fragment.querySelector('[data-home-music-link]');
  const image = fragment.querySelector('[data-home-music-image]');
  const placeholder = fragment.querySelector('[data-home-music-placeholder]');
  const title = fragment.querySelector('[data-home-music-title]');
  const subtitle = fragment.querySelector('[data-home-music-subtitle]');

  if (link instanceof HTMLAnchorElement) {
    link.href = item.href;
    if (item.backgroundImage || item.image) link.dataset.img = item.backgroundImage || item.image;
  }
  if (title instanceof HTMLElement) title.textContent = item.title;
  if (subtitle instanceof HTMLElement) subtitle.textContent = item.subtitle;

  if (image instanceof HTMLImageElement && item.image) {
    if (item.imageSizes) image.sizes = item.imageSizes;
    if (item.imageSrcset) image.srcset = item.imageSrcset;
    image.decoding = 'async';
    image.width = 48;
    image.height = 48;
    image.src = item.image;
    image.hidden = false;
    if (placeholder instanceof HTMLElement) placeholder.hidden = true;
  } else if (placeholder instanceof HTMLElement) {
    placeholder.textContent = Array.from(item.title || '?')[0] || '?';
    placeholder.hidden = false;
  }

  setOptionalText(fragment.querySelector('[data-home-music-primary-info]'), item.primaryInfo);
  setOptionalText(fragment.querySelector('[data-home-music-secondary-info]'), item.secondaryInfo);
  return fragment;
}

async function randomizeLists(lists) {
  const url = lists[0]?.dataset.homeMusicUrl;
  if (!url) return;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return;
    const catalog = await response.json();
    for (const list of lists) {
      const records = catalog[list.dataset.homeMusicKind];
      const template = list.parentElement?.querySelector('template[data-home-music-template]');
      if (!list.isConnected || !Array.isArray(records) || !records.length || !(template instanceof HTMLTemplateElement)) continue;
      if (list.contains(document.activeElement)) continue;
      list.replaceChildren(...sampleRandom(records, 5).map((item) => renderItem(template, item)));
    }
  } catch {
    // Keep the server-rendered fallback rows when the catalog request is unavailable.
  }
}

export function initializeHomeMusicRandomizer() {
  let observer;
  let flight;
  const randomize = (lists) => {
    flight ||= randomizeLists(lists).finally(() => { flight = null; });
  };
  const schedule = () => {
    const lists = [...document.querySelectorAll('[data-home-music-list]')];
    if (!lists.length) return;
    if (typeof IntersectionObserver !== 'function') {
      randomize(lists);
      return;
    }
    observer?.disconnect();
    observer = new IntersectionObserver((entries, current) => {
      if (current !== observer || !entries.some(entry => entry.isIntersecting)) return;
      current.disconnect();
      randomize(lists);
    }, { rootMargin: '600px' });
    for (const list of lists) observer.observe(list);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', schedule, { once: true });
  } else {
    schedule();
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) schedule();
  });
}
