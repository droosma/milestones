import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * The root tsconfig.json is a solution file: it has "files": [] and only
 * references workspace projects. TypeScript requires every referenced project
 * to set "composite": true; otherwise tsc -b and editors that use project
 * references fail with TS6306. This test guards that invariant.
 * See https://github.com/droosma/milestones/issues/43.
 */

type TsConfig = {
  compilerOptions?: { composite?: boolean };
  files?: string[];
  references?: { path: string }[];
};

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

const readTsConfig = (relativePath: string): TsConfig =>
  JSON.parse(readFileSync(resolve(repoRoot, relativePath), 'utf8')) as TsConfig;

describe('project references', () => {
  const rootConfig = readTsConfig('tsconfig.json');

  it('is a solution file that references workspace projects', () => {
    expect(rootConfig.files).toEqual([]);
    expect(rootConfig.references?.length).toBeGreaterThan(0);
  });

  it.each(rootConfig.references ?? [])('referenced project $path sets composite: true', (ref) => {
    const config = readTsConfig(resolve(repoRoot, ref.path, 'tsconfig.json'));
    expect(
      config.compilerOptions?.composite,
      `${ref.path}/tsconfig.json must set "composite": true (TS6306)`,
    ).toBe(true);
  });
});
