import type { APIRoute } from 'astro';
import { supportedLocales } from '../../lib/i18n.mjs';
import { getEntityRegistry } from '../../lib/entityRegistry.mjs';
import { buildDatabaseCatalogData } from '../../lib/databaseCatalogData.mjs';
import { packDatabaseRecords } from '../../lib/packCatalog.mjs';

export const prerender = true;

export function getStaticPaths() {
  return supportedLocales.map((locale) => ({ params: { locale } }));
}

export const GET: APIRoute = async ({ params }) => {
  const locale = params.locale || 'zh';
  const registry = await getEntityRegistry();
  const { records } = buildDatabaseCatalogData(registry, locale);
  return new Response(JSON.stringify(packDatabaseRecords(records, locale)), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
