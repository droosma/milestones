import { type Color } from '../cards.js';
import { seedRng, shuffle } from '../rng.js';
import { MIN_PLAYERS, type PlayerIndex, nextActive } from '../state.js';
import { type PileCard, createPileDeck } from './cards.js';
import { addsToPenalty } from './rules.js';
import {
  PILE_HAND_SIZE,
  PILE_MAX_PLAYERS,
  type PileDrawReason,
  type PileEvent,
  type PileGameOptions,
  type PileState,
  pileActiveSeats,
} from './state.js';

export function copyPile(state: PileState): PileState {
  return {
    ...state,
    players: state.players.map((player) => ({ ...player, hand: [...player.hand] })),
    drawPile: [...state.drawPile],
    discardPile: [...state.discardPile],
  };
}

export function seatAfter(state: PileState, seat: PlayerIndex): PlayerIndex {
  const active = pileActiveSeats(state);
  if (state.direction === 1) {
    return nextActive(seat, active);
  }
  return active.findLast((other) => other < seat) ?? active[active.length - 1]!;
}

export function drawCards(
  table: PileState,
  player: PlayerIndex,
  count: number,
  reason: PileDrawReason,
  events: PileEvent[],
): PileCard[] {
  const drawn: PileCard[] = [];
  while (drawn.length < count) {
    if (table.drawPile.length === 0) {
      if (table.discardPile.length <= 1) {
        break;
      }
      const top = table.discardPile.pop()!;
      [table.drawPile, table.rng] = shuffle(table.discardPile, table.rng);
      table.discardPile = [top];
      events.push({ type: 'reshuffled', drawCount: table.drawPile.length });
    }
    drawn.push(table.drawPile.pop()!);
  }
  table.players[player]!.hand.push(...drawn);
  if (reason !== 'turn' && drawn.length > 0) {
    delete table.players[player]!.lacks;
  }
  events.push({
    type: 'drewCards',
    player,
    count: drawn.length,
    reason,
    cardIds: drawn.map((card) => card.id),
  });
  return drawn;
}

export function noteLack(table: PileState, player: PlayerIndex, color: Color | null): void {
  const seat = table.players[player]!;
  if (color !== null && !seat.lacks?.includes(color)) {
    seat.lacks = [...(seat.lacks ?? []), color];
  }
}

export function noteHolds(table: PileState, player: PlayerIndex, color: Color): void {
  const seat = table.players[player]!;
  const lacks = seat.lacks?.filter((lacked) => lacked !== color) ?? [];
  if (lacks.length === 0) {
    delete seat.lacks;
  } else {
    seat.lacks = lacks;
  }
}

export function endTurn(table: PileState, events: PileEvent[], skip = false): void {
  events.push({ type: 'turnEnded', player: table.current });
  let next = seatAfter(table, table.current);
  if (skip) {
    events.push({ type: 'turnSkipped', player: next });
    next = seatAfter(table, next);
  }
  table.current = next;
  table.step = 'play';
  table.drawnCardId = null;
}

export function takePenalty(table: PileState, events: PileEvent[]): void {
  drawCards(table, table.current, table.penalty!.count, 'penalty', events);
  table.penalty = null;
  endTurn(table, events);
}

export function facePenalty(table: PileState, events: PileEvent[]): void {
  const { hand } = table.players[table.current]!;
  if (!table.passOn || !hand.some((card) => addsToPenalty(table, card))) {
    takePenalty(table, events);
  }
}

export function dealPile(table: PileState, starter: PlayerIndex, events: PileEvent[]): void {
  [table.drawPile, table.rng] = shuffle(createPileDeck(), table.rng);
  table.discardPile = [];
  table.direction = 1;
  table.current = starter;
  table.handStarter = starter;
  table.step = 'play';
  table.drawnCardId = null;
  table.penalty = null;
  table.exposed = null;
  table.emptyDraws = 0;
  for (const player of table.players) {
    player.hand = [];
    delete player.lacks;
  }
  const active = pileActiveSeats(table);
  const first = active.indexOf(starter);
  for (let dealt = 0; dealt < PILE_HAND_SIZE * active.length; dealt++) {
    table.players[active[(first + dealt) % active.length]!]!.hand.push(table.drawPile.pop()!);
  }

  let opening = table.drawPile.pop()!;
  while (opening.face.kind === 'wildFour') {
    [table.drawPile, table.rng] = shuffle([...table.drawPile, opening], table.rng);
    opening = table.drawPile.pop()!;
  }
  table.discardPile = [opening];
  table.color = opening.face.color;
  openWith(table, opening, events);
}

function openWith(table: PileState, opening: PileCard, events: PileEvent[]): void {
  const two = pileActiveSeats(table).length === 2;
  const { kind } = opening.face;
  if (kind === 'block' || (kind === 'turn' && two)) {
    events.push({ type: 'turnSkipped', player: table.current });
    table.current = seatAfter(table, table.current);
  } else if (kind === 'turn') {
    table.direction = -1;
    events.push({ type: 'directionTurned', direction: table.direction });
    table.current = seatAfter(table, table.current);
  } else if (kind === 'plusTwo') {
    table.penalty = { count: 2, kind };
    facePenalty(table, events);
  }
}

export function newPileGame(
  seed: string,
  starter: PlayerIndex,
  { race = false, players = MIN_PLAYERS, passOn = true }: PileGameOptions = {},
): PileState {
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > PILE_MAX_PLAYERS) {
    throw new Error(
      `a pileup game has ${MIN_PLAYERS} to ${PILE_MAX_PLAYERS} players, not ${players}`,
    );
  }
  const table: PileState = {
    rng: seedRng(seed),
    players: Array.from({ length: players }, () => ({ hand: [], points: 0 })),
    drawPile: [],
    discardPile: [],
    color: null,
    direction: 1,
    current: starter,
    step: 'play',
    drawnCardId: null,
    penalty: null,
    exposed: null,
    emptyDraws: 0,
    passOn,
    handNumber: 1,
    handStarter: starter,
    status: 'playing',
    winner: null,
    endReason: null,
    ...(race && { race }),
  };
  dealPile(table, starter, []);
  return table;
}
