import type { PlayerIndex } from '@milestones/engine';

import type { AnyState } from './engine.js';

/** The seats that still play, in the order of play. */
export const activeSeats = ({ active, players }: AnyState): readonly PlayerIndex[] =>
  active ?? players.map((_, seat) => seat as PlayerIndex);
