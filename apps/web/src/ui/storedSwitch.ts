// A switch the player turns on and off, on until then unless `initial` says
// otherwise, stored on this device only. With a storage that is blocked, the choice holds until a reload.

import { useSyncExternalStore } from 'react';

export function storedSwitch(
  key: string,
  onChange: (on: boolean) => void = () => {},
  initial = true,
) {
  const listeners = new Set<() => void>();
  /** The choice of a browser that refuses to store it. */
  let unstored: boolean | null = null;

  const read = (): boolean => {
    try {
      const stored = localStorage.getItem(key);
      return unstored ?? (stored === null ? initial : stored === 'on');
    } catch {
      return unstored ?? initial;
    }
  };

  /** Tells the page and the switches what the stored choice is now. */
  const refresh = (): void => {
    onChange(read());
    for (const listener of listeners) listener();
  };

  const set = (on: boolean): void => {
    try {
      if (on === initial) localStorage.removeItem(key);
      else localStorage.setItem(key, on ? 'on' : 'off');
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
