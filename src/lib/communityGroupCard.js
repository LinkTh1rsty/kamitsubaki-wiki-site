import {safeDisplayName} from './communityLocationFormat.mjs';
import { siQq, siDiscord, siLine, siTelegram } from 'simple-icons';
import { groupPlatformLabel, validateGroupCredentials, safeGroupHttps } from './communityGroupsSchema.mjs';
import { communityGroupsCopy, groupText, groupUsesOriginal } from './communityGroupsCopy.mjs';
import { iconMarkup } from './icons.mjs';

const brands = {qq: siQq, discord: siDiscord, line: siLine, telegram: siTelegram};

export function groupElement(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function groupButton(text) {
  const button = groupElement('button', text, 'workspace-button dui-btn dui-btn-ghost');
  button.type = 'button';
  button.dataset.uiKit = '';
  return button;
}

export function communityGroupCard(group, {locale, onReport} = {}) {
  const c = communityGroupsCopy(locale);
  const text = field => groupText(field, group, locale);
  const card = groupElement('article', null, 'nearby-group-card');
  const head = groupElement('header', null, 'nearby-group-card-head');
  const platform = groupPlatformLabel(group.platform, c.other);
  const name = text('name');
  const avatar = groupElement('span', null, 'nearby-group-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const brand = brands[group.platform];
  avatar.insertAdjacentHTML('beforeend', brand
    ? `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="${brand.path}"></path></svg>`
    : iconMarkup(group.platform === 'kook' ? 'network' : 'message-circle', {width: 14, height: 14}));
  avatar.append(groupElement('strong', [...name][0] || '?'));
  const avatarUrl = safeGroupHttps(group.avatarUrl);
  if (avatarUrl) {
    const image = groupElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => image.remove();
    image.src = avatarUrl;
    avatar.append(image);
  }
  const title = groupElement('div', null, 'nearby-group-card-title');
  title.append(groupElement('small', platform), groupElement('h3', name || c.name));
  head.append(avatar, title);
  const location = group.city || group.subdivision;
  if (location) head.append(groupElement('span', location, 'nearby-group-chip'));
  card.append(head);
  if (text('summary')) card.append(groupElement('p', text('summary')));
  const tags = groupElement('div', null, 'nearby-groups-controls');
  for (const label of [c[group.joinMode], ...(group.tags || []).map(tag => c[tag])].filter(Boolean)) {
    tags.append(groupElement('span', label, 'nearby-group-chip'));
  }
  if (['name', 'summary', 'joinPrompt'].some(field => groupUsesOriginal(field, group, locale)) && group.sourceLocale) {
    const language = safeDisplayName(group.sourceLocale, locale, 'language');
    tags.append(groupElement('span', c.original + ' · ' + language, 'nearby-group-chip'));
  }
  card.append(tags);
  if (text('joinPrompt')) card.append(groupElement('p', text('joinPrompt')));
  if (group.staleHint) card.append(groupElement('p', c.stale, 'nearby-group-stale'));
  if (!onReport) return card;

  const actions = groupElement('div', null, 'nearby-groups-controls');
  const feedback = groupElement('span');
  feedback.setAttribute('role', 'status');
  let credentials;
  try { credentials = validateGroupCredentials(group.platform, group.groupCode, group.inviteUrl); } catch {}
  if (credentials?.groupCode) {
    const copy = groupButton(credentials.groupCode);
    copy.setAttribute('aria-label', c.copyCode + ' ' + credentials.groupCode);
    copy.title = c.copyCode;
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(credentials.groupCode); feedback.textContent = c.copied; }
      catch { feedback.textContent = c.error; }
    });
    actions.append(copy);
  }
  if (credentials?.inviteUrl) {
    const invite = groupElement('a', c.invite, 'workspace-button dui-btn dui-btn-ghost');
    invite.href = credentials.inviteUrl;
    invite.target = '_blank';
    invite.rel = 'noopener noreferrer';
    actions.append(invite);
  }
  const report = groupButton(c.report);
  report.addEventListener('click', () => onReport(group, feedback));
  const edit = groupElement('a', c.edit, 'workspace-button dui-btn dui-btn-ghost');
  edit.dataset.uiKit = '';
  edit.href = `/${locale}/community/groups/apply/?group=${encodeURIComponent(group.id)}`;
  actions.append(report, edit, feedback);
  card.append(actions);
  return card;
}
