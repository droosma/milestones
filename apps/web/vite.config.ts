import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

import { devPorts } from '../../scripts/dev-ports.mjs';

const ports = devPorts();

export default defineConfig({
  plugins: [react()],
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
    // Playwright runs these (`npm run e2e`).
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
