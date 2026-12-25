// The storage schema of one GameRoom: the KV keys `room`, `game` and
// `reactionTimes:<seat>` (the times of the last reactions of a seat) and the
// SQL table `events`. A change to it must keep the rooms that are already
// written readable.

import type { BotLevel, ModeId, PlayerIndex } from '@milestones/engine';
import type { SeatSummary } from '@milestones/protocol';

import type { LogEntry } from './log.js';
import type { AnyState } from './play.js';
import type { GameRecord } from './summary.js';

export type Seat = {
  // Null while the seat is empty; rooms written before sign-in lack it.
  playerId: string | null;
  name: string | null;
  connected: boolean;
  // `CF_VERSION.id` at the last join; absent before the first one and in seats
  // written before this field.
  version?: string;
  lostToDeploy?: true; // a deploy, not the player, caused the last drop
  bot?: true; // the bot: no player and no socket, and always `connected`
  level?: BotLevel; // of a bot in a group
};

/** A game made for a number of seats (DESIGN.md section 7). Before the deal the
 *  room is its waiting room: `seats` of the room holds who sits. */
export type Group = {
  size: number;
  hostId: string; // who made the game
  invited: { playerId: string; name: string }[]; // their seats are kept
  removed: string[]; // by the host: they cannot sit again
  /** How often the seats changed. */
  revision?: number;
  pace?: 'relaxed'; // as chosen; `Room.pace` is also set for a game of bots
  startsAt?: number; // a live game that was started waits for its players
  dealt?: true;
};

export type Room = {
  gameId: string;
  mode: ModeId;
  // A relaxed room has turns of days, or none against the bot. Absent in a
  // live room.
  pace?: 'relaxed';
  // The level of the bot. Absent in a game against a person, and in a bot game
  // from before the levels, which is Normal.
  level?: BotLevel;
  // Absent in a normal game.
  race?: true;
  // Pile-up: penalties cannot be passed on. Absent when they can.
  passOn?: false;
  createdAt: number;
  // When the second player took the seat; the wait for the deal counts from
  // then. Absent before that, in rematch rooms and in rooms written before this
  // field: it counts from `createdAt`.
  waitingSince?: number;
  seats: Seat[];
  // Absent in a game made for two.
  group?: Group;
  // The friend who the second seat is kept for; absent in a game by link.
  invitedId?: string;
  rematchOf: string | null;
  rematchVotes: boolean[]; // by seat
  rematchGameId: string | null;
  // The time of the first rematch vote; absent before it and in rooms with a
  // vote written before this field.
  rematchAskedAt?: number;
  // Set by the change that finishes the game; rooms finished before this field
  // lack it.
  ending?: Ending;
  // The numbers of each seat, set by the change that finishes the game; rooms
  // finished before this field lack it.
  summaries?: SeatSummary[]; // by seat
  // Set with `summaries`; rooms finished before this field lack it.
  record?: GameRecord;
};

/** What a finished room still has to do, each with the time it is due. */
export type Ending = {
  endedAt: number;
  saved: boolean;
  saveAttempts: number;
  nextSaveAt: number | null;
  rematchRetryAt: number | null;
};

/** Absent before the deal. */
export type StoredGame = {
  state: AnyState;
  seed: string;
  seedHash: string;
  // When the time of the turn is over; null once the game ended, and always in
  // a game against the bot.
  deadline: number | null;
  // The time of the deal or of the last move. A running game written by an
  // earlier version lacks it until the room next reads it; such a game can
  // also hold `pausedRemaining` and `graceDeadline`, which the room drops.
  movedAt: number;
  // True once the player on turn took back a lay down: the deadline stays
  // until the turn ends.
  tookBack?: true;
  // When the bot makes its next move; absent when it is not the turn of a bot.
  botAt?: number;
  // In a game against the bot: the cards the player took from the discard pile
  // and still holds (`notePickups`). Absent until the first move.
  picked?: number[];
  // When a move last renewed the rows of the open games; absent until one did.
  openRenewedAt?: number;
  // The rows of the open games may be behind: when to write them again, and
  // how often that failed.
  rowDue?: { at: number; attempts: number };
  // When to remind the player on turn of a relaxed game; absent once due.
  remindAt?: number;
  // The seats that resigned or that the others went on without, in a game of
  // three or more. Absent until one did.
  left?: PlayerIndex[];
};

export type LoggedEntry = {
  at: number;
  entry: LogEntry;
};

export const getRoom = (storage: DurableObjectStorage) => storage.get<Room>('room');

export const putRoom = (storage: DurableObjectStorage, room: Room) => storage.put('room', room);

export const getGame = (storage: DurableObjectStorage) => storage.get<StoredGame>('game');

export const putGame = (storage: DurableObjectStorage, game: StoredGame) =>
  storage.put('game', game);

/** Created on first use, not when the room wakes: a join of a deleted room
 *  must leave its storage empty. */
function createEventsTable(storage: DurableObjectStorage): void {
  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, json TEXT NOT NULL)',
  );
}

/** Appends one row to the log; SQLite assigns the next `seq`. */
export function appendEvent(storage: DurableObjectStorage, at: number, entry: LogEntry): void {
  createEventsTable(storage);
  storage.sql.exec('INSERT INTO events (at, json) VALUES (?, ?)', at, JSON.stringify(entry));
}

/** The whole event log, oldest first. */
export function listEvents(storage: DurableObjectStorage): LoggedEntry[] {
  createEventsTable(storage);
  return storage.sql
    .exec<{ at: number; json: string }>('SELECT at, json FROM events ORDER BY seq')
    .toArray()
    .map(({ at, json }) => ({ at, entry: JSON.parse(json) as LogEntry }));
}
