import workspaceBoundary from './scripts/workspace-boundary.mjs';
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import searchIndex from './scripts/search-index-integration.mjs';
import pagefind from './scripts/pagefind-integration.mjs';
import clientLoading, { siteShellChunks } from './scripts/client-loading-integration.mjs';
import localPagefind from './scripts/local-pagefind-plugin.mjs';
import localObserverMap from './scripts/local-observer-map-plugin.mjs';
import {visualExplorerProxy} from './scripts/visual-explorer-proxy.mjs';
import { productionOrigin } from './src/lib/searchMetadata.mjs';

import { unified } from '@astrojs/markdown-remark';
import tailwindcss from '@tailwindcss/vite';
import { siteMarkdownOptions } from './src/lib/markdown.mjs';
import thumbnails from './scripts/thumbnail-integration.mjs';

const { PUBLIC_SITE_URL } = loadEnv(process.env.NODE_ENV || 'production', process.cwd(), 'PUBLIC_');
const isPreviewEnv =
  process.env.PUBLIC_PREVIEW_MODE === 'true' ||
  (process.env.CF_PAGES === '1' && Boolean(process.env.CF_PAGES_BRANCH) && process.env.CF_PAGES_BRANCH !== 'main');
const resolvedSiteOrigin = isPreviewEnv
  ? (process.env.CF_PAGES_URL || process.env.PUBLIC_SITE_URL || PUBLIC_SITE_URL || productionOrigin)
  : (process.env.PUBLIC_SITE_URL || PUBLIC_SITE_URL || productionOrigin);
const nearbyDevProxy = process.env.NEARBY_DEV_SERVER === '1'
  ? {
      '/api/nearby': {target: process.env.NEARBY_DEV_API || 'http://127.0.0.1:8788', changeOrigin: true},
      '/api/community-groups': {target: process.env.NEARBY_DEV_API || 'http://127.0.0.1:8788', changeOrigin: true},
      '/_AMapService': {target: process.env.NEARBY_DEV_API || 'http://127.0.0.1:8788', changeOrigin: true},
    }
  : {};
const excludeLegacyMapSecret = {
  name: 'wiki-exclude-legacy-map-secret',
  config(_config, { command }) {
    // The build transform snapshots public variables before configResolved.
    if (command === 'build') {
      return {
        define: {
          'import.meta.env.PUBLIC_AMAP_SECURITY_CODE': 'undefined',
          ...(isPreviewEnv
            ? {
                'import.meta.env.PUBLIC_PREVIEW_MODE': '"true"',
                'import.meta.env.PUBLIC_AMAP_KEY': '""',
                'import.meta.env.PUBLIC_GOOGLE_MAPS_KEY': '""',
                'import.meta.env.PUBLIC_TIANDITU_KEY': '""',
                'import.meta.env.PUBLIC_ADMIN_UI_ORIGIN': '""',
              }
            : {}),
        },
      };
    }
  },
  configResolved({ env }) {
    // Vite's dev server serializes the public environment for browser modules.
    delete env.PUBLIC_AMAP_SECURITY_CODE;
    if (isPreviewEnv) {
      env.PUBLIC_PREVIEW_MODE = 'true';
      delete env.PUBLIC_AMAP_KEY;
      delete env.PUBLIC_GOOGLE_MAPS_KEY;
      delete env.PUBLIC_TIANDITU_KEY;
      delete env.PUBLIC_ADMIN_UI_ORIGIN;
    }
  },
};
// Swap the heavy full opencc-js (~1.15 MiB) module for a 2 KB browser-safe lazy loader
// in client bundles while keeping full synchronous OpenCC during SSG/SSR & Node tests.
const browserLightTraditionalChinese = () => ({
  name: 'wiki-browser-light-traditional-chinese',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (options?.ssr || this.environment?.name === 'ssr') return null;
    if (!source || !source.includes('traditionalChinese')) return null;
    if (source.endsWith('traditionalChinese.client.mjs')) return null;
    const resolved = await this.resolve(source, importer, { skipSelf: true, ...options });
    if (!resolved?.id || !resolved.id.replace(/\\/g, '/').endsWith('/src/lib/traditionalChinese.mjs')) return null;
    return resolved.id.replace(/traditionalChinese\.mjs$/, 'traditionalChinese.client.mjs');
  },
});

// Use font-display: fallback (100ms short block period) so cached/fast fonts paint with zero FOUT jump,
// while slow networks still fall back quickly without multi-second invisible text.
const fallbackFontDisplay = () => ({
  name: 'wiki-fallback-font-display',
  enforce: 'pre',
  transform(source, id) {
    if (!id.includes('/@fontsource-variable/') || !id.endsWith('.css')) return;
    return { code: source.replaceAll('font-display: swap', 'font-display: fallback'), map: null };
  },
  generateBundle(_options, bundle) {
    for (const asset of Object.values(bundle)) {
      if (
        asset.type === 'asset'
        && asset.fileName.endsWith('.css')
        && typeof asset.source === 'string'
        && (asset.source.includes('Noto Serif') || asset.source.includes('Noto Sans') || asset.source.includes('Montserrat Variable'))
      ) {
        asset.source = asset.source.replaceAll('font-display:swap', 'font-display:fallback');
      }
    }
  },
});

export default defineConfig({
  site: resolvedSiteOrigin,
  output: 'static',
  cacheDir: process.env.WIKI_ASTRO_CACHE_DIR,
  integrations: [thumbnails(), clientLoading(), searchIndex(), pagefind()],
  vite: {
    // Separate caches when running an isolated preview beside the main dev server.
    cacheDir: process.env.VITE_CACHE_DIR,
    environments: {
      client: {
        build: {
          rollupOptions: {
            output: {
              manualChunks: siteShellChunks(),
              // Astro turns this off for its server bundles and the browser bundle inherits it.
              hoistTransitiveImports: true,
            },
          },
        },
      },
    },
    server: {
      strictPort: process.env.ONLINE_INTEGRATION === 'true',
      allowedHosts: ['dev.kamitsubaki.wiki'],
      // Local snapshots, package stores and build output can contain entire
      // project copies. Watching them delays SSR module loads on Windows.
      watch: { ignored: ['**/.local/**', '**/.pnpm-store/**', '**/.wrangler/**', '**/dist/**'] },
      proxy: {...visualExplorerProxy(), ...nearbyDevProxy},
    },
    plugins: [excludeLegacyMapSecret, workspaceBoundary(), browserLightTraditionalChinese(), localPagefind(), localObserverMap(), fallbackFontDisplay(), tailwindcss()],
  },
  markdown: {
    syntaxHighlight: false,
    processor: unified(siteMarkdownOptions),
  },
});
