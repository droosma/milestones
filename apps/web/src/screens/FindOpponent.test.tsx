import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MyGames, OpenGameItem, SearchItem } from '@milestones/protocol';

import { App } from '../App';
import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakeGameClient, GameContext } from '../data/game';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { raceSwitch } from '../data/race';
import { BlockContext, SEARCH_TTL_MS, rememberSearch } from '../data/search';
import { createFakeStatsClient, StatsProvider, type StatsClient } from '../data/stats';
import { FriendsScreen } from './FriendsScreen';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';
import { ResultScreen } from './ResultScreen';
import { TableMenu } from './table/TableMenu';

const WARNING = 'You will not meet Mia again, and Mia is not told.';

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

/** A server with one search at most, which the calls change. */
function server(change: Partial<StatsClient> = {}, games: Partial<MyGames> = {}) {
  const state: MyGames = { ...NONE, ...games };
  const client = {
    ...createFakeStatsClient(),
    games: async () => ({ ...state }),
    friends: async () => ({ friends: [], requests: [] }),
    search: vi.fn<StatsClient['search']>(async (mode, race) => {
      const endsAt = Date.now() + SEARCH_TTL_MS;
      state.searches = [{ mode, ...(race && { race: true }), endsAt }];
      return { ok: true, reply: { state: 'waiting', endsAt } };
    }),
    stopSearch: vi.fn<StatsClient['stopSearch']>(async () => {
      state.searches = [];
      return 'stopped';
    }),
    ...change,
  } satisfies StatsClient;
  return { client, state };
}

function SignedIn({ children }: { children: React.ReactNode }) {
  const { state } = usePlayer();
  return state.status === 'signed-in' ? (
    <>
      <p>ready {state.player.id}</p>
      {children}
    </>
  ) : null;
}

/** Renders for the signed-in player and returns their id. */
async function show(children: React.ReactNode, client: StatsClient): Promise<string> {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={client}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>{children}</SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  return (await screen.findByText(/^ready /)).textContent!.slice('ready '.length);
}

/** The whole app, for the page a search leads to. Returns the server's answer
 *  to the socket of the game. */
function showApp(client: StatsClient): (opponentName: string) => void {
  const opened: EventTarget[] = [];
  class Socket extends EventTarget {
    readyState = 0;
    constructor() {
      super();
      opened.push(this);
    }
    send(): void {}
    close(): void {}
  }
  vi.stubGlobal('WebSocket', Socket);
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={client}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
  return (opponentName) => {
    const joined = { type: 'joined', seat: 0, gameId: 'g1', opponentName };
    act(() => {
      opened.at(-1)!.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(joined) }));
    });
  };
}

const playerId = async () => (await createFakePlayerClient().me())!.id;

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const text = () => document.body.textContent;

async function search(): Promise<void> {
  await click('Find an opponent');
  await click(/^Anytime/);
  await click('Search');
}

const FOUND: OpenGameItem = {
  gameId: 'g1',
  mode: 'express',
  openedAt: Date.now(),
  opponent: 'Mia',
  pace: 'relaxed',
  yourTurn: true,
  endsAt: null,
};

afterEach(() => {
  cleanup();
  raceSwitch.set(false);
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  history.replaceState(null, '', '/');
});

describe('Find an opponent', () => {
  it('says first what happens, and Cancel searches nothing', async () => {
    const { client } = server();
    await show(<HomeScreen />, client);
    await click('Find an opponent');
    await click(/^Anytime/);
    expect(screen.getByRole('dialog').textContent).toContain(
      'We look for somebody who wants to play Milestones · Express too. You each get up to 3 days per turn. ' +
        'We tell you when it starts.',
    );
    await click('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client.search).not.toHaveBeenCalled();
  });

  it('cannot be called off while the search is on its way', async () => {
    let reply!: (result: Awaited<ReturnType<StatsClient['search']>>) => void;
    const search = () =>
      new Promise<Awaited<ReturnType<StatsClient['search']>>>((resolve) => {
        reply = resolve;
      });
    await show(<HomeScreen />, server({ search }).client);
    await click('Find an opponent');
    await click(/^Anytime/);
    await click('Search');
    expect(button('Cancel').hasAttribute('disabled')).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeDefined();
    reply({ ok: true, reply: { state: 'waiting', endsAt: Date.now() + SEARCH_TTL_MS } });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('shows the search that waits, and stops it', async () => {
    const { client } = server();
    await show(<HomeScreen />, client);
    await search();
    await waitFor(() => {
      expect(text()).toContain('Looking for an opponent · Milestones · Express · Anytime');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    await click('Stop');
    await waitFor(() => {
      expect(text()).not.toContain('Looking for an opponent');
    });
    expect(client.stopSearch).toHaveBeenCalledWith('express', undefined);
  });

  it('searches for a race with the switch Race', async () => {
    const { client } = server();
    await show(<HomeScreen />, client);
    await userEvent.click(screen.getByRole('switch', { name: 'Race' }));
    await search();
    expect(client.search).toHaveBeenCalledWith('express', true);
    await waitFor(() => {
      expect(text()).toContain('Looking for an opponent · Milestones · Express · Race · Anytime');
    });
  });

  it('shows the search on Games too', async () => {
    const searches: SearchItem[] = [{ mode: 'flip', endsAt: Date.now() + 1000 }];
    await show(<GamesScreen />, server({}, { searches }).client);
    await waitFor(() => {
      expect(text()).toContain('Looking for an opponent · Milestones · Flip · Anytime');
    });
    expect(button('Stop')).toBeDefined();
  });

  it('opens the game at once when somebody waits', async () => {
    const { client } = server({
      search: async () => ({ ok: true, reply: { state: 'matched', gameId: 'g1' } }),
    });
    await show(<HomeScreen />, client);
    await search();
    await waitFor(() => {
      expect(location.hash).toBe('#/game/g1');
    });
  });

  it('shows no link for a game found at once', async () => {
    const { client } = server({
      search: async () => ({ ok: true, reply: { state: 'matched', gameId: 'g1' } }),
    });
    const joined = showApp(client);
    await screen.findByRole('button', { name: 'Find an opponent' });
    await search();
    expect(await screen.findByText('Opening your game…')).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
    expect(text()).not.toMatch(/friend|#\/game|Copy/i);
    joined('Mia');
    expect(screen.getByRole('heading').textContent).toBe('You play Mia');
    expect(screen.queryByRole('link')).toBeNull();
    expect(text()).not.toMatch(/friend|#\/game|Copy/i);
  });

  it.each([
    [
      'too-many-games' as const,
      'You are at the limit of 5 open games and searches. Finish a game or stop a search first.',
    ],
    ['failed' as const, 'Could not search. Try again.'],
  ])('says why a search did not start: %s', async (reason, message) => {
    const { client } = server({ search: async () => ({ ok: false, reason }) });
    await show(<HomeScreen />, client);
    await search();
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  it('keeps the search when stopping failed', async () => {
    const searches: SearchItem[] = [{ mode: 'express', endsAt: Date.now() + 1000 }];
    const { client } = server({ stopSearch: async () => 'failed' }, { searches });
    await show(<HomeScreen />, client);
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(await screen.findByText('Could not stop the search. Try again.')).toBeDefined();
    expect(button('Stop')).toBeDefined();
  });

  it('says that a game started while the player was away', async () => {
    rememberSearch(await playerId(), { mode: 'express', endsAt: Date.now() + SEARCH_TTL_MS - 60 });
    const { client } = server({}, { open: [{ ...FOUND, openedAt: Date.now() + 1 }] });
    await show(<HomeScreen />, client);
    expect(await screen.findByText('Your game against Mia has started')).toBeDefined();
    // It has no second banner.
    expect(screen.queryByRole('button', { name: /against Mia|with Mia/ })).toBeNull();
    await click('Play');
    expect(location.hash).toBe('#/game/g1');
  });

  it('shows no link for a found game opened from the searches', async () => {
    rememberSearch(await playerId(), { mode: 'express', endsAt: Date.now() + SEARCH_TTL_MS - 60 });
    const { client } = server({}, { open: [{ ...FOUND, openedAt: Date.now() + 1 }] });
    showApp(client);
    const row = (await screen.findByText('Your game against Mia has started')).parentElement!;
    await userEvent.click(within(row).getByRole('button', { name: 'Play' }));
    expect((await screen.findByRole('heading', { name: 'You play Mia' })).textContent).toBe(
      'You play Mia',
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(text()).not.toMatch(/friend|#\/game|Copy/i);
  });

  it('asks to search again after a week without anybody', async () => {
    rememberSearch(await playerId(), { mode: 'express', endsAt: Date.now() - 1 });
    const { client } = server();
    await show(<HomeScreen />, client);
    expect(
      await screen.findByText(
        'Nobody wanted to play Milestones · Express this week. Search again?',
      ),
    ).toBeDefined();
    await click('Search again');
    expect(client.search).toHaveBeenCalledWith('express', false);
    await waitFor(() => {
      expect(text()).toContain('Looking for an opponent · Milestones · Express · Anytime');
    });
    expect(text()).not.toContain('Nobody wanted');
  });

  it('does not offer to search again for a mode that it does not know', async () => {
    rememberSearch(await playerId(), { mode: 'later', endsAt: Date.now() - 1 });
    await show(<HomeScreen />, server().client);
    expect(await screen.findByText('Nobody wanted to play New game this week.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Search again' })).toBeNull();
  });

  it('names a found opponent who deleted the account', async () => {
    rememberSearch(await playerId(), { mode: 'express', endsAt: Date.now() + SEARCH_TTL_MS - 60 });
    const open = [{ ...FOUND, opponent: null, openedAt: Date.now() + 1 }];
    await show(<HomeScreen />, server({}, { open }).client);
    expect(await screen.findByText('Your game against Deleted player has started')).toBeDefined();
  });

  it('forgets a week without anybody on No thanks', async () => {
    const id = await playerId();
    rememberSearch(id, { mode: 'express', endsAt: Date.now() - 1 });
    await show(<GamesScreen />, server().client);
    await userEvent.click(await screen.findByRole('button', { name: 'No thanks' }));
    expect(text()).not.toContain('Nobody wanted');
    expect(localStorage.getItem(`milestones.search.${id}`)).toBeNull();
  });

  it('offers to turn notifications on, once per visit', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: async () => ({
          pushManager: { getSubscription: async () => null },
          getNotifications: async () => [],
        }),
      },
    });
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'default' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ publicKey: 'AAAA' })),
    );
    await show(<HomeScreen />, server().client);
    await click('Find an opponent');
    await click(/^Anytime/);
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeDefined();
    await click('Cancel');
    await click('Find an opponent');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).toBeNull();
  });
});

describe('Block', () => {
  function table(client: StatsClient) {
    const game = createFakeGameClient('standard-hand3');
    const name = game.view().opponents[0]!.name.split(' ')[0]!;
    return {
      name,
      shown: show(
        <GameContext.Provider value={game}>
          <BlockContext.Provider value="g1">
            <TableMenu />
          </BlockContext.Provider>
        </GameContext.Provider>,
        client,
      ),
    };
  }

  it('asks once in the menu of the table, then blocks', async () => {
    const block = vi.fn<StatsClient['block']>(async () => 'blocked');
    const { name, shown } = table(server({ block }).client);
    await shown;
    await click('Game menu');
    await click(`Block ${name}`);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(
      `You will not meet ${name} again, and ${name} is not told.`,
    );
    await userEvent.click(within(dialog).getByRole('button', { name: `Block ${name}` }));
    expect(block).toHaveBeenCalledWith('g1');
    await click('Game menu');
    expect(text()).toContain(`${name} is blocked`);
  });

  it.each([
    ['failed' as const, 'Could not block'],
    ['player-gone' as const, 'deleted the account'],
    ['too-many-blocks' as const, 'You have blocked 200 players already'],
  ])('says why the block did not work: %s', async (result, message) => {
    const { name, shown } = table(server({ block: async () => result }).client);
    await shown;
    await click('Game menu');
    await click(`Block ${name}`);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: `Block ${name}` }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('cannot be called off while the block is on its way', async () => {
    let reply!: (result: Awaited<ReturnType<StatsClient['block']>>) => void;
    const block = () =>
      new Promise<Awaited<ReturnType<StatsClient['block']>>>((resolve) => {
        reply = resolve;
      });
    const { name, shown } = table(server({ block }).client);
    await shown;
    await click('Game menu');
    await click(`Block ${name}`);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: `Block ${name}` }),
    );
    expect(button('Cancel').hasAttribute('disabled')).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog').textContent).toContain('You will not meet');
    reply('blocked');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('blocks from the result', async () => {
    const block = vi.fn<StatsClient['block']>(async () => 'blocked');
    await show(<ResultScreen scene="standard-win" />, server({ block }).client);
    const open = await screen.findByRole('button', { name: /^Block / });
    const name = open.textContent!.slice('Block '.length);
    await userEvent.click(open);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(WARNING.replaceAll('Mia', name));
    await userEvent.click(within(dialog).getByRole('button', { name: `Block ${name}` }));
    expect(await screen.findByText(`${name} is blocked`)).toBeDefined();
    expect(block).toHaveBeenCalledWith('finished-1');
  });

  it('keeps saying that the player is blocked when the place opens again', async () => {
    const { client } = server({ block: async () => 'blocked' });
    await show(<ResultScreen scene="standard-win" />, client);
    const open = await screen.findByRole('button', { name: /^Block / });
    const name = open.textContent!.slice('Block '.length);
    await userEvent.click(open);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: `Block ${name}` }),
    );
    cleanup();
    await show(<ResultScreen scene="standard-win" />, client);
    expect(await screen.findByText(`${name} is blocked`)).toBeDefined();
  });

  const blocks = async () => ({ blocks: [{ id: 'b1', name: 'Mia', blockedAt: 1 }] });

  it('lists the blocked players on Friends, and unblocks', async () => {
    const unblock = vi.fn<StatsClient['unblock']>(async () => 'unblocked');
    await show(<FriendsScreen />, server({ blocks, unblock }).client);
    await userEvent.click(await screen.findByRole('button', { name: 'Unblock Mia' }));
    expect(unblock).toHaveBeenCalledWith('b1');
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Blocked' })).toBeNull();
    });
  });

  it('keeps the player in the list when unblocking failed', async () => {
    await show(<FriendsScreen />, server({ blocks, unblock: async () => 'failed' }).client);
    await userEvent.click(await screen.findByRole('button', { name: 'Unblock Mia' }));
    expect(await screen.findByText('Could not unblock Mia. Try again.')).toBeDefined();
    expect(button('Unblock Mia')).toBeDefined();
  });

  it('has no list without a block, and says when it did not load', async () => {
    await show(<FriendsScreen />, server().client);
    expect(screen.queryByRole('heading', { name: 'Blocked' })).toBeNull();
    cleanup();
    await show(<FriendsScreen />, server({ blocks: () => Promise.reject(new Error()) }).client);
    expect(await screen.findByText('Your blocked players did not load.')).toBeDefined();
  });
});
