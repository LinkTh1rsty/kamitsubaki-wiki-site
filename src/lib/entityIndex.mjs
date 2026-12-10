import { getEntityRegistry, entityBody } from './entityRegistry.mjs';
import {
  cleanIndexText,
  buildIndexDescription,
  buildIndexAliases,
  extractIndexHeadings,
  extractIndexSections,
} from './searchIndex.mjs';
import { foldCjkSearchText } from './cjkSearch.mjs';

const entityIndexCache = new WeakMap();

function uniqueTrimmed(values) {
  const seen = new Set();
  const output = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const normalized = value.replace(/\s+/gu, ' ').trim();
    const key = normalized.toLocaleLowerCase();
    if (!normalized || seen.has(key)) continue;
    seen.add(key);
    output.push(normalized);
  }
  return output;
}

function splitCompoundNames(value) {
  const text = String(value || '').trim();
  if (!text || !/\s\/\s|｜/u.test(text)) return [];
  return text
    .split(/\s\/\s|｜/u)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
}

function extractEntityYear(data) {
  for (const candidate of [
    data.releaseDate,
    data.date,
    data.publishedAt,
    data.debutDate,
    data.year,
  ]) {
    const match = /\b(19|20)\d{2}\b/u.exec(String(candidate || ''));
    if (match) return match[0];
  }
  return '';
}

function resolveRelatedEntityIds(entry, incomingByTarget) {
  const data = entry.data || {};
  const ids = new Set();
  const add = (id) => {
    if (typeof id === 'string' && id && id !== data.id) ids.add(id);
  };

  add(data.primaryArtist);
  add(data.belongToUniverse);
  for (const performer of data.performers || []) {
    add(typeof performer === 'string' ? performer : performer?.entity);
  }
  for (const headliner of data.headliners || []) add(headliner);
  for (const guest of data.guestPerformers || []) add(guest);
  for (const credit of data.credits || []) {
    add(typeof credit === 'string' ? credit : credit?.entity);
  }
  for (const relation of data.relations || []) {
    add(relation?.target);
  }
  for (const incoming of incomingByTarget.get(data.id) || []) {
    add(incoming);
  }

  return [...ids].slice(0, 16);
}

function collectRelatedMetadata(entry, entityById) {
  const data = entry.data || {};
  const artistIds = uniqueTrimmed([
    data.primaryArtist,
    ...(data.performers || []).map((item) => (typeof item === 'string' ? item : item?.entity)),
    ...(data.headliners || []),
    ...(data.guestPerformers || []),
  ]);
  const creditIds = uniqueTrimmed(
    (data.credits || []).map((item) => (typeof item === 'string' ? item : item?.entity)),
  );
  const projectIds = uniqueTrimmed([
    data.belongToUniverse,
    ...(data.relations || []).map((item) => item?.target),
  ]);

  const artistNames = [];
  const extraAliases = [];

  for (const id of artistIds) {
    const target = entityById.get(id);
    if (!target) continue;
    const targetName = target.data.name || target.data.title;
    if (targetName) artistNames.push(targetName);
    extraAliases.push(
      targetName,
      target.data.romanizedName,
      target.data.romanizedTitle,
      ...(target.data.aliases || []),
    );
  }

  for (const id of [...creditIds, ...projectIds]) {
    const target = entityById.get(id);
    if (!target) continue;
    extraAliases.push(target.data.name || target.data.title, target.data.romanizedName);
  }

  return {
    artistNames: uniqueTrimmed(artistNames).slice(0, 4),
    extraAliases: uniqueTrimmed(extraAliases),
  };
}

export async function buildEntityIndex(locale, origin = '') {
  const registry = await getEntityRegistry();
  let localeMap = entityIndexCache.get(registry);
  if (!localeMap) {
    localeMap = new Map();
    entityIndexCache.set(registry, localeMap);
  }

  const cacheKey = `${locale}::${origin}`;
  if (localeMap.has(cacheKey)) {
    return localeMap.get(cacheKey);
  }

  const list = registry.list(locale);
  const entityById = new Map(list.map((entry) => [entry.data.id, entry]));
  const incomingByTarget = new Map();

  for (const entry of list) {
    const sourceId = entry.data.id;
    const targets = [
      entry.data.primaryArtist,
      entry.data.belongToUniverse,
      ...(entry.data.performers || []).map((item) => (typeof item === 'string' ? item : item?.entity)),
      ...(entry.data.headliners || []),
      ...(entry.data.relations || []).map((item) => item?.target),
    ];
    for (const targetId of targets) {
      if (!targetId || targetId === sourceId) continue;
      let bucket = incomingByTarget.get(targetId);
      if (!bucket) {
        bucket = new Set();
        incomingByTarget.set(targetId, bucket);
      }
      if (bucket.size < 24) bucket.add(sourceId);
    }
  }

  const entries = list.map((entry) => {
    const data = entry.data;
    const title = data.name || data.title || data.id;
    const body = entityBody(entry);
    const { artistNames, extraAliases } = collectRelatedMetadata(entry, entityById);
    const year = extractEntityYear(data);
    const aliases = buildIndexAliases(data, extraAliases);
    const description = buildIndexDescription(data, body);
    const headings = extractIndexHeadings(body);
    const sections = extractIndexSections(body, 12);
    const relatedIds = resolveRelatedEntityIds(entry, incomingByTarget);

    const rubyReadings = [...body.matchAll(/\{\{ruby::([^:}]+)::([^:}]+)(?:::[^}]+)?\}\}/gu)]
      .filter((match) => foldCjkSearchText(match[1]) === foldCjkSearchText(title))
      .map((match) => match[2]);

    const identityAliases = uniqueTrimmed([
      title,
      ...splitCompoundNames(title),
      data.romanizedName,
      data.romanizedTitle,
      ...(data.aliases || []),
      ...rubyReadings,
    ]);

    const subtitleParts = [];
    if (artistNames.length > 0 && !artistNames.includes(title)) {
      subtitleParts.push(artistNames.slice(0, 2).join(' / '));
    }
    if (year) subtitleParts.push(year);
    const subtitle = subtitleParts.join(' · ');

    const metadataPrefix = uniqueTrimmed([
      ...artistNames,
      year,
      ...(data.tags || []).slice(0, 6),
      ...(data.genres || []).slice(0, 4),
    ]).join(' ');
    const cleanedBody = cleanIndexText(body, 5800);
    const text = metadataPrefix
      ? cleanIndexText(`${metadataPrefix} ${cleanedBody}`, 6000)
      : cleanedBody;

    return {
      id: `entity:${data.id}`,
      title,
      aliases,
      identityAliases,
      path: entry.url,
      url: origin + entry.url,
      locale,
      kind: data.entityType,
      entityId: data.id,
      translationKey: data.id,
      subtitle,
      year,
      artists: artistNames,
      relatedIds,
      description,
      headings,
      sections,
      image: data.presentation?.image,
      titleKey: foldCjkSearchText(title),
      aliasKey: foldCjkSearchText(aliases.join(' ')),
      descriptionKey: foldCjkSearchText(description),
      headingKey: foldCjkSearchText(headings.join(' ')),
      text,
    };
  });

  localeMap.set(cacheKey, entries);
  return entries;
}
