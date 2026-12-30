import {
  type GameId,
  type ModeId,
  type ProfileId,
  getProfile,
  stepupPileSize,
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
      const size = stepupPileSize(players, race);
      return `${size - left} of ${size} own-pile cards played`;
    },
    note: ({ endReason, players, winner }) =>
      endReason === 'completed' && players[winner]!.points > 0
        ? 'Nobody could play any more: the fewest cards left wins.'
        : null,
  },
};
