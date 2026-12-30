import type { GameId } from '@milestones/engine';
import type { JSX } from 'react';

import { PassOnSearchNote } from '../pileup/PassOnSearchNote';
import { PassOnSwitch } from '../PassOnSwitch';

type GameChoices = {
  Switches?: (props: { disabled?: boolean }) => JSX.Element;
  SearchNote?: (props: { className: string }) => JSX.Element | null;
};

export const GAME_CHOICES: Record<GameId, GameChoices> = {
  milestones: {},
  pileup: { Switches: PassOnSwitch, SearchNote: PassOnSearchNote },
  dozen: {},
  stepup: {},
};
