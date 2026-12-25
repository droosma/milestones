// The waiting room of a game made for a number of seats (DESIGN.md section 7),
// and what such a room asks about its seats. Pure: the room does the I/O.

import type { BotLevel, GameState, PlayerIndex } from '@milestones/engine';
import { activeSeats, getProfile } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';

import { BOT_NAME } from './bot.js';
import { JOIN_TIMEOUT_MS, RELAXED_INVITE_TTL_MS, inviteTtlMs } from './clock.js';
import type { Room, Seat } from './storage.js';

/** Whether the room is a waiting room: its game is not dealt. */
export const inLobby = (room: Room) => room.group !== undefined && !room.group.dealt;

/** How many seats nobody sits on and are kept for nobody. */
export const freeSeats = ({ group, seats }: Room) =>
  group!.size - seats.length - group!.invited.length;

/** A bot for a group, with a name that no other bot of the room has. */
export function botSeat(seats: readonly Seat[], level: BotLevel): Seat {
  const names = new Set(seats.map(({ name }) => name));
  let name = BOT_NAME;
  for (let number = 2; names.has(name); number++) {
    name = `${BOT_NAME} ${number}`;
  }
  return { playerId: null, name, connected: true, bot: true, level };
}

/** When the invites to a waiting room are over. */
export const lobbyInvitesEnd = (room: Room) => room.createdAt + inviteTtlMs(room.group!.pace);

/** When a waiting room ends without a game: an Anytime one 7 days after it was
 *  made, a live one a while after the last player sat down. */
export const lobbyEnds = ({ group, createdAt, waitingSince }: Room) =>
  group!.pace === 'relaxed'
    ? createdAt + RELAXED_INVITE_TTL_MS
    : (waitingSince ?? createdAt) + JOIN_TIMEOUT_MS;

/** The next time a waiting room has something to do. One that counts down
 *  does nothing else until then. */
export const lobbyDue = (room: Room) =>
  room.group!.startsAt ??
  Math.min(lobbyEnds(room), ...(room.group!.invited.length > 0 ? [lobbyInvitesEnd(room)] : []));

/** The `room` message for the seat `you`; `connected` are the seats with a
 *  joined socket. */
export function waitingRoom(
  room: Room,
  you: number,
  connected: ReadonlySet<number>,
): ServerMessage {
  const group = room.group!;
  const host = room.seats.findIndex(({ playerId }) => playerId === group.hostId);
  return {
    type: 'room',
    gameId: room.gameId,
    mode: room.mode,
    pace: group.pace ?? 'live',
    ...(room.race && { race: room.race }),
    size: group.size,
    you: you as PlayerIndex,
    host: host === -1 ? null : (host as PlayerIndex),
    startsAt: group.startsAt ?? null,
    revision: group.revision ?? 0,
    seats: [
      ...room.seats.map(({ name, bot, level }, seat) => ({
        state: bot ? ('bot' as const) : ('joined' as const),
        name,
        connected: bot === true || connected.has(seat),
        ...(bot && { bot, level: level ?? 'normal' }),
      })),
      ...group.invited.map(({ name }) => ({
        state: 'invited' as const,
        name,
        connected: false,
      })),
    ],
  };
}

/** The place of each seat of a finished game: the winner first, then by
 *  milestones and then points. Equal seats share a place. */
export function places(state: GameState): number[] {
  const last = getProfile(state.profileId).milestones.length;
  const scores = state.players.map(({ milestone, penalty }, seat) => ({
    winner: seat === state.winner ? 1 : 0,
    // Who played the deciding hand had completed the last milestone.
    milestone:
      state.suddenDeath && (state.deciding ?? activeSeats(state)).includes(seat as PlayerIndex)
        ? last
        : milestone,
    penalty,
  }));
  type Score = (typeof scores)[number];
  const isAhead = (other: Score, score: Score) =>
    (other.winner - score.winner ||
      other.milestone - score.milestone ||
      score.penalty - other.penalty) > 0;
  return scores.map((score) => 1 + scores.filter((other) => isAhead(other, score)).length);
}
