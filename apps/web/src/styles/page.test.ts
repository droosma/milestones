import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path: string): string => readFileSync(join(web, path), 'utf8');
const parse = (path: string): Document =>
  new DOMParser().parseFromString(read(path), 'text/html');
const scheme = (page: Document): string | null | undefined =>
  page.querySelector('meta[name="color-scheme"]')?.getAttribute('content');
const rule = (css: string, selector: string): string =>
  new RegExp(`^${selector} \\{([^}]*)\\}`, 'm').exec(css)?.[1] ?? '';

const tokens = read('src/styles/tokens.css');
const table = /--color-table: (#[0-9a-f]{6});/.exec(tokens)![1]!;

describe('the dark base of the page', () => {
  it('gives the app a solid table color and a dark color scheme', () => {
    expect(rule(tokens, 'html')).toContain('background-color: var(--color-table);');
    expect(rule(tokens, 'html')).toContain('color-scheme: dark;');
  });

  it('keeps the light defaults of the browser inside the page', () => {
    expect(rule(tokens, 'body')).toContain('color-scheme: light;');
  });

  it('draws the light of the table in a fixed layer, not a fixed background', () => {
    expect(rule(tokens, 'html::before')).toContain('position: fixed;');
    expect(rule(tokens, 'html::before')).toContain('radial-gradient(');
    expect(tokens).not.toMatch(/background(-attachment)?:[^;]*\bfixed\b/);
  });

  it('is dark before the style sheets of the app load', () => {
    const index = parse('index.html');
    expect(scheme(index)).toBe('dark');
    expect(index.body.getAttribute('bgcolor')).toBe(table);
    expect(rule(tokens, 'body')).toContain('background: none;');
  });

  it.each(['public/privacy.html', 'public/404.html'])('gives %s the same base', (page) => {
    expect(scheme(parse(page))).toBe('dark');
    const html = rule(read('public/privacy.css'), 'html');
    expect(html).toContain(`background-color: ${table};`);
    expect(html).toContain('color-scheme: dark;');
  });
});
