// The seat number of a message: the engine `PlayerIndex`.

import { MAX_PLAYERS } from '@milestones/engine';
import { z } from 'zod';

export const PlayerIndex = z.literal(
  Array.from({ length: MAX_PLAYERS }, (_, seat) => seat as 0 | 1 | 2 | 3 | 4 | 5),
);
