import { describe, expect, it } from 'vitest';
import { type PileAction, applyPileAction } from './actions.js';
import { type Name, apply, hands, play, spares, table } from './test-helpers.js';

const refusal = (...args: Parameters<typeof applyPileAction>) => {
  const result = applyPileAction(...args);
  return result.ok ? 'accepted' : result.error;
};

describe.each([2, 3, 6])('the last card with %i players', (players) => {
  const start = (first: Name[] = ['amber-1', 'amber-2'], second: Name[] = []) => {
    const [next, ...rest] = spares(players - 1, 3);
    return table({ hands: [first, [...second, ...next!], ...rest], top: 'amber-5' });
  };

  it('can be called with the play', () => {
    const { state, events } = play(start(), 'amber-1', { call: true });
    expect(state.exposed).toBeNull();
    expect(events).toContainEqual({ type: 'called', player: 0 });
    expect(refusal(state, 1, { type: 'catch' })).toBe('nobody-to-catch');
  });

  it('exposes a player who forgets, who can still call out of turn', () => {
    const exposed = play(start(), 'amber-1').state;
    expect(exposed.exposed).toBe(0);
    const { state } = apply(exposed, 0, { type: 'call' });
    expect(state).toMatchObject({ exposed: null, current: exposed.current });
    expect(refusal(state, 1, { type: 'catch' })).toBe('nobody-to-catch');
  });

  it('lets every other player catch: 4 cards, and the turn stays', () => {
    const exposed = play(start(), 'amber-1').state;
    for (let catcher = 1; catcher < players; catcher++) {
      const { state, events } = apply(exposed, catcher as 1, { type: 'catch' });
      expect(hands(state)[0]).toBe(5);
      expect(state.current).toBe(exposed.current);
      expect(events).toContainEqual({ type: 'caught', player: 0, by: catcher });
      expect(events).toContainEqual(expect.objectContaining({ reason: 'caught', count: 4 }));
    }
    expect(refusal(exposed, 0, { type: 'catch' })).toBe('nobody-to-catch');
    expect(refusal(exposed, 1, { type: 'call' })).toBe('nothing-to-call');
  });

  it.each<PileAction>([{ type: 'draw' }, { type: 'keep' }, { type: 'take' }])(
    'ends with the $type of the next player: too late to call or catch',
    (action) => {
      let state = play(
        start(['amber-plusTwo', 'amber-1'], action.type === 'take' ? ['coral-plusTwo'] : []),
        action.type === 'take' ? 'amber-plusTwo' : 'amber-1',
      ).state;
      if (action.type === 'keep') {
        state = { ...state, step: 'drawn' };
      }
      if (action.type !== 'take' && state.penalty !== null) {
        throw new Error('unexpected penalty');
      }
      const next = apply(state, state.current, action).state;
      expect(next.exposed).toBeNull();
      expect(refusal(next, 0, { type: 'call' })).toBe('nothing-to-call');
    },
  );

  it('stays exposed when the engine takes a penalty for the next player', () => {
    const state = play(start(['amber-plusTwo', 'amber-1']), 'amber-plusTwo').state;
    expect(state.exposed).toBe(0);
  });
});
