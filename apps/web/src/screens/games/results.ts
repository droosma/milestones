// What the result of each game shows.

import { type GameId, type ModeId, type ProfileId, getProfile } from '@milestones/engine';
import type { JSX } from 'react';

import type { GameResult } from '../../data/game';
import { HandPoints } from '../pileup/HandPoints';

type GameResults = {
  /** How many milestones a game of `mode` has; null for a game without them,
   *  whose points are won and not penalties. */
  milestoneTotal(mode: ModeId): number | null;
  /** The points of each hand, for a game that shows them. */
  Hands?: (props: { hands: GameResult['hands']; names: string[] }) => JSX.Element;
};

export const GAME_RESULTS: Record<GameId, GameResults> = {
  milestones: {
    milestoneTotal: (mode) => getProfile(mode as ProfileId).milestones.length,
  },
  pileup: {
    milestoneTotal: () => null,
    Hands: HandPoints,
  },
};
