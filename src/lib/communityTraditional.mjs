// Lightweight browser-safe Traditional Chinese converter for community pages.
// Avoids statically bundling full opencc-js (~1.15 MiB) into every locale;
// dynamically imports only the opencc-js/cn2t (~103 KB) subset when zh-tw/zh-hk is active.

const converters = new Map();
const pendingLoads = new Map();

export function isTraditionalChineseLocale(locale) {
  return locale === 'zh-tw' || locale === 'zh-hk';
}

export function preloadCommunityTraditional(locale) {
  if (!isTraditionalChineseLocale(locale)) return Promise.resolve(null);
  if (converters.has(locale)) return Promise.resolve(converters.get(locale));
  if (pendingLoads.has(locale)) return pendingLoads.get(locale);
  const promise = import('opencc-js/cn2t')
    .then((mod) => {
      const OpenCC = mod.default || mod;
      const converter = OpenCC.Converter({ from: 'cn', to: locale === 'zh-tw' ? 'twp' : 'hkp' });
      converters.set(locale, converter);
      return converter;
    })
    .catch(() => null)
    .finally(() => {
      pendingLoads.delete(locale);
    });
  pendingLoads.set(locale, promise);
  return promise;
}

export function convertCommunityTraditional(value, locale) {
  const text = String(value || '');
  if (!text || !isTraditionalChineseLocale(locale)) return text;
  const converter = converters.get(locale);
  if (converter) return converter(text);
  // Kick off background preload if a caller invokes synchronously before preload settled.
  void preloadCommunityTraditional(locale);
  return text;
}

function detectBrowserLocale() {
  if (typeof location !== 'undefined' && typeof location.pathname === 'string') {
    const match = location.pathname.match(/^\/(zh-tw|zh-hk)(?:\/|$)/i);
    if (match) return match[1].toLowerCase();
  }
  if (typeof document !== 'undefined') {
    const lang = String(document.documentElement?.lang || '').toLowerCase();
    if (lang === 'zh-tw' || lang === 'zh-hk') return lang;
  }
  return null;
}

const initialLocale = detectBrowserLocale();
if (initialLocale) {
  void preloadCommunityTraditional(initialLocale);
}
