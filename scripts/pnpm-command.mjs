import { spawn, spawnSync } from 'node:child_process';
import { basename, resolve } from 'node:path';

function resolvePnpmCommand(args) {
  const launcher = process.env.npm_execpath;
  if (!launcher || !/^pnpm(?:\.exe|\.[cm]?js)?$/i.test(basename(launcher))) {
    return { command: 'pnpm', argv: args };
  }

  // Reuse the lifecycle's launcher when changing cwd. A PATH lookup can
  // select a Windows command shim that resolves relative to the old cwd.
  const command = resolve(launcher);
  if (/\.[cm]?js$/i.test(command)) {
    return { command: process.execPath, argv: [command, ...args] };
  }
  return { command, argv: args };
}

export function runPnpm(args, options) {
  const { command, argv } = resolvePnpmCommand(args);
  return spawnSync(command, argv, options);
}

export function spawnPnpm(args, options) {
  const { command, argv } = resolvePnpmCommand(args);
  return spawn(command, argv, options);
}
