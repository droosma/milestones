import { describe, expect, it } from 'vitest';

import { COLORS, createDeck, faceLabel, type NumberFace } from './cards.js';

const flipMarkValues: Record<string, number[]> = {
  amber: [1, 5, 9],
  teal: [2, 6, 10],
  violet: [3, 7, 11],
  coral: [4, 8, 12],
};

function colorIndex(color: string): number {
  return COLORS.indexOf(color as (typeof COLORS)[number]);
}

describe('createDeck flip', () => {
  const deck = createDeck('flip');

  it('has 104 cards with ids 0..103 once each and a back on every card', () => {
    expect(deck).toHaveLength(104);
    expect(deck.map((card) => card.id)).toEqual(Array.from({ length: 104 }, (_, i) => i));
    for (const card of deck) {
      expect(card.back).not.toBeNull();
    }
  });

  it('has no block faces on either side', () => {
    for (const card of deck) {
      expect(card.front.kind).not.toBe('block');
      expect(card.back!.kind).not.toBe('block');
    }
  });

  it('orders fronts: number faces by color, value 1..12, copy 1..2 (ids 0..95)', () => {
    for (const color of COLORS) {
      for (let value = 1; value <= 12; value++) {
        const base = colorIndex(color) * 24 + (value - 1) * 2;
        expect(deck[base]?.front).toMatchObject({ kind: 'number', value, color });
        expect(deck[base + 1]?.front).toMatchObject({ kind: 'number', value, color });
      }
    }
  });

  it('has 8 front wild faces with ids 96..103, two per color, each with its color', () => {
    for (let i = 0; i < 8; i++) {
      const color = COLORS[Math.floor(i / 2)];
      expect(deck[96 + i]?.front).toMatchObject({ kind: 'wild', color, flip: false });
    }
  });

  it('marks exactly 12 fronts flip: true, on copy 1 of amber 1,5,9; teal 2,6,10; violet 3,7,11; coral 4,8,12', () => {
    const flipped = deck.filter((card) => card.front.kind !== 'block' && card.front.flip);
    expect(flipped).toHaveLength(12);
    for (const color of COLORS) {
      const base = colorIndex(color) * 24;
      for (let value = 1; value <= 12; value++) {
        const marked = flipMarkValues[color]!.includes(value);
        expect(deck[base + (value - 1) * 2]?.front, `${color}-${value} copy 1`).toMatchObject({
          kind: 'number',
          value,
          color,
          flip: marked,
        });
        expect(deck[base + (value - 1) * 2 + 1]?.front, `${color}-${value} copy 2`).toMatchObject({
          kind: 'number',
          value,
          color,
          flip: false,
        });
      }
    }
  });

  it('has 8 back number faces with color: null for each value', () => {
    for (let value = 1; value <= 12; value++) {
      const count = deck.filter(
        (card) =>
          card.back!.kind === 'number' &&
          (card.back as NumberFace).color === null &&
          (card.back as NumberFace).value === value,
      ).length;
      expect(count, `any-${value}`).toBe(8);
    }
  });

  it('has 8 back wild faces with color: null', () => {
    const wilds = deck.filter((card) => card.back!.kind === 'wild');
    expect(wilds).toHaveLength(8);
    for (const card of wilds) {
      expect(card.back).toMatchObject({ kind: 'wild', color: null });
    }
  });

  it('marks exactly 13 backs flip: true: one number per value and one wild', () => {
    const flippedNumbers = deck.filter(
      (card) => card.back !== null && card.back.kind === 'number' && card.back.flip,
    );
    const flippedWilds = deck.filter(
      (card) => card.back !== null && card.back.kind === 'wild' && card.back.flip,
    );
    expect(flippedNumbers).toHaveLength(12);
    expect(flippedWilds).toHaveLength(1);
    const values = flippedNumbers
      .map((card) => (card.back as NumberFace).value)
      .sort((a, b) => a - b);
    expect(values).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it('pairs the fixed seed backs to the fronts: snapshot of the first 5 backs', () => {
    const labels = deck.slice(0, 5).map((card) => faceLabel(card.back!));
    expect(labels).toMatchInlineSnapshot(`
      [
        "any-1",
        "any-10",
        "any-7",
        "any-9",
        "any-6",
      ]
    `);
  });

  it('returns a new deep-equal deck on each call: the pairing is fixed', () => {
    const second = createDeck('flip');
    expect(second).not.toBe(deck);
    expect(second).toEqual(deck);
    second.pop();
    expect(deck).toHaveLength(104);
  });
});
