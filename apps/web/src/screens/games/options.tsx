// What the choice of a game adds to the screens that start one.

import type { GameId } from '@milestones/engine';
import type { JSX } from 'react';

import { PassOnSearchNote } from '../pileup/PassOnSearchNote';
import { PassOnSwitch } from '../PassOnSwitch';

type GameChoices = {
  /** The switches of the game, next to the race switch. */
  Switches?: (props: { disabled?: boolean }) => JSX.Element;
  /** What a search for a stranger says about them. */
  SearchNote?: (props: { className: string }) => JSX.Element | null;
};

export const GAME_CHOICES: Record<GameId, GameChoices> = {
  milestones: {},
  pileup: { Switches: PassOnSwitch, SearchNote: PassOnSearchNote },
};
