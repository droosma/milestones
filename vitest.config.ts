import { configDefaults, defineConfig } from 'vitest/config';

import { testTimeouts } from './scripts/test-timeouts.mjs';

export default defineConfig({
  test: {
    projects: [
      // Only sources: `tsc -b` leaves copies of the tests in `dist`.
      {
        test: {
          name: 'packages',
          ...testTimeouts,
          include: ['packages/*/src/**/*.test.ts'],
          exclude: [...configDefaults.exclude, '**/dist/**'],
        },
      },
      'apps/*',
      { test: { name: 'root', include: ['*.test.ts'], ...testTimeouts } },
      // Node scripts: the server's own project runs in the Workers runtime.
      {
        test: {
          name: 'server-scripts',
          include: ['apps/server/scripts/**/*.test.ts'],
          ...testTimeouts,
        },
      },
      { test: { name: 'scripts', include: ['scripts/**/*.test.ts'], ...testTimeouts } },
    ],
  },
});
