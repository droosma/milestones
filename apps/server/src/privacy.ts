// What leaves the server: a client never learns a hidden card (DESIGN.md
// section 4). The view of the engine filters the state, `eventsFor` the events.

import type { PlayerIndex } from '@milestones/engine';
import type { ViewerEvent } from '@milestones/protocol';

import type { AnyEvent } from './play.js';

/** The events as `viewer` may see them: the draws of others from the pile lose
 *  their card ids. Every other event is public and passes unchanged. */
export function eventsFor(events: readonly AnyEvent[], viewer: PlayerIndex): ViewerEvent[] {
  return events.map((event) => {
    if (event.type === 'drew' && event.source === 'pile' && event.player !== viewer) {
      return { type: event.type, player: event.player, source: event.source };
    }
    if (event.type === 'drewCards' && event.player !== viewer) {
      const { type, player, count, reason } = event;
      return { type, player, count, reason };
    }
    return event;
  });
}
