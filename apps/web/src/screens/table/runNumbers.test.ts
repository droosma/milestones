// The numbers the cards of a run stand for, on melds the engine forms and hits.

import { describe, expect, it } from 'vitest';

import {
  type Card,
  type LaidMeld,
  createDeck,
  faceOf,
  formMeld,
  hit,
  hitPair,
} from '@milestones/engine';

import { runNumberAt } from './runNumbers';

const deck = createDeck('express');
const wilds = deck.filter((card) => faceOf(card, 'color').kind === 'wild');
const used = new Set<number>();

/** A card not taken yet: a number, or null for a wild. */
function card(value: number | null): Card {
  const found = (value === null ? wilds : deck).find((candidate) => {
    const face = faceOf(candidate, 'color');
    return !used.has(candidate.id) && (value === null || ('value' in face && face.value === value));
  })!;
  used.add(found.id);
  return found;
}

function pairRun(values: (number | null)[], runStart?: number): LaidMeld {
  used.clear();
  const formed = formMeld(
    { kind: 'pairRun', size: values.length },
    values.map(card),
    'color',
    runStart === undefined ? {} : { runStart },
  );
  if (!formed.ok) {
    throw new Error(formed.error);
  }
  return formed.value;
}

function add(meld: LaidMeld, ...values: (number | null)[]): LaidMeld {
  const [first, second] = values.map(card);
  const result =
    second === undefined ? hit(meld, first!, 'color') : hitPair(meld, [first!, second], 'color');
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

const numbers = (meld: LaidMeld) => meld.cards.map((_, index) => runNumberAt(meld, index));

describe('the numbers of a run of pairs', () => {
  it('stay whole after a third card of a number and after a wild', () => {
    const third = add(pairRun([9, 9, 10, 10]), 10);
    expect(numbers(third)).toEqual([9, 9, 10, 10, 10]);
    expect(numbers(add(third, null))).toEqual([9, 9, 10, 10, 10, 10]);
    expect(numbers(add(pairRun([9, 9, 10, 10]), 9))).toEqual([9, 9, 9, 10, 10]);
  });

  it('keep the number of a laid wild after hits', () => {
    const meld = add(pairRun([9, null, 10, 10]), 10);
    expect(numbers(meld)).toEqual([9, 9, 10, 10, 10]);
    expect(numbers(add(pairRun([9, 9, 10, null]), 9))).toEqual([9, 9, 9, 10, 10]);
  });

  it('keep the number of a hit wild when a pair joins above or below', () => {
    const meld = add(pairRun([9, 9, 10, 10]), null);
    expect(numbers(add(meld, 11, null))).toEqual([9, 9, 10, 10, 10, 11, 11]);
    expect(numbers(add(meld, 8, 8))).toEqual([8, 8, 9, 9, 10, 10, 10]);
  });

  it('give two wilds of one pair their own number', () => {
    expect(numbers(pairRun([6, 6, null, null]))).toEqual([5, 5, 6, 6]);
    expect(numbers(pairRun([6, 6, null, null], 6))).toEqual([6, 6, 7, 7]);
    expect(numbers(add(pairRun([6, 6, null, null], 6), 6))).toEqual([6, 6, 6, 7, 7]);
    expect(numbers(add(pairRun([6, 6, null, null], 6), 7))).toEqual([6, 6, 7, 7, 7]);
    expect(numbers(add(pairRun([7, 7, null, null]), 7))).toEqual([6, 6, 7, 7, 7]);
  });
});
