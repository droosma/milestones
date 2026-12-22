// The storage schema of one GameRoom: the KV keys `room` and `game` and the
// SQL table `events`. A change to it must keep the rooms that are already
// written readable.

import type { GameState, ProfileId } from '@milestones/engine';

export type Seat = {
  // Null for a seat without a signed-in player; rooms written before lack it.
  playerId: string | null;
  token: string | null; // null while the seat is empty
  name: string | null;
  connected: boolean;
  graceUsed: boolean; // the once-per-game reconnect grace
  graceDeadline?: number; // the end of that grace, set when the seat uses it
};

export type Room = {
  gameId: string;
  mode: ProfileId;
  createdAt: number;
  seats: [Seat, Seat];
  rematchOf: string | null;
  rematchVotes: [boolean, boolean];
  rematchGameId: string | null;
};

/** Absent before the deal. */
export type StoredGame = {
  state: GameState;
  seed: string;
  seedHash: string;
  deadline: number | null;
  pausedRemaining: number | null;
  graceDeadline: number | null;
};

export type EventRow = {
  seq: number;
  at: number;
  json: string;
};

export const getRoom = (storage: DurableObjectStorage) => storage.get<Room>('room');

export const putRoom = (storage: DurableObjectStorage, room: Room) => storage.put('room', room);

export const getGame = (storage: DurableObjectStorage) => storage.get<StoredGame>('game');

export const putGame = (storage: DurableObjectStorage, game: StoredGame) =>
  storage.put('game', game);

export function createEventsTable(storage: DurableObjectStorage): void {
  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, json TEXT NOT NULL)',
  );
}

/** Appends one row to the log; SQLite assigns the next `seq`. */
export function appendEvent(storage: DurableObjectStorage, at: number, event: unknown): void {
  storage.sql.exec('INSERT INTO events (at, json) VALUES (?, ?)', at, JSON.stringify(event));
}

/** The whole event log, oldest first. */
export function listEvents(storage: DurableObjectStorage): EventRow[] {
  return storage.sql.exec<EventRow>('SELECT seq, at, json FROM events ORDER BY seq').toArray();
}
