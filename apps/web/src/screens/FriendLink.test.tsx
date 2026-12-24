import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import type { OpenLinkResult } from '../data/friendLink';
import { createFakePlayerClient, type PlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  location.hash = '';
  Reflect.deleteProperty(navigator, 'share');
  vi.restoreAllMocks();
});

async function show(
  hash: string,
  stats: Partial<StatsClient> = {},
  player: PlayerClient = createFakePlayerClient(),
) {
  location.hash = hash;
  render(
    <PlayerProvider client={player}>
      <StatsProvider client={{ ...createFakeStatsClient(), ...stats }}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
  await act(async () => {});
  await act(async () => {});
}

const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));

const LINK = `${location.origin}${location.pathname}#/friend/sample`;

const share = (value: unknown) =>
  Object.defineProperty(navigator, 'share', { value, configurable: true });

describe('Invite a friend', () => {
  it('is there also without friends, and opens the share sheet', async () => {
    const shared = vi.fn(async () => {});
    share(shared);
    await show('#/friends', { friends: async () => ({ friends: [], requests: [] }) });
    expect(screen.queryByRole('button', { name: 'Stop my links' })).toBeNull();

    await press('Invite a friend');

    expect(shared).toHaveBeenCalledWith({ text: 'Be my friend on Milestones', url: LINK });
    expect(screen.getByText(/^Link shared/)).toBeDefined();
  });

  it('copies the link without a share sheet, and shares the saved code again', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    const make = vi.fn(createFakeStatsClient().makeFriendLink);
    await show('#/friends', { makeFriendLink: make });

    await user.click(await screen.findByRole('button', { name: 'Invite a friend' }));
    await user.click(screen.getByRole('button', { name: 'Invite a friend' }));

    expect(write).toHaveBeenCalledWith(LINK);
    expect(screen.getByText(/^Link copied/)).toBeDefined();
    expect(make.mock.calls).toEqual([[null], ['sample']]);
  });

  it('says that a closed share sheet shared nothing', async () => {
    share(async () => {
      throw new DOMException('closed', 'AbortError');
    });
    await show('#/friends');

    await press('Invite a friend');

    expect(screen.getByText('The link was not shared.')).toBeDefined();
  });

  it('stops all links and says so', async () => {
    const stop = vi.fn(async () => 'stopped' as const);
    await show('#/friends', {
      friendLink: async () => ({ endsAt: Date.now() + 1000 }),
      stopFriendLink: stop,
    });

    await press('Stop my links');

    expect(stop).toHaveBeenCalled();
    expect(screen.getByText('All your links are stopped.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Stop my links' })).toBeNull();
  });
});

describe('the page behind a friend link', () => {
  it('asks, and Accept leads to Friends', async () => {
    const accept = vi.fn(async () => ({ ok: true as const }));
    await show('#/friend/abc', { acceptFriendLink: accept });
    expect(screen.getByRole('heading', { name: 'Ana wants to be friends' })).toBeDefined();

    await press('Accept');

    expect(accept).toHaveBeenCalledWith('abc');
    await vi.waitFor(() => expect(location.hash).toBe('#/friends'));
  });

  it('changes nothing on No thanks', async () => {
    const accept = vi.fn(async () => ({ ok: true as const }));
    await show('#/friend/abc', { acceptFriendLink: accept });

    await press('No thanks');

    expect(accept).not.toHaveBeenCalled();
    expect(location.hash).toBe('#/');
  });

  it.each<[OpenLinkResult, string]>([
    [{ ok: false, reason: 'over' }, 'This friend link is over. Ask your friend for a new one.'],
    [{ ok: false, reason: 'limited' }, 'Too many links that did not work. Try again in an hour.'],
    [{ ok: true, view: { state: 'own' } }, 'This is your own link. Send it to a friend.'],
    [{ ok: true, view: { state: 'friends', name: 'Ana' } }, 'You and Ana are already friends.'],
    [
      { ok: true, view: { state: 'full', name: 'Ana', player: 'you' } },
      'You already have 100 friends',
    ],
    [
      { ok: true, view: { state: 'full', name: 'Ana', player: 'opponent' } },
      'Ana already has 100 friends',
    ],
  ])('has a clear line for %o', async (result, text) => {
    await show('#/friend/abc', { openFriendLink: async () => result });

    expect(screen.getByText(text)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('comes back after the sign-in of a signed-out player', async () => {
    await show('#/friend/abc', {}, createFakePlayerClient(false));

    expect(screen.queryByText(/wants to be friends/)).toBeNull();
    const google = screen.getByRole('link', { name: 'Continue with Google' });
    // The code stays in the browser: an address can end up in a log.
    expect(google.getAttribute('href')).not.toContain('abc');
    fireEvent.click(google);
    cleanup();

    // The server opens Home after the sign-in.
    await show('#/');

    await vi.waitFor(() => expect(location.hash).toBe('#/friend/abc'));
    expect(await screen.findByText('Ana wants to be friends')).toBeDefined();
  });
});
