// How a player without a sign-in proves a seat: a secret token that the client
// sends in `join`. A signed-in player has the seat of their account instead
// (DESIGN.md section 10).

import type { PlayerIndex } from '@milestones/engine';

import type { Room } from './storage.js';

/** A new token for a seat. */
export const newSeatToken = (): string => crypto.randomUUID();

/** The seat that `token` proves, or null when it proves none. */
export function seatOfToken(room: Room, token: string): PlayerIndex | null {
  const index = room.seats.findIndex((seat) => seat.token === token);
  return index === -1 ? null : (index as PlayerIndex);
}
