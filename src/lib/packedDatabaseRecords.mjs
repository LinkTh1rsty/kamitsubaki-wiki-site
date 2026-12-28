import { foldCjkSearchText } from './cjkSearch.mjs';
import { unpackImage } from './packedImage.mjs';

/** Rebuild the rows written by packDatabaseRecords(). Browser-safe. */
export function unpackDatabaseRecords(payload) {
  const { locale, sizes, dirs, types, artists, projects, genres, images, rows } = payload;
  const pick = (table, column, index) => (rows[column][index] || []).map((position) => table[position]);
  // Shared names are folded once, not once per record.
  const folded = new Map();
  const fold = (value) => {
    if (!folded.has(value)) folded.set(value, foldCjkSearchText(value));
    return folded.get(value);
  };
  return rows.id.map((id, index) => {
    const [type, typeLabel, collection, collectionLabel] = types[rows.type[index]];
    const recordArtists = pick(artists, 'artists', index);
    const recordProjects = pick(projects, 'projects', index);
    const recordGenres = pick(genres, 'genres', index);
    const title = rows.title[index];
    const summary = rows.summary[index] || '';
    const year = rows.year[index] ? String(rows.year[index]) : null;
    const image = rows.image[index];
    let searchText;
    return {
      id,
      title,
      summary,
      url: `/${locale}/database/${dirs[rows.dir[index]]}${id}/`,
      type,
      typeLabel,
      collection,
      artistIds: recordArtists.map(([artist]) => artist),
      artistNames: recordArtists.map(([, name]) => name),
      projectIds: recordProjects.map(([project]) => project),
      projectNames: recordProjects.map(([, name]) => name),
      genres: recordGenres.map(([genre]) => genre),
      year,
      imageProps: image < 0 ? null : unpackImage(images[image], sizes),
      // Folding every row is the one costly step, so it waits for the first text search.
      get searchText() {
        searchText ??= [
          id,
          foldCjkSearchText(`${title} ${summary}`),
          year || '',
          ...[type, typeLabel, collection, collectionLabel].map(fold),
          ...[...recordArtists.flat(), ...recordProjects.map(([, name]) => name), ...recordGenres.flat()].map(fold),
          rows.words[index] || '',
        ].join(' ');
        return searchText;
      },
    };
  });
}
