// The times of a GameRoom: how long a live turn lasts and when the one alarm of
// a Durable Object must fire next.

import { type ProfileId, getProfile } from '@milestones/engine';

import type { Room, StoredGame } from './storage.js';

/** How long a new room waits for the second player before it expires. */
export const JOIN_TIMEOUT_MS = 10 * 60 * 1000;

/** The length of a live turn in `mode`, in seconds. */
export function turnSeconds(mode: ProfileId): number {
  return getProfile(mode).turnSeconds;
}

/** When the alarm of the room must fire: the unjoined expiry before the deal,
 *  then the earlier of the turn and the grace deadline. Never before `now`;
 *  null when nothing is due. */
export function nextAlarm(room: Room, game: StoredGame | null, now: number): number | null {
  const due = game
    ? [game.deadline, game.graceDeadline].filter((time) => time !== null)
    : [room.createdAt + JOIN_TIMEOUT_MS];
  return due.length > 0 ? Math.max(now, Math.min(...due)) : null;
}
