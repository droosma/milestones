import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createVitest, type Vitest } from 'vitest/node';

describe('test files of the packages', () => {
  let vitest: Vitest;
  const runs = (path: string) =>
    vitest.projects.some((project) => project.matchesTestGlob(`${import.meta.dirname}/${path}`));

  beforeAll(async () => {
    vitest = await createVitest({ root: import.meta.dirname, watch: false });
  });

  afterAll(async () => {
    await vitest.close();
  });

  test('gives each project the same time limits', () => {
    const limits = vitest.projects.map(({ name, config }) => [
      name,
      config.testTimeout,
      config.hookTimeout,
    ]);
    const names = [
      '@milestones/server',
      '@milestones/web',
      'packages',
      'root',
      'scripts',
      'server-scripts',
    ];
    expect(limits).toHaveLength(names.length);
    expect(limits).toEqual(expect.arrayContaining(names.map((name) => [name, 30_000, 30_000])));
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

describe('compiler settings of the apps', () => {
  test.each(['apps/web', 'apps/server'])('%s writes no files', (app) => {
    const root = `${import.meta.dirname}/${app}`;
    const { config } = ts.readConfigFile(`${root}/tsconfig.json`, (path) => ts.sys.readFile(path));
    expect(ts.parseJsonConfigFileContent(config, ts.sys, root).options.noEmit).toBe(true);
  });
});
