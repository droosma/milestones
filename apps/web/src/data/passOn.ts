import { type GameId, type ModeId, gameOf } from '@milestones/engine';

import { storedSwitch } from '../ui/storedSwitch';

export const passOnSwitch = storedSwitch('milestones.passOn');

type GameFields = () => { passOn?: false };

const NEW_GAME_FIELDS: Record<GameId, GameFields> = {
  milestones: () => ({}),
  pileup: () => (passOnSwitch.read() ? {} : { passOn: false }),
  dozen: () => ({}),
  stepup: () => ({}),
};

export const passOnBody = (mode: ModeId): { passOn?: false } =>
  NEW_GAME_FIELDS[gameOf(mode)?.id ?? 'milestones']();
