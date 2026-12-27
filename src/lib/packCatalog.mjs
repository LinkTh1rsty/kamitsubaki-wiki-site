import { databaseBrowseCopy } from './databaseBrowseCopy.mjs';
import { entityLabel } from './entityLabels.mjs';
import { imageAttributes } from './imageAssets.mjs';
import { packImage } from './packedImage.mjs';
import { unpackDatabaseRecords } from './packedDatabaseRecords.mjs';

export const PACKED_CATALOG_VERSION = 2;
export const CATALOG_COVER = Object.freeze({ widths: [192, 480], sizes: '240px' });

/** Repeated values are stored once and referenced by position. */
function table() {
  const values = [];
  const positions = new Map();
  return {
    values,
    add(value) {
      const key = JSON.stringify(value);
      if (!positions.has(key)) positions.set(key, values.push(value) - 1);
      return positions.get(key);
    },
  };
}

const list = (positions) => (positions.length ? positions : 0);

/** Column form of buildDatabaseCatalogData().records; unpackDatabaseRecords() reverses it. */
export function packDatabaseRecords(records, locale) {
  const copy = databaseBrowseCopy(locale);
  const [dirs, types, artists, projects, genres, images] = Array.from({ length: 6 }, table);
  const rows = { id: [], dir: [], type: [], title: [], summary: [], artists: [], projects: [], genres: [], year: [], image: [], words: [] };
  const sizes = records.find((record) => record.imageProps?.sizes)?.imageProps.sizes || '';
  const root = `/${locale}/database/`;
  for (const record of records) {
    const tail = `${record.id}/`;
    if (!record.url.startsWith(root) || !record.url.endsWith(`/${tail}`)) throw new Error(`Unexpected database URL: ${record.url}`);
    rows.id.push(record.id);
    rows.dir.push(dirs.add(record.url.slice(root.length, -tail.length)));
    rows.type.push(types.add([record.type, record.typeLabel, record.collection, copy.collections[record.collection]]));
    rows.title.push(record.title);
    rows.summary.push(record.summary || 0);
    rows.artists.push(list(record.artistIds.map((id, index) => artists.add([id, record.artistNames[index]]))));
    rows.projects.push(list(record.projectIds.map((id, index) => projects.add([id, record.projectNames[index]]))));
    rows.genres.push(list(record.genres.map((genre) => genres.add([genre, entityLabel(genre, locale)]))));
    rows.year.push(Number(record.year) || 0);
    rows.image.push(record.imageProps ? images.add(packImage(record.imageProps, sizes)) : -1);
    rows.words.push(0);
  }
  const payload = {
    v: PACKED_CATALOG_VERSION, locale, sizes,
    dirs: dirs.values, types: types.values, artists: artists.values, projects: projects.values,
    genres: genres.values, images: images.values, rows,
  };
  // Only search words the browser cannot derive from the visible fields are sent (aliases, tags, credits).
  unpackDatabaseRecords(payload).forEach((record, index) => {
    const words = new Set(records[index].searchText.split(' ').filter((word) => !record.searchText.includes(word)));
    if (words.size) rows.words[index] = [...words].join(' ');
  });
  return payload;
}

/** Card data for the category drawer, in registry order. */
export function buildCatalogCards(entries, locale, { articles = false } = {}) {
  return entries.map(({ url, data }) => {
    const type = articles ? data.articleCategory : data.entityType;
    const source = data.presentation?.image;
    return {
      url,
      title: data.name || data.title,
      romanized: data.romanizedName || data.romanizedTitle || '',
      summary: data.summary || '',
      fallback: data.description || data.profileTagline || data.romanizedName || data.releaseDate || '',
      author: data.author || '',
      type,
      typeLabel: entityLabel(type, locale),
      performers: [...new Set((data.performers || []).map((performer) => performer.entity).concat(data.primaryArtist || []).filter(Boolean))],
      creators: [...new Set((data.credits || []).map((credit) => credit.entity).filter(Boolean))],
      genres: data.genres || [],
      image: source ? { original: source, ...imageAttributes(source, CATALOG_COVER) } : null,
    };
  });
}

/** Column form of buildCatalogCards(); unpackCatalogCards() reverses it. */
export function packCatalogCards(cards, locale) {
  const [dirs, types, entities, genres, images] = Array.from({ length: 5 }, table);
  const rows = { slug: [], dir: [], type: [], title: [], romanized: [], summary: [], fallback: [], performers: [], creators: [], genres: [], image: [] };
  const { sizes } = CATALOG_COVER;
  for (const card of cards) {
    const [, dir, slug] = card.url.match(/^(.*\/)([^/]+)\/$/);
    rows.slug.push(slug);
    rows.dir.push(dirs.add(dir));
    rows.type.push(types.add([card.type, card.typeLabel]));
    rows.title.push(card.title);
    rows.romanized.push(card.romanized || 0);
    rows.summary.push(card.summary || 0);
    // Zero means "nothing extra": the summary, or else the romanized name, is the card text.
    rows.fallback.push(card.summary || card.fallback === card.romanized ? 0 : card.fallback);
    rows.performers.push(list(card.performers.map(entities.add)));
    rows.creators.push(list(card.creators.map(entities.add)));
    rows.genres.push(list(card.genres.map(genres.add)));
    if (card.image) {
      const { original, ...attributes } = card.image;
      rows.image.push(images.add([original, packImage(attributes, sizes)]));
    } else rows.image.push(-1);
  }
  if (cards.some((card) => card.author)) rows.author = cards.map((card) => card.author || 0);
  return {
    v: PACKED_CATALOG_VERSION, locale, sizes,
    dirs: dirs.values, types: types.values, entities: entities.values, genres: genres.values, images: images.values, rows,
  };
}
