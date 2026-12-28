import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const TUNNEL_ID = '1346b286-c8d2-417d-b077-30682d45c55f';
const TOKEN_FILE =
  process.env.KAMITSUBAKI_DEV_TUNNEL_TOKEN_FILE ||
  resolve(homedir(), '.cloudflared', 'kamitsubaki-local-dev.token');
const withAstro = process.argv.includes('--with-astro');
const astroPort = Number(process.env.PORT || 4321);

function findCloudflared() {
  for (const candidate of ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared']) {
    if (existsSync(candidate)) return candidate;
  }
  return 'cloudflared';
}

function isPortListening(port, host = '127.0.0.1') {
  return new Promise((done) => {
    const socket = createConnection({ port, host });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => {
      socket.destroy();
      done(false);
    });
  });
}

if (!existsSync(TOKEN_FILE)) {
  console.error(
    [
      `[dev-tunnel] Missing token file: ${TOKEN_FILE}`,
      `Run the following once to restore it:`,
      `  cf tunnels token get ${TUNNEL_ID} --quiet | node -e "const fs=require('fs');const t=JSON.parse(fs.readFileSync(0,'utf8'));fs.writeFileSync('${TOKEN_FILE}',t,{mode:0o600});"`,
    ].join('\n'),
  );
  process.exit(1);
}

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child && !child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already exited child processes.
      }
    }
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

if (withAstro) {
  const alreadyRunning = await isPortListening(astroPort);
  if (alreadyRunning) {
    console.log(`[dev-tunnel] Reusing existing Astro dev server on http://127.0.0.1:${astroPort}`);
  } else {
    const astroBin = resolve(process.cwd(), 'node_modules/.bin/astro');
    const astro = spawn(astroBin, ['dev', '--host', '127.0.0.1', '--port', String(astroPort)], {
      stdio: 'inherit',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    children.push(astro);
    astro.on('exit', (code) => {
      if (!shuttingDown) shutdown(code ?? 0);
    });
  }
}

console.log('[dev-tunnel] Starting Cloudflare Tunnel (kamitsubaki-local-dev)...');
console.log('  - Wiki:      https://dev.kamitsubaki.wiki/zh/        -> http://127.0.0.1:4321');
console.log('  - Companion: https://dev-chat.kamitsubaki.wiki/      -> http://127.0.0.1:4322');

const cloudflared = spawn(
  findCloudflared(),
  ['tunnel', '--no-autoupdate', 'run', '--token-file', TOKEN_FILE],
  { stdio: 'inherit' },
);
children.push(cloudflared);
cloudflared.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 0);
});
