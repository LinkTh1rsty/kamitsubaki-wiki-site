import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const FRAGMENT_ROUTE_PATTERN =
  /^\/pagefind\/(zh|zh-tw|zh-hk|ja|en)\/fragment\/((?:zh|ja|en)_([a-f0-9]{7,64})\.pf_fragment)$/u;

function contentTypeFor(pathname) {
  if (pathname.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (pathname.endsWith('.json')) return 'application/json; charset=utf-8';
  if (pathname.endsWith('.wasm')) return 'application/wasm';
  return 'application/octet-stream';
}

async function resolvePackedFragment(pathname) {
  const match = FRAGMENT_ROUTE_PATTERN.exec(pathname);
  if (!match) return null;
  const [, locale, fragmentName, hash] = match;
  const packPath = resolve('dist', 'pagefind-packs', locale, `${hash.slice(0, 2)}.json`);
  const pack = JSON.parse(await readFile(packPath, 'utf8'));
  const encoded = pack?.[fragmentName];
  if (typeof encoded !== 'string') return null;
  return Buffer.from(encoded, 'base64');
}

function createMiddleware() {
  return async (request, response, next) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (!pathname.startsWith('/pagefind/')) return next();
    if (pathname.split('/').includes('..')) {
      response.statusCode = 400;
      response.end();
      return;
    }

    try {
      const data = await readFile(resolve('dist', '.' + pathname));
      response.setHeader('Content-Type', contentTypeFor(pathname));
      response.setHeader('Cache-Control', 'no-store');
      response.end(data);
      return;
    } catch {
      try {
        const unpacked = await resolvePackedFragment(pathname);
        if (unpacked) {
          response.setHeader('Content-Type', 'application/octet-stream');
          response.setHeader('Cache-Control', 'no-store');
          response.end(unpacked);
          return;
        }
      } catch {
        // Fall through to Astro dev/preview default handler.
      }
      return next();
    }
  };
}

export default function localPagefind() {
  return {
    name: 'wiki-local-pagefind',
    configureServer(server) {
      server.middlewares.use(createMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createMiddleware());
    },
  };
}
