import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { describe, it } from 'vitest';

/**
 * tsconfig.config.json enables "checkJs": true, so "tsc -p
 * tsconfig.config.json" type-checks eslint.config.js and vitest.config.ts
 * under the strict base compiler options (strict implies noImplicitAny).
 * If eslint.config.js imports a plugin that ships no type declarations,
 * tsc fails (TS7016, or TS2307 for a module that does not exist at all)
 * and "npm run typecheck" plus the CI typecheck step break. The current
 * imports (@eslint/js, typescript-eslint) ship type declarations, so the
 * project type-checks cleanly. This test locks that in: a future untyped
 * import fails "npm test" here with the tsc diagnostics instead of only
 * breaking the CI typecheck step. Fix a failure by resolving the reported
 * diagnostics: add JSDoc types or a declaration shim, or set
 * "noImplicitAny": false in tsconfig.config.json only.
 * See https://github.com/droosma/milestones/issues/57.
 */

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const tscBin = require.resolve('typescript/bin/tsc');

describe('tsconfig.config.json', () => {
  it('type-checks the root config files cleanly under checkJs', () => {
    // tsc prints nothing and exits 0 when every included file type-checks.
    // On failure it exits non-zero; surface the diagnostics in the test
    // output so the failing import or file is obvious.
    try {
      execFileSync(process.execPath, [tscBin, '-p', 'tsconfig.config.json', '--pretty', 'false'], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (error) {
      const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
      throw new Error(
        'tsc -p tsconfig.config.json must exit 0 under checkJs ' +
          '(see https://github.com/droosma/milestones/issues/57):\n' +
          stdout +
          stderr,
        { cause: error },
      );
    }
  }, 60_000);
});
