import { foldCjkSearchText } from '../lib/cjkSearch.mjs';
import { readLibrary } from '../lib/personalLibrary.mjs';
import {
  PASSPORT_BACKUP_LIMIT, PASSPORT_KEY, PASSPORT_LIMITS, PASSPORT_MAX_OSHI,
  emptyPassport, exportPassport, formatPassportCard, importPassport, isPassportDate,
  passportStats, validatePassport,
} from '../lib/observerPassport.mjs';
import { renderPassportPoster } from '../lib/observerPassportPoster.mjs';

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

function mountTabs(root) {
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
    for (const button of tabs) {
      button.setAttribute('aria-selected', String(button === tab));
      button.tabIndex = button === tab ? 0 : -1;
    }
    for (const panel of root.querySelectorAll('[data-panel]')) {
      panel.hidden = panel === preview && !mobile.matches ? false : panel.dataset.panel !== key;
    }
    root.querySelector('.passport-editor').hidden = key === 'preview';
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
  for (const tab of tabs) tab.addEventListener('click', () => show(tab));
  root.querySelector('[role="tablist"]').addEventListener('keydown', (event) => {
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
  mobile.addEventListener('change', resize);
  resize();
}

function mountPassport(root, catalog, copy) {
  const $ = (selector) => root.querySelector(selector);
  const fields = [...root.querySelectorAll('[data-field]')];
  const dateField = $('[data-field="sinceDate"]');
  const oshiSelect = $('[data-oshi]');
  const oshiList = $('[data-oshi-list]');
  const ratio = $('[data-ratio]');
  const canvas = $('[data-poster]');
  const pngButton = $('[data-download]');
  const storageStatus = $('[data-storage-status]');
  const backupStatus = $('[data-backup-status]');
  const shareStatus = $('[data-share-status]');
  const undoButton = $('[data-undo]');
  const textCard = $('[data-text-card]');
  const artists = new Map(catalog.artists.map((artist) => [artist.id, artist]));
  let passport = emptyPassport();
  let undo = null;
  let library;
  let frame;

  function readSaved(raw) {
    // Keep IDs from older catalogs in local storage if a record is retired.
    return raw === null ? emptyPassport() : validatePassport(JSON.parse(raw));
  }
  try {
    passport = readSaved(localStorage.getItem(PASSPORT_KEY));
  } catch {
    storageStatus.textContent = copy.readError;
  }

  function refreshLibrary() {
    try {
      library = readLibrary(localStorage);
    } catch {
      library = undefined;
    }
    const titles = new Set(library?.items.filter(({ kind, title }) =>
      kind === 'songs' && title.length <= PASSPORT_LIMITS.signatureSong).map(({ title }) => title));
    $('[data-signature-options]').replaceChildren(...[...titles].map((title) => option(title, title)));
    queueRender();
  }

  function renderCard() {
    const stats = passportStats(passport, catalog, library?.items.length ? library : undefined);
    textCard.textContent = formatPassportCard(passport, stats, copy);
    try {
      renderPassportPoster(canvas, passport, stats, copy, ratio.value, root.dataset.locale);
    } catch {
      shareStatus.textContent = copy.pngError;
      return false;
    }
    return true;
  }

  function queueRender() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(renderCard);
  }

  function update(next, { replace = false, keepUndo = false } = {}) {
    passport = validatePassport(next);
    let persisted = false;
    try {
      localStorage.setItem(PASSPORT_KEY, JSON.stringify(passport));
      persisted = true;
      storageStatus.textContent = copy.saved;
    } catch {
      storageStatus.textContent = copy.saveError;
    }
    if (!keepUndo) clearUndo();
    if (replace) syncControls();
    queueRender();
    return persisted;
  }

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
    });
  }

  for (const [type, label] of Object.entries(copy.artistTypes)) {
    const group = element('optgroup');
    group.label = label;
    for (const artist of catalog.artists.filter(({ entityType }) => entityType === type)) {
      const name = artist.romanized && artist.romanized !== artist.name ? `${artist.name} / ${artist.romanized}` : artist.name;
      group.append(option(artist.id, name));
    }
    if (group.children.length) oshiSelect.append(group);
  }

  function updateOshi(ids, focusId) {
    update({ ...passport, oshiIds: ids });
    showOshi();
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
      const button = (text, handler) => {
        const node = element('button', text, 'dui-btn dui-btn-ghost');
        node.type = 'button';
        node.dataset.uiKit = '';
        node.setAttribute('aria-label', `${text} · ${name}`);
        node.addEventListener('click', handler);
        actions.append(node);
      };
      const others = () => passport.oshiIds.filter((value) => value !== id);
      if (index !== 0) button(copy.makeFirst, () => updateOshi([id, ...others()], id));
      button(copy.remove, () => updateOshi(others(), passport.oshiIds[index + 1] || passport.oshiIds[index - 1] || id));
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
    const label = element('label', undefined, 'passport-inline');
    label.append(checkbox, document.createTextNode(copy.listened));
    const row = recordRow(entry, [artist?.name, type, entry.releaseDate, copy.trackCount.replace('{n}', entry.trackCount)], label);
    checkbox.addEventListener('change', () => {
      const checked = new Set(passport.checkedReleases);
      if (checkbox.checked) checked.add(entry.id);
      else checked.delete(entry.id);
      update({ ...passport, checkedReleases: [...checked] });
      if (filterReleases() && row.hidden) $('[data-release-checked]').focus();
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

  function filter(kind, rows, matches) {
    const keywords = foldCjkSearchText($(`[data-${kind}-search]`).value).split(' ').filter(Boolean);
    const checked = $(`[data-${kind}-checked]`).checked;
    let count = 0;
    for (const item of rows) {
      item.row.hidden = !(matches(item, checked) && keywords.every((word) => item.search.includes(word)));
      if (!item.row.hidden) count++;
    }
    const status = $(`[data-${kind}-results]`);
    const message = count ? copy.results.replace('{n}', count) : copy.empty;
    if (status.textContent !== message) status.textContent = message;
    return checked;
  }

  function filterReleases() {
    return filter('release', releaseRows, ({ entry, checkbox }, checked) =>
      (!checked || checkbox.checked) && (!releaseArtist.value || entry.primaryArtist === releaseArtist.value) &&
      (!releaseType.value || entry.releaseType === releaseType.value));
  }
  function filterLives() {
    return filter('live', liveRows, ({ control }, checked) => !checked || Boolean(control.value));
  }
  for (const control of [$('[data-release-search]'), $('[data-release-checked]'), releaseArtist, releaseType]) {
    control.addEventListener('input', filterReleases);
  }
  for (const control of [$('[data-live-search]'), $('[data-live-checked]')]) control.addEventListener('input', filterLives);

  function syncControls() {
    for (const control of fields) control.value = passport[control.dataset.field];
    validateDateInput();
    showOshi();
    const checked = new Set(passport.checkedReleases);
    for (const { checkbox, entry } of releaseRows) checkbox.checked = checked.has(entry.id);
    for (const { control, entry } of liveRows) control.value = passport.attendedLives[entry.id] ?? '';
    filterReleases();
    filterLives();
  }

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
      const next = importPassport(await file.text(), catalog);
      backupStatus.textContent = update(next, { replace: true }) ? copy.importDone : copy.saveError;
    } catch {
      backupStatus.textContent = copy.importError;
    } finally {
      importButton.disabled = false;
    }
  });
  $('[data-export-backup]').addEventListener('click', () => {
    try {
      download(new Blob([exportPassport(passport)], { type: 'application/json' }), 'observer-passport.json');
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

  ratio.addEventListener('change', queueRender);
  pngButton.addEventListener('click', async () => {
    pngButton.disabled = true;
    try {
      const filename = `observer-passport-${ratio.value}-${passport.themeStyle}.png`;
      if (!renderCard()) throw new Error('Canvas unavailable');
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Empty PNG');
      download(blob, filename);
      shareStatus.textContent = copy.pngDone;
    } catch {
      shareStatus.textContent = copy.pngError;
    } finally {
      pngButton.disabled = false;
    }
  });
  $('[data-copy-card]').addEventListener('click', async () => {
    const stats = passportStats(passport, catalog, library?.items.length ? library : undefined);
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
        passport = readSaved(event.newValue);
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
  window.addEventListener('kamitsubaki-library-change', refreshLibrary);
  mountTabs(root);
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
      console.error('Observer Passport could not start', error);
      failure.hidden = false;
    } finally {
      loading.hidden = true;
      retry.disabled = false;
    }
  }
  retry.addEventListener('click', load);
  void load();
}
