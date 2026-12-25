// What a room asks about its seats.

import type { Room } from './storage.js';

/** Whether one person plays against bots only: no clock, and no strike. */
export const botsOnly = ({ seats }: Room) =>
  seats.some((seat) => seat.bot) && seats.filter((seat) => !seat.bot).length === 1;
