import { filterRadarEntries, pickRadarTask, radarIssues, radarTiers, readRadarQuery, writeRadarQuery } from '../lib/completionRadar.mjs';
import { sourceRequest } from '../lib/editorSource.mjs';
import { entityTypes } from '../lib/entityContract.mjs';
import { setDetailsOpen } from '../lib/detailsMotion.mjs';

const batchSize = 30;

function validateIndex(index, locale) {
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const entryPath = new RegExp(`^/${locale}/(?:database|articles)/(?:[a-z0-9-]+/)+$`);
  const { summary, entries, version } = index ?? {};
  if (version !== 1 || !count(summary?.total) || !Array.isArray(entries) || entries.length > summary.total
    || !radarTiers.every(tier => count(summary.tiers?.[tier]))
    || !radarIssues.every(issue => count(summary.issues?.[issue]))
    || !entries.every(entry => entry && ['id', 'title', 'romanized', 'search', 'url', 'editTarget'].every(key => typeof entry[key] === 'string')
      && entryPath.test(entry.url) && sourceRequest(entry.editTarget)
      && count(entry.score) && entry.score <= 100 && count(entry.impact) && radarTiers.includes(entry.tier)
      && entityTypes.includes(entry.entityType) && ['published', 'stub'].includes(entry.status)
      && Array.isArray(entry.missing) && entry.missing.length > 0 && entry.missing.every(issue => radarIssues.includes(issue)))) {
    throw new Error('Invalid archive completion index');
  }
}

function initializeRadar(root) {
  const { locale, copy } = root.dataset;
  const c = JSON.parse(copy);
  const find = name => root.querySelector(`[data-radar-${name}]`);
  const panel = find('filter-panel');
  const form = find('filters');
  const chips = [...root.querySelectorAll('[data-radar-chip]')];
  const drawn = find('drawn');
  const drawButton = find('draw');
  const list = find('list');
  const more = find('more');
  const template = find('row');
  const numberFormat = new Intl.NumberFormat(locale);
  const editHref = entry => `/${locale}/contribute/editor/?target=${encodeURIComponent(entry.editTarget)}`;
  const recentIds = [];
  let entries = [];
  let results = [];
  let shown = 0;

  function renderHealth({ total, tiers, issues }) {
    find('total').textContent = c.total.replace('{total}', numberFormat.format(total));
    for (const tier of radarTiers) {
      root.querySelector(`[data-radar-tier="${tier}"]`).textContent = numberFormat.format(tiers[tier]);
      root.querySelector(`[data-radar-segment="${tier}"]`).style.flexGrow = tiers[tier];
    }
    for (const chip of chips) {
      chip.querySelector('[data-radar-chip-count]').textContent = numberFormat.format(issues[chip.dataset.radarChip]);
    }
  }

  function renderRecord(entry) {
    const row = template.content.firstElementChild.cloneNode(true);
    const field = name => row.querySelector(`[data-radar-${name}]`);
    field('title').textContent = entry.title;
    field('type').textContent = c.types[entry.entityType];
    field('romanized').textContent = entry.romanized;
    const score = field('score');
    score.dataset.tier = entry.tier;
    score.setAttribute('aria-label', `${c.score} ${entry.score}/100 · ${c.tiers[entry.tier]}`);
    score.querySelector('strong').textContent = `${entry.score}/100`;
    score.querySelector('small').textContent = c.tiers[entry.tier];
    for (const issue of entry.missing) {
      const tag = document.createElement('li');
      tag.textContent = c.issues[issue][0];
      field('missing').append(tag);
    }
    const readLink = field('read');
    readLink.href = entry.url;
    readLink.setAttribute('aria-label', `${c.read} · ${entry.title}`);
    const editLink = field('edit');
    editLink.href = editHref(entry);
    editLink.setAttribute('aria-label', `${c.edit} · ${entry.title}`);
    return row;
  }

  function appendBatch(focusNew = false) {
    const rows = results.slice(shown, shown + batchSize).map(renderRecord);
    list.append(...rows);
    shown += rows.length;
    find('count').textContent = c.results.replace('{shown}', numberFormat.format(shown))
      .replace('{total}', numberFormat.format(results.length));
    more.hidden = shown >= results.length;
    if (focusNew) rows[0]?.querySelector('[data-radar-read]').focus();
  }

  function updateDrawButton(hasTask) {
    drawn.hidden = !hasTask;
    find('first-draw').hidden = hasTask;
    find('redraw').hidden = !hasTask;
  }

  function applyFilters(filters) {
    results = filterRadarEntries(entries, filters, locale);
    shown = 0;
    list.replaceChildren();
    appendBatch();
    find('empty').hidden = results.length > 0;
    find('empty-message').textContent = entries.length ? c.empty : c.emptyAll;
    find('clear').hidden = !entries.length;
    drawButton.disabled = !results.length;
    updateDrawButton(false);
    find('announcement').textContent = '';
    for (const chip of chips) chip.setAttribute('aria-pressed', String(filters.issue === chip.dataset.radarChip));
  }

  let searchTimer;
  function syncFromUrl() {
    clearTimeout(searchTimer);
    const filters = readRadarQuery(location.search);
    for (const key of ['q', 'type', 'issue', 'tier', 'sort']) form.elements.namedItem(key).value = filters[key];
    form.elements.namedItem('stubs').checked = filters.stubs;
    applyFilters(filters);
  }

  function updateFilters(filters, historyMethod = 'pushState') {
    clearTimeout(searchTimer);
    const url = new URL(location.href);
    url.search = writeRadarQuery(url.search, filters).toString();
    if (url.href !== location.href) history[historyMethod](history.state, '', url);
    applyFilters(readRadarQuery(url.search));
  }

  function readForm() {
    return Object.fromEntries(new FormData(form));
  }

  function clearFilters() {
    updateFilters({});
    syncFromUrl();
    setDetailsOpen(panel, true);
    form.elements.namedItem('q').focus();
  }

  async function load(refocus = false) {
    find('loading').hidden = false;
    find('error').hidden = true;
    try {
      const response = await fetch(`/${locale}/contribute/radar-index.json`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`Archive completion HTTP ${response.status}`);
      const data = await response.json();
      validateIndex(data, locale);
      entries = data.entries;
      renderHealth(data.summary);
      syncFromUrl();
      find('content').hidden = false;
      if (refocus) root.querySelector('#radar-health').focus();
    } catch (error) {
      console.error(error);
      find('error').hidden = false;
      if (refocus) find('retry').focus();
    } finally {
      find('loading').hidden = true;
    }
  }

  const mobile = matchMedia('(max-width: 700px)');
  setDetailsOpen(panel, !mobile.matches);
  mobile.addEventListener('change', event => setDetailsOpen(panel, !event.matches));
  find('retry').addEventListener('click', () => load(true));
  more.addEventListener('click', () => appendBatch(true));
  const search = form.elements.namedItem('q');
  const applySearch = () => updateFilters(readForm(), 'replaceState');
  form.addEventListener('submit', event => {
    event.preventDefault();
  });
  search.addEventListener('compositionstart', () => clearTimeout(searchTimer));
  search.addEventListener('compositionend', applySearch);
  search.addEventListener('input', event => {
    if (event.isComposing) return;
    clearTimeout(searchTimer);
    if (search.value !== readRadarQuery(location.search).q) searchTimer = setTimeout(applySearch, 180);
  });
  form.addEventListener('change', event => {
    if (event.target.name !== 'q') updateFilters(readForm());
  });
  form.addEventListener('reset', event => {
    event.preventDefault();
    clearFilters();
  });
  find('clear').addEventListener('click', clearFilters);
  window.addEventListener('popstate', syncFromUrl);
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      const { radarChip } = chip.dataset;
      const input = form.elements.namedItem('issue');
      input.value = input.value === radarChip ? '' : radarChip;
      updateFilters(readForm());
      root.querySelector('#radar-tasks').focus();
    });
  }

  drawButton.addEventListener('click', () => {
    const task = pickRadarTask(results, { recentIds });
    if (!task) return;
    recentIds.unshift(task.id);
    if (recentIds.length > 3) recentIds.pop();
    find('task-title').textContent = task.title;
    const hints = task.missing.map(issue => {
      const [label, hint] = c.issues[issue];
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = label;
      item.append(title, document.createTextNode(hint));
      return item;
    });
    find('hints').replaceChildren(...hints);
    const readLink = find('quick-read');
    readLink.href = task.url;
    readLink.setAttribute('aria-label', `${c.readQuick} · ${task.title}`);
    const editLink = find('quick-edit');
    editLink.href = editHref(task);
    editLink.setAttribute('aria-label', `${c.editQuick} · ${task.title}`);
    updateDrawButton(true);
    find('announcement').textContent = [task.title, ...task.missing.map(issue => c.issues[issue][0])].join(' · ');
    editLink.focus();
  });

  load();
}

const root = document.querySelector('[data-radar]');
if (root) initializeRadar(root);
