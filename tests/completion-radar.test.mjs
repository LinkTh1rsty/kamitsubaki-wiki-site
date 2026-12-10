import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildRadarIndex, filterRadarEntries, pickRadarTask, readRadarQuery, writeRadarQuery } from '../src/lib/completionRadar.mjs';
import { completionRadarCopy } from '../src/lib/completionRadarCopy.mjs';
import { entityCompleteness } from '../src/lib/entityCompleteness.mjs';
import { createEntityRegistry } from '../src/lib/entityRegistryCore.mjs';
import { entityEditTarget, sourceRequest } from '../src/lib/editorSource.mjs';

const common = { summary: 'Summary', sources: [{ title: 'Source' }], presentation: { image: '/image.png' } };

function entry(id, data = {}, { filePath = `F:/site/src/content/projects/${id}/zh.md`, fallback = false } = {}) {
  return { data: { id, entityType: 'project', ...common, ...data }, filePath, fallback, url: `/zh/database/projects/${id}/` };
}

test('index summarizes every entry and keeps only actionable tasks with canonical scores', () => {
  const translation = entry('work', { entityType: 'work-track', title: '観測カタカナ', romanizedTitle: 'Kansoku', aliases: ['觀測別稱'],
    credits: [], performers: [{ entity: 'artist' }], lyricsSources: [], releaseDate: '2025-01-01', summary: '', sources: [], presentation: {} }, { fallback: true });
  const stub = entry('reserved', { contentStatus: 'stub' });
  const released = entry('release', { entityType: 'work-release', releaseDate: '2025-01-01', primaryArtist: 'artist' });
  const sourceGap = entry('live', { entityType: 'live-event', sources: [] });
  const ordinaryGap = entry('project', { sources: [] });
  const index = buildRadarIndex([entry('complete'), translation, stub, released, sourceGap, ordinaryGap]);

  assert.equal(index.version, 1);
  assert.equal(index.summary.total, 6);
  assert.deepEqual(index.summary.tiers, { complete: 2, good: 3, brief: 0, stub: 1 });
  assert.equal(index.summary.issues['missing-sources'], 3);
  for (const issue of ['stub', 'missing-translation', 'missing-summary', 'missing-credits', 'missing-lyrics-sources', 'missing-image', 'missing-tracks']) {
    assert.equal(index.summary.issues[issue], 1, issue);
  }
  assert.equal(index.summary.issues['missing-release-date'], 0);
  assert.deepEqual(index.entries.map(task => task.id), ['work', 'reserved', 'release', 'live', 'project']);
  const [work, reserved, release, live, project] = index.entries;
  assert.deepEqual(Object.keys(work), ['id', 'title', 'romanized', 'entityType', 'url', 'editTarget', 'status', 'score', 'tier', 'missing', 'impact', 'search']);
  assert.equal(work.score, entityCompleteness(translation.data).score);
  assert.equal(work.tier, entityCompleteness(translation.data).tier);
  assert.match(work.search, /观测かたかな.*kansoku.*观测别称/);
  assert.deepEqual(reserved.missing, ['stub']);
  assert.equal(reserved.score, 100);
  assert.equal(reserved.status, 'stub');
  assert.deepEqual(release.missing, ['missing-tracks']);
  assert.ok(live.impact > project.impact);
});

test('editor paths match the authored source on Windows, including Traditional Chinese and fallback entries', () => {
  for (const locale of ['zh-tw', 'zh-hk']) {
    const filePath = `F:\\wiki\\src\\content\\projects\\first\\${locale}.md`;
    const target = entityEditTarget(filePath);
    assert.equal(target, 'src/content/projects/first/zh.md');
    assert.equal(buildRadarIndex([entry('first', { sources: [] }, { filePath })]).entries[0].editTarget, target);
    assert.match(sourceRequest(target), /^\/zh\/editor-source\//);
  }
  assert.equal(entityEditTarget('src/content/songs/a/ja.md'), 'src/content/songs/a/ja.md');
  assert.equal(entityEditTarget('/checkout/src/content/songs/a/en.md'), 'src/content/songs/a/en.md');
  assert.equal(entityEditTarget('/checkout/src/content/songs/../zh.md'), '');
  const source = entry('first', { locale: 'zh', title: '观测', schemaVersion: 2 });
  const registry = createEntityRegistry([source]);
  for (const locale of ['zh-tw', 'zh-hk']) assert.equal(buildRadarIndex(registry.list(locale)).entries.length, 0);
  const index = buildRadarIndex(registry.list('en'));
  assert.deepEqual(index.entries[0].missing, ['missing-translation']);
  assert.equal(index.entries[0].editTarget, 'src/content/projects/first/zh.md');
  assert.match(index.entries[0].url, /^\/en\//);
});

const tasks = [
  { id: 'a', title: 'Track 10', search: '观测かたかな track 10', entityType: 'work-track', missing: ['stub', 'missing-credits'], status: 'stub', tier: 'good', score: 65, impact: 4 },
  { id: 'b', title: 'Track 2', search: '观测かたかな track 2', entityType: 'work-track', missing: ['missing-credits'], status: 'published', tier: 'good', score: 80, impact: 2 },
  { id: 'c', title: 'Release', search: 'release', entityType: 'work-release', missing: ['missing-image', 'missing-summary', 'missing-sources'], status: 'published', tier: 'stub', score: 0, impact: 7 },
];
const ids = entries => entries.map(({ id }) => id);

test('filters compose and all sort orders are deterministic without mutating the index', () => {
  assert.deepEqual(ids(filterRadarEntries(tasks, { q: '觀測 カタカナ', type: 'work-track', issue: 'missing-credits', tier: 'good', stubs: true })), ['a']);
  assert.deepEqual(ids(filterRadarEntries(tasks, { tier: 'stub' })), ['c']);
  assert.deepEqual(ids(filterRadarEntries(tasks, { q: 'TRACK ２' })), ['b']);
  assert.deepEqual(ids(filterRadarEntries(tasks, { stubs: true })), ['a']);
  assert.deepEqual(ids(filterRadarEntries(tasks, { type: 'person' })), []);
  assert.deepEqual(ids(filterRadarEntries(tasks)), ['c', 'a', 'b']);
  assert.deepEqual(ids(filterRadarEntries(tasks, { sort: 'score-asc' })), ['c', 'a', 'b']);
  assert.deepEqual(ids(filterRadarEntries(tasks, { sort: 'score-desc' })), ['b', 'a', 'c']);
  assert.deepEqual(ids(filterRadarEntries(tasks, { sort: 'title' }, 'en')), ['c', 'b', 'a']);
  assert.deepEqual(ids(tasks), ['a', 'b', 'c']);
});

test('random draw prefers one or two missing fields, avoids recent draws and handles small pools', () => {
  assert.equal(pickRadarTask(tasks, { random: () => 0.99 }).id, 'b');
  assert.equal(pickRadarTask(tasks, { recentIds: ['b'], random: () => 0 }).id, 'a');
  assert.equal(pickRadarTask(tasks, { recentIds: ['a', 'b'], random: () => 0 }).id, 'c');
  assert.equal(pickRadarTask(tasks, { recentIds: ['a', 'b', 'c'], random: () => 0 }).id, 'b');
  assert.equal(pickRadarTask([tasks[0]], { recentIds: ['a'] }).id, 'a');
  assert.equal(pickRadarTask([]), null);
});

test('query persistence encodes text, validates enums and rejects injected or ambiguous values', () => {
  const filters = { q: '觀測 & q=#', type: 'work-track', issue: 'missing-credits', tier: 'good', sort: 'title', stubs: true };
  const query = writeRadarQuery('?retained=1', filters);
  assert.deepEqual(readRadarQuery(query), filters);
  assert.equal(query.get('retained'), '1');
  assert.match(query.toString(), /%26/);
  assert.equal(writeRadarQuery(query, {}).toString(), 'retained=1');
  assert.deepEqual(readRadarQuery('?q=%3Csvg%20onload%3Dalert(1)%3E&type=__proto__&issue=stub%26tier%3Dgood&tier=%2Ffoo&sort=score-asc&sort=title&stubs=true'), readRadarQuery());
  assert.equal(readRadarQuery('?q=%00word').q, '');
  assert.equal(readRadarQuery('?q=＜img＞').q, '');
  assert.equal(readRadarQuery('?q=first&q=second').q, '');
  assert.equal(readRadarQuery(`?q=${'a'.repeat(150)}`).q.length, 120);
  assert.equal(writeRadarQuery('', { sort: 'javascript:alert(1)' }).toString(), '');
});

test('radar copy resolves all authored languages and both Traditional Chinese variants', () => {
  assert.equal(completionRadarCopy('zh').title, '观测补完录');
  assert.equal(completionRadarCopy('en').title, 'Archive Completion');
  assert.equal(completionRadarCopy('ja').title, '観測補完録');
  for (const locale of ['zh-tw', 'zh-hk']) assert.equal(completionRadarCopy(locale).title, '觀測補完錄');
});

test('search commits an IME composition at once and debounces plain typing', () => {
  const script = readFileSync(new URL('../src/scripts/completionRadar.js', import.meta.url), 'utf8');
  assert.match(script, /const applySearch = \(\) => updateFilters\(readForm\(\), 'replaceState'\)/);
  // Safari fires no non-composing input after a CJK candidate is confirmed.
  assert.match(script, /search\.addEventListener\('compositionstart', \(\) => clearTimeout\(searchTimer\)\)/);
  assert.match(script, /search\.addEventListener\('compositionend', applySearch\)/);
  assert.match(script, /search\.addEventListener\('input', event => \{\s*if \(event\.isComposing\) return;\s*clearTimeout\(searchTimer\);\s*if \(search\.value !== readRadarQuery\(location\.search\)\.q\) searchTimer = setTimeout\(applySearch, \d+\);/);
  // A pending debounce must not run behind a later composition or navigation.
  assert.match(script, /function syncFromUrl\(\) \{\s*clearTimeout\(searchTimer\);/);
  assert.match(script, /function updateFilters\(filters, historyMethod = 'pushState'\) \{\s*clearTimeout\(searchTimer\);/);
});
