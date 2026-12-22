import { ESLint } from 'eslint';
import { getFileInfo } from 'prettier';
import { expect, test } from 'vitest';

const generated = [
  '.wrangler/tmp/bundle/worker.js',
  'apps/server/.wrangler/tmp/bundle/middleware-insertion-facade.js',
];

test.each(generated)('ESLint and Prettier ignore %s', async (path) => {
  expect(await new ESLint().isPathIgnored(path)).toBe(true);
  // Only .prettierignore: .gitignore must not be what makes this pass.
  expect((await getFileInfo(path, { ignorePath: '.prettierignore' })).ignored).toBe(true);
});
