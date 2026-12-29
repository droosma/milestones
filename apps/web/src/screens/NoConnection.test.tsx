import type { FriendLinkItem, MyGames } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { CHANGE_LIMIT_MS, READ_LIMIT_MS } from '../data/api';
import { MAY_HAVE_MADE, noteOpened } from '../data/lostStart';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, createStatsClient, StatsProvider } from '../data/stats';
import { Blocked } from './Blocked';
import { FriendsScreen } from './FriendsScreen';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';
import { ProfileScreen } from './ProfileScreen';

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const BOT_GAME: MyGames['open'][number] = {
  gameId: 'made',
  mode: 'express',
  openedAt: 1,
  pace: 'live',
  yourTurn: true,
  endsAt: null,
  opponent: 'Milo',
  bot: true,
};

/** The server as the app sees it. `down`: nothing answers. */
let down: boolean;
let games: MyGames;
let posts: string[];
let friends: { id: string; name: string }[];
let links: FriendLinkItem[];
/** How the list of games answers, when not at once. */
let listStatus: number;
let listDelay: number;

async function server(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const path = new URL(url as string).pathname;
  const method = init?.method ?? 'GET';
  if (method === 'POST') posts.push(path);
  if (down) {
    return new Promise((_, reject) => {
      const signal = init!.signal!;
      signal.addEventListener('abort', () => reject(signal.reason as Error));
    });
  }
  const fake = createFakeStatsClient();
  if (path === '/api/me/games') {
    if (listDelay > 0) await new Promise((resolve) => setTimeout(resolve, listDelay));
    return Response.json(games, { status: listStatus });
  }
  if (path === '/api/search') return Response.json({ state: 'waiting', endsAt: 9 });
  if (path === '/api/me/stats') return Response.json(await fake.stats());
  if (path === '/api/me/friends') {
    return Response.json({ friends, requests: [] });
  }
  if (path === '/api/me/blocks') return Response.json({ blocks: [] });
  if (path === '/api/me/friend-links') return Response.json({ links });
  return Response.json({ gameId: 'next' });
}

beforeEach(() => {
  vi.useFakeTimers();
  down = true;
  games = NONE;
  posts = [];
  friends = [{ id: 'f1', name: 'Noor' }];
  links = [];
  listStatus = 200;
  listDelay = 0;
  localStorage.setItem('milestones.botLevel', 'easy');
  vi.stubGlobal('fetch', server);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function SignedIn({ children }: { children: React.ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

async function show(page: React.ReactNode): Promise<void> {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createStatsClient()}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>{page}</SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  await wait(0);
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

async function press(name: string): Promise<void> {
  fireEvent.click(button(name));
  await wait(0);
}

async function comeBack(): Promise<void> {
  down = false;
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await wait(0);
}

describe('Home without a connection', () => {
  it('says so, and loads again when the browser is online', async () => {
    await show(<HomeScreen />);
    expect(screen.queryByText('No connection')).toBeNull();

    await wait(READ_LIMIT_MS);
    expect(screen.getByText('No connection')).toBeDefined();

    games = { ...NONE, open: [BOT_GAME] };
    await comeBack();
    expect(screen.queryByText('No connection')).toBeNull();
    expect(screen.getByRole('button', { name: /^Back to your game/ })).toBeDefined();
    expect(screen.getByText('212')).toBeDefined();
  });

  it('loads again by itself when the browser said nothing', async () => {
    await show(<HomeScreen />);
    await wait(READ_LIMIT_MS);
    down = false;
    await wait(READ_LIMIT_MS * 2);
    expect(screen.queryByText('No connection')).toBeNull();
    expect(screen.getByText('212')).toBeDefined();
  });

  it('lets Play the bot fail and be tapped again', async () => {
    await show(<HomeScreen />);
    await press('Play the bot');
    expect(button('Play the bot').disabled).toBe(true);

    await wait(CHANGE_LIMIT_MS);
    expect(screen.getByRole('alert').textContent).toBe(
      'No connection. Could not create the game. Try again.',
    );
    expect(button('Play the bot').disabled).toBe(false);
  });

  it('lets Play with friends fail and be tapped again', async () => {
    await show(<HomeScreen />);
    await press('Play with friends');
    await wait(READ_LIMIT_MS);
    expect(screen.getByRole('dialog').textContent).toContain(
      'No connection. Your friends did not load.',
    );
    await press('Cancel');
    expect(button('Play with friends').disabled).toBe(false);
  });

  it('lets Find an opponent fail and be tapped again', async () => {
    await show(<HomeScreen />);
    await press('Find an opponent');
    fireEvent.click(screen.getByRole('button', { name: /^Anytime/ }));
    await press('Search');
    await wait(CHANGE_LIMIT_MS);
    expect(screen.getByRole('alert').textContent).toBe(
      'No connection. Could not search. Try again.',
    );
    expect(button('Search').disabled).toBe(false);
  });
});

describe('a start of a game whose answer got lost', () => {
  async function lose(): Promise<void> {
    down = false;
    await show(<HomeScreen />);
    down = true;
    await press('Play the bot');
    await wait(CHANGE_LIMIT_MS);
    down = false;
  }

  it('says that a game may have been made before it makes another', async () => {
    await lose();
    games = { ...NONE, open: [BOT_GAME] };

    await press('Play the bot');
    expect(screen.getByRole('alert').textContent).toBe(MAY_HAVE_MADE);
    expect(posts).toEqual(['/api/games']);

    await press('Play the bot');
    expect(posts).toEqual(['/api/games', '/api/games']);
  });

  it('starts at once when no game was made', async () => {
    await lose();
    await press('Play the bot');
    expect(window.location.hash).toBe('#/game/next');
  });

  it('does not count a game that the player has opened', async () => {
    await lose();
    games = { ...NONE, open: [{ ...BOT_GAME, gameId: 'seen' }] };
    noteOpened('seen');
    await press('Play the bot');
    expect(window.location.hash).toBe('#/game/next');
  });

  it('does not say "No connection" when the list of games answers an error', async () => {
    await lose();
    listStatus = 500;
    await press('Play the bot');
    expect(screen.getByRole('alert').textContent).toBe('Could not create the game. Try again.');
    expect(posts).toEqual(['/api/games']);
  });

  it('gives the list of games and the start one limit of a change', async () => {
    await lose();
    listDelay = READ_LIMIT_MS - 1000;
    await press('Play the bot');
    down = true;
    await wait(CHANGE_LIMIT_MS);
    expect(posts).toEqual(['/api/games', '/api/games']);
    expect(button('Play the bot').disabled).toBe(false);
    expect(screen.getByRole('alert').textContent).toBe(
      'No connection. Could not create the game. Try again.',
    );
  });

  it('starts nothing while the list of games does not load', async () => {
    await lose();
    down = true;
    await press('Play the bot');
    await wait(READ_LIMIT_MS);
    expect(posts).toEqual(['/api/games']);
    expect(button('Play the bot').disabled).toBe(false);
  });

  it('says so before a live search opens', async () => {
    await lose();
    games = { ...NONE, open: [BOT_GAME] };
    await press('Find an opponent');
    await press('Search');
    expect(screen.getByRole('dialog').textContent).toContain(MAY_HAVE_MADE);
    expect(window.location.hash).not.toContain('#/search');

    await press('Search');
    expect(window.location.hash).toContain('#/search');
  });
});

const waitingSearch = { mode: 'express' as const, endsAt: 9 };

async function loseSearch(): Promise<void> {
  down = false;
  await show(<HomeScreen />);
  await press('Find an opponent');
  fireEvent.click(screen.getByRole('button', { name: /^Anytime/ }));
  down = true;
  await press('Search');
  await wait(CHANGE_LIMIT_MS);
  down = false;
  games = { ...NONE, searches: [waitingSearch] };
}

describe('a search whose answer got lost', () => {
  it('says so before a game against the bot starts', async () => {
    await loseSearch();
    await press('Cancel');
    await press('Play the bot');
    expect(screen.getByRole('alert').textContent).toBe(MAY_HAVE_MADE);
    expect(posts).toEqual(['/api/search']);

    await press('Play the bot');
    expect(posts).toEqual(['/api/search', '/api/games']);
  });

  it('asks again at once for the same search', async () => {
    await loseSearch();
    await press('Search');
    expect(posts).toEqual(['/api/search', '/api/search']);
  });

  it('says so in the sheet after a lost game against the bot', async () => {
    down = false;
    await show(<HomeScreen />);
    down = true;
    await press('Play the bot');
    await wait(CHANGE_LIMIT_MS);
    down = false;
    games = { ...NONE, open: [{ ...BOT_GAME, gameId: 'lost' }] };
    await press('Find an opponent');
    fireEvent.click(screen.getByRole('button', { name: /^Anytime/ }));
    await press('Search');
    expect(screen.getByRole('dialog').textContent).toContain(MAY_HAVE_MADE);
    expect(posts).toEqual(['/api/games']);
  });
});

describe('an invite that arrived, with its answer lost', () => {
  const invited: MyGames['open'][number] = {
    gameId: 'invited',
    mode: 'standard',
    openedAt: 1,
    pace: 'live',
    yourTurn: false,
    endsAt: 9,
    opponent: null,
    waits: 'invite',
  };

  async function loseInvite(): Promise<void> {
    friends = [
      { id: 'f1', name: 'Noor' },
      { id: 'f2', name: 'Ben' },
    ];
    down = false;
    await show(<HomeScreen />);
    await press('Play with friends');
    down = true;
    await press('Invite Noor');
    await wait(CHANGE_LIMIT_MS);
    down = false;
    games = { ...NONE, open: [invited] };
  }

  it.each([
    ['Play the bot', ['Cancel', 'Play the bot']],
    ['an invite to another friend', ['Invite Ben']],
  ])('says so before %s', async (_, steps) => {
    await loseInvite();
    for (const step of steps) await press(step);
    expect(screen.getByRole('alert').textContent).toBe(MAY_HAVE_MADE);
    expect(posts).toEqual(['/api/games']);

    await press(steps.at(-1)!);
    expect(posts).toEqual(['/api/games', '/api/games']);
  });
});

describe.each([
  ['an invite', ['Invite Noor'], 'Could not send the invite. Try again.'],
  ['a group', ['Noor', 'Ben', 'Invite 2 friends'], 'Could not create the game. Try again.'],
])('%s whose answer got lost', (_, steps, failure) => {
  it('says that a game may have been made before it makes another', async () => {
    friends = [
      { id: 'f1', name: 'Noor' },
      { id: 'f2', name: 'Ben' },
    ];
    down = false;
    await show(<HomeScreen />);
    fireEvent.click(screen.getByRole('button', { name: /^Milestones · Standard/ }));
    await press('Play with friends');
    for (const name of steps.slice(0, -1)) {
      fireEvent.click(screen.getByRole('checkbox', { name }));
    }
    const send = steps.at(-1)!;
    down = true;
    await press(send);
    await wait(CHANGE_LIMIT_MS);
    expect(screen.getByRole('alert').textContent).toBe(`No connection. ${failure}`);
    expect(button(send).disabled).toBe(false);

    down = false;
    // The friend has joined: the invite is not open anymore.
    const joined = { ...BOT_GAME, gameId: 'joined' };
    delete joined.bot;
    games = { ...NONE, open: [joined] };
    await press(send);
    expect(screen.getByRole('alert').textContent).toBe(MAY_HAVE_MADE);
    expect(posts).toEqual(['/api/games']);
  });
});

describe.each([
  ['My games', <GamesScreen key="games" />, 'Your games did not load.', 'No games yet'],
  ['Friends', <FriendsScreen key="friends" />, 'Your friends did not load.', 'Noor'],
  ['Stats', <ProfileScreen key="stats" />, null, 'Median turn time'],
  ['the blocked players', <Blocked key="blocked" />, 'Your blocked players did not load.', null],
])('%s without a connection', (_, page, failure, filled) => {
  it('fills by itself when the browser is online again', async () => {
    await show(page);
    await wait(READ_LIMIT_MS);
    if (failure !== null) expect(screen.getByText(failure)).toBeDefined();

    await comeBack();
    if (failure !== null) expect(screen.queryByText(failure)).toBeNull();
    if (filled !== null) expect(screen.getByText(filled)).toBeDefined();
  });
});

describe('Friends without a connection', () => {
  it('loads the friend links again when the browser is online again', async () => {
    links = [
      { id: 'l1', name: 'Chess club', madeAt: 1, endsAt: Date.now() + 86_400_000, joins: 0 },
    ];
    await show(<FriendsScreen />);
    await wait(READ_LIMIT_MS);
    expect(screen.queryByText('Chess club')).toBeNull();

    await comeBack();
    expect(screen.getByText('Chess club')).toBeDefined();
  });
});
