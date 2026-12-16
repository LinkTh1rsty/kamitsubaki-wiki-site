import type { APIRoute } from 'astro';
import {
  aiIndexCollections,
  buildAiIndexShardDescriptors,
} from '../lib/aiIndex.mjs';
import { supportedLocales } from '../lib/i18n.mjs';

export const prerender = true;

// v3 lightweight manifest: all full-text AI retrieval payloads live in
// locale/collection shards (/ai-index/{locale}/{collection}.json), keeping
// this root index under a few KiB well below the Cloudflare Pages 25 MiB cap.
export const GET: APIRoute = async () => {
  const shards = buildAiIndexShardDescriptors(supportedLocales);

  return new Response(JSON.stringify({
    version: 3,
    schema: 'kamitsubaki-wiki-ai-index',
    generatedAt: new Date().toISOString(),
    layout: 'locale-collection-shards',
    shardCount: shards.length,
    locales: supportedLocales,
    collections: aiIndexCollections,
    shards,
    compatibility: 'v3-sharded-manifest',
    entries: [],
  }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
};
