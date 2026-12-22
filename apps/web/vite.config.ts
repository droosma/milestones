/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // `wrangler dev` of apps/server, so the app and the API share one origin.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
  test: {
    environment: 'jsdom',
  },
});
