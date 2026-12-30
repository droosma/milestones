import { describe, expect, it } from 'vitest';

import { describeDozenMove } from './dozenGame';

type Events = Parameters<typeof describeDozenMove>[0];

const nameOf = (seat: number): string => ['Ana', 'Mira'][seat]!;
const line = (events: unknown[]): string | null => describeDozenMove(events as Events, 0, nameOf);

describe('the line of a hand end', () => {
  it.each([
    [0, false, 'Hand 2 ended, you scored 12'],
    [1, false, 'Hand 2 ended, you scored 12'],
    [0, true, 'Hand 2 ended, you scored 12, your points were doubled'],
    [1, true, "Hand 2 ended, you scored 12, Mira's points were doubled"],
  ])('says the end when seat %i went out, doubled %s', (wentOut, doubled, text) => {
    expect(line([{ type: 'handEnded', handNumber: 2, wentOut, points: [12, 7], doubled }])).toBe(
      text,
    );
  });
});

describe('the line of a move', () => {
  const swapped = (source: string, value: number, old: number) => ({
    type: 'swapped',
    player: 1,
    slot: 0,
    source,
    card: { id: 1, value },
    discarded: { id: 2, value: old },
  });

  it.each([
    ['discard', 8, 11, 'Mira put an 8 from the discard pile for an 11'],
    ['drawn', 2, 9, 'Mira put a 2 from the draw pile for a 9'],
  ])('says a swap from %s', (source, value, old, text) => {
    expect(line([swapped(source, value, old)])).toBe(text);
  });

  it('says a cleared column after the swap', () => {
    const cards = [3, 4, 5].map((id) => ({ id, value: 6 }));
    expect(
      line([swapped('drawn', 6, 1), { type: 'columnCleared', player: 1, column: 0, cards }]),
    ).toBe('Mira put a 6 from the draw pile for a 1 and cleared a column of 6');
  });

  it('says who left', () => {
    expect(line([{ type: 'left', player: 1 }])).toBe('Mira left the game');
  });
});
