import type { APIRoute } from 'astro';
import { entityLocales, getEntityRegistry } from '../../../lib/entityRegistry.mjs';
import { buildChallengeIndex, serializeChallengeIndex } from '../../../lib/dailyChallengeCatalog.mjs';

export function getStaticPaths() {
  return entityLocales.map((locale) => ({ params: { locale } }));
}

export const GET: APIRoute = async ({ params }) => {
  const index = buildChallengeIndex(await getEntityRegistry(), params.locale || 'zh');
  return new Response(serializeChallengeIndex(index), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
