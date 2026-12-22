import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The CSP (public/_headers) allows no `data:` URIs, so no asset is inlined.
  build: { assetsInlineLimit: 0 },
  server: {
    // `wrangler dev` of apps/server, so the app and the API share one origin.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
  test: {
    environment: 'jsdom',
    // Playwright runs these (`npm run e2e`).
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
