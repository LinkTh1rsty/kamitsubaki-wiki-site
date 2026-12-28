const whitespacePattern = /\s+/gu;

function uniqueStrings(values, maxLength = 160) {
  const seen = new Set();
  const output = [];

  for (const value of values) {
    const normalized = String(value || '').replace(whitespacePattern, ' ').trim().slice(0, maxLength);
    const key = normalized.toLocaleLowerCase();
    if (!normalized || seen.has(key)) continue;
    seen.add(key);
    output.push(normalized);
  }

  return output;
}

export function flattenIndexMetadata(value, options = {}, path = []) {
  const ignoredKeys = new Set(options.ignoredKeys ?? [
    'license',
    'theme',
    'officialLinks',
    'featuredEntries',
  ]);

  if (value === null || value === undefined || typeof value === 'boolean') return [];
  if (typeof value === 'string' || typeof value === 'number') return [String(value)];
  if (Array.isArray(value)) {
    return value.flatMap((item) => flattenIndexMetadata(item, options, path));
  }
  if (typeof value !== 'object') return [];

  return Object.entries(value).flatMap(([key, nestedValue]) =>
    ignoredKeys.has(key) ? [] : flattenIndexMetadata(nestedValue, options, [...path, key])
  );
}

export function cleanIndexText(value, maxLength = 7000) {
  return String(value || '')
    .replace(/^---[\s\S]*?---/u, ' ')
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/~~~[\s\S]*?~~~/gu, ' ')
    .replace(/@\[[^\]]+\]\([^)]+\)/gu, ' ')
    .replace(/\{\{ruby::([^}:]+)::([^}:]+)(?:::([^}]+))?\}\}/gu, '$1 $2 $3')
    .replace(/\{\{abbr::([^}:]+)::([^}]+)\}\}/gu, '$1 $2')
    .replace(/\{\{(?:spoiler|mark|kbd|small|sub|sup)::([^}]+)\}\}/gu, '$1')
    .replace(/\{\{[^}]+\}\}/gu, ' ')
    .replace(/<rt[^>]*>[\s\S]*?<\/rt>/giu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/\[(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?\]/gu, ' ')
    .replace(/^[|:\-\s]+$/gmu, ' ')
    .replace(/[\[\]#*_>`~|]/gu, ' ')
    .replace(whitespacePattern, ' ')
    .trim()
    .slice(0, maxLength);
}

function splitCompoundTitle(value) {
  const text = String(value || '').trim();
  if (!text || !/\s\/\s|｜/u.test(text)) return [];
  return text
    .split(/\s\/\s|｜/u)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
}

export function slugifyHeading(text) {
  return String(text || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/\s+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-|-$/gu, '');
}

export function extractIndexSections(body, maxSections = 16) {
  const sections = [];
  const seenSlugs = new Map();
  const lines = String(body || '').split(/\r?\n/u);
  let current = null;

  for (const rawLine of lines) {
    const match = /^(#{1,3})\s+(.+)$/u.exec(rawLine.trim());
    if (match) {
      if (current) sections.push(current);
      if (sections.length >= maxSections) {
        current = null;
        break;
      }
      const title = cleanIndexText(match[2], 120);
      const baseSlug = slugifyHeading(title) || `section-${sections.length + 1}`;
      const count = seenSlugs.get(baseSlug) || 0;
      seenSlugs.set(baseSlug, count + 1);
      const anchor = count === 0 ? baseSlug : `${baseSlug}-${count}`;
      current = {
        level: match[1].length,
        title,
        anchor,
        excerpt: '',
      };
      continue;
    }

    if (current && current.excerpt.length < 220) {
      const cleaned = cleanIndexText(rawLine, 220);
      if (cleaned) {
        current.excerpt = current.excerpt
          ? `${current.excerpt} ${cleaned}`.slice(0, 220)
          : cleaned;
      }
    }
  }

  if (current && sections.length < maxSections) {
    sections.push(current);
  }

  return sections.filter((section) => section.title);
}

export function extractIndexHeadings(body, maxHeadings = 24) {
  const headings = [];
  for (const match of String(body || '').matchAll(/^#{1,4}\s+(.+)$/gmu)) {
    headings.push(cleanIndexText(match[1], 120));
    if (headings.length >= maxHeadings) break;
  }
  return uniqueStrings(headings, 120);
}

export function buildIndexAliases(data, extra = []) {
  const performerNames = Array.isArray(data.performers)
    ? data.performers.flatMap((item) =>
        typeof item === 'string' ? [item] : [item?.name, item?.displayName],
      )
    : [];
  const creditNames = Array.isArray(data.credits)
    ? data.credits.map((item) => (typeof item === 'string' ? item : item?.name))
    : [];

  return uniqueStrings([
    data.name,
    ...splitCompoundTitle(data.name),
    data.romanizedName,
    data.title,
    ...splitCompoundTitle(data.title),
    data.romanizedTitle,
    data.artist,
    data.code,
    ...(Array.isArray(data.aliases) ? data.aliases : []),
    ...performerNames,
    ...creditNames,
    ...(Array.isArray(data.tags) ? data.tags : []),
    ...(Array.isArray(data.genres) ? data.genres : []),
    ...(Array.isArray(data.seo?.keywords) ? data.seo.keywords : []),
    ...(Array.isArray(extra) ? extra : []),
  ]);
}

export function buildIndexDescription(data, body) {
  const authored = data.description || data.summary || data.profileTagline || data.seo?.description;
  if (authored) return cleanIndexText(authored, 360);

  const withoutHeading = String(body || '')
    .replace(/^#{1,6}\s+.*$/gmu, ' ')
    .split(/\n\s*\n/gu)
    .map((paragraph) => cleanIndexText(paragraph, 360))
    .find((paragraph) => paragraph.length >= 24);
  return withoutHeading || '';
}

export function buildIndexStats(entries) {
  const byLocale = {};
  const byKind = {};

  for (const entry of entries) {
    byLocale[entry.locale] = (byLocale[entry.locale] || 0) + 1;
    byKind[entry.kind] = (byKind[entry.kind] || 0) + 1;
  }

  return { total: entries.length, byLocale, byKind };
}
