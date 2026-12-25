// What the parts of a table that know no milestones read of a running game: the
// table menu, the turn timer, the claim and the connection banner. Every table
// puts its client in this one context, so another table can use these parts.

import { type Context, createContext, useCallback, useContext, useSyncExternalStore } from 'react';

import type { ProfileId } from '@milestones/engine';

import type { ConnectionState, Step } from './game';

/** The part of a view that every table has. Seats count from yours. */
export type SharedView = {
  mode: ProfileId;
  /** 'done' outside your turn. */
  step: Step;
  turn: number;
  secondsLeft: number;
  secondsTotal: number;
  deadline: number | null;
  paused: boolean;
  connection: ConnectionState;
  relaxed?: true;
  you: { out?: true };
  opponents: readonly { name: string; bot?: true; serverSeat?: number }[];
};

/** The part of a client that every table has. */
export type SharedClient = {
  view(): SharedView;
  subscribe(listener: () => void): () => void;
  resign(): void;
  claimTimeout(): void;
};

export const TableContext: Context<SharedClient | null> = createContext<SharedClient | null>(null);

/** The current view of `client`, anew on every change, or null without one. */
export function useViewOf<View>(
  client: { view(): View; subscribe(listener: () => void): () => void } | null,
): View | null {
  const subscribe = useCallback(
    (onStoreChange: () => void) => client?.subscribe(onStoreChange) ?? (() => {}),
    [client],
  );
  const getSnapshot = useCallback(() => client?.view() ?? null, [client]);
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** The current view of the client in `TableContext`. Throws outside a provider
 *  with a client. */
export function useSharedView(): SharedView {
  const view = useViewOf(useContext(TableContext));
  if (view === null) {
    throw new Error('useSharedView must be used within a table context with a client');
  }
  return view;
}
