export const OCCASION_STORAGE_KEY = 'kamitsubaki-occasion-preference';
export const OCCASION_PREVIEW_STORAGE_KEY = 'kamitsubaki-occasion-preview';
export const OCCASION_DATE_STORAGE_KEY = 'kamitsubaki-occasion-preview-date';

// Lightweight schedule-only registry imported by BaseLayout/occasionBootstrap.
// Heavy artwork manifests, QR matrices and localized copy live in ./registry.mjs
// and are only dynamically loaded when an occasion is actually active.
export const occasionScheduleRegistry = Object.freeze([
  Object.freeze({
    id: 'christmas',
    priority: 10,
    schedule: Object.freeze({
      startMonth: 12,
      startDay: 15,
      endMonth: 12,
      endDay: 26,
    }),
    keywords: Object.freeze([
      'christmas',
      'merry christmas',
      'xmas',
      'silent night',
      '1225',
      '12/25',
      '12.25',
      '圣诞',
      '圣诞节',
      '圣诞快乐',
      '圣诞树',
      '圣夜',
      '平安夜',
      '聖誕',
      '聖誕節',
      '聖誕快樂',
      '聖誕樹',
      '聖夜',
      'クリスマス',
      'メリークリスマス',
      'クリスマスツリー',
    ]),
  }),
]);

export function findOccasionScheduleById(id, registry = occasionScheduleRegistry) {
  if (!id) return null;
  const normalized = String(id).trim().toLowerCase();
  return registry.find((entry) => entry.id === normalized) ?? null;
}
