import {
  type GameId,
  type ModeId,
  type ProfileId,
  STEPUP_BIG_TABLE_PILE_SIZE,
  STEPUP_PILE_SIZE,
  STEPUP_RACE_PILE_SIZE,
  getProfile,
} from '@milestones/engine';
import type { JSX } from 'react';

import type { GameResult } from '../../data/game';
import { HandPoints } from '../pileup/HandPoints';

type GameResults = {
  milestoneTotal(mode: ModeId): number | null;
  ranked?: true;
  racePoints?: true;
  oneHand?: true;
  unit?(points: number): string;
  madeUp?(points: number, players: number, race: boolean): string;
  note?(result: GameResult): string | null;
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
    ranked: true,
    racePoints: true,
    oneHand: true,
    unit: (left) => (left === 1 ? 'card left' : 'cards left'),
    madeUp(left, players, race) {
      const big = players >= 5 ? STEPUP_BIG_TABLE_PILE_SIZE : STEPUP_PILE_SIZE;
      const size = race ? STEPUP_RACE_PILE_SIZE : big;
      return `${size - left} of ${size} own-pile cards played`;
    },
    note: ({ endReason, players, winner }) =>
      endReason === 'completed' && players[winner]!.points > 0
        ? 'Nobody could play any more: the fewest cards left wins.'
        : null,
  },
};
