import type { MyFriends, MyGames } from '@milestones/protocol';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const FRIENDS: MyFriends = {
  friends: ['Ben', 'Mia'].map((name, index) => ({ id: `f${index}`, name })),
  requests: [],
};

export const client = (overrides: Partial<StatsClient> = {}): StatsClient => ({
  ...createFakeStatsClient(),
  games: async () => NONE,
  friends: async () => FRIENDS,
  ...overrides,
});

function SignedIn({ children }: { children: ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

export const pass = () => act(() => vi.advanceTimersByTimeAsync(0));

export async function show(element: ReactNode, stats = client()): Promise<void> {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={stats}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>{element}</SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  await pass();
}

export const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await pass();
};
