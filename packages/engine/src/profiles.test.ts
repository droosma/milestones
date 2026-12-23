import { describe, expect, it } from 'vitest';

import { PROFILES, getProfile, type ProfileId } from './profiles.js';

// The exact milestone labels of DESIGN.md section 5, in order.
const STANDARD_LABELS = [
  '2 sets of 3',
  '1 set of 3 + 1 run of 4',
  '1 set of 4 + 1 run of 4',
  '1 run of 7',
  '1 run of 8',
  '1 run of 9',
  '2 sets of 4',
  '7 cards of one color',
  '1 set of 5 + 1 set of 2',
  '1 set of 5 + 1 set of 3',
];

const EXPRESS_LABELS = [
  '4 odd',
  '2 sets of 2',
  '4 even',
  '1 run of 2 pairs',
  '1 set of 3',
  '1 run of 4',
  '1 color run of 3',
  '1 odd run of 4',
  '1 even run of 4',
  '4 of one color',
];

const FLIP_LABELS = [
  '2 color runs of 2',
  '1 color run of 2 + 1 set of 2',
  '1 color run of 2 + 1 set of 3',
  '1 color run of 3 + 1 set of 2',
  '1 color run of 4 + 1 set of 2',
  '2 color runs of 3',
  '1 color run of 3 + 1 set of 3',
  '1 color run of 5 + 1 set of 2',
  '1 color run of 2 + 1 set of 4',
  '1 color run of 3 + 2 sets of 2',
];

const PROFILE_IDS: ProfileId[] = ['standard', 'express', 'flip'];

describe('PROFILES', () => {
  it('holds exactly the three profiles of DESIGN.md section 5', () => {
    expect(Object.keys(PROFILES).sort()).toEqual(['express', 'flip', 'standard']);
  });

  it.each(PROFILE_IDS)('%s has 10 milestones with ids 1..10 and the exact labels', (id) => {
    const expected = { standard: STANDARD_LABELS, express: EXPRESS_LABELS, flip: FLIP_LABELS }[id];
    const milestones = PROFILES[id].milestones;
    expect(milestones).toHaveLength(10);
    expect(milestones.map((milestone) => milestone.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(milestones.map((milestone) => milestone.label)).toEqual(expected);
  });

  it('holds the deck, hand size, scoring and turn timer of each profile', () => {
    expect(PROFILES.standard).toMatchObject({
      id: 'standard',
      deck: 'classic',
      handSize: 10,
      scoring: { low: 5, high: 10, wild: 25, block: 15 },
      turnSeconds: 60,
    });
    expect(PROFILES.express).toMatchObject({
      id: 'express',
      deck: 'express',
      handSize: 5,
      scoring: { low: 5, high: 10, wild: 25, block: 15 },
      turnSeconds: 60,
    });
    expect(PROFILES.flip).toMatchObject({
      id: 'flip',
      deck: 'flip',
      handSize: 10,
      scoring: { low: 5, high: 10, wild: 20, block: 0 },
      turnSeconds: 60,
    });
  });

  it('encodes the milestone requirements as the plan describes', () => {
    // "2 sets of 3" is two { kind: 'set', size: 3 }.
    expect(PROFILES.standard.milestones[0]?.requirements).toEqual([
      { kind: 'set', size: 3 },
      { kind: 'set', size: 3 },
    ]);
    // "7 cards of one color" is { kind: 'color', size: 7 }.
    expect(PROFILES.standard.milestones[7]?.requirements).toEqual([{ kind: 'color', size: 7 }]);
    // "1 run of 2 pairs" is { kind: 'pairRun', size: 4 }.
    expect(PROFILES.express.milestones[3]?.requirements).toEqual([{ kind: 'pairRun', size: 4 }]);
    // "1 odd run of 4" is { kind: 'oddRun', size: 4 }.
    expect(PROFILES.express.milestones[7]?.requirements).toEqual([{ kind: 'oddRun', size: 4 }]);
    // "1 color run of 3 + 2 sets of 2" is three requirements in that order.
    expect(PROFILES.flip.milestones[9]?.requirements).toEqual([
      { kind: 'colorRun', size: 3 },
      { kind: 'set', size: 2 },
      { kind: 'set', size: 2 },
    ]);
  });

  it('keeps every milestone within handSize + 1 cards', () => {
    for (const id of PROFILE_IDS) {
      const { handSize, milestones } = PROFILES[id];
      for (const milestone of milestones) {
        const total = milestone.requirements.reduce(
          (sum, requirement) => sum + requirement.size,
          0,
        );
        expect(total, `${id} milestone ${milestone.id}`).toBeLessThanOrEqual(handSize + 1);
      }
    }
  });
});

describe('getProfile', () => {
  it('returns the profile of the given id', () => {
    expect(getProfile('standard')).toBe(PROFILES.standard);
    expect(getProfile('express')).toBe(PROFILES.express);
    expect(getProfile('flip')).toBe(PROFILES.flip);
  });

  it('gives Express a hand size of 5', () => {
    expect(getProfile('express').handSize).toBe(5);
  });
});
