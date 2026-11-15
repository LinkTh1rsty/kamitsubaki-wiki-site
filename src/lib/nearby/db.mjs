// Thin database adapters. The service only uses all/first/run so the same
// migration and business rules run on Cloudflare D1 and local node:sqlite.

function normalizeParams(params = []) {
  return params.map((value) => (value === undefined ? null : value));
}

export function createD1Adapter(d1) {
  if (!d1?.prepare) throw new TypeError('a D1 binding is required');
  return {
    kind: 'd1',
    async all(sql, params = []) {
      const result = await d1.prepare(sql).bind(...normalizeParams(params)).all();
      return result?.results ?? [];
    },
    async first(sql, params = []) {
      return (await d1.prepare(sql).bind(...normalizeParams(params)).first()) ?? null;
    },
    async run(sql, params = []) {
      const result = await d1.prepare(sql).bind(...normalizeParams(params)).run();
      return { changes: Number(result?.meta?.changes ?? 0) };
    },
  };
}

export function createSqliteAdapter(database) {
  if (!database?.prepare) throw new TypeError('a node:sqlite DatabaseSync is required');
  return {
    kind: 'sqlite',
    async all(sql, params = []) {
      return database.prepare(sql).all(...normalizeParams(params));
    },
    async first(sql, params = []) {
      return database.prepare(sql).get(...normalizeParams(params)) ?? null;
    },
    async run(sql, params = []) {
      const result = database.prepare(sql).run(...normalizeParams(params));
      return { changes: Number(result?.changes ?? 0) };
    },
  };
}

/** Apply the migration text (a list of statements separated by semicolons). */
export async function applySchema(db, schemaSql) {
  // Comments may contain semicolons; strip whole-line SQL comments before
  // splitting so a comment-only fragment is never prepared.
  const statements = schemaSql
    .replace(/^\s*--.*$/gm, '')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (const statement of statements) await db.run(statement);
}
