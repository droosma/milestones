import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { BrandMark } from '../ui/BrandMark';

// The jsdom environment resolves a relative `new URL(.., import.meta.url)`
// against its own http base, so the path comes from `import.meta.url` itself.
const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path: string): string => readFileSync(join(web, path), 'utf8');

const Manifest = z.object({
  name: z.string(),
  id: z.string(),
  start_url: z.string(),
  scope: z.string(),
  display: z.string(),
  background_color: z.string(),
  theme_color: z.string(),
  icons: z.array(z.object({ src: z.string(), sizes: z.string(), purpose: z.string().optional() })),
});
const manifest = Manifest.parse(JSON.parse(read('public/manifest.webmanifest')));

const table = /--color-table: (#[0-9a-f]{6});/.exec(read('src/styles/tokens.css'))?.[1];
const index = new DOMParser().parseFromString(read('index.html'), 'text/html');
const linked = (selector: string): string | null | undefined =>
  index.querySelector(selector)?.getAttribute('href');

/** The width and height in the header of a PNG of `public/`. */
function pngSize(src: string): string {
  const bytes = readFileSync(join(web, 'public', src));
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

afterEach(cleanup);

describe('the web app manifest', () => {
  it('opens the whole site on its own, in the colors of the table', () => {
    expect(manifest).toMatchObject({
      name: 'Milestones',
      id: '/',
      start_url: '/',
      // The sign-in with Google comes back to `/`, inside this scope.
      scope: '/',
      display: 'standalone',
      background_color: table,
      theme_color: table,
    });
    expect(linked('link[rel="manifest"]')).toBe('/manifest.webmanifest');
    expect(index.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(table);
  });

  it('has icons of the sizes it says, one of them maskable', () => {
    for (const icon of manifest.icons) {
      expect(pngSize(icon.src), icon.src).toBe(icon.sizes);
    }
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`)).toEqual([
      '192x192 any',
      '512x512 any',
      '512x512 maskable',
    ]);
  });

  it('has the icon for iOS and the tab icon', () => {
    expect(linked('link[rel="apple-touch-icon"]')).toBe('/icons/apple-touch-icon.png');
    expect(pngSize('/icons/apple-touch-icon.png')).toBe('180x180');
    expect(linked('link[rel="icon"]')).toBe('/icons/icon.svg');
    expect(existsSync(join(web, 'public/icons/icon.svg'))).toBe(true);
  });

  it('draws the mark of Milestones on the icons', () => {
    const paths = (root: ParentNode) =>
      Array.from(root.querySelectorAll('path'), (path) => path.getAttribute('d'));
    const icon = new DOMParser().parseFromString(read('public/icons/icon.svg'), 'image/svg+xml');

    expect(paths(icon)).toEqual(paths(render(<BrandMark size={24} />).container));
  });
});

describe('the service worker', () => {
  it('answers no request and caches nothing', () => {
    const code = read('public/sw.js').replace(/^\s*\/\/.*$/gm, '');

    expect(code).not.toMatch(/fetch|caches|importScripts/);
  });
});
