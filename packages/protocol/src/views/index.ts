import type { GameId } from '@milestones/engine';
import { z } from 'zod';

import { DozenView } from './dozen.js';
import { PlayerView } from './milestones.js';
import { PileView } from './pileup.js';
import { StepupView } from './stepup.js';

export const VIEWS = {
  milestones: PlayerView,
  pileup: PileView,
  dozen: DozenView,
  stepup: StepupView,
} satisfies Record<GameId, z.ZodObject>;

type ViewSchema = (typeof VIEWS)[GameId];

export const View = z.discriminatedUnion(
  'profileId',
  Object.values(VIEWS) as [ViewSchema, ...ViewSchema[]],
);
