const GITHUB_API_BASE = 'https://api.github.com';
const DEFAULT_REPO = 'LinkTh1rsty/kamitsubaki-wiki-site';
const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
const BOT_PATTERN = /\[bot\]$|(^|-)bot$/i;
const CACHE_PREFIX = 'wiki-github-official-v1:';
const FRESH_MS = 10 * 60 * 1000;
const RETAIN_MS = 24 * 60 * 60 * 1000;

export function normalizeGithubRepoName(repo) {
  const cleaned = String(repo || DEFAULT_REPO).trim();
  return REPO_PATTERN.test(cleaned) ? cleaned : DEFAULT_REPO;
}

export function isGithubBot(item = {}) {
  const type = String(item.type || '').toLowerCase();
  const login = String(item.login || item.githubLogin || '').trim();
  return Boolean(item.isBot) || type === 'bot' || BOT_PATTERN.test(login);
}

export function parseCommitHeadline(rawMessage = '') {
  const firstLine = String(rawMessage || '').split(/\r?\n/, 1)[0].trim();
  if (!firstLine) return { kind: 'commit', scope: '', title: '' };
  const match = firstLine.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/);
  if (!match) return { kind: 'commit', scope: '', title: firstLine };
  const rawType = match[1].toLowerCase();
  const kindMap = {
    feat: 'feat',
    feature: 'feat',
    fix: 'fix',
    bugfix: 'fix',
    content: 'content',
    wiki: 'content',
    i18n: 'content',
    docs: 'docs',
    doc: 'docs',
    style: 'design',
    ui: 'design',
    design: 'design',
    refactor: 'refactor',
    perf: 'perf',
    test: 'test',
    ci: 'ci',
    build: 'ci',
    chore: 'chore',
  };
  return {
    kind: kindMap[rawType] || 'commit',
    scope: match[2] ? match[2].trim() : '',
    title: match[3].trim(),
  };
}

function readCache(storage, key, now) {
  try {
    const parsed = JSON.parse(storage?.getItem(key) || 'null');
    if (parsed?.data && now() - parsed.savedAt < RETAIN_MS) {
      return { data: parsed.data, fresh: now() - parsed.savedAt < FRESH_MS };
    }
  } catch { /* Optional browser storage. */ }
  return null;
}

function writeCache(storage, key, data, now) {
  try {
    storage?.setItem(key, JSON.stringify({ data, savedAt: now() }));
  } catch { /* Ignore quota/storage errors. */ }
}

async function fetchJson(fetchImpl, url, timeoutMs = 7500, { allowAcceptedEmpty = false, retryAcceptedMs = 0 } = {}) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (allowAcceptedEmpty && response.status === 202) {
    if (retryAcceptedMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryAcceptedMs));
      const retryRes = await fetchImpl(url, {
        headers: {
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (retryRes.status === 202) return null;
      if (!retryRes.ok) throw new Error(`GitHub API ${retryRes.status}`);
      return retryRes.json();
    }
    return null;
  }
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status}`);
  }
  return response.json();
}

export async function fetchOfficialActivityCalendar({
  repo = DEFAULT_REPO,
  fetchImpl = fetch,
  retryAcceptedMs = 1500,
} = {}) {
  const repoName = normalizeGithubRepoName(repo);
  const raw = await fetchJson(
    fetchImpl,
    `${GITHUB_API_BASE}/repos/${repoName}/stats/commit_activity`,
    7500,
    { allowAcceptedEmpty: true, retryAcceptedMs },
  );
  return normalizeCommitActivityWeeks(raw);
}

export function normalizeCommitActivityWeeks(rawWeeks = []) {
  if (!Array.isArray(rawWeeks) || rawWeeks.length === 0) return null;
  const weeks = rawWeeks
    .filter((entry) => entry && Number.isFinite(Number(entry.week)) && Array.isArray(entry.days) && entry.days.length === 7)
    .map((entry) => {
      const days = entry.days.map((n) => Math.max(0, Number(n) || 0));
      return {
        week: Number(entry.week),
        total: Number.isFinite(Number(entry.total)) ? Number(entry.total) : days.reduce((a, b) => a + b, 0),
        days,
      };
    });
  if (!weeks.length) return null;

  let total = 0;
  let activeDays = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  let maxDay = 0;

  for (const w of weeks) {
    for (const count of w.days) {
      total += count;
      if (count > 0) {
        activeDays += 1;
        currentStreak += 1;
        if (currentStreak > longestStreak) longestStreak = currentStreak;
        if (count > maxDay) maxDay = count;
      } else {
        currentStreak = 0;
      }
    }
  }

  return {
    source: 'github-stats-commit-activity',
    total,
    activeDays,
    longestStreak,
    maxDay,
    weeks,
  };
}

export function intensityLevel(count, maxDay = 0) {
  const n = Number(count || 0);
  if (n <= 0) return 0;
  const peak = Math.max(4, Number(maxDay || 0));
  const ratio = n / peak;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.78) return 3;
  return 4;
}

export function indexCommitsByDate(commits = []) {
  const map = new Map();
  for (const commit of commits || []) {
    const ts = Date.parse(commit?.committedAt || '');
    if (!Number.isFinite(ts)) continue;
    const d = new Date(ts);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    if (!map.has(key)) map.set(key, []);
    const list = map.get(key);
    const sha = commit.commitSha || commit.shortSha || commit.id;
    if (sha && list.some((item) => (item.commitSha || item.shortSha || item.id) === sha)) continue;
    list.push(commit);
  }
  return map;
}

export function summarizeDayCommits(commits = []) {
  const authorMap = new Map();
  for (const commit of commits || []) {
    const c = commit?.contributor || {};
    const login = String(c.githubLogin || '').trim();
    const displayName = String(c.displayName || login || 'Contributor').trim();
    const key = login ? `gh:${login.toLowerCase()}` : `name:${displayName.toLowerCase()}`;
    const existing = authorMap.get(key);
    if (!existing) {
      authorMap.set(key, {
        displayName,
        githubLogin: login,
        avatarUrl: c.avatarUrl || '',
        profileUrl: c.profileUrl || (login ? `https://github.com/${login}` : ''),
        count: 1,
      });
    } else {
      existing.count += 1;
      if (!existing.avatarUrl && c.avatarUrl) existing.avatarUrl = c.avatarUrl;
    }
  }
  const authors = [...authorMap.values()].sort((a, b) => b.count - a.count);
  return { authors, commits: commits || [] };
}

const DAY_CACHE_PREFIX = 'wiki-github-day-v1:';
const DAY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export async function fetchOfficialDayCommits({
  repo = DEFAULT_REPO,
  apiBase = '',
  date = '',
  fetchImpl = fetch,
  storage,
  now = Date.now,
  knownAuthorsByLogin = new Map(),
} = {}) {
  const cleanDate = String(date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null;
  const repoName = normalizeGithubRepoName(repo);
  const cacheKey = `${DAY_CACHE_PREFIX}${repoName}:${cleanDate}`;
  const cached = readCache(storage, cacheKey, now);
  if (cached?.data) {
    return cached.data;
  }

  const enrichNames = (list = []) => list.map((item) => {
    const loginKey = String(item?.contributor?.githubLogin || '').toLowerCase();
    const known = loginKey ? knownAuthorsByLogin.get(loginKey) : null;
    if (known?.displayName && known.displayName !== 'Contributor') {
      return {
        ...item,
        contributor: {
          ...item.contributor,
          displayName: known.displayName,
          avatarUrl: item.contributor?.avatarUrl || known.avatarUrl || '',
        },
      };
    }
    return item;
  });

  const since = `${cleanDate}T00:00:00Z`;
  const until = `${cleanDate}T23:59:59Z`;
  const htmlUrl = `https://github.com/${repoName}/commits?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`;

  // 1) Try backend cached proxy first (5,000 req/hr quota, zero visitor rate-limit)
  if (apiBase) {
    try {
      const backendUrl = new URL('/api/contributors/day', apiBase);
      backendUrl.searchParams.set('date', cleanDate);
      const res = await fetchImpl(backendUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      });
      if (res.ok) {
        const payload = await res.json();
        if (Array.isArray(payload?.commits)) {
          const data = { date: cleanDate, commits: enrichNames(payload.commits), htmlUrl: payload.htmlUrl || htmlUrl };
          writeCache(storage, cacheKey, data, now);
          return data;
        }
      }
    } catch { /* Fall through to direct GitHub official API */ }
  }

  // 2) Direct official GitHub REST API
  try {
    const raw = await fetchJson(
      fetchImpl,
      `${GITHUB_API_BASE}/repos/${repoName}/commits?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}&per_page=15`,
      7000,
    );
    const transformed = transformOfficialGithubPayload({ commitsData: raw, repoName });
    const data = { date: cleanDate, commits: enrichNames(transformed.recent || []), htmlUrl };
    writeCache(storage, cacheKey, data, now);
    return data;
  } catch {
    return null;
  }
}

export function buildHeatmapGrid(activityCalendar, recentFallback = [], nowMs = Date.now()) {
  const formatYmd = (ms) => {
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  let rawWeeks = activityCalendar?.weeks;
  let source = activityCalendar?.source || 'github-stats-commit-activity';

  if (!Array.isArray(rawWeeks) || rawWeeks.length === 0) {
    // Graceful fallback: construct a 52-week calendar from recent commits so the heatmap never disappears
    const countsByDate = new Map();
    for (const item of recentFallback || []) {
      const ts = Date.parse(item?.committedAt || '');
      if (!Number.isFinite(ts)) continue;
      const key = formatYmd(ts);
      countsByDate.set(key, (countsByDate.get(key) || 0) + 1);
    }
    const endDate = new Date(nowMs);
    endDate.setUTCHours(0, 0, 0, 0);
    const endSunday = new Date(endDate.getTime() - endDate.getUTCDay() * 86400000);
    const startSunday = new Date(endSunday.getTime() - 51 * 7 * 86400000);
    rawWeeks = [];
    for (let w = 0; w < 52; w += 1) {
      const weekStartMs = startSunday.getTime() + w * 7 * 86400000;
      const days = [];
      let total = 0;
      for (let d = 0; d < 7; d += 1) {
        const key = formatYmd(weekStartMs + d * 86400000);
        const c = countsByDate.get(key) || 0;
        days.push(c);
        total += c;
      }
      rawWeeks.push({ week: Math.floor(weekStartMs / 1000), total, days });
    }
    source = 'recent-fallback';
  }

  let total = 0;
  let activeDays = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  let maxDay = 0;

  for (const w of rawWeeks) {
    for (const count of w.days) {
      const c = Math.max(0, Number(count) || 0);
      total += c;
      if (c > 0) {
        activeDays += 1;
        currentStreak += 1;
        if (currentStreak > longestStreak) longestStreak = currentStreak;
        if (c > maxDay) maxDay = c;
      } else {
        currentStreak = 0;
      }
    }
  }

  const weeks = rawWeeks.map((w) => {
    const startMs = Number(w.week) * 1000;
    const days = w.days.map((rawCount, dayIndex) => {
      const count = Math.max(0, Number(rawCount) || 0);
      const dayMs = startMs + dayIndex * 86400000;
      return {
        date: formatYmd(dayMs),
        month: new Date(dayMs).getUTCMonth(),
        count,
        level: intensityLevel(count, maxDay),
      };
    });
    return { week: Number(w.week), total: w.total, days };
  });

  return { source, total, activeDays, longestStreak, maxDay, weeks };
}

export function transformOfficialGithubPayload({ repoData, contributorsData, commitsData, activityData, repoName }) {
  const fullName = String(repoData?.full_name || repoName || DEFAULT_REPO);
  const repo = {
    fullName,
    name: String(repoData?.name || fullName.split('/')[1] || 'kamitsubaki-wiki-site'),
    owner: String(repoData?.owner?.login || fullName.split('/')[0] || 'LinkTh1rsty'),
    description: String(repoData?.description || ''),
    htmlUrl: String(repoData?.html_url || `https://github.com/${fullName}`),
    homepage: String(repoData?.homepage || ''),
    stars: Number(repoData?.stargazers_count || 0),
    forks: Number(repoData?.forks_count || 0),
    watchers: Number(repoData?.subscribers_count || repoData?.watchers_count || 0),
    openIssues: Number(repoData?.open_issues_count || 0),
    defaultBranch: String(repoData?.default_branch || 'main'),
    pushedAt: String(repoData?.pushed_at || repoData?.updated_at || ''),
    license: String(repoData?.license?.spdx_id || repoData?.license?.name || ''),
  };

  const people = (Array.isArray(contributorsData) ? contributorsData : [])
    .filter((item) => item && item.login && !isGithubBot(item))
    .map((item) => {
      const login = String(item.login).trim();
      const count = Number(item.contributions || 0);
      return {
        id: `github:${login.toLowerCase()}`,
        githubId: Number(item.id || 0),
        displayName: login,
        githubLogin: login,
        avatarUrl: String(item.avatar_url || ''),
        profileUrl: String(item.html_url || `https://github.com/${login}`),
        isBot: false,
        githubContributions: count,
        contributionCount: count,
        contentContributionCount: 0,
        functionalContributionCount: 0,
        entryCount: 0,
        functionalAreaCount: 0,
        lastContributionAt: '',
      };
    })
    .sort((a, b) => b.contributionCount - a.contributionCount);

  const totalCommits = people.reduce((sum, item) => sum + item.contributionCount, 0) || 1;
  const topContributors = people.map((item, index) => ({
    ...item,
    rank: index + 1,
    share: Math.round((item.contributionCount / totalCommits) * 1000) / 10,
  }));

  const recent = (Array.isArray(commitsData) ? commitsData : [])
    .filter((item) => item && item.sha && !isGithubBot(item.author || {}))
    .map((item) => {
      const sha = String(item.sha);
      const shortSha = sha.slice(0, 7);
      const author = item.author || {};
      const gitAuthor = item.commit?.author || {};
      const login = String(author.login || '').trim();
      const displayName = String(gitAuthor.name || login || 'Contributor').trim();
      const rawMessage = String(item.commit?.message || '');
      const headline = parseCommitHeadline(rawMessage);
      return {
        id: `gh-commit:${sha}`,
        source: 'github-official-api',
        commitSha: sha,
        shortSha,
        commitUrl: String(item.html_url || `https://github.com/${fullName}/commit/${sha}`),
        committedAt: String(gitAuthor.date || item.commit?.committer?.date || ''),
        summary: headline.title || rawMessage.split(/\r?\n/, 1)[0].trim(),
        commitKind: headline.kind,
        commitScope: headline.scope,
        collection: headline.kind === 'docs' ? 'documentation' : headline.kind === 'design' ? 'design' : 'development',
        entryId: headline.scope || shortSha,
        entryIds: [headline.title || shortSha],
        locales: [],
        contributor: {
          id: login ? `github:${login.toLowerCase()}` : `git:${displayName.toLowerCase()}`,
          displayName,
          githubLogin: login,
          avatarUrl: String(author.avatar_url || ''),
          profileUrl: String(author.html_url || (login ? `https://github.com/${login}` : '')),
          isBot: false,
        },
      };
    });

  return {
    source: 'github-official-api',
    repo,
    totals: {
      contributors: topContributors.length,
      contributions: people.reduce((sum, item) => sum + item.contributionCount, 0),
      entries: 0,
      contentContributions: 0,
      functionalContributions: 0,
      functionalAreas: 0,
      stars: repo.stars,
      forks: repo.forks,
      openIssues: repo.openIssues,
    },
    topContributors,
    recent,
    activityCalendar: normalizeCommitActivityWeeks(activityData),
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchOfficialGithubSnapshot({
  repo = DEFAULT_REPO,
  fetchImpl = fetch,
  storage,
  now = Date.now,
  force = false,
  perPage = 50,
  commitsLimit = 20,
} = {}) {
  const repoName = normalizeGithubRepoName(repo);
  const cacheKey = `${CACHE_PREFIX}${repoName}`;
  const cached = readCache(storage, cacheKey, now);
  if (!force && cached?.fresh && cached.data?.activityCalendar) {
    return { data: cached.data, stale: false, fromCache: true };
  }

  try {
    const [repoRes, contributorsRes, commitsRes, activityRes] = await Promise.allSettled([
      fetchJson(fetchImpl, `${GITHUB_API_BASE}/repos/${repoName}`),
      fetchJson(fetchImpl, `${GITHUB_API_BASE}/repos/${repoName}/contributors?per_page=${perPage}`),
      fetchJson(fetchImpl, `${GITHUB_API_BASE}/repos/${repoName}/commits?per_page=${Math.max(commitsLimit, 100)}`),
      fetchJson(fetchImpl, `${GITHUB_API_BASE}/repos/${repoName}/stats/commit_activity`, 7500, { allowAcceptedEmpty: true, retryAcceptedMs: 1400 }),
    ]);

    if (contributorsRes.status !== 'fulfilled' && repoRes.status !== 'fulfilled') {
      throw contributorsRes.reason || repoRes.reason || new Error('GitHub API unavailable');
    }

    const data = transformOfficialGithubPayload({
      repoData: repoRes.status === 'fulfilled' ? repoRes.value : {},
      contributorsData: contributorsRes.status === 'fulfilled' ? contributorsRes.value : [],
      commitsData: commitsRes.status === 'fulfilled' ? commitsRes.value : [],
      activityData: activityRes.status === 'fulfilled' ? activityRes.value : null,
      repoName,
    });
    writeCache(storage, cacheKey, data, now);
    return { data, stale: false, fromCache: false };
  } catch (error) {
    if (cached?.data) {
      return { data: cached.data, stale: true, fromCache: true };
    }
    throw error;
  }
}

export function mergeContributorSources(officialGithub, backendSummary) {
  if (!officialGithub && !backendSummary) return null;
  if (!officialGithub) {
    return deduplicateContributorsPayload(backendSummary);
  }
  if (!backendSummary) {
    return officialGithub;
  }

  // If the backend already unified GitHub + in-site submissions, preserve it as authoritative
  // and only enrich missing repo metadata or activityCalendar from direct GitHub API.
  if (backendSummary.source === 'unified-observatory') {
    const repo = backendSummary.repo?.stars || backendSummary.repo?.forks
      ? backendSummary.repo
      : { ...(backendSummary.repo || {}), ...(officialGithub.repo || {}) };
    return {
      ...backendSummary,
      repo,
      totals: {
        ...(backendSummary.totals || {}),
        stars: Number(repo?.stars || backendSummary.totals?.stars || 0),
        forks: Number(repo?.forks || backendSummary.totals?.forks || 0),
        openIssues: Number(repo?.openIssues || backendSummary.totals?.openIssues || 0),
      },
      activityCalendar: backendSummary.activityCalendar || officialGithub.activityCalendar || null,
    };
  }

  const localByLogin = new Map();
  const nonGithubLocals = [];
  for (const item of backendSummary.topContributors || []) {
    if (isGithubBot(item)) continue;
    const login = String(item.githubLogin || '').trim().toLowerCase();
    if (!login) {
      nonGithubLocals.push(item);
      continue;
    }
    const prev = localByLogin.get(login);
    if (!prev || Number(item.contributionCount || 0) > Number(prev.contributionCount || 0)) {
      localByLogin.set(login, item);
    }
  }

  const merged = [];
  const seen = new Set();

  for (const gh of officialGithub.topContributors || []) {
    const key = String(gh.githubLogin || '').toLowerCase();
    seen.add(key);
    const local = localByLogin.get(key);
    merged.push({
      ...gh,
      displayName: local?.displayName && local.displayName !== 'Contributor' ? local.displayName : gh.displayName,
      avatarUrl: gh.avatarUrl || local?.avatarUrl || '',
      profileUrl: gh.profileUrl || local?.profileUrl || '',
      wikiUserId: local?.wikiUserId || '',
      profileKind: local?.profileKind || 'github',
      breakdown: local?.breakdown || null,
      badges: local?.badges || null,
      contentContributionCount: Number(local?.contentContributionCount || 0),
      functionalContributionCount: Number(local?.functionalContributionCount || 0),
      entryCount: Number(local?.entryCount || 0),
      functionalAreaCount: Number(local?.functionalAreaCount || 0),
      lastContributionAt: local?.lastContributionAt || gh.lastContributionAt || '',
    });
  }

  for (const [key, local] of localByLogin.entries()) {
    if (seen.has(key)) continue;
    merged.push({ ...local, githubContributions: Number(local.contributionCount || 0) });
  }
  for (const local of nonGithubLocals) {
    merged.push({ ...local });
  }

  merged.sort((a, b) => Number(b.contributionCount || 0) - Number(a.contributionCount || 0));
  const totalCommits = merged.reduce((sum, item) => sum + Number(item.contributionCount || 0), 0) || 1;
  const topContributors = merged.map((item, index) => ({
    ...item,
    rank: index + 1,
    share: Math.round((Number(item.contributionCount || 0) / totalCommits) * 1000) / 10,
  }));

  const recent = (officialGithub.recent && officialGithub.recent.length > 0)
    ? officialGithub.recent.map((commit) => {
        const key = String(commit.contributor?.githubLogin || '').toLowerCase();
        const local = key ? localByLogin.get(key) : null;
        if (local?.displayName && local.displayName !== 'Contributor') {
          return { ...commit, contributor: { ...commit.contributor, displayName: local.displayName } };
        }
        return commit;
      })
    : (backendSummary.recent || []);

  const repo = officialGithub.repo || backendSummary.repo;
  return {
    source: nonGithubLocals.length ? 'unified-observatory' : 'github-official-api',
    repo,
    totals: {
      contributors: topContributors.length,
      contributions: merged.reduce((sum, item) => sum + Number(item.contributionCount || 0), 0),
      entries: Number(backendSummary.totals?.entries || 0),
      contentContributions: Number(backendSummary.totals?.contentContributions || 0),
      functionalContributions: Number(backendSummary.totals?.functionalContributions || 0),
      functionalAreas: Number(backendSummary.totals?.functionalAreas || 0),
      stars: Number(repo?.stars || backendSummary.totals?.stars || 0),
      forks: Number(repo?.forks || backendSummary.totals?.forks || 0),
      openIssues: Number(repo?.openIssues || backendSummary.totals?.openIssues || 0),
    },
    siteContributions: Number(backendSummary.siteContributions || 0),
    categoryTotals: backendSummary.categoryTotals || null,
    topContributors,
    recent,
    activityCalendar: officialGithub.activityCalendar || backendSummary.activityCalendar || null,
    updatedAt: officialGithub.updatedAt || backendSummary.updatedAt || new Date().toISOString(),
  };
}

function deduplicateContributorsPayload(source) {
  const byKey = new Map();
  const keyByDisplayName = new Map();
  const ordered = [...(source?.topContributors || [])]
    .filter((item) => item && !isGithubBot(item))
    .sort((a, b) => Number(Boolean(b.githubLogin)) - Number(Boolean(a.githubLogin)) || Number(b.contributionCount || 0) - Number(a.contributionCount || 0));

  for (const item of ordered) {
    const login = String(item.githubLogin || '').trim().toLowerCase();
    const displayKey = String(item.displayName || '').trim().toLowerCase();
    let key = login ? `gh:${login}` : `id:${String(item.id || displayKey || '').toLowerCase()}`;
    if (!login && displayKey && keyByDisplayName.has(displayKey)) {
      key = keyByDisplayName.get(displayKey);
    }
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...item });
      if (displayKey && !keyByDisplayName.has(displayKey)) {
        keyByDisplayName.set(displayKey, key);
      }
    } else {
      existing.contributionCount = Number(existing.contributionCount || 0) + Number(item.contributionCount || 0);
      existing.contentContributionCount = Number(existing.contentContributionCount || 0) + Number(item.contentContributionCount || 0);
      existing.functionalContributionCount = Number(existing.functionalContributionCount || 0) + Number(item.functionalContributionCount || 0);
      existing.entryCount = Math.max(Number(existing.entryCount || 0), Number(item.entryCount || 0));
      if (!existing.avatarUrl && item.avatarUrl) existing.avatarUrl = item.avatarUrl;
      if (!existing.profileUrl && item.profileUrl) existing.profileUrl = item.profileUrl;
      if (!existing.githubLogin && item.githubLogin) existing.githubLogin = item.githubLogin;
    }
  }
  const sorted = [...byKey.values()].sort((a, b) => Number(b.contributionCount || 0) - Number(a.contributionCount || 0));
  const totalCommits = sorted.reduce((sum, item) => sum + Number(item.contributionCount || 0), 0) || 1;
  const topContributors = sorted.map((item, index) => ({
    ...item,
    rank: index + 1,
    share: Math.round((Number(item.contributionCount || 0) / totalCommits) * 1000) / 10,
  }));
  return {
    ...source,
    totals: {
      ...(source?.totals || {}),
      contributors: topContributors.length,
      contributions: Number(source?.totals?.contributions || sorted.reduce((sum, item) => sum + Number(item.contributionCount || 0), 0)),
    },
    topContributors,
  };
}
