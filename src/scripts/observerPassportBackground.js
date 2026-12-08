import { foldCjkSearchText } from '../lib/cjkSearch.mjs';
import { passportBackgroundPreview, passportGalleryItem } from '../lib/observerPassport.mjs';

const pageSize = 16;

// Anonymous mode also protects against a same-origin asset redirecting to an origin without CORS.
export function loadPassportBackground(src, api, createImage = () => new Image()) {
  const url = passportBackgroundPreview(src, api);
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = createImage();
    const finish = (result) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), 5000);
    image.crossOrigin = 'anonymous';
    image.onload = () => finish(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = () => finish(null);
    image.src = url;
  });
}

export function mountPassportBackground(root, { api, catalog, artists, copy, getPassport, update, changed, action }) {
  const $ = (selector) => root.querySelector(selector);
  const grid = $('[data-backgrounds]');
  const query = $('[data-image-search]');
  const artist = $('[data-image-artist]');
  const type = $('[data-image-type]');
  const oshi = $('[data-image-oshi]');
  const clear = $('[data-image-clear]');
  const more = $('[data-image-more]');
  const status = $('[data-gallery-status]');
  const adjust = $('[data-image-adjust]');
  const sliders = [...adjust.querySelectorAll('[data-background-field]')];
  const known = new Map(catalog.backgrounds.map((item) => [item.src, item]));
  let remote = [];
  let remoteMore = true;
  let shown = pageSize;
  let controller;
  let searchTimer;
  let loading = true;
  let failure = false;
  let selectedSrc = '';
  let imageReady = Promise.resolve(null);
  let image = null;

  for (const { id, name } of artists.values()) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = name;
    artist.append(option);
  }

  const matchesArtist = (item, ids) => item.entityIds.some((id) => ids.includes(id));
  const imageTitle = () => known.get(selectedSrc)?.title;

  function select(src, credit = '') {
    update({ ...getPassport().background, src, credit });
    sync();
  }

  function sync() {
    const { background } = getPassport();
    clear.setAttribute('aria-pressed', String(!background.src));
    adjust.hidden = !background.src;
    for (const button of grid.children) button.setAttribute('aria-pressed', String(button.dataset.src === background.src));
    for (const slider of sliders) {
      const key = slider.dataset.backgroundField;
      slider.value = background[key];
      $(`[data-range-value="${key}"]`).value = `${background[key]}%`;
    }
    if (selectedSrc === background.src) return;
    selectedSrc = background.src;
    image = null;
    const src = selectedSrc;
    const pending = imageReady = loadPassportBackground(src, api);
    root.querySelector('[data-background-status]').textContent = '';
    pending.then((loaded) => {
      if (pending !== imageReady) return;
      image = loaded;
      $('[data-background-status]').textContent = src && !loaded ? copy.imageError : '';
      changed();
    });
    if (src && !known.has(src)) loadSelectedMetadata(src);
  }

  async function loadSelectedMetadata(src) {
    const id = src.match(/\/gallery\/([\w-]+)\//)?.[1];
    if (!id) return;
    try {
      const response = await fetch(`${api}/api/gallery/items/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return;
      const { item } = await response.json();
      const metadata = passportGalleryItem(item, api);
      if (metadata && (metadata.src === src || passportBackgroundPreview(metadata.src, api) === src)) {
        known.set(src, metadata);
        if (selectedSrc === src) changed();
      }
    } catch {
      // The saved source and credit can still be used.
    }
  }

  function results() {
    const words = foldCjkSearchText(query.value).split(' ').filter(Boolean);
    const ids = getPassport().oshiIds;
    const local = catalog.backgrounds.filter((item) => {
      const search = foldCjkSearchText([item.title, item.credit,
        ...item.entityIds.flatMap((id) => [id, artists.get(id)?.name, artists.get(id)?.romanized])].join(' '));
      return (!artist.value || matchesArtist(item, [artist.value])) && (!oshi.checked || matchesArtist(item, ids)) &&
        (!type.value || item.mediaType === type.value) && words.every((word) => search.includes(word));
    });
    const result = new Map();
    for (let i = 0; i < Math.max(local.length, remote.length); i++) {
      for (const item of [local[i], remote[i]]) {
        if (item && !result.has(item.src)) result.set(item.src, item);
      }
    }
    return [...result.values()];
  }

  function render() {
    const items = results();
    const focused = document.activeElement?.dataset.src;
    grid.replaceChildren(...items.slice(0, shown).map((item) => {
      const button = action(undefined, () => select(item.src, item.credit));
      button.classList.add('passport-background-card');
      button.dataset.src = item.src;
      button.setAttribute('aria-pressed', String(item.src === selectedSrc));
      const img = document.createElement('img');
      img.src = passportBackgroundPreview(item.src, api, 480);
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      const title = document.createElement('span');
      title.textContent = item.title;
      button.append(img, title);
      return button;
    }));
    if (focused) [...grid.children].find((button) => button.dataset.src === focused)?.focus();
    more.hidden = shown >= items.length && !remoteMore;
    more.disabled = loading && shown >= items.length;
    status.textContent = failure ? copy.galleryError : !loading && !items.length ? copy.empty : '';
    grid.setAttribute('aria-busy', String(loading));
  }

  function galleryQueries() {
    const selected = artist.value ? [artist.value] : oshi.checked ? getPassport().oshiIds : [''];
    const eligible = oshi.checked ? selected.filter((id) => getPassport().oshiIds.includes(id)) : selected;
    return eligible.map((id) => {
      const params = new URLSearchParams({ offset: String(offsets.get(id) ?? 0) });
      if (id) params.set('entity', id);
      if (type.value) params.set('type', type.value === 'live' ? 'event' : type.value);
      if (query.value.trim()) params.set('q', query.value.trim());
      return { id, params };
    });
  }

  let offsets = new Map();
  async function requestPage() {
    controller?.abort();
    const request = controller = new AbortController();
    loading = true;
    const requests = galleryQueries().filter(({ id }) => offsets.get(id) !== null);
    const responses = await Promise.allSettled(requests.map(async ({ id, params }) => {
      const response = await fetch(`${api}/api/gallery/items?${params}`, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      });
      if (!response.ok) throw new Error('Gallery unavailable');
      return { id, ...await response.json() };
    }));
    if (request.signal.aborted) return;
    failure = responses.some(({ status }) => status === 'rejected');
    for (const response of responses) {
      if (response.status !== 'fulfilled') continue;
      const { id, items, nextOffset: offset } = response.value;
      offsets.set(id, Number.isInteger(offset) && offset > (offsets.get(id) ?? 0) ? offset : null);
      for (const item of Array.isArray(items) ? items : []) {
        const record = passportGalleryItem(item, api);
        if (!record) continue;
        if (record.mediaType === 'event') record.mediaType = 'live';
        if (!known.has(record.src)) known.set(record.src, record);
        remote.push(record);
      }
    }
    remoteMore = failure || requests.some(({ id }) => offsets.get(id) !== null);
    loading = false;
    render();
    changed();
  }

  function filter(delay = 0) {
    controller?.abort();
    clearTimeout(searchTimer);
    offsets = new Map();
    remote = [];
    shown = pageSize;
    remoteMore = true;
    failure = false;
    loading = true;
    render();
    searchTimer = setTimeout(requestPage, delay);
  }

  query.addEventListener('input', () => filter(250));
  for (const input of [type, artist, oshi]) input.addEventListener('change', () => filter());
  more.addEventListener('click', () => {
    const remaining = results().length - shown;
    shown += pageSize;
    if (!loading && remaining < pageSize && remoteMore) void requestPage();
    render();
    if (more.hidden) grid.lastElementChild?.focus();
  });
  clear.addEventListener('click', () => select(''));
  for (const slider of sliders) {
    slider.addEventListener('input', () => {
      update({ ...getPassport().background, [slider.dataset.backgroundField]: Number(slider.value) });
      sync();
    });
  }

  filter();
  return {
    sync,
    oshiChanged: () => { if (oshi.checked) filter(); },
    preview: () => ({ image, title: imageTitle() }),
    snapshot: async () => {
      const src = selectedSrc;
      const loaded = await imageReady;
      return { image: loaded, title: known.get(src)?.title };
    },
  };
}
