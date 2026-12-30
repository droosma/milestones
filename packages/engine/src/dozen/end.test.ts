import { describe, expect, it } from 'vitest';
import { type Spec, apply, down, handEnded, open, table, values } from './test-helpers.js';

const LOW = [0, 1, 2, 3, 1, 2, 3, 0, 2, 3, 0, 1];
const HIGH = [4, 5, 6, 7, 5, 6, 7, 4, 6, 7, 4, 5];
const LOW_SUM = 18;
const HIGH_SUM = 66;

const lastCardDown = (values: number[]) => open(values, 11);
const closing = { type: 'flip', slot: 11 } as const;

function playOut(grids: Spec[][], rest: Partial<Parameters<typeof table>[0]> = {}) {
  let { state, events } = apply(table({ grids, drawn: 8, ...rest }), closing);
  const turns: number[] = [];
  while (state.handNumber === 1 && state.status === 'playing') {
    turns.push(state.current);
    ({ state } = apply(state, { type: 'draw' }));
    const slot = state.players[state.current]!.grid.findIndex((held) => held && !held.up);
    ({ state, events } = apply(state, { type: 'flip', slot }));
  }
  return { state, events, turns };
}

describe('closing a hand of Blind Dozen', () => {
  it('is done by the player whose cards are all up or gone', () => {
    const { state, events } = apply(
      table({ grids: [lastCardDown(LOW), down(HIGH)], drawn: 8 }),
      closing,
    );
    expect(events.map((event) => event.type)).toEqual(['turnedUp', 'closed', 'turnEnded']);
    expect(state).toMatchObject({ closer: 0, lastTurns: [1], current: 1 });
  });

  it.each([
    [2, [1]],
    [3, [1, 2]],
    [6, [1, 2, 3, 4, 5]],
  ])('gives every other player one more turn, %i players', (players, expected) => {
    const others = [HIGH, HIGH, HIGH, LOW, LOW].slice(0, players - 1).map(down);
    const { state, events, turns } = playOut([lastCardDown(LOW), ...others]);
    expect(turns).toEqual(expected);
    expect(state.handNumber).toBe(2);
    expect(state).toMatchObject({ current: 0, handStarter: 0, closer: null, lastTurns: [] });
    expect(handEnded(events).wentOut).toBe(0);
  });

  it('keeps the order of play after a closer in a later seat', () => {
    const before = table({
      grids: [down(HIGH), lastCardDown(LOW), down(HIGH)],
      drawn: 8,
      current: 1,
    });
    expect(apply(before, closing).state.lastTurns).toEqual([2, 0]);
  });

  it('turns up all cards and takes out the columns that are then equal', () => {
    const column = [7, 1, 2, 3, 7, 1, 2, 3, 7, 4, 5, 6];
    const { events } = playOut([lastCardDown(LOW), down(column)]);
    const ended = handEnded(events);
    expect([ended.grids[1]![0], ended.grids[1]![4], ended.grids[1]![8]]).toEqual([
      null,
      null,
      null,
    ]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'columnCleared', player: 1 }));
    expect(ended.points).toEqual([LOW_SUM, column.reduce((sum, value) => sum + value) - 21]);
  });
});

describe('the score of a hand of Blind Dozen', () => {
  it('is the sum of what is left, without doubling for the fewest', () => {
    const { state, events } = playOut([lastCardDown(LOW), down(HIGH)]);
    expect(handEnded(events)).toMatchObject({ points: [LOW_SUM, HIGH_SUM], doubled: false });
    expect(state.players.map((player) => player.points)).toEqual([LOW_SUM, HIGH_SUM]);
  });

  it('is doubled for a closer with more points than another', () => {
    const { events } = playOut([lastCardDown(HIGH), down(LOW)]);
    expect(handEnded(events)).toMatchObject({ points: [HIGH_SUM * 2, LOW_SUM], doubled: true });
  });

  it('is doubled for a closer who ties for the fewest', () => {
    const { events } = playOut([lastCardDown(LOW), down(LOW), down(HIGH)]);
    expect(handEnded(events).points).toEqual([LOW_SUM * 2, LOW_SUM, HIGH_SUM]);
  });

  it.each([
    ['0', [-1, -1, -1, -1, 0, 0, 0, 0, 1, 1, 1, 1], 0],
    ['less than 0', [-1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 1, 1], -2],
  ])('is not doubled at %s, also with more than another', (_, grid, sum) => {
    const other = [-2, -2, -2, -2, -1, -1, -1, -1, 1, 1, 1, 1];
    const { events } = playOut([lastCardDown(grid), down(other)]);
    expect(handEnded(events)).toMatchObject({ points: [sum, -8], doubled: false });
  });
});

describe('the end of a game of Blind Dozen', () => {
  const grids = () => [lastCardDown(LOW), down(HIGH)];

  it('deals on while nobody has 100 points', () => {
    const { state } = playOut(grids(), { points: [0, 33] });
    expect(state).toMatchObject({ status: 'playing', handNumber: 2 });
    expect(state.players[1]!.points).toBe(99);
    expect(values(state, 0)).toHaveLength(12);
  });

  it('gives the win to the fewest points once somebody reaches 100', () => {
    const { state, events } = playOut(grids(), { points: [0, 34] });
    expect(state).toMatchObject({ status: 'finished', winner: 0, endReason: 'completed' });
    expect(events.at(-1)).toEqual({ type: 'gameEnded', winner: 0 });
  });

  it('deals another hand on a tie for the fewest, also past 100', () => {
    const { state } = playOut(grids(), { points: [100, 52] });
    expect(state.players.map((player) => player.points)).toEqual([118, 118]);
    expect(state).toMatchObject({ status: 'playing', handNumber: 2 });
  });

  it('is one hand in a race', () => {
    const { state } = playOut(grids(), { race: true });
    expect(state).toMatchObject({ status: 'finished', winner: 0, race: true });
    expect(state.handNumber).toBe(1);
  });

  it('plays on in a race with a tie for the fewest', () => {
    const { state } = playOut(grids(), { race: true, points: [48, 0] });
    expect(state).toMatchObject({ status: 'playing', handNumber: 2, race: true });
  });
});
