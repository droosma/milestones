// The last choice between Play now and Over several days, stored on this device
// only. With a storage that is blocked, the choice holds until a reload.

import { useSyncExternalStore } from 'react';

import type { Pace } from '@milestones/protocol';

const KEY = 'milestones.pace';

const listeners = new Set<() => void>();
/** The choice of a browser that refuses to store it. */
let unstored: Pace | null = null;

function read(): Pace {
  try {
    return unstored ?? (localStorage.getItem(KEY) === 'relaxed' ? 'relaxed' : 'live');
  } catch {
    return unstored ?? 'live';
  }
}

function choose(pace: Pace): void {
  try {
    localStorage.setItem(KEY, pace);
    unstored = null;
  } catch {
    unstored = pace;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePace(): [Pace, (pace: Pace) => void] {
  return [useSyncExternalStore(subscribe, read), choose];
}
