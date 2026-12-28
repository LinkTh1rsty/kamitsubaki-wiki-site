import type { APIRoute } from 'astro';
import { getEntityRegistry } from '../../../lib/entityRegistry.mjs';
import { supportedLocales } from '../../../lib/i18n.mjs';
import { buildPassportCatalog } from '../../../lib/observerPassport.mjs';
import publicationManifest from '../../../../gallery-publication-manifest.json';
import galleryEntities from '../../../data/gallery-entities.json';

export function getStaticPaths() {
  return supportedLocales.map((locale) => ({ params: { locale } }));
}

export const GET: APIRoute = async ({ params }) =>
  Response.json(buildPassportCatalog(await getEntityRegistry(), params.locale ?? 'zh', {
    publications: publicationManifest.items, galleryEntities,
  }));
