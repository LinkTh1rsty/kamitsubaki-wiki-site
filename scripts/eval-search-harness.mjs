#!/usr/bin/env node
/**
 * Kamitsubaki Wiki — Search Recall & Performance Eval Harness
 * Runs against built `dist/` artifacts to verify:
 * 1. Top-K recall on real multi-lingual Kamitsubaki queries
 * 2. Zero-result accuracy (no 1,000+ CJK single-char noise pollution)
 * 3. Pagefind lazy shard request budget (prevents 100-shard download regression)
 * 4. Cloudflare Pages asset count & single-file size safety margins
 */
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { foldCjkSearchText } from '../src/lib/cjkSearch.mjs';
import { hydrateIdentityIndex } from '../src/lib/searchIdentity.mjs';
import { searchPagefind } from '../src/lib/pagefindSearch.mjs';

const distDir = resolve(process.argv[2] || 'dist');
const locale = 'zh';
const pagefindDir = join(distDir, 'pagefind', locale);

const GOLDEN_QUERIES = [
  { query: '花谱', expectInTop3: ['kaf'], label: 'Simplified artist exact' },
  { query: '花譜', expectInTop3: ['kaf'], label: 'Japanese artist exact' },
  { query: 'KAF', expectInTop3: ['kaf'], label: 'Romanized artist exact' },
  { query: '明透', expectInTop3: ['asu'], label: 'Compound slash title split' },
  { query: '存流', expectInTop3: ['aru'], label: 'Compound slash title split 2' },
  { query: '情绪', expectInTop3: ['isekaijoucho'], label: 'Simplified 情绪 CJK parity' },
  { query: '情緒', expectInTop3: ['isekaijoucho'], label: 'Traditional/JP 情緒 CJK parity' },
  { query: 'V.W.P', expectInTop3: ['vwp'], label: 'Dotted acronym exact' },
  { query: 'VWP', expectInTop3: ['vwp'], label: 'Compact acronym exact' },
  { query: '神椿市建设中', expectInTop3: ['kamitsubaki-city'], label: 'Project exact without phrase inversion' },
  { query: '花普', expectInTop3: ['kaf'], label: 'Chinese typo tolerance (Fuse)' },
  { query: 'kaff', expectInTop3: ['kaf'], label: 'Latin typo tolerance (Fuse)' },
  { query: '完全不存在的测试词条qzxy99', expectZero: true, label: 'Zero-noise non-existent query' },
];

async function run() {
  const identityRaw = JSON.parse(await readFile(join(pagefindDir, 'identity-index.json'), 'utf8'));
  const identityIndex = hydrateIdentityIndex(identityRaw);

  let shardFetches = 0;
  let totalBytesFetched = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input) => {
    const rawUrl = typeof input === 'string' ? input : input.url;
    const urlObj = new URL(rawUrl, `file://${pagefindDir}/`);
    let buffer;
    if (urlObj.pathname.includes('/fragment/')) {
      const fragmentName = urlObj.pathname.split('/').pop();
      const match = /^(?:zh|ja|en)_([a-f0-9]{2})/.exec(fragmentName || '');
      const packPath = join(distDir, 'pagefind-packs', locale, `${match[1]}.json`);
      const pack = JSON.parse(await readFile(packPath, 'utf8'));
      buffer = Buffer.from(pack[fragmentName], 'base64');
    } else {
      buffer = await readFile(urlObj);
      if (urlObj.pathname.endsWith('.pf_index')) shardFetches += 1;
    }
    totalBytesFetched += buffer.byteLength;
    return new Response(buffer, {
      headers: {
        'Content-Type': urlObj.pathname.endsWith('.wasm')
          ? 'application/wasm'
          : 'application/octet-stream',
      },
    });
  };

  try {
    const engine = await import(pathToFileURL(join(pagefindDir, 'pagefind.js')));
    await engine.options({ basePath: `file://${pagefindDir}/`, language: 'zh' });

    const report = [];
    let passed = 0;

    for (const tc of GOLDEN_QUERIES) {
      const beforeShards = shardFetches;
      const started = performance.now();
      const hits = await searchPagefind(engine, foldCjkSearchText(tc.query), null, locale, {
        identityIndex,
      });
      const top3 = await Promise.all(hits.slice(0, 3).map((item) => item.data()));
      const elapsedMs = Number((performance.now() - started).toFixed(2));
      const newShards = shardFetches - beforeShards;
      const topIds = top3.map((entry) => String(entry?.meta?.id || ''));

      let ok = false;
      if (tc.expectZero) {
        ok = hits.length === 0;
      } else {
        ok = tc.expectInTop3.some((needle) =>
          topIds.some((id) => id.toLowerCase().includes(needle.toLowerCase())),
        );
      }

      if (ok) passed += 1;
      report.push({
        label: tc.label,
        query: tc.query,
        ok,
        hitCount: hits.length,
        top3: topIds,
        newShards,
        elapsedMs,
      });
    }

    const aiIndexStat = await stat(join(distDir, 'ai-index.json'));
    const identityStat = await stat(join(pagefindDir, 'identity-index.json'));
    const graphStat = await stat(join(distDir, 'ai-index', locale, 'graph.json'));

    const summary = {
      passed,
      total: GOLDEN_QUERIES.length,
      passRate: `${((passed / GOLDEN_QUERIES.length) * 100).toFixed(1)}%`,
      totalPfIndexShardsFetched: shardFetches,
      totalBytesFetchedKB: Number((totalBytesFetched / 1024).toFixed(1)),
      aiIndexMiB: Number((aiIndexStat.size / (1024 * 1024)).toFixed(2)),
      identityIndexKB: Number((identityStat.size / 1024).toFixed(1)),
      observerGraphKB: Number((graphStat.size / 1024).toFixed(1)),
      cases: report,
    };

    console.log(JSON.stringify(summary, null, 2));

    if (passed < GOLDEN_QUERIES.length) {
      process.exitCode = 1;
    }
    if (shardFetches > 25) {
      console.error(`FAIL: shard budget exceeded (${shardFetches} > 25)`);
      process.exitCode = 1;
    }
    if (aiIndexStat.size > 20 * 1024 * 1024) {
      console.error(`FAIL: ai-index.json exceeds 20 MiB budget (${summary.aiIndexMiB} MiB)`);
      process.exitCode = 1;
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
