// Whether this device shows motion: the system's wish for less motion, and the
// switch "Motion and vibration" on Stats. The switch is stored on the device
// only. `data-motion` on the root element tells the style sheets about it.

import { storedSwitch } from '../ui/storedSwitch';

const motion = storedSwitch('milestones.motion', (on) => {
  document.documentElement.dataset.motion = on ? 'on' : 'off';
});

/** False once the player turned the switch off. */
export const motionSwitch = motion.read;

export function applyMotionSwitch(): void {
  document.documentElement.dataset.motion = motionSwitch() ? 'on' : 'off';
}

/** Tells the page and the switch what the stored choice is now. */
export const refreshMotionSwitch = motion.refresh;

export const setMotionSwitch = motion.set;

export const useMotionSwitch = motion.use;

/** False with the switch off, for a player who asked the system for less
 *  motion, in a hidden tab, and in a browser that cannot animate. */
export function motionAllowed(): boolean {
  return (
    typeof Element.prototype.animate === 'function' &&
    document.visibilityState !== 'hidden' &&
    motionSwitch() &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
