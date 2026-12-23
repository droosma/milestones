import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/*',
      'apps/*',
      { test: { name: 'root', include: ['*.test.ts'] } },
      // Node scripts: the server's own project runs in the Workers runtime.
      { test: { name: 'server-scripts', include: ['apps/server/scripts/**/*.test.ts'] } },
      { test: { name: 'scripts', include: ['scripts/**/*.test.ts'] } },
    ],
  },
});
