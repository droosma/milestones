import { describe, expect, it } from 'vitest';

import { parseArgs } from './screenshots';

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
