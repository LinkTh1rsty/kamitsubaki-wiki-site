import type { APIRoute } from 'astro';
import { getEntityRegistry } from '../lib/entityRegistry.mjs';

export const prerender = true;

export const GET: APIRoute = async () => {
  const registry = await getEntityRegistry();
  const covers: Record<string, string> = {};
  for (const { data } of registry.list('zh')) {
    const img = data?.presentation?.image;
    if (typeof img === 'string' && img.startsWith('/')) {
      covers[data.id] = img;
    }
  }
  return Response.json(covers);
};
