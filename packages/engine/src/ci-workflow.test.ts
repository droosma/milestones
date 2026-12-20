import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * The CI build job (.github/workflows/ci.yml) depends on files outside the
 * workflow itself: .nvmrc (node-version-file), package-lock.json (needed by
 * "cache: npm" and "npm ci") and the root package.json scripts the job runs.
 * If any of them goes missing, the build check fails. This test guards that
 * invariant locally, so a missing dependency fails `npm test` here instead of
 * the CI build check. If the workflow changes strategy (for example an inline
 * node version instead of node-version-file), update this test to match.
 * See https://github.com/droosma/milestones/issues/47.
 */

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

type PackageJson = {
  scripts?: Record<string, string>;
};

const readRepoFile = (relativePath: string): string =>
  readFileSync(resolve(repoRoot, relativePath), 'utf8');

/** Collect capture group 1 of every match of `pattern` in `text`. */
const collect = (text: string, pattern: RegExp): string[] =>
  [...text.matchAll(pattern)]
    .map((match) => match[1])
    .filter((value): value is string => value !== undefined);

describe('ci workflow dependencies', () => {
  // Reading the workflow fails loudly here if the file goes missing.
  const workflow = readRepoFile('.github/workflows/ci.yml');
  const rootPackage = JSON.parse(readRepoFile('package.json')) as PackageJson;

  it('points node-version-file at a non-empty file that exists', () => {
    const versionFiles = collect(workflow, /node-version-file:\s*(\S+)/g);
    expect(versionFiles.length).toBeGreaterThan(0);
    for (const file of versionFiles) {
      expect(
        existsSync(resolve(repoRoot, file)),
        `${file} (node-version-file) must exist for actions/setup-node`,
      ).toBe(true);
      expect(readRepoFile(file).trim(), `${file} (node-version-file) must not be empty`).not.toBe(
        '',
      );
    }
  });

  it('has the lockfile that cache: npm and npm ci require', () => {
    expect(workflow).toContain('cache: npm');
    expect(workflow).toContain('npm ci');
    expect(
      existsSync(resolve(repoRoot, 'package-lock.json')),
      'package-lock.json must exist for "cache: npm" and "npm ci"',
    ).toBe(true);
  });

  it('runs npm scripts that exist in the root package.json', () => {
    const scripts = collect(workflow, /\bnpm run ([\w.-]+)/g);
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(
        rootPackage.scripts?.[script],
        `npm run ${script} needs a "${script}" script in the root package.json`,
      ).toBeDefined();
    }
  });

  it('cancels in-progress runs only for pull requests', () => {
    // A plain `cancel-in-progress: true` lets a new push to main cancel the
    // CI run of the previous main commit, so that commit never gets a full
    // result. Only pull request runs may be superseded.
    // See https://github.com/droosma/milestones/issues/48.
    // Anchored at the line start so the check reads the workflow key, not
    // prose that mentions the setting.
    const cancelValues = collect(workflow, /^\s*cancel-in-progress:\s*(\S.*)$/gm);
    expect(cancelValues.length).toBeGreaterThan(0);
    for (const value of cancelValues) {
      expect(
        value.trim(),
        'cancel-in-progress must be "${{ github.event_name == \'pull_request\' }}"',
      ).toBe("${{ github.event_name == 'pull_request' }}");
    }
  });

  it('gives push runs their own concurrency group so queued main runs are never replaced', () => {
    // With one group shared by all pushes to main (ci-refs/heads/main),
    // GitHub keeps only one running and one pending run per group even when
    // cancel-in-progress is false: a third quick push cancels the queued
    // second run, so that commit never gets a CI result. Push runs must key
    // on something unique per commit (github.sha), while pull request runs
    // keep sharing the group of their PR ref so they can be superseded.
    // See https://github.com/droosma/milestones/issues/48.
    const groups = collect(workflow, /^\s*group:\s*(\S.*)$/gm);
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(
        group.trim(),
        'concurrency group must separate push runs per commit while pull ' +
          "request runs share the PR ref: \"ci-${{ github.event_name == 'pull_request' " +
          '&& github.ref || github.sha }}"',
      ).toBe("ci-${{ github.event_name == 'pull_request' && github.ref || github.sha }}");
    }
  });

  it('provides the scripts the build job runs', () => {
    for (const script of ['lint', 'typecheck', 'test', 'build']) {
      expect(
        rootPackage.scripts?.[script],
        `the CI build job runs "npm run ${script}" or "npm ${script}"`,
      ).toBeDefined();
    }
  });
});
