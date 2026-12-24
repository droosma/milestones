// The switch "Sound", on the table and on Stats. It is apart from "Motion and
// vibration".

import { storedSwitch } from '../ui/storedSwitch';
import { silence } from './speaker';

const sound = storedSwitch('milestones.sound', (on) => {
  if (!on) silence();
});

export const soundSwitch = sound.read;
export const setSoundSwitch = sound.set;
export const refreshSoundSwitch = sound.refresh;
export const useSoundSwitch = sound.use;
