import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseArgs, routeUrl } from './screenshots';

describe('parseArgs', () => {
  it('accepts an --out directory outside the repository', () => {
    expect(parseArgs(['--out', '/tmp/x'], '/repo')).toEqual({ out: '/tmp/x', only: null });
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
