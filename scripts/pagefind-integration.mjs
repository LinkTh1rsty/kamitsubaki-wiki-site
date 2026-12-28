import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIndex, close } from 'pagefind';
import { searchKindGroups } from '../src/lib/siteSearch.mjs';
import { foldCjkSearchText } from '../src/lib/cjkSearch.mjs';
import { buildIdentityIndexPayload, compactSearchToken } from '../src/lib/searchIdentity.mjs';
import { packPagefindFragments } from './pack-pagefind-fragments.mjs';

const locales = ['zh', 'zh-tw', 'zh-hk', 'ja', 'en'];

// Unused Pagefind bundled UI/helper files that inflate Cloudflare Pages file count & size.
const UNUSED_PAGEFIND_ASSETS = [
  'pagefind-ui.js',
  'pagefind-ui.css',
  'pagefind-modular-ui.js',
  'pagefind-modular-ui.css',
  'pagefind-component-ui.js',
  'pagefind-component-ui.css',
  'pagefind-highlight.js',
  'pagefind-worker.js',
];

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/gu, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function uniqueNonEmpty(values) {
  const seen = new Set();
  const output = [];
  for (const value of values) {
    const trimmed = String(value || '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    output.push(trimmed);
  }
  return output;
}

export function pagefindRecord(entry, body = '', options = {}) {
  const title = entry.title || '';
  const foldedTitle = foldCjkSearchText(title);
  const aliases = uniqueNonEmpty(entry.aliases || []).join(' ');
  const foldedAliases = foldCjkSearchText(aliases);
  const compactAliases = compactSearchToken(foldedAliases);
  const headings = uniqueNonEmpty(entry.headings || []).join(' ');
  const subtitle = entry.subtitle || '';
  const description = entry.description || '';

  // Production build sets `omitIdentityFilter: true` because identity lookup,
  // prefix matching, multi-token matching and typo tolerance are served by the
  // lightweight `/pagefind/{locale}/identity-index.json`, eliminating the
  // 2,172-key filter payload (~315 KB per keystroke) and CJK 100-shard blast.
  let identityFilters = '';
  if (!options.omitIdentityFilter) {
    const namedAliases = searchKindGroups.artist.includes(entry.kind)
      ? entry.identityAliases || entry.aliases || []
      : [];
    const identities = uniqueNonEmpty(
      [title, ...namedAliases].flatMap((value) => {
        const folded = foldCjkSearchText(value);
        return [folded, compactSearchToken(folded)];
      }),
    );
    identityFilters = identities
      .map((value) => `<span data-pagefind-filter="identity" data-pagefind-ignore>${escapeHtml(value)}</span>`)
      .join('');
  }

  // Keep readable text first so Pagefind excerpts stay clean; append folded CJK
  // tokens only when they differ from the original text.
  const foldedTitleSuffix = foldedTitle && foldedTitle !== title.toLowerCase() ? ` ${foldedTitle}` : '';
  const foldedAliasSuffix =
    foldedAliases && foldedAliases !== aliases.toLowerCase() ? ` ${foldedAliases}` : '';
  const compactAliasSuffix =
    compactAliases && compactAliases !== foldedAliases ? ` ${compactAliases}` : '';
  const foldedHeadingSuffix =
    entry.headingKey && entry.headingKey !== headings.toLowerCase() ? ` ${entry.headingKey}` : '';
  const foldedDescSuffix =
    entry.descriptionKey && entry.descriptionKey !== description.toLowerCase()
      ? ` ${entry.descriptionKey}`
      : '';

  const cleanBody = String(body || '').trim();
  const pathTokens = (entry.path || entry.url || '').replace(/[^\p{L}\p{N}]+/gu, ' ');

  return {
    url: entry.path || entry.url,
    content:
      `<html lang="${escapeHtml(entry.locale?.startsWith('zh') ? 'zh' : entry.locale)}">` +
      `<head><title>${escapeHtml(title)}</title></head>` +
      `<body data-pagefind-body>` +
      `<h1 data-pagefind-weight="7">${escapeHtml(title)}${escapeHtml(foldedTitleSuffix)}</h1>` +
      `<p data-pagefind-weight="5">${escapeHtml(aliases)}${escapeHtml(foldedAliasSuffix)}${escapeHtml(compactAliasSuffix)}</p>` +
      `<p data-pagefind-weight="3">${escapeHtml(headings)}${escapeHtml(foldedHeadingSuffix)}</p>` +
      `<p>${escapeHtml(description)}${escapeHtml(foldedDescSuffix)} ${escapeHtml(cleanBody)}</p>` +
      `<p data-pagefind-weight="0.5">${escapeHtml(pathTokens)}</p>` +
      `<span data-pagefind-meta="title">${escapeHtml(title)}</span>` +
      `<span data-pagefind-meta="id">${escapeHtml(entry.id)}</span>` +
      `<span data-pagefind-meta="kind" data-pagefind-filter="kind">${escapeHtml(entry.kind)}</span>` +
      `<span data-pagefind-meta="description">${escapeHtml(description)}</span>` +
      `<span data-pagefind-meta="subtitle">${escapeHtml(subtitle)}</span>` +
      identityFilters +
      `<span data-pagefind-sort="identityPriority" data-pagefind-ignore>${searchKindGroups.artist.includes(entry.kind) ? 1 : 0}</span>` +
      `</body></html>`,
  };
}

async function pruneUnusedPagefindAssets(localeDir) {
  let pruned = 0;
  for (const filename of UNUSED_PAGEFIND_ASSETS) {
    try {
      await rm(join(localeDir, filename), { force: true });
      pruned += 1;
    } catch {
      // Ignore if asset does not exist.
    }
  }
  return pruned;
}

export async function generatePagefind(directory) {
  const counts = {};
  const datasets = new Map(
    await Promise.all(
      locales.map(async (locale) => {
        const [metadata, body] = await Promise.all(
          ['search-index.json', 'search-body.json'].map((name) =>
            readFile(join(directory, locale, name), 'utf8').then(JSON.parse),
          ),
        );
        return [
          locale,
          {
            entries: metadata.entries,
            bodies: body.bodies,
            probe: {
              version: metadata.version ?? 1,
              schema: metadata.schema ?? 'kamitsubaki-wiki-search-index',
              generatedAt: metadata.generatedAt || new Date().toISOString(),
              stats: metadata.stats || { total: metadata.entries?.length || 0 },
              entries: [],
            },
          },
        ];
      }),
    ),
  );

  // Aggregate cross-locale names for ALL entities (not only artists) so users
  // can find Japanese/English song, album, live, project and lore titles from
  // any locale cleanly.
  const crossLocaleNamesByEntity = new Map();
  for (const { entries } of datasets.values()) {
    for (const entry of entries) {
      const names = crossLocaleNamesByEntity.get(entry.id) || new Set();
      if (entry.title) names.add(entry.title);
      for (const alias of entry.identityAliases || []) {
        if (alias) names.add(alias);
      }
      crossLocaleNamesByEntity.set(entry.id, names);
    }
  }

  try {
    for (const locale of locales) {
      const { entries, bodies } = datasets.get(locale);
      const { index, errors } = await createIndex({
        forceLanguage: locale.startsWith('zh') ? 'zh' : locale,
        writePlayground: false,
        includeCharacters: '.',
      });
      if (errors.length || !index) {
        throw new Error(errors.join('\n') || 'Pagefind index unavailable');
      }

      for (let offset = 0; offset < entries.length; offset += 32) {
        const batch = await Promise.all(
          entries.slice(offset, offset + 32).map((entry) => {
            const crossNames = crossLocaleNamesByEntity.get(entry.id);
            const enriched = crossNames
              ? {
                  ...entry,
                  aliases: uniqueNonEmpty([...(entry.aliases || []), ...crossNames]),
                  identityAliases: uniqueNonEmpty([
                    ...(entry.identityAliases || []),
                    ...crossNames,
                  ]),
                }
              : entry;
            return index.addHTMLFile(
              pagefindRecord(enriched, bodies[entry.id], { omitIdentityFilter: true }),
            );
          }),
        );
        for (const result of batch) {
          if (result.errors.length) throw new Error(result.errors.join('\n'));
        }
      }

      const localeOutputDir = join(directory, 'pagefind', locale);
      const output = await index.writeFiles({ outputPath: localeOutputDir });
      if (output.errors.length) throw new Error(output.errors.join('\n'));

      await pruneUnusedPagefindAssets(localeOutputDir);

      // Write compact client-side identity index alongside Pagefind files.
      const identityPayload = buildIdentityIndexPayload(entries, locale, crossLocaleNamesByEntity);
      await writeFile(
        join(localeOutputDir, 'identity-index.json'),
        JSON.stringify(identityPayload),
        'utf8',
      );

      counts[locale] = entries.length;
      await index.deleteIndex();

      // Remove intermediate full-text search-body.json (~25-30 MB across locales) and
      // compact search-index.json into a ~200 B metadata/ETag probe so iOS
      // StaticSiteSyncService (`generatedAt` probe) stays 100% compatible without
      // shipping redundant megabytes to Cloudflare Pages.
      await rm(join(directory, locale, 'search-body.json'), { force: true });
      await writeFile(
        join(directory, locale, 'search-index.json'),
        JSON.stringify(datasets.get(locale).probe),
        'utf8',
      );
    }
  } finally {
    await close();
  }

  return counts;
}

export default function pagefindIntegration() {
  return {
    name: 'wiki-pagefind',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const directory = fileURLToPath(dir);
        const counts = await generatePagefind(directory);
        logger.info('Pagefind public records: ' + JSON.stringify(counts));
        logger.info(
          'Pagefind fragment packs: ' +
            JSON.stringify(await packPagefindFragments(directory, locales)),
        );
      },
    },
  };
}
