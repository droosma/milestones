import { describe, expect, it } from 'vitest';

import { nextFloat, nextInt, seedRng, shuffle, type RngState } from './rng.js';

function takeFloats(seed: string, count: number): number[] {
  let state = seedRng(seed);
  const values: number[] = [];
  for (let i = 0; i < count; i++) {
    const [value, next] = nextFloat(state);
    values.push(value);
    state = next;
  }
  return values;
}

describe('seedRng', () => {
  it('gives the same sequence of 100 values for the same seed', () => {
    expect(takeFloats('same-seed', 100)).toEqual(takeFloats('same-seed', 100));
  });

  it('gives a different first value for different seeds', () => {
    const [firstA] = nextFloat(seedRng('a'));
    const [firstB] = nextFloat(seedRng('b'));
    expect(firstA).not.toBe(firstB);
  });

  it('keeps the state as 32-bit unsigned integers', () => {
    const state = seedRng('state-shape');
    for (const value of [state.a, state.b, state.c, state.d]) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0xffffffff);
    }
  });

  // Locks the seeded sequence so the cyrb128 finalization cannot silently
  // drift away from the reference algorithm again.
  it('locks the first 5 floats for seed "a"', () => {
    expect(takeFloats('a', 5)).toMatchInlineSnapshot(`
      [
        0.8553963203448802,
        0.23065769276581705,
        0.771273962687701,
        0.7078356202691793,
        0.9324277667328715,
      ]
    `);
  });
});

describe('nextFloat', () => {
  it('stays in [0, 1) over many draws', () => {
    let state = seedRng('range');
    for (let i = 0; i < 1000; i++) {
      const [value, next] = nextFloat(state);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      state = next;
    }
  });

  it('does not mutate the state object passed in', () => {
    const state = seedRng('immutable');
    const before = { ...state };
    nextFloat(state);
    expect(state).toEqual(before);
  });

  it('continues the same sequence after a JSON round trip', () => {
    let state = seedRng('json');
    for (let i = 0; i < 5; i++) {
      state = nextFloat(state)[1];
    }
    let restored: RngState = JSON.parse(JSON.stringify(state));
    expect(restored).toEqual(state);
    for (let i = 0; i < 20; i++) {
      const [direct, nextDirect] = nextFloat(state);
      const [fromJson, nextJson] = nextFloat(restored);
      expect(fromJson).toBe(direct);
      state = nextDirect;
      restored = nextJson;
    }
  });
});

describe('nextInt', () => {
  it('covers every value of a six-sided die between 800 and 1200 times in 6000 draws', () => {
    let state = seedRng('dice');
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) {
      const [value, next] = nextInt(state, 6);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(6);
      counts[value] = (counts[value] ?? 0) + 1;
      state = next;
    }
    for (const [face, count] of counts.entries()) {
      expect(count, `face ${face}`).toBeGreaterThanOrEqual(800);
      expect(count, `face ${face}`).toBeLessThanOrEqual(1200);
    }
  });

  it('rejects maxExclusive smaller than 1', () => {
    expect(() => nextInt(seedRng('bad'), 0)).toThrow(RangeError);
  });
});

describe('shuffle', () => {
  it('returns a permutation and does not change the input', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const [shuffled] = shuffle(items, seedRng('shuffle'));
    expect(shuffled).toHaveLength(items.length);
    expect([...shuffled].sort((x, y) => x - y)).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('handles duplicates and empty input', () => {
    const [empty] = shuffle([], seedRng('empty'));
    expect(empty).toEqual([]);
    const [dupes] = shuffle(['a', 'b', 'a'], seedRng('dupes'));
    expect([...dupes].sort()).toEqual(['a', 'a', 'b']);
  });

  it('shuffles [0..99] with seed "milestones" deterministically', () => {
    const numbers = Array.from({ length: 100 }, (_, i) => i);
    const [shuffled] = shuffle(numbers, seedRng('milestones'));
    expect(shuffled.slice(0, 10)).toMatchInlineSnapshot(`
      [
        86,
        96,
        12,
        84,
        27,
        28,
        58,
        32,
        80,
        19,
      ]
    `);
  });
});
