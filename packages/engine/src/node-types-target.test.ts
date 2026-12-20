import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * @types/node deliberately targets the lowest Node major the project
 * supports, not the newest one engines.node allows. The engines range is
 * ">=24 <25 || >=26": Node 24 is the floor and the .nvmrc major CI
 * type-checks on, Node 25 is excluded because the locked vitest does not
 * support it, and Node 26+ is allowed at runtime. Typing against the floor
 * keeps tsc rejecting node:* members and globals that only newer runtimes
 * provide, so checked code runs on every supported runtime. This test pins
 * the invariant from both ends: the @types/node major equals the .nvmrc
 * major and the lowest lower bound in engines.node. When the Node floor
 * moves, bump .nvmrc, engines.node and @types/node together.
 * See https://github.com/droosma/milestones/issues/59.
 */

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

type PackageJson = {
  engines?: { node?: string };
  devDependencies?: Record<string, string>;
};

const readRootPackage = (): PackageJson =>
  JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as PackageJson;

/** The major of the first version in `text`, e.g. "^24.19.5" and "24" -> 24. */
const leadingMajor = (text: string): number | undefined => {
  const major = /^\D*(\d+)/.exec(text)?.[1];
  return major === undefined ? undefined : Number(major);
};

/**
 * The lowest Node major a range allows, e.g. ">=24 <25 || >=26" -> 24.
 * Only ">=" lower bounds count; a range without one cannot be verified.
 */
const lowestMajor = (range: string): number | undefined => {
  const floors = [...range.matchAll(/>=\s*(\d+)/g)]
    .map((match) => Number(match[1]))
    .filter((major) => Number.isFinite(major));
  return floors.length === 0 ? undefined : Math.min(...floors);
};

describe('@types/node major target', () => {
  const rootPackage = readRootPackage();
  const typesRange = rootPackage.devDependencies?.['@types/node'];
  const typesMajor = typesRange === undefined ? undefined : leadingMajor(typesRange);

  it('matches the .nvmrc major that CI type-checks on', () => {
    const nvmrcMajor = leadingMajor(readFileSync(resolve(repoRoot, '.nvmrc'), 'utf8').trim());
    expect(
      typesMajor,
      `@types/node ${typesRange ?? '(missing)'} must target the .nvmrc major ` +
        `${nvmrcMajor}: CI type-checks on .nvmrc, so the types must describe ` +
        'that runtime (see https://github.com/droosma/milestones/issues/59).',
    ).toBe(nvmrcMajor);
  });

  it('matches the lowest Node major engines.node allows', () => {
    const engines = rootPackage.engines?.node;
    const lowest = engines === undefined ? undefined : lowestMajor(engines);
    expect(
      lowest,
      `engines.node "${engines ?? '(missing)'}" must state a ">=N" lower bound ` +
        'so the @types/node target can be verified.',
    ).toBeDefined();
    expect(
      typesMajor,
      `@types/node ${typesRange ?? '(missing)'} must target the lowest supported ` +
        `Node major ${lowest}, not a newer runtime engines.node also allows: ` +
        'the types deliberately describe the floor so tsc rejects APIs missing ' +
        'from it (see https://github.com/droosma/milestones/issues/59).',
    ).toBe(lowest);
  });
});
