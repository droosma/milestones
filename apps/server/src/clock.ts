// The times of a GameRoom: how long a live turn lasts and when the one alarm of
// a Durable Object must fire next.

import { type ProfileId, getProfile } from '@milestones/engine';

import type { Room, Seat, StoredGame } from './storage.js';

/** How long a room waits for the deal before it expires. The wait starts again
 *  when the second player takes the seat. */
export const JOIN_TIMEOUT_MS = 10 * 60 * 1000;

/** How long a dropped player has to reconnect. */
export const GRACE_MS = 60 * 1000;

/** The least time a turn has left after a deploy paused it. */
export const DEPLOY_MIN_TURN_MS = 5000;

/** How long a finished room is kept after the end, once its game is saved. */
export const KEEP_FINISHED_MS = 24 * 60 * 60 * 1000;

/** How long a rematch request waits for an answer. */
export const REMATCH_TTL_MS = 10 * 60 * 1000;

/** When the rematch votes of a room are over; null when there is no vote or the
 *  rematch is open. Both votes can be set without a room, when D1 or the new
 *  room failed. */
export function voteEndsAt(room: Room): number | null {
  const { rematchAskedAt, rematchVotes, rematchGameId } = room;
  if (rematchAskedAt === undefined || rematchGameId !== null) {
    return null;
  }
  return rematchVotes.some(Boolean) ? rematchAskedAt + REMATCH_TTL_MS : null;
}

/** The length of a live turn in `mode`, in seconds. */
export function turnSeconds(mode: ProfileId): number {
  return getProfile(mode).turnSeconds;
}

/** Whether the seat is disconnected inside its reconnect window, or past it
 *  and not yet abandoned. */
export function inGrace(seat: Seat): boolean {
  return !seat.connected && seat.graceDeadline !== undefined;
}

/** The end of the reconnect window that runs out first; null when none runs. */
export function graceDeadline(room: Room): number | null {
  const ends = room.seats.filter(inGrace).map((seat) => seat.graceDeadline!);
  return ends.length > 0 ? Math.min(...ends) : null;
}

const SAVE_RETRY_MS = 5000;
const MAX_SAVE_RETRY_MS = 60 * 60 * 1000;

/** How long to wait after the failed save number `attempts`: 5 s, then twice
 *  as long each time, up to one hour. */
export function saveDelay(attempts: number): number {
  return Math.min(SAVE_RETRY_MS * 2 ** (attempts - 1), MAX_SAVE_RETRY_MS);
}

/** When the alarm of the room must fire: the expiry before the deal,
 *  then the earlier of the turn and the grace deadline, and after the end the
 *  earliest of the save, the rematch retry, the end of an unanswered rematch
 *  vote and, once saved, the deletion.
 *  Never before `now`; null when nothing is due. */
export function nextAlarm(room: Room, game: StoredGame | null, now: number): number | null {
  const { ending } = room;
  const times = ending
    ? [
        ending.nextSaveAt,
        ending.rematchRetryAt,
        voteEndsAt(room),
        ending.saved ? ending.endedAt + KEEP_FINISHED_MS : null,
      ]
    : game
      ? [game.deadline, game.graceDeadline]
      : [(room.waitingSince ?? room.createdAt) + JOIN_TIMEOUT_MS];
  const due = times.filter((time) => time !== null);
  return due.length > 0 ? Math.max(now, Math.min(...due)) : null;
}
