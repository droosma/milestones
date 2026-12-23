// The numbers of each player in one game, all derived from its event log
// (DESIGN.md section 9). Pure: no I/O.

import { type PlayerIndex, other } from '@milestones/engine';
import type { SeatSummary } from '@milestones/protocol';

import type { LogEntry } from './log.js';

const emptySummary = (): SeatSummary => ({
  hands: 0,
  milestones: 0,
  penalty: 0,
  hits: 0,
  blocksPlayed: 0,
  blocksReceived: 0,
  timeouts: 0,
  drops: 0,
  reconnects: 0,
  turnMs: [],
});

export function summarize(
  log: readonly { at: number; entry: LogEntry }[],
): [SeatSummary, SeatSummary] {
  const seats: [SeatSummary, SeatSummary] = [emptySummary(), emptySummary()];
  let turnStart = 0;
  // Who was away at some time since `turnStart`.
  const dropped = new Set<PlayerIndex>();
  // The seats with a drop in the log and no return from it yet.
  const unreturned = new Set<PlayerIndex>();
  const startTurn = (at: number) => {
    turnStart = at;
    dropped.clear();
  };

  for (const { at, entry } of log) {
    if (entry.type === 'deal') {
      startTurn(at);
      continue;
    }
    if (entry.type === 'drop') {
      seats[entry.seat].drops += 1;
      dropped.add(entry.seat);
      unreturned.add(entry.seat);
      continue;
    }
    if (entry.type === 'rejoin') {
      if (!entry.afterDeploy) {
        seats[entry.seat].reconnects += 1;
        // The log has no drop from before the deal: its return counts it, so
        // that a seat never has more reconnects than drops.
        seats[entry.seat].drops += unreturned.delete(entry.seat) ? 0 : 1;
      }
      // A player who comes back in this turn was away in it, also after a drop
      // in an earlier turn or before the deal, which the log does not have.
      dropped.add(entry.seat);
      continue;
    }

    for (const event of entry.events) {
      if (event.type === 'hit') {
        seats[event.player].hits += 1;
      } else if (event.type === 'blocked') {
        seats[event.player].blocksReceived += 1;
        seats[other(event.player)].blocksPlayed += 1;
      } else if (event.type === 'handEnded') {
        for (const seat of [0, 1] as const) {
          seats[seat].hands += 1;
          seats[seat].milestones += event.advanced[seat] ? 1 : 0;
          seats[seat].penalty += event.penalties[seat];
        }
      }
    }

    if (entry.type === 'timeout') {
      seats[entry.seat].timeouts += 1;
      startTurn(at);
      continue;
    }
    const ended = entry.events.some(
      (event) => event.type === 'discarded' || event.type === 'wentOut',
    );
    if (ended && !dropped.has(entry.seat)) {
      seats[entry.seat].turnMs.push(at - turnStart);
    }
    // A draw that finds no card ends the hand without ending a turn by a move.
    if (ended || entry.events.some((event) => event.type === 'handStarted')) {
      startTurn(at);
    }
  }
  return seats;
}
