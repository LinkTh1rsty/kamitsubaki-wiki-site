import { iconMarkup } from './icons.mjs';
const esc = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export function collaboratorLink(value, avatar = false) {
  if (typeof value !== 'string') return '';
  if (avatar && /^\/images\/[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp|avif|gif)$/.test(value) && !value.split('/').includes('..')) return value;
  if (!avatar && /^mailto:[^\s<>?@]+@[^\s<>?@]+\.[^\s<>?@]+$/.test(value)) return value;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
export function validCollaborators(data) {
  const localized = (value) => value && typeof value === 'object' && !Array.isArray(value) && ['zh', 'ja', 'en', 'zh-tw', 'zh-hk'].every((k) => value[k] === undefined || typeof value[k] === 'string');
  return Array.isArray(data?.contributors) && data.contributors.length <= 200 && new Set(data.contributors.map((c) => c?.id)).size === data.contributors.length && data.contributors.every((c) => c && typeof c.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(c.id) && c.enabled === true && (c.pinned === undefined || typeof c.pinned === 'boolean') && typeof c.name === 'string' && typeof c.avatar === 'string' && ['collaboration', 'introduction', 'quote'].every((k) => localized(c[k])) && Array.isArray(c.contacts) && c.contacts.every((v) => v && typeof v.label === 'string' && typeof v.href === 'string'));
}
function contactChannels(contacts = []) {
  return contacts
    .map((item) => String(item.label || '').split(/[：:\s]/)[0].trim())
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 3);
}
export function renderCollaborators(data, locale, copy) {
  if (!validCollaborators(data)) throw new Error('Invalid collaborators response');
  const local = (value) => value[locale] || value.zh || value.ja || value.en || '';
  const avatar = (person) => { const url = collaboratorLink(person.avatar, true); return url ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span>${esc(Array.from(person.name).slice(0, 2).join('').toUpperCase())}</span>`; };
  return {
    cards: data.contributors.map((c, index) => {
      const quoteText = local(c.quote);
      const introText = local(c.introduction);
      const roleText = local(c.collaboration);
      const contacts = Array.isArray(c.contacts) ? c.contacts : [];
      const channels = contactChannels(contacts);
      const isSpotlight = c.pinned === true && index === 0;
      const channelMarkup = channels.length
        ? channels.map((ch) => `<em>${esc(ch)}</em>`).join('') + (contacts.length > channels.length ? `<em class="is-more">+${contacts.length - channels.length}</em>` : '')
        : `<em>${esc(roleText)}</em>`;
      return `<button class="manual-contributors__card" type="button" data-ui-custom aria-expanded="false" aria-controls="manual-contributor-${c.id}" aria-label="${esc((copy.open || 'View') + '：' + c.name)}" data-contributor-card="${c.id}" data-pinned="${c.pinned === true}" data-spotlight="${isSpotlight}" data-search="${esc(c.name + ' ' + roleText)}"><span class="manual-contributors__card-inner"><span class="manual-contributors__card-head"><span class="manual-contributors__avatar">${avatar(c)}</span><span class="manual-contributors__card-copy"><strong>${esc(c.name)}</strong><span class="manual-contributors__card-tags"><span class="manual-contributors__role-badge">${esc(roleText)}</span>${c.pinned === true && copy.featuredBadge ? `<span class="manual-contributors__pin-badge">${esc(copy.featuredBadge)}</span>` : ''}</span></span><span class="manual-contributors__card-mark" aria-hidden="true">${iconMarkup('chevron-down')}</span></span>${isSpotlight && introText && introText !== quoteText ? `<span class="manual-contributors__card-intro">${esc(introText)}</span>` : ''}${quoteText ? `<span class="manual-contributors__card-quote">${esc(quoteText)}</span>` : ''}<span class="manual-contributors__card-foot"><span class="manual-contributors__card-channels">${channelMarkup}</span><span class="manual-contributors__card-cta">${esc(copy.cardCta || copy.open || '')}</span></span></span></button>`;
    }).join(''),
    details: data.contributors.map((c) => `<article id="manual-contributor-${c.id}" class="manual-contributors__detail" hidden data-contributor-detail="${c.id}"><div class="manual-contributors__detail-profile"><div class="manual-contributors__identity"><span class="manual-contributors__detail-avatar">${avatar(c)}</span><div><span class="manual-contributors__role-badge">${esc(local(c.collaboration))}</span><h4>${esc(c.name)}</h4></div></div><p class="manual-contributors__detail-intro">${esc(local(c.introduction))}</p></div><blockquote class="manual-contributors__detail-quote"><span>${esc(copy.quote || '')}</span><p>“${esc(local(c.quote))}”</p></blockquote>${c.contacts.length ? `<div class="manual-contributors__contacts"><span>${esc(copy.contact || '')}</span><div>${c.contacts.map((contact) => { const href = collaboratorLink(contact.href); return href ? `<a href="${esc(href)}" ${href.startsWith('mailto:') ? '' : 'target="_blank" rel="noopener noreferrer"'}><span>${esc(contact.label)}</span><span class="manual-contributors__contact-icon" aria-hidden="true">${iconMarkup(href.startsWith('mailto:') ? 'mail' : 'arrow-up-right')}</span></a>` : `<button type="button" class="manual-contributors__contact-copy" data-ui-custom data-copy-contact="${esc(contact.label)}" title="${esc(copy.copyHint || '')}"><strong>${esc(contact.label)}</strong><span class="manual-contributors__contact-icon" aria-hidden="true">${iconMarkup('copy')}</span></button>`; }).join('')}</div></div>` : ''}</article>`).join(''),
  };
}
