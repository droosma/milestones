// The one seam between a room and the engines: the mode of the room chooses the
// engine of the milestone modes or that of Pile-up.

import {
  type ActionError,
  type BotLevel,
  type CardId,
  type GameEvent,
  type GameState,
  type ModeId,
  type PileActionError,
  type PileEvent,
  type PileGameOptions,
  type PileState,
  type PileView,
  type PlayerIndex,
  type PlayerView,
  type ProfileId,
  type Result,
  applyAction,
  applyPileAction,
  applyPileForfeit,
  applyTimeoutForfeit,
  chooseAction,
  choosePileAction,
  err,
  newGame,
  newPileGame,
  notePickups,
  ok,
  pileViewFor,
  recall,
  viewFor,
} from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import { BOT_DELAY_MS } from './clock.js';
import type { StoredGame } from './storage.js';

export type AnyState = GameState | PileState;
export type AnyEvent = GameEvent | PileEvent;
export type MoveError = ActionError | PileActionError;

/** How long the bot waits while a player of Pile-up can be caught, so
 *  that people can call or catch first. */
export const EXPOSED_BOT_DELAY_MS = 2500;

/** How the bot chooses; a test replaces it to make it fail. */
export const bot = { choose: chooseAction, choosePile: choosePileAction };

type Moved = Result<{ state: AnyState; events: AnyEvent[] }, MoveError>;

type Engine = {
  deal(seed: string, starter: PlayerIndex, options: PileGameOptions): AnyState;
  apply(state: AnyState, seat: PlayerIndex, intent: Intent): Moved;
  view(state: AnyState, seat: PlayerIndex): PlayerView | PileView;
  /** Ends the game of the player on turn, who did not respond. */
  forfeit(state: AnyState): Moved;
  /** What the bot in `seat` chooses. */
  botMove(game: StoredGame, level: BotLevel, seat: PlayerIndex): Intent;
  /** Moves of which one is always allowed. */
  plainMoves(state: AnyState, seat: PlayerIndex): Intent[];
  endsTurn(events: readonly AnyEvent[]): boolean;
  botDelay(state: AnyState): number;
  /** The cards that `seat` took from the discard pile and still holds. */
  notePickups(picked: CardId[], events: readonly AnyEvent[], seat: PlayerIndex): CardId[];
};

const milestones = (mode: ProfileId): Engine => ({
  deal: (seed, starter, { race, players }) =>
    newGame(mode, seed, starter, { race, ...(players && { players }) }),
  apply(state, seat, intent) {
    switch (intent.type) {
      case 'play':
      case 'keep':
      case 'take':
      case 'call':
      case 'catch':
        return err('wrong-step');
      case 'draw':
        return intent.source === undefined
          ? err('wrong-step')
          : applyAction(state as GameState, seat, { type: 'draw', source: intent.source });
      default:
        return applyAction(state as GameState, seat, intent);
    }
  },
  view: (state, seat) => viewFor(state as GameState, seat),
  forfeit: (state) => applyTimeoutForfeit(state as GameState),
  botMove(game, level, seat) {
    const view = viewFor(game.state as GameState, seat);
    return bot.choose(view, level, recall(view, game.seed, game.picked ?? []));
  },
  /** Draw from the pile, or discard a card, which for a Block in a group also
   *  needs who loses a turn. */
  plainMoves(state, seat) {
    const { step, players } = state as GameState;
    if (step === 'draw') {
      return [{ type: 'draw', source: 'pile' }];
    }
    const cardId = players[seat]!.hand[0]!.id;
    const discard = { type: 'discard' as const, cardId };
    const targets = players.flatMap((_, other) => (other === seat ? [] : [other as PlayerIndex]));
    return [discard, ...targets.map((target) => ({ ...discard, target }))];
  },
  // A discard ends a turn (also a Block, which gives the same player the next
  // one), and so does the deal of a new hand.
  endsTurn: (events) =>
    events.some((event) => event.type === 'discarded' || event.type === 'handStarted'),
  botDelay: () => BOT_DELAY_MS,
  notePickups: (picked, events, seat) => notePickups(picked, events as GameEvent[], seat),
});

const pileUp: Engine = {
  deal: (seed, starter, options) => newPileGame(seed, starter, options),
  apply(state, seat, intent) {
    switch (intent.type) {
      case 'layDown':
      case 'takeBack':
      case 'changeLayDown':
      case 'hit':
      case 'discard':
        return err('wrong-step');
      case 'draw':
        return intent.source === undefined
          ? applyPileAction(state as PileState, seat, { type: 'draw' })
          : err('wrong-step');
      case 'play': {
        const { type, cardId, color, call } = intent;
        return applyPileAction(state as PileState, seat, {
          type,
          cardId,
          ...(color && { color }),
          ...(call !== undefined && { call }),
        });
      }
      default:
        return applyPileAction(state as PileState, seat, intent);
    }
  },
  view: (state, seat) => pileViewFor(state as PileState, seat),
  forfeit: (state) => applyPileForfeit(state as PileState),
  botMove(game, level, seat) {
    const action = bot.choosePile(pileViewFor(game.state as PileState, seat), level);
    if (action === null || action.type === 'leave') {
      throw new Error('the bot has no move');
    }
    return action;
  },
  plainMoves(state) {
    const { penalty, step } = state as PileState;
    if (penalty !== null) {
      return [{ type: 'take' }];
    }
    return [{ type: step === 'drawn' ? 'keep' : 'draw' }];
  },
  endsTurn: (events) =>
    events.some((event) => event.type === 'turnEnded' || event.type === 'handStarted'),
  botDelay: (state) =>
    (state as PileState).exposed === null ? BOT_DELAY_MS : EXPOSED_BOT_DELAY_MS,
  notePickups: (picked) => picked,
};

export const engineOf = (mode: ModeId): Engine => (mode === 'pileup' ? pileUp : milestones(mode));

/** The seats that still play, in the order of play. */
export const activeSeats = ({ active, players }: AnyState): readonly PlayerIndex[] =>
  active ?? players.map((_, seat) => seat as PlayerIndex);

/** Applies `intent` for `seat`. Returns the game to store and the events of the
 *  move, or the first rule the move breaks. */
export function applyIntent(
  mode: ModeId,
  game: StoredGame,
  seat: PlayerIndex,
  intent: Intent,
): Result<{ game: StoredGame; events: AnyEvent[] }, MoveError> {
  const applied = engineOf(mode).apply(game.state, seat, intent);
  if (!applied.ok) {
    return applied;
  }
  const { state, events } = applied.value;
  return ok({ game: { ...game, state }, events });
}
