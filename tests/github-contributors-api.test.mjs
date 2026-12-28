import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHeatmapGrid,
  fetchOfficialDayCommits,
  fetchOfficialGithubSnapshot,
  indexCommitsByDate,
  mergeContributorSources,
  parseCommitHeadline,
  summarizeDayCommits,
} from '../src/lib/githubContributorsApi.mjs';

test('official GitHub API client fetches repo, contributors, commits, caches results, and filters bots', async () => {
  let requests = 0;
  let stored = '';
  const storage = { getItem: () => stored || null, setItem: (_k, v) => { stored = v; } };
  const fetchImpl = async (url) => {
    requests += 1;
    if (url.endsWith('/repos/LinkTh1rsty/kamitsubaki-wiki-site')) {
      return Response.json({ full_name: 'LinkTh1rsty/kamitsubaki-wiki-site', stargazers_count: 60, forks_count: 15, default_branch: 'main' });
    }
    if (url.includes('/contributors')) {
      if (url.includes('/stats/commit_activity')) {
      return Response.json([
        { week: 1765065600, total: 12, days: [1, 0, 2, 4, 5, 0, 0] },
      ]);
    }
    return Response.json([
        { id: 1, login: 'LinkTh1rsty', contributions: 400, avatar_url: 'https://avatars.example/1', html_url: 'https://github.com/LinkTh1rsty', type: 'User' },
        { id: 2, login: 'github-actions[bot]', contributions: 20, type: 'Bot' },
      ]);
    }
    if (url.includes('/stats/commit_activity')) {
      return Response.json([
        { week: 1765065600, total: 12, days: [1, 0, 2, 4, 5, 0, 0] },
      ]);
    }
    return Response.json([
      {
        sha: '998877665544',
        html_url: 'https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/commit/998877665544',
        author: { login: 'LinkTh1rsty', avatar_url: 'https://avatars.example/1', type: 'User' },
        commit: { message: 'design: polish collaborators gallery', author: { name: 'Link', date: '2026-12-10T08:00:00Z' } },
      },
    ]);
  };

  const first = await fetchOfficialGithubSnapshot({ repo: 'LinkTh1rsty/kamitsubaki-wiki-site', fetchImpl, storage });
  assert.equal(requests, 4);
  assert.equal(first.data.repo.stars, 60);
  assert.equal(first.data.topContributors.length, 1);
  assert.equal(first.data.recent[0].shortSha, '9988776');
  assert.equal(first.data.recent[0].commitKind, 'design');
  assert.equal(first.data.activityCalendar.total, 12);
  assert.equal(first.data.activityCalendar.longestStreak, 3);

  const heatmap = buildHeatmapGrid(first.data.activityCalendar, []);
  assert.equal(heatmap.weeks.length, 1);
  assert.equal(heatmap.weeks[0].days[4].level, 4);

  const fallbackHeatmap = buildHeatmapGrid(null, [{ committedAt: '2026-12-10T08:00:00Z' }], Date.UTC(2026, 11, 11));
  assert.equal(fallbackHeatmap.weeks.length, 52);
  assert.equal(fallbackHeatmap.total, 1);

  const second = await fetchOfficialGithubSnapshot({ repo: 'LinkTh1rsty/kamitsubaki-wiki-site', fetchImpl, storage });
  assert.equal(requests, 4);
  assert.equal(second.fromCache, true);
});

test('mergeContributorSources deduplicates split identities and computes share', () => {
  const merged = mergeContributorSources(null, {
    totals: { contributors: 2, contributions: 150 },
    topContributors: [
      { id: 'github:linkth1rsty', displayName: 'Link', githubLogin: 'LinkTh1rsty', contributionCount: 100, contentContributionCount: 20, functionalContributionCount: 80 },
      { id: 'git:li-link', displayName: 'LI Link', githubLogin: 'linkth1rsty', contributionCount: 50, contentContributionCount: 0, functionalContributionCount: 50 },
    ],
    recent: [],
  });
  assert.equal(merged.topContributors.length, 1);
  assert.equal(merged.topContributors[0].contributionCount, 150);
  assert.equal(merged.topContributors[0].share, 100);
  assert.equal(parseCommitHeadline('fix(api): handle rate limit').kind, 'fix');
});

test('day commit indexing, author summarization, and official per-day fetch cache cleanly', async () => {
  const indexed = indexCommitsByDate([
    { commitSha: 'aaa1111', committedAt: '2026-07-22T09:00:00Z', summary: 'feat: a', contributor: { displayName: 'Link', githubLogin: 'LinkTh1rsty' } },
    { commitSha: 'bbb2222', committedAt: '2026-07-22T15:00:00Z', summary: 'content: b', contributor: { displayName: 'Link', githubLogin: 'LinkTh1rsty' } },
    { commitSha: 'ccc3333', committedAt: '2026-07-22T18:00:00Z', summary: 'content: c', contributor: { displayName: '顔ん', githubLogin: 'kaon2006' } },
  ]);
  const summary = summarizeDayCommits(indexed.get('2026-07-22'));
  assert.equal(summary.authors.length, 2);
  assert.equal(summary.authors[0].displayName, 'Link');
  assert.equal(summary.authors[0].count, 2);

  let calls = 0;
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) };
  const fetchImpl = async (url) => {
    calls += 1;
    if (url.includes('/api/contributors/day')) return new Response('Not Found', { status: 404 });
    return Response.json([
      {
        sha: 'ddd44445555',
        html_url: 'https://github.com/LinkTh1rsty/kamitsubaki-wiki-site/commit/ddd44445555',
        author: { login: 'kaon2006', avatar_url: 'https://avatars.example/kaon', type: 'User' },
        commit: { message: 'content: add song notes', author: { name: 'kaon2006', date: '2026-07-22T10:00:00Z' } },
      },
    ]);
  };
  const known = new Map([['kaon2006', { displayName: '顔ん', avatarUrl: 'https://avatars.example/kaon' }]]);
  const first = await fetchOfficialDayCommits({ repo: 'LinkTh1rsty/kamitsubaki-wiki-site', apiBase: 'https://api.example', date: '2026-07-22', fetchImpl, storage, knownAuthorsByLogin: known });
  assert.equal(first.commits[0].contributor.displayName, '顔ん');
  assert.equal(calls, 2);
  const second = await fetchOfficialDayCommits({ repo: 'LinkTh1rsty/kamitsubaki-wiki-site', apiBase: 'https://api.example', date: '2026-07-22', fetchImpl, storage, knownAuthorsByLogin: known });
  assert.equal(second.commits.length, 1);
  assert.equal(calls, 2);
});
