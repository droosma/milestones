import { type CardId } from '../cards.js';
import { shuffle } from '../rng.js';
import { type Result, err, ok } from '../result.js';
import { type PlayerIndex, nextActive } from '../state.js';
import { STEPUP_TOP_NUMBER, type StepupCard } from './cards.js';
import { type StepupBuild, fitsOn } from './rules.js';
import {
  STEPUP_BUILD_PILES,
  STEPUP_DISCARD_PILES,
  type StepupEvent,
  type StepupPlayer,
  type StepupSource,
  type StepupState,
  stepupActiveSeats,
} from './state.js';
import { copyStepup, endEmptyTurn, endTurn, fillHand, finish, startTurn } from './table.js';

export type StepupAction =
  | { type: 'build'; from: StepupSource; onto: number }
  | { type: 'endTurn'; cardId: CardId; pile: number }
  | { type: 'endTurnEmpty' }
  | { type: 'resign' }
  | { type: 'leave' };

export type StepupActionError =
  | 'game-over'
  | 'player-out'
  | 'not-your-turn'
  | 'no-such-pile'
  | 'pile-empty'
  | 'card-not-in-hand'
  | 'card-does-not-fit'
  | 'hand-not-empty';

type Applied = { state: StepupState; events: StepupEvent[] };

export function applyStepupAction(
  state: StepupState,
  player: PlayerIndex,
  action: StepupAction,
): Result<Applied, StepupActionError> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  if (!stepupActiveSeats(state).includes(player)) {
    return err('player-out');
  }
  if (action.type === 'resign' || action.type === 'leave') {
    return ok(removeStepupPlayer(state, player, 'resign'));
  }
  if (player !== state.current) {
    return err('not-your-turn');
  }

  const table = copyStepup(state);
  const events: StepupEvent[] = [];
  const seat = table.players[player]!;
  switch (action.type) {
    case 'build':
      return build(table, action);
    case 'endTurn': {
      if (!isPile(action.pile, STEPUP_DISCARD_PILES)) {
        return err('no-such-pile');
      }
      const index = seat.hand.findIndex((card) => card.id === action.cardId);
      if (index === -1) {
        return err('card-not-in-hand');
      }
      const [card] = seat.hand.splice(index, 1) as [StepupCard];
      seat.discards[action.pile]!.push(card);
      events.push({ type: 'discarded', player, cardId: card.id, pile: action.pile, card });
      endTurn(table, events);
      return ok({ state: table, events });
    }
    case 'endTurnEmpty':
      if (seat.hand.length > 0) {
        return err('hand-not-empty');
      }
      endTurn(table, events);
      return ok({ state: table, events });
  }
}

export function applyStepupForfeit(state: StepupState): Result<Applied, 'game-over'> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  return ok(removeStepupPlayer(state, state.current, 'timeout-forfeit'));
}

function isPile(pile: number, piles: number): boolean {
  return Number.isInteger(pile) && pile >= 0 && pile < piles;
}

function sourceCards(seat: StepupPlayer, from: StepupSource): StepupCard[] {
  if (from.kind === 'hand') {
    return seat.hand;
  }
  return from.kind === 'own' ? seat.pile : seat.discards[from.pile]!;
}

function build(
  table: StepupState,
  { from, onto }: StepupBuild,
): Result<Applied, StepupActionError> {
  const player = table.current;
  const seat = table.players[player]!;
  if (
    !isPile(onto, STEPUP_BUILD_PILES) ||
    (from.kind === 'discard' && !isPile(from.pile, STEPUP_DISCARD_PILES))
  ) {
    return err('no-such-pile');
  }
  const cards = sourceCards(seat, from);
  const index =
    from.kind === 'hand' ? cards.findIndex((card) => card.id === from.cardId) : cards.length - 1;
  const card = cards[index];
  if (!card) {
    return err(from.kind === 'hand' ? 'card-not-in-hand' : 'pile-empty');
  }
  const building = table.building[onto]!;
  if (!fitsOn(card, building)) {
    return err('card-does-not-fit');
  }

  cards.splice(index, 1);
  building.push(card);
  const events: StepupEvent[] = [
    {
      type: 'built',
      player,
      from: from.kind,
      ...(from.kind === 'discard' && { pile: from.pile }),
      onto,
      card,
      number: building.length,
    },
  ];
  if (building.length === STEPUP_TOP_NUMBER) {
    table.aside.push(...building);
    table.building[onto] = [];
    events.push({ type: 'setAside', onto });
  }
  if (seat.pile.length === 0) {
    seat.turns += 1;
    events.push({ type: 'turnEnded', player });
    finish(table, player, 'completed', events);
    return ok({ state: table, events });
  }
  if (from.kind === 'own') {
    events.push({ type: 'pileTurned', player, card: seat.pile.at(-1)! });
  }
  if (seat.hand.length === 0) {
    fillHand(table, events);
    endEmptyTurn(table, events);
  }
  return ok({ state: table, events });
}

function removeStepupPlayer(
  state: StepupState,
  leaver: PlayerIndex,
  endReason: 'resign' | 'timeout-forfeit',
): Applied {
  const table = copyStepup(state);
  const events: StepupEvent[] = [];
  const rest = stepupActiveSeats(state).filter((seat) => seat !== leaver);
  if (state.players.length === 2) {
    finish(table, rest[0]!, endReason, events);
    return { state: table, events };
  }

  const player = table.players[leaver]!;
  let returned: StepupCard[];
  [returned, table.rng] = shuffle(
    [...player.hand, ...player.pile, ...player.discards.flat()],
    table.rng,
  );
  table.drawPile = [...returned, ...table.drawPile];
  player.hand = [];
  player.pile = [];
  player.discards = player.discards.map(() => []);
  table.active = rest;
  table.stalled = 0;
  events.push({ type: 'left', player: leaver });
  if (rest.length === 1) {
    finish(table, rest[0]!, endReason, events);
  } else if (table.current === leaver) {
    events.push({ type: 'turnEnded', player: leaver });
    startTurn(table, nextActive(leaver, rest), events);
  } else if (table.players[table.current]!.hand.length === 0) {
    fillHand(table, events);
    table.stuck = false;
  }
  return { state: table, events };
}
