import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteAdapter, applySchema} from '../src/lib/nearby/db.mjs';
import {createCommunityGroupsHttpHandler} from '../src/lib/communityGroups/http.mjs';
import {seedInitialCommunityGroups} from '../src/lib/communityGroups/initialGroups.mjs';

let groupsHandler = null;
/** Local `pnpm dev` serves the community group API from a seeded in-memory database. */
async function localCommunityGroupsHandler() {
  if (!groupsHandler) {
    const db = createSqliteAdapter(new DatabaseSync(':memory:'));
    await applySchema(db, await readFile(resolve('src/lib/communityGroups/schema.sql'), 'utf8'));
    await seedInitialCommunityGroups(db);
    groupsHandler = createCommunityGroupsHttpHandler({db, local: true});
  }
  return groupsHandler;
}

function devPagefindShim(locale) {
  return `const LOCALE = ${JSON.stringify(locale)};
let indexPromise = null;
function fold(s) {
  return String(s || '').normalize('NFKC').toLowerCase().replace(/\\s+/g, ' ').trim();
}
function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch('/' + LOCALE + '/search-index.json', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((data) => (Array.isArray(data?.entries) ? data.entries : []))
      .catch(() => []);
  }
  return indexPromise;
}
export async function options() {}
export async function filters() {
  const entries = await loadIndex();
  const identity = {};
  const kind = {};
  for (const e of entries) {
    if (e.kind) kind[e.kind] = (kind[e.kind] || 0) + 1;
    for (const k of [e.titleKey, ...(e.aliases || []).map(fold)].filter(Boolean)) {
      identity[k] = (identity[k] || 0) + 1;
    }
  }
  return { identity, kind };
}
export async function search(rawQuery, opts = {}) {
  const entries = await loadIndex();
  const allowedKinds = opts?.filters?.kind?.any || null;
  const idFilter = opts?.filters?.identity;
  const wantedIds = typeof idFilter === 'string' ? [fold(idFilter)] : Array.isArray(idFilter?.any) ? idFilter.any.map(fold) : null;
  const q = rawQuery ? fold(String(rawQuery).replace(/^"|"$/g, '')) : '';
  const tokens = q ? q.split(' ').filter(Boolean) : [];
  const scored = [];
  for (const e of entries) {
    if (allowedKinds && !allowedKinds.includes(e.kind)) continue;
    const titleK = e.titleKey || fold(e.title);
    const aliasK = e.aliasKey || fold((e.aliases || []).join(' '));
    const headK = e.headingKey || fold((e.headings || []).join(' '));
    const descK = e.descriptionKey || fold(e.description);
    const aliasTokens = aliasK ? aliasK.split(' ').filter(Boolean) : [];
    if (wantedIds) {
      const aliasList = [titleK, ...aliasTokens, ...(e.aliases || []).map(fold)];
      if (!wantedIds.some((w) => aliasList.includes(w))) continue;
      scored.push({ entry: e, score: titleK === wantedIds[0] ? 105 : 100 });
      continue;
    }
    if (!tokens.length) continue;
    const hay = [titleK, aliasK, headK, descK].join(' ');
    if (!tokens.every((t) => hay.includes(t))) continue;
    let score = 10;
    if (titleK === q) score = 95;
    else if (titleK.startsWith(q)) score = 80;
    else if (aliasTokens.includes(q)) score = 92;
    else if (aliasK.includes(q)) score = 65;
    else if (titleK.includes(q)) score = 55;
    else if (headK.includes(q)) score = 35;
    scored.push({ entry: e, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return {
    results: scored.map(({ entry }) => ({
      id: entry.id || entry.path,
      data: async () => ({
        url: entry.path || entry.url,
        meta: { title: entry.title, kind: entry.kind },
        plain_excerpt: entry.description || '',
      }),
    })),
  };
}
`;
}

export default function localPagefind() {
  return {
    name: 'wiki-local-pagefind',
    configureServer(server) {
      let groupsHandler;
      server.middlewares.use(async (request, response, next) => {
        const url = new URL(request.url, 'http://' + (request.headers.host || 'localhost'));
        const path = url.pathname;
        if (/^\/api\/community-groups(?:\/|$)/.test(path) && process.env.NEARBY_DEV_SERVER !== '1') {
          const handler = await localCommunityGroupsHandler();
          const body = request.method === 'POST' ? request : undefined;
          const result = await handler(new Request(url, {method: request.method, headers: request.headers, body, duplex: 'half'}));
          response.writeHead(result.status, Object.fromEntries(result.headers));
          response.end(Buffer.from(await result.arrayBuffer()));
          return;
        }
        if (path === '/api/nearby/me' && process.env.NEARBY_DEV_SERVER !== '1') {
          response.setHeader('Content-Type', 'application/json; charset=utf-8');
          response.setHeader('Cache-Control', 'no-store');
          response.end(JSON.stringify({
            viewer: null,
            share: null,
            consent: { granted: false, version: null, updatedAt: null },
            presence: { onlineSession: false },
            globalOnline: 0,
            development: true,
          }));
          return;
        }
        if (!path.startsWith('/pagefind/')) return next();
        if (path.split('/').includes('..')) {
          response.statusCode = 400;
          response.end();
          return;
        }
        try {
          const data = await readFile(resolve('dist', '.' + path));
          response.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
          response.setHeader('Cache-Control', 'no-store');
          response.end(data);
        } catch {
          const match = path.match(/^\/pagefind\/(zh|zh-tw|zh-hk|ja|en)\/pagefind\.js$/);
          if (match) {
            response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
            response.setHeader('Cache-Control', 'no-store');
            response.end(devPagefindShim(match[1]));
            return;
          }
          return next();
        }
      });
    },
  };
}
