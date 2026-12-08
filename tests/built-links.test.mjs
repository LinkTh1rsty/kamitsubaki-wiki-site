import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('built-link audit includes Observer Passport catalog links', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'wiki-built-links-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const missing = '/ja/database/person/missing/';
  for (const locale of ['zh', 'ja', 'en', 'zh-tw', 'zh-hk']) {
    for (const endpoint of ['search-index', 'home-catalog', 'catalog-index', 'labs-catalog', 'game-index',
      'labs/challenge-index', 'music-atlas', 'contribute/radar-index', 'labs/passport-catalog']) {
      const path = join(cwd, 'dist', locale, `${endpoint}.json`);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JSON.stringify(locale === 'ja' && endpoint === 'labs/passport-catalog'
        ? { artists: [{ url: missing }] } : {}));
    }
  }
  await writeFile(join(cwd, 'dist', '_routes.json'), '{"include":[]}');
  const script = fileURLToPath(new URL('../scripts/v3/check-built-links.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).missing, [missing]);
});
