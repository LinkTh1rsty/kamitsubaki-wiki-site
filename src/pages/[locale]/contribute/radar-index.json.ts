import type { APIRoute } from 'astro';
import { buildRadarIndex } from '../../../lib/completionRadar.mjs';
import { entityLocales, getEntityRegistry } from '../../../lib/entityRegistry.mjs';

export function getStaticPaths() {
  return entityLocales.map(locale => ({ params: { locale } }));
}

export const GET: APIRoute = async ({ params }) => {
  const registry = await getEntityRegistry();
  const index = buildRadarIndex(registry.list(params.locale));
  return new Response(JSON.stringify(index), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
