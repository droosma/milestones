import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * The independent review of PR #56 flagged the @types/node 24.19.5
 * package-lock.json entry as a possible hand edit: it declares
 * "undici-types": ">=7.24.0 <7.24.7", a narrow range that does not match the
 * "~7.x.0" tilde range @types/node is usually expected to use. Checked against
 * registry.npmjs.org the entry is correct and was not hand-edited: the packed
 * manifest of @types/node@24.19.5 declares exactly that undici-types range,
 * the sha512 integrity of @types/node-24.19.5.tgz and undici-types-7.24.6.tgz
 * both match the lockfile, `npm install` regenerates the lockfile with no diff
 * and `npm ci` exits 0. No lockfile change is needed.
 * See https://github.com/droosma/milestones/issues/60.
 *
 * A test cannot reach the registry, but it can check the lockfile against the
 * package npm actually installs: node_modules is populated from the registry
 * tarballs, so a lockfile entry that disagrees with the installed package was
 * edited away from the registry. This test pins that invariant for the two
 * packages the finding names. A hand-edited version or undici-types range
 * fails here, and `npm ci`, which CI runs before the tests, independently
 * re-verifies the sha512 integrity values against the registry.
 */

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

type LockEntry = {
  version?: string;
  resolved?: string;
  integrity?: string;
  dependencies?: Record<string, string>;
};

type Lockfile = {
  packages?: Record<string, LockEntry>;
};

type PackageJson = {
  version?: string;
  dependencies?: Record<string, string>;
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

/**
 * The package.json of a package npm has installed. Resolving it the same way
 * tsc and npm do walks node_modules upward from the repository root, so the
 * copy read here is the one the lockfile describes.
 */
const installedPackageJson = (name: string): PackageJson =>
  readJson<PackageJson>(require.resolve(`${name}/package.json`, { paths: [repoRoot] }));

const lockfile = readJson<Lockfile>(resolve(repoRoot, 'package-lock.json'));
const typesEntry = lockfile.packages?.['node_modules/@types/node'];
const undiciEntry = lockfile.packages?.['node_modules/undici-types'];

describe('@types/node lock entry', () => {
  it('records both packages the review finding names', () => {
    expect(typesEntry, 'package-lock.json must contain node_modules/@types/node.').toBeDefined();
    expect(undiciEntry, 'package-lock.json must contain node_modules/undici-types.').toBeDefined();
  });

  it('pins the versions npm installs', () => {
    const installedTypes = installedPackageJson('@types/node');
    expect(
      typesEntry?.version,
      `the locked @types/node version must equal the installed version ` +
        `${installedTypes.version}; a mismatch means the entry was edited away ` +
        'from the registry (issue #60).',
    ).toBe(installedTypes.version);

    const installedUndici = installedPackageJson('undici-types');
    expect(
      undiciEntry?.version,
      `the locked undici-types version must equal the installed version ` +
        `${installedUndici.version}; a mismatch means the entry was edited away ` +
        'from the registry (issue #60).',
    ).toBe(installedUndici.version);
  });

  it('declares the same undici-types range as the installed @types/node package', () => {
    const installedRange = installedPackageJson('@types/node').dependencies?.['undici-types'];
    const lockedRange = typesEntry?.dependencies?.['undici-types'];
    expect(
      installedRange,
      'the installed @types/node package must declare an undici-types dependency ' +
        'for the lockfile to mirror.',
    ).toBeDefined();
    expect(
      lockedRange,
      `the lockfile must declare the undici-types range ${installedRange} that ` +
        'the installed @types/node package declares; a different range means the ' +
        'lockfile entry was hand-edited away from the registry (issue #60).',
    ).toBe(installedRange);
  });

  it('records a sha512 integrity for each package', () => {
    // The integrity value itself is re-verified against the registry by
    // `npm ci`, which CI runs before the tests. Here we pin that each entry
    // carries an integrity at all, so an entry that loses it fails locally.
    expect(
      typesEntry?.integrity ?? '',
      'the @types/node lock entry needs a sha512 integrity.',
    ).toMatch(/^sha512-/);
    expect(
      undiciEntry?.integrity ?? '',
      'the undici-types lock entry needs a sha512 integrity.',
    ).toMatch(/^sha512-/);
  });
});
