import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import process from 'node:process';

import { defineConfig } from '@playwright/test';

import { e2ePorts } from '../../scripts/dev-ports.mjs';

const ports = await e2ePorts();
const app = `http://localhost:${ports.web}`;

// The local data of this run. The workers load this file again and find it set.
let stateDir = process.env['E2E_STATE_DIR'];
if (!stateDir) {
  const created = mkdtempSync(join(tmpdir(), 'milestones-e2e-'));
  process.on('exit', () => rmSync(created, { recursive: true, force: true }));
  process.env['E2E_STATE_DIR'] = stateDir = created;
}

/** The two-tab test of `npm run e2e`: the whole browser flow against the real
 *  servers. It is not part of `npm test`, `factory verify` or CI. It starts its
 *  own servers on its own data, so that two runs do not touch each other. */
export default defineConfig({
  testDir: 'e2e',
  // A run clears its output directory at start, so each run has its own.
  outputDir: join('test-results', basename(stateDir)),
  use: {
    browserName: 'chromium',
    baseURL: app,
    viewport: { width: 390, height: 844 },
  },
  // Each address must be free before its server starts.
  webServer: [
    {
      command: 'npm run dev -w apps/server',
      cwd: '../..',
      url: `http://localhost:${ports.server}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev -w apps/web',
      cwd: '../..',
      // Through the proxy: a game needs both to answer.
      url: `${app}/api/health`,
      reuseExistingServer: false,
    },
  ],
});
