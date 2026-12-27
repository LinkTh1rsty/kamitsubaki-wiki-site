import type { APIRoute } from 'astro';
import { supportedLocales } from '../../../lib/i18n.mjs';
import { getEntityRegistry } from '../../../lib/entityRegistry.mjs';
import { buildCatalogCards, packCatalogCards } from '../../../lib/packCatalog.mjs';

export const prerender = true;

export function getStaticPaths() {
  return supportedLocales.map((locale) => ({ params: { locale } }));
}

/** Every record behind the category drawer; the pages themselves only render the first screen. */
export const GET: APIRoute = async ({ params }) => {
  const locale = params.locale || 'zh';
  const registry = await getEntityRegistry();
  const entries = registry.list(locale).filter((entry) => entry.data.entityType !== 'editorial-article');
  return new Response(JSON.stringify(packCatalogCards(buildCatalogCards(entries, locale), locale)), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
