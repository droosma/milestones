// `wrangler dev` for local play, on the ports of scripts/dev-ports.mjs. The
// test players stand in for Google, and APP_ORIGIN is the address of Vite.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';

import { devPorts } from '../../../scripts/dev-ports.mjs';

const ports = devPorts();
const wranglerPackage = createRequire(import.meta.url).resolve('wrangler/package.json');
const child = spawn(
  process.execPath,
  [
    join(dirname(wranglerPackage), 'bin', 'wrangler.js'),
    'dev',
    '--port',
    String(ports.server),
    '--var',
    `APP_ORIGIN:http://localhost:${ports.web}`,
    '--var',
    'DEV_SIGN_IN:true',
  ],
  { stdio: 'inherit' },
);
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  process.on(signal, () => child.kill(signal));
}
child.on('exit', (code) => process.exit(code ?? 1));
