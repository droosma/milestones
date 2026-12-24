import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/** The token rule of docs/web/cards.md, as a test: every color of the app is a
 *  token of `styles/tokens.css`, and no component holds a color value of its
 *  own. The test reads the source files, so a hardcoded color fails `npm test`
 *  instead of waiting for the next design review.
 *
 *  The places that legitimately hold color values are exempt:
 *  - `styles/tokens.css` itself, where the tokens live;
 *  - the `data/` seam, where the fake clients serve the avatar colours of the
 *    design as sample data, and a game on the server has two fixed ones;
 *  - the test files, which pass color values as component props to check the
 *    prop wiring. */

// The jsdom environment resolves a relative `new URL(.., import.meta.url)`
// against its own http base, so the path comes from `import.meta.url` itself.
const stylesDir = dirname(fileURLToPath(import.meta.url));
const srcDir = dirname(stylesDir);
const tokensFile = join(stylesDir, 'tokens.css');

/** Every file under `dir` whose relative path ends in one of `extensions`. */
function sourceFiles(dir: string, extensions: readonly string[]): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...sourceFiles(path, extensions));
    } else if (extensions.some((extension) => entry.name.endsWith(extension))) {
      found.push(path);
    }
  }
  return found.sort();
}

/** Strips block comments and line comments. A double slash inside a string or
 *  a regex literal is rare in this app and can only truncate the rest of its
 *  own line, so it cannot hide a color literal in practice. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/** The color literals of a source file, as `file:line: match` strings. */
function colorLiterals(path: string, text: string): string[] {
  const patterns = [/#[0-9a-fA-F]{3,8}\b/, /\b(?:rgba?|hsla?)\s*\(/];
  const lines = stripComments(text).split('\n');
  const hits: string[] = [];
  lines.forEach((line, index) => {
    for (const pattern of patterns) {
      const match = pattern.exec(line);
      if (match !== null) {
        hits.push(`${path.slice(srcDir.length + 1)}:${index + 1}: ${match[0]}`);
      }
    }
  });
  return hits;
}

const isTestFile = (relative: string): boolean => /\.test\.[cm]?[jt]sx?$/.test(relative);
const isSeamFile = (relative: string): boolean => relative.startsWith('data/');

describe('the token rule', () => {
  it('holds no color literal in a CSS file outside tokens.css', () => {
    const offenders = sourceFiles(srcDir, ['.css'])
      .map((path) => ({ path, relative: path.slice(srcDir.length + 1) }))
      .filter(({ relative }) => relative !== join('styles', 'tokens.css'))
      .flatMap(({ path }) => colorLiterals(path, readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('holds no color literal in a component outside the data seam and tests', () => {
    const offenders = sourceFiles(srcDir, ['.ts', '.tsx'])
      .map((path) => ({ path, relative: path.slice(srcDir.length + 1) }))
      .filter(
        ({ relative }) =>
          !isTestFile(relative) && !isSeamFile(relative) && !relative.endsWith('.d.ts'),
      )
      .flatMap(({ path }) => colorLiterals(path, readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('defines every custom property the sources reference', () => {
    const defined = new Set(
      [...readFileSync(tokensFile, 'utf8').matchAll(/^\s*(--[\w-]+)\s*:/gm)].map(
        (match) => match[1] as string,
      ),
    );
    const referenced = new Set(
      sourceFiles(srcDir, ['.css', '.ts', '.tsx'])
        .flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/var\(\s*(--[\w-]+)/g)])
        .map((match) => match[1] as string),
    );
    const missing = [...referenced].filter((name) => !defined.has(name)).sort();
    expect(missing).toEqual([]);
  });
});
