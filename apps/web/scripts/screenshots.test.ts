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
