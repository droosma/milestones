// Applying player actions to the game state. `applyAction` is the only way
// to change a playing hand: the server validates each intent and applies it.
// All functions are pure: they return a new state and never mutate their
// input.

import { type Card, type CardId, faceOf } from './cards.js';
import { type RunEnd } from './hits.js';
import { type Result, err, ok } from './result.js';
import { shuffle } from './rng.js';
import { type GameState, type PlayerIndex, type PlayerState, other } from './state.js';

/** One group of cards laid down at once: a set, or a run with an optional start. */
export type MeldGroup = { cardIds: CardId[]; runStart?: number };

export type Action =
  | { type: 'draw'; source: 'pile' | 'discard' }
  | { type: 'layDown'; groups: MeldGroup[] }
  | { type: 'hit'; cardId: CardId; owner: PlayerIndex; meldIndex: number; end?: RunEnd }
  | { type: 'discard'; cardId: CardId };

export type GameEvent =
  | { type: 'drew'; player: PlayerIndex; source: 'pile' | 'discard'; cardId: CardId }
  | { type: 'reshuffled'; drawCount: number }
  | { type: 'laidDown'; player: PlayerIndex; milestone: number }
  | { type: 'hit'; player: PlayerIndex; owner: PlayerIndex; meldIndex: number; cardId: CardId }
  | { type: 'discarded'; player: PlayerIndex; cardId: CardId }
  | { type: 'blocked'; player: PlayerIndex } // player who loses the next turn
  | { type: 'turnSkipped'; player: PlayerIndex }
  | { type: 'wentOut'; player: PlayerIndex };

export type ActionError =
  | 'game-over'
  | 'hand-over'
  | 'not-your-turn'
  | 'wrong-step'
  | 'card-not-in-hand'
  | 'discard-pile-empty'
  | 'cannot-take-block'
  | 'not-implemented';

/** Applies `action` for `player` to `state`. Returns the new state and the
 *  events that describe what happened, or the first rule the action breaks. */
export function applyAction(
  state: GameState,
  player: PlayerIndex,
  action: Action,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  if (state.step === 'hand-over') {
    return err('hand-over');
  }
  if (player !== state.current) {
    return err('not-your-turn');
  }

  switch (action.type) {
    case 'draw':
      return applyDraw(state, player, action.source);
    case 'discard':
      return applyDiscard(state, player, action.cardId);
    case 'layDown':
    case 'hit':
      // A later task implements these.
      return err('not-implemented');
  }
}

function applyDraw(
  state: GameState,
  player: PlayerIndex,
  source: 'pile' | 'discard',
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  if (state.step !== 'draw') {
    return err('wrong-step');
  }

  let drawn: Card;
  let drawPile: Card[] = state.drawPile;
  let discardPile: Card[] = state.discardPile;
  let rng = state.rng;
  let reshufflesThisHand = state.reshufflesThisHand;
  const events: GameEvent[] = [];

  if (source === 'pile') {
    if (drawPile.length === 0) {
      if (discardPile.length <= 1) {
        // Nothing can be drawn: the hand ends and nobody went out.
        return ok({ state: { ...state, step: 'hand-over' }, events });
      }
      // Keep the top discard; shuffle the rest into a new draw pile.
      const top = discardPile[discardPile.length - 1]!;
      const [shuffled, nextRng] = shuffle(discardPile.slice(0, -1), rng);
      drawPile = shuffled;
      discardPile = [top];
      rng = nextRng;
      reshufflesThisHand += 1;
      events.push({ type: 'reshuffled', drawCount: shuffled.length });
    }
    drawn = drawPile[drawPile.length - 1]!;
    drawPile = drawPile.slice(0, -1);
  } else {
    const top = state.discardPile[state.discardPile.length - 1];
    if (top === undefined) {
      return err('discard-pile-empty');
    }
    if (faceOf(top, state.side).kind === 'block') {
      return err('cannot-take-block');
    }
    drawn = top;
    discardPile = state.discardPile.slice(0, -1);
  }

  const hand = state.players[player]!.hand;
  return ok({
    state: {
      ...state,
      players: withHand(state, player, [...hand, drawn]),
      drawPile,
      discardPile,
      rng,
      reshufflesThisHand,
      step: 'play',
      drawnCardId: drawn.id,
    },
    events: [...events, { type: 'drew', player, source, cardId: drawn.id }],
  });
}

function applyDiscard(
  state: GameState,
  player: PlayerIndex,
  cardId: CardId,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  if (state.step !== 'play') {
    return err('wrong-step');
  }

  const hand = state.players[player]!.hand;
  const index = hand.findIndex((card) => card.id === cardId);
  if (index === -1) {
    return err('card-not-in-hand');
  }

  const card = hand[index]!;
  const rest = hand.filter((_, i) => i !== index);
  const wentOut = rest.length === 0;
  // A Block that is not the last card makes the opponent lose their next
  // turn: with two players the same player takes another turn straight away.
  const blocked = !wentOut && faceOf(card, state.side).kind === 'block';

  return ok({
    state: {
      ...state,
      players: withHand(state, player, rest),
      discardPile: [...state.discardPile, card],
      step: wentOut ? 'hand-over' : 'draw',
      current: wentOut || blocked ? state.current : other(player),
      drawnCardId: wentOut ? state.drawnCardId : null,
      wentOut: wentOut ? player : state.wentOut,
    },
    events: wentOut
      ? [
          { type: 'discarded', player, cardId: card.id },
          { type: 'wentOut', player },
        ]
      : blocked
        ? [
            { type: 'discarded', player, cardId: card.id },
            { type: 'blocked', player: other(player) },
            { type: 'turnSkipped', player: other(player) },
          ]
        : [{ type: 'discarded', player, cardId: card.id }],
  });
}

/** Returns the players array with `player`'s hand replaced by a copy of `hand`. */
function withHand(state: GameState, player: PlayerIndex, hand: Card[]): [PlayerState, PlayerState] {
  return player === 0
    ? [{ ...state.players[0]!, hand }, state.players[1]!]
    : [state.players[0]!, { ...state.players[1]!, hand }];
}
