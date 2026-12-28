import mapRegionNames from '../data/community-group-map-names.json' with {type: 'json'};
import {safeDisplayName} from './communityLocationFormat.mjs';
import { siQq, siDiscord, siLine, siTelegram } from 'simple-icons';
import { groupPlatformLabel, validateGroupCredentials } from './communityGroupsSchema.mjs';
import { resolveGroupAvatarUrl } from './communityGroupsShare.mjs';
import { communityGroupRegionNames, communityGroupsCopy, groupText, groupUsesOriginal } from './communityGroupsCopy.mjs';
import { convertChineseValue } from './traditionalChinese.mjs';
import { createIcon, iconMarkup } from './icons.mjs';

const brands = {qq: siQq, discord: siDiscord, line: siLine, telegram: siTelegram};
const sizeKeys = {s: 'sizeS', m: 'sizeM', l: 'sizeL'};
const subdivisionMap = new Map(mapRegionNames.map(entry => [entry.code, entry]));
const boundMenuDocs = new WeakSet();

function closeGroupCardMenus(ownerDoc, exceptWrap = null) {
  if (!ownerDoc) return;
  for (const wrap of ownerDoc.querySelectorAll('.nearby-group-more-wrap[data-open="true"]')) {
    if (wrap === exceptWrap) continue;
    wrap.removeAttribute('data-open');
    const btn = wrap.querySelector('.nearby-group-more-btn');
    const menu = wrap.querySelector('.nearby-group-more-menu');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (menu) menu.hidden = true;
  }
}

function ensureMenuListeners(ownerDoc) {
  if (!ownerDoc || boundMenuDocs.has(ownerDoc)) return;
  boundMenuDocs.add(ownerDoc);
  ownerDoc.addEventListener('click', event => {
    const inside = event.target?.closest?.('.nearby-group-more-wrap');
    if (!inside) closeGroupCardMenus(ownerDoc);
  });
  ownerDoc.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const openWrap = ownerDoc.querySelector('.nearby-group-more-wrap[data-open="true"]');
    if (!openWrap) return;
    closeGroupCardMenus(ownerDoc);
    openWrap.querySelector('.nearby-group-more-btn')?.focus?.();
  });
}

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
    ? `<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="${brand.path}"></path></svg>`
    : iconMarkup(platform === 'kook' ? 'network' : 'message-circle', {width: 12, height: 12});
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

function openGroupDetailDialog(group, {locale, onReport, preview = false}) {
  const doc = document;
  doc.querySelector('[data-nearby-group-detail-dialog]')?.remove();

  const c = communityGroupsCopy(locale);
  const text = field => groupText(field, group, locale);
  const name = text('name') || c.name;
  const platform = groupPlatformLabel(group.platform, c.other);
  const locationParts = formatCardLocation(group, locale, c);
  const sizeLabel = group.sizeTier && sizeKeys[group.sizeTier] ? c[sizeKeys[group.sizeTier]] : '';
  const summaryText = text('summary');
  const promptText = text('joinPrompt');
  const rawTags = (group.tags || []).map(tag => c[tag] || tag).filter(Boolean);
  const verifiedText = formatVerifiedDate(group.verifiedAt, locale);

  let credentials;
  try { credentials = validateGroupCredentials(group.platform, group.groupCode, group.inviteUrl); } catch {}

  const dialog = groupElement('dialog', null, 'nearby-group-detail-dialog');
  dialog.setAttribute('data-nearby-group-detail-dialog', '');
  dialog.setAttribute('aria-label', name);

  const surface = groupElement('div', null, 'nearby-group-detail-card');

  const closeDialog = () => {
    try {
      if (dialog.open) dialog.close();
    } catch {}
    dialog.remove();
  };

  // Header
  const head = groupElement('header', null, 'nearby-group-detail-head');
  const avatar = groupElement('span', null, 'nearby-group-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  avatar.dataset.platform = group.platform || 'other';
  avatar.append(groupElement('strong', [...name][0] || '?'));
  const avatarUrl = resolveGroupAvatarUrl(group);
  if (avatarUrl) {
    const img = groupElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => img.remove();
    img.src = avatarUrl;
    avatar.append(img);
  }

  const titleWrap = groupElement('div', null, 'nearby-group-detail-title-wrap');
  titleWrap.append(groupElement('h3', name, 'nearby-group-detail-title'));
  const locLine = groupElement('div', null, 'nearby-group-detail-loc');
  const platChip = groupElement('span', null, 'nearby-group-platform-chip');
  platChip.insertAdjacentHTML('beforeend', platformIconMarkup(group.platform));
  platChip.append(groupElement('span', platform, 'nearby-group-platform-name'));
  locLine.append(platChip);
  if (locationParts.length) {
    locLine.append(
      groupElement('span', '·', 'nearby-group-sep'),
      groupElement('span', locationParts.join(' · ')),
    );
  }
  titleWrap.append(locLine);

  const closeBtn = groupElement('button', '×', 'nearby-group-detail-close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', c.collapseSummary || '关闭');
  closeBtn.addEventListener('click', closeDialog);

  head.append(avatar, titleWrap, closeBtn);
  surface.append(head);

  // Meta badges (join mode + size)
  const metaRow = groupElement('div', null, 'nearby-group-meta-row');
  if (group.joinMode && c[group.joinMode]) {
    const joinBadge = groupElement('span', null, 'nearby-group-join-badge');
    joinBadge.dataset.joinMode = group.joinMode;
    joinBadge.append(groupElement('i', null, 'nearby-group-join-dot'), groupElement('span', c[group.joinMode]));
    metaRow.append(joinBadge);
  }
  if (sizeLabel) {
    metaRow.append(groupElement('span', sizeLabel, 'nearby-group-size-pill'));
  }
  if (metaRow.children.length) surface.append(metaRow);

  // Full summary
  if (summaryText) {
    surface.append(groupElement('p', summaryText, 'nearby-group-detail-summary'));
  }

  // Tags
  if (rawTags.length) {
    const tags = groupElement('div', null, 'nearby-group-tags');
    for (const label of rawTags) tags.append(groupElement('span', label, 'nearby-group-chip'));
    surface.append(tags);
  }

  // Full join prompt
  if (promptText) {
    const promptBox = groupElement('p', null, 'nearby-group-prompt nearby-group-prompt--full');
    promptBox.append(
      groupElement('strong', c.joinPromptLabel + '：', 'nearby-group-prompt-label'),
      groupElement('span', promptText, 'nearby-group-prompt-text'),
    );
    surface.append(promptBox);
  }

  // Actions
  const feedback = groupElement('span', '', 'nearby-group-feedback');
  feedback.setAttribute('role', 'status');
  const primaryActions = groupElement('div', null, 'nearby-group-primary-actions');
  if (credentials?.inviteUrl) {
    const invite = groupElement('a', null, 'workspace-button dui-btn dui-btn-primary nearby-group-join-btn');
    invite.dataset.uiKit = '';
    invite.dataset.tone = 'primary';
    invite.href = credentials.inviteUrl;
    invite.target = '_blank';
    invite.rel = 'noopener noreferrer';
    invite.append(groupElement('span', c.invite), createIcon('arrow-up-right', {width: 14, height: 14}));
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
    const copyAction = groupElement('span', null, 'nearby-group-copy-hint');
    copyAction.append(createIcon('copy', {width: 13, height: 13}), groupElement('span', c.copyShort || c.copyCode));
    copy.append(codeText, copyAction);
    copy.setAttribute('aria-label', c.copyCode + ' ' + credentials.groupCode);
    if (!preview) {
      let resetTimer;
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(credentials.groupCode);
          feedback.textContent = c.copied;
          copy.dataset.copied = 'true';
          copyAction.replaceChildren(createIcon('check', {width: 13, height: 13}), groupElement('span', c.copied));
          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            delete copy.dataset.copied;
            copyAction.replaceChildren(createIcon('copy', {width: 13, height: 13}), groupElement('span', c.copyShort || c.copyCode));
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
  if (primaryActions.children.length) {
    primaryActions.dataset.count = String(primaryActions.children.length);
    surface.append(primaryActions);
  }

  // Footer
  const footer = groupElement('footer', null, 'nearby-group-detail-footer');
  if (verifiedText) {
    const verifiedEl = groupElement('span', null, 'nearby-group-verified');
    verifiedEl.append(createIcon('check', {width: 11, height: 11}), groupElement('span', c.verifiedOn.replace('{date}', verifiedText)));
    footer.append(verifiedEl);
  }
  footer.append(feedback);
  if (onReport && !preview) {
    const footActions = groupElement('div', null, 'nearby-group-detail-foot-links');
    const reportBtn = groupElement('button', c.report, 'nearby-group-detail-link');
    reportBtn.type = 'button';
    reportBtn.addEventListener('click', () => {
      closeDialog();
      onReport(group, feedback);
    });
    const editLink = groupElement('a', c.edit, 'nearby-group-detail-link');
    editLink.href = `/${locale}/community/groups/apply/?group=${encodeURIComponent(group.id)}`;
    footActions.append(reportBtn, editLink);
    footer.append(footActions);
  }
  surface.append(footer);

  dialog.append(surface);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeDialog();
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) closeDialog();
  });
  doc.body.append(dialog);
  try {
    dialog.showModal();
  } catch {
    dialog.setAttribute('open', '');
  }
}

export function communityGroupCard(group, {locale, onReport, preview = false} = {}) {
  const c = communityGroupsCopy(locale);
  const text = field => groupText(field, group, locale);
  const card = groupElement('article', null, 'nearby-group-card');
  const head = groupElement('header', null, 'nearby-group-card-head');
  const platform = groupPlatformLabel(group.platform, c.other);
  const name = text('name');
  const feedback = groupElement('span', '', 'nearby-group-feedback');
  feedback.setAttribute('role', 'status');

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

  // Spacious 2-line header aligned to 44x44 avatar:
  // Only avatar + title/full-location + compact ··· menu (status & size move to full-width meta row so location never truncates to "浙...")
  const title = groupElement('div', null, 'nearby-group-card-title');
  const heading = groupElement('h3', name || c.name);
  heading.title = name || c.name;

  const platformLine = groupElement('div', null, 'nearby-group-platform-line');
  const platformBadge = groupElement('span', null, 'nearby-group-platform-chip');
  platformBadge.insertAdjacentHTML('beforeend', platformIconMarkup(group.platform));
  platformBadge.append(groupElement('span', platform, 'nearby-group-platform-name'));
  platformLine.append(platformBadge);

  const locationParts = formatCardLocation(group, locale, c);
  if (locationParts.length) {
    const fullLoc = locationParts.join(' · ');
    const locEl = groupElement('span', fullLoc, 'nearby-group-loc');
    locEl.title = fullLoc;
    platformLine.append(groupElement('span', '·', 'nearby-group-sep'), locEl);
  }

  title.append(heading, platformLine);

  const headRight = groupElement('div', null, 'nearby-group-head-right');
  if (onReport && !preview) {
    ensureMenuListeners(card.ownerDocument);
    const moreWrap = groupElement('div', null, 'nearby-group-more-wrap');
    const moreBtn = groupElement('button', null, 'nearby-group-more-btn');
    moreBtn.type = 'button';
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.setAttribute('aria-expanded', 'false');
    moreBtn.setAttribute('aria-label', c.moreActions || 'More actions');
    moreBtn.title = c.moreActions || 'More actions';
    moreBtn.append(createIcon('ellipsis', {width: 15, height: 15}));

    const menu = groupElement('div', null, 'nearby-group-more-menu');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;

    const reportItem = groupElement('button', null, 'nearby-group-menu-item');
    reportItem.type = 'button';
    reportItem.setAttribute('role', 'menuitem');
    reportItem.append(createIcon('info', {width: 14, height: 14}), groupElement('span', c.report));
    reportItem.addEventListener('click', () => {
      closeGroupCardMenus(card.ownerDocument);
      onReport(group, feedback);
    });

    const editItem = groupElement('a', null, 'nearby-group-menu-item');
    editItem.setAttribute('role', 'menuitem');
    editItem.href = `/${locale}/community/groups/apply/?group=${encodeURIComponent(group.id)}`;
    editItem.append(createIcon('square-pen', {width: 14, height: 14}), groupElement('span', c.edit));

    menu.append(reportItem, editItem);
    moreBtn.addEventListener('click', event => {
      event.stopPropagation();
      const willOpen = menu.hidden;
      closeGroupCardMenus(card.ownerDocument, moreWrap);
      if (willOpen) {
        moreWrap.dataset.open = 'true';
        moreBtn.setAttribute('aria-expanded', 'true');
        menu.hidden = false;
      } else {
        moreWrap.removeAttribute('data-open');
        moreBtn.setAttribute('aria-expanded', 'false');
        menu.hidden = true;
      }
    });
    moreWrap.append(moreBtn, menu);
    headRight.append(moreWrap);
  }

  head.append(avatar, title);
  if (headRight.children.length) head.append(headRight);
  card.append(head);

  // Full-width compact metadata row: join status + member size + original language
  const metaRow = groupElement('div', null, 'nearby-group-meta-row');
  if (group.joinMode && c[group.joinMode]) {
    const joinBadge = groupElement('span', null, 'nearby-group-join-badge');
    joinBadge.dataset.joinMode = group.joinMode;
    joinBadge.append(groupElement('i', null, 'nearby-group-join-dot'), groupElement('span', c[group.joinMode]));
    metaRow.append(joinBadge);
  }
  const sizeLabel = group.sizeTier && sizeKeys[group.sizeTier] ? c[sizeKeys[group.sizeTier]] : '';
  if (sizeLabel) {
    metaRow.append(groupElement('span', sizeLabel, 'nearby-group-size-pill'));
  }
  if (['name', 'summary', 'joinPrompt'].some(field => groupUsesOriginal(field, group, locale)) && group.sourceLocale) {
    const language = safeDisplayName(group.sourceLocale, locale, 'language');
    metaRow.append(groupElement('span', c.original + ' · ' + language, 'nearby-group-origin'));
  }
  if (metaRow.children.length) card.append(metaRow);

  const summaryText = text('summary');
  const summaryWrap = groupElement('div', null, 'nearby-group-summary-wrap');
  const summaryEl = groupElement('p', summaryText || '', 'nearby-group-summary');
  if (summaryText) summaryEl.title = summaryText;
  else summaryEl.dataset.empty = 'true';
  summaryWrap.append(summaryEl);

  const expandBtn = groupElement('button', null, 'nearby-group-summary-toggle');
  expandBtn.type = 'button';
  expandBtn.hidden = true;
  expandBtn.setAttribute('aria-haspopup', 'dialog');
  expandBtn.append(groupElement('span', c.expandSummary || '查看全文'), createIcon('arrow-up-right', {width: 11, height: 11}));
  expandBtn.addEventListener('click', () => openGroupDetailDialog(group, {locale, onReport, preview}));
  summaryWrap.append(expandBtn);
  card.append(summaryWrap);

  // Show all group tags directly (schema caps tags at 5) as compact lightweight chips.
  const rawTags = (group.tags || []).map(tag => c[tag] || tag).filter(Boolean);
  if (rawTags.length) {
    const tags = groupElement('div', null, 'nearby-group-tags');
    for (const label of rawTags) {
      tags.append(groupElement('span', label, 'nearby-group-chip'));
    }
    card.append(tags);
  }

  if (group.staleHint) {
    card.append(groupElement('p', c.stale, 'nearby-group-stale'));
  }

  let credentials;
  try { credentials = validateGroupCredentials(group.platform, group.groupCode, group.inviteUrl); } catch {}
  const promptText = text('joinPrompt');

  if (!onReport && !preview && !promptText) return card;

  const bottom = groupElement('div', null, 'nearby-group-bottom');

  let promptTextEl = null;
  if (promptText) {
    const promptBox = groupElement('p', null, 'nearby-group-prompt');
    promptBox.title = `${c.joinPromptLabel}：${promptText}`;
    promptTextEl = groupElement('span', promptText, 'nearby-group-prompt-text');
    promptBox.append(
      groupElement('strong', c.joinPromptLabel + '：', 'nearby-group-prompt-label'),
      promptTextEl,
    );
    bottom.append(promptBox);
  }

  if (onReport || preview) {
    const primaryActions = groupElement('div', null, 'nearby-group-primary-actions');

    if (credentials?.inviteUrl) {
      const invite = groupElement('a', null, 'workspace-button dui-btn dui-btn-primary nearby-group-join-btn');
      invite.dataset.uiKit = '';
      invite.dataset.tone = 'primary';
      invite.href = credentials.inviteUrl;
      invite.target = '_blank';
      invite.rel = 'noopener noreferrer';
      invite.append(groupElement('span', c.invite), createIcon('arrow-up-right', {width: 14, height: 14}));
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
      const copyAction = groupElement('span', null, 'nearby-group-copy-hint');
      copyAction.append(createIcon('copy', {width: 13, height: 13}), groupElement('span', c.copyShort || c.copyCode));
      copy.append(codeText, copyAction);
      copy.setAttribute('aria-label', c.copyCode + ' ' + credentials.groupCode);
      copy.title = c.copyCode;
      if (!preview) {
        let resetTimer;
        copy.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(credentials.groupCode);
            feedback.textContent = c.copied;
            copy.dataset.copied = 'true';
            copyAction.replaceChildren(createIcon('check', {width: 13, height: 13}), groupElement('span', c.copied));
            clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
              delete copy.dataset.copied;
              copyAction.replaceChildren(createIcon('copy', {width: 13, height: 13}), groupElement('span', c.copyShort || c.copyCode));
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

    if (primaryActions.children.length) {
      primaryActions.dataset.count = String(primaryActions.children.length);
      bottom.append(primaryActions);
    }
  }

  if (onReport) {
    const verifiedText = formatVerifiedDate(group.verifiedAt, locale);
    const footer = groupElement('footer', null, 'nearby-group-footer');
    if (verifiedText) {
      const verifiedEl = groupElement('span', null, 'nearby-group-verified');
      verifiedEl.append(createIcon('check', {width: 11, height: 11}), groupElement('span', c.verifiedOn.replace('{date}', verifiedText)));
      footer.append(verifiedEl);
    }
    footer.append(feedback);
    if (!verifiedText) footer.dataset.compact = 'true';
    bottom.append(footer);
  }

  if (bottom.children.length) card.append(bottom);

  const estimateWeight = str => {
    let w = 0;
    for (const ch of String(str || '')) w += /[\u2e80-\uffff]/u.test(ch) ? 2 : 1;
    return w;
  };
  const syncExpandable = () => {
    const hasLayout = summaryEl.clientHeight > 0 || (promptTextEl && promptTextEl.clientWidth > 0);
    const summaryOverflow = hasLayout
      ? summaryEl.scrollHeight > summaryEl.clientHeight + 2
      : estimateWeight(summaryText) > 76;
    const promptOverflow = promptTextEl
      ? (hasLayout ? promptTextEl.scrollWidth > promptTextEl.clientWidth + 2 : estimateWeight(promptText) > 48)
      : false;
    const canExpand = Boolean((summaryText && summaryOverflow) || (promptText && promptOverflow));
    expandBtn.hidden = !canExpand;
  };
  syncExpandable();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(syncExpandable));
  }
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(syncExpandable);
    ro.observe(summaryEl);
    if (promptTextEl) ro.observe(promptTextEl);
  }
  return card;
}
