// Browser-safe lightweight replacement for traditionalChinese.mjs.
// Avoids statically bundling full opencc-js (~1.15 MiB) into client chunks across all locales;
// only zh-tw / zh-hk pages dynamically load opencc-js/cn2t on demand via communityTraditional.mjs.
import {
  convertCommunityTraditional,
  isTraditionalChineseLocale,
  preloadCommunityTraditional,
} from './communityTraditional.mjs';

export { isTraditionalChineseLocale, preloadCommunityTraditional };

export function isChineseContentLocale(locale) {
  return locale === 'zh' || locale === 'zh-tw' || locale === 'zh-hk';
}

export function convertChineseText(text, locale) {
  if (!isTraditionalChineseLocale(locale) || typeof text !== 'string' || !text) return text;
  return convertCommunityTraditional(text, locale);
}

export function convertTraditionalChinese(text, locale) {
  return convertChineseText(text, locale);
}

export function convertChineseValue(value, locale) {
  if (!isTraditionalChineseLocale(locale)) return value;
  if (typeof value === 'string') return convertChineseText(value, locale);
  if (Array.isArray(value)) return value.map((item) => convertChineseValue(item, locale));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, convertChineseValue(item, locale)]),
  );
}

export function convertTraditionalValue(value, locale) {
  return convertChineseValue(value, locale);
}

export function convertChineseContentValue(value, locale) {
  return convertChineseValue(value, locale);
}

export function convertChineseMarkdown(markdown, locale) {
  return convertChineseText(markdown, locale);
}

export function convertTraditionalMarkdown(markdown, locale) {
  return convertChineseText(markdown, locale);
}

export function getTraditionalChineseDefinition() {
  return { terms: [] };
}
