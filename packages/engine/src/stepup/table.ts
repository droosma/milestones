import { nextInt, seedRng, shuffle } from '../rng.js';
import { MIN_PLAYERS, type PlayerIndex, nextActive } from '../state.js';
import { createStepupDeck } from './cards.js';
import { stepupBuilds } from './rules.js';
import {
  STEPUP_BIG_TABLE_PILE_SIZE,
  STEPUP_BUILD_PILES,
  STEPUP_DISCARD_PILES,
  STEPUP_HAND_SIZE,
  STEPUP_MAX_PLAYERS,
  STEPUP_PILE_SIZE,
  STEPUP_RACE_PILE_SIZE,
  type StepupEvent,
  type StepupGameOptions,
  type StepupState,
  stepupActiveSeats,
} from './state.js';

export function copyStepup(state: StepupState): StepupState {
  return {
    ...state,
    players: state.players.map((player) => ({
      ...player,
      hand: [...player.hand],
      pile: [...player.pile],
      discards: player.discards.map((cards) => [...cards]),
    })),
    drawPile: [...state.drawPile],
    building: state.building.map((cards) => [...cards]),
    aside: [...state.aside],
  };
}

export function fillHand(table: StepupState, events: StepupEvent[]): number {
  const player = table.current;
  const { hand } = table.players[player]!;
  const cardIds: number[] = [];
  while (hand.length < STEPUP_HAND_SIZE) {
    if (table.drawPile.length === 0) {
      if (table.aside.length === 0) {
        break;
      }
      [table.drawPile, table.rng] = shuffle(table.aside, table.rng);
      table.aside = [];
      events.push({ type: 'reshuffled', drawCount: table.drawPile.length });
    }
    const card = table.drawPile.pop()!;
    hand.push(card);
    cardIds.push(card.id);
  }
  if (cardIds.length > 0) {
    events.push({ type: 'drewCards', player, count: cardIds.length, reason: 'turn', cardIds });
  }
  return cardIds.length;
}

export function startTurn(table: StepupState, player: PlayerIndex, events: StepupEvent[]): void {
  table.current = player;
  const drawn = fillHand(table, events);
  table.stuck = drawn === 0 && stepupBuilds(table, player).length === 0;
  endEmptyTurn(table, events);
}

export function endEmptyTurn(table: StepupState, events: StepupEvent[]): void {
  const player = table.current;
  if (table.players[player]!.hand.length === 0 && stepupBuilds(table, player).length === 0) {
    endTurn(table, events);
  }
}

export function endTurn(table: StepupState, events: StepupEvent[]): void {
  const player = table.current;
  const active = stepupActiveSeats(table);
  table.players[player]!.turns += 1;
  table.stalled = table.stuck ? table.stalled + 1 : 0;
  events.push({ type: 'turnEnded', player });
  if (table.stalled >= active.length) {
    finish(table, stalemateWinner(table), 'completed', events);
  } else {
    startTurn(table, nextActive(player, active), events);
  }
}

function stalemateWinner(table: StepupState): PlayerIndex {
  const fewest = (seats: readonly PlayerIndex[], count: (seat: PlayerIndex) => number) => {
    const least = Math.min(...seats.map(count));
    return seats.filter((seat) => count(seat) === least);
  };
  const shortest = fewest(stepupActiveSeats(table), (seat) => table.players[seat]!.pile.length);
  return pick(
    table,
    fewest(shortest, (seat) => table.players[seat]!.turns),
  );
}

export function finish(
  table: StepupState,
  winner: PlayerIndex,
  endReason: NonNullable<StepupState['endReason']>,
  events: StepupEvent[],
): void {
  table.status = 'finished';
  table.winner = winner;
  table.endReason = endReason;
  if (endReason === 'completed') {
    const wentOut = table.players[winner]!.pile.length === 0 ? winner : null;
    events.push({ type: 'handEnded', handNumber: table.handNumber, wentOut });
  }
  events.push({ type: 'gameEnded', winner });
}

function pick<T>(table: StepupState, items: readonly T[]): T {
  const [index, rng] = nextInt(table.rng, items.length);
  table.rng = rng;
  return items[index]!;
}

export function stepupPileSize(players: number, race: boolean): number {
  if (race) {
    return STEPUP_RACE_PILE_SIZE;
  }
  return players >= 5 ? STEPUP_BIG_TABLE_PILE_SIZE : STEPUP_PILE_SIZE;
}

export function newStepupGame(
  seed: string,
  { race = false, players = MIN_PLAYERS }: StepupGameOptions = {},
): StepupState {
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > STEPUP_MAX_PLAYERS) {
    throw new Error(
      `a stepup game has ${MIN_PLAYERS} to ${STEPUP_MAX_PLAYERS} players, not ${players}`,
    );
  }
  const [drawPile, rng] = shuffle(createStepupDeck(), seedRng(seed));
  const table: StepupState = {
    rng,
    players: Array.from({ length: players }, () => ({
      hand: [],
      pile: drawPile.splice(-stepupPileSize(players, race)),
      discards: Array.from({ length: STEPUP_DISCARD_PILES }, () => []),
      turns: 0,
    })),
    drawPile,
    building: Array.from({ length: STEPUP_BUILD_PILES }, () => []),
    aside: [],
    current: 0,
    step: 'play',
    stuck: false,
    stalled: 0,
    handNumber: 1,
    handStarter: 0,
    status: 'playing',
    winner: null,
    endReason: null,
    ...(race && { race }),
  };
  const starter = pick(table, stepupActiveSeats(table));
  table.handStarter = starter;
  startTurn(table, starter, []);
  return table;
}
