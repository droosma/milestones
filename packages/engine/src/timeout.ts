// Turn timeouts (DESIGN.md section 6). When a live turn is over, nothing
// happens by itself: the other player may end the game with
// `applyTimeoutForfeit`. `applyTimeout`, the older rule that played the turn
// for the player, only replays the logs of games saved before. All functions
// are pure: they return a new state and never mutate their input.

import { type ActionError, type GameEvent, applyAction } from './actions.js';
import { type CardId } from './cards.js';
import { type Result, err, ok } from './result.js';
import { type GameState, type PlayerIndex, type PlayerState, other } from './state.js';

/** Timeouts in a row that forfeited a game under the older rule. */
export const TIMEOUTS_TO_FORFEIT = 3;

/** Why `applyTimeout` failed: `game-over` when there is no turn to time out;
 *  `move-failed` when a rule rejected the forced draw or discard, keeping the
 *  rule that rejected it, so the server never mistakes a turn it cannot
 *  advance for a finished game. */
export type TimeoutError = 'game-over' | { type: 'move-failed'; cause: ActionError };

/** Ends a running game because the current player did not respond in time:
 *  the other player wins with end reason `timeout-forfeit`. No card moves. The
 *  caller decides when the time is over and who may ask. */
export function applyTimeoutForfeit(
  state: GameState,
): Result<{ state: GameState; events: GameEvent[] }, 'game-over'> {
  if (state.status === 'finished') {
    return err('game-over');
  }

  const winner = other(state.current);
  return ok({
    state: {
      ...state,
      status: 'finished',
      winner,
      endReason: 'timeout-forfeit',
      step: 'hand-over',
    },
    events: [{ type: 'gameEnded', winner }],
  });
}

/** Only for replaying old logs. The current player ran out of time: they draw from the pile and discard
 *  the card they drew, reusing `applyAction` so every rule (Block, Flip,
 *  going out) applies. When a rule rejects the preferred card, the timeout
 *  falls back to another legal card in hand and still counts. Their streak of
 *  timeouts in a row grows by one; when it reaches `TIMEOUTS_TO_FORFEIT`, the
 *  game ends and the other player wins with end reason `timeout-forfeit`.
 *  Returns the new state and the events, or `game-over` when there is no turn
 *  to time out, or `move-failed` with the cause when no forced move can be
 *  applied. */
export function applyTimeout(
  state: GameState,
): Result<{ state: GameState; events: GameEvent[] }, TimeoutError> {
  if (state.status === 'finished' || state.step === 'hand-over') {
    return err('game-over');
  }

  const player = state.current;

  if (state.step === 'draw') {
    // Draw from the pile, then discard that same card. When the draw ends the
    // hand (nothing left to draw), there is nothing to discard.
    const drawn = applyAction(state, player, { type: 'draw', source: 'pile' });
    if (!drawn.ok) {
      return err({ type: 'move-failed', cause: drawn.error });
    }
    let next = drawn.value.state;
    let events = drawn.value.events;
    if (next.status === 'playing' && next.step === 'play') {
      const discarded = discardForTimeout(next, player, next.drawnCardId);
      if (!discarded.ok) {
        return err({ type: 'move-failed', cause: discarded.error });
      }
      next = discarded.value.state;
      events = [...events, ...discarded.value.events];
    }
    return countTimeout(next, player, state, events);
  }

  // Step 'play': discard the drawn card when it is still in hand, otherwise
  // the last card in hand.
  const hand = state.players[player]!.hand;
  if (hand.length === 0) {
    // No card to discard; only the timeout itself counts.
    return countTimeout(state, player, state, []);
  }
  const discarded = discardForTimeout(state, player, state.drawnCardId);
  if (!discarded.ok) {
    return err({ type: 'move-failed', cause: discarded.error });
  }
  return countTimeout(discarded.value.state, player, state, discarded.value.events);
}

/** Discards `preferred` when the player holds it and the last card in hand
 *  otherwise; when a rule rejects a card, the next card in hand is tried, so
 *  the timeout still passes the turn. Returns the last rejection when no card
 *  in hand can be discarded. */
function discardForTimeout(
  state: GameState,
  player: PlayerIndex,
  preferred: CardId | null,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  const hand = state.players[player]!.hand;
  if (hand.length === 0) {
    return err('card-not-in-hand');
  }
  const preferredId =
    preferred !== null && hand.some((card) => card.id === preferred)
      ? preferred
      : hand[hand.length - 1]!.id;
  const candidates = [
    preferredId,
    ...hand.filter((card) => card.id !== preferredId).map((card) => card.id),
  ];
  let cause: ActionError = 'card-not-in-hand';
  for (const cardId of candidates) {
    const result = applyAction(state, player, { type: 'discard', cardId });
    if (result.ok) {
      return result;
    }
    cause = result.error;
  }
  return err(cause);
}

/** Adds the timeout to `player`'s streak and forfeits the game when the
 *  streak reaches `TIMEOUTS_TO_FORFEIT`. `before` is the state the timeout
 *  started from, whose streak counts toward the next one. */
function countTimeout(
  next: GameState,
  player: PlayerIndex,
  before: GameState,
  events: GameEvent[],
): Result<{ state: GameState; events: GameEvent[] }, 'game-over'> {
  if (next.status !== 'playing') {
    // The draw ended the hand and the game ended with it: no streak to count.
    return ok({ state: next, events });
  }

  const count = before.players[player]!.timeoutsInARow + 1;
  const players = withTimeoutCount(next.players, player, count);
  const timedOut: GameEvent[] = [...events, { type: 'timedOut', player, count }];

  if (count < TIMEOUTS_TO_FORFEIT) {
    return ok({ state: { ...next, players }, events: timedOut });
  }

  const winner = other(player);
  return ok({
    state: {
      ...next,
      players,
      status: 'finished',
      winner,
      endReason: 'timeout-forfeit',
      step: 'hand-over',
    },
    events: [...timedOut, { type: 'gameEnded', winner }],
  });
}

/** Returns the players array with `player`'s timeout streak set to `count`. */
function withTimeoutCount(
  players: [PlayerState, PlayerState],
  player: PlayerIndex,
  count: number,
): [PlayerState, PlayerState] {
  const updated = { ...players[player]!, timeoutsInARow: count };
  return player === 0 ? [updated, players[1]!] : [players[0]!, updated];
}
