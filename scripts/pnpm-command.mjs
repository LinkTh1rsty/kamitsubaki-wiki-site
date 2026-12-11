import { spawnSync } from 'node:child_process';
import { basename, resolve } from 'node:path';

export function runPnpm(args, options) {
  const launcher = process.env.npm_execpath;
  if (!launcher || !/^pnpm(?:\.exe|\.[cm]?js)?$/i.test(basename(launcher))) {
    return spawnSync('pnpm', args, options);
  }

  // Reuse the lifecycle's launcher when changing cwd. A PATH lookup can
  // select a Windows command shim that resolves relative to the old cwd.
  const command = resolve(launcher);
  if (/\.[cm]?js$/i.test(command)) {
    return spawnSync(process.execPath, [command, ...args], options);
  }
  return spawnSync(command, args, options);
}
