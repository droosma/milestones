import { type GameId, type ModeId, type ProfileId, getProfile } from '@milestones/engine';
import type { JSX } from 'react';

import type { GameResult } from '../../data/game';
import { HandPoints } from '../pileup/HandPoints';

type GameResults = {
  milestoneTotal(mode: ModeId): number | null;
  ranked?: true;
  racePoints?: true;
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
  dozen: {
    milestoneTotal: () => null,
    ranked: true,
    racePoints: true,
    Hands: HandPoints,
  },
  stepup: {
    milestoneTotal: () => null,
  },
};
