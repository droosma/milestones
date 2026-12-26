import { type CardId, type Color } from '../cards.js';
import { type Result, err, ok } from '../result.js';
import { type PlayerIndex, nextActive } from '../state.js';
import { type PileCard, pilePoints } from './cards.js';
import { mayPlay } from './rules.js';
import {
  PILE_CAUGHT_CARDS,
  PILE_TARGET_POINTS,
  type PileEvent,
  type PileHeld,
  type PileState,
  pileActiveSeats,
} from './state.js';
import {
  copyPile,
  dealPile,
  drawCards,
  endTurn,
  facePenalty,
  noteHolds,
  noteLack,
  seatAfter,
  takePenalty,
} from './table.js';

export type PileAction =
  | { type: 'play'; cardId: CardId; color?: Color; call?: boolean }
  | { type: 'draw' }
  | { type: 'keep' }
  | { type: 'take' }
  | { type: 'call' }
  | { type: 'catch' }
  | { type: 'resign' }
  | { type: 'leave' };

export type PileActionError =
  | 'game-over'
  | 'player-out'
  | 'not-your-turn'
  | 'wrong-step'
  | 'penalty-pending'
  | 'no-penalty'
  | 'card-not-in-hand'
  | 'card-does-not-fit'
  | 'wild-four-not-allowed'
  | 'color-missing'
  | 'color-not-allowed'
  | 'nothing-to-call'
  | 'nobody-to-catch';

type Applied = { state: PileState; events: PileEvent[] };

export function applyPileAction(
  state: PileState,
  player: PlayerIndex,
  action: PileAction,
): Result<Applied, PileActionError> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  if (!pileActiveSeats(state).includes(player)) {
    return err('player-out');
  }
  if (action.type === 'resign' || action.type === 'leave') {
    return ok(removePilePlayer(state, player, 'resign'));
  }

  const table = copyPile(state);
  const events: PileEvent[] = [];
  if (action.type === 'call') {
    if (table.exposed !== player) {
      return err('nothing-to-call');
    }
    table.exposed = null;
    events.push({ type: 'called', player });
    return ok({ state: table, events });
  }
  if (action.type === 'catch') {
    const { exposed } = table;
    if (exposed === null || exposed === player) {
      return err('nobody-to-catch');
    }
    table.exposed = null;
    events.push({ type: 'caught', player: exposed, by: player });
    drawCards(table, exposed, PILE_CAUGHT_CARDS, 'caught', events);
    return ok({ state: table, events });
  }

  if (player !== table.current) {
    return err('not-your-turn');
  }
  switch (action.type) {
    case 'play':
      return play(table, action);
    case 'draw':
      if (table.penalty !== null) {
        return err('penalty-pending');
      }
      if (table.step !== 'play') {
        return err('wrong-step');
      }
      table.exposed = null;
      draw(table, events);
      return ok({ state: table, events });
    case 'keep':
      if (table.step !== 'drawn') {
        return err('wrong-step');
      }
      table.exposed = null;
      events.push({ type: 'kept', player });
      endTurn(table, events);
      return ok({ state: table, events });
    case 'take':
      if (table.penalty === null) {
        return err('no-penalty');
      }
      table.exposed = null;
      takePenalty(table, events);
      return ok({ state: table, events });
  }
}

export function applyPileForfeit(state: PileState): Result<Applied, 'game-over'> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  return ok(removePilePlayer(state, state.current, 'timeout-forfeit'));
}

function play(
  table: PileState,
  { cardId, color, call }: Extract<PileAction, { type: 'play' }>,
): Result<Applied, PileActionError> {
  const player = table.current;
  const { hand } = table.players[player]!;
  const index = hand.findIndex((card) => card.id === cardId);
  if (index === -1) {
    return err('card-not-in-hand');
  }
  const card = hand[index]!;
  const fit = mayPlay(table, hand, card);
  if (fit !== 'ok') {
    return err(fit);
  }
  if (card.face.color !== null && color !== undefined) {
    return err('color-not-allowed');
  }
  const inPlay = card.face.color ?? color;
  if (inPlay === undefined) {
    return err('color-missing');
  }

  if (card.face.kind === 'wildFour' && table.penalty === null) {
    noteLack(table, player, table.color);
  } else if (card.face.color !== null) {
    noteHolds(table, player, card.face.color);
  }
  hand.splice(index, 1);
  table.discardPile.push(card);
  table.color = inPlay;
  table.exposed = null;
  table.emptyDraws = 0;
  const events: PileEvent[] = [{ type: 'played', player, cardId, face: card.face, color: inPlay }];
  if (hand.length === 1) {
    if (call === true) {
      events.push({ type: 'called', player });
    } else {
      table.exposed = player;
    }
  }

  const { kind } = card.face;
  if (kind === 'plusTwo' || kind === 'wildFour') {
    const count = (table.penalty?.count ?? 0) + (kind === 'plusTwo' ? 2 : 4);
    table.penalty = { count, kind };
  }
  if (hand.length === 0) {
    goOut(table, events);
    return ok({ state: table, events });
  }

  const two = pileActiveSeats(table).length === 2;
  if (kind === 'turn' && !two) {
    table.direction = table.direction === 1 ? -1 : 1;
    events.push({ type: 'directionTurned', direction: table.direction });
  }
  endTurn(table, events, kind === 'block' || (kind === 'turn' && two));
  if (table.penalty !== null) {
    facePenalty(table, events);
  }
  return ok({ state: table, events });
}

function draw(table: PileState, events: PileEvent[]): void {
  const player = table.current;
  noteLack(table, player, table.color);
  const [card] = drawCards(table, player, 1, 'turn', events);
  if (card === undefined) {
    table.emptyDraws += 1;
    endTurn(table, events);
    if (table.emptyDraws >= pileActiveSeats(table).length) {
      events.push({ type: 'handEnded', handNumber: table.handNumber, wentOut: null, scored: 0 });
      nextHand(table, events);
    }
    return;
  }
  table.emptyDraws = 0;
  table.step = 'drawn';
  table.drawnCardId = card.id;
  if (mayPlay(table, table.players[player]!.hand, card) !== 'ok') {
    endTurn(table, events);
  }
}

function goOut(table: PileState, events: PileEvent[]): void {
  const player = table.current;
  if (table.penalty !== null) {
    drawCards(table, seatAfter(table, player), table.penalty.count, 'last-card', events);
    table.penalty = null;
  }
  table.step = 'play';
  table.drawnCardId = null;
  events.push({ type: 'wentOut', player }, { type: 'turnEnded', player });
  const scored = table.race
    ? 0
    : pileActiveSeats(table)
        .flatMap((seat) => table.players[seat]!.hand)
        .reduce((sum, card) => sum + pilePoints(card.face), 0);
  table.players[player] = {
    ...table.players[player]!,
    points: table.players[player]!.points + scored,
  };
  events.push({
    type: 'handEnded',
    handNumber: table.handNumber,
    wentOut: player,
    scored,
    ...(!table.race && { held: table.players.map((seat) => pileHeld(seat.hand)) }),
  });
  if (table.race || table.players[player]!.points >= PILE_TARGET_POINTS) {
    finish(table, player, 'completed', events);
  } else {
    nextHand(table, events);
  }
}

function nextHand(table: PileState, events: PileEvent[]): void {
  const starter = nextActive(table.handStarter, pileActiveSeats(table));
  table.handNumber += 1;
  events.push({ type: 'handStarted', handNumber: table.handNumber, starter });
  dealPile(table, starter, events);
}

function finish(
  table: PileState,
  winner: PlayerIndex,
  endReason: NonNullable<PileState['endReason']>,
  events: PileEvent[],
): void {
  table.status = 'finished';
  table.winner = winner;
  table.endReason = endReason;
  table.penalty = null;
  table.exposed = null;
  events.push({ type: 'gameEnded', winner });
}

function removePilePlayer(
  state: PileState,
  leaver: PlayerIndex,
  endReason: 'resign' | 'timeout-forfeit',
): Applied {
  const table = copyPile(state);
  const events: PileEvent[] = [];
  const rest = pileActiveSeats(state).filter((seat) => seat !== leaver);
  if (state.players.length === 2) {
    finish(table, rest[0]!, endReason, events);
    return { state: table, events };
  }

  table.drawPile = [...table.players[leaver]!.hand, ...table.drawPile];
  table.players[leaver]!.hand = [];
  table.active = rest;
  if (table.exposed === leaver) {
    table.exposed = null;
  }
  events.push({ type: 'left', player: leaver });
  if (rest.length === 1) {
    finish(table, rest[0]!, endReason, events);
  } else if (table.current === leaver) {
    table.penalty = null;
    endTurn(table, events);
  }
  return { state: table, events };
}

function pileHeld(cards: readonly PileCard[]): PileHeld {
  const held = { numbers: 0, twenties: 0, fifties: 0 };
  for (const { face } of cards) {
    if (face.kind === 'number') held.numbers += face.value;
    else if (face.color === null) held.fifties += 1;
    else held.twenties += 1;
  }
  return held;
}
