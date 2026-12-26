import { describe, expect, it } from 'vitest';
import { applyPileAction, applyPileForfeit } from './actions.js';
import { type Name, apply, hands, names, play, spares, table } from './test-helpers.js';

describe.each([2, 3, 6])('the end of a hand with %i players', (players) => {
  it('scores all cards of the others and deals the next hand', () => {
    const state = table({
      hands: [
        ['amber-1'],
        ['amber-0', 'teal-9', 'teal-block', 'violet-turn', 'coral-plusTwo', 'wild', 'wildFour'],
        ...spares(players - 2),
      ],
      top: 'amber-5',
    });
    const { state: next, events } = play(state, 'amber-1');
    const scored = 9 + 3 * 20 + 2 * 50 + 3 * (players - 2);
    expect(next.players[0]!.points).toBe(scored);
    expect(next).toMatchObject({ status: 'playing', handNumber: 2, handStarter: 1 });
    expect(events).toContainEqual({ type: 'wentOut', player: 0 });
    expect(events).toContainEqual({
      type: 'handEnded',
      handNumber: 1,
      wentOut: 0,
      scored,
      held: [
        { numbers: 0, twenties: 0, fifties: 0 },
        { numbers: 9, twenties: 3, fifties: 2 },
        ...Array.from({ length: players - 2 }, () => ({ numbers: 3, twenties: 0, fifties: 0 })),
      ],
    });
    expect(events).toContainEqual({ type: 'handStarted', handNumber: 2, starter: 1 });
  });

  it('wins the game at 500 points', () => {
    const state = table({
      hands: [['amber-1'], ['teal-9'], ...spares(players - 2)],
      top: 'amber-5',
    });
    state.players[0]!.points = 500 - 9 - 3 * (players - 2);
    const { state: next, events } = play(state, 'amber-1');
    expect(next).toMatchObject({ status: 'finished', winner: 0, endReason: 'completed' });
    expect(events.at(-1)).toEqual({ type: 'gameEnded', winner: 0 });
    expect(applyPileAction(next, 1, { type: 'draw' })).toEqual({ ok: false, error: 'game-over' });
    expect(applyPileForfeit(next)).toEqual({ ok: false, error: 'game-over' });
  });

  it('plays on at 499 points', () => {
    const state = table({
      hands: [['amber-1'], ['teal-9'], ...spares(players - 2)],
      top: 'amber-5',
    });
    state.players[0]!.points = 499 - 9 - 3 * (players - 2);
    expect(play(state, 'amber-1').state.status).toBe('playing');
  });

  it('wins a race without points', () => {
    const state = table({
      hands: [['amber-1'], ['wild'], ...spares(players - 2)],
      top: 'amber-5',
      race: true,
    });
    const next = play(state, 'amber-1').state;
    expect(next).toMatchObject({ status: 'finished', winner: 0 });
    expect(next.players[0]!.points).toBe(0);
  });

  it('makes the next player draw the whole sum of a last draw card', () => {
    const passing = table({
      hands: [['amber-1'], ['coral-plusTwo'], ...spares(players - 2)],
      top: 'amber-5',
      current: 1,
      penalty: { count: 4, kind: 'plusTwo' },
    });
    const { events } = play(passing, 'coral-plusTwo');
    expect(events).toContainEqual(
      expect.objectContaining({ player: 2 % players, count: 6, reason: 'last-card' }),
    );
    expect(events).toContainEqual(expect.objectContaining({ type: 'wentOut', player: 1 }));
  });

  it('counts the penalty cards in the score', () => {
    const state = table({
      hands: [['wildFour'], ['coral-9'], ...spares(players - 2)],
      top: 'amber-5',
      draw: ['violet-9', 'violet-8', 'violet-7', 'violet-6'],
    });
    const next = play(state, 'wildFour', { color: 'teal' }).state;
    expect(next.players[0]!.points).toBe(9 + 30 + 3 * (players - 2));
  });

  it('shuffles the pile under its top card into an empty draw pile', () => {
    const state = table({ hands: [['coral-1'], ...spares(players - 1)], top: 'amber-5', draw: [] });
    const under = state.discardPile.length - 1;
    const { state: next, events } = apply(state, 0, { type: 'draw' });
    expect(events[0]).toEqual({ type: 'reshuffled', drawCount: under });
    expect(names(next.discardPile)).toEqual(['amber-5']);
    expect(next.drawPile).toHaveLength(under - 1);
  });

  it('draws what there is', () => {
    const state = table({
      hands: [['amber-plusTwo', 'coral-1'], ...spares(players - 1)],
      top: 'amber-5',
      draw: [],
    });
    state.players[0]!.hand.push(...state.discardPile.splice(0, state.discardPile.length - 1));
    const next = play(state, 'amber-plusTwo').state;
    expect(hands(next)[1]).toBe(3);
  });

  it('deals a new hand without points when nobody can draw or plays', () => {
    let state = table({ hands: [['coral-1'], ...spares(players - 1)], top: 'amber-5', draw: [] });
    state.players[0]!.hand.push(...state.discardPile.splice(0, state.discardPile.length - 1));
    for (let turn = 0; turn < players - 1; turn++) {
      state = apply(state, state.current, { type: 'draw' }).state;
      expect(state.handNumber).toBe(1);
    }
    const { state: next, events } = apply(state, state.current, { type: 'draw' });
    expect(events).toContainEqual({ type: 'handEnded', handNumber: 1, wentOut: null, scored: 0 });
    expect(next).toMatchObject({ handNumber: 2, handStarter: 1, emptyDraws: 0 });
    expect(next.players.every((seat) => seat.points === 0)).toBe(true);
  });

  it('forfeits the player on turn', () => {
    const state = table({ hands: [['coral-1'], ...spares(players - 1)], top: 'amber-5' });
    const result = applyPileForfeit(state);
    expect(result.ok && result.value.state).toMatchObject(
      players === 2
        ? { status: 'finished', winner: 1, endReason: 'timeout-forfeit' }
        : { status: 'playing', current: 1 },
    );
  });
});

describe('leaving', () => {
  const facing = (extra: Name[][] = [['coral-1'], ['coral-2']]) =>
    play(
      table({
        hands: [['amber-plusTwo', 'amber-1', 'amber-2'], ['teal-plusTwo'], ...extra],
        top: 'amber-5',
      }),
      'amber-plusTwo',
    ).state;

  it.each(['resign', 'leave'] as const)('of two: %s makes the other one win', (type) => {
    const state = facing([]);
    const next = apply(state, 1, { type }).state;
    expect(next).toMatchObject({ status: 'finished', winner: 0, endReason: 'resign' });
    expect(hands(next)).toEqual(hands(state));
  });

  it('in a group puts the hand under the draw pile and drops the penalty', () => {
    const state = facing();
    const { state: next, events } = apply(state, 1, { type: 'leave' });
    expect(names(next.drawPile.slice(0, 1))).toEqual(['teal-plusTwo']);
    expect(next).toMatchObject({ active: [0, 2, 3], current: 2, penalty: null });
    expect(events).toEqual([
      { type: 'left', player: 1 },
      { type: 'turnEnded', player: 1 },
    ]);
    expect(applyPileAction(next, 1, { type: 'catch' })).toEqual({ ok: false, error: 'player-out' });
  });

  it('keeps the penalty when somebody else leaves', () => {
    const next = apply(facing(), 3, { type: 'resign' }).state;
    expect(next).toMatchObject({ current: 1, penalty: { count: 2, kind: 'plusTwo' } });
  });

  it('lets the last one left win, and skips the leaver in the order', () => {
    let state = apply(facing(), 2, { type: 'leave' }).state;
    state = apply(state, 1, { type: 'take' }).state;
    expect(state.current).toBe(3);
    state = apply(state, 3, { type: 'leave' }).state;
    state = apply(state, 1, { type: 'leave' }).state;
    expect(state).toMatchObject({ status: 'finished', winner: 0 });
  });

  it('leaves nobody to catch when the exposed player leaves', () => {
    const open = play(
      table({ hands: [['amber-1', 'amber-2'], ...spares(2)], top: 'amber-5' }),
      'amber-1',
    ).state;
    expect(open.exposed).toBe(0);
    const next = apply(open, 0, { type: 'leave' }).state;
    expect(next.exposed).toBeNull();
    expect(applyPileAction(next, 1, { type: 'catch' })).toEqual({
      ok: false,
      error: 'nobody-to-catch',
    });
    expect(hands(next)).toEqual([0, 2, 2]);
  });

  it('makes a Turn work as a Block when only two are left', () => {
    const state = table({
      hands: [['amber-turn', 'amber-1', 'amber-2'], ...spares(2)],
      top: 'amber-5',
    });
    const { state: next, events } = play(apply(state, 2, { type: 'leave' }).state, 'amber-turn');
    expect(next).toMatchObject({ current: 0, direction: 1 });
    expect(events).toContainEqual({ type: 'turnSkipped', player: 1 });
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'directionTurned' }));
  });

  it('deals the next hand to those left and skips the leaver as starter', () => {
    const state = table({ hands: [['amber-1'], ...spares(3)], top: 'amber-5' });
    const { state: next, events } = play(apply(state, 1, { type: 'leave' }).state, 'amber-1');
    expect(events).toContainEqual({ type: 'handStarted', handNumber: 2, starter: 2 });
    expect(next).toMatchObject({ active: [0, 2, 3], handStarter: 2 });
    expect(hands(next)).toEqual([7, 0, 7, 7]);
  });
});
