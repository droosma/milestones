// The entries of a room's event log, enough to replay a game.

import type { PlayerIndex } from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import type { AnyEvent } from './play.js';

export type LogEntry =
  // `players` is there for three and more.
  | { type: 'deal'; starter: PlayerIndex; race?: true; players?: number; passOn?: false }
  // `passedTurn`: `seat` left a group on their turn, which passed it on.
  | { type: 'move'; seat: PlayerIndex; intent: Intent; events: AnyEvent[]; passedTurn?: true }
  // The other player ended the game: `seat` did not respond in time.
  | { type: 'forfeit'; seat: PlayerIndex; events: AnyEvent[] }
  // Written by earlier versions only: the played timeout and the abandon.
  | { type: 'timeout'; seat: PlayerIndex; events: AnyEvent[] }
  | { type: 'abandon'; seat: PlayerIndex; events: AnyEvent[] }
  | { type: 'drop'; seat: PlayerIndex }
  // `afterDeploy`: back after a deploy closed the socket, so not a reconnect.
  | { type: 'rejoin'; seat: PlayerIndex; afterDeploy?: true };
