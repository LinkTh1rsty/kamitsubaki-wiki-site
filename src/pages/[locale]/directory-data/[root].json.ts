import type { APIRoute } from 'astro';
import { supportedLocales } from '../../../lib/i18n.mjs';
import { getEntityRegistry } from '../../../lib/entityRegistry.mjs';
import { buildClassificationTree } from '../../../lib/classificationTree.mjs';
import { buildRootDirectoryPayload } from '../../../lib/classificationDirectoryBuild.mjs';

export const prerender = true;

export async function getStaticPaths() {
  const registry = await getEntityRegistry();
  const paths = [];
  for (const locale of supportedLocales) {
    const tree = buildClassificationTree(registry, locale);
    for (const rootNode of tree) {
      paths.push({
        params: { locale, root: rootNode.id },
      });
    }
  }
  return paths;
}

export const GET: APIRoute = async ({ params }) => {
  const locale = params.locale || 'zh';
  const rootId = params.root || 'people';
  const registry = await getEntityRegistry();
  const tree = buildClassificationTree(registry, locale);
  const rootNode = tree.find((node) => node.id === rootId);
  if (!rootNode) {
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  const payload = buildRootDirectoryPayload(registry, rootNode, locale);
  return new Response(JSON.stringify(payload), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
