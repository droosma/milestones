import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createVitest, type Vitest } from 'vitest/node';

describe('test files of the packages', () => {
  let vitest: Vitest;
  const runs = (path: string) =>
    vitest.projects.some((project) => project.matchesTestGlob(`${import.meta.dirname}/${path}`));

  beforeAll(async () => {
    vitest = await createVitest({ root: import.meta.dirname, watch: false });
  }, 30_000);

  afterAll(async () => {
    await vitest.close();
  });

  test.each(['packages/engine/src/index.test.ts', 'packages/new/src/deep/new.test.ts'])(
    'runs %s',
    (path) => {
      expect(runs(path)).toBe(true);
    },
  );

  test.each([
    'packages/engine/dist/index.test.js',
    'packages/new/dist/new.test.js',
    'packages/new/dist/new.test.ts',
    'packages/new/src/dist/new.test.ts',
    'packages/new/build/new.test.js',
  ])('does not run %s', (path) => {
    expect(runs(path)).toBe(false);
  });
});
