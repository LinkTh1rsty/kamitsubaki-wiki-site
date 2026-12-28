import { findOccasionScheduleById, occasionScheduleRegistry } from './schedule.mjs';

export const occasionPreferenceValues = Object.freeze(['on', 'off']);

export function normalizeOccasionPreference(value) {
  return value === 'off' ? 'off' : 'on';
}

export function parseOccasionDate(input) {
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return {
      year: input.getFullYear(),
      month: input.getMonth() + 1,
      day: input.getDate(),
    };
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const fullMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
    if (fullMatch) {
      const year = Number(fullMatch[1]);
      const month = Number(fullMatch[2]);
      const day = Number(fullMatch[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return { year, month, day };
      }
    }
    const shortMatch = /^(\d{1,2})-(\d{1,2})$/.exec(trimmed);
    if (shortMatch) {
      const month = Number(shortMatch[1]);
      const day = Number(shortMatch[2]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return { year: new Date().getFullYear(), month, day };
      }
    }
  }
  return null;
}

function toMonthDayKey(month, day) {
  return month * 100 + day;
}

export function isDateInSchedule(month, day, schedule) {
  if (!schedule) return false;
  const current = toMonthDayKey(month, day);
  const start = toMonthDayKey(schedule.startMonth, schedule.startDay);
  const end = toMonthDayKey(schedule.endMonth, schedule.endDay);
  if (start <= end) {
    return current >= start && current <= end;
  }
  return current >= start || current <= end;
}

export function readOccasionQueryParams(search = '') {
  if (!search) return { occasionParam: null, dateParam: null };
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const rawOccasion = params.get('occasion');
  const rawDate = params.get('occasion_date');
  return {
    occasionParam: rawOccasion ? rawOccasion.trim().toLowerCase() : null,
    dateParam: rawDate ? rawDate.trim() : null,
  };
}

export function resolveActiveOccasion({
  registry = occasionScheduleRegistry,
  now = new Date(),
  preference = 'on',
  search = '',
  storedPreviewId = null,
  storedPreviewDate = null,
} = {}) {
  const normalizedPreference = normalizeOccasionPreference(preference);
  const { occasionParam, dateParam } = readOccasionQueryParams(search);

  if (occasionParam === 'off' || occasionParam === 'none' || occasionParam === 'reset') {
    return {
      occasion: null,
      source: 'none',
      isPreview: false,
      preference: normalizedPreference,
      previewAction: 'clear',
    };
  }

  if (occasionParam) {
    const forced = findOccasionScheduleById(occasionParam, registry);
    if (forced) {
      return {
        occasion: forced,
        source: 'preview',
        isPreview: true,
        preference: normalizedPreference,
        previewAction: 'set-id',
        previewId: forced.id,
      };
    }
  }

  const parsedQueryDate = parseOccasionDate(dateParam);
  const parsedStoredDate = parseOccasionDate(storedPreviewDate);
  const activeDate = parsedQueryDate ?? parsedStoredDate ?? parseOccasionDate(now);
  const isDatePreview = Boolean(parsedQueryDate || parsedStoredDate);

  if (storedPreviewId && !parsedQueryDate) {
    const forcedStored = findOccasionScheduleById(storedPreviewId, registry);
    if (forcedStored) {
      return {
        occasion: forcedStored,
        source: 'preview',
        isPreview: true,
        preference: normalizedPreference,
        previewAction: 'keep',
        previewId: forcedStored.id,
      };
    }
  }

  if (normalizedPreference === 'off' && !isDatePreview) {
    return {
      occasion: null,
      source: 'none',
      isPreview: false,
      preference: normalizedPreference,
      previewAction: 'none',
    };
  }

  if (!activeDate) {
    return {
      occasion: null,
      source: 'none',
      isPreview: false,
      preference: normalizedPreference,
      previewAction: 'none',
    };
  }

  const matched = [...registry]
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    .find((entry) => isDateInSchedule(activeDate.month, activeDate.day, entry.schedule));

  if (!matched) {
    return {
      occasion: null,
      source: 'none',
      isPreview: isDatePreview,
      preference: normalizedPreference,
      previewAction: parsedQueryDate ? 'set-date' : 'none',
      previewDate: parsedQueryDate ? dateParam : undefined,
    };
  }

  return {
    occasion: matched,
    source: isDatePreview ? 'preview' : 'schedule',
    isPreview: isDatePreview,
    preference: normalizedPreference,
    previewAction: parsedQueryDate ? 'set-date' : 'none',
    previewDate: parsedQueryDate ? dateParam : undefined,
  };
}

export function matchesOccasionKeyword(occasion, query) {
  if (!occasion?.keywords?.length || !query) return false;
  const normalized = String(query).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return false;
  return occasion.keywords.some((keyword) => keyword.toLowerCase() === normalized);
}
