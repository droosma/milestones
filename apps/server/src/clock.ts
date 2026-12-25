// The times of a GameRoom: how long a turn lasts and when the one alarm of
// a Durable Object must fire next.

import { type ProfileId, getProfile } from '@milestones/engine';

import { botsOnly } from './seats.js';
import { inLobby, lobbyDue } from './lobby.js';
import type { Room, StoredGame } from './storage.js';

/** How long a room waits for the deal before it expires. The wait starts again
 *  when the second player takes the seat. */
export const JOIN_TIMEOUT_MS = 10 * 60 * 1000;

/** How long an invite to a game waits for the friend. It is the wait for the
 *  deal of its room, from the time the game was created. */
export const INVITE_TTL_MS = JOIN_TIMEOUT_MS;

/** How long a relaxed invite waits for the friend, and a relaxed link for
 *  whoever opens it (DESIGN.md section 7). */
export const RELAXED_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const inviteTtlMs = (pace: Room['pace']) =>
  pace === 'relaxed' ? RELAXED_INVITE_TTL_MS : INVITE_TTL_MS;

/** How long a search for an opponent waits. */
export const SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** How long a live search waits for a stranger before the bot takes the seat. */
export const LIVE_BOT_AFTER_MS = 60_000;

/** How long a live search of a player with strikes, or for such a player, waits
 *  until everybody can be matched with them. */
export const LIVE_STRUCK_WAIT_MS = 20_000;

/** How long the players of a live match have to join its game. */
export const LIVE_JOIN_MS = 15_000;

/** How long after its time for the bot a live search without a socket is kept:
 *  its page can connect again after a restart. */
export const LIVE_RESUME_MS = 60_000;

/** How long the matchmaker waits to try a live match again after a failure. */
export const LIVE_RETRY_MS = 5000;

/** How long a room waits to try again after D1 did not take the end of an
 *  invite. */
export const INVITE_RETRY_MS = 5000;

/** How long a running live game is kept without a move. */
export const IDLE_GAME_MS = 24 * 60 * 60 * 1000;

/** How long a running relaxed game between two players is kept without a
 *  move. */
export const RELAXED_IDLE_GAME_MS = 14 * IDLE_GAME_MS;

/** How long a running game against the bot is kept without a move. */
export const BOT_IDLE_GAME_MS = 30 * IDLE_GAME_MS;

/** The time of a turn in a relaxed game between two players. */
export const RELAXED_TURN_MS = 3 * 24 * 60 * 60 * 1000;

/** The player on turn of a relaxed game is reminded once this much of the turn
 *  is left. */
export const REMIND_BEFORE_MS = 12 * 60 * 60 * 1000;

/** The time before a move of the bot while a player watches, so that the moves
 *  can be followed. */
export const BOT_DELAY_MS = 1000;

/** How long the running game of the room is kept without a move. */
export const idleMs = (room: Room) => {
  if (botsOnly(room)) {
    return BOT_IDLE_GAME_MS;
  }
  return room.pace === 'relaxed' ? RELAXED_IDLE_GAME_MS : IDLE_GAME_MS;
};

/** The least time between a move and a claim of the other player, so that a
 *  claim cannot overtake a player who moves just before. */
export const CLAIM_QUIET_MS = 10 * 1000;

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

/** The time of a turn of the room, in milliseconds. */
export const turnLengthMs = ({ mode, pace }: Room) =>
  pace === 'relaxed' ? RELAXED_TURN_MS : turnSeconds(mode) * 1000;

/** When the turn is over after a move that did not end it. The turn keeps its
 *  time, but a move made after it gives the full time again, and the other
 *  player cannot claim right after a move. */
export function deadlineAfterMove(length: number, deadline: number, now: number): number {
  return now >= deadline ? now + length : Math.max(deadline, now + CLAIM_QUIET_MS);
}

const SAVE_RETRY_MS = 5000;
const MAX_SAVE_RETRY_MS = 60 * 60 * 1000;

/** How long to wait after the failed save number `attempts`: 5 s, then twice
 *  as long each time, up to one hour. */
export function saveDelay(attempts: number): number {
  return Math.min(SAVE_RETRY_MS * 2 ** (attempts - 1), MAX_SAVE_RETRY_MS);
}

/** When a room that waits for its second player expires, without an invite. A
 *  relaxed link works for 7 days from the creation of the game, whoever came
 *  and went since. */
export const waitEndsAt = ({ pace, seats, createdAt, waitingSince }: Room) =>
  pace === 'relaxed' && !seats[1]!.playerId && !seats[1]!.bot
    ? createdAt + RELAXED_INVITE_TTL_MS
    : (waitingSince ?? createdAt) + JOIN_TIMEOUT_MS;

/** When the alarm of the room must fire: the expiry before the deal,
 *  then the next move of the bot, the next try to write the rows of the open
 *  games, the reminder of a turn and the end of a running game without a move
 *  (the end of a turn does nothing by itself), and after the end the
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
      ? [
          game.movedAt + idleMs(room),
          game.botAt ?? null,
          game.rowDue?.at ?? null,
          game.remindAt ?? null,
        ]
      : inLobby(room)
        ? [lobbyDue(room)]
        : [
            room.invitedId !== undefined && !room.seats[1]!.playerId
              ? room.createdAt + inviteTtlMs(room.pace)
              : waitEndsAt(room),
          ];
  const due = times.filter((time) => time !== null);
  return due.length > 0 ? Math.max(now, Math.min(...due)) : null;
}
