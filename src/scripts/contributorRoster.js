import { setLoadingStatus } from '../lib/loadingStatus.mjs';
import { iconMarkup } from '../lib/icons.mjs';
import { createContributorClient } from '../lib/contributorClient.mjs';
import { normalizeContributorData } from '../lib/contributorRosterData.mjs';
import {
  buildHeatmapGrid,
  fetchOfficialActivityCalendar,
  fetchOfficialDayCommits,
  fetchOfficialGithubSnapshot,
  indexCommitsByDate,
  mergeContributorSources,
  parseCommitHeadline,
  summarizeDayCommits,
} from '../lib/githubContributorsApi.mjs';

let contributorStorage;
try { contributorStorage = window.sessionStorage; } catch { /* Optional browser cache. */ }
let githubStorage;
try { githubStorage = window.localStorage; } catch { githubStorage = contributorStorage; }

const contributorClient = createContributorClient({ storage: contributorStorage });

const GITHUB_MARK_SVG = '<svg class="contributor-roster__gh-mark" viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function initials(name) {
  return Array.from(String(name || '?').trim()).slice(0, 2).join('').toUpperCase() || '?';
}

function formatDate(value, locale) {
  const date = new Date(value || 0);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale || 'zh', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function formatShortDate(value, locale) {
  const date = new Date(value || 0);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMs >= 0 && diffHours < 24) {
    const h = Math.max(1, diffHours);
    return locale === 'en' ? `${h}h ago` : locale === 'ja' ? `${h}時間前` : `${h} 小时前`;
  }
  if (diffMs >= 0 && diffDays < 14) {
    return locale === 'en' ? `${diffDays}d ago` : locale === 'ja' ? `${diffDays}日前` : `${diffDays} 天前`;
  }
  return formatDate(value, locale);
}

function readableEntry(value) {
  const fallback = String(value || '').split('/').filter(Boolean).at(-1) || '';
  return fallback
    .replace(/\.(md|mdx|json)$/i, '')
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function renderAvatar(contributor) {
  const name = contributor.displayName || contributor.githubLogin || 'Contributor';
  return contributor.avatarUrl
    ? `<img src="${escapeHtml(contributor.avatarUrl)}" width="48" height="48" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
    : `<span>${escapeHtml(initials(name))}</span>`;
}

function sameLogin(contributor, login) {
  const candidate = contributor.githubLogin || String(contributor.id || '').replace(/^github:/, '');
  return Boolean(candidate && login && candidate.toLowerCase() === login.toLowerCase());
}

function computeShare(contributor, totalCommits) {
  if (Number.isFinite(Number(contributor.share)) && Number(contributor.share) > 0) {
    return Number(contributor.share);
  }
  const denom = Math.max(1, Number(totalCommits || 0));
  return Math.round((Number(contributor.contributionCount || 0) / denom) * 1000) / 10;
}

function renderRepoBadge(source, repoFallback, copy, { stale = false } = {}) {
  const repo = source?.repo || {
    fullName: repoFallback,
    htmlUrl: `https://github.com/${repoFallback}`,
    stars: Number(source?.totals?.stars || 0),
    forks: Number(source?.totals?.forks || 0),
    openIssues: Number(source?.totals?.openIssues || 0),
    defaultBranch: 'main',
    license: '',
  };
  const isUnified = source?.source === 'unified-observatory' && !stale;
  const isOfficial = source?.source === 'github-official-api' && !stale;
  const isFresh = !stale;
  const sourceLabel = isUnified
    ? (copy.sourceOfficial || 'Live Sync')
    : isOfficial
      ? (copy.sourceGithub || copy.sourceOfficial || 'GitHub API')
      : isFresh
        ? (copy.sourceOfficial || 'Live Sync')
        : (copy.sourceCached || 'Cached');
  return `
    <div class="contributor-roster__repo-pill">
      <a class="contributor-roster__repo-link" href="${escapeHtml(repo.htmlUrl)}" target="_blank" rel="noopener noreferrer">
        ${GITHUB_MARK_SVG}
        <span class="contributor-roster__repo-name">${escapeHtml(repo.fullName)}</span>
        <span class="contributor-roster__repo-arrow" aria-hidden="true">${iconMarkup('arrow-up-right', { width: 13, height: 13 })}</span>
      </a>
      <div class="contributor-roster__repo-meta">
        ${repo.stars > 0 ? `<span title="${escapeHtml(copy.repoStars || 'Stars')}">${iconMarkup('star', { width: 12, height: 12 })}<strong>${repo.stars}</strong></span>` : ''}
        ${repo.forks > 0 ? `<span title="${escapeHtml(copy.repoForks || 'Forks')}">${iconMarkup('git-fork', { width: 12, height: 12 })}<strong>${repo.forks}</strong></span>` : ''}
        ${repo.defaultBranch ? `<span class="contributor-roster__repo-branch">${iconMarkup('git-branch', { width: 12, height: 12 })}${escapeHtml(repo.defaultBranch)}</span>` : ''}
        <span class="contributor-roster__repo-status" data-live="${isFresh ? 'true' : 'false'}"><i></i>${escapeHtml(sourceLabel)}</span>
        <button type="button" class="contributor-roster__repo-refresh" data-ui-custom data-contributor-refresh aria-label="${escapeHtml(copy.refresh || 'Refresh')}" title="${escapeHtml(copy.refresh || 'Refresh')}">
          ${iconMarkup('refresh-cw', { width: 13, height: 13 })}
        </button>
      </div>
    </div>
  `;
}

function renderSpectrumBar(topContributors, totalCommits, copy, categoryTotals = null) {
  if (categoryTotals) {
    const items = [
      { key: 'entry', count: Number(categoryTotals.entry || 0) },
      { key: 'article', count: Number(categoryTotals.article || 0) },
      { key: 'gallery', count: Number(categoryTotals.gallery || 0) },
      { key: 'timeline', count: Number(categoryTotals.timeline || 0) },
      { key: 'community', count: Number(categoryTotals.community || 0) + Number(categoryTotals.community_group || 0) },
      { key: 'code', count: Number(categoryTotals.code || 0) },
    ].filter((item) => item.count > 0);
    if (items.length > 1) {
      const denom = items.reduce((sum, item) => sum + item.count, 0) || 1;
      const segs = items.map((item) => {
        const pct = Math.max(2, (item.count / denom) * 100);
        const pctLabel = (Math.round((item.count / denom) * 1000) / 10).toFixed(1);
        const label = copy.categoryLabels?.[item.key] || item.key;
        return `<span class="contributor-roster__spectrum-seg" data-cat="${escapeHtml(item.key)}" style="flex-grow:${pct.toFixed(2)}" title="${escapeHtml(`${label} · ${item.count} (${pctLabel}%)`)}"></span>`;
      });
      return `<div class="contributor-roster__spectrum" role="img" aria-label="${escapeHtml(copy.shareLabel || 'Contribution share')}">${segs.join('')}</div>`;
    }
  }
  if (!topContributors.length) return '';
  const lead = topContributors.slice(0, 6);
  const leadTotal = lead.reduce((sum, item) => sum + Number(item.contributionCount || 0), 0);
  const rest = Math.max(0, Number(totalCommits || leadTotal) - leadTotal);
  const denom = Math.max(1, leadTotal + rest);

  const segments = lead.map((person, index) => {
    const count = Number(person.contributionCount || 0);
    const pct = Math.max(1.2, (count / denom) * 100);
    const name = person.displayName || person.githubLogin || 'Contributor';
    const pctLabel = (Math.round((count / denom) * 1000) / 10).toFixed(1);
    return `<span class="contributor-roster__spectrum-seg" data-tier="${index + 1}" style="flex-grow:${pct.toFixed(2)}" title="${escapeHtml(`${name} · ${count} ${copy.commitsShort || copy.contributions} (${pctLabel}%)`)}"></span>`;
  });

  if (rest > 0) {
    const pct = Math.max(1.2, (rest / denom) * 100);
    const pctLabel = (Math.round((rest / denom) * 1000) / 10).toFixed(1);
    segments.push(`<span class="contributor-roster__spectrum-seg" data-tier="other" style="flex-grow:${pct.toFixed(2)}" title="${escapeHtml(`${copy.othersLabel || 'Others'} · ${rest} (${pctLabel}%)`)}"></span>`);
  }

  return `<div class="contributor-roster__spectrum" role="img" aria-label="${escapeHtml(copy.shareLabel || 'Contribution share')}">${segments.join('')}</div>`;
}

function renderActivityHeatmap(source, copy) {
  const calendar = buildHeatmapGrid(source?.activityCalendar, source?.recent || []);
  const weeks = calendar.weeks || [];
  if (!weeks.length) return '';

  const cell = 11;
  const gap = 3;
  const step = cell + gap;
  const leftPad = 28;
  const topPad = 18;
  const width = leftPad + weeks.length * step + 4;
  const height = topPad + 7 * step + 4;

  const monthNames = Array.isArray(copy.heatmapMonths) && copy.heatmapMonths.length === 12
    ? copy.heatmapMonths
    : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const weekdayNames = Array.isArray(copy.heatmapWeekdays) && copy.heatmapWeekdays.length === 7
    ? copy.heatmapWeekdays
    : ['', 'Mon', '', 'Wed', '', 'Fri', ''];

  const monthLabels = [];
  let prevMonth = -1;
  let lastLabelX = -100;
  weeks.forEach((week, colIndex) => {
    const firstDay = week.days[0];
    if (!firstDay) return;
    const x = leftPad + colIndex * step;
    if (firstDay.month !== prevMonth && x - lastLabelX >= 32) {
      monthLabels.push(`<text x="${x}" y="11" class="contributor-roster__hm-label">${escapeHtml(monthNames[firstDay.month] || '')}</text>`);
      prevMonth = firstDay.month;
      lastLabelX = x;
    }
  });

  const weekdayLabels = weekdayNames
    .map((label, rowIndex) => (label ? `<text x="0" y="${topPad + rowIndex * step + 9}" class="contributor-roster__hm-label">${escapeHtml(label)}</text>` : ''))
    .join('');

  const zeroText = copy.heatmapZero || 'No commits';
  const countTemplate = copy.heatmapDayCount || '{count} commits';
  const rects = weeks
    .map((week, colIndex) => {
      const x = leftPad + colIndex * step;
      return week.days
        .map((day, rowIndex) => {
          const y = topPad + rowIndex * step;
          const countLabel = day.count > 0 ? countTemplate.replace('{count}', String(day.count)) : zeroText;
          const tip = `${day.date} · ${countLabel}`;
          return `<rect class="contributor-roster__hm-cell" data-level="${day.level}" data-date="${escapeHtml(day.date)}" data-count="${day.count}" data-tip="${escapeHtml(tip)}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" ry="2.5" tabindex="0" role="img" aria-label="${escapeHtml(tip)}"><title>${escapeHtml(tip)}</title></rect>`;
        })
        .join('');
    })
    .join('');

  const summaryText = (copy.heatmapSummary || '{total} commits · {days} active days · {streak}-day streak')
    .replace('{total}', String(calendar.total))
    .replace('{days}', String(calendar.activeDays))
    .replace('{streak}', String(calendar.longestStreak));

  return `
    <div class="contributor-roster__heatmap" data-heatmap-root>
      <div class="contributor-roster__heatmap-core">
        <div class="contributor-roster__heatmap-head">
          <div class="contributor-roster__heatmap-title">
            <h3>${escapeHtml(copy.heatmapTitle || 'Commit activity')}</h3>
            <span>${escapeHtml(summaryText)}</span>
          </div>
          <div class="contributor-roster__heatmap-legend" aria-hidden="true">
            <span>${escapeHtml(copy.heatmapLess || 'Less')}</span>
            <i data-level="0"></i><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><i data-level="4"></i>
            <span>${escapeHtml(copy.heatmapMore || 'More')}</span>
          </div>
        </div>
        <div class="contributor-roster__heatmap-scroll" data-heatmap-scroll>
          <svg class="contributor-roster__heatmap-svg" viewBox="0 0 ${width} ${height}" role="group" aria-label="${escapeHtml(copy.heatmapTitle || 'Commit activity heatmap')}">
            ${monthLabels.join('')}
            ${weekdayLabels}
            ${rects}
          </svg>
        </div>
        <div class="contributor-roster__heatmap-tip" data-heatmap-tip hidden role="tooltip"></div>
      </div>
    </div>
  `;
}

function getTrackCount(contributor, track = 'all') {
  const b = contributor?.breakdown;
  if (!b) {
    if (track === 'entries') return Number(contributor?.contentContributionCount || 0);
    if (track === 'code') return Number(contributor?.functionalContributionCount || 0);
    if (track === 'all') return Number(contributor?.contributionCount || 0);
    return 0;
  }
  switch (track) {
    case 'entries':
      return Number(b.entry || 0) + Number(b.timeline || 0);
    case 'articles':
      return Number(b.article || 0);
    case 'gallery':
      return Number(b.gallery || 0);
    case 'community':
      return Number(b.community || 0) + Number(b.community_group || 0);
    case 'code':
      return Number(b.code || 0);
    default:
      return Number(contributor?.contributionCount || 0);
  }
}

function renderIdentityBadges(contributor, copy, isOwner = false) {
  const chips = [];
  if (isOwner) {
    chips.push(`<span class="contributor-roster__owner-inline" data-owner="true">${escapeHtml(copy.ownerBadge)}</span>`);
  }
  if (contributor?.badges?.isCollaborator && copy.collaboratorBadge) {
    chips.push(`<span class="contributor-roster__badge contributor-roster__badge--collab">${escapeHtml(copy.collaboratorBadge)}</span>`);
  }
  const tier = contributor?.badges?.supporterTier;
  if (tier && copy.supporterTiers?.[tier]) {
    chips.push(`<span class="contributor-roster__badge contributor-roster__badge--supporter" data-supporter-tier="${escapeHtml(tier)}"><i aria-hidden="true"></i>${escapeHtml(copy.supporterTiers[tier])}</span>`);
  }
  return chips.join('');
}

function renderBreakdown(contributor, copy, { compact = false } = {}) {
  const b = contributor?.breakdown;
  if (b) {
    const labels = copy.categoryLabels || {};
    const pills = [
      { key: 'entry', n: Number(b.entry || 0) },
      { key: 'article', n: Number(b.article || 0) },
      { key: 'gallery', n: Number(b.gallery || 0), extra: Number(b.galleryImages || 0) },
      { key: 'timeline', n: Number(b.timeline || 0) },
      { key: 'community', n: Number(b.community || 0) },
      { key: 'community_group', n: Number(b.community_group || 0) },
      { key: 'code', n: Number(b.code || 0) },
    ].filter((item) => item.n > 0);
    if (pills.length) {
      const visible = compact ? pills.slice(0, 4) : pills.slice(0, 5);
      return `
        <span class="contributor-roster__breakdown contributor-roster__breakdown--pills">
          ${visible
            .map((item) => {
              const title = item.key === 'gallery' && item.extra > 0 && labels.galleryImages
                ? `${labels[item.key] || item.key} ${item.n} · ${labels.galleryImages.replace('{n}', String(item.extra))}`
                : `${labels[item.key] || item.key} ${item.n}`;
              return `<span class="contributor-roster__cat-pill" data-cat="${escapeHtml(item.key)}" title="${escapeHtml(title)}">${escapeHtml(labels[item.key] || item.key)} <strong>${item.n}</strong></span>`;
            })
            .join('')}
        </span>
      `;
    }
  }
  const content = Number(contributor.contentContributionCount || 0);
  const functional = Number(contributor.functionalContributionCount || 0);
  if (content === 0 && functional === 0) return '';
  return `
    <span class="contributor-roster__breakdown">
      <span class="contributor-roster__breakdown-labels">
        <span>${escapeHtml(copy.contentContributions)} <strong>${content}</strong></span>
        <span>${escapeHtml(copy.functionalContributions)} <strong>${functional}</strong></span>
      </span>
    </span>
  `;
}

function resolveContributorProfileLink(contributor, locale = 'zh') {
  const slug = typeof contributor?.publicProfileSlug === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/.test(contributor.publicProfileSlug)
    ? contributor.publicProfileSlug
    : '';
  if (slug) {
    return { href: `/${locale}/u/${encodeURIComponent(slug)}/`, external: false };
  }
  if (contributor?.profileUrl) {
    return { href: contributor.profileUrl, external: true };
  }
  return null;
}

function renderPodiumCard(contributor, copy, ownerLogin, totalCommits, maxCount, track = 'all', locale = 'zh') {
  const name = contributor.displayName || contributor.githubLogin || 'Contributor';
  const login = contributor.observerHandle || contributor.githubLogin || '';
  const isOwner = sameLogin(contributor, ownerLogin);
  const count = getTrackCount(contributor, track);
  const share = track === 'all' ? computeShare(contributor, totalCommits) : Math.round((count / Math.max(1, totalCommits)) * 1000) / 10;
  const barWidth = Math.max(6, Math.min(100, Math.round((count / Math.max(1, maxCount)) * 100)));
  const rankNum = String(contributor.rank || 0).padStart(2, '0');
  const resolvedLink = resolveContributorProfileLink(contributor, locale);
  const tag = resolvedLink ? 'a' : 'div';
  const link = resolvedLink
    ? resolvedLink.external
      ? ` href="${escapeHtml(resolvedLink.href)}" target="_blank" rel="noopener noreferrer"`
      : ` href="${escapeHtml(resolvedLink.href)}"`
    : '';
  const badgesHtml = renderIdentityBadges(contributor, copy, isOwner) || (contributor.rank === 1 ? `<span class="contributor-roster__owner-inline" data-owner="false">${escapeHtml(copy.topPodiumBadge)}</span>` : '');

  return `
    <${tag} class="contributor-roster__podium-card" data-rank="${contributor.rank || 0}"${link}>
      <div class="contributor-roster__podium-shell">
        <div class="contributor-roster__podium-head">
          <span class="contributor-roster__rank"><small>${escapeHtml(copy.rankLabel)}</small>#${rankNum}</span>
          <span class="contributor-roster__badges-row">${badgesHtml}</span>
          ${resolvedLink ? `<span class="contributor-roster__profile-arrow" aria-hidden="true">${iconMarkup('arrow-up-right', { width: 14, height: 14 })}</span>` : ''}
        </div>
        <div class="contributor-roster__podium-person">
          <span class="contributor-roster__avatar contributor-roster__avatar--podium">${renderAvatar(contributor)}</span>
          <span class="contributor-roster__identity">
            <strong>${escapeHtml(name)}</strong>
            ${login ? `<span class="contributor-roster__handle">@${escapeHtml(login)}</span>` : `<span class="contributor-roster__handle">${escapeHtml(copy.siteContributorLabel || 'Site contributor')}</span>`}
          </span>
        </div>
        <div class="contributor-roster__podium-metric">
          <div class="contributor-roster__podium-numbers">
            <strong>${count}</strong>
            <span>${escapeHtml(copy.commitsShort || copy.contributions)}</span>
            <em>${share.toFixed(1)}%</em>
          </div>
          <span class="contributor-roster__bar" aria-hidden="true"><i style="width:${barWidth}%"></i></span>
        </div>
        ${renderBreakdown(contributor, copy)}
      </div>
    </${tag}>
  `;
}

function renderOwner(owner, copy) {
  const name = owner.displayName || owner.githubLogin || 'Site owner';
  const profile = owner.profileUrl || (owner.githubLogin ? `https://github.com/${owner.githubLogin}` : '');
  const body = `
    <div class="contributor-roster__owner-avatar">${renderAvatar(owner)}</div>
    <div class="contributor-roster__owner-copy">
      <span>${escapeHtml(copy.ownerKicker)}</span>
      <h3>${escapeHtml(copy.ownerTitle)}</h3>
      <strong>${escapeHtml(name)} <small>${escapeHtml(copy.ownerBadge)}</small></strong>
      <p>${escapeHtml(copy.ownerRole)}</p>
    </div>
    <div class="contributor-roster__owner-metrics">
      <span><strong>${Number(owner.contributionCount || 0)}</strong>${escapeHtml(copy.contributions)}</span>
      <span><strong>${Number(owner.functionalContributionCount || 0)}</strong>${escapeHtml(copy.functionalContributions)}</span>
    </div>
  `;
  return profile
    ? `<a class="contributor-roster__owner" href="${escapeHtml(profile)}" target="_blank" rel="noopener noreferrer">${body}<span class="contributor-roster__owner-arrow" aria-hidden="true">${iconMarkup('arrow-up-right')}</span></a>`
    : `<div class="contributor-roster__owner">${body}</div>`;
}

function renderContributor(contributor, copy, mode, ownerLogin = '', totalCommits = 0, maxCount = 1, track = 'all', locale = 'zh') {
  const name = contributor.displayName || contributor.githubLogin || 'Contributor';
  const login = contributor.observerHandle || contributor.githubLogin || '';
  const isOwner = mode !== 'entry' && sameLogin(contributor, ownerLogin);
  const count = mode === 'entry' ? Number(contributor.contributionCount || 0) : getTrackCount(contributor, track);
  const barWidth = Math.max(4, Math.min(100, Math.round((count / Math.max(1, maxCount)) * 100)));
  const rank = mode !== 'entry'
    ? `<span class="contributor-roster__rank"><small>${escapeHtml(copy.rankLabel)}</small>#${String(contributor.rank || 0).padStart(2, '0')}</span>`
    : '';
  const subtitle = mode === 'entry'
    ? `${count} ${escapeHtml(copy.commitsShort || copy.contributions)}`
    : login
      ? `@${escapeHtml(login)}`
      : contributor.observerUid
        ? `OBS ${escapeHtml(contributor.observerUid)}`
        : escapeHtml(copy.siteContributorLabel || `${count} ${copy.commitsShort || copy.contributions}`);
  const badgesHtml = mode !== 'entry' ? renderIdentityBadges(contributor, copy, isOwner) : '';
  const compactBreakdown = mode !== 'entry' ? renderBreakdown(contributor, copy, { compact: true }) : '';
  const resolvedLink = resolveContributorProfileLink(contributor, locale);
  const body = `
    ${rank}
    <span class="contributor-roster__avatar">${renderAvatar(contributor)}</span>
    <span class="contributor-roster__identity">
      <strong>${escapeHtml(name)}${badgesHtml ? ` <span class="contributor-roster__inline-badges">${badgesHtml}</span>` : ''}</strong>
      <small>${subtitle}</small>
      ${compactBreakdown}
    </span>
    <span class="contributor-roster__person-count">
      <strong>${count}</strong>
      ${resolvedLink ? `<span class="contributor-roster__profile-arrow" aria-hidden="true">${iconMarkup('arrow-up-right', { width: 13, height: 13 })}</span>` : ''}
    </span>
    ${mode !== 'entry' ? `<span class="contributor-roster__person-track" aria-hidden="true"><i style="width:${barWidth}%"></i></span>` : ''}
  `;
  const tag = resolvedLink ? 'a' : 'div';
  const link = resolvedLink
    ? resolvedLink.external
      ? ` href="${escapeHtml(resolvedLink.href)}" target="_blank" rel="noopener noreferrer"`
      : ` href="${escapeHtml(resolvedLink.href)}"`
    : '';
  return `<${tag} class="contributor-roster__person"${link}>${body}</${tag}>`;
}

function renderLocales(event, copy) {
  return (event.locales || [])
    .map((locale) => `<span class="contributor-roster__locale">${escapeHtml(copy.localeLabels?.[locale] || locale.toUpperCase())}</span>`)
    .join('');
}

function resolveActivityHref(event, locale) {
  if (event.targetPath && String(event.targetPath).startsWith('/')) {
    return { href: `/${locale}${event.targetPath}`, external: false };
  }
  if (event.commitUrl) {
    return { href: event.commitUrl, external: true };
  }
  return null;
}

function renderActivity(event, copy, locale) {
  const isSite = event.source === 'site-contribution';
  const parsed = event.commitKind
    ? { kind: event.commitKind, scope: event.commitScope || '', title: event.summary || '' }
    : parseCommitHeadline(event.summary || '');

  const entryNames = (event.entryIds || [])
    .map((entryId) => copy.areaLabels?.[entryId] || readableEntry(entryId))
    .filter(Boolean);
  const titleText = parsed.title || entryNames.join(' · ') || readableEntry(event.entryId || event.path) || copy.unknownSummary;
  const badgeLabel = (copy.commitKinds && copy.commitKinds[parsed.kind])
    || copy.collectionLabels?.[event.collection]
    || '';
  const name = event.contributor?.displayName || event.contributor?.githubLogin || 'Contributor';
  const shortSha = event.shortSha || (event.commitSha ? String(event.commitSha).slice(0, 7) : '');
  const dest = resolveActivityHref(event, locale);
  const linkMarkup = dest
    ? dest.external
      ? `<a class="contributor-roster__sha" href="${escapeHtml(dest.href)}" target="_blank" rel="noopener noreferrer">${shortSha ? `<code>${escapeHtml(shortSha)}</code>` : escapeHtml(copy.commit)}${iconMarkup('arrow-up-right', { width: 12, height: 12 })}</a>`
      : `<a class="contributor-roster__sha contributor-roster__sha--site" href="${escapeHtml(dest.href)}"><span>${escapeHtml(copy.viewContent || copy.commit)}</span>${iconMarkup('arrow-right', { width: 12, height: 12 })}</a>`
    : '';
  const avatarHtml = event.contributor?.avatarUrl
    ? `<img class="contributor-roster__mini-avatar" src="${escapeHtml(event.contributor.avatarUrl)}" width="24" height="24" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
    : `<span class="contributor-roster__mini-avatar contributor-roster__mini-avatar--text" aria-hidden="true">${escapeHtml(initials(name))}</span>`;

  return `
    <li class="contributor-roster__activity" data-source="${isSite ? 'site' : 'code'}">
      <span class="contributor-roster__timeline-dot" data-kind="${escapeHtml(parsed.kind || 'commit')}" aria-hidden="true"></span>
      <div class="contributor-roster__activity-body">
        <div class="contributor-roster__activity-main">
          <strong>${badgeLabel ? `<span class="contributor-roster__type" data-kind="${escapeHtml(parsed.kind || 'commit')}">${escapeHtml(badgeLabel)}</span>` : ''}${escapeHtml(titleText)}</strong>
          ${event.locales?.length ? `<div class="contributor-roster__locales">${renderLocales(event, copy)}</div>` : ''}
        </div>
        <div class="contributor-roster__activity-meta">
          <span class="contributor-roster__activity-author">${avatarHtml}<span>${escapeHtml(name)}</span><i>·</i><time>${escapeHtml(formatShortDate(event.committedAt, locale))}</time></span>
          ${linkMarkup}
        </div>
      </div>
    </li>
  `;
}

function renderActions(root, copy, totalContributors = 0) {
  const mode = root.dataset.mode || 'summary';
  const repoName = root.dataset.githubRepo || 'LinkTh1rsty/kamitsubaki-wiki-site';
  const fullHref = root.dataset.fullHref || '';
  const fullBtn = mode === 'summary' && fullHref
    ? `<a class="contributor-roster__action contributor-roster__action--primary" href="${escapeHtml(fullHref)}"><span>${escapeHtml(copy.viewFullBoard || copy.topTitle)}${totalContributors > 0 ? ` (${totalContributors})` : ''}</span><span class="contributor-roster__action-icon" aria-hidden="true">${iconMarkup('arrow-right', { width: 14, height: 14 })}</span></a>`
    : '';
  const repoBtn = mode !== 'entry'
    ? `<a class="contributor-roster__action" href="${escapeHtml(`https://github.com/${repoName}`)}" target="_blank" rel="noopener noreferrer">${GITHUB_MARK_SVG}<span>${escapeHtml(copy.viewGithubRepo || 'GitHub')}</span></a>`
    : '';
  return `
    <div class="contributor-roster__actions">
      ${fullBtn}
      <a class="contributor-roster__action ${mode === 'summary' ? '' : 'contributor-roster__action--primary'}" href="${escapeHtml(root.dataset.editHref || root.dataset.guideHref || '#')}"><span>${escapeHtml(copy.joinAction)}</span><span class="contributor-roster__action-icon" aria-hidden="true">${iconMarkup('arrow-up-right', { width: 14, height: 14 })}</span></a>
      <a class="contributor-roster__action" href="${escapeHtml(root.dataset.guideHref || '#')}"><span>${escapeHtml(copy.guideAction)}</span></a>
      ${repoBtn}
    </div>
  `;
}

function renderEmpty(root, copy) {
  return `<div class="contributor-roster__empty"><p>${escapeHtml(copy.empty)}</p>${renderActions(root, copy)}</div>`;
}

function animateRosterNumbers(content) {
  const counters = content.querySelectorAll('.contributor-roster__stats strong, .contributor-roster__owner-metrics strong');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  counters.forEach((counter) => {
    const target = Number(counter.textContent || 0);
    if (!Number.isFinite(target) || target <= 0 || reducedMotion) return;

    const startedAt = performance.now();
    const duration = 420;
    const update = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      counter.textContent = String(Math.round(target * eased));
      if (progress < 1) requestAnimationFrame(update);
    };

    counter.textContent = '0';
    requestAnimationFrame(update);
  });
}

function prepareRosterMotion(content) {
  const sequences = [
    ['.contributor-roster__stats-shell', 0, 0],
    ['.contributor-roster__heatmap', 50, 0],
    ['.contributor-roster__podium-card', 100, 50],
    ['.contributor-roster__section-heading', 170, 0],
    ['.contributor-roster__person', 200, 28],
    ['.contributor-roster__activity', 200, 32],
    ['.contributor-roster__actions', 330, 0],
  ];

  content.dataset.animated = 'false';
  sequences.forEach(([selector, baseDelay, step]) => {
    content.querySelectorAll(selector).forEach((element, index) => {
      element.dataset.rosterAnimate = '';
      element.style.setProperty('--roster-delay', `${Math.min(460, baseDelay + index * step)}ms`);
    });
  });

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    content.dataset.animated = 'true';
    animateRosterNumbers(content);
  };

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
    requestAnimationFrame(start);
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    start();
  }, { threshold: 0.08 });
  observer.observe(content);
}

function renderRoster(root, source, copy, { filterQuery = '', track = 'all', feedFilter = 'all' } = {}) {
  const mode = root.dataset.mode || 'summary';
  const normalized = normalizeContributorData(source, { mode: mode === 'entry' ? 'entry' : 'summary', recentLimit: mode === 'entry' ? 3 : 10 });
  const recentLimit = mode === 'full' ? 24 : mode === 'entry' ? 3 : 6;
  const fullRecentPool = Array.isArray(source.recent) && source.recent.length > 0
    ? source.recent
    : normalized.recent;
  const filteredRecent = mode === 'full' && feedFilter !== 'all'
    ? fullRecentPool.filter((ev) => (feedFilter === 'site' ? ev.source === 'site-contribution' : ev.source !== 'site-contribution'))
    : fullRecentPool;
  const rawRecent = filteredRecent.slice(0, recentLimit);
  const { totals, topContributors } = normalized;
  const locale = root.dataset.locale || 'zh';
  const ownerLogin = root.dataset.ownerLogin || '';

  if (!topContributors.length && !fullRecentPool.length) return renderEmpty(root, copy);

  const totalCommits = Number(totals.contributions || topContributors.reduce((s, p) => s + Number(p.contributionCount || 0), 0));
  const maxCount = Math.max(1, ...topContributors.map((item) => Number(item.contributionCount || 0)));

  if (mode === 'entry') {
    return `
      <div class="contributor-roster__stats" aria-label="${escapeHtml(copy.title)}">
        <div><strong>${Number(totals.contributors || 0)}</strong><span>${escapeHtml(copy.contributors)}</span></div>
        <div><strong>${totalCommits}</strong><span>${escapeHtml(copy.contributions)}</span></div>
      </div>
      <div class="contributor-roster__grid">
        <section class="contributor-roster__section contributor-roster__section--people">
          <div class="contributor-roster__section-heading"><h3>${escapeHtml(copy.topTitle)}</h3><span>${String(topContributors.length).padStart(2, '0')}</span></div>
          <div class="contributor-roster__people">${topContributors.map((item) => renderContributor(item, copy, mode, ownerLogin, totalCommits, maxCount, 'all', locale)).join('')}</div>
        </section>
        <section class="contributor-roster__section contributor-roster__section--activity">
          <div class="contributor-roster__section-heading"><h3>${escapeHtml(copy.recentTitle)}</h3><span>LOG</span></div>
          ${source.recentUnavailable ? `<p>${escapeHtml(copy.recentUnavailable)}</p>` : `<ol class="contributor-roster__recent">${rawRecent.map((event) => renderActivity(event, copy, locale)).join('')}</ol>`}
        </section>
      </div>
      ${renderActions(root, copy, topContributors.length)}
    `;
  }

  const hasSiteData = Number(source.siteContributions || 0) > 0 || Boolean(source.categoryTotals);
  const hasBreakdown = hasSiteData || Number(totals.contentContributions || 0) > 0 || Number(totals.functionalContributions || 0) > 0;
  const metric3Val = hasSiteData
    ? Number(source.siteContributions || 0)
    : hasBreakdown
      ? Number(totals.contentContributions || 0)
      : Number(source.repo?.stars || totals.stars || 0);
  const metric3Label = hasSiteData
    ? (copy.siteContributions || copy.contentContributions)
    : hasBreakdown
      ? copy.contentContributions
      : (copy.repoStars || 'Stars');
  const metric4Val = hasBreakdown
    ? Number(totals.functionalContributions || source.categoryTotals?.code || 0)
    : Number(source.repo?.forks || totals.forks || 0);
  const metric4Label = hasBreakdown ? copy.functionalContributions : (copy.repoForks || 'Forks');

  const trackOrdered = track === 'all'
    ? topContributors
    : topContributors
        .filter((item) => getTrackCount(item, track) > 0)
        .sort((a, b) => getTrackCount(b, track) - getTrackCount(a, track))
        .map((item, idx) => ({ ...item, rank: idx + 1 }));

  const activeTotal = track === 'all'
    ? totalCommits
    : trackOrdered.reduce((s, p) => s + getTrackCount(p, track), 0) || 1;
  const activeMax = Math.max(1, ...trackOrdered.map((item) => getTrackCount(item, track)));

  const podium = track === 'all' ? trackOrdered.slice(0, 3) : [];
  const hasFilter = Boolean(filterQuery.trim()) || track !== 'all';
  let rosterList = mode === 'full' && hasFilter ? [...trackOrdered] : trackOrdered.slice(3);
  if (mode === 'full') {
    const q = filterQuery.trim().toLowerCase();
    if (q) {
      rosterList = rosterList.filter((item) =>
        `${item.displayName || ''} ${item.githubLogin || ''}`.toLowerCase().includes(q),
      );
    }
  } else {
    rosterList = rosterList.slice(0, 8);
  }

  const availableTracks = [
    'all',
    ...(hasBreakdown ? ['entries'] : []),
    ...(topContributors.some((p) => getTrackCount(p, 'articles') > 0) ? ['articles'] : []),
    ...(topContributors.some((p) => getTrackCount(p, 'gallery') > 0) ? ['gallery'] : []),
    ...(topContributors.some((p) => getTrackCount(p, 'community') > 0) ? ['community'] : []),
    ...(hasBreakdown ? ['code'] : []),
  ];

  const trackTabsHtml = mode === 'full' && availableTracks.length > 1
    ? `
      <div class="contributor-roster__tracks" role="tablist" aria-label="${escapeHtml(copy.topTitle)}">
        ${availableTracks.map((id) => {
          const label = copy.trackLabels?.[id] || id;
          const count = id === 'all' ? topContributors.length : topContributors.filter((p) => getTrackCount(p, id) > 0).length;
          return `<button type="button" role="tab" data-ui-custom data-contributor-track="${escapeHtml(id)}" aria-selected="${track === id}"><span>${escapeHtml(label)}</span><small>${count}</small></button>`;
        }).join('')}
      </div>
    `
    : '';

  const filterBar = mode === 'full'
    ? `
      <div class="contributor-roster__toolbar">
        <label class="contributor-roster__search">
          ${iconMarkup('search', { width: 14, height: 14 })}
          <input type="search" data-ui-custom data-contributor-search value="${escapeHtml(filterQuery)}" placeholder="${escapeHtml(copy.searchPlaceholder || '')}" aria-label="${escapeHtml(copy.searchPlaceholder || '')}" />
        </label>
      </div>
      ${trackTabsHtml}
    `
    : '';

  const hasSiteFeed = fullRecentPool.some((ev) => ev.source === 'site-contribution');
  const feedFilterHtml = mode === 'full' && hasSiteFeed
    ? `
      <div class="contributor-roster__feed-filter" role="group">
        ${['all', 'site', 'code'].map((key) => `<button type="button" data-ui-custom data-contributor-feed="${key}" aria-pressed="${feedFilter === key}">${escapeHtml(copy.feedFilters?.[key] || key)}</button>`).join('')}
      </div>
    `
    : '';

  // Keep owner reference available if there are fewer than 1 podium contributors
  const ownerFallback = !podium.length && track === 'all' && ownerLogin ? renderOwner({
    displayName: ownerLogin,
    githubLogin: ownerLogin,
    profileUrl: `https://github.com/${ownerLogin}`,
  }, copy) : '';

  return `
    <div class="contributor-roster__stats-shell">
      <div class="contributor-roster__stats" aria-label="${escapeHtml(copy.title)}">
        <div><strong>${Number(totals.contributors || topContributors.length)}</strong><span>${escapeHtml(copy.contributors)}</span></div>
        <div><strong>${totalCommits}</strong><span>${escapeHtml(copy.contributions)}</span></div>
        <div><strong>${metric3Val}</strong><span>${escapeHtml(metric3Label)}</span></div>
        <div><strong>${metric4Val}</strong><span>${escapeHtml(metric4Label)}</span></div>
      </div>
      ${renderSpectrumBar(topContributors, totalCommits, copy, source.categoryTotals || null)}
    </div>

    ${renderActivityHeatmap(source, copy)}

    ${podium.length ? `
      <div class="contributor-roster__podium">
        ${podium.map((person) => renderPodiumCard(person, copy, ownerLogin, activeTotal, activeMax, track, locale)).join('')}
      </div>
    ` : ownerFallback}

    <div class="contributor-roster__grid">
      <section class="contributor-roster__section contributor-roster__section--people">
        <div class="contributor-roster__section-heading">
          <h3>${escapeHtml(copy.topTitle)}</h3>
          <span>${String(trackOrdered.length).padStart(2, '0')}</span>
        </div>
        ${filterBar}
        ${rosterList.length
          ? `<div class="contributor-roster__people">${rosterList.map((item) => renderContributor(item, copy, mode, ownerLogin, activeTotal, activeMax, track, locale)).join('')}</div>`
          : `<p class="contributor-roster__no-match">${escapeHtml(copy.noFilterMatch || copy.empty)}</p>`
        }
      </section>
      <section class="contributor-roster__section contributor-roster__section--activity">
        <div class="contributor-roster__section-heading">
          <h3>${escapeHtml(copy.recentTitle)}</h3>
          ${feedFilterHtml || `<span>${escapeHtml(source.repo?.defaultBranch || 'MAIN').toUpperCase()}</span>`}
        </div>
        ${source.recentUnavailable || !rawRecent.length
          ? `<p class="contributor-roster__no-match">${escapeHtml(copy.recentUnavailable)}</p>`
          : `<ol class="contributor-roster__recent">${rawRecent.map((event) => renderActivity(event, copy, locale)).join('')}</ol>`
        }
      </section>
    </div>
    ${renderActions(root, copy, topContributors.length)}
  `;
}

function renderError(root, state, content, copy) {
  state.hidden = false;
  state.innerHTML = `<span>${escapeHtml(copy.error)}</span><button class="context-action" type="button" data-contributor-retry>${escapeHtml(copy.retry)}</button>`;
  content.innerHTML = renderActions(root, copy);
  content.hidden = false;
  state.querySelector('[data-contributor-retry]')?.addEventListener('click', () => {
    delete root.dataset.contributorRosterStatus;
    setLoadingStatus(state, copy.loading);
    loadRoster(root, true);
  });
}

function renderDayHovercardContent({ date, count, commits, loading = false, htmlUrl = '', copy, locale = 'zh' }) {
  const countLabel = (copy.heatmapDayCount || '{count} commits').replace('{count}', String(count));
  const head = `
    <div class="contributor-roster__hm-card-head">
      <time>${escapeHtml(date)}</time>
      <span class="contributor-roster__hm-card-badge">${escapeHtml(countLabel)}</span>
    </div>
  `;

  if (loading) {
    return `${head}<div class="contributor-roster__hm-card-loading"><i></i><span>${escapeHtml(copy.heatmapDayLoading || 'Loading…')}</span></div>`;
  }

  const { authors, commits: list } = summarizeDayCommits(commits || []);
  const authorsHtml = authors.length
    ? `
      <div class="contributor-roster__hm-authors">
        ${authors.slice(0, 5).map((author) => `
          <span class="contributor-roster__hm-author">
            ${author.avatarUrl
              ? `<img src="${escapeHtml(author.avatarUrl)}" width="20" height="20" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
              : `<em>${escapeHtml(initials(author.displayName))}</em>`}
            <span>${escapeHtml(author.displayName)}</span>
            ${authors.length > 1 || author.count > 1 ? `<b>×${author.count}</b>` : ''}
          </span>
        `).join('')}
      </div>
    `
    : '';

  const previewLimit = 4;
  const shown = list.slice(0, previewLimit);
  const commitsHtml = shown.length
    ? `
      <ul class="contributor-roster__hm-commits">
        ${shown.map((event) => {
          const parsed = event.commitKind
            ? { kind: event.commitKind, title: event.summary || '' }
            : parseCommitHeadline(event.summary || '');
          const kindLabel = (copy.commitKinds && copy.commitKinds[parsed.kind]) || '';
          const title = parsed.title || event.summary || copy.unknownSummary || 'Commit';
          const shortSha = event.shortSha || (event.commitSha ? String(event.commitSha).slice(0, 7) : '');
          const dest = resolveActivityHref(event, locale);
          const actionMarkup = dest
            ? dest.external
              ? `<a href="${escapeHtml(dest.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(shortSha || copy.commit || 'GitHub')}</a>`
              : `<a href="${escapeHtml(dest.href)}">${escapeHtml(copy.viewContent || '查看')}</a>`
            : shortSha ? `<code>${escapeHtml(shortSha)}</code>` : '';
          return `
            <li>
              <span class="contributor-roster__hm-commit-title">
                ${kindLabel ? `<i data-kind="${escapeHtml(parsed.kind || 'commit')}">${escapeHtml(kindLabel)}</i>` : ''}
                <span>${escapeHtml(title)}</span>
              </span>
              ${actionMarkup}
            </li>
          `;
        }).join('')}
      </ul>
    `
    : `<p class="contributor-roster__hm-card-empty">${escapeHtml(copy.heatmapDayEmpty || '')}</p>`;

  const remaining = Math.max(0, Number(count || list.length) - shown.length);
  const restText = remaining > 0 ? (copy.heatmapDayRest || '+{n} more').replace('{n}', String(remaining)) : '';
  const footHtml = htmlUrl
    ? `
      <div class="contributor-roster__hm-card-foot">
        ${restText ? `<span>${escapeHtml(restText)}</span>` : '<span></span>'}
        <a href="${escapeHtml(htmlUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(copy.heatmapDayMore || 'View on GitHub')} ${iconMarkup('arrow-up-right', { width: 11, height: 11 })}</a>
      </div>
    `
    : '';

  return `${head}${authorsHtml}${commitsHtml}${footHtml}`;
}

function bindHeatmapTooltip(root, source, copy) {
  const host = root.querySelector('[data-heatmap-root]');
  if (!host) return;
  const core = host.querySelector('.contributor-roster__heatmap-core');
  const scrollWrap = host.querySelector('[data-heatmap-scroll]');
  const tip = host.querySelector('[data-heatmap-tip]');
  if (!core || !tip) return;

  if (scrollWrap && scrollWrap.scrollWidth > scrollWrap.clientWidth) {
    scrollWrap.scrollLeft = scrollWrap.scrollWidth;
  }

  const repoName = source?.repo?.fullName || root.dataset.githubRepo || 'LinkTh1rsty/kamitsubaki-wiki-site';
  const apiBase = root.dataset.apiBase || '';
  const locale = root.dataset.locale || 'zh';
  const knownAuthorsByLogin = new Map();
  for (const person of source?.topContributors || []) {
    const login = String(person?.githubLogin || '').trim().toLowerCase();
    if (login) knownAuthorsByLogin.set(login, person);
  }
  const dayIndex = indexCommitsByDate(source?.recent || []);
  const fetchedDays = new Map();

  let activeCell = null;
  let pinnedCell = null;
  let hideTimer = 0;
  let fetchTimer = 0;
  let requestSeq = 0;

  const clearTimers = () => {
    if (hideTimer) { window.clearTimeout(hideTimer); hideTimer = 0; }
    if (fetchTimer) { window.clearTimeout(fetchTimer); fetchTimer = 0; }
  };

  const positionCard = (cell) => {
    const coreRect = core.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const tipWidth = tip.offsetWidth || 160;
    const tipHeight = tip.offsetHeight || 32;
    const rawLeft = cellRect.left - coreRect.left + cellRect.width / 2 - tipWidth / 2;
    const clampedLeft = Math.max(8, Math.min(rawLeft, coreRect.width - tipWidth - 8));
    const aboveTop = cellRect.top - coreRect.top - tipHeight - 10;
    const belowTop = cellRect.bottom - coreRect.top + 10;
    const hasViewportRoomAbove = cellRect.top - tipHeight - 14 >= 84;
    const hasViewportRoomBelow = cellRect.bottom + tipHeight + 14 <= window.innerHeight - 12;
    const finalTop = hasViewportRoomAbove || !hasViewportRoomBelow ? aboveTop : belowTop;
    tip.style.left = `${clampedLeft}px`;
    tip.style.top = `${finalTop}px`;
  };

  const hideNow = () => {
    clearTimers();
    activeCell?.classList.remove('is-active');
    activeCell = null;
    pinnedCell = null;
    tip.hidden = true;
    tip.dataset.rich = 'false';
  };

  const scheduleHide = () => {
    if (pinnedCell) return;
    if (hideTimer) window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hideNow, 180);
  };

  const showCell = (cell, { pin = false } = {}) => {
    clearTimers();
    if (activeCell && activeCell !== cell) activeCell.classList.remove('is-active');
    activeCell = cell;
    activeCell.classList.add('is-active');
    if (pin) pinnedCell = cell;

    const date = cell.getAttribute('data-date') || '';
    const count = Number(cell.getAttribute('data-count') || 0);
    const simpleText = cell.getAttribute('data-tip') || '';
    if (!date) return;

    if (count <= 0) {
      tip.dataset.rich = 'false';
      tip.textContent = simpleText;
      tip.hidden = false;
      positionCard(cell);
      return;
    }

    const since = `${date}T00:00:00Z`;
    const until = `${date}T23:59:59Z`;
    const dayGithubUrl = `https://github.com/${repoName}/commits?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`;

    tip.dataset.rich = 'true';
    const localDay = fetchedDays.get(date);
    const indexedCommits = dayIndex.get(date) || [];

    if (localDay) {
      tip.innerHTML = renderDayHovercardContent({ date, count, commits: localDay.commits, htmlUrl: localDay.htmlUrl || dayGithubUrl, copy, locale });
      tip.hidden = false;
      positionCard(cell);
      return;
    }

    if (indexedCommits.length >= Math.min(count, 4)) {
      tip.innerHTML = renderDayHovercardContent({ date, count, commits: indexedCommits, htmlUrl: dayGithubUrl, copy, locale });
      tip.hidden = false;
      positionCard(cell);
      return;
    }

    // Show immediate loading card (or partial indexed commits) and debounce remote GitHub fetch
    tip.innerHTML = indexedCommits.length > 0
      ? renderDayHovercardContent({ date, count, commits: indexedCommits, htmlUrl: dayGithubUrl, copy, locale })
      : renderDayHovercardContent({ date, count, commits: [], loading: true, htmlUrl: dayGithubUrl, copy, locale });
    tip.hidden = false;
    positionCard(cell);

    const seq = ++requestSeq;
    fetchTimer = window.setTimeout(async () => {
      const effectiveApiBase = ['127.0.0.1', 'localhost'].includes(window.location.hostname)
        ? apiBase
        : apiBase;
      let result = await fetchOfficialDayCommits({
        repo: repoName,
        apiBase: effectiveApiBase,
        date,
        storage: githubStorage,
        knownAuthorsByLogin,
      });
      if (!result && ['127.0.0.1', 'localhost'].includes(window.location.hostname)) {
        result = await fetchOfficialDayCommits({
          repo: repoName,
          apiBase: window.location.origin,
          date,
          storage: githubStorage,
          knownAuthorsByLogin,
        });
      }
      if (result) fetchedDays.set(date, result);
      if (seq !== requestSeq || activeCell !== cell || tip.hidden) return;
      const commits = result?.commits?.length ? result.commits : indexedCommits;
      tip.innerHTML = renderDayHovercardContent({
        date,
        count,
        commits,
        htmlUrl: result?.htmlUrl || dayGithubUrl,
        copy,
        locale,
      });
      positionCard(cell);
    }, pin ? 0 : 140);
  };

  core.addEventListener('pointerover', (event) => {
    if (event.target?.closest?.('[data-heatmap-tip]')) {
      if (hideTimer) { window.clearTimeout(hideTimer); hideTimer = 0; }
      return;
    }
    const cell = event.target?.closest?.('.contributor-roster__hm-cell');
    if (cell && (!pinnedCell || pinnedCell === cell)) showCell(cell);
  });

  core.addEventListener('pointerout', (event) => {
    const next = event.relatedTarget;
    if (next?.closest?.('.contributor-roster__hm-cell') || next?.closest?.('[data-heatmap-tip]')) return;
    scheduleHide();
  });

  core.addEventListener('click', (event) => {
    const cell = event.target?.closest?.('.contributor-roster__hm-cell');
    if (!cell) return;
    const count = Number(cell.getAttribute('data-count') || 0);
    if (count <= 0) return;
    if (pinnedCell === cell) {
      hideNow();
    } else {
      showCell(cell, { pin: true });
    }
  });

  core.addEventListener('focusin', (event) => {
    const cell = event.target?.closest?.('.contributor-roster__hm-cell');
    if (cell) showCell(cell);
  });

  core.addEventListener('focusout', (event) => {
    if (event.relatedTarget?.closest?.('[data-heatmap-tip]')) return;
    scheduleHide();
  });

  document.addEventListener('click', (event) => {
    if (!pinnedCell) return;
    if (event.target?.closest?.('[data-heatmap-root]')) return;
    hideNow();
  });

  core.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !tip.hidden) hideNow();
  });
}

function bindInteractiveControls(root, source, copy, stateRef) {
  const repoSlot = root.querySelector('[data-contributor-repo]');
  const refreshBtn = repoSlot?.querySelector('[data-contributor-refresh]');
  refreshBtn?.addEventListener('click', () => {
    refreshBtn.classList.add('is-spinning');
    delete root.dataset.contributorRosterStatus;
    loadRoster(root, true);
  });

  bindHeatmapTooltip(root, source, copy);

  const content = root.querySelector('[data-contributor-content]');
  if (!content || root.dataset.mode !== 'full') return;

  const rerender = () => {
    const activeSearch = content.querySelector('[data-contributor-search]');
    const selectionStart = activeSearch?.selectionStart ?? null;
    content.innerHTML = renderRoster(root, source, copy, stateRef);
    content.dataset.animated = 'true';
    bindInteractiveControls(root, source, copy, stateRef);
    if (selectionStart !== null) {
      const nextSearch = content.querySelector('[data-contributor-search]');
      if (nextSearch) {
        nextSearch.focus({ preventScroll: true });
        try { nextSearch.setSelectionRange(selectionStart, selectionStart); } catch { /* ignore */ }
      }
    }
  };

  content.querySelector('[data-contributor-search]')?.addEventListener('input', (event) => {
    stateRef.filterQuery = event.target.value || '';
    rerender();
  });

  content.querySelectorAll('[data-contributor-track]').forEach((button) => {
    button.addEventListener('click', () => {
      const nextTrack = button.dataset.contributorTrack || 'all';
      if (stateRef.track === nextTrack) return;
      stateRef.track = nextTrack;
      rerender();
    });
  });

  content.querySelectorAll('[data-contributor-feed]').forEach((button) => {
    button.addEventListener('click', () => {
      const nextFeed = button.dataset.contributorFeed || 'all';
      if (stateRef.feedFilter === nextFeed) return;
      stateRef.feedFilter = nextFeed;
      rerender();
    });
  });
}

async function fetchSummarySources(root, summaryUrl, { force = false } = {}) {
  const repo = root.dataset.githubRepo || 'LinkTh1rsty/kamitsubaki-wiki-site';
  const backendGithubUrl = new URL('/api/contributors/github', root.dataset.apiBase);
  backendGithubUrl.searchParams.set('topLimit', '50');
  backendGithubUrl.searchParams.set('recentLimit', '24');

  const isLocalPreview = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  const [backendOutcome, backendGithubOutcome, directGithubOutcome] = await Promise.allSettled([
    contributorClient.load(summaryUrl, { force }),
    contributorClient.load(backendGithubUrl, { force }),
    fetchOfficialGithubSnapshot({ repo, storage: githubStorage, force, perPage: 50, commitsLimit: 24 }),
  ]);

  let backendData = backendOutcome.status === 'fulfilled' ? backendOutcome.value.data : null;
  let githubData = (backendGithubOutcome.status === 'fulfilled' && backendGithubOutcome.value.data?.source === 'github-official-api')
    ? backendGithubOutcome.value.data
    : directGithubOutcome.status === 'fulfilled'
      ? directGithubOutcome.value.data
      : null;
  let stale = Boolean(
    (backendData && backendOutcome.status === 'fulfilled' && backendOutcome.value.stale && !githubData)
    || (!backendData && githubData && directGithubOutcome.status === 'fulfilled' && directGithubOutcome.value.stale && backendGithubOutcome.status !== 'fulfilled'),
  );

  // When previewing locally without live official GitHub API reachability, enrich from local preview origin
  if (!githubData && isLocalPreview) {
    try {
      const localUrl = new URL('/api/contributors/github', window.location.origin);
      localUrl.searchParams.set('topLimit', '50');
      localUrl.searchParams.set('recentLimit', '24');
      const localResult = await contributorClient.load(localUrl, { force });
      if (localResult.data?.source === 'github-official-api') {
        githubData = localResult.data;
        stale = false;
      }
    } catch { /* Optional local preview endpoint */ }
  }

  const merged = mergeContributorSources(githubData, backendData);
  if (!merged) {
    throw (backendOutcome.status === 'rejected' ? backendOutcome.reason : null)
      || (directGithubOutcome.status === 'rejected' ? directGithubOutcome.reason : null)
      || new Error('Contributor sources unavailable');
  }
  return { data: merged, stale };
}

async function loadRoster(root, force = false) {
  const status = root.dataset.contributorRosterStatus;
  if (status === 'loading' || status === 'loaded') return;

  const mode = root.dataset.mode || 'summary';
  const copy = JSON.parse(root.dataset.copy || '{}');
  const state = root.querySelector('[data-contributor-state]');
  const content = root.querySelector('[data-contributor-content]');
  const repoSlot = root.querySelector('[data-contributor-repo]');
  const repoName = root.dataset.githubRepo || 'LinkTh1rsty/kamitsubaki-wiki-site';
  if (!root.dataset.apiBase || !state || !content) return;

  root.dataset.contributorRosterStatus = 'loading';
  state.hidden = false;
  setLoadingStatus(state, copy.loading);
  content.hidden = true;

  const url = new URL(mode === 'entry' ? '/api/contributors/entry' : '/api/contributors/summary', root.dataset.apiBase);
  if (mode === 'entry') {
    url.searchParams.set('collection', root.dataset.collection || '');
    url.searchParams.set('entryId', root.dataset.entryId || '');
  } else {
    url.searchParams.set('topLimit', '60');
    url.searchParams.set('recentLimit', '40');
  }

  const uiState = { filterQuery: '', track: 'all', feedFilter: 'all' };
  const previous = contributorClient.peek(url);
  if (previous) {
    if (repoSlot) repoSlot.innerHTML = renderRepoBadge(previous.data, repoName, copy, { stale: previous.stale });
    content.innerHTML = renderRoster(root, previous.data, copy, uiState);
    content.hidden = false;
    state.hidden = true;
    bindInteractiveControls(root, previous.data, copy, uiState);
  }

  try {
    const result = mode === 'entry'
      ? await contributorClient.load(url, { force })
      : await fetchSummarySources(root, url, { force });

    if (repoSlot) {
      repoSlot.innerHTML = renderRepoBadge(result.data, repoName, copy, { stale: result.stale });
    }
    if (!previous || JSON.stringify(previous.data) !== JSON.stringify(result.data)) {
      content.innerHTML = renderRoster(root, result.data, copy, uiState);
      prepareRosterMotion(content);
    }
    bindInteractiveControls(root, result.data, copy, uiState);
    content.hidden = false;
    state.hidden = !result.stale;

    // If GitHub stats/commit_activity returned 202 Accepted on first cold fetch, retry once in background and smoothly upgrade heatmap
    if (mode !== 'entry' && !result.data.activityCalendar) {
      window.setTimeout(async () => {
        if (!root.isConnected) return;
        try {
          const calendar = await fetchOfficialActivityCalendar({ repo: repoName, retryAcceptedMs: 2200 });
          if (!calendar || !root.isConnected) return;
          result.data.activityCalendar = calendar;
          const existing = content.querySelector('[data-heatmap-root]');
          if (existing) {
            const holder = document.createElement('div');
            holder.innerHTML = renderActivityHeatmap(result.data, copy);
            const upgraded = holder.firstElementChild;
            if (upgraded) {
              existing.replaceWith(upgraded);
              bindHeatmapTooltip(root, result.data, copy);
            }
          }
        } catch { /* Keep fallback heatmap quietly */ }
      }, 1800);
    }
    if (result.stale) {
      state.innerHTML = `<span>${escapeHtml(copy.cached)}</span><button class="context-action" type="button" data-contributor-retry>${escapeHtml(copy.retry)}</button>`;
      state.querySelector('[data-contributor-retry]')?.addEventListener('click', () => {
        delete root.dataset.contributorRosterStatus;
        loadRoster(root, true);
      });
    }
    root.dataset.contributorRosterStatus = 'loaded';
  } catch {
    root.dataset.contributorRosterStatus = 'error';
    renderError(root, state, content, copy);
  }
}

function initializeContributorRosters() {
  for (const root of document.querySelectorAll('[data-contributor-roster]')) loadRoster(root);
}

initializeContributorRosters();
document.addEventListener('astro:page-load', initializeContributorRosters);
