import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      // Only sources: `tsc -b` leaves copies of the tests in `dist`.
      {
        test: {
          name: 'packages',
          include: ['packages/*/src/**/*.test.ts'],
          exclude: [...configDefaults.exclude, '**/dist/**'],
        },
      },
      'apps/*',
      { test: { name: 'root', include: ['*.test.ts'] } },
      // Node scripts: the server's own project runs in the Workers runtime.
      { test: { name: 'server-scripts', include: ['apps/server/scripts/**/*.test.ts'] } },
      { test: { name: 'scripts', include: ['scripts/**/*.test.ts'] } },
    ],
  },
});
