import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * tsconfig.config.json sets "types": ["node"], so tsc resolves the "node"
 * type package by walking node_modules/@types directories upward from the
 * repository root. @types/node must therefore be a direct devDependency of
 * the root package.json: a package that only a workspace depends on reaches
 * the root node_modules through npm hoisting, and a fresh install can nest
 * it under that workspace instead. The root typecheck ("npm run typecheck",
 * a CI build job step) then fails with TS2688 ("Cannot find type definition
 * file for 'node'"). This test pins both halves of the invariant: the root
 * package.json declares the dependency, and the installed package resolves
 * from the repository root.
 * See https://github.com/droosma/milestones/issues/58.
 */

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

type PackageJson = {
  devDependencies?: Record<string, string>;
};

describe('@types/node for the root config project', () => {
  it('is a direct devDependency of the root package.json', () => {
    const rootPackage = JSON.parse(
      readFileSync(resolve(repoRoot, 'package.json'), 'utf8'),
    ) as PackageJson;
    expect(
      rootPackage.devDependencies?.['@types/node'],
      '@types/node must be a root devDependency: tsconfig.config.json sets ' +
        '"types": ["node"], which tsc resolves from the repository root. A ' +
        'workspace-only copy relies on npm hoisting and the root typecheck ' +
        'can fail with TS2688.',
    ).toBeDefined();
  });

  it('resolves from the repository root after install', () => {
    // require.resolve walks node_modules directories upward from repoRoot,
    // the same starting point tsc uses for "types": ["node"]. A copy nested
    // under a workspace is not found from here, which is exactly the failure
    // mode the root devDependency prevents.
    let resolved: string;
    try {
      resolved = require.resolve('@types/node/package.json', { paths: [repoRoot] });
    } catch (error) {
      throw new Error(
        '@types/node must resolve from the repository root ' +
          '(node_modules/@types/node): tsconfig.config.json "types": ["node"] ' +
          'fails with TS2688 when it does not.',
        { cause: error },
      );
    }
    expect(resolved.startsWith(resolve(repoRoot, 'node_modules'))).toBe(true);
  });
});
