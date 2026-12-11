import {
  BACKUP_LIMIT, CHALLENGE_VERSION, GUESS_LIMIT, STORAGE_KEY, challengeReport, challengeStats,
  compareGuess, formatChallengeShare, jstDate, loadChallengeState, mergeChallengeStates,
  parseChallengeState, restoreRound, roundResult, saveChallengeRound, saveChallengeState, searchChallenge, selectChallenge,
  syncChallengeStates,
} from '../lib/dailyChallenge.mjs';
import { drawChallengeReport, drawChallengeReportForExport } from '../lib/dailyChallengePoster.mjs';

const symbols = { match: '■', partial: '◐', miss: '□', unknown: '–', up: '↑', down: '↓' };
const gameModes = ['chain', 'dle'];
const storage = () => window.localStorage;
const fillCount = (label, count) => label.replace('{count}', count);

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function entryLink(entry) {
  const anchor = element('a', entry.title);
  if (/^\/(?![/\\])[^\\]*$/.test(entry.url)) anchor.href = entry.url;
  return anchor;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = element('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function preferences() {
  const { searchParams } = new URL(location.href);
  return {
    mode: searchParams.get('mode') === 'dle' ? 'dle' : 'chain',
    pool: searchParams.get('pool') === 'people' ? 'people' : 'songs',
    practice: searchParams.get('practice') === '1',
  };
}

function attachPicker(panel, copy, onPick) {
  const input = panel.querySelector('[data-search]');
  const list = panel.querySelector('[data-options]');
  const status = panel.querySelector('[data-option-count]');
  const limit = 24;
  let items = [];
  let results = [];
  let selected = -1;
  let composing = false;
  let emptyMessage = copy.noMatches;

  function selectOption(index, scroll = false) {
    list.children[selected]?.setAttribute('aria-selected', 'false');
    selected = index;
    if (selected < 0) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    const option = list.children[selected];
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    if (scroll) option.scrollIntoView({ block: 'nearest' });
  }

  function update() {
    selectOption(-1);
    const matches = searchChallenge(items, input.value, limit + 1);
    results = matches.slice(0, limit);
    list.replaceChildren(...results.map((entry, index) => {
      const option = element('li');
      option.id = `${list.id}-${index}`;
      option.dataset.option = String(index);
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.append(element('span', entry.title));
      const detail = entry.performers?.join(' / ') || [copy.types[entry.type], entry.context].filter(Boolean).join(' · ');
      if (detail) option.append(element('small', detail));
      return option;
    }));
    list.hidden = !results.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    status.textContent = results.length
      ? fillCount(copy.optionCount, results.length) + (matches.length > limit ? ` ${copy.searchMore}` : '')
      : (items.length ? copy.noMatches : emptyMessage);
  }

  function close() {
    selectOption(-1);
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  }

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; update(); });
  input.addEventListener('input', () => { if (!composing) update(); });
  input.addEventListener('focus', () => { if (list.hidden) update(); });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || composing || event.keyCode === 229) return;
    if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); close(); }
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      if (list.hidden) update();
      if (!results.length) return;
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? (selected + 1) % results.length
        : (selected <= 0 ? results.length - 1 : selected - 1);
      selectOption(next, true);
    }
    if (event.key === 'Enter' && !list.hidden && results.length) {
      event.preventDefault();
      onPick(results[Math.max(0, selected)].id);
    }
  });
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[data-option]');
    if (option) onPick(results[Number(option.dataset.option)].id);
  });
  return {
    reset(entries, message) {
      input.value = '';
      items = entries;
      emptyMessage = message;
      update();
    },
    focus: () => input.focus({ preventScroll: true }),
  };
}

function mount(root) {
  const $ = (selector) => root.querySelector(selector);
  const copy = JSON.parse(root.dataset.copy);
  const locale = root.dataset.locale;
  const tabs = [...root.querySelectorAll('[data-mode]')];
  const panels = Object.fromEntries(gameModes.map((mode) => [mode, $(`[data-panel="${mode}"]`)]));
  const pickers = Object.fromEntries(gameModes.map((mode) => [mode, attachPicker(panels[mode], copy, move)]));
  const canvas = $('[data-canvas]');
  const { state: initialState, issue } = loadChallengeState(storage);
  let state = initialState;
  let date = jstDate();
  let view = preferences();
  let index;
  let nodesById;
  let pools;
  let challenge;
  let round;
  let seed;
  let shareText = '';
  let reportArtwork;
  let loaded = false;

  const game = () => view.mode === 'chain' ? 'chain' : view.pool;
  const panel = () => panels[view.mode];
  const result = () => roundResult(game(), round.moves, round.key);

  function showStorage(status) {
    const notice = $('[data-storage]');
    notice.hidden = !status;
    notice.textContent = status === 'corrupt' ? copy.storageCorrupt : status ? copy.storageUnavailable : '';
  }

  function persist() {
    showStorage(saveChallengeState(storage, state) ? null : 'unavailable');
  }

  function commit() {
    const saved = saveChallengeRound(storage, state, {
      date, game: game(), practice: view.practice, round: view.practice ? { ...round, seed } : round,
    });
    state = saved.state;
    showStorage(saved.saved ? null : 'unavailable');
  }

  function updateUrl(method) {
    const url = new URL(location.href);
    url.searchParams.set('mode', view.mode);
    if (view.mode === 'dle' && view.pool === 'people') url.searchParams.set('pool', 'people');
    else url.searchParams.delete('pool');
    if (view.practice) url.searchParams.set('practice', '1');
    else url.searchParams.delete('practice');
    if (location.href !== url.href) history[method](history.state, '', url);
    for (const anchor of document.querySelectorAll('.site-nav__language-switcher a[hreflang]')) {
      const target = new URL(anchor.href);
      if (!target.pathname.endsWith('/labs/daily/')) continue;
      target.search = url.search;
      anchor.href = target.href;
    }
  }

  function openRound(newPractice = false) {
    const active = game();
    const saved = view.practice ? state.practice[active] : state.days[date]?.[active];
    seed = view.practice ? saved?.seed : undefined;
    if (view.practice && (seed === undefined || newPractice)) {
      for (let attempt = 0; attempt < 8; attempt++) {
        seed = crypto.getRandomValues(new Uint32Array(1))[0];
        if (!newPractice || selectChallenge(index, active, date, seed)?.key !== saved?.key) break;
      }
    }
    challenge = selectChallenge(index, active, date, seed);
    if (!challenge) throw new Error('Missing observation puzzle');
    round = restoreRound(active, newPractice ? undefined : saved, challenge, index);
    if (view.practice && (newPractice || !saved)) commit();
    render();
  }

  function pathList(entries, target = element('ol', undefined, 'daily-path')) {
    target.replaceChildren(...entries.map((entry, position) => {
      const item = element('li');
      if (position) {
        const arrow = element('span', '→');
        arrow.setAttribute('aria-hidden', 'true');
        item.append(arrow);
      }
      item.append(entryLink(entry));
      return item;
    }));
    return target;
  }

  function renderChain(done) {
    const { nodes, adjacency } = index.graph;
    const entries = [nodes[challenge.start], ...round.moves.map((id) => nodesById.get(id).entry)];
    $('[data-start]').replaceChildren(entryLink(entries[0]));
    $('[data-end]').replaceChildren(entryLink(nodes[challenge.end]));
    $('[data-path-label]').textContent = `${copy.path} · ${round.moves.length} ${copy.step}`;
    pathList(entries, $('[data-path]'));
    $('[data-undo]').disabled = done || !round.moves.length;
    $('[data-hint]').disabled = done || round.hint;
    const tip = $('[data-hint-text]');
    tip.hidden = !round.hint;
    if (round.hint) {
      const hintNode = nodes[challenge.path[1]];
      tip.textContent = copy.hintText.replace('{type}', copy.types[hintNode.type]);
    }
    if (!done) {
      const visited = new Set(entries.map(({ id }) => id));
      const current = nodesById.get(entries.at(-1).id).position;
      const neighbors = adjacency[current].map((position) => nodes[position]).filter(({ id }) => !visited.has(id));
      pickers.chain.reset(neighbors, copy.noNeighbors);
    } else {
      const reveal = panel().querySelector('[data-reveal]');
      reveal.replaceChildren(
        element('h3', `${copy.reference} · ${challenge.path.length - 1} ${copy.step}`),
        pathList(challenge.path.map((position) => nodes[position])),
      );
    }
    return [];
  }

  function guessField(entry, key) {
    switch (key) {
      case 'type': return copy.types[entry.type];
      case 'roles': return entry.roles.map((role) => copy.roles[role]).join(' / ');
      case 'live': return entry.inLive ? copy.yes : copy.no;
      case 'album': return entry.inAlbum ? copy.yes : copy.no;
      default: return Array.isArray(entry[key]) ? entry[key].join(' / ') : entry[key];
    }
  }

  function guessRow(entry, feedback, attempt) {
    const row = element('li');
    row.append(element('h3', `${copy.guess} ${attempt} · ${entry.title}`));
    const grid = element('dl', undefined, 'daily-feedback');
    for (const [key, cell] of Object.entries(feedback)) {
      const box = element('div');
      box.append(element('dt', copy.fields[key === 'year' && game() === 'people' ? 'debut' : key]));
      const value = element('dd');
      const label = copy.legend[cell.direction || cell.state] + (cell.close ? ` · ${copy.legend.close}` : '');
      const indicator = element('span', undefined, 'daily-indicator');
      indicator.dataset.state = cell.state;
      const icon = element('span', symbols[cell.direction || cell.state]);
      icon.setAttribute('aria-hidden', 'true');
      indicator.append(icon, ' ', label);
      value.append(element('span', guessField(entry, key) || '—'), indicator);
      box.append(value);
      grid.append(box);
    }
    row.append(grid);
    return row;
  }

  function renderDle(done) {
    $('[data-pool]').value = view.pool;
    $('[data-panel="dle"] [data-label]').textContent = view.pool === 'songs' ? copy.guessSong : copy.guessPerson;
    const remaining = $('[data-remaining]');
    remaining.hidden = done;
    remaining.textContent = fillCount(copy.remaining, GUESS_LIMIT - round.moves.length);
    const guessed = round.moves.map((id) => pools[view.pool].get(id));
    const feedback = guessed.map((entry) => compareGuess(entry, challenge.target, game()));
    $('[data-history]').hidden = !guessed.length;
    $('[data-guesses]').replaceChildren(...guessed.map((entry, i) => guessRow(entry, feedback[i], i + 1)));
    if (!done) {
      const used = new Set(round.moves);
      pickers.dle.reset(index[view.pool].filter(({ id }) => !used.has(id)), copy.noMatches);
    } else {
      const answer = challenge.target;
      const card = element('div', undefined, 'daily-answer');
      card.append(element('h3', copy.answer), entryLink(answer));
      const detail = [answer.romanized !== answer.title && answer.romanized,
        answer.performers?.join(' / ') || copy.types[answer.type], answer.year].filter(Boolean).join(' · ');
      if (detail) card.append(element('p', detail));
      panel().querySelector('[data-reveal]').replaceChildren(card);
    }
    return feedback;
  }

  function renderReport(status, feedback) {
    const container = $('[data-report]');
    const shareStatus = $('[data-share-status]');
    container.hidden = status === 'playing';
    shareStatus.textContent = '';
    $('[data-share-text]').hidden = true;
    reportArtwork = undefined;
    if (container.hidden) return;
    const active = game();
    const report = challengeReport({
      game: active, date, practice: view.practice, moves: round.moves.length,
      won: status === 'won', shortest: challenge.path?.length - 1, feedback,
    });
    const labels = { ...copy, mode: active === 'chain' ? copy.chain : `${copy.dle} · ${copy[active]}`,
      measure: active === 'chain' ? copy.step : copy.attempts };
    const url = new URL(`/${locale}/labs/daily/`, root.dataset.shareOrigin);
    url.searchParams.set('mode', view.mode);
    if (active === 'people') url.searchParams.set('pool', 'people');
    if (view.practice) url.searchParams.set('practice', '1');
    shareText = formatChallengeShare(report, labels, url.href);
    try {
      drawChallengeReport(canvas, report, labels, url.href, locale);
      reportArtwork = [report, labels, url.href, locale];
      canvas.hidden = false;
      canvas.setAttribute('aria-label', shareText);
      $('[data-download]').disabled = false;
    } catch {
      canvas.hidden = true;
      $('[data-download]').disabled = true;
      shareStatus.textContent = copy.pngError;
    }
  }

  function render() {
    const active = game();
    const status = result();
    const done = status !== 'playing';
    for (const tab of tabs) {
      const selected = tab.dataset.mode === view.mode;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panels[tab.dataset.mode].hidden = !selected;
    }
    $('[data-round-label]').textContent = view.practice ? copy.practice : `${copy.daily} · #${date}`;
    $('[data-clock]').hidden = view.practice;
    $('[data-practice]').setAttribute('aria-pressed', String(view.practice));
    $('[data-new-practice]').hidden = !view.practice;
    const selectedPanel = panel();
    selectedPanel.querySelector('[data-picker]').hidden = done;
    selectedPanel.querySelector('[data-result]').hidden = !done;
    selectedPanel.querySelector('[data-outcome]').textContent = done
      ? active === 'chain' ? copy.chainWon : status === 'won' ? copy.dleWon : copy.dleLost : '';
    const feedback = active === 'chain' ? renderChain(done) : renderDle(done);
    $('#daily-stats-title').textContent = `${copy.stats} · ${copy[active]}`;
    const stats = challengeStats(state, active, date);
    for (const [key, value] of Object.entries(stats)) $(`[data-stat="${key}"]`).textContent = value;
    renderReport(status, feedback);
  }

  function refreshDate() {
    const today = jstDate();
    if (today === date) return false;
    date = today;
    if (loaded) openRound();
    return true;
  }

  function move(id) {
    if ((!view.practice && refreshDate()) || result() !== 'playing') return;
    const active = game();
    if (active === 'chain') {
      const current = round.moves.length ? nodesById.get(round.moves.at(-1)).position : challenge.start;
      const next = nodesById.get(id)?.position;
      if (next === challenge.start || !index.graph.adjacency[current].includes(next)) return;
    } else if (!pools[active].has(id)) return;
    if (round.moves.includes(id)) return;
    round = { ...round, moves: [...round.moves, id] };
    commit();
    render();
    if (result() === 'playing') pickers[view.mode].focus();
    else panel().querySelector('[data-outcome]').focus();
  }

  function changeView(patch) {
    view = { ...view, ...patch };
    date = jstDate();
    updateUrl('pushState');
    openRound();
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      if (tab.dataset.mode !== view.mode) changeView({ mode: tab.dataset.mode });
    });
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs.find((item) => item !== tab);
      next.focus();
      next.click();
    });
  }
  $('[data-practice]').addEventListener('click', () => changeView({ practice: !view.practice }));
  $('[data-new-practice]').addEventListener('click', () => openRound(true));
  $('[data-pool]').addEventListener('change', (event) => changeView({ pool: event.target.value }));
  $('[data-undo]').addEventListener('click', () => {
    if ((!view.practice && refreshDate()) || !round.moves.length) return;
    round = { ...round, moves: round.moves.slice(0, -1) };
    commit();
    render();
    pickers.chain.focus();
  });
  $('[data-hint]').addEventListener('click', () => {
    if ((!view.practice && refreshDate()) || round.hint) return;
    round = { ...round, hint: true };
    commit();
    render();
    pickers.chain.focus();
  });
  window.addEventListener('popstate', () => {
    view = preferences();
    updateUrl('replaceState');
    if (loaded) openRound();
  });
  window.addEventListener('storage', (event) => {
    if (!loaded || event.key !== STORAGE_KEY || event.storageArea !== storage()) return;
    const incoming = parseChallengeState(event.newValue);
    if (!incoming) return;
    state = syncChallengeStates(incoming, state);
    openRound();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDate(); });
  setInterval(() => { if (!document.hidden) refreshDate(); }, 15000);

  $('[data-export]').addEventListener('click', () => download(
    new Blob([JSON.stringify(state)], { type: 'application/json' }),
    `observation-progress-${date}.json`,
  ));
  const fileInput = $('[data-file]');
  $('[data-import]').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    const status = $('[data-backup-status]');
    try {
      const backup = file.size <= BACKUP_LIMIT && parseChallengeState(await file.text());
      if (!backup) throw new Error('Invalid backup');
      const today = backup.days[date];
      if (today) {
        for (const [active, saved] of Object.entries(today)) {
          const puzzle = selectChallenge(index, active, date);
          const restored = restoreRound(active, saved, puzzle, index);
          if (restored.moves.length !== saved.moves.length || restored.key !== saved.key) delete today[active];
        }
      }
      state = mergeChallengeStates(syncChallengeStates(loadChallengeState(storage).state, state), backup);
      persist();
      openRound();
      status.textContent = copy.imported;
    } catch {
      status.textContent = copy.invalid;
    }
  });
  $('[data-copy-report]').addEventListener('click', async () => {
    const text = shareText;
    try {
      await navigator.clipboard.writeText(text);
      if (text === shareText) $('[data-share-status]').textContent = copy.copied;
    } catch {
      if (text !== shareText) return;
      $('[data-share-status]').textContent = copy.copyError;
      const manual = $('[data-share-text]');
      manual.value = text;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });
  $('[data-download]').addEventListener('click', async () => {
    if (!reportArtwork) return;
    const filename = `observation-${view.practice ? 'practice' : date}-${game()}.png`;
    try {
      const artwork = document.createElement('canvas');
      artwork.width = canvas.width;
      artwork.height = canvas.height;
      await drawChallengeReportForExport(artwork, ...reportArtwork);
      const blob = await new Promise((resolve) => artwork.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Empty PNG');
      download(blob, filename);
    } catch {
      $('[data-share-status]').textContent = copy.pngError;
    }
  });

  async function load() {
    $('[data-error]').hidden = true;
    $('[data-loading]').hidden = false;
    try {
      const response = await fetch(root.dataset.index, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      index = await response.json();
      if (index.version !== CHALLENGE_VERSION) throw new Error('Unsupported index version');
      nodesById = new Map(index.graph.nodes.map((entry, position) => [entry.id, { entry, position }]));
      pools = Object.fromEntries(['songs', 'people'].map((key) => [key, new Map(index[key].map((entry) => [entry.id, entry]))]));
      date = jstDate();
      updateUrl('replaceState');
      showStorage(issue);
      openRound();
      loaded = true;
      $('[data-ready]').hidden = false;
    } catch {
      $('[data-error]').hidden = false;
    } finally {
      $('[data-loading]').hidden = true;
    }
  }
  $('[data-retry]').addEventListener('click', async () => {
    await load();
    if (loaded) tabs.find((tab) => tab.dataset.mode === view.mode).focus();
    else $('[data-retry]').focus();
  });
  load();
}

const root = document.querySelector('[data-daily]');
if (root) mount(root);
