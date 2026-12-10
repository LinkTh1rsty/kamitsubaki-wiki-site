import {
  atlasLiveCount, atlasPresets, filterMusicAtlas, musicAtlasPath, normalizeAtlasState,
  parseAtlasQuery, serializeAtlasQuery, summarizeMusicAtlas,
} from '../lib/musicAtlas.mjs';
import { readLibrary, safeLibraryPath, toggleItem, writeLibrary } from '../lib/personalLibrary.mjs';

const batchSize = 30;
const entryPath = /^\/(?:zh|zh-tw|zh-hk|ja|en)\/database\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)+$/u;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function entryLink(name, url) {
  if (typeof url !== 'string' || !entryPath.test(url)) return element('span', name);
  const link = element('a', name);
  link.href = url;
  return link;
}

function button(text, action, className = 'atlas-button') {
  const node = element('button', text, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function mount(root) {
  const find = part => root.querySelector(`[data-atlas-${part}]`);
  const copy = JSON.parse(root.dataset.copy);
  const form = find('form');
  const field = name => form.elements.namedItem(name);
  const filters = find('filters');
  const tracksPanel = root.querySelector('[data-atlas-panel="tracks"]');
  const radarPanel = root.querySelector('[data-atlas-panel="radar"]');
  const share = find('share');
  const shareInput = share.querySelector('input');
  const more = find('more');
  const number = new Intl.NumberFormat(document.documentElement.lang);
  const collator = new Intl.Collator(document.documentElement.lang, { numeric: true });
  const formatCount = (template, count) => template.replace('{count}', number.format(count));
  const roleName = role => Object.hasOwn(copy.roles, role) ? copy.roles[role] : role;
  let atlas;
  let state;
  let result = [];
  let shown = 0;
  let queryTimer;
  let loading = false;

  if (matchMedia('(max-width: 700px)').matches) filters.open = false;

  function options(name, values) {
    field(name).replaceChildren(new Option(copy.all, ''), ...values.map(([value, label]) => new Option(label, value)));
  }

  function dictionaryOptions(dictionary) {
    return Object.entries(dictionary).map(([id, { name }]) => [id, name])
      .sort((a, b) => collator.compare(a[1], b[1]) || collator.compare(a[0], b[0]));
  }

  function populate() {
    options('addArtist', dictionaryOptions(atlas.artists));
    options('creator', dictionaryOptions(atlas.creators));
    options('role', atlas.creditRoles.map(role => [role, roleName(role)]));
    options('release', dictionaryOptions(atlas.releases));
    options('event', dictionaryOptions(atlas.events));
    // Out-of-range shared links remain visible and can be cleared in the UI.
    const years = [...new Set([...atlas.tracks.map(track => track.year), state.from, state.to].filter(Boolean))].sort((a, b) => a - b);
    options('from', years.map(year => [year, year]));
    options('to', years.map(year => [year, year]));
    const hasEvents = Object.keys(atlas.events).length > 0;
    find('event-label').hidden = !hasEvents;
    find('no-setlists').hidden = hasEvents;
  }

  function writeAddress(method) {
    const url = new URL(location.href);
    url.search = serializeAtlasQuery(state, atlas);
    if (url.href !== location.href) history[method](history.state, '', url);
    for (const link of document.querySelectorAll('.site-nav__language-switcher a[hreflang]')) {
      const target = new URL(link.href);
      if (target.pathname === `/${link.hreflang}${musicAtlasPath}`) {
        target.search = url.search;
        link.href = target.href;
      }
    }
  }

  function syncControls() {
    for (const name of ['mode', 'creator', 'role', 'from', 'to', 'release', 'event', 'sort']) field(name).value = state[name] ?? '';
    for (const name of ['duet', 'live', 'album']) field(name).checked = state[name];
    field('addArtist').value = '';
    for (const option of field('addArtist').options) option.disabled = state.artists.includes(option.value);
    const chips = state.artists.map(id => {
      const name = atlas.artists[id].name;
      const chip = element('li');
      const remove = button(`${name} ×`, () => {
        update({ artists: state.artists.filter(artist => artist !== id) });
        field('addArtist').focus();
      });
      remove.setAttribute('aria-label', copy.remove.replace('{artist}', () => name));
      chip.append(remove);
      return chip;
    });
    find('artists').replaceChildren(...chips);
    const active = state.artists.length + ['creator', 'role', 'from', 'to', 'release', 'event', 'duet', 'album', 'live']
      .filter(name => state[name]).length;
    find('active').textContent = active ? number.format(active) : '';
    for (const toggle of root.querySelectorAll('[data-atlas-view]')) {
      toggle.setAttribute('aria-pressed', String(toggle.dataset.atlasView === state.view));
    }
  }

  function applyState(method) {
    writeAddress(method);
    syncControls();
    share.hidden = true;
    find('copy-label').textContent = copy.copy;
    find('library-error').hidden = true;
    find('feedback').textContent = '';
    result = filterMusicAtlas(atlas, state);
    find('count').textContent = formatCount(copy.count, result.length);
    find('empty').hidden = result.length > 0;
    tracksPanel.hidden = !result.length || state.view !== 'tracks';
    radarPanel.hidden = !result.length || state.view !== 'radar';
    if (radarPanel.hidden) find('matrix').replaceChildren();
    find('tracks').replaceChildren();
    shown = 0;
    if (!tracksPanel.hidden) appendTracks();
    if (!radarPanel.hidden) renderRadar();
  }

  function update(patch, { replace = false, reset = false } = {}) {
    clearTimeout(queryTimer);
    const next = reset ? patch : { ...state, q: field('q').value, ...patch };
    state = normalizeAtlasState(next, atlas);
    // Keep the caret and spaces during keyword entry and IME composition.
    if (reset) field('q').value = state.q;
    applyState(replace ? 'replaceState' : 'pushState');
  }

  function namedTags(pairs, dictionary) {
    return pairs.map(([id, role]) => {
      const data = dictionary[id];
      const tag = element('span', undefined, 'atlas-tag');
      if (/^#[\da-f]{3,8}$/iu.test(data.accent || '')) tag.style.setProperty('--atlas-tag-accent', data.accent);
      tag.append(entryLink(data.name, data.url), element('small', roleName(role)));
      return tag;
    });
  }

  function trackRow(track) {
    const row = element('li', undefined, 'atlas-track');
    const main = element('div', undefined, 'atlas-track-main');
    const heading = element('h2');
    const link = entryLink(track.title, track.url);
    heading.append(link);
    main.append(heading);
    if (track.romanizedTitle && track.romanizedTitle !== track.title) main.append(element('p', track.romanizedTitle, 'atlas-romanized'));
    const performerTags = element('div', undefined, 'atlas-tags');
    performerTags.append(...namedTags(track.performers, atlas.artists));
    if (performerTags.childElementCount) main.append(performerTags);
    if (track.credits.length) {
      const creditTags = element('div', undefined, 'atlas-tags atlas-credits');
      creditTags.append(element('span', copy.credits, 'atlas-credit-label'), ...namedTags(track.credits, atlas.creators));
      main.append(creditTags);
    }

    const meta = element('div', undefined, 'atlas-track-meta');
    if (track.releaseDate) meta.append(element('time', track.releaseDate));
    if (track.hasLyricsSources) meta.append(element('span', copy.lyrics, 'atlas-tag'));
    for (const id of track.releases) {
      const release = atlas.releases[id];
      const badge = element('span', undefined, 'atlas-tag');
      badge.append(entryLink(release.name, release.url));
      meta.append(badge);
    }
    if (track.lives.length) {
      const live = element('details', undefined, 'atlas-live');
      live.append(element('summary', formatCount(copy.liveCount, atlasLiveCount(track))));
      const events = element('ul');
      for (const [id, count] of track.lives) {
        const event = atlas.events[id];
        const item = element('li');
        item.append(entryLink(event.name, event.url), document.createTextNode(` × ${number.format(count)}`));
        events.append(item);
      }
      live.append(events);
      meta.append(live);
    }

    const path = link instanceof HTMLAnchorElement ? safeLibraryPath(track.url) : null;
    if (path) {
      const save = button(copy.save, () => {
        try {
          writeLibrary(localStorage, toggleItem(readLibrary(localStorage), { path, title: track.title }));
          find('feedback').textContent = '';
        } catch {
          find('library-error').hidden = false;
        }
      });
      save.dataset.atlasSave = path;
      save.setAttribute('aria-label', `${copy.save} · ${track.title}`);
      meta.append(save);
    }
    row.append(main, meta);
    return row;
  }

  function refreshLibraryButtons() {
    const buttons = root.querySelectorAll('[data-atlas-save]');
    if (!buttons.length) return;
    let saved;
    try {
      saved = new Set(readLibrary(localStorage).items.map(item => item.path));
    } catch {
      find('library-error').hidden = false;
      return;
    }
    find('library-error').hidden = true;
    for (const save of buttons) {
      const active = saved.has(save.dataset.atlasSave);
      save.setAttribute('aria-pressed', String(active));
      save.textContent = active ? copy.saved : copy.save;
    }
  }

  function appendTracks(moveFocus = false) {
    const batch = result.slice(shown, shown + batchSize).map(trackRow);
    find('tracks').append(...batch);
    shown += batch.length;
    more.hidden = shown >= result.length;
    refreshLibraryButtons();
    if (moveFocus) batch[0]?.querySelector('a')?.focus();
  }

  function drillDown(patch, key) {
    update(patch);
    const replacement = [...radarPanel.querySelectorAll('[data-drill]')].find(node => node.dataset.drill === key);
    const target = result.length ? replacement || radarPanel : find('clear');
    target.focus({ preventScroll: result.length > 0 });
  }

  function radarButton(text, key, patch, className) {
    const node = button(text, () => drillDown(patch, key), className);
    node.dataset.drill = key;
    return node;
  }

  function renderBars(container, rows, empty, label, makeButton, className) {
    const list = element('ol', undefined, `atlas-bars ${className}`);
    const max = Math.max(1, ...rows.map(([, count]) => count));
    for (const [id, count] of rows) {
      const item = element('li');
      const name = label(id);
      const control = makeButton(id, '');
      control.setAttribute('aria-label', `${name} · ${formatCount(copy.count, count)}`);
      const bar = element('span', undefined, 'atlas-bar');
      bar.setAttribute('aria-hidden', 'true');
      bar.style.setProperty('--atlas-bar-ratio', count / max);
      control.append(element('span', name, 'atlas-bar-label'), bar, element('span', number.format(count), 'atlas-bar-count'));
      item.append(control);
      list.append(item);
    }
    container.replaceChildren(rows.length ? list : element('p', empty));
  }

  function renderRadar() {
    const role = state.role || 'composer';
    const stats = summarizeMusicAtlas(result, { role, artists: state.artists, mode: state.mode });
    const creatorName = id => atlas.creators[id].name;
    find('radar-role').textContent = roleName(role);
    renderBars(find('ranking'), stats.creators, copy.noCredits, creatorName, (id, text) =>
      radarButton(text, `creator:${id}`, { creator: id, role }), 'atlas-ranking');
    renderBars(find('years'), stats.years, copy.noYears, String, (year, text) =>
      radarButton(text, `year:${year}`, { from: year, to: year }), 'atlas-years');

    if (!stats.creators.length || !stats.artists.length) {
      find('matrix').replaceChildren(element('p', copy.noPairs));
      return;
    }
    const max = Math.max(1, ...stats.matrix.flat());
    const table = element('table');
    table.setAttribute('aria-labelledby', 'atlas-matrix-title');
    table.setAttribute('aria-describedby', 'atlas-matrix-hint');
    const header = table.createTHead().insertRow();
    for (const label of [copy.matrixCorner, ...stats.artists.map(([id]) => atlas.artists[id].name)]) {
      const th = element('th', label);
      th.scope = 'col';
      header.append(th);
    }
    const body = table.createTBody();
    for (const [index, [creator]] of stats.creators.entries()) {
      const row = body.insertRow();
      const th = element('th', creatorName(creator));
      th.scope = 'row';
      row.append(th);
      for (const [column, [artist]] of stats.artists.entries()) {
        const count = stats.matrix[index][column];
        const cell = row.insertCell();
        const artists = state.mode === 'and' ? [...state.artists, artist] : [artist];
        const key = JSON.stringify([creator, artist]);
        const control = radarButton(number.format(count), key, { creator, role, artists }, 'atlas-cell');
        control.setAttribute('aria-label', `${creatorName(creator)} · ${atlas.artists[artist].name} · ${formatCount(copy.count, count)}`);
        control.style.setProperty('--atlas-heat', count === 0 ? 0 : .09 + .29 * (count / max));
        cell.append(control);
      }
    }
    find('matrix').replaceChildren(table);
  }

  async function load(retrying = false) {
    if (loading) return;
    loading = true;
    find('loading').hidden = false;
    find('error').hidden = true;
    if (retrying) find('loading').focus();
    try {
      const response = await fetch(root.dataset.index, { cache: retrying ? 'reload' : 'default', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Index request failed');
      const index = await response.json();
      if (index?.version !== 1 || !Array.isArray(index.tracks)) throw new Error('Invalid music index');
      atlas = index;
      state = parseAtlasQuery(location.search, atlas);
      field('q').value = state.q;
      populate();
      find('content').hidden = false;
      applyState('replaceState');
      if (retrying) field('q').focus();
    } catch {
      atlas = null;
      find('content').hidden = true;
      find('error').hidden = false;
      if (retrying) find('retry').focus();
    } finally {
      loading = false;
      find('loading').hidden = true;
    }
  }

  function scheduleQuery(event) {
    if (event.isComposing) return;
    clearTimeout(queryTimer);
    queryTimer = setTimeout(() => update({}, { replace: true }), 120);
  }

  field('q').addEventListener('input', scheduleQuery);
  field('q').addEventListener('compositionend', scheduleQuery);
  form.addEventListener('submit', event => {
    event.preventDefault();
    update({}, { replace: true });
  });
  form.addEventListener('change', event => {
    const { name, value, checked, type } = event.target;
    if (name === 'q') return;
    if (name === 'addArtist') {
      if (value) update({ artists: [...state.artists, value] });
      return;
    }
    update({ [name]: type === 'checkbox' ? checked : value });
  });
  form.addEventListener('reset', event => {
    event.preventDefault();
    update({}, { reset: true });
  });
  find('clear').addEventListener('click', () => {
    update({}, { reset: true });
    field('q').focus();
  });
  find('retry').addEventListener('click', () => void load(true));
  more.addEventListener('click', () => appendTracks(true));
  for (const preset of root.querySelectorAll('[data-atlas-preset]')) {
    preset.addEventListener('click', () => update(atlasPresets[preset.dataset.atlasPreset], { reset: true }));
  }
  for (const toggle of root.querySelectorAll('[data-atlas-view]')) {
    toggle.addEventListener('click', () => update({ view: toggle.dataset.atlasView }));
  }
  find('copy').addEventListener('click', async () => {
    if (field('q').value.trim() !== state.q) update({}, { replace: true });
    const url = location.href;
    try {
      await navigator.clipboard.writeText(url);
      if (url !== location.href) return;
      find('copy-label').textContent = copy.copied;
      find('feedback').textContent = copy.copied;
    } catch {
      if (url !== location.href) return;
      shareInput.value = url;
      share.hidden = false;
      shareInput.select();
      shareInput.focus();
    }
  });
  window.addEventListener('popstate', () => {
    if (!atlas) return;
    clearTimeout(queryTimer);
    state = parseAtlasQuery(location.search, atlas);
    field('q').value = state.q;
    populate();
    applyState('replaceState');
  });
  window.addEventListener('kamitsubaki-library-change', refreshLibraryButtons);
  void load();
}

for (const root of document.querySelectorAll('[data-music-atlas]')) mount(root);
