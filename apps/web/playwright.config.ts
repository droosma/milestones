import { defineConfig } from '@playwright/test';

import { e2ePorts } from '../../scripts/dev-ports.mjs';

const ports = await e2ePorts();
const app = `http://localhost:${ports.web}`;

/** The two-tab test of `npm run e2e`: the whole browser flow against the real
 *  servers. It is not part of `npm test`, `factory verify` or CI. It starts its
 *  own servers, so that runs of several worktrees do not touch each other. */
export default defineConfig({
  testDir: 'e2e',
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
