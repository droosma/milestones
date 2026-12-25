import { describe, expect, it } from 'vitest';
import { apply, play, spares, table } from './test-helpers.js';
import { pileViewFor } from './view.js';

describe.each([2, 3, 6])('the view with %i players', (players) => {
  const state = () =>
    table({
      hands: [['amber-plusTwo', 'coral-1'], ['teal-plusTwo', 'violet-9'], ...spares(players - 2)],
      top: 'amber-5',
    });

  it('holds the own hand and what can be played, and the counts of the rest', () => {
    const dealt = state();
    const view = pileViewFor(dealt, 0);
    expect(view.hand).toEqual(dealt.players[0]!.hand);
    expect(view.playable).toEqual([dealt.players[0]!.hand[0]!.id]);
    expect(view.players).toHaveLength(players);
    expect(view.players[1]).toEqual({ handCount: 2, points: 0 });
    expect(view.drawCount).toBe(dealt.drawPile.length);
    expect(view).not.toHaveProperty('rng');
    expect(view).not.toHaveProperty('drawPile');
    expect(view).not.toHaveProperty('discardPile');
    expect(pileViewFor(dealt, 1).playable).toEqual([]);
  });

  it('shows the penalty, who is exposed and the color in play', () => {
    const view = pileViewFor(play(state(), 'amber-plusTwo').state, 1);
    expect(view).toMatchObject({
      penalty: { count: 2, kind: 'plusTwo' },
      exposed: 0,
      color: 'amber',
      direction: 1,
      discardCount: expect.any(Number),
    });
  });
});

describe('the view of a group that somebody left', () => {
  it('marks only the leaver as out', () => {
    const state = table({ hands: spares(3), top: 'amber-5' });
    const view = pileViewFor(apply(state, 1, { type: 'leave' }).state, 0);
    expect(view.players).toEqual([
      { handCount: 2, points: 0 },
      { handCount: 0, points: 0, out: true },
      { handCount: 2, points: 0 },
    ]);
  });
});
