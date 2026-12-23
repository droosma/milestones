import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseArgs, routeUrl } from './screenshots';

describe('parseArgs', () => {
  it('accepts an --out directory outside the repository', () => {
    expect(parseArgs(['--out', '/tmp/x'], '/repo')).toEqual({
      out: '/tmp/x',
      only: null,
      size: { width: 390, height: 844 },
    });
  });

  it('throws when --out is missing', () => {
    expect(() => parseArgs([], '/repo')).toThrow('--out');
  });

  it('throws when --out points inside the repository', () => {
    expect(() => parseArgs(['--out', '/repo/shots'], '/repo')).toThrow('outside the repository');
  });

  it('parses --only as a list of route names', () => {
    expect(parseArgs(['--out', '/tmp/x', '--only', 'home,cards'], '/repo').only).toEqual([
      'home',
      'cards',
    ]);
  });

  it('throws when --only holds no route names', () => {
    expect(() => parseArgs(['--out', '/tmp/x', '--only', ','], '/repo')).toThrow('--only');
    expect(() => parseArgs(['--out', '/tmp/x', '--only', ' '], '/repo')).toThrow('--only');
  });

  it('takes the window size of --size', () => {
    expect(parseArgs(['--out', '/tmp/x', '--size', '1440x900'], '/repo').size).toEqual({
      width: 1440,
      height: 900,
    });
  });

  it.each([
    '1440',
    '1440x',
    'x900',
    '1440X900',
    '1440x900x1',
    '0x900',
    '-1440x900',
    '14.5x900',
    '',
  ])('refuses the --size "%s"', (size) => {
    expect(() => parseArgs(['--out', '/tmp/x', '--size', size], '/repo')).toThrow('--size');
  });

  it('throws when --size has no value', () => {
    expect(() => parseArgs(['--out', '/tmp/x', '--size'], '/repo')).toThrow('--size needs a value');
  });

  it('resolves a relative --out against the directory the command started from', () => {
    expect(parseArgs(['--out', 'shots'], '/repo', '/home/dev/project').out).toBe(
      '/home/dev/project/shots',
    );
  });

  it('defaults the --out base to the INIT_CWD environment variable', () => {
    const previous = process.env.INIT_CWD;
    process.env.INIT_CWD = '/home/dev/project';
    try {
      expect(parseArgs(['--out', 'shots'], '/repo').out).toBe('/home/dev/project/shots');
    } finally {
      if (previous === undefined) {
        delete process.env.INIT_CWD;
      } else {
        process.env.INIT_CWD = previous;
      }
    }
  });

  it('rejects an --out that is a symlink into the repository', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'screenshots-test-'));
    try {
      const repo = join(tmp, 'repo');
      const link = join(tmp, 'repo-link');
      mkdirSync(repo);
      symlinkSync(repo, link, 'dir');
      expect(() => parseArgs(['--out', link], repo)).toThrow('outside the repository');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('routeUrl', () => {
  it('gives the home route the bare base path', () => {
    expect(routeUrl('http://127.0.0.1:5173', { screen: 'home' })).toBe('http://127.0.0.1:5173/#/');
  });

  it('resolves a route hash against the base URL', () => {
    expect(routeUrl('http://127.0.0.1:5173', { screen: 'cards' })).toBe(
      'http://127.0.0.1:5173/#/cards',
    );
  });

  it('keeps the query of a route with parameters', () => {
    expect(
      routeUrl('http://127.0.0.1:5173', {
        screen: 'table',
        scene: 'flip-wild',
        sheet: 'laydown',
      }),
    ).toBe('http://127.0.0.1:5173/#/table?scene=flip-wild&sheet=laydown');
  });
});
