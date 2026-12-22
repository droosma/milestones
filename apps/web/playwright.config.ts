import { defineConfig } from '@playwright/test';

/** The two-tab test of `npm run e2e`: the whole browser flow against the real
 *  servers. It is not part of `npm test`, `factory verify` or CI. */
export default defineConfig({
  testDir: 'e2e',
  use: {
    browserName: 'chromium',
    baseURL: 'http://localhost:5173',
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: 'npm run dev',
    cwd: '../..',
    // Port 5173, through the proxy to the server: Vite is up before
    // `wrangler dev` is, and a game can only be created once both answer.
    url: 'http://localhost:5173/api/health',
  },
});
