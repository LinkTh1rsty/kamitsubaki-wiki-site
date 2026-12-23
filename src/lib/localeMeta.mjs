// Zero-dependency locale metadata & pure helpers safe for browser bundles.

export const localeProfiles = Object.freeze({
  zh: Object.freeze({
    code: 'zh',
    languageTag: 'zh-Hans-CN',
    label: '简体中文',
    shortLabel: '简中',
    navShortLabel: '中',
    dropdownLabel: '简体中文',
    sourceLocale: null,
  }),
  'zh-tw': Object.freeze({
    code: 'zh-tw',
    languageTag: 'zh-Hant-TW',
    label: '繁體中文（台灣）',
    shortLabel: '台繁',
    navShortLabel: '中',
    dropdownLabel: '繁（台）',
    sourceLocale: 'zh',
    openccTarget: 'twp',
  }),
  'zh-hk': Object.freeze({
    code: 'zh-hk',
    languageTag: 'zh-Hant-HK',
    label: '繁體中文（香港）',
    shortLabel: '港繁',
    navShortLabel: '中',
    dropdownLabel: '繁（港）',
    sourceLocale: 'zh',
    openccTarget: 'hkp',
  }),
  ja: Object.freeze({
    code: 'ja',
    languageTag: 'ja-JP',
    label: '日本語',
    shortLabel: '日本語',
    navShortLabel: '日本語',
    dropdownLabel: '日本語',
    sourceLocale: null,
  }),
  en: Object.freeze({
    code: 'en',
    languageTag: 'en',
    label: 'English',
    shortLabel: 'ENG',
    navShortLabel: 'EN',
    dropdownLabel: 'English',
    sourceLocale: null,
  }),
});

export const supportedLocales = Object.freeze(Object.keys(localeProfiles));
export const defaultLocale = 'zh';

export const localizedSiteNames = Object.freeze({
  zh: '神椿观测站-KAMITSUBAKI Fan Wiki',
  'zh-tw': '神椿觀測站-KAMITSUBAKI Fan Wiki',
  'zh-hk': '神椿觀測站-KAMITSUBAKI Fan Wiki',
  ja: '神椿観測所-KAMITSUBAKI Fan Wiki',
  en: 'KAMITSUBAKI Observatory-KAMITSUBAKI Fan Wiki',
});

export function isTraditionalChineseLocale(locale) {
  return locale === 'zh-tw' || locale === 'zh-hk';
}

export function isChineseContentLocale(locale) {
  return locale === 'zh' || locale === 'zh-tw' || locale === 'zh-hk';
}

export function getLocalizedSiteName(locale) {
  return localizedSiteNames[locale] ?? localizedSiteNames[defaultLocale];
}

export function isSupportedLocale(locale) {
  return supportedLocales.includes(locale);
}

export function getLocaleProfile(locale) {
  return localeProfiles[locale] ?? localeProfiles[defaultLocale];
}

export function getLanguageTag(locale) {
  return getLocaleProfile(locale).languageTag;
}

export function getLocaleSource(locale) {
  return getLocaleProfile(locale).sourceLocale ?? locale;
}

export function getEditableLocale(locale) {
  return isTraditionalChineseLocale(locale) ? defaultLocale : locale;
}

export function buildLocaleLinks(_siteContent, currentLocale, currentPath = '/') {
  return supportedLocales.map((code) => ({
    ...localeProfiles[code],
    href: `/${code}${currentPath}`,
    current: code === currentLocale,
  }));
}
