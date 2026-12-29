import { join } from 'node:path';

import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

import { devPorts } from '../../scripts/dev-ports.mjs';
import { testTimeouts } from '../../scripts/test-timeouts.mjs';

const ports = devPorts();
const stateDir = process.env['E2E_STATE_DIR'];

export default defineConfig({
  plugins: [react()],
  // A test run has its own cache. It also holds the lock that lets only one dev
  // server of a project run.
  ...(stateDir ? { cacheDir: join(stateDir, 'vite') } : {}),
  // The CSP (public/_headers) allows no `data:` URIs, so no asset is inlined.
  build: { assetsInlineLimit: 0 },
  server: {
    port: ports.web,
    // A given port is never swapped for another: a test run waits on it.
    strictPort: Boolean(process.env['WEB_PORT']),
    // `wrangler dev` of apps/server, so the app and the API share one origin.
    proxy: { '/api': { target: `http://localhost:${ports.server}`, ws: true } },
  },
  test: {
    environment: 'jsdom',
    ...testTimeouts,
    setupFiles: ['./src/testSetup.ts'],
    // Playwright runs these (`npm run e2e`).
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
