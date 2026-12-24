// The race switch: whether the next game this player starts is a race. It is
// off until they turn it on, and stored on this device only.

import { storedSwitch } from '../ui/storedSwitch';

export const raceSwitch = storedSwitch('milestones.race', undefined, false);
