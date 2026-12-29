// What the server asks of the engine of a game.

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
  type Result,
  chooseAction,
  choosePileAction,
  err,
} from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import type { StoredGame } from '../storage.js';

export type AnyState = GameState | PileState;
export type AnyEvent = GameEvent | PileEvent;
export type MoveError = ActionError | PileActionError;
export type Moved = Result<{ state: AnyState; events: AnyEvent[] }, MoveError>;

/** How the bot chooses; a test replaces it to make it fail. */
export const bot = { choose: chooseAction, choosePile: choosePileAction };

export type Engine = {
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

/** A field of a new game that only some games take. */
export const GAME_OPTIONS = ['passOn'] as const;

export type GameOption = (typeof GAME_OPTIONS)[number];

/** One game, as the server knows it. */
export type ServerGame = {
  engine(mode: ModeId): Engine;
  /** Whether `state` is a state of this game. */
  owns(state: AnyState): boolean;
  /** The place of each seat of a finished game; equal seats share one. */
  places(state: AnyState): number[];
  options: readonly GameOption[];
  /** Whether its games count in the averages of milestones, points and hits. */
  countsMilestones: boolean;
};

type Rules<T extends Intent['type']> = Omit<Engine, 'apply'> & {
  intents: readonly T[];
  /** Whether a draw of this game names the pile it takes from. */
  drawsFrom: boolean;
  apply(state: AnyState, seat: PlayerIndex, intent: Extract<Intent, { type: T }>): Moved;
};

/** The engine of `rules`, which refuses the intents of other games. */
export function defineEngine<T extends Intent['type']>({
  intents,
  drawsFrom,
  apply,
  ...rules
}: Rules<T>): Engine {
  const own = (intent: Intent): intent is Extract<Intent, { type: T }> =>
    (intents as readonly string[]).includes(intent.type) &&
    (intent.type !== 'draw' || (intent.source !== undefined) === drawsFrom);
  return {
    ...rules,
    apply: (state, seat, intent) => (own(intent) ? apply(state, seat, intent) : err('wrong-step')),
  };
}
