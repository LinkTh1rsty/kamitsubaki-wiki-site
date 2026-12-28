import { foldCjkSearchText } from '../lib/cjkSearch.mjs';
import { readLibrary } from '../lib/personalLibrary.mjs';
import {
  PASSPORT_BACKUP_LIMIT, PASSPORT_GALLERY_API, PASSPORT_KEY, PASSPORT_LIMITS, PASSPORT_MAX_OSHI,
  emptyPassport, exportPassport, formatPassportCard, importPassport, isPassportDate,
  passportStats, validatePassport,
} from '../lib/observerPassport.mjs';
import { passportPosterFonts, renderPassportPng, renderPassportPoster } from '../lib/observerPassportPoster.mjs';
import { mountPassportBackground } from './observerPassportBackground.js';
import { mountPassportSongs } from './observerPassportSongs.js';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function option(value, text) {
  const node = element('option', text);
  node.value = value;
  return node;
}

function action(text, handler, label) {
  const node = element('button', text, 'workspace-button dui-btn dui-btn-ghost');
  node.type = 'button';
  node.dataset.uiKit = '';
  if (label) node.setAttribute('aria-label', `${text} · ${label}`);
  node.addEventListener('click', handler);
  return node;
}

function recordRow(entry, meta, control) {
  const row = element('li', undefined, 'passport-record');
  const details = element('div');
  const link = element('a', entry.title);
  link.href = entry.url;
  details.append(link, element('small', meta.filter(Boolean).join(' · ')));
  row.append(details, control);
  return row;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = element('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

function bindTabs(tablist, tabs, show) {
  for (const tab of tabs) tab.addEventListener('click', () => show(tab));
  tablist.addEventListener('keydown', (event) => {
    const visible = tabs.filter((tab) => !tab.hidden);
    const index = visible.indexOf(event.target);
    if (index < 0) return;
    const next = {
      ArrowLeft: visible[(index - 1 + visible.length) % visible.length],
      ArrowRight: visible[(index + 1) % visible.length], Home: visible[0], End: visible.at(-1),
    }[event.key];
    if (!next) return;
    event.preventDefault();
    show(next);
    next.focus();
  });
}

function markTab(tabs, active) {
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', String(tab === active));
    tab.tabIndex = tab === active ? 0 : -1;
  }
}

function mountTabs(root, changed) {
  const mobile = matchMedia('(max-width: 860px)');
  const tabs = [...root.querySelectorAll('[data-tab]')];
  const previewTab = tabs.at(-1);
  const preview = root.querySelector('[data-panel="preview"]');
  let active = tabs[0];
  let lastEditorTab = active;

  function show(tab) {
    active = tab;
    const key = tab.dataset.tab;
    if (key !== 'preview') lastEditorTab = tab;
    markTab(tabs, tab);
    for (const panel of root.querySelectorAll('[data-panel]')) {
      panel.hidden = panel === preview && !mobile.matches ? false : panel.dataset.panel !== key;
    }
    root.querySelector('.passport-editor').hidden = key === 'preview';
    changed();
  }

  function resize() {
    const focused = document.activeElement;
    previewTab.hidden = !mobile.matches;
    if (mobile.matches) {
      preview.setAttribute('role', 'tabpanel');
      preview.setAttribute('aria-labelledby', previewTab.id);
      if (preview.contains(focused)) active = previewTab;
    } else {
      preview.removeAttribute('role');
      preview.setAttribute('aria-labelledby', 'passport-preview-title');
      if (active === previewTab) active = lastEditorTab;
    }
    show(active);
    if (previewTab.hidden && focused === previewTab) active.focus();
  }
  bindTabs(root.querySelector('.passport-tabs'), tabs, show);
  const sides = [...preview.querySelectorAll('[data-side]')];
  function showPreview(tab) {
    markTab(sides, tab);
    preview.querySelector('#passport-canvases').setAttribute('aria-labelledby', tab.id);
    for (const canvas of preview.querySelectorAll('[data-poster]')) {
      canvas.hidden = tab.dataset.side !== 'both' && canvas.dataset.poster !== tab.dataset.side;
    }
    changed();
  }
  bindTabs(preview.querySelector('.passport-preview-tabs'), sides, showPreview);
  mobile.addEventListener('change', resize);
  resize();
  return (side) => {
    if (sides.some((tab) => tab.dataset.side === 'both' && tab.getAttribute('aria-selected') === 'true')) return;
    showPreview(sides.find((tab) => tab.dataset.side === side));
  };
}

function mountPassport(root, catalog, copy) {
  const $ = (selector) => root.querySelector(selector);
  const fields = [...root.querySelectorAll('[data-field]')];
  const dateField = $('[data-field="sinceDate"]');
  const oshiSelect = $('[data-oshi]');
  const oshiList = $('[data-oshi-list]');
  const canvases = [...root.querySelectorAll('[data-poster]')];
  const pngButtons = [...root.querySelectorAll('[data-download]')];
  const storageStatus = $('[data-storage-status]');
  const backupStatus = $('[data-backup-status]');
  const shareStatus = $('[data-share-status]');
  const undoButton = $('[data-undo]');
  const textCard = $('[data-text-card]');
  const opacity = $('[data-panel-opacity]');
  const opacityValue = $('[data-panel-opacity-value]');
  const artists = new Map(catalog.artists.map((artist) => [artist.id, artist]));
  const api = (root.dataset.galleryApi || PASSPORT_GALLERY_API).replace(/\/$/, '');
  const locale = root.dataset.locale;
  let passport = emptyPassport();
  let undo = null;
  let library;
  let frame;
  let saveTimer;

  try {
    const saved = JSON.parse(localStorage.getItem(PASSPORT_KEY));
    if (saved !== null) {
      passport = validatePassport(saved, undefined, api);
      if (saved.version === 1 || saved.version === 2) persist();
    }
  } catch {
    storageStatus.textContent = copy.readError;
  }

  function refreshLibrary() {
    try {
      library = readLibrary(localStorage);
    } catch {
      library = undefined;
    }
    queueRender();
  }

  const fonts = passportPosterFonts(locale);
  const fontCharacters = new Set();
  const printedLabels = [
    copy.identity, copy.anonymous, copy.releases, copy.lives, copy.resonance, copy.favorites, copy.earned,
    copy.archived, copy.milestones, copy.liveMatrix, copy.echo, copy.moreReleases, copy.moreLives,
    ...copy.ranks, ...Object.values(copy.achievements),
    ...['nickname', 'pronounsOrTag', 'ageGroup', 'region', 'since', 'aboutMe', 'oshi', 'originStory', 'signature',
      'hobbies', 'favoriteProject', 'note', 'onsite', 'online'].map((key) => copy[key]),
  ].join(' ');
  let pendingFonts = Promise.resolve();
  function loadPosterFonts(text) {
    if (!document.fonts) return pendingFonts;
    const newChars = [...new Set(printedLabels + text)].filter((char) => !fontCharacters.has(char));
    if (!newChars.length) return pendingFonts;
    for (const char of newChars) fontCharacters.add(char);
    const sample = newChars.join('');
    pendingFonts = Promise.allSettled([pendingFonts, ...Object.values(fonts).map((font) => document.fonts.load(`20px ${font}`, sample))])
      .then(queueRender);
    return pendingFonts;
  }

  function renderCard() {
    frame = undefined;
    const stats = passportStats(passport, catalog, library);
    const text = formatPassportCard(passport, stats, copy);
    textCard.textContent = text;
    const visible = canvases.filter((canvas) => !canvas.hidden && !canvas.closest('[data-panel="preview"]').hidden);
    const arts = visible.map((canvas) => background.preview(canvas.dataset.poster));
    loadPosterFonts(text + visible.map((canvas, index) =>
      `${arts[index].title ?? ''}${passport.backgrounds[canvas.dataset.poster].credit}`).join(''));
    try {
      visible.forEach((canvas, index) => renderPassportPoster(canvas, passport, stats, copy, canvas.dataset.poster, locale, arts[index]));
    } catch {
      shareStatus.textContent = copy.pngError;
      return false;
    }
    return true;
  }

  function queueRender() {
    if (frame === undefined) frame = requestAnimationFrame(renderCard);
  }

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    try {
      localStorage.setItem(PASSPORT_KEY, JSON.stringify(passport));
      if (storageStatus.textContent !== copy.saved) storageStatus.textContent = copy.saved;
      return true;
    } catch {
      storageStatus.textContent = copy.saveError;
      return false;
    }
  }

  function update(next, { replace = false, keepUndo = false, deferSave = false } = {}) {
    passport = validatePassport(next, undefined, api);
    if (replace) background.clearLocal();
    let persisted;
    if (deferSave) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persist, 250);
    } else {
      persisted = persist();
    }
    if (!keepUndo) clearUndo();
    if (replace) syncControls();
    queueRender();
    return persisted;
  }

  const showSide = mountTabs(root, queueRender);
  const background = mountPassportBackground(root, {
    api, catalog, artists, copy, action, getPassport: () => passport,
    update: (backgrounds, options) => update({ ...passport, backgrounds }, options),
    changed: queueRender, showSide,
  });
  const songs = mountPassportSongs(root, {
    catalog, artists, copy, action, getSongs: () => passport.signatureSongs, getLibrary: () => library,
    update: (signatureSongs, focus) => { update({ ...passport, signatureSongs }); songs.sync(focus); },
  });

  function clearUndo() {
    if (undo) backupStatus.textContent = '';
    undo = null;
    undoButton.hidden = true;
  }

  function validateDateInput() {
    const valid = isPassportDate(dateField.value);
    dateField.setCustomValidity(valid ? '' : copy.invalidDate);
    dateField.setAttribute('aria-invalid', String(!valid));
    dateField.setAttribute('aria-describedby', valid ? 'passport-date-hint' : 'passport-date-hint passport-date-error');
    $('[data-date-error]').hidden = valid;
    return valid;
  }

  for (const field of fields) {
    const key = field.dataset.field;
    field.addEventListener('input', () => {
      if (key === 'sinceDate' && !validateDateInput()) return;
      const value = field.value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, '');
      if (value !== field.value) field.value = value;
      if (value !== passport[key]) update({ ...passport, [key]: value });
      if (key === 'favoriteProject') project.value = projects.find(({ title }) => title === value)?.id ?? '';
    });
  }
  const project = $('[data-project]');
  const projectTitleCounts = new Map();
  for (const { title } of catalog.projects) {
    projectTitleCounts.set(title, (projectTitleCounts.get(title) || 0) + 1);
  }
  const animeTag = locale === 'en' ? 'Anime' : locale === 'ja' ? 'アニメ' : locale.startsWith('zh-') ? '動畫' : '动画';
  const projects = catalog.projects.map(({ id, title }) => {
    const duplicate = (projectTitleCounts.get(title) || 0) > 1;
    const suffix = duplicate ? (id.endsWith('-anime') ? animeTag : id) : '';
    const label = suffix ? `${title} (${suffix})` : title;
    return {
      id,
      label,
      title: title.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').slice(0, PASSPORT_LIMITS.favoriteProject),
    };
  });
  for (const { id, label } of projects) project.append(option(id, label));
  project.addEventListener('change', () => {
    const choice = projects.find(({ id }) => id === project.value);
    if (!choice) return;
    $('[data-field="favoriteProject"]').value = choice.title;
    update({ ...passport, favoriteProject: choice.title });
  });

  for (const [type, label] of Object.entries(copy.artistTypes)) {
    const group = element('optgroup');
    group.label = label;
    for (const artist of catalog.artists.filter(({ entityType }) => entityType === type)) {
      const romanized = String(artist.romanized || '').trim();
      const duplicateRomanized = !romanized || artist.name.toLowerCase().includes(romanized.toLowerCase());
      const name = duplicateRomanized ? artist.name : `${artist.name} / ${romanized}`;
      group.append(option(artist.id, name));
    }
    if (group.children.length) oshiSelect.append(group);
  }

  function updateOshi(ids, focusId) {
    update({ ...passport, oshiIds: ids });
    showOshi();
    background.oshiChanged();
    if (focusId) {
      const row = [...oshiList.children].find((node) => node.dataset.artist === focusId);
      (row?.querySelector('button') ?? oshiSelect).focus();
    }
  }

  function showOshi() {
    for (const entry of oshiSelect.options) entry.disabled = passport.oshiIds.includes(entry.value);
    oshiSelect.value = '';
    oshiSelect.disabled = passport.oshiIds.length >= PASSPORT_MAX_OSHI;
    oshiList.replaceChildren(...passport.oshiIds.map((id, index) => {
      const artist = artists.get(id);
      const name = artist?.name ?? id;
      const row = element('li');
      row.dataset.artist = id;
      const label = element(artist ? 'a' : 'span', name);
      if (artist) label.href = artist.url;
      if (index === 0) label.classList.add('passport-first');
      row.append(label);
      const actions = element('div', undefined, 'passport-oshi-actions');
      const others = () => passport.oshiIds.filter((value) => value !== id);
      if (index !== 0) actions.append(action(copy.makeFirst, () => updateOshi([id, ...others()], id), name));
      actions.append(action(copy.remove, () => updateOshi(others(), passport.oshiIds[index + 1] || passport.oshiIds[index - 1] || id), name));
      row.append(actions);
      return row;
    }));
  }

  oshiSelect.addEventListener('change', () => {
    if (!oshiSelect.value) return;
    const id = oshiSelect.value;
    const ids = [...passport.oshiIds, id];
    updateOshi(ids, ids.length === PASSPORT_MAX_OSHI ? id : undefined);
  });

  const releaseArtist = $('[data-release-artist]');
  const releaseType = $('[data-release-type]');
  const releaseArtistIds = new Set(catalog.releases.map(({ primaryArtist }) => primaryArtist));
  for (const { id, name } of catalog.artists) {
    if (releaseArtistIds.has(id)) releaseArtist.append(option(id, name));
  }
  const releaseRows = catalog.releases.map((entry) => {
    const artist = artists.get(entry.primaryArtist);
    const type = copy.releaseTypes[entry.releaseType];
    const checkbox = element('input', undefined, 'workspace-control dui-checkbox');
    checkbox.type = 'checkbox';
    checkbox.dataset.uiKit = '';
    checkbox.setAttribute('aria-label', `${copy.listened} · ${entry.title}`);
    const label = element('label', undefined, 'passport-inline passport-release-check');
    label.append(checkbox, element('span', copy.listened, 'passport-release-unlogged'),
      element('span', copy.releaseLogged, 'passport-release-logged'));
    const row = recordRow(entry, [artist?.name, type, entry.releaseDate, copy.trackCount.replace('{n}', entry.trackCount)], label);
    checkbox.addEventListener('change', () => {
      const checked = new Set(passport.checkedReleases);
      if (checkbox.checked) checked.add(entry.id);
      else checked.delete(entry.id);
      const persisted = update({ ...passport, checkedReleases: [...checked] });
      const feedback = persisted
        ? copy[checkbox.checked ? 'releaseAdded' : 'releaseRemoved'].replace('{title}', () => entry.title)
        : copy.saveError;
      if (filterReleases(feedback) && row.hidden) $('[data-release-checked]').focus();
    });
    return { entry, checkbox, row, search: foldCjkSearchText([entry.title, entry.id, artist?.name, artist?.romanized, entry.releaseDate].join(' ')) };
  });
  $('[data-release-list]').append(...releaseRows.map(({ row }) => row));

  const liveRows = catalog.lives.map((entry) => {
    const type = copy.liveTypes[entry.eventType];
    const venue = [entry.venue?.name, entry.venue?.city, entry.venue?.isVirtual ? copy.online : ''];
    const headliners = entry.headliners.map((id) => artists.get(id)?.name ?? id);
    const control = element('select', undefined, 'workspace-control dui-select');
    control.dataset.uiKit = '';
    control.setAttribute('aria-label', `${copy.attendance} · ${entry.title}`);
    control.append(option('', copy.unmarked), option('onsite', copy.onsite), option('online', copy.online));
    const row = recordRow(entry, [entry.date, type, ...venue, headliners.join(' / ')], control);
    control.addEventListener('change', () => {
      const attendedLives = { ...passport.attendedLives };
      if (control.value) attendedLives[entry.id] = control.value;
      else delete attendedLives[entry.id];
      update({ ...passport, attendedLives });
      if (filterLives() && row.hidden) $('[data-live-checked]').focus();
    });
    return { entry, control, row, search: foldCjkSearchText([entry.title, entry.id, entry.date, ...venue, ...headliners].join(' ')) };
  });
  $('[data-live-list]').append(...liveRows.map(({ row }) => row));

  function filter(kind, rows, matches, feedback = '') {
    const keywords = foldCjkSearchText($(`[data-${kind}-search]`).value).split(' ').filter(Boolean);
    const checked = $(`[data-${kind}-checked]`).checked;
    let count = 0;
    for (const item of rows) {
      item.row.hidden = !(matches(item, checked) && keywords.every((word) => item.search.includes(word)));
      if (!item.row.hidden) count++;
    }
    const status = $(`[data-${kind}-results]`);
    const results = count ? copy.results.replace('{n}', count) : copy.empty;
    const message = feedback ? `${feedback} ${results}` : results;
    if (status.textContent !== message) status.textContent = message;
    return checked;
  }

  function filterReleases(feedback = '') {
    return filter('release', releaseRows, ({ entry, checkbox }, checked) =>
      (!checked || checkbox.checked) && (!releaseArtist.value || entry.primaryArtist === releaseArtist.value) &&
      (!releaseType.value || entry.releaseType === releaseType.value), feedback);
  }
  function filterLives() {
    return filter('live', liveRows, ({ control }, checked) => !checked || Boolean(control.value));
  }
  for (const control of [$('[data-release-search]'), $('[data-release-checked]'), releaseArtist, releaseType]) {
    control.addEventListener('input', () => filterReleases());
  }
  for (const control of [$('[data-live-search]'), $('[data-live-checked]')]) control.addEventListener('input', filterLives);

  function syncControls() {
    for (const control of fields) control.value = passport[control.dataset.field];
    syncOpacity();
    validateDateInput();
    showOshi();
    project.value = projects.find(({ title }) => title === passport.favoriteProject)?.id ?? '';
    songs.sync();
    background.sync();
    background.oshiChanged();
    const checked = new Set(passport.checkedReleases);
    for (const { checkbox, entry } of releaseRows) checkbox.checked = checked.has(entry.id);
    for (const { control, entry } of liveRows) control.value = passport.attendedLives[entry.id] ?? '';
    filterReleases();
    filterLives();
  }

  function syncOpacity() {
    opacity.value = String(passport.panelOpacity);
    opacityValue.value = `${passport.panelOpacity}%`;
  }
  opacity.addEventListener('input', () => {
    update({ ...passport, panelOpacity: Number(opacity.value) }, { deferSave: true });
    syncOpacity();
  });

  const fileInput = $('[data-backup-file]');
  const importButton = $('[data-import-backup]');
  importButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    fileInput.value = '';
    importButton.disabled = true;
    try {
      if (file.size > PASSPORT_BACKUP_LIMIT) throw new Error('Backup too large');
      const next = importPassport(await file.text(), catalog, api);
      backupStatus.textContent = update(next, { replace: true }) ? copy.importDone : copy.saveError;
    } catch {
      backupStatus.textContent = copy.importError;
    } finally {
      importButton.disabled = false;
    }
  });
  $('[data-export-backup]').addEventListener('click', () => {
    try {
      download(new Blob([exportPassport(passport, undefined, api)], { type: 'application/json' }), 'observer-card.json');
      backupStatus.textContent = copy.backupDone;
    } catch {
      backupStatus.textContent = copy.backupError;
    }
  });
  $('[data-reset]').addEventListener('click', () => {
    undo ??= passport;
    const persisted = update(emptyPassport(), { replace: true, keepUndo: true });
    undoButton.hidden = false;
    backupStatus.textContent = persisted ? copy.resetDone : `${copy.resetDone} ${copy.saveError}`;
  });
  undoButton.addEventListener('click', () => {
    if (!undo) return;
    backupStatus.textContent = update(undo, { replace: true }) ? copy.undoDone : copy.saveError;
    $('[data-reset]').focus();
  });

  for (const button of pngButtons) button.addEventListener('click', async () => {
    for (const control of pngButtons) control.disabled = true;
    const profile = passport;
    const stats = passportStats(profile, catalog, library);
    const sides = button.dataset.download === 'both' ? ['front', 'back'] : [button.dataset.download];
    shareStatus.textContent = '';
    try {
      const arts = await Promise.all(sides.map((side) => background.snapshot(side)));
      await loadPosterFonts(formatPassportCard(profile, stats, copy) + sides.map((side, index) =>
        `${arts[index].title ?? ''}${profile.backgrounds[side].credit}`).join(''));
      const { blob, usedFallback } = await renderPassportPng(document, profile, stats, copy, sides, locale, arts);
      if (usedFallback) $('[data-background-status]').textContent = copy.imageError;
      download(blob, `observer-card-${button.dataset.download}.png`);
      shareStatus.textContent = copy.pngDone;
    } catch {
      shareStatus.textContent = copy.pngError;
    } finally {
      for (const control of pngButtons) control.disabled = false;
    }
  });
  $('[data-copy-card]').addEventListener('click', async () => {
    const stats = passportStats(passport, catalog, library);
    const text = formatPassportCard(passport, stats, copy);
    try {
      await navigator.clipboard.writeText(text);
      shareStatus.textContent = copy.copyDone;
    } catch {
      textCard.textContent = text;
      $('[data-transcript]').open = true;
      textCard.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(textCard);
      selection?.removeAllRanges();
      selection?.addRange(range);
      try {
        if (document.execCommand('copy')) {
          selection?.removeAllRanges();
          $('[data-copy-card]').focus();
          shareStatus.textContent = copy.copyDone;
          return;
        }
      } catch {
        // Leave the card selected for manual copying.
      }
      shareStatus.textContent = copy.copyError;
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage) return;
    if (event.key === PASSPORT_KEY || event.key === null) {
      try {
        passport = event.newValue === null ? emptyPassport() : validatePassport(JSON.parse(event.newValue), undefined, api);
        clearTimeout(saveTimer);
        saveTimer = undefined;
        if (event.newValue === null) background.clearLocal();
        clearUndo();
        storageStatus.textContent = '';
        syncControls();
        queueRender();
      } catch {
        storageStatus.textContent = copy.readError;
      }
    }
    refreshLibrary();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && saveTimer !== undefined) persist();
  });
  window.addEventListener('kamitsubaki-library-change', refreshLibrary);
  syncControls();
  refreshLibrary();
  document.fonts?.ready.then(queueRender);
}

for (const root of document.querySelectorAll('[data-passport]')) {
  const copy = JSON.parse(root.dataset.copy);
  const loading = root.querySelector('[data-passport-loading]');
  const failure = root.querySelector('[data-passport-load-error]');
  const retry = root.querySelector('[data-passport-retry]');
  const ready = root.querySelector('[data-passport-ready]');
  async function load() {
    if (retry.disabled) return;
    retry.disabled = true;
    failure.hidden = true;
    loading.hidden = false;
    try {
      const response = await fetch(root.dataset.catalog, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`Passport catalog HTTP ${response.status}`);
      const catalog = await response.json();
      mountPassport(root, catalog, copy);
      ready.hidden = false;
    } catch (error) {
      console.error('Observer Card could not start', error);
      failure.hidden = false;
    } finally {
      loading.hidden = true;
      retry.disabled = false;
    }
  }
  retry.addEventListener('click', load);
  void load();
}
