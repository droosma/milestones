// The entries of a room's event log, enough to replay a game.

import type { GameEvent, PlayerIndex } from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

export type LogEntry =
  | { type: 'deal'; starter: PlayerIndex }
  | { type: 'move'; seat: PlayerIndex; intent: Intent; events: GameEvent[] }
  | { type: 'timeout'; seat: PlayerIndex; events: GameEvent[] }
  | { type: 'abandon'; seat: PlayerIndex; events: GameEvent[] }
  | { type: 'drop'; seat: PlayerIndex }
  // `afterDeploy`: back after a deploy closed the socket, so not a reconnect.
  | { type: 'rejoin'; seat: PlayerIndex; afterDeploy?: true };
