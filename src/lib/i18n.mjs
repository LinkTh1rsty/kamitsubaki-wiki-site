import {
  convertChineseValue,
  isChineseContentLocale,
} from './traditionalChinese.mjs';
import {
  buildLocaleLinks,
  defaultLocale,
  getEditableLocale,
  getLanguageTag,
  getLocaleProfile,
  getLocaleSource,
  getLocalizedSiteName,
  isSupportedLocale,
  isTraditionalChineseLocale,
  localeProfiles,
  localizedSiteNames,
  supportedLocales,
} from './localeMeta.mjs';

export {
  buildLocaleLinks,
  defaultLocale,
  getEditableLocale,
  getLanguageTag,
  getLocaleProfile,
  getLocaleSource,
  getLocalizedSiteName,
  isChineseContentLocale,
  isSupportedLocale,
  isTraditionalChineseLocale,
  localeProfiles,
  localizedSiteNames,
  supportedLocales,
};

export function resolveLocaleCopy(copyByLocale, locale, fallbackLocale = 'en') {
  const sourceLocale = getLocaleSource(locale);
  const source = copyByLocale?.[locale]
    ?? copyByLocale?.[sourceLocale]
    ?? copyByLocale?.[fallbackLocale];
  return isChineseContentLocale(locale)
    ? convertChineseValue(source, locale, { ui: true })
    : source;
}
