import type { APIRoute } from 'astro';
import { buildEntityIndex } from '../../../lib/entityIndex.mjs';
import { supportedLocales } from '../../../lib/i18n.mjs';

export const prerender = true;

export function getStaticPaths() {
  return supportedLocales.map((locale) => ({ params: { locale } }));
}

export const GET: APIRoute = async ({ params, site }) => {
  const locale = params.locale || 'zh';
  const origin = (
    import.meta.env.PUBLIC_SITE_URL ||
    site?.origin ||
    'https://kamitsubaki.wiki'
  ).replace(/\/$/u, '');
  const entities = await buildEntityIndex(locale, origin);

  const nodes = entities.map((entry) => ({
    id: entry.entityId,
    entryId: entry.id,
    url: entry.path,
    title: entry.title,
    kind: entry.kind,
    subtitle: entry.subtitle || '',
    year: entry.year || '',
    image: typeof entry.image === 'string' && /^(?:\/|https?:\/\/)/u.test(entry.image) ? entry.image : '',
    aliases: Array.isArray(entry.identityAliases) ? entry.identityAliases.slice(0, 10) : [],
    artists: Array.isArray(entry.artists) ? entry.artists.slice(0, 4) : [],
    description: String(entry.description || '').slice(0, 220),
    sections: Array.isArray(entry.sections)
      ? entry.sections.slice(0, 6).map((section) => ({
          title: section.title,
          anchor: section.anchor,
          excerpt: String(section.excerpt || '').slice(0, 140),
        }))
      : [],
    related: Array.isArray(entry.relatedIds) ? entry.relatedIds.slice(0, 32) : [],
  }));

  const byKind: Record<string, number> = {};
  for (const node of nodes) {
    byKind[node.kind] = (byKind[node.kind] || 0) + 1;
  }

  return new Response(
    JSON.stringify({
      version: 2,
      schema: 'kamitsubaki-wiki-observer-graph',
      generatedAt: new Date().toISOString(),
      locale,
      origin,
      nodeCount: nodes.length,
      stats: byKind,
      nodes,
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
      },
    },
  );
};
