// Copy for the always-present launcher button. Everything else about the season
// lives in ./registry.mjs, which is only fetched once the showcase is opened.
export const CHRISTMAS_LAUNCHER_COPY = Object.freeze({
  zh: Object.freeze({
    launcherLabel: '圣诞树',
    launcherAria: '打开神椿圣诞树',
    exitPreview: '退出预览',
  }),
  'zh-tw': Object.freeze({
    launcherLabel: '聖誕樹',
    launcherAria: '開啟神椿聖誕樹',
    exitPreview: '退出預覽',
  }),
  'zh-hk': Object.freeze({
    launcherLabel: '聖誕樹',
    launcherAria: '開啟神椿聖誕樹',
    exitPreview: '退出預覽',
  }),
  ja: Object.freeze({
    launcherLabel: 'クリスマスツリー',
    launcherAria: '神椿クリスマスツリーを開く',
    exitPreview: '終了',
  }),
  en: Object.freeze({
    launcherLabel: 'Christmas Tree',
    launcherAria: 'Open KAMITSUBAKI Christmas Tree',
    exitPreview: 'Exit',
  }),
});

export function normalizeLocaleKey(locale = 'zh') {
  const normalized = String(locale || 'zh').toLowerCase();
  if (normalized.startsWith('zh-tw') || normalized.startsWith('zh-hant-tw')) return 'zh-tw';
  if (normalized.startsWith('zh-hk') || normalized.startsWith('zh-hant-hk')) return 'zh-hk';
  if (normalized.startsWith('zh')) return 'zh';
  if (normalized.startsWith('ja')) return 'ja';
  return 'en';
}
