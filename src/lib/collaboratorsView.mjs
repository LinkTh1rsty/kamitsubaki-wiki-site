import { iconMarkup } from './icons.mjs';
const esc = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>','&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export function collaboratorLink(value, avatar = false) {
  if (typeof value !== 'string') return '';
  if (avatar && /^\/images\/[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp|avif|gif)$/.test(value) && !value.split('/').includes('..')) return value;
  if (!avatar && /^mailto:[^\s<>?@]+@[^\s<>?@]+\.[^\s<>?@]+$/.test(value)) return value;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
const VALID_CATEGORIES = new Set(['promotion', 'creative', 'event', 'translation', 'research', 'community', 'other']);
export function inferCollaboratorCategory(item = {}) {
  if (item?.category && VALID_CATEGORIES.has(item.category)) return item.category;
  const text = `${item?.collaboration?.zh || ''} ${item?.collaboration?.ja || ''} ${item?.collaboration?.en || ''}`.toLowerCase();
  if (/宣传|広報|promo|宣发/.test(text)) return 'promotion';
  if (/涂装|塗装|livery|视觉|插画|设计|视频|pv|设计/.test(text)) return 'creative';
  if (/only|线下|展会|活动|event|摊位/.test(text)) return 'event';
  if (/翻译|翻訳|translat|校对/.test(text)) return 'translation';
  if (/考据|资料|研究|research|顾问/.test(text)) return 'research';
  if (/社群|运营|社区|community/.test(text)) return 'community';
  return 'other';
}
export function classifyContactChannel(contact = {}) {
  const label = String(contact?.label || '').trim();
  const href = String(contact?.href || '').toLowerCase();
  const lower = label.toLowerCase();
  if (href.startsWith('mailto:') || /邮箱|mail|gmail/.test(lower)) return { key: 'mail', name: 'Email', icon: 'mail' };
  if (/bilibili|b23\.tv/.test(href) || /b站|bilibili/.test(lower)) return { key: 'bilibili', name: 'B站', icon: 'play' };
  if (/x\.com|twitter\.com/.test(href) || /^x[：:\s]/.test(lower) || /twitter/.test(lower)) return { key: 'x', name: 'X', icon: 'megaphone' };
  if (/github\.com/.test(href) || /github/.test(lower)) return { key: 'github', name: 'GitHub', icon: 'git-branch' };
  if (/instagram\.com/.test(href) || /instagram|ins/.test(lower)) return { key: 'instagram', name: 'Instagram', icon: 'images' };
  if (/xhslink|xiaohongshu/.test(href) || /小红书/.test(lower)) return { key: 'xiaohongshu', name: '小红书', icon: 'file-text' };
  if (/douyin/.test(href) || /抖音/.test(lower)) return { key: 'douyin', name: '抖音', icon: 'music' };
  if (/qq/.test(lower) || /wpa\.qq\.com/.test(href)) return { key: 'qq', name: 'QQ', icon: 'message-circle' };
  if (/微信|wechat/.test(lower)) return { key: 'wechat', name: '微信', icon: 'message-circle' };
  const short = label.split(/[：:\s]/)[0].trim() || label.slice(0, 8);
  return { key: 'link', name: short, icon: 'globe' };
}
export function validCollaborators(data) {
  const localized = (value) => value && typeof value === 'object' && !Array.isArray(value) && ['zh', 'ja', 'en', 'zh-tw', 'zh-hk'].every((k) => value[k] === undefined || typeof value[k] === 'string');
  const validHighlight = (h) => h && typeof h === 'object' && localized(h.title) && (h.href === undefined || typeof h.href === 'string') && (h.period === undefined || typeof h.period === 'string');
  return Array.isArray(data?.contributors) && data.contributors.length <= 200 && new Set(data.contributors.map((c) => c?.id)).size === data.contributors.length && data.contributors.every((c) => c && typeof c.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(c.id) && c.enabled === true && (c.pinned === undefined || typeof c.pinned === 'boolean') && (c.category === undefined || VALID_CATEGORIES.has(c.category)) && typeof c.name === 'string' && typeof c.avatar === 'string' && ['collaboration', 'introduction', 'quote'].every((k) => localized(c[k])) && (c.highlights === undefined || (Array.isArray(c.highlights) && c.highlights.length <= 6 && c.highlights.every(validHighlight))) && Array.isArray(c.contacts) && c.contacts.every((v) => v && typeof v.label === 'string' && typeof v.href === 'string'));
}
export function renderCollaborators(data, locale, copy, avatarMap = {}) {
  if (!validCollaborators(data)) throw new Error('Invalid collaborators response');
  const local = (value) => (typeof value === 'string' ? value : value?.[locale] || value?.zh || value?.ja || value?.en || '');
  const avatar = (person, slotSize = 52) => {
    const url = collaboratorLink(person.avatar, true);
    if (!url) return `<span>${esc(Array.from(person.name).slice(0, 2).join('').toUpperCase())}</span>`;
    const mapped = avatarMap && typeof avatarMap === 'object' ? avatarMap[url] : null;
    const src = mapped?.src || url;
    const srcsetAttr = mapped?.srcset ? ` srcset="${esc(mapped.srcset)}" sizes="${esc(mapped.sizes || `${slotSize}px`)}"` : '';
    const originalAttr = mapped?.src && mapped.src !== url ? ` data-original="${esc(url)}"` : '';
    return `<img src="${esc(src)}"${srcsetAttr}${originalAttr} width="${slotSize}" height="${slotSize}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  };
  return {
    cards: data.contributors.map((c, index) => {
      const quoteText = local(c.quote).trim();
      const introText = local(c.introduction).trim();
      const roleText = local(c.collaboration).trim();
      const category = inferCollaboratorCategory(c);
      const highlights = Array.isArray(c.highlights) ? c.highlights.filter((h) => local(h.title).trim()) : [];
      const contacts = Array.isArray(c.contacts) ? c.contacts : [];
      const seenChannels = new Set();
      const channelBadges = contacts
        .map((contact) => classifyContactChannel(contact))
        .filter((ch) => {
          const k = `${ch.key}:${ch.name}`;
          if (seenChannels.has(k)) return false;
          seenChannels.add(k);
          return true;
        })
        .slice(0, 4);
      const isSpotlight = c.pinned === true && index === 0;
      const wikiTotal = Number(c.wikiContributionSummary?.total || 0);
      const wikiBadge = wikiTotal > 0
        ? `<span class="manual-contributors__wiki-badge">${esc((copy.wikiCreditsBadge || '站内共建 ×{n}').replace('{n}', String(wikiTotal)))}</span>`
        : '';
      const highlightsMarkup = highlights.length
        ? `<ul class="manual-contributors__highlights">${highlights.slice(0, 2).map((h) => `<li><span>${esc(local(h.title))}</span>${h.period ? `<small>${esc(h.period)}</small>` : ''}</li>`).join('')}</ul>`
        : '';
      const channelMarkup = channelBadges.length
        ? channelBadges.map((ch) => `<em title="${esc(ch.name)}">${iconMarkup(ch.icon, { width: 12, height: 12 })}<span>${esc(ch.name)}</span></em>`).join('') + (contacts.length > channelBadges.length ? `<em class="is-more">+${contacts.length - channelBadges.length}</em>` : '')
        : `<em>${esc(roleText)}</em>`;
      const searchCorpus = [c.name, roleText, ...highlights.map((h) => local(h.title))].join(' ');
      return `<button class="manual-contributors__card" type="button" data-ui-custom aria-expanded="false" aria-controls="manual-contributor-${c.id}" aria-label="${esc((copy.open || 'View') + '：' + c.name)}" data-contributor-card="${c.id}" data-pinned="${c.pinned === true}" data-spotlight="${isSpotlight}" data-category="${esc(category)}" data-search="${esc(searchCorpus)}"><span class="manual-contributors__card-inner"><span class="manual-contributors__card-head"><span class="manual-contributors__avatar">${avatar(c)}</span><span class="manual-contributors__card-copy"><strong>${esc(c.name)}</strong><span class="manual-contributors__card-tags"><span class="manual-contributors__role-badge">${esc(roleText)}</span>${c.pinned === true && copy.featuredBadge ? `<span class="manual-contributors__pin-badge">${esc(copy.featuredBadge)}</span>` : ''}${wikiBadge}</span></span><span class="manual-contributors__card-mark" aria-hidden="true">${iconMarkup('arrow-up-right', { width: 14, height: 14 })}</span></span>${highlightsMarkup}${isSpotlight && introText && introText !== quoteText ? `<span class="manual-contributors__card-intro">${esc(introText)}</span>` : ''}${quoteText ? `<span class="manual-contributors__card-quote">${esc(quoteText)}</span>` : ''}<span class="manual-contributors__card-foot"><span class="manual-contributors__card-channels">${channelMarkup}</span><span class="manual-contributors__card-cta">${esc(copy.cardCta || copy.open || '')}</span></span></span></button>`;
    }).join(''),
    details: data.contributors.map((c) => {
      const introText = local(c.introduction).trim();
      const quoteText = local(c.quote).trim();
      const showIntro = introText && introText !== quoteText;
      const highlights = Array.isArray(c.highlights) ? c.highlights.filter((h) => local(h.title).trim()) : [];
      const wikiTotal = Number(c.wikiContributionSummary?.total || 0);
      const highlightsHtml = highlights.length
        ? `<div class="manual-contributors__detail-highlights"><span>${esc(copy.highlightsLabel || '协力成果')}</span><ul>${highlights.map((h) => {
            const href = collaboratorLink(h.href || '');
            const label = esc(local(h.title));
            const period = h.period ? `<small>${esc(h.period)}</small>` : '';
            return href
              ? `<li><a href="${esc(href)}" target="_blank" rel="noopener noreferrer"><span>${label}</span>${period}${iconMarkup('arrow-up-right', { width: 12, height: 12 })}</a></li>`
              : `<li><span>${label}</span>${period}</li>`;
          }).join('')}</ul></div>`
        : '';
      const wikiSummaryHtml = wikiTotal > 0
        ? `<p class="manual-contributors__detail-wiki">${esc((copy.wikiCreditsDetail || '同时在神椿观测站贡献了 {n} 次公开共建记录').replace('{n}', String(wikiTotal)))}</p>`
        : '';
      return `<article id="manual-contributor-${c.id}" class="manual-contributors__detail" hidden data-contributor-detail="${c.id}"><div class="manual-contributors__detail-profile"><div class="manual-contributors__identity"><span class="manual-contributors__detail-avatar">${avatar(c, 68)}</span><div><span class="manual-contributors__role-badge">${esc(local(c.collaboration))}</span><h4>${esc(c.name)}</h4></div></div>${showIntro ? `<p class="manual-contributors__detail-intro">${esc(introText)}</p>` : ''}${wikiSummaryHtml}${highlightsHtml}</div>${quoteText ? `<blockquote class="manual-contributors__detail-quote"><span>${esc(copy.quote || '')}</span><p>“${esc(quoteText)}”</p></blockquote>` : ''}${c.contacts.length ? `<div class="manual-contributors__contacts"><span>${esc(copy.contact || '')}</span><div>${c.contacts.map((contact) => { const href = collaboratorLink(contact.href); const ch = classifyContactChannel(contact); return href ? `<a href="${esc(href)}" ${href.startsWith('mailto:') ? '' : 'target="_blank" rel="noopener noreferrer"'}>${iconMarkup(ch.icon, { width: 13, height: 13 })}<span>${esc(contact.label)}</span><span class="manual-contributors__contact-icon" aria-hidden="true">${iconMarkup(href.startsWith('mailto:') ? 'mail' : 'arrow-up-right', { width: 12, height: 12 })}</span></a>` : `<button type="button" class="manual-contributors__contact-copy" data-ui-custom data-copy-contact="${esc(contact.label)}" title="${esc(copy.copyHint || '')}">${iconMarkup(ch.icon, { width: 13, height: 13 })}<strong>${esc(contact.label)}</strong><span class="manual-contributors__contact-icon" aria-hidden="true">${iconMarkup('copy', { width: 12, height: 12 })}</span></button>`; }).join('')}</div></div>` : ''}</article>`;
    }).join(''),
  };
}
