import type { FriendLinkItem } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { createFakeAccountClient } from '../data/account';
import { type OpenLinkResult, saveLinkCode } from '../data/friendLink';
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

const DAY = 24 * 60 * 60 * 1000;
const item = (id: string, over: Partial<FriendLinkItem> = {}): FriendLinkItem => ({
  id,
  name: null,
  madeAt: new Date(2026, 11, 24, 12).getTime(),
  endsAt: Date.now() + 7 * DAY,
  joins: 0,
  ...over,
});

/** Keeps the code of a link as the device that made it does. */
const madeHere = (id: string) => saveLinkCode(createFakeAccountClient().me().id, id, 'sample');

async function showLinks(links: FriendLinkItem[], stats: Partial<StatsClient> = {}) {
  await show('#/friends', { friendLinks: async () => ({ links }), ...stats });
}

describe('Invite a friend', () => {
  it('shows no list without links', async () => {
    await show('#/friends', { friends: async () => ({ friends: [], requests: [] }) });

    expect(screen.queryByRole('heading', { name: 'Your links' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop all links' })).toBeNull();
  });

  it('makes a new link at every tap and shares it at once', async () => {
    const shared = vi.fn(async () => {});
    share(shared);
    const make = vi.fn(createFakeStatsClient().makeFriendLink);
    await show('#/friends', { makeFriendLink: make });

    await press('Invite a friend');
    await press('Invite a friend');

    expect(make).toHaveBeenCalledTimes(2);
    expect(shared).toHaveBeenLastCalledWith({ text: 'Be my friend on Milestones', url: LINK });
    expect(screen.getByText(/^Link shared/)).toBeDefined();
  });

  it('copies without a share sheet, and says that a closed one shared nothing', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    await show('#/friends');

    await user.click(await screen.findByRole('button', { name: 'Invite a friend' }));
    expect(write).toHaveBeenCalledWith(LINK);
    expect(screen.getByText(/^Link copied/)).toBeDefined();

    share(async () => {
      throw new DOMException('closed', 'AbortError');
    });
    await user.click(screen.getByRole('button', { name: 'Invite a friend' }));
    expect(screen.getByText('The link was not shared.')).toBeDefined();
  });

  it('asks to stop one link first at the limit', async () => {
    await show('#/friends', {
      makeFriendLink: async () => ({ ok: false, reason: 'too-many' }),
    });

    await press('Invite a friend');

    expect(screen.getByText('You have 5 links that work. Stop one first.')).toBeDefined();
  });
});

describe('Your links', () => {
  it('has a row per link with its title, time left and joins', async () => {
    await showLinks([
      item('a', { name: 'Football team', joins: 2 }),
      item('b', { endsAt: Date.now() + 5.5 * 60 * 60 * 1000, joins: 1 }),
    ]);

    expect(screen.getByText('Football team')).toBeDefined();
    expect(screen.getByText('Link of 24 December')).toBeDefined();
    expect(screen.getByText('7 days left · 2 friends joined')).toBeDefined();
    expect(screen.getByText('5 hours left · 1 friend joined')).toBeDefined();
  });

  it('shares only on the device that made the link', async () => {
    madeHere('a');
    const shared = vi.fn(async () => {});
    share(shared);
    await showLinks([item('a', { name: 'Here' }), item('b', { name: 'There' })]);

    expect(screen.getAllByText('Made on another device')).toHaveLength(1);
    await press('Actions for There');
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    await press('Actions for Here');
    await userEvent.click(screen.getAllByRole('button', { name: 'Share' })[0]!);

    expect(shared).toHaveBeenCalledWith({ text: 'Be my friend on Milestones', url: LINK });
  });

  it('offers Copy without a share sheet', async () => {
    madeHere('a');
    await showLinks([item('a', { name: 'Here' })]);

    await press('Actions for Here');

    expect(screen.getByRole('button', { name: 'Copy' })).toBeDefined();
  });

  it('renames a link', async () => {
    const renameLink = vi.fn(async () => 'done' as const);
    await showLinks([item('a', { name: 'Team' })], { renameFriendLink: renameLink });

    await press('Actions for Team');
    await press('Rename');
    const input = screen.getByRole('textbox', { name: 'Name, only for you' });
    expect(input.getAttribute('maxlength')).toBe('30');
    await userEvent.clear(input);
    await userEvent.type(input, 'Choir');
    await press('Save');

    expect(renameLink).toHaveBeenCalledWith('a', 'Choir');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('gives 7 more days, and says so of a link that is over', async () => {
    const extendLink = vi.fn(async () => 'gone' as const);
    await showLinks([item('a', { name: 'Team' })], { extendFriendLink: extendLink });

    await press('Actions for Team');
    await press('7 more days');

    expect(extendLink).toHaveBeenCalledWith('a');
    expect(screen.getByText('That link is over.')).toBeDefined();
  });

  it('asks once before it stops a link', async () => {
    let links = [item('a', { name: 'Team' }), item('b', { name: 'Choir' })];
    const stopLink = vi.fn(async (id: string) => {
      links = links.filter((link) => link.id !== id);
      return 'done' as const;
    });
    await show('#/friends', { friendLinks: async () => ({ links }), stopFriendLink: stopLink });

    await press('Actions for Team');
    await press('Stop');
    await press('Keep');
    expect(stopLink).not.toHaveBeenCalled();
    await press('Actions for Team');
    await press('Stop');
    await press('Stop link');

    expect(stopLink).toHaveBeenCalledWith('a');
    expect(screen.queryByText('Team')).toBeNull();
    expect(screen.getByText('Choir')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Stop all links' })).toBeNull();
  });

  it('stops all links, offered with two or more', async () => {
    let links = [item('a'), item('b')];
    await show('#/friends', {
      friendLinks: async () => ({ links }),
      stopFriendLinks: async () => {
        links = [];
        return 'done';
      },
    });

    await press('Stop all links');

    expect(screen.getByText('All your links are stopped.')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Your links' })).toBeNull();
  });

  it('lets a link go when it ends while the list is open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      location.hash = '#/friends';
      const links = [item('a', { name: 'Team', endsAt: Date.now() + 90_000 })];
      render(
        <PlayerProvider client={createFakePlayerClient()}>
          <StatsProvider
            client={{ ...createFakeStatsClient(), friendLinks: async () => ({ links }) }}
          >
            <App />
          </StatsProvider>
        </PlayerProvider>,
      );
      for (let i = 0; i < 4; i += 1) await act(async () => {});
      expect(screen.getByText('less than an hour left · 0 friends joined')).toBeDefined();

      // One step per timer: the next one starts after React has drawn.
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(screen.getByText('Team')).toBeDefined();
      await act(() => vi.advanceTimersByTimeAsync(30_000));

      expect(screen.queryByText('Team')).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Your links' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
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
