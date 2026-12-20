import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * The root tsconfig.json is a solution file: it has "files": [] and only
 * references workspace projects. TypeScript requires every referenced project
 * to set "composite": true; otherwise tsc -b and editors that use project
 * references fail with TS6306. This test guards that invariant.
 * See https://github.com/droosma/milestones/issues/43.
 *
 * tsconfig files are JSONC: they may contain comments and trailing commas,
 * which JSON.parse rejects. Parse them with TypeScript's own parser instead.
 * See https://github.com/droosma/milestones/issues/53.
 */

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');

type TsConfig = {
  compilerOptions?: { composite?: boolean };
  files?: string[];
  references?: { path: string }[];
};

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

const readTsConfig = (configPath: string): TsConfig => {
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
  if (error !== undefined) {
    throw new Error(
      `Failed to parse ${configPath}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`,
    );
  }
  return config as TsConfig;
};

describe('project references', () => {
  const rootConfig = readTsConfig(resolve(repoRoot, 'tsconfig.json'));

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
