import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Components BaseLayout renders on every page: whatever they import is always downloaded.
const shellEntry = /\/src\/(?:layouts\/BaseLayout|components\/(?:AccountChrome|NearbyPresence|ObserverDashboard|ObserverSidebar|SiteSearch|SupportDialog|SupportFloat))\.astro\?/;
// Only libraries. Modules in src/scripts act on import, so moving them would reorder page start-up.
const shellLibrary = /\/src\/lib\/[^?]+\.(?:mjs|js|ts)$/;

function staticClosure(roots, importsOf) {
  const seen = new Set();
  const queue = [...roots];
  while (queue.length) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...importsOf(id));
  }
  return seen;
}

// Rollup gives every distinct combination of importers its own chunk, which leaves dozens of
// sub-2 KB files. Group the shared libraries that every page loads anyway into one chunk.
export function siteShellChunks() {
  let grouped;
  return (id, { getModuleIds, getModuleInfo }) => {
    if (!grouped) {
      const importsOf = module => getModuleInfo(module)?.importedIds || [];
      const entries = [...getModuleIds()].filter(module => getModuleInfo(module)?.isEntry);
      const users = new Map();
      for (const entry of entries) {
        for (const module of staticClosure([entry], importsOf)) users.set(module, (users.get(module) || 0) + 1);
      }
      grouped = new Set([...staticClosure(entries.filter(entry => shellEntry.test(entry)), importsOf)]
        .filter(module => shellLibrary.test(module) && users.get(module) > 1));
    }
    if (grouped.has(id) || id.includes('vite/preload-helper')) return 'site-shell';
  };
}

const moduleScript = /<script\b(?=[^>]*\btype="module")[^>]*\bsrc="\/([^"]+\.js)"/g;

// Without these hints nested imports are found only after their parent ran, behind the page fonts.
export function addModulePreloads(html, imports) {
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return html;
  const entries = new Set([...html.matchAll(moduleScript)].map(([, file]) => file).filter(file => imports.has(file)));
  const links = [...staticClosure(entries, file => imports.get(file) || [])]
    .filter(file => !entries.has(file))
    .sort()
    // `crossorigin` also keeps Pages from copying the hint into a Link header, ahead of the CSS.
    .map(file => `<link rel="modulepreload" crossorigin href="/${file}">`);
  return links.length ? html.slice(0, headEnd) + links.join('') + html.slice(headEnd) : html;
}

export async function preloadModules(directory, imports) {
  const files = (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.html'))
    .map(entry => join(entry.parentPath, entry.name));
  let updated = 0;
  // Bounded: the output holds about 3 GB of HTML. latin1 round-trips every byte unchanged.
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let file = files.pop(); file; file = files.pop()) {
      const html = await readFile(file, 'latin1');
      const result = addModulePreloads(html, imports);
      if (result === html) continue;
      await writeFile(file, result, 'latin1');
      updated += 1;
    }
  }));
  return updated;
}

export default function clientLoading() {
  const imports = new Map();
  const collectImports = {
    name: 'wiki-collect-client-imports',
    applyToEnvironment: environment => environment.name === 'client',
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk') imports.set(chunk.fileName, chunk.imports);
      }
    },
  };
  return {
    name: 'wiki-client-loading',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        if (command === 'build') updateConfig({ vite: { plugins: [collectImports] } });
      },
      'astro:build:done': async ({ dir, logger }) => {
        logger.info(`Module preloads added to ${await preloadModules(fileURLToPath(dir), imports)} pages.`);
      },
    },
  };
}
