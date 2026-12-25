import { act, cleanup, render, screen } from '@testing-library/react';
import type { MyFriends } from '@milestones/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import {
  createFakeStatsClient,
  FRIENDS_REFRESH_MS,
  type StatsClient,
  StatsProvider,
} from '../data/stats';
import { FriendChoice } from './FriendChoice';
import { FriendsScreen } from './FriendsScreen';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const friends: MyFriends = {
  friends: [
    { id: 'f1', name: 'Cas', presence: 'in-game' },
    { id: 'f2', name: 'Eve', presence: 'online' },
    { id: 'f3', name: 'Ben' },
  ],
  requests: [],
};
const away: MyFriends = { friends: [{ id: 'f3', name: 'Ben' }], requests: [] };

function SignedIn({ children }: { children: React.ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

async function settle(ms = 0) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

async function show(screenOf: React.ReactNode, stats: Partial<StatsClient>) {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), ...stats }}>
        <SignedIn>{screenOf}</SignedIn>
      </StatsProvider>
    </PlayerProvider>,
  );
  await settle();
  await settle();
}

const rows = () => screen.getAllByRole('listitem').map((row) => row.textContent);

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('who is online on Friends', () => {
  it('says it in words, in the order of the server, and nothing for who is away', async () => {
    await show(<FriendsScreen />, { friends: async () => friends });

    const [cas, eve, ben] = rows();
    expect(cas).toContain('CasIn a game');
    expect(eve).toContain('EveOnline');
    expect(ben).toContain('BenFriend');
    expect(ben).not.toMatch(/Online|In a game/);
  });

  it('loads again while the page is visible, not while it is hidden', async () => {
    const load = vi.fn(async () => away);
    await show(<FriendsScreen />, { friends: load });
    load.mockResolvedValue({
      friends: [{ ...away.friends[0]!, presence: 'online' }],
      requests: [],
    });

    await settle(FRIENDS_REFRESH_MS);
    expect(rows()[0]).toContain('Online');

    setVisibility('hidden');
    load.mockClear();
    await settle(3 * FRIENDS_REFRESH_MS);
    expect(load).not.toHaveBeenCalled();

    setVisibility('visible');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the friends without a state when loading again fails', async () => {
    const load = vi.fn(async () => friends);
    await show(<FriendsScreen />, { friends: load });
    load.mockRejectedValue(new TypeError('Failed to fetch'));

    await settle(FRIENDS_REFRESH_MS);

    expect(rows()).toHaveLength(3);
    expect(screen.queryByText(/Online|In a game/)).toBeNull();
  });
});

describe('an older answer', () => {
  it('brings no state back after a newer load failed', async () => {
    let answer: (list: MyFriends) => void = () => {};
    const load = vi.fn(async () => away);
    await show(<FriendsScreen />, { friends: load });
    load.mockReturnValueOnce(new Promise<MyFriends>((resolve) => (answer = resolve)));
    load.mockRejectedValue(new TypeError('Failed to fetch'));

    await settle(2 * FRIENDS_REFRESH_MS);
    answer(friends);
    await settle();

    expect(rows()).toHaveLength(1);
    expect(screen.queryByText(/Online|In a game/)).toBeNull();
  });
});

describe('who is online in Play with friends', () => {
  const sheet = (list: MyFriends | 'failed') => (
    <FriendChoice
      mode="express"
      race={false}
      friends={list === 'failed' ? list : list.friends}
      busy={false}
      error={null}
      onShareLink={() => {}}
      onClose={() => {}}
    />
  );

  it('marks the friends and follows who comes and goes', async () => {
    const load = vi.fn(async () => away);
    await show(sheet(friends), { friends: load });

    expect(rows()).toEqual(['CasIn a gameInvite', 'EveOnlineInvite', 'BenInvite']);
    expect(load).not.toHaveBeenCalled();

    await settle(FRIENDS_REFRESH_MS);
    expect(rows()).toEqual(['BenInvite']);
  });

  it('shows the friends when a load succeeds after they did not load', async () => {
    const load = vi.fn(async () => friends);
    await show(sheet('failed'), { friends: load });

    expect(screen.queryByText('Your friends did not load.')).toBeNull();
    expect(rows()).toEqual(['CasIn a gameInvite', 'EveOnlineInvite', 'BenInvite']);
  });

  it('keeps saying that the friends did not load while loading fails', async () => {
    const load = vi.fn(async (): Promise<MyFriends> => {
      throw new TypeError('Failed to fetch');
    });
    await show(sheet('failed'), { friends: load });
    await settle(FRIENDS_REFRESH_MS);

    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Your friends did not load.')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });
});
