// The places of a finished game of a group (DESIGN.md sections 2 and 4).
import { describe, expect, it } from 'vitest';

import {
  type GameState,
  type PileState,
  type PlayerIndex,
  createPileDeck,
  endHand,
  getProfile,
  newGame,
  newPileGame,
  removePlayer,
} from '@milestones/engine';

import { places } from '../src/lobby.js';

const LAST = getProfile('standard').milestones.length;

type Standing = { milestone: number; penalty: number; laidDown?: boolean };

/** A game whose seats stand like this, with empty hands. */
function table(standings: Standing[], changes: Partial<GameState> = {}): GameState {
  const state = newGame('standard', 'places', 0, { players: standings.length });
  return {
    ...state,
    players: state.players.map((player, seat) => ({ ...player, hand: [], ...standings[seat]! })),
    ...changes,
  };
}

const at = (milestone: number, penalty: number): Standing => ({ milestone, penalty });

/** The end of a hand in which seats 0 and 1 complete the last milestone with
 *  equal points, so that they play a deciding hand. */
function tied(others: Standing[]): GameState {
  const done = { milestone: LAST - 1, penalty: 50, laidDown: true };
  return endHand(table([done, done, ...others], { wentOut: 0, step: 'hand-over' })).state;
}

const leaves = (state: GameState, seat: PlayerIndex) => {
  const removed = removePlayer(state, seat, 'resign');
  if (!removed.ok) throw new Error(removed.error);
  return removed.value.state;
};

/** A finished race that seat 0 won; the others hold these numbers. */
function pileRace(players: number): PileState {
  const dealt = newPileGame('places', 0, { players, race: true });
  const card = (value: number) =>
    createPileDeck().find(({ face }) => face.kind === 'number' && face.value === value)!;
  const hands = [[], [card(9)], [card(2)], [card(4), card(5)]];
  return {
    ...dealt,
    players: dealt.players.map((player, seat) => ({ ...player, hand: hands[seat]! })),
    status: 'finished',
    winner: 0,
  };
}

describe('places', () => {
  it.each([
    [2, [1, 2]],
    [4, [1, 3, 2, 3]],
  ])('places a Pile-up race of %i by the points left in the hand', (players, expected) => {
    expect(places('pileup', pileRace(players))).toEqual(expected);
  });

  it('places who left a Pile-up race last, although their hand is gone', () => {
    const state = pileRace(4);
    const [first, second, third, fourth] = state.players;
    const gone = { ...state, players: [first!, { ...second!, hand: [] }, third!, fourth!] };

    expect(places('pileup', { ...gone, active: [0, 2, 3] })).toEqual([1, 4, 2, 3]);
  });

  it('puts the winner of Pile-up first, then orders by points', () => {
    const dealt = newPileGame('places', 0, { players: 4 });
    const points = [100, 300, 520, 300];

    const order = places('pileup', {
      ...dealt,
      players: dealt.players.map((player, seat) => ({ ...player, points: points[seat]! })),
      status: 'finished',
      winner: 0,
    });

    expect(order).toEqual([1, 3, 2, 3]);
  });

  it('puts the winner first, then orders by milestones and then points', () => {
    const state = table([at(3, 10), at(5, 40), at(2, 90), at(5, 20), at(2, 0)], { winner: 2 });

    expect(places('standard', state)).toEqual([4, 3, 1, 2, 5]);
  });

  it('gives equal seats one place and leaves out the next', () => {
    const state = table([at(4, 20), at(4, 20), at(6, 0), at(4, 30)], { winner: 2 });

    expect(places('standard', state)).toEqual([2, 2, 1, 4]);
  });

  it('places who is out by the same milestones and points', () => {
    // The one who is left wins, although the two who left were further.
    let state = table([at(7, 5), at(2, 60), at(8, 80)]);
    state = leaves(leaves(state, 0), 2);

    expect(state.winner).toBe(1);
    expect(places('standard', state)).toEqual([3, 1, 2]);
  });

  it('counts the last milestone for who plays the deciding hand', () => {
    // Seat 3 completed it too, with more points: no deciding hand for them.
    const deciding = tied([at(3, 0), { milestone: LAST - 1, penalty: 70, laidDown: true }]);
    expect(deciding.suddenDeath).toBe(true);

    // No cards left, so that the points stay as they are.
    const players = deciding.players.map((player) => ({ ...player, hand: [] }));
    const over = endHand({ ...deciding, players, wentOut: 1, step: 'hand-over' }).state;

    // Seat 0 stands on the last milestone again, but has completed it.
    expect(over.winner).toBe(1);
    expect(places('standard', over)).toEqual([2, 1, 4, 3]);
  });

  it('keeps the last milestone of who leaves the deciding hand', () => {
    // Seat 2 is on the last milestone without having completed it.
    const over = leaves(tied([at(LAST - 1, 0)]), 1);

    expect(over.winner).toBe(0);
    expect(places('standard', over)).toEqual([1, 2, 3]);
  });
});
