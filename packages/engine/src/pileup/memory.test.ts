import { describe, expect, it } from 'vitest';
import { apply, play, spares, table } from './test-helpers.js';
import { pileViewFor } from './view.js';

const shown = (state: ReturnType<typeof table>, seat: number) =>
  pileViewFor(state, 0).players[seat]!.lacks;

describe('what everybody saw of the colors of a player', () => {
  it('notes the color in play when a player draws, until they play it', () => {
    const dealt = table({
      hands: [['coral-1', 'coral-2'], ...spares(1)],
      top: 'amber-5',
      draw: ['teal-9', 'violet-9'],
    });
    const drawn = apply(dealt, 0, { type: 'draw' }).state;
    expect(shown(drawn, 0)).toEqual(['amber']);
    expect(shown(drawn, 1)).toBeUndefined();

    const again = { ...drawn, current: 0 as const, step: 'play' as const };
    const followed = play({ ...again, color: 'coral' }, 'coral-1').state;
    expect(shown(followed, 0)).toEqual(['amber']);
    followed.players[0]!.lacks = ['coral'];
    const held = play({ ...followed, current: 0, color: 'coral' }, 'coral-2').state;
    expect(shown(held, 0)).toBeUndefined();
  });

  it('notes the color in play for a Wild +4', () => {
    const dealt = table({ hands: [['wildFour', 'coral-2'], ...spares(1)], top: 'amber-5' });
    expect(shown(play(dealt, 'wildFour', { color: 'coral' }).state, 0)).toEqual(['amber']);
  });

  it('forgets it when the player is given cards', () => {
    const dealt = table({ hands: [['amber-plusTwo', 'coral-2'], ...spares(1)], top: 'amber-5' });
    dealt.players[1]!.lacks = ['amber'];
    expect(shown(play(dealt, 'amber-plusTwo').state, 1)).toBeUndefined();
  });

  it('forgets it for every player at a new deal', () => {
    const dealt = table({ hands: [['amber-1'], ...spares(2)], top: 'amber-5' });
    for (const seat of dealt.players) {
      seat.lacks = ['teal'];
    }
    const next = play(dealt, 'amber-1').state;
    expect(next.handNumber).toBe(2);
    expect(next.players.map((seat) => seat.lacks)).toEqual([undefined, undefined, undefined]);
  });
});
