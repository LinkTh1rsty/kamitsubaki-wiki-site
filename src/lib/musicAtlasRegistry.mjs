import { getEntityRegistry } from './entityRegistry.mjs';
import { buildMusicAtlas, musicAtlasPath, serializeAtlasQuery } from './musicAtlas.mjs';

const catalogs = new WeakMap();

export async function getMusicAtlas(locale, registry = null) {
  registry ??= await getEntityRegistry();
  if (!catalogs.has(registry)) catalogs.set(registry, new Map());
  const locales = catalogs.get(registry);
  if (!locales.has(locale)) locales.set(locale, buildMusicAtlas(registry, locale));
  return locales.get(locale);
}

export async function musicAtlasEntryLinks(data, locale, registry) {
  if (data.schemaVersion !== 2) return [];
  const path = `/${locale}${musicAtlasPath}`;
  const link = (label, state) => ({ label, href: `${path}?${serializeAtlasQuery(state)}` });
  if (data.entityType === 'work-track') return [link('entry', { q: data.id })];
  if (!['person', 'virtual-avatar', 'unit', 'software-voice', 'work-release', 'live-event'].includes(data.entityType)) return [];
  const atlas = await getMusicAtlas(locale, registry);
  const { id } = data;
  if (Object.hasOwn(atlas.releases, id)) return [link('releaseEntry', { release: id })];
  if (Object.hasOwn(atlas.events, id)) return [link('liveEntry', { event: id })];
  const links = [];
  if (Object.hasOwn(atlas.artists, id)) links.push(link('artistEntry', { artists: [id] }));
  if (Object.hasOwn(atlas.creators, id)) links.push(link('creatorEntry', { creator: id }));
  return links;
}
