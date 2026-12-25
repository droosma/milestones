import { describe, expect, it } from 'vitest';
import { type PileAction, applyPileAction } from './actions.js';
import { apply, hands, idOf, names, play, spares, table } from './test-helpers.js';

const refusal = (...args: Parameters<typeof applyPileAction>) => {
  const result = applyPileAction(...args);
  return result.ok ? 'accepted' : result.error;
};

describe.each([2, 3, 6])('a turn with %i players', (players) => {
  const start = (hand: string[], top = 'amber-5', draw?: string[]) =>
    table({ hands: [hand, ...spares(players - 1)], top, ...(draw && { draw }) });

  it.each([
    ['the color in play', 'amber-9'],
    ['the same number', 'violet-5'],
  ])('plays a card with %s and passes the turn', (_, name) => {
    const { state, events } = play(start([name, 'coral-1', 'coral-2']), name);
    expect(state.current).toBe(1);
    expect(state.color).toBe(name.split('-')[0]);
    expect(events.at(-1)).toEqual({ type: 'turnEnded', player: 0 });
  });

  it('plays the same kind in another color', () => {
    const { state } = play(start(['teal-turn', 'coral-1'], 'amber-turn'), 'teal-turn');
    expect(state.color).toBe('teal');
  });

  it('refuses a card that does not fit', () => {
    const state = start(['violet-9', 'coral-1']);
    const cardId = idOf(state, 0, 'violet-9');
    expect(refusal(state, 0, { type: 'play', cardId })).toBe('card-does-not-fit');
  });

  it('plays a Wild with a chosen color, also the same again', () => {
    for (const color of ['coral', 'amber'] as const) {
      const { state } = play(start(['wild', 'amber-1']), 'wild', { color });
      expect(state.color).toBe(color);
    }
  });

  it('asks for a color with a Wild and only then', () => {
    const state = start(['wild', 'amber-1']);
    const wild = idOf(state, 0, 'wild');
    const amber = idOf(state, 0, 'amber-1');
    expect(refusal(state, 0, { type: 'play', cardId: wild })).toBe('color-missing');
    expect(refusal(state, 0, { type: 'play', cardId: amber, color: 'teal' })).toBe(
      'color-not-allowed',
    );
  });

  it('refuses a Wild +4 while the hand holds the color in play', () => {
    const state = start(['wildFour', 'amber-1']);
    const cardId = idOf(state, 0, 'wildFour');
    expect(refusal(state, 0, { type: 'play', cardId, color: 'teal' })).toBe(
      'wild-four-not-allowed',
    );
  });

  it('accepts a Wild +4 without a card of the color in play', () => {
    const { state } = play(start(['wildFour', 'teal-5']), 'wildFour', { color: 'teal' });
    expect(state.color).toBe('teal');
  });

  it('plays anything on the Wild that opened', () => {
    const state = start(['violet-9', 'wildFour'], 'wild');
    expect(play(state, 'violet-9').state.color).toBe('violet');
    expect(play(state, 'wildFour', { color: 'teal' }).state.color).toBe('teal');
  });

  it('keeps a drawn card that fits, also when another card fits', () => {
    const drawn = apply(start(['amber-1', 'coral-2'], 'amber-5', ['amber-7']), 0, {
      type: 'draw',
    });
    expect(drawn.state).toMatchObject({ step: 'drawn', current: 0 });
    const kept = apply(drawn.state, 0, { type: 'keep' });
    expect(kept.state).toMatchObject({ step: 'play', current: 1, drawnCardId: null });
    expect(kept.events).toEqual([
      { type: 'kept', player: 0 },
      { type: 'turnEnded', player: 0 },
    ]);
  });

  it('plays a drawn card that fits, and no other card', () => {
    const { state } = apply(start(['amber-1', 'coral-2'], 'amber-5', ['amber-7']), 0, {
      type: 'draw',
    });
    const cardId = idOf(state, 0, 'amber-1');
    expect(refusal(state, 0, { type: 'play', cardId })).toBe('card-does-not-fit');
    expect(refusal(state, 0, { type: 'draw' })).toBe('wrong-step');
    expect(play(state, 'amber-7').state.current).toBe(1);
  });

  it('ends the turn by itself when the drawn card does not fit', () => {
    const { state, events } = apply(start(['amber-1'], 'amber-5', ['coral-9']), 0, {
      type: 'draw',
    });
    expect(state).toMatchObject({ step: 'play', current: 1 });
    expect(events).toEqual([
      { type: 'drewCards', player: 0, count: 1, reason: 'turn', cardIds: [expect.any(Number)] },
      { type: 'turnEnded', player: 0 },
    ]);
  });

  it('blocks the next player', () => {
    const { state, events } = play(start(['amber-block', 'coral-1', 'coral-2']), 'amber-block');
    expect(state.current).toBe(2 % players);
    expect(events).toContainEqual({ type: 'turnSkipped', player: 1 });
  });

  it('turns the direction, or with two plays again', () => {
    const { state } = play(start(['amber-turn', 'coral-1', 'coral-2']), 'amber-turn');
    expect(state.current).toBe(players === 2 ? 0 : players - 1);
    expect(state.direction).toBe(players === 2 ? 1 : -1);
  });

  it.each<PileAction>([{ type: 'draw' }, { type: 'keep' }, { type: 'take' }])(
    'refuses $type out of turn',
    (action) => {
      expect(refusal(start(['amber-1']), 1, action)).toBe('not-your-turn');
    },
  );

  it('refuses keep, take and a card that is not held', () => {
    const state = start(['amber-1']);
    expect(refusal(state, 0, { type: 'keep' })).toBe('wrong-step');
    expect(refusal(state, 0, { type: 'take' })).toBe('no-penalty');
    expect(refusal(state, 0, { type: 'play', cardId: -1 })).toBe('card-not-in-hand');
  });

  it('does not change the state it is given', () => {
    const state = start(['amber-1', 'coral-2']);
    const before = structuredClone(state);
    play(state, 'amber-1');
    apply(state, 0, { type: 'draw' });
    expect(state).toEqual(before);
    expect(names(state.players[0]!.hand)).toEqual(['amber-1', 'coral-2']);
    expect(hands(state)[0]).toBe(2);
  });
});
