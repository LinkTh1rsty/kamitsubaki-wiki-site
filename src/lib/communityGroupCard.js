import mapRegionNames from '../data/community-group-map-names.json' with {type: 'json'};
import {safeDisplayName} from './communityLocationFormat.mjs';
import { siQq, siDiscord, siLine, siTelegram } from 'simple-icons';
import { groupPlatformLabel, validateGroupCredentials } from './communityGroupsSchema.mjs';
import { resolveGroupAvatarUrl } from './communityGroupsShare.mjs';
import { communityGroupRegionNames, communityGroupsCopy, groupText, groupUsesOriginal } from './communityGroupsCopy.mjs';
import { convertChineseValue } from './traditionalChinese.mjs';
import { iconMarkup } from './icons.mjs';

const brands = {qq: siQq, discord: siDiscord, line: siLine, telegram: siTelegram};
const sizeKeys = {s: 'sizeS', m: 'sizeM', l: 'sizeL'};
const subdivisionMap = new Map(mapRegionNames.map(entry => [entry.code, entry]));

function localizeSubdivision(group, locale) {
  const code = group.subdivisionCode || '';
  const entry = code ? subdivisionMap.get(code) : null;
  if (entry) {
    if (locale === 'en') return entry.en || entry.native;
    if (code.startsWith('CN-') || locale.startsWith('zh')) return convertChineseValue(entry.native, locale);
    return entry.native;
  }
  return group.subdivision || '';
}

function samePlace(a, b) {
  const clean = s => String(s || '').trim().toLowerCase().replace(/(特别行政区|自治区|省|市|都|府|県|县)$/u, '');
  if (!a || !b) return false;
  if (clean(a) === clean(b)) return true;
  const entry = [...subdivisionMap.values()].find(item => clean(item.native) === clean(a) || clean(item.en) === clean(a));
  return Boolean(entry && (clean(entry.native) === clean(b) || clean(entry.en) === clean(b)));
}

export function formatCommunityGroupLocation(group, locale) {
  return formatCardLocation(group, locale, communityGroupsCopy(locale)).join(' · ');
}

function formatCardLocation(group, locale, c) {
  if (group.scope === 'online' || !group.country) return [c.crossRegion || c.online];
  const regionName = communityGroupRegionNames(locale);
  const subdivision = localizeSubdivision(group, locale);
  const city = group.city && !samePlace(subdivision, group.city) ? group.city : '';
  const parts = [subdivision, city].filter(Boolean);
  if (!parts.length && group.country) return [regionName(group.country)];
  if (group.country && !['CN', 'HK', 'MO', 'TW'].includes(group.country)) {
    const countryLabel = regionName(group.country);
    if (countryLabel && !samePlace(countryLabel, parts[0])) return [countryLabel, ...parts];
  }
  return parts;
}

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

function platformIconMarkup(platform) {
  const brand = brands[platform];
  return brand
    ? `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="${brand.path}"></path></svg>`
    : iconMarkup(platform === 'kook' ? 'network' : 'message-circle', {width: 13, height: 13});
}

function formatVerifiedDate(iso, locale) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale || 'zh', {year: 'numeric', month: '2-digit', day: '2-digit'}).format(date);
  } catch {
    return String(iso).slice(0, 10);
  }
}

export function communityGroupCard(group, {locale, onReport, preview = false} = {}) {
  const c = communityGroupsCopy(locale);
  const text = field => groupText(field, group, locale);
  const card = groupElement('article', null, 'nearby-group-card');
  const head = groupElement('header', null, 'nearby-group-card-head');
  const platform = groupPlatformLabel(group.platform, c.other);
  const name = text('name');
  const avatar = groupElement('span', null, 'nearby-group-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  avatar.dataset.platform = group.platform || 'other';
  avatar.append(groupElement('strong', [...name][0] || '?'));
  const avatarUrl = resolveGroupAvatarUrl(group);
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
  const platformLine = groupElement('small', null, 'nearby-group-platform-line');
  platformLine.insertAdjacentHTML('beforeend', platformIconMarkup(group.platform));
  platformLine.append(groupElement('span', platform));
  const locationParts = formatCardLocation(group, locale, c);
  if (locationParts.length) {
    platformLine.append(groupElement('span', '·', 'nearby-group-sep'), groupElement('span', locationParts.join(' · '), 'nearby-group-loc'));
  }
  title.append(platformLine, groupElement('h3', name || c.name));
  head.append(avatar, title);
  card.append(head);

  if (text('summary')) {
    card.append(groupElement('p', text('summary'), 'nearby-group-summary'));
  }

  const tags = groupElement('div', null, 'nearby-group-tags');
  const sizeLabel = group.sizeTier && sizeKeys[group.sizeTier] ? c[sizeKeys[group.sizeTier]] : '';
  const chipLabels = [c[group.joinMode], sizeLabel, ...(group.tags || []).map(tag => c[tag] || tag)].filter(Boolean);
  for (const label of chipLabels) {
    tags.append(groupElement('span', label, 'nearby-group-chip'));
  }
  if (['name', 'summary', 'joinPrompt'].some(field => groupUsesOriginal(field, group, locale)) && group.sourceLocale) {
    const language = safeDisplayName(group.sourceLocale, locale, 'language');
    tags.append(groupElement('span', c.original + ' · ' + language, 'nearby-group-chip'));
  }
  if (tags.children.length) card.append(tags);

  if (text('joinPrompt')) {
    const promptBox = groupElement('p', null, 'nearby-group-prompt');
    promptBox.append(groupElement('strong', c.joinPromptLabel + '：'), document.createTextNode(text('joinPrompt')));
    card.append(promptBox);
  }

  if (group.staleHint) {
    card.append(groupElement('p', c.stale, 'nearby-group-stale'));
  }

  let credentials;
  try { credentials = validateGroupCredentials(group.platform, group.groupCode, group.inviteUrl); } catch {}
  if (!onReport && !preview) return card;

  const primaryActions = groupElement('div', null, 'nearby-group-primary-actions');
  const feedback = groupElement('span', '', 'nearby-group-feedback');
  feedback.setAttribute('role', 'status');

  if (credentials?.inviteUrl) {
    const invite = groupElement('a', c.invite + ' ↗', 'workspace-button dui-btn dui-btn-primary nearby-group-join-btn');
    invite.dataset.uiKit = '';
    invite.dataset.tone = 'primary';
    invite.href = credentials.inviteUrl;
    invite.target = '_blank';
    invite.rel = 'noopener noreferrer';
    if (preview) {
      invite.setAttribute('aria-disabled', 'true');
      invite.addEventListener('click', event => event.preventDefault());
    }
    primaryActions.append(invite);
  }

  if (credentials?.groupCode) {
    const copy = groupButton('');
    copy.classList.add('nearby-group-code-btn');
    const codeText = groupElement('code', credentials.groupCode);
    const copyHint = groupElement('span', c.copyCode, 'nearby-group-copy-hint');
    copy.append(codeText, copyHint);
    copy.setAttribute('aria-label', c.copyCode + ' ' + credentials.groupCode);
    copy.title = c.copyCode;
    if (!preview) {
      let resetTimer;
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(credentials.groupCode);
          feedback.textContent = c.copied;
          copy.dataset.copied = 'true';
          copyHint.textContent = '✓ ' + c.copied;
          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            delete copy.dataset.copied;
            copyHint.textContent = c.copyCode;
            if (feedback.textContent === c.copied) feedback.textContent = '';
          }, 1800);
        } catch {
          feedback.textContent = c.error;
        }
      });
    } else {
      copy.disabled = true;
    }
    primaryActions.append(copy);
  }

  if (primaryActions.children.length) card.append(primaryActions);
  if (!onReport) return card;

  const footer = groupElement('footer', null, 'nearby-group-footer');
  const verifiedText = formatVerifiedDate(group.verifiedAt, locale);
  if (verifiedText) {
    footer.append(groupElement('span', c.verifiedOn.replace('{date}', verifiedText), 'nearby-group-verified'));
  }
  const secondary = groupElement('div', null, 'nearby-group-secondary-actions');
  const report = groupElement('button', c.report, 'nearby-group-text-action');
  report.type = 'button';
  report.addEventListener('click', () => onReport(group, feedback));
  const edit = groupElement('a', c.edit, 'nearby-group-text-action');
  edit.href = `/${locale}/community/groups/apply/?group=${encodeURIComponent(group.id)}`;
  secondary.append(report, edit);
  footer.append(secondary, feedback);
  card.append(footer);
  return card;
}
