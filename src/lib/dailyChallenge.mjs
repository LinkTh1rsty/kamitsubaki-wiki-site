import { foldCjkSearchText } from './cjkSearch.mjs';

export const CHALLENGE_VERSION = 1;
export const STORAGE_KEY = 'wiki.daily-observation.v1';
export const BACKUP_LIMIT = 4 * 1024 * 1024;
export const GUESS_LIMIT = 6;
export const games = ['chain', 'songs', 'people'];
const DAY = 86400000;
const JST_OFFSET = 9 * 3600000;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isId = (value) => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export function jstDate(instant = Date.now()) {
  return new Date(Number(instant) + JST_OFFSET).toISOString().slice(0, 10);
}

function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function dailySeed(date, game) {
  let hash = 2166136261;
  for (const char of `observation-v1/${date}/${game}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

function randomFromSeed(seed) {
  let bits = (seed + 0x6d2b79f5) | 0;
  bits = Math.imul(bits ^ (bits >>> 15), bits | 1);
  bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
  return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
}

export function shortestPaths(adjacency, start, maxSteps = Infinity, end = -1) {
  const parents = new Map([[start, -1]]);
  const distances = new Map([[start, 0]]);
  const queue = [start];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    if (current === end) break;
    const distance = distances.get(current);
    if (distance >= maxSteps) continue;
    for (const target of adjacency[current] || []) {
      if (parents.has(target)) continue;
      parents.set(target, current);
      distances.set(target, distance + 1);
      queue.push(target);
    }
  }
  return { parents, distances };
}

export function shortestPath(adjacency, start, end) {
  if (!adjacency[start] || !adjacency[end]) return null;
  const { parents } = shortestPaths(adjacency, start, Infinity, end);
  if (!parents.has(end)) return null;
  const path = [];
  for (let node = end; node !== -1; node = parents.get(node)) path.push(node);
  return path.reverse();
}

export function selectChallenge(index, game, date, practiceSeed) {
  const daily = practiceSeed === undefined;
  const seed = daily ? dailySeed(date, game) : practiceSeed;
  const random = randomFromSeed(seed);
  if (game === 'chain') {
    const pairs = daily ? index.graph.pairs.filter(([, , steps]) => steps === 3 || steps === 4) : index.graph.pairs;
    const pair = pairs[Math.floor(random * pairs.length)];
    if (!pair) return null;
    const [start, end] = seed & 1 ? [pair[1], pair[0]] : pair;
    const path = shortestPath(index.graph.adjacency, start, end);
    if (!path || path.length - 1 !== pair[2]) return null;
    return { key: [index.graph.nodes[start].id, index.graph.nodes[end].id].join('/'), start, end, path };
  }
  const pool = index[game];
  const target = pool?.[Math.floor(random * pool.length)];
  return target ? { key: target.id, target } : null;
}

export function searchChallenge(items, query, limit = 20) {
  const folded = foldCjkSearchText(query);
  if (!folded) return items.slice(0, limit);
  const terms = folded.split(' ');
  const exact = [];
  const matches = [];
  const approximate = [];
  for (const item of items) {
    if (item.search === folded || foldCjkSearchText(item.title) === folded || foldCjkSearchText(item.romanized) === folded) exact.push(item);
    else if (terms.every((term) => item.search.includes(term))) matches.push(item);
    else if (terms.every((term) => term.length > 1 && isSubsequence(term, item.search))) approximate.push(item);
  }
  return exact.concat(matches, approximate).slice(0, limit);
}

function isSubsequence(term, search) {
  let position = 0;
  for (const character of term) {
    position = search.indexOf(character, position);
    if (position === -1) return false;
    position++;
  }
  return true;
}

function compareSets(guess, answer) {
  const left = new Set(guess.filter(Boolean));
  const right = new Set(answer.filter(Boolean));
  if (!left.size || !right.size) return { state: 'unknown' };
  const common = [...left].filter((value) => right.has(value)).length;
  return { state: common === left.size && common === right.size ? 'match' : common ? 'partial' : 'miss' };
}

function compareYears(guess, answer) {
  if (!Number.isInteger(guess) || !Number.isInteger(answer)) return { state: 'unknown' };
  if (guess === answer) return { state: 'match' };
  return { state: 'partial', direction: guess < answer ? 'up' : 'down', close: Math.abs(guess - answer) <= 1 };
}

const equal = (left, right) => ({ state: left === right ? 'match' : 'miss' });

export function compareGuess(guess, answer, game = 'songs') {
  if (game === 'people') {
    return {
      type: equal(guess.type, answer.type),
      roles: compareSets(guess.roles, answer.roles),
      year: compareYears(guess.year, answer.year),
      affiliations: compareSets(guess.affiliationIds, answer.affiliationIds),
    };
  }
  return {
    performers: compareSets(guess.performerIds, answer.performerIds),
    year: compareYears(guess.year, answer.year),
    creators: compareSets(guess.creatorKeys, answer.creatorKeys),
    live: equal(guess.inLive, answer.inLive),
    album: equal(guess.inAlbum, answer.inAlbum),
  };
}

export function roundResult(game, moves, key) {
  if (game === 'chain') return moves.at(-1) === key.split('/')[1] ? 'won' : 'playing';
  if (moves.at(-1) === key) return 'won';
  return moves.length === GUESS_LIMIT ? 'lost' : 'playing';
}

export function restoreRound(game, saved, challenge, index) {
  const fresh = { key: challenge.key, moves: [], hint: false };
  const validated = readRound(saved, game, false);
  if (validated?.key !== challenge.key) return fresh;
  const { moves } = validated;
  if (game === 'chain') {
    const byId = new Map(index.graph.nodes.map((node, position) => [node.id, position]));
    let current = challenge.start;
    const visited = new Set([current]);
    for (const id of moves) {
      const next = byId.get(id);
      if (current === challenge.end || visited.has(next) || !index.graph.adjacency[current].includes(next)) return fresh;
      visited.add(next);
      current = next;
    }
  } else {
    const ids = new Set(index[game].map(({ id }) => id));
    if (moves.some((id) => !ids.has(id)) || moves.slice(0, -1).includes(challenge.key)) return fresh;
  }
  return { ...fresh, moves: [...moves], hint: validated.hint };
}

export function emptyChallengeState() {
  return { version: CHALLENGE_VERSION, days: {}, practice: {} };
}

function readRound(raw, game, practice) {
  if (!isObject(raw) || typeof raw.key !== 'string' || !Array.isArray(raw.moves)) return null;
  const keys = raw.key.split('/');
  if (keys.length !== (game === 'chain' ? 2 : 1) || keys.some((key) => !isId(key))) return null;
  if (raw.moves.length > (game === 'chain' ? 20000 : GUESS_LIMIT)
    || !raw.moves.every(isId) || new Set(raw.moves).size !== raw.moves.length) return null;
  if (keys.length === 2 && (keys[0] === keys[1] || raw.moves.includes(keys[0]))) return null;
  if (raw.moves.slice(0, -1).includes(keys.at(-1))) return null;
  const seed = raw.seed;
  if (practice && (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)) return null;
  return { key: raw.key, moves: raw.moves, hint: game === 'chain' && raw.hint === true, ...(practice ? { seed } : {}) };
}

export function parseChallengeState(json) {
  if (typeof json !== 'string' || json.length > BACKUP_LIMIT) return null;
  try {
    const raw = JSON.parse(json);
    if (!isObject(raw) || raw.version !== CHALLENGE_VERSION || !isObject(raw.days) || !isObject(raw.practice)) return null;
    const state = emptyChallengeState();
    for (const [date, day] of Object.entries(raw.days)) {
      if (!isDate(date) || !isObject(day)) continue;
      const rounds = {};
      for (const game of games) {
        const round = readRound(day[game], game, false);
        if (round) rounds[game] = round;
      }
      if (Object.keys(rounds).length) state.days[date] = rounds;
    }
    for (const game of games) {
      const round = readRound(raw.practice[game], game, true);
      if (round) state.practice[game] = round;
    }
    return state;
  } catch {
    return null;
  }
}

export function loadChallengeState(getStorage) {
  try {
    const json = getStorage().getItem(STORAGE_KEY);
    const state = json === null ? emptyChallengeState() : parseChallengeState(json);
    return { state: state || emptyChallengeState(), issue: state ? null : 'corrupt' };
  } catch {
    return { state: emptyChallengeState(), issue: 'unavailable' };
  }
}

export function saveChallengeState(getStorage, state) {
  try {
    getStorage().setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function saveChallengeRound(getStorage, snapshot, { date, game, practice, round }) {
  const { state: stored } = loadChallengeState(getStorage);
  const state = syncChallengeStates(stored, snapshot);
  if (practice) state.practice[game] = round;
  else state.days[date] = { ...state.days[date], [game]: round };
  return { state, saved: saveChallengeState(getStorage, state) };
}

// Storage contains the latest round, including intentional undo and hint changes.
// Keep local rounds that are absent from storage, for example after a failed write.
export function syncChallengeStates(stored, local) {
  const days = { ...local.days };
  for (const [date, rounds] of Object.entries(stored.days)) {
    days[date] = { ...days[date], ...rounds };
  }
  return { version: CHALLENGE_VERSION, days, practice: { ...local.practice, ...stored.practice } };
}

export function mergeChallengeStates(current, backup) {
  const days = { ...current.days };
  const scores = { playing: 0, lost: 1, won: 2 };
  for (const [date, day] of Object.entries(backup.days)) {
    const combined = { ...days[date] };
    for (const [game, incoming] of Object.entries(day)) {
      const saved = combined[game];
      if (!saved) { combined[game] = incoming; continue; }
      const rank = (round) => scores[roundResult(game, round.moves, round.key)];
      if (rank(incoming) > rank(saved)
        || (rank(incoming) === rank(saved) && rank(saved) === 0 && incoming.moves.length > saved.moves.length)) {
        combined[game] = incoming;
      }
    }
    days[date] = combined;
  }
  return { version: CHALLENGE_VERSION, days, practice: { ...backup.practice, ...current.practice } };
}

export function challengeStats(state, game, today) {
  const dates = Object.keys(state.days).filter((date) => date <= today && state.days[date][game]).sort();
  let lastWin = -Infinity;
  let streak = 0;
  let best = 0;
  for (const date of dates) {
    const round = state.days[date][game];
    if (roundResult(game, round.moves, round.key) !== 'won') continue;
    const time = Date.parse(date);
    streak = time - lastWin === DAY ? streak + 1 : 1;
    best = Math.max(best, streak);
    lastWin = time;
  }
  const active = state.days[today]?.[game];
  const lostToday = active && roundResult(game, active.moves, active.key) === 'lost';
  return { days: dates.length, current: !lostToday && Date.parse(today) - lastWin <= DAY ? streak : 0, best };
}

const emoji = { match: '🟩', partial: '🟨', miss: '⬜', unknown: '⬜' };

export function challengeReport({ game, date, practice, moves, won, shortest, feedback }) {
  let rows;
  if (game === 'chain') {
    const cells = Array.from({ length: Math.min(moves, 32) }, (_, i) =>
      won && i === Math.min(moves, 32) - 1 ? emoji.match : '🟦');
    rows = Array.from({ length: Math.ceil(cells.length / 8) }, (_, i) => cells.slice(i * 8, i * 8 + 8).join(''));
  } else {
    rows = feedback.map((row) => Object.values(row).map(({ state }) => emoji[state]).join(''));
  }
  return { game, date, practice, rows, won, score: `${moves}/${game === 'chain' ? shortest : GUESS_LIMIT}` };
}

export function challengeReportDate(report, copy) {
  return `#${report.date}${report.practice ? ` · ${copy.practice}` : ''}`;
}

export function challengeReportScore(report, copy) {
  return `${report.score} ${copy.measure}${!report.won ? ` · ${copy.dleLost}` : ''}`;
}

export function formatChallengeShare(report, copy, url) {
  return [
    `${copy.title} · ${challengeReportDate(report, copy)}`,
    `${copy.mode} · ${challengeReportScore(report, copy)}`,
    ...report.rows,
    url,
  ].join('\n');
}
