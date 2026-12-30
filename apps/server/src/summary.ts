// The numbers of each player in one game, all derived from its event log
// (DESIGN.md section 9). Pure: no I/O.

import type { PlayerIndex } from '@milestones/engine';
import type { SeatSummary, ServerMessage } from '@milestones/protocol';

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
  players: number,
): SeatSummary[] {
  const seats = Array.from({ length: players }, emptySummary);
  let turnStart = 0;
  // Who was away at some time since `turnStart`.
  const dropped = new Set<PlayerIndex>();
  // The seats with a drop in the log and no return from it yet.
  const unreturned = new Set<PlayerIndex>();
  // The cards added to melds in the running turn, which a take back undoes.
  let turnHits = 0;
  // With three and more: who is out of the game.
  const left = new Set<number>();
  const group = players > 2;
  const startTurn = (at: number) => {
    turnHits = 0;
    turnStart = at;
    dropped.clear();
  };

  for (const { at, entry } of log) {
    if (entry.type === 'deal') {
      startTurn(at);
      continue;
    }
    if (entry.type === 'drop') {
      seats[entry.seat]!.drops += 1;
      dropped.add(entry.seat);
      unreturned.add(entry.seat);
      continue;
    }
    if (entry.type === 'rejoin') {
      if (!entry.afterDeploy) {
        seats[entry.seat]!.reconnects += 1;
        // The log has no drop from before the deal: its return counts it, so
        // that a seat never has more reconnects than drops.
        seats[entry.seat]!.drops += unreturned.delete(entry.seat) ? 0 : 1;
      }
      // A player who comes back in this turn was away in it, also after a drop
      // in an earlier turn or before the deal, which the log does not have.
      dropped.add(entry.seat);
      continue;
    }

    for (const event of entry.events) {
      if (event.type === 'hit') {
        seats[event.player]!.hits += 1;
        turnHits += 1;
      } else if (event.type === 'tookBack') {
        seats[event.player]!.hits -= turnHits;
        turnHits = 0;
      } else if (event.type === 'blocked') {
        seats[event.player]!.blocksReceived += 1;
        // In a group the player chose whom to block; of two, a Block hits the
        // other one.
        const player =
          group && entry.type === 'move' ? entry.seat : (event.player + players - 1) % players;
        seats[player]!.blocksPlayed += 1;
      } else if (event.type === 'left') {
        left.add(event.player);
      } else if (event.type === 'handEnded') {
        for (const [seat, summary] of seats.entries()) {
          if (left.has(seat)) {
            continue;
          }
          summary.hands += 1;
          if ('penalties' in event) {
            summary.milestones += event.advanced[seat] ? 1 : 0;
            summary.penalty += event.penalties[seat]!;
          }
        }
      }
    }

    // The strike of a group game is of one seat, not of its result.
    if (entry.type === 'forfeit' && group) {
      seats[entry.seat]!.timeouts += 1;
    }
    // The player on turn left a group, and the game goes on with the next one.
    // Of a forfeit, that is always the player on turn.
    const passed = entry.type === 'forfeit' ? group : entry.type === 'move' && entry.passedTurn;
    if (passed && !entry.events.some((event) => event.type === 'gameEnded')) {
      startTurn(at);
      continue;
    }
    if (entry.type === 'timeout') {
      seats[entry.seat]!.timeouts += 1;
      startTurn(at);
      continue;
    }
    // In a race a lay down can end the hand, and with it the turn.
    const ended = entry.events.some(
      (event) =>
        event.type === 'discarded' ||
        event.type === 'turnEnded' ||
        event.type === 'wentOut' ||
        (event.type === 'handEnded' &&
          'reason' in event &&
          (event.reason === 'both-laid-down' || event.reason === 'last-milestone')),
    );
    if (ended && !dropped.has(entry.seat)) {
      seats[entry.seat]!.turnMs.push(at - turnStart);
    }
    // A draw that finds no card ends the hand without ending a turn by a move.
    if (ended || entry.events.some((event) => event.type === 'handStarted')) {
      startTurn(at);
    }
  }
  return seats;
}

/** The times of a finished game and the numbers of its hands, for `gameOver`. */
export type GameRecord = Pick<
  Extract<ServerMessage, { type: 'gameOver' }>,
  | 'startedAt'
  | 'endedAt'
  | 'handPenalties'
  | 'handWinners'
  | 'columns'
  | 'handsClosed'
  | 'cardsPlayed'
>;

/** Reads the record of a finished game from its log, which starts with the deal
 *  and ends with the change that ended the game. */
export function recordOf(
  log: readonly { at: number; entry: LogEntry }[],
  players: number,
): GameRecord {
  const handWinners = log.flatMap(({ entry }) =>
    'events' in entry
      ? entry.events.flatMap((event) =>
          event.type === 'handEnded' && 'scored' in event ? [event.wentOut] : [],
        )
      : [],
  );
  const events = log.flatMap(({ entry }) => ('events' in entry ? entry.events : []));
  const perSeatCount = (seatOf: (event: (typeof events)[number]) => number | null) =>
    Array.from(
      { length: players },
      (_, seat) => events.filter((event) => seatOf(event) === seat).length,
    );
  const dozen = events.some(
    (event) => event.type === 'columnCleared' || (event.type === 'handEnded' && 'points' in event),
  );
  const stepup = events.some((event) => event.type === 'built');
  return {
    ...(stepup && {
      cardsPlayed: perSeatCount((event) => (event.type === 'built' ? event.player : null)),
    }),
    ...(dozen && {
      columns: perSeatCount((event) => (event.type === 'columnCleared' ? event.player : null)),
      handsClosed: perSeatCount((event) =>
        event.type === 'handEnded' && 'points' in event ? event.wentOut : null,
      ),
    }),
    startedAt: log[0]!.at,
    endedAt: log.findLast(({ entry }) => 'events' in entry)!.at,
    handPenalties: log.flatMap(({ entry }) =>
      'events' in entry
        ? entry.events.flatMap((event) => {
            if (event.type !== 'handEnded') {
              return [];
            }
            if ('penalties' in event) {
              return [event.penalties];
            }
            if ('points' in event) {
              return [event.points];
            }
            if (!('scored' in event)) {
              return [];
            }
            const { wentOut, scored } = event;
            return [Array.from({ length: players }, (_, seat) => (seat === wentOut ? scored : 0))];
          })
        : [],
    ),
    ...(handWinners.length > 0 && { handWinners }),
  };
}
