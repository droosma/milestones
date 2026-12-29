import { type PlayerIndex } from '../state.js';
import { type DozenAction, applyDozenAction } from './actions.js';
import { type DozenCard, createDozenDeck } from './cards.js';
import {
  type DozenEvent,
  type DozenSlot,
  type DozenState,
  allDozenCardIds,
  dozenActiveSeats,
} from './state.js';
import { newDozenGame } from './table.js';

export type Spec = number | `?${number}` | null;

type Setup = Partial<Omit<DozenState, 'players' | 'discardPile' | 'drawPile' | 'drawn'>> & {
  grids: Spec[][];
  top?: number;
  draw?: number[];
  drawn?: number;
  points?: number[];
};

export const down = (values: number[]): Spec[] => values.map((value) => `?${value}` as const);

export const open = (values: number[], ...hidden: number[]): Spec[] =>
  values.map((value, slot) => (hidden.includes(slot) ? (`?${value}` as const) : value));

export const MIXED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function table({ grids, top = 0, draw, drawn, points, ...rest }: Setup): DozenState {
  const left = createDozenDeck();
  const take = (value: number): DozenCard => {
    const index = left.findIndex((card) => card.value === value);
    if (index === -1) {
      throw new Error(`no ${value} left in the deck`);
    }
    return left.splice(index, 1)[0]!;
  };
  const players = grids.map((grid, seat) => ({
    grid: grid.map((spec): DozenSlot => {
      if (spec === null) return null;
      return typeof spec === 'number'
        ? { card: take(spec), up: true }
        : { card: take(Number(spec.slice(1))), up: false };
    }),
    points: points?.[seat] ?? 0,
  }));
  const topCard = take(top);
  const held = drawn === undefined ? null : take(drawn);
  const drawPile = draw === undefined ? left.splice(0) : draw.map(take).reverse();
  return {
    ...newDozenGame('table', { players: grids.length }),
    players,
    drawPile,
    discardPile: [...left, topCard],
    drawn: held,
    step: held ? 'drawn' : 'choose',
    current: 0,
    handStarter: 0,
    ...rest,
  };
}

export function apply(
  state: DozenState,
  action: DozenAction,
  player: PlayerIndex = state.current,
): { state: DozenState; events: DozenEvent[] } {
  const result = applyDozenAction(state, player, action);
  if (!result.ok) {
    throw new Error(result.error);
  }
  const ids = allDozenCardIds(result.value.state);
  const size = createDozenDeck().length;
  if (ids.length !== size || new Set(ids).size !== size) {
    throw new Error('cards lost');
  }
  return result.value;
}

export const values = (state: DozenState, seat: number): (number | null)[] =>
  state.players[seat]!.grid.map((slot) => slot?.card.value ?? null);

export const top = (state: DozenState): number =>
  state.discardPile[state.discardPile.length - 1]!.value;

export function handEnded(events: DozenEvent[]): Extract<DozenEvent, { type: 'handEnded' }> {
  const found = events.find((event) => event.type === 'handEnded');
  if (found?.type !== 'handEnded') {
    throw new Error('the hand did not end');
  }
  return found;
}

export const seats = (state: DozenState): PlayerIndex[] => [...dozenActiveSeats(state)];
