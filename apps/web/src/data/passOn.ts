import type { ModeId } from '@milestones/engine';

import { storedSwitch } from '../ui/storedSwitch';

export const passOnSwitch = storedSwitch('milestones.passOn');

export const passOnBody = (mode: ModeId): { passOn?: false } =>
  mode === 'pileup' && !passOnSwitch.read() ? { passOn: false } : {};
