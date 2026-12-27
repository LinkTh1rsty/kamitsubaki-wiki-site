import { unpackImage } from './packedImage.mjs';

// Kept apart from the database codec, whose search folding needs the OpenCC tables.
/** Rebuild the cards written by packCatalogCards(). Browser-safe. */
export function unpackCatalogCards(payload) {
  const { sizes, dirs, types, entities, genres, images, rows } = payload;
  const pick = (table, column, index) => (rows[column][index] || []).map((position) => table[position]);
  return rows.slug.map((slug, index) => {
    const [type, typeLabel] = types[rows.type[index]];
    const title = rows.title[index];
    const romanized = rows.romanized[index] || '';
    const summary = rows.summary[index] || '';
    const image = rows.image[index];
    const [original, packed] = image < 0 ? [] : images[image];
    return {
      url: `${dirs[rows.dir[index]]}${slug}/`,
      title,
      text: String(summary || (rows.fallback[index] === 0 ? romanized : rows.fallback[index])),
      type,
      typeLabel,
      performers: pick(entities, 'performers', index),
      creators: pick(entities, 'creators', index),
      genres: pick(genres, 'genres', index),
      image: original ? { original, ...unpackImage(packed, sizes) } : null,
      search: `${title} ${romanized} ${summary} ${rows.author?.[index] || ''}`.toLowerCase(),
    };
  });
}

/** The category drawer's filters: plain substring search plus one perspective at a time. */
export function filterCatalogCards(cards, { q = '', type = '', perspective = '', person = '', genre = '' } = {}) {
  const query = String(q).toLowerCase();
  const people = perspective === 'creator' ? 'creators' : 'performers';
  return cards.filter(
    (card) =>
      (!type || card.type === type) &&
      (perspective === 'genre'
        ? !genre || card.genres.includes(genre)
        : !person || card[people].includes(person)) &&
      (!query || card.search.includes(query)),
  );
}
