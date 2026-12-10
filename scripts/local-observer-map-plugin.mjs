import {readFile} from 'node:fs/promises';
import {createSqliteAdapter, applySchema} from '../src/lib/nearby/db.mjs';
import {createCommunityGroupsHttpHandler} from '../src/lib/communityGroups/http.mjs';
import {seedInitialCommunityGroups} from '../src/lib/communityGroups/initialGroups.mjs';

export default function localObserverMap() {
  return {
    name: 'wiki-local-observer-map',
    apply: 'serve',
    configureServer(server) {
      if (process.env.NEARBY_DEV_SERVER === '1') return;
      let handlerPromise;

      async function createHandler() {
        const {DatabaseSync} = await import('node:sqlite');
        const database = new DatabaseSync(':memory:');
        try {
          const db = createSqliteAdapter(database);
          const schema = new URL('../src/lib/communityGroups/schema.sql', import.meta.url);
          await applySchema(db, await readFile(schema, 'utf8'));
          await seedInitialCommunityGroups(db);
          server.httpServer?.once('close', () => database.close());
          return createCommunityGroupsHttpHandler({db, local: true});
        } catch (error) {
          database.close();
          throw error;
        }
      }

      server.middlewares.use(async (request, response, next) => {
        const url = new URL(request.url, 'http://' + (request.headers.host || 'localhost'));
        if (url.pathname === '/api/nearby/me') {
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
        if (!/^\/api\/community-groups(?:\/|$)/.test(url.pathname)) return next();

        try {
          handlerPromise ??= createHandler().catch(error => {
            handlerPromise = undefined;
            throw error;
          });
          const handler = await handlerPromise;
          const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : request;
          const result = await handler(new Request(url, {
            method: request.method, headers: request.headers, body, duplex: 'half',
          }));
          const bytes = Buffer.from(await result.arrayBuffer());
          response.writeHead(result.status, Object.fromEntries(result.headers));
          response.end(bytes);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
