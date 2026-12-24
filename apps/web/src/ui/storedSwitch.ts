// A switch that is on until the player turns it off, stored on this device
// only. With a storage that is blocked, the choice holds until a reload.

import { useSyncExternalStore } from 'react';

export function storedSwitch(key: string, onChange: (on: boolean) => void = () => {}) {
  const listeners = new Set<() => void>();
  /** The choice of a browser that refuses to store it. */
  let unstored: boolean | null = null;

  const read = (): boolean => {
    try {
      return unstored ?? localStorage.getItem(key) !== 'off';
    } catch {
      return unstored ?? true;
    }
  };

  /** Tells the page and the switches what the stored choice is now. */
  const refresh = (): void => {
    onChange(read());
    for (const listener of listeners) listener();
  };

  const set = (on: boolean): void => {
    try {
      if (on) localStorage.removeItem(key);
      else localStorage.setItem(key, 'off');
      unstored = null;
    } catch {
      unstored = on;
    }
    refresh();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return { read, set, refresh, use: (): boolean => useSyncExternalStore(subscribe, read) };
}
