import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('the mature controls check excludes component definitions but checks other source files', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'wiki-mature-controls-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const components = join(cwd, 'src', 'components');
  await mkdir(components, { recursive: true });
  await writeFile(join(components, 'WorkspaceControl.astro'), '<input type="text">');
  await writeFile(join(components, 'WorkspaceButton.astro'), '<button type="button">Control</button>');
  const script = fileURLToPath(new URL('../scripts/complete-ui-controls.mjs', import.meta.url));
  const check = () => spawnSync(process.execPath, [script, '--check'], { cwd, encoding: 'utf8' });
  const definitionsOnly = check();
  assert.equal(definitionsOnly.status, 0, definitionsOnly.stdout + definitionsOnly.stderr);

  await writeFile(join(components, 'Example.astro'), '<button type="button">Check me</button>');
  const withExample = check();
  assert.equal(withExample.status, 1, withExample.stderr);
  assert.deepEqual(JSON.parse(withExample.stdout).report, [
    { file: join('src', 'components', 'Example.astro'), buttons: 1, controls: 0 },
  ]);
});
