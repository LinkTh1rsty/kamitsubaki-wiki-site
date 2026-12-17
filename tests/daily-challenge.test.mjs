import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STORAGE_KEY, challengeReport, challengeStats, compareGuess, dailySeed, emptyChallengeState,
  formatChallengeShare, jstDate, loadChallengeState, mergeChallengeStates, parseChallengeState,
  restoreRound, roundResult, saveChallengeRound, saveChallengeState, searchChallenge, selectChallenge, shortestPath, shortestPaths,
  syncChallengeStates,
} from '../src/lib/dailyChallenge.mjs';
import { buildChallengeIndex, CHALLENGE_INDEX_MAX_BYTES, serializeChallengeIndex } from '../src/lib/dailyChallengeCatalog.mjs';
import { dailyChallengeCopy } from '../src/lib/dailyChallengeCopy.mjs';
import { entityLocales, getEntityRegistry } from '../src/lib/entityRegistry.mjs';

test('the daily observation title and both mode labels use the localized public names', () => {
  for (const [locale, title, chain, dle] of [
    ['zh', '定点观测课题', '六度共鸣连线', '档案频段推演'],
    ['ja', '定点観測課題', '六次の共鳴経路', '記録プロファイル推理'],
    ['en', 'Daily Observation', 'Six-Degree Resonance', 'Archive Deduction'],
  ]) {
    const copy = dailyChallengeCopy(locale);
    assert.deepEqual([copy.title, copy.chain, copy.dle], [title, chain, dle]);
  }
});

test('JST midnight and deterministic seed are independent of the host timezone', () => {
  const before = new Date('2026-12-07T14:59:59.999Z');
  const midnight = new Date('2026-12-07T15:00:00.000Z');
  assert.equal(jstDate(before), '2026-12-07');
  assert.equal(jstDate(midnight), '2026-12-08');
  assert.equal(dailySeed(jstDate(midnight), 'chain'), dailySeed('2026-12-08', 'chain'));
  assert.notEqual(dailySeed(jstDate(before), 'chain'), dailySeed(jstDate(midnight), 'chain'));
  assert.notEqual(dailySeed(jstDate(midnight), 'chain'), dailySeed(jstDate(midnight), 'songs'));
});

const graph = {
  nodes: ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'isolated'].map((id) => ({ id })),
  adjacency: [[1], [0, 2, 4], [1, 3], [2, 4], [1, 3], []],
  pairs: [[0, 2, 2], [0, 3, 3]],
};

test('BFS finds the shortest route and rejects unreachable pairs', () => {
  assert.deepEqual(shortestPath(graph.adjacency, 0, 3), [0, 1, 2, 3]);
  assert.deepEqual(shortestPath(graph.adjacency, 0, 0), [0]);
  assert.equal(shortestPath(graph.adjacency, 0, 5), null);
  assert.equal(shortestPath(graph.adjacency, 0, 9), null);
  const date = '2026-12-08';
  const daily = selectChallenge({ graph }, 'chain', date);
  assert.deepEqual(daily, selectChallenge({ graph }, 'chain', date));
  assert.equal(daily.path.length - 1, 3);
  for (let seed = 0; seed < 40; seed++) {
    assert.ok([2, 3].includes(selectChallenge({ graph }, 'chain', date, seed).path.length - 1));
  }
});

test('real catalog publishes the same valid puzzle pools and graph in five locales within budget', async () => {
  const registry = await getEntityRegistry();
  const chinese = buildChallengeIndex(registry, 'zh');
  const { graph } = chinese;
  assert.equal(shortestPaths(graph.adjacency, 0).distances.size, graph.nodes.length);
  for (const [start, pairs] of Map.groupBy(graph.pairs, ([start]) => start)) {
    const { distances } = shortestPaths(graph.adjacency, start);
    for (const [, end, steps] of pairs) {
      assert.ok(steps >= 2 && steps <= 5);
      assert.equal(distances.get(end), steps);
      for (const endpoint of [start, end]) {
        assert.notEqual(registry.resolveEntity(graph.nodes[endpoint].id).data.contentStatus, 'stub');
      }
    }
  }
  for (const [source, targets] of graph.adjacency.entries()) {
    const sourceId = graph.nodes[source].id;
    for (const target of targets) {
      assert.ok(graph.adjacency[target].includes(source));
      assert.ok(registry.getRelations(sourceId).some((edge) => edge.target === graph.nodes[target].id));
    }
  }
  for (const locale of entityLocales) {
    const index = locale === 'zh' ? chinese : buildChallengeIndex(registry, locale);
    assert.ok(Buffer.byteLength(serializeChallengeIndex(index)) <= CHALLENGE_INDEX_MAX_BYTES);
    assert.deepEqual(index.graph.pairs, graph.pairs);
    assert.deepEqual(index.graph.adjacency, graph.adjacency);
    assert.deepEqual(index.graph.nodes.map(({ id }) => id), graph.nodes.map(({ id }) => id));
    for (const game of ['songs', 'people']) {
      assert.deepEqual(index[game].map(({ id }) => id), chinese[game].map(({ id }) => id));
      assert.ok(index[game].every((record) => record.url.startsWith(`/${locale}/`)));
    }
    const date = '2026-12-08';
    const challenge = selectChallenge(index, 'chain', date);
    assert.equal(challenge.key, selectChallenge(chinese, 'chain', date).key);
    assert.ok([3, 4].includes(challenge.path.length - 1));
    assert.deepEqual(Object.keys(dailyChallengeCopy(locale)), Object.keys(dailyChallengeCopy('en')));
  }
});

const answer = {
  id: 'answer', title: 'Hidden answer title', performerIds: ['kaf', 'rime'], year: 2022,
  creatorKeys: ['iyowa', 'name:guest'], inLive: true, inAlbum: false,
};

test('song clues combine set overlap, year directions and boolean matches', () => {
  const exact = compareGuess({ ...answer, performerIds: ['rime', 'kaf', 'kaf'] }, answer);
  assert.ok(Object.values(exact).every((cell) => cell.state === 'match'));
  const partial = compareGuess({ performerIds: ['rime'], year: 2021, creatorKeys: ['name:guest'], inLive: false, inAlbum: false }, answer);
  assert.deepEqual(partial, {
    performers: { state: 'partial' }, year: { state: 'partial', direction: 'up', close: true },
    creators: { state: 'partial' }, live: { state: 'miss' }, album: { state: 'match' },
  });
  const late = compareGuess({ ...answer, performerIds: ['ciel'], year: 2025, creatorKeys: ['someone'] }, answer);
  assert.deepEqual(late.year, { state: 'partial', direction: 'down', close: false });
  assert.equal(late.performers.state, 'miss');
  assert.equal(late.creators.state, 'miss');
  assert.equal(roundResult('songs', ['answer'], 'answer'), 'won');
  assert.equal(roundResult('songs', ['one', 'two', 'three', 'four', 'five', 'six'], 'answer'), 'lost');
});

test('people clues support missing years and overlapping affiliations', () => {
  const guess = { type: 'person', year: null, roles: ['vocalist'], affiliationIds: ['unit', 'studio'] };
  assert.deepEqual(compareGuess(guess, { ...guess, type: 'unit', year: 2020, affiliationIds: ['unit'] }, 'people'), {
    type: { state: 'miss' }, roles: { state: 'match' }, year: { state: 'unknown' }, affiliations: { state: 'partial' },
  });
});

test('picker finds folded kana, traditional characters and spaced romanized queries', () => {
  const items = [
    { id: 'kana', search: 'かふ' }, { id: 'chinese', search: '观测者' }, { id: 'latin', search: 'virtual artist' },
  ];
  assert.equal(searchChallenge(items, 'カフ')[0].id, 'kana');
  assert.equal(searchChallenge(items, '觀測者')[0].id, 'chinese');
  assert.equal(searchChallenge(items, 'ｖｉｒｔ art')[0].id, 'latin');
  assert.equal(searchChallenge(items, 'vrt')[0].id, 'latin');
});

test('share reports carry only scores, dates and grid cells', () => {
  const copy = dailyChallengeCopy('en');
  const format = (report) => formatChallengeShare(report,
    { ...copy, mode: copy[report.game === 'chain' ? 'chain' : 'dle'], measure: copy.attempts },
    'https://kamitsubaki.wiki/en/labs/daily/');
  const date = '2026-12-08';
  const song = format(challengeReport({ game: 'songs', date, moves: 1, won: true, feedback: [compareGuess(answer, answer)], answer }));
  assert.match(song, /#2026-12-08[\s\S]+1\/6[\s\S]+🟩🟩🟩🟩🟩/);
  assert.ok(!song.includes(answer.title) && !song.includes(answer.id));
  const chain = format(challengeReport({ game: 'chain', date, moves: 3, shortest: 3, won: true, answer }));
  assert.match(chain, /3\/3[\s\S]+🟦🟦🟩/);
  assert.ok(!chain.includes(answer.title));
  const practice = format(challengeReport({ game: 'songs', date, practice: true, moves: 6, won: false,
    feedback: Array(6).fill(compareGuess({ ...answer, year: 2021 }, answer)) }));
  assert.match(practice, /#2026-12-08 · Practice[\s\S]+6\/6 guesses · Round complete/);
});

test('state round-trips and degrades gracefully under corruption or disabled storage', () => {
  const values = new Map();
  const storage = () => ({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  const disabled = () => { throw new Error('Storage denied'); };
  const state = emptyChallengeState();
  state.days['2026-12-08'] = { songs: { key: 'answer', hint: false, moves: ['wrong'] } };
  assert.equal(saveChallengeState(storage, state), true);
  assert.deepEqual(loadChallengeState(storage), { state, issue: null });
  values.set(STORAGE_KEY, '{');
  assert.deepEqual(loadChallengeState(storage), { state: emptyChallengeState(), issue: 'corrupt' });
  assert.deepEqual(loadChallengeState(disabled), { state: emptyChallengeState(), issue: 'unavailable' });
  assert.equal(saveChallengeState(disabled, state), false);
  assert.equal(saveChallengeState(() => ({ setItem() { throw new Error('Quota'); } }), state), false);
  assert.equal(parseChallengeState('{"version":9,"days":{},"practice":{}}'), null);
  state.days['2026-02-30'] = { ...state.days['2026-12-08'] };
  state.days['2026-12-07'] = { songs: { key: 'answer', moves: ['answer', 'wrong'] } };
  assert.deepEqual(Object.keys(parseChallengeState(JSON.stringify(state)).days), ['2026-12-08']);
});

test('restoration rejects impossible moves and backups preserve wins and streaks', () => {
  const chain = { key: 'alpha/delta', start: 0, end: 3, path: [0, 1, 2, 3] };
  assert.deepEqual(restoreRound('chain', { key: chain.key, moves: ['bravo'], hint: true }, chain, { graph }),
    { key: chain.key, moves: ['bravo'], hint: true });
  assert.deepEqual(restoreRound('chain', { key: chain.key, moves: ['delta'], hint: true }, chain, { graph }),
    { key: chain.key, moves: [], hint: false });
  const win = { key: 'answer', moves: ['answer'] };
  const pending = { key: 'answer', moves: ['wrong'] };
  const current = { ...emptyChallengeState(), days: { '2026-12-07': { songs: win }, '2026-12-08': { songs: pending } } };
  const incoming = { ...emptyChallengeState(), days: { '2026-12-07': { songs: pending }, '2026-12-08': { songs: win } } };
  const merged = mergeChallengeStates(current, incoming);
  assert.deepEqual(challengeStats(merged, 'songs', '2026-12-08'), { days: 2, current: 2, best: 2 });
  assert.deepEqual(challengeStats(merged, 'songs', '2026-12-09'), { days: 2, current: 2, best: 2 });
  assert.deepEqual(challengeStats(merged, 'songs', '2026-12-10'), { days: 2, current: 0, best: 2 });
});
test('saving from a stale Daily tab keeps another tab’s progress and allows undo', () => {
  let raw = null;
  const storage = () => ({ getItem: () => raw, setItem: (_, value) => { raw = value; } });
  const first = emptyChallengeState();
  const second = emptyChallengeState();
  const date = '2026-12-08';
  const chain = { key: 'start/finish', moves: ['mid'], hint: false };
  const songs = { key: 'answer', moves: ['guess'], hint: false };
  const save = (state, game, round) => saveChallengeRound(storage, state, { date, game, round });
  assert.equal(save(first, 'chain', chain).saved, true);
  const combined = save(second, 'songs', songs).state;
  assert.deepEqual(loadChallengeState(storage).state.days[date], { chain, songs });
  const undone = { ...chain, moves: [], hint: true };
  save(combined, 'chain', undone);
  const incoming = loadChallengeState(storage).state;
  assert.deepEqual(incoming.days[date], { chain: undone, songs });
  assert.deepEqual(syncChallengeStates(incoming, combined).days[date], { chain: undone, songs });
  const hinted = { ...chain, hint: true };
  const onlyHint = { ...combined, days: { [date]: { chain: hinted } } };
  assert.deepEqual(syncChallengeStates(onlyHint, combined).days[date], { chain: hinted, songs });
  assert.deepEqual(save(combined, 'songs', songs).state.days[date], { chain: undone, songs });
});
