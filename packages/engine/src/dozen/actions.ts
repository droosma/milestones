import { shuffle } from '../rng.js';
import { type Result, err, ok } from '../result.js';
import { type PlayerIndex } from '../state.js';
import {
  DOZEN_COLUMNS,
  DOZEN_SLOTS,
  type DozenEvent,
  type DozenSlot,
  type DozenState,
  dozenActiveSeats,
} from './state.js';
import { clearColumn, copyDozen, endTurn, finish } from './table.js';

export type DozenAction =
  | { type: 'takeDiscard'; slot: number }
  | { type: 'draw' }
  | { type: 'place'; slot: number }
  | { type: 'flip'; slot: number }
  | { type: 'resign' }
  | { type: 'leave' };

export type DozenActionError =
  | 'game-over'
  | 'player-out'
  | 'not-your-turn'
  | 'wrong-step'
  | 'no-such-slot'
  | 'slot-gone'
  | 'card-face-up';

type Applied = { state: DozenState; events: DozenEvent[] };

export function applyDozenAction(
  state: DozenState,
  player: PlayerIndex,
  action: DozenAction,
): Result<Applied, DozenActionError> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  if (!dozenActiveSeats(state).includes(player)) {
    return err('player-out');
  }
  if (action.type === 'resign' || action.type === 'leave') {
    return ok(removeDozenPlayer(state, player, 'resign'));
  }
  if (player !== state.current) {
    return err('not-your-turn');
  }
  const needs = action.type === 'draw' || action.type === 'takeDiscard' ? 'choose' : 'drawn';
  if (state.step !== needs) {
    return err('wrong-step');
  }

  const table = copyDozen(state);
  const events: DozenEvent[] = [];
  if (action.type === 'draw') {
    draw(table, events);
    return ok({ state: table, events });
  }

  const { slot } = action;
  if (!Number.isInteger(slot) || slot < 0 || slot >= DOZEN_SLOTS) {
    return err('no-such-slot');
  }
  const { grid } = table.players[player]!;
  const held = grid[slot];
  if (!held) {
    return err('slot-gone');
  }
  if (action.type === 'flip') {
    if (held.up) {
      return err('card-face-up');
    }
    const discarded = table.drawn!;
    table.discardPile.push(discarded);
    grid[slot] = { card: held.card, up: true };
    events.push({ type: 'turnedUp', player, slot, card: held.card, discarded });
  } else {
    const source = action.type === 'place' ? 'drawn' : 'discard';
    const card = source === 'drawn' ? table.drawn! : table.discardPile.pop()!;
    grid[slot] = { card, up: true };
    table.discardPile.push(held.card);
    events.push({ type: 'swapped', player, slot, source, card, discarded: held.card });
  }
  clearColumn(table, player, slot % DOZEN_COLUMNS, events);
  endTurn(table, events);
  return ok({ state: table, events });
}

export function applyDozenForfeit(state: DozenState): Result<Applied, 'game-over'> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  return ok(removeDozenPlayer(state, state.current, 'timeout-forfeit'));
}

function draw(table: DozenState, events: DozenEvent[]): void {
  if (table.drawPile.length === 0) {
    const top = table.discardPile.pop()!;
    [table.drawPile, table.rng] = shuffle(table.discardPile, table.rng);
    table.discardPile = [top];
    events.push({ type: 'reshuffled', drawCount: table.drawPile.length });
  }
  table.drawn = table.drawPile.pop()!;
  table.step = 'drawn';
  events.push({ type: 'drew', player: table.current, source: 'pile', cardId: table.drawn.id });
}

function removeDozenPlayer(
  state: DozenState,
  leaver: PlayerIndex,
  endReason: 'resign' | 'timeout-forfeit',
): Applied {
  const table = copyDozen(state);
  const events: DozenEvent[] = [];
  const rest = dozenActiveSeats(state).filter((seat) => seat !== leaver);
  if (state.players.length === 2) {
    finish(table, rest[0]!, endReason, events);
    return { state: table, events };
  }

  const player = table.players[leaver]!;
  const cards = player.grid.flatMap((slot) => (slot ? [slot.card] : []));
  if (table.current === leaver && table.drawn) {
    cards.push(table.drawn);
    table.drawn = null;
    table.step = 'choose';
  }
  table.drawPile = [...cards, ...table.drawPile];
  player.grid = Array<DozenSlot>(DOZEN_SLOTS).fill(null);
  table.active = rest;
  table.lastTurns = table.lastTurns.filter((seat) => seat !== leaver);
  events.push({ type: 'left', player: leaver });
  if (rest.length === 1) {
    finish(table, rest[0]!, endReason, events);
  } else if (table.current === leaver) {
    endTurn(table, events);
  }
  return { state: table, events };
}
