// Quick reactions between the two players of a game (DESIGN.md 11): the six to
// choose from, how the table sends one, and whether this device shows those of
// the opponent. Only the id of a reaction travels.

import type { PlayerIndex } from '@milestones/engine';
import { createContext, useSyncExternalStore } from 'react';

import type { ReactionId } from '@milestones/protocol';

/** The six, in the order they are offered, with their name for screen readers. */
export const REACTIONS: Record<ReactionId, { emoji: string; name: string }> = {
  clap: { emoji: '👏', name: 'clapping' },
  sweat: { emoji: '😅', name: 'nervous smile' },
  wow: { emoji: '😮', name: 'surprised' },
  party: { emoji: '🎉', name: 'celebrating' },
  think: { emoji: '🤔', name: 'thinking' },
  wave: { emoji: '👋', name: 'waving' },
};

/** A reaction as this player sees it. */
/** `from` counts seats from yours: 0 is you. */
export type Reaction = { from: PlayerIndex; reaction: ReactionId };

/** Sends a reaction; null where there is nobody to send one to. */
export const ReactionContext = createContext<((reaction: ReactionId) => void) | null>(null);

const KEY = 'milestones.hideReactions';

const listeners = new Set<() => void>();

/** The choice of a browser that refuses to store it: kept until a reload. */
let unstored: boolean | null = null;

function hidden(): boolean {
  try {
    return unstored ?? localStorage.getItem(KEY) === 'on';
  } catch {
    return unstored ?? false;
  }
}

/** Hides or shows the reactions of the opponent on this device. */
export function setReactionsHidden(hide: boolean): void {
  try {
    if (hide) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
    unstored = null;
  } catch {
    unstored = hide;
  }
  for (const listener of listeners) listener();
}

export function useReactionsHidden(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, hidden);
}
