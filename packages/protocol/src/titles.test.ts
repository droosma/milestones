import { describe, expect, it } from 'vitest';
import { LIKE_TITLES, likeTitle, modeTitle, versionTitle } from './index.js';

describe('titles', () => {
  it.each([
    ['express', 'Milestones · Express', 'Express'],
    ['flip', 'Milestones · Flip', 'Flip'],
    ['standard', 'Milestones · Standard', 'Standard'],
    ['pileup', 'Pile-up', 'Pile-up'],
    ['dozen', 'Blind Dozen', 'Blind Dozen'],
    ['stepup', 'Step-up', 'Step-up'],
  ] as const)('names %s', (mode, full, version) => {
    expect(modeTitle(mode)).toBe(full);
    expect(modeTitle(mode, false)).toBe(full);
    expect(modeTitle(mode, true)).toBe(`${full} · Race`);
    expect(versionTitle(mode)).toBe(version);
    expect(versionTitle(mode, true)).toBe(`${version} · Race`);
  });
});

describe('the well-known game that a game is like', () => {
  it.each([
    ['milestones', 'like Phase 10'],
    ['pileup', 'like UNO'],
    ['dozen', 'like Skyjo'],
    ['stepup', 'like Skip-Bo'],
  ] as const)('is said of %s as a plain reference', (game, like) => {
    expect(likeTitle(game)).toBe(like);
  });

  it('is in no title of a game', () => {
    const titles = (['express', 'flip', 'standard', 'pileup', 'dozen', 'stepup'] as const).map(
      (mode) => modeTitle(mode, true),
    );
    for (const name of Object.values(LIKE_TITLES)) {
      expect(titles.join(' ')).not.toContain(name);
    }
  });
});
