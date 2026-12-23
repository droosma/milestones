import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MyFriends } from '@milestones/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { FriendsScreen } from './FriendsScreen';

afterEach(cleanup);

const two: MyFriends = {
  friends: [
    { id: 'f1', name: 'Ben' },
    { id: 'f2', name: 'Cas' },
  ],
  requests: [],
};

function SignedIn({ children }: { children: React.ReactNode }) {
  const { state } = usePlayer();
  if (state.status === 'signed-out') return <p>Signed out</p>;
  return state.status === 'signed-in' ? children : null;
}

async function show(stats: Partial<StatsClient> = {}) {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), friends: async () => two, ...stats }}>
        <SignedIn>
          <FriendsScreen />
        </SignedIn>
      </StatsProvider>
    </PlayerProvider>,
  );
  // The player and then the friends arrive, however busy the machine is.
  await act(async () => {});
  await act(async () => {});
}

const press = async (name: string) =>
  userEvent.click((await screen.findAllByRole('button', { name }))[0]!);

describe('FriendsScreen', () => {
  it('lists the friends by name, without requests', async () => {
    await show({ friends: async () => ({ ...two, requests: [{ id: 'r', name: 'Dee' }] }) });

    await screen.findByText('Ben');
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Ben'),
      expect.stringContaining('Cas'),
    ]);
    expect(screen.queryByText(/Dee/)).toBeNull();
  });

  it('says how to add a friend when there are none', async () => {
    await show({ friends: async () => ({ friends: [], requests: [] }) });

    expect(
      await screen.findByText('Add a friend after a game: tap Add friend on the result.'),
    ).toBeDefined();
  });

  it('asks once before it removes a friend', async () => {
    const removeFriend = vi.fn(async () => 'removed' as const);
    await show({ removeFriend });

    await press('Remove friend Ben');
    expect(screen.getByText('Remove Ben from your friends?')).toBeDefined();
    expect(removeFriend).not.toHaveBeenCalled();
    await press('Remove');

    expect(removeFriend).toHaveBeenCalledWith('f1');
    expect(screen.queryByText('Ben')).toBeNull();
    expect(screen.getByText('Cas')).toBeDefined();
  });

  it('keeps the friend on Keep', async () => {
    const removeFriend = vi.fn(async () => 'removed' as const);
    await show({ removeFriend });

    await press('Remove friend Ben');
    await press('Keep');

    expect(removeFriend).not.toHaveBeenCalled();
    expect(screen.queryByText('Remove Ben from your friends?')).toBeNull();
    expect(screen.getByText('Ben')).toBeDefined();
  });

  it('says that the friend was not removed', async () => {
    await show({ removeFriend: async () => 'failed' });

    await press('Remove friend Ben');
    await press('Remove');

    expect((await screen.findByRole('alert')).textContent).toBe('Could not remove Ben. Try again.');
  });

  it.each([
    ['on load', { friends: async () => null }],
    ['on remove', { removeFriend: async () => 'signed-out' as const }],
  ])('signs out when the session ended %s', async (when, stats) => {
    await show(stats);
    if (when === 'on remove') {
      await press('Remove friend Ben');
      await press('Remove');
    }

    expect(await screen.findByText('Signed out')).toBeDefined();
  });

  it('loads again on Try again', async () => {
    const friends = vi
      .fn<StatsClient['friends']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(two);
    await show({ friends });

    expect((await screen.findByRole('alert')).textContent).toBe('Your friends did not load.');
    await press('Try again');

    expect(await screen.findByText('Ben')).toBeDefined();
  });
});
