// Whether this device shows motion: the system's wish for less motion, and the
// switch "Motion and vibration" on Stats. The switch is stored on the device
// only. `data-motion` on the root element tells the style sheets about it.

import { useSyncExternalStore } from 'react';

const KEY = 'milestones.motion';

const listeners = new Set<() => void>();

/** The choice of a browser that refuses to store it: kept until a reload. */
let unstored: boolean | null = null;

/** False once the player turned the switch off. */
export function motionSwitch(): boolean {
  try {
    return unstored ?? localStorage.getItem(KEY) !== 'off';
  } catch {
    return unstored ?? true;
  }
}

export function applyMotionSwitch(): void {
  document.documentElement.dataset.motion = motionSwitch() ? 'on' : 'off';
}

/** Tells the page and the switch what the stored choice is now. */
export function refreshMotionSwitch(): void {
  applyMotionSwitch();
  for (const listener of listeners) listener();
}

export function setMotionSwitch(on: boolean): void {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
    unstored = null;
  } catch {
    unstored = on;
  }
  refreshMotionSwitch();
}

export function useMotionSwitch(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, motionSwitch);
}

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
