import { COLORS, MAX_PLAYERS, MIN_PLAYERS } from '@milestones/engine';
import { z } from 'zod';

/** One entry per seat, in seat order. */
export const perSeat = <T extends z.ZodType>(entry: T) =>
  z.array(entry).min(MIN_PLAYERS).max(MAX_PLAYERS);
export const Side = z.enum(['color', 'wild']);
export const Color = z.enum(COLORS);
