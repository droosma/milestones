// What leaves the server: a client never learns a hidden card (DESIGN.md
// section 4). `viewFor` filters the state, `eventsFor` filters the events.

import type { GameEvent, PlayerIndex } from '@milestones/engine';
import type { ViewerEvent } from '@milestones/protocol';

/** The events as `viewer` may see them: the opponent's draw from the pile loses
 *  its `cardId`. Every other event is public and passes unchanged. */
export function eventsFor(events: readonly GameEvent[], viewer: PlayerIndex): ViewerEvent[] {
  return events.map((event) =>
    event.type === 'drew' && event.source === 'pile' && event.player !== viewer
      ? { type: event.type, player: event.player, source: event.source }
      : event,
  );
}
