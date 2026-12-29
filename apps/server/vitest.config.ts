import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

import { testTimeouts } from '../../scripts/test-timeouts.mjs';

export default defineConfig(async () => {
  // Resolved from this file: tests also run from the repository root.
  const migrations = await readD1Migrations(`${import.meta.dirname}/migrations`);
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.toml' },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    // `scripts` runs in Node: see the root vitest.config.ts.
    test: { include: ['test/**/*.test.ts'], setupFiles: ['./test/setup.ts'], ...testTimeouts },
  };
});
