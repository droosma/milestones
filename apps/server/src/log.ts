// The entries of a room's event log, enough to replay a game.

import type { GameEvent, PlayerIndex } from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

export type LogEntry =
  // `players` is there for three and more.
  | { type: 'deal'; starter: PlayerIndex; race?: true; players?: number }
  // `passedTurn`: `seat` left a group on their turn, which passed it on.
  | { type: 'move'; seat: PlayerIndex; intent: Intent; events: GameEvent[]; passedTurn?: true }
  // The other player ended the game: `seat` did not respond in time.
  | { type: 'forfeit'; seat: PlayerIndex; events: GameEvent[] }
  // Written by earlier versions only: the played timeout and the abandon.
  | { type: 'timeout'; seat: PlayerIndex; events: GameEvent[] }
  | { type: 'abandon'; seat: PlayerIndex; events: GameEvent[] }
  | { type: 'drop'; seat: PlayerIndex }
  // `afterDeploy`: back after a deploy closed the socket, so not a reconnect.
  | { type: 'rejoin'; seat: PlayerIndex; afterDeploy?: true };
