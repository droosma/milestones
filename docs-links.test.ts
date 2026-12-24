// Every relative link and anchor in docs/ leads to something that exists.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('.', import.meta.url));
const pages = readdirSync(join(root, 'docs'), { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.md'))
  .map((name) => join(root, 'docs', name));

/** The text of a page without its code blocks. */
function prose(file: string): string {
  return readFileSync(file, 'utf8').replace(/^ *```[\s\S]*?^ *```/gm, '');
}

/** The anchors of a page, as GitHub makes them from its headings. */
function anchors(file: string): Set<string> {
  const found = new Set<string>();
  const seen = new Map<string, number>();
  for (const [, heading = ''] of prose(file).matchAll(/^#{1,6} +(.*)$/gm)) {
    const slug = heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_ -]/gu, '')
      .replace(/ /g, '-');
    const before = seen.get(slug) ?? 0;
    seen.set(slug, before + 1);
    found.add(before ? `${slug}-${before}` : slug);
  }
  return found;
}

/** The targets of the links of a page that stay in the repository. */
function links(file: string): string[] {
  return [...prose(file).matchAll(/\]\(([^)\s]+)\)/g)]
    .map(([, target = '']) => target)
    .filter((target) => !/^[a-z]+:/i.test(target));
}

describe('the links of docs/', () => {
  it('finds pages with links', () => {
    expect(pages.flatMap(links).length).toBeGreaterThan(0);
  });

  it.each(pages.map((file) => [relative(root, file), file]))('%s', (_name, file) => {
    const broken = links(file).filter((link) => {
      const [path = '', anchor] = link.split('#');
      const target = path ? resolve(dirname(file), path) : file;
      return !existsSync(target) || (anchor !== undefined && !anchors(target).has(anchor));
    });
    expect(broken).toEqual([]);
  });
});
