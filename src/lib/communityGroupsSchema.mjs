export const GROUP_LOCALES = Object.freeze(['zh', 'zh-tw', 'zh-hk', 'ja', 'en']);
export const GROUP_PLATFORMS = Object.freeze(['qq', 'discord', 'line', 'telegram', 'kook', 'other']);
export const GROUP_PLATFORM_LABELS = Object.freeze({qq: 'QQ', discord: 'Discord', line: 'LINE', telegram: 'Telegram', kook: 'KOOK'});
export const groupPlatformLabel = (platform, fallback) => GROUP_PLATFORM_LABELS[platform] || fallback;
export const GROUP_SCOPES = Object.freeze(['subdivision', 'city', 'country', 'online']);
export const GROUP_JOIN_MODES = Object.freeze(['open', 'answer', 'approval']);
export const GROUP_TAGS = Object.freeze([
  'general',
  'live',
  'creative',
  'isotopes',
  'lore',
  'support',
  'meetup',
  'carpool',
  'merch',
  'gaming',
  'bot',
  'newcomer',
]);
export const GROUP_TAG_LIMIT = 5;
export const GROUP_CUSTOM_TAG_MAX_LENGTH = 16;
export const GROUP_SIZE_TIERS = Object.freeze(['s', 'm', 'l']);
export const GROUP_REPORT_REASONS = Object.freeze(['invalid_code', 'expired_link', 'full', 'inactive']);
export const GROUP_SUBMISSION_KINDS = Object.freeze(['create', 'update', 'archive']);
export const CHINA_GROUP_REGIONS = Object.freeze(['CN', 'HK', 'MO', 'TW']);

export function normalizeGroupTag(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (GROUP_TAGS.includes(lower)) return lower;
  if ([...cleaned].length > GROUP_CUSTOM_TAG_MAX_LENGTH) return '';
  if (/[\u0000-\u001f\u007f<>'"`\\]/.test(cleaned)) return '';
  return cleaned;
}

export function isValidGroupTag(raw) {
  return Boolean(normalizeGroupTag(raw));
}

export function normalizeGroupTags(rawList, { strict = false } = {}) {
  if (!Array.isArray(rawList)) {
    if (strict) fail('tags');
    return [];
  }
  if (strict && rawList.length > GROUP_TAG_LIMIT) fail('tags');
  const seen = new Set();
  const out = [];
  for (const raw of rawList) {
    const normalized = normalizeGroupTag(raw);
    if (!normalized) {
      if (strict) fail('tags');
      continue;
    }
    const dedupeKey = normalized.toLowerCase();
    if (seen.has(dedupeKey)) {
      if (strict) fail('tags');
      continue;
    }
    seen.add(dedupeKey);
    out.push(normalized);
    if (out.length >= GROUP_TAG_LIMIT && !strict) break;
  }
  return out;
}
const shortLinks = new Set('bit.ly bitly.com t.cn tinyurl.com t.co goo.gl ow.ly is.gd buff.ly rebrand.ly cutt.ly shorturl.at rb.gy s.id linktr.ee lnkd.in urlz.fr tiny.cc v.gd short.io trib.al snip.ly u.to dwz.cn url.cn 0x0.st'.split(' '));
const countries = new Set(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' '));
export const GROUP_COUNTRIES = Object.freeze([...countries]);
export const isGroupCountry = value => countries.has(value);
export const isGroupSubdivision = (value, country) => typeof value === 'string'
  && /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(value) && isGroupCountry(value.slice(0, 2))
  && (!country || value.startsWith(country + '-'));
export function groupSubdivisionCode(country, code) {
  if (!isGroupCountry(country)) return '';
  if (isGroupSubdivision(code, country)) return code;
  return typeof code === 'string' && /^[A-Z0-9]{1,3}$/.test(code) ? country + '-' + code : '';
}

export class GroupValidationError extends Error {
  constructor(field) {
    super(field);
    this.field = field;
  }
}
function fail(field) { throw new GroupValidationError(field); }
function plain(value) { return value && typeof value === 'object' && !Array.isArray(value); }
function fieldText(value, field, max, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string') fail(field);
  const text = value.trim();
  if ([...text].length > max || (required && !text) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) fail(field);
  return text;
}
function choice(value, values, field) {
  if (!values.includes(value)) fail(field);
  return value;
}
export function safeGroupHttps(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.')) return '';
    const host = url.hostname.replace(/\.+$/, '');
    if (!/^[a-z0-9.-]+$/.test(host) || !/[a-z]/.test(host.split('.').at(-1)) || /[\s\\]/.test(value)) return '';
    return url.href;
  } catch { return ''; }
}
export function validateGroupCredentials(platform, rawCode, rawUrl) {
  choice(platform, GROUP_PLATFORMS, 'platform');
  const groupCode = fieldText(rawCode, 'groupCode', 64);
  const inputUrl = fieldText(rawUrl, 'inviteUrl', 2048);
  if (platform === 'qq' && !/^\d{5,12}$/.test(groupCode)
    || ['discord', 'line'].includes(platform) && groupCode
    || platform === 'telegram' && groupCode && !/^@[A-Za-z0-9_]{5,32}$/.test(groupCode)) fail('groupCode');
  if (!inputUrl && platform === 'qq') return {groupCode, inviteUrl: ''};
  const inviteUrl = safeGroupHttps(inputUrl);
  if (!inviteUrl) fail('inviteUrl');
  const {hostname, pathname, searchParams} = new URL(inviteUrl);
  const path = /^[^/]+/;
  const hasPath = path.test(pathname.slice(1));
  const allowed = {
    qq: (hostname === 'qm.qq.com' || hostname === 'qun.qq.com') && hasPath
      || hostname === 'jq.qq.com' && (hasPath || Boolean(searchParams.get('k'))),
    discord: hostname === 'discord.gg' && hasPath || hostname === 'discord.com' && /^\/invite\/[^/]+/.test(pathname),
    line: hostname === 'line.me' && /^\/ti\/g2\/[^/]+/.test(pathname),
    telegram: hostname === 't.me' && hasPath,
    kook: ['kook.top', 'www.kookapp.cn'].includes(hostname) && hasPath,
    other: !hostname.replace(/\.+$/, '').split('.').some((_, index, parts) => shortLinks.has(parts.slice(index).join('.'))),
  };
  if (!allowed[platform]) fail('inviteUrl');
  return {groupCode, inviteUrl};
}
const localizedFields = {name: 60, summary: 140, joinPrompt: 140};
function translations(value) {
  if (value == null) return {};
  if (!plain(value)) fail('translations');
  return Object.fromEntries(Object.entries(value).map(([locale, fields]) => {
    if (!GROUP_LOCALES.includes(locale) || !plain(fields)) fail('translations');
    return [locale, Object.fromEntries(Object.entries(localizedFields).map(([key, max]) => [
      key, fieldText(fields[key], key, max),
    ]).filter(([, text]) => text))];
  }).filter(([, fields]) => Object.keys(fields).length));
}
function locationFields(input, scope) {
  if (scope === 'online') return {locationPrecision: 'online', country: '', subdivisionCode: '', subdivision: '', cityId: '', city: ''};
  const locationPrecision = choice(input.locationPrecision ?? 'catalog', ['catalog', 'manual'], 'locationPrecision');
  const country = fieldText(input.country, 'country', 2);
  if (!isGroupCountry(country)) fail('country');
  if (scope === 'country') return {locationPrecision: 'catalog', country, subdivisionCode: '', subdivision: '', cityId: '', city: ''};
  const subdivisionCode = fieldText(input.subdivisionCode, 'subdivisionCode', 6);
  if (!isGroupSubdivision(subdivisionCode, country) && (scope !== 'city' || subdivisionCode)) fail('subdivisionCode');
  const subdivision = subdivisionCode ? fieldText(input.subdivision, 'subdivision', 100) : '';
  if (scope === 'subdivision') return {locationPrecision: 'catalog', country, subdivisionCode, subdivision, cityId: '', city: ''};
  const city = fieldText(input.city, 'city', 100, true);
  const cityId = locationPrecision === 'catalog' ? fieldText(input.cityId, 'cityId', 120, true) : '';
  if (cityId && !/^[A-Za-z0-9_.:-]+$/.test(cityId)) fail('cityId');
  return {locationPrecision, country, subdivisionCode, subdivision, cityId, city};
}
export function validateCommunityGroup(input) {
  if (!plain(input)) fail('payload');
  const sourceLocale = choice(input.sourceLocale, GROUP_LOCALES, 'sourceLocale');
  const scope = choice(input.scope, GROUP_SCOPES, 'scope');
  const platform = choice(input.platform, GROUP_PLATFORMS, 'platform');
  const tags = normalizeGroupTags(input.tags ?? [], { strict: true });
  const relatedEntities = input.relatedEntities ?? [];
  if (!Array.isArray(relatedEntities) || relatedEntities.length > 16 || !relatedEntities.every(id => typeof id === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(id))) fail('relatedEntities');
  const avatar = fieldText(input.avatarUrl, 'avatarUrl', 2048);
  const avatarUrl = avatar ? safeGroupHttps(avatar) : '';
  if (avatar && !avatarUrl) fail('avatarUrl');
  return {
    sourceLocale, name: fieldText(input.name, 'name', 60, true),
    summary: fieldText(input.summary, 'summary', 140, true), joinPrompt: fieldText(input.joinPrompt, 'joinPrompt', 140),
    translations: translations(input.translations), platform, ...validateGroupCredentials(platform, input.groupCode, input.inviteUrl),
    joinMode: choice(input.joinMode, GROUP_JOIN_MODES, 'joinMode'), scope, ...locationFields(input, scope),
    avatarUrl, tags: [...tags], relatedEntities: [...new Set(relatedEntities)],
    sizeTier: input.sizeTier == null || input.sizeTier === '' ? null : choice(input.sizeTier, GROUP_SIZE_TIERS, 'sizeTier'),
  };
}
