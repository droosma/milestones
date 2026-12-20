import { describe, expect, it } from 'vitest';

import {
  COLORS,
  createDeck,
  faceLabel,
  faceOf,
  isNumber,
  penaltyPoints,
  type Card,
  type Face,
} from './cards.js';

const scoring = { low: 5, high: 10, wild: 25, block: 15 };

function faces(deck: Card[], kind: Face['kind']): Face[] {
  return deck.filter((card) => card.front.kind === kind).map((card) => card.front);
}

describe('createDeck classic', () => {
  const deck = createDeck('classic');

  it('has 108 cards with ids 0..107 once each', () => {
    expect(deck).toHaveLength(108);
    expect(deck.map((card) => card.id)).toEqual(Array.from({ length: 108 }, (_, i) => i));
  });

  it('has exactly 2 number cards for each color and value', () => {
    for (const color of COLORS) {
      for (let value = 1; value <= 12; value++) {
        const count = deck.filter(
          (card) =>
            card.front.kind === 'number' &&
            card.front.color === color &&
            card.front.value === value,
        ).length;
        expect(count, `${color}-${value}`).toBe(2);
      }
    }
  });

  it('has 8 wild faces with ids 96..103 and 4 block faces with ids 104..107', () => {
    const wilds = faces(deck, 'wild');
    const blocks = faces(deck, 'block');
    expect(wilds).toHaveLength(8);
    expect(blocks).toHaveLength(4);
    expect(deck.slice(96, 104).map((card) => card.front.kind)).toEqual([
      'wild',
      'wild',
      'wild',
      'wild',
      'wild',
      'wild',
      'wild',
      'wild',
    ]);
    expect(deck.slice(104, 108).map((card) => card.front.kind)).toEqual([
      'block',
      'block',
      'block',
      'block',
    ]);
    for (const wild of wilds) {
      expect(wild.kind === 'wild' && wild.color).toBeNull();
    }
  });

  it('has flip false on every face and back null on every card', () => {
    for (const card of deck) {
      expect(card.back).toBeNull();
      if (card.front.kind !== 'block') {
        expect(card.front.flip).toBe(false);
      }
    }
  });

  it('orders number cards by color, value 1..12, copy 1..2 (ids 0..95)', () => {
    for (let colorIndex = 0; colorIndex < COLORS.length; colorIndex++) {
      for (let value = 1; value <= 12; value++) {
        const base = colorIndex * 24 + (value - 1) * 2;
        const card = deck[base];
        expect(card?.front).toMatchObject({
          kind: 'number',
          value,
          color: COLORS[colorIndex],
        });
      }
    }
  });
});

describe('createDeck express', () => {
  const deck = createDeck('express');

  it('has 54 cards with ids 0..53 once each', () => {
    expect(deck).toHaveLength(54);
    expect(deck.map((card) => card.id)).toEqual(Array.from({ length: 54 }, (_, i) => i));
  });

  it('has each color and value exactly once', () => {
    for (const color of COLORS) {
      for (let value = 1; value <= 12; value++) {
        const count = deck.filter(
          (card) =>
            card.front.kind === 'number' &&
            card.front.color === color &&
            card.front.value === value,
        ).length;
        expect(count, `${color}-${value}`).toBe(1);
      }
    }
  });

  it('has 3 wild faces with ids 48..50 and 3 block faces with ids 51..53', () => {
    expect(faces(deck, 'wild')).toHaveLength(3);
    expect(faces(deck, 'block')).toHaveLength(3);
    expect(deck.slice(48, 51).map((card) => card.front.kind)).toEqual(['wild', 'wild', 'wild']);
    expect(deck.slice(51, 54).map((card) => card.front.kind)).toEqual(['block', 'block', 'block']);
  });

  it('has flip false on every face and back null on every card', () => {
    for (const card of deck) {
      expect(card.back).toBeNull();
      if (card.front.kind !== 'block') {
        expect(card.front.flip).toBe(false);
      }
    }
  });
});

describe('createDeck general', () => {
  it('returns a new array each call', () => {
    const first = createDeck('classic');
    const second = createDeck('classic');
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
    first.pop();
    expect(second).toHaveLength(108);
  });

  it('throws for the flip deck', () => {
    expect(() => createDeck('flip')).toThrow('flip deck not implemented');
  });
});

describe('faceOf', () => {
  it('returns the front for side color', () => {
    const deck = createDeck('classic');
    const card = deck[0];
    expect(card).toBeDefined();
    expect(faceOf(card!, 'color')).toEqual(card!.front);
  });

  it('returns the front for side wild when back is null', () => {
    const deck = createDeck('classic');
    for (const card of deck) {
      expect(faceOf(card, 'wild')).toEqual(card.front);
    }
  });

  it('returns the back for side wild when back is set', () => {
    const back: Face = { kind: 'wild', color: null, flip: false };
    const card: Card = {
      id: 0,
      front: { kind: 'number', value: 3, color: 'teal', flip: false },
      back,
    };
    expect(faceOf(card, 'wild')).toEqual(back);
  });
});

describe('penaltyPoints', () => {
  it('scores numbers, wilds and blocks from the table', () => {
    const low: Face = { kind: 'number', value: 9, color: 'amber', flip: false };
    const high: Face = { kind: 'number', value: 10, color: 'coral', flip: false };
    const wild: Face = { kind: 'wild', color: null, flip: false };
    const block: Face = { kind: 'block' };
    expect(penaltyPoints(low, scoring)).toBe(5);
    expect(penaltyPoints(high, scoring)).toBe(10);
    expect(penaltyPoints(wild, scoring)).toBe(25);
    expect(penaltyPoints(block, scoring)).toBe(15);
  });
});

describe('isNumber', () => {
  it('is true only for number faces', () => {
    expect(isNumber({ kind: 'number', value: 7, color: 'amber', flip: false })).toBe(true);
    expect(isNumber({ kind: 'wild', color: null, flip: false })).toBe(false);
    expect(isNumber({ kind: 'block' })).toBe(false);
  });
});

describe('faceLabel', () => {
  it('labels faces', () => {
    expect(faceLabel({ kind: 'number', value: 7, color: 'amber', flip: false })).toBe('amber-7');
    expect(faceLabel({ kind: 'number', value: 7, color: null, flip: false })).toBe('any-7');
    expect(faceLabel({ kind: 'wild', color: null, flip: false })).toBe('wild');
    expect(faceLabel({ kind: 'wild', color: 'amber', flip: false })).toBe('amber-wild');
    expect(faceLabel({ kind: 'block' })).toBe('block');
  });
});
