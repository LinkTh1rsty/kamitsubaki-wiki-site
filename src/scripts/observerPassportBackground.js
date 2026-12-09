import { foldCjkSearchText } from '../lib/cjkSearch.mjs';
import { passportBackgroundPreview, passportGalleryItem } from '../lib/observerPassport.mjs';

const pageSize = 16;
const sides = ['front', 'back'];
const otherSide = (side) => side === 'front' ? 'back' : 'front';
export const PASSPORT_LOCAL_IMAGE_LIMIT = 20 * 1024 * 1024;
const signatures = {
  'image/png': (bytes) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte),
  'image/jpeg': (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  'image/gif': (_bytes, ascii) => ['GIF87a', 'GIF89a'].includes(ascii.slice(0, 6)),
  'image/webp': (_bytes, ascii) => ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP',
  'image/avif': (_bytes, ascii) => ascii.slice(4, 8) === 'ftyp' && ['avif', 'avis', 'mif1'].includes(ascii.slice(8, 12)),
};

export async function validateLocalPassportImage(file) {
  if (!file || !file.size || file.size > PASSPORT_LOCAL_IMAGE_LIMIT || !Object.hasOwn(signatures, file.type)) {
    throw new Error('Unsupported local image type or size');
  }
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!signatures[file.type](bytes, String.fromCharCode(...bytes))) throw new Error('Invalid local image signature');
}

export async function loadLocalPassportImage(file) {
  await validateLocalPassportImage(file);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Empty local image');
    return { url, image, name: file.name };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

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

export function mountPassportBackground(root, { api, catalog, artists, copy, getPassport, update, changed, action, showSide }) {
  const $ = (selector) => root.querySelector(selector);
  const grid = $('[data-backgrounds]');
  const query = $('[data-image-search]');
  const artist = $('[data-image-artist]');
  const type = $('[data-image-type]');
  const oshi = $('[data-image-oshi]');
  const clear = $('[data-image-clear]');
  const sideButtons = [...root.querySelectorAll('[data-bg-side]')];
  const localTrigger = $('[data-local-image-trigger]');
  const localFile = $('[data-local-image-file]');
  const localSelection = $('[data-local-image-selection]');
  const localName = $('[data-local-image-name]');
  const localStatus = $('[data-local-image-status]');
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
  let activeSide = 'front';
  let pickerSide = activeSide;
  const localArt = { front: null, back: null };
  const localRequest = { front: null, back: null };
  const localError = { front: '', back: '' };
  const images = { front: null, back: null };

  for (const { id, name } of artists.values()) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = name;
    artist.append(option);
  }

  const matchesArtist = (item, ids) => item.entityIds.some((id) => ids.includes(id));
  const current = () => getPassport().backgrounds[activeSide];

  function setLocal(side, art) {
    const previous = localArt[side];
    localArt[side] = art;
    localRequest[side] = null;
    localError[side] = '';
    if (previous && previous !== art && previous !== localArt[otherSide(side)]) URL.revokeObjectURL(previous.url);
  }

  function setBackground(side, background) {
    update({ ...getPassport().backgrounds, [side]: background });
    sync();
  }

  function select(src, credit = '') {
    setLocal(activeSide, null);
    setBackground(activeSide, { ...current(), src, credit });
  }

  function sync() {
    for (const side of sides) {
      const { src } = getPassport().backgrounds[side];
      if (src !== (images[side]?.src ?? '')) setLocal(side, src ? null : localArt[side]);
      syncImage(side, src);
    }
    const background = current();
    const art = localArt[activeSide];
    const empty = !background.src && !art;
    clear.setAttribute('aria-pressed', String(empty));
    localTrigger.setAttribute('aria-busy', String(Boolean(localRequest[activeSide])));
    localSelection.hidden = !art;
    localName.textContent = art ? copy.localImageName.replace('{name}', () => art.name) : '';
    localStatus.textContent = localError[activeSide];
    adjust.hidden = empty;
    for (const button of grid.children) button.setAttribute('aria-pressed', String(button.dataset.src === background.src));
    for (const slider of sliders) {
      const key = slider.dataset.backgroundField;
      slider.value = String(background[key]);
      $(`[data-range-value="${key}"]`).value = `${background[key]}%`;
    }
    reportImageErrors();
  }

  function reportImageErrors() {
    const message = sides.filter((side) => images[side]?.failed)
      .map((side) => `${copy[side]} · ${copy.imageError}`).join(' ');
    const output = $('[data-background-status]');
    if (output.textContent !== message) output.textContent = message;
  }

  function syncImage(side, src) {
    if (images[side]?.src === src) return;
    if (!src) {
      images[side] = null;
      return;
    }
    const shared = images[otherSide(side)];
    if (shared?.src === src) {
      images[side] = shared;
      return;
    }
    const state = images[side] = { src, image: null, failed: false, ready: loadPassportBackground(src, api) };
    state.ready.then((loaded) => {
      state.image = loaded;
      state.failed = !loaded;
      if (!Object.values(images).includes(state)) return;
      reportImageErrors();
      changed();
    });
    if (!known.has(src)) loadSelectedMetadata(src);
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
        if (Object.values(images).some((state) => state?.src === src)) changed();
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
      button.setAttribute('aria-pressed', String(item.src === current().src));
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
  $('[data-local-image-remove]').addEventListener('click', () => {
    select('');
    localTrigger.focus();
  });
  for (const button of sideButtons) button.addEventListener('click', () => {
    activeSide = button.dataset.bgSide;
    for (const tab of sideButtons) {
      tab.setAttribute('aria-current', String(tab === button));
      tab.setAttribute('aria-pressed', String(tab === button));
    }
    sync();
    showSide(activeSide);
  });
  $('[data-bg-copy-other]').addEventListener('click', () => {
    const target = otherSide(activeSide);
    setLocal(target, localArt[activeSide]);
    setBackground(target, { ...current() });
  });
  localTrigger.addEventListener('click', () => {
    pickerSide = activeSide;
    localFile.click();
  });
  localFile.addEventListener('change', async () => {
    const file = localFile.files[0];
    if (!file) return;
    const side = pickerSide;
    localFile.value = '';
    const request = localRequest[side] = {};
    localError[side] = '';
    sync();
    let art;
    try {
      art = await loadLocalPassportImage(file);
    } catch {
      if (localRequest[side] !== request) return;
      localRequest[side] = null;
      localError[side] = copy.localImageError;
      sync();
      return;
    }
    if (localRequest[side] !== request) {
      URL.revokeObjectURL(art.url);
      return;
    }
    setLocal(side, art);
    setBackground(side, { ...getPassport().backgrounds[side], src: '', credit: '' });
  });
  for (const slider of sliders) {
    slider.addEventListener('input', () => {
      setBackground(activeSide, { ...current(), [slider.dataset.backgroundField]: Number(slider.value) });
    });
  }

  filter();
  return {
    sync,
    clearLocal: () => { for (const side of sides) setLocal(side, null); },
    oshiChanged: () => { if (oshi.checked) filter(); },
    preview: (side) => ({
      image: localArt[side]?.image ?? images[side]?.image ?? null,
      title: localArt[side] ? undefined : known.get(images[side]?.src)?.title,
      local: Boolean(localArt[side]),
    }),
    snapshot: async (side) => {
      const art = localArt[side];
      if (art) return { image: art.image, title: undefined, local: true };
      const state = images[side];
      const image = state ? await state.ready : null;
      return { image, title: known.get(state?.src)?.title, local: false };
    },
  };
}
