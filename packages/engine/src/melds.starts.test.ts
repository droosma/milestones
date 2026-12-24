import { describe, expect, it } from 'vitest';

import { type Card, createDeck, faceOf } from './cards.js';
import { type MeldKind, formMeld, possibleStarts } from './melds.js';

const deck = createDeck('express');

/** Distinct express cards seen from the color side: numbers as given, null
 *  for a wild. `color` limits the numbers to one color. */
function cards(values: (number | null)[], color?: string): Card[] {
  const used = new Set<number>();
  return values.map((value) => {
    const card = deck.find((candidate) => {
      const face = faceOf(candidate, 'color');
      return (
        !used.has(candidate.id) &&
        (value === null
          ? face.kind === 'wild'
          : face.kind === 'number' &&
            face.value === value &&
            (color === undefined || face.color === color))
      );
    })!;
    used.add(card.id);
    return card;
  });
}

const starts = (kind: MeldKind, values: (number | null)[], color?: string): number[] =>
  possibleStarts({ kind, size: values.length }, cards(values, color), 'color');

describe('possibleStarts', () => {
  it.each<[MeldKind, (number | null)[], number[]]>([
    ['run', [6, 7, null], [5, 6]],
    ['run', [7, null, null], [5, 6, 7]],
    ['run', [1, 2, null], [1]],
    ['run', [11, 12, null], [10]],
    ['run', [6, null, 8], [6]],
    ['oddRun', [5, 7, null], [3, 5]],
    ['evenRun', [6, 8, null], [4, 6]],
    ['pairRun', [6, 6, null, null], [5, 6]],
    ['run', [6, 9, null], []],
    ['set', [6, 6, null], []],
  ])('gives the starts of a %s of %j', (kind, values, expected) => {
    expect(starts(kind, values)).toEqual(expected);
  });

  it('gives the starts of a color run', () => {
    expect(starts('colorRun', [6, 7, null], 'teal')).toEqual([5, 6]);
  });

  it('starts with the run formMeld chooses', () => {
    const meld = formMeld({ kind: 'run', size: 3 }, cards([6, 7, null]), 'color');
    expect(meld.ok && meld.value.start).toBe(5);
  });

  it('gives none for too few cards', () => {
    expect(possibleStarts({ kind: 'run', size: 4 }, cards([6, 7, null]), 'color')).toEqual([]);
  });
});
