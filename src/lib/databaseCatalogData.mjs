import { entityLabel } from './entityLabels.mjs';
import { imageAttributes } from './imageAssets.mjs';
import { DATABASE_ARTWORK_FALLBACKS } from './databaseArtwork.mjs';
import { toDatabaseRecord, collectDatabaseFacets } from './databaseBrowse.mjs';
import { databaseBrowseCopy } from './databaseBrowseCopy.mjs';
import { foldCjkSearchText } from './cjkSearch.mjs';

export const DATABASE_COLLECTION_ORDER = ['people', 'music', 'projects', 'lives', 'organizations', 'lore', 'isotopes'];

export function buildDatabaseCatalogData(registry, locale = 'zh') {
  const copy = databaseBrowseCopy(locale);
  const entities = registry.list(locale).filter((e) => e.data.entityType !== 'editorial-article');
  const peopleById = new Map(
    entities
      .filter((e) => ['person', 'virtual-avatar', 'unit', 'software-voice'].includes(e.data.entityType))
      .map((e) => [e.data.id, e.data]),
  );
  const projectsById = new Map(
    entities.filter((e) => e.data.entityType === 'project').map((e) => [e.data.id, e.data]),
  );
  const records = entities
    .flatMap((entity) => {
      const relatedProjectIds = registry
        .getRelations(entity.data.id)
        .filter((edge) => projectsById.has(edge.target))
        .map((edge) => edge.target);
      const record = toDatabaseRecord(entity, locale, { peopleById, projectsById, relatedProjectIds });
      if (!record) return [];
      const typeLabel = entityLabel(record.type, locale);
      const searchText = foldCjkSearchText(
        [
          record.searchText,
          typeLabel,
          copy.collections[record.collection],
          ...record.genres.map((genre) => entityLabel(genre, locale)),
        ].join(' '),
      );
      const artwork =
        record.image && !/^https?:\/\/placehold\.co(?:\/|$)/i.test(record.image)
          ? record.image
          : DATABASE_ARTWORK_FALLBACKS[record.id];
      const imageProps = artwork
        ? imageAttributes(artwork, {
            widths: [192, 480, 960],
            sizes: '(max-width:760px) 50vw, (max-width:1050px) 46vw, (max-width:1440px) 30vw, 450px',
          })
        : null;
      return [{ ...record, searchText, typeLabel, imageProps, sortOrder: entity.data.presentation?.sortOrder ?? 999 }];
    })
    .sort(
      (a, b) =>
        DATABASE_COLLECTION_ORDER.indexOf(a.collection) - DATABASE_COLLECTION_ORDER.indexOf(b.collection) ||
        a.sortOrder - b.sortOrder ||
        a.title.localeCompare(b.title, locale),
    );
  const facets = collectDatabaseFacets(records);
  const collections = DATABASE_COLLECTION_ORDER.filter((id) => records.some((record) => record.collection === id)).map(
    (id) => ({
      id,
      label: copy.collections[id],
      count: records.filter((record) => record.collection === id).length,
    }),
  );
  return { records, facets, collections, copy };
}
