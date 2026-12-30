import type { APIRoute } from 'astro';
import { getEntityRegistry } from '../lib/entityRegistry.mjs';
import { buildPassportMediaMap } from '../lib/observerPassport3dData.mjs';
import galleryEntities from '../data/gallery-entities.json';

export const GET: APIRoute = async () =>
  Response.json(buildPassportMediaMap(await getEntityRegistry(), { galleryEntities }));
