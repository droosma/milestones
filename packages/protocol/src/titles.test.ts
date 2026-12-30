import { describe, expect, it } from 'vitest';
import { modeTitle, versionTitle } from './index.js';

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
