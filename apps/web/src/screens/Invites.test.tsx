import { newGame, viewFor } from '@milestones/engine';
import type { MyFriends, MyGames, ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { TOO_MANY_GAMES } from '../data/friendGame';
import { INVITE_TTL_MS, rememberInvite, sentInvite } from '../data/invite';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { raceSwitch } from '../data/race';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { FriendsScreen } from './FriendsScreen';
import { GameScreen } from './GameScreen';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';
import { ProfileScreen } from './ProfileScreen';
import { ResultScreen } from './ResultScreen';

const PLAYER = createFakeAccountClient().me().id;

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const invite = (): MyGames['invites'][number] => ({
  gameId: 'inv',
  mode: 'flip',
  opponent: 'Ana',
  endsAt: Date.now() + 60_000,
  pace: 'live',
});

const invited = (): MyGames => ({ ...NONE, invites: [invite()] });

const open = (count: number): MyGames['open'] =>
  Array.from({ length: count }, (_, index) => ({
    gameId: `open-${index}`,
    mode: 'flip',
    openedAt: Date.now(),
    opponent: 'Cas',
    pace: 'live',
    yourTurn: false,
    endsAt: null,
  }));

const BEN: MyFriends = { friends: [{ id: 'f1', name: 'Ben' }], requests: [] };

function client(overrides: Partial<StatsClient> = {}): StatsClient {
  return {
    ...createFakeStatsClient(),
    games: async () => NONE,
    friends: async () => BEN,
    ...overrides,
  };
}

class FakeSocket extends EventTarget {
  readyState = 1;
  send(): void {}
  close(): void {
    this.readyState = 3;
  }
  receive(message: ServerMessage): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
}

let socket: FakeSocket;
const factory = (): WebSocket => {
  socket = new FakeSocket();
  return socket as unknown as WebSocket;
};

function SignedIn({ children }: { children: React.ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

/** Lets the pending answers arrive and moves the clock on. */
const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function show(element: React.ReactNode, stats: StatsClient): Promise<void> {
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

const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await pass();
};

/** Checks Ben, unless he is checked already, and invites him. */
const inviteBen = async () => {
  // Friends invites one by one, without a check.
  const box = screen.queryByRole<HTMLInputElement>('checkbox', { name: /^Ben/ });
  if (box && !box.checked) fireEvent.click(box);
  await press('Invite Ben');
};

const game = (stats: StatsClient) =>
  show(<GameScreen gameId="g1" playerId={PLAYER} name="Alex" socketFactory={factory} />, stats);

const sent = (endsAt = Date.now() + INVITE_TTL_MS) =>
  rememberInvite(PLAYER, {
    gameId: 'g1',
    friendshipId: 'f1',
    name: 'Ben',
    mode: 'flip',
    endsAt,
  });

const receive = async (message: ServerMessage) => {
  await act(async () => {
    socket.receive(message);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  raceSwitch.set(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.title = '';
});

describe('the choice behind Play with friends', () => {
  it('lists the friends and invites one to the selected mode', async () => {
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await show(<HomeScreen />, client({ sendInvite }));

    await press('Play with friends');
    const sheet = screen.getByRole('dialog', { name: 'Play Milestones · Express with friends' });
    expect(within(sheet).getByText('Ben')).toBeDefined();
    expect(within(sheet).getByRole('button', { name: 'Share a link' })).toBeDefined();
    await inviteBen();

    expect(sendInvite).toHaveBeenCalledWith('express', 'f1', 'live', false);
    expect(window.location.hash).toBe('#/game/g1');
    expect(sentInvite(PLAYER, 'g1')).toMatchObject({ name: 'Ben', mode: 'express' });
  });

  it.each([
    ['without friends', 201, '#/game/linked'],
    ['with Share a link', 201, '#/game/linked'],
  ])('creates a game for the link %s', async (how, status, hash) => {
    const fetch = vi.fn(async () => Response.json({ gameId: 'linked' }, { status }));
    vi.stubGlobal('fetch', fetch);
    const friends = how === 'without friends' ? { friends: [], requests: [] } : BEN;
    await show(<HomeScreen />, client({ friends: async () => friends }));

    await press('Play with friends');
    await press('Share a link');

    expect(window.location.hash).toBe(hash);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/games'),
      expect.objectContaining({ body: JSON.stringify({ mode: 'express' }) }),
    );
  });

  it.each([
    [{ reason: 'too-many-games' }, TOO_MANY_GAMES],
    [{ reason: 'not-a-friend' }, 'Ben is not your friend anymore'],
    [{ reason: 'failed' }, 'Could not send the invite. Try again.'],
  ] as const)('says why no invite went out: %o', async (result, text) => {
    await show(<HomeScreen />, client({ sendInvite: async () => ({ ok: false, ...result }) }));

    await press('Play with friends');
    await inviteBen();

    expect(screen.getByRole('alert').textContent).toBe(text);
    expect(window.location.hash).toBe('');
  });

  it.each([
    ['says that the friend asked first', invited(), ''],
    ['opens the own open invite', NONE, '#/game/inv'],
  ])('with an open invite, %s', async (_, games, hash) => {
    const sendInvite = async () => ({
      ok: false as const,
      reason: 'already-invited' as const,
      gameId: 'inv',
    });
    await show(<HomeScreen />, client({ sendInvite, games: async () => games }));

    await press('Play with friends');
    await inviteBen();

    expect(window.location.hash).toBe(hash);
    expect(screen.queryByText('Ben invites you already. Answer that invite first.') !== null).toBe(
      hash === '',
    );
  });
});

describe('an open invite that keeps its own race option', () => {
  const sendInvite = async () => ({
    ok: false as const,
    reason: 'already-invited' as const,
    gameId: 'inv',
  });

  it.each([
    ['remembered', false, true],
    ['remembered', true, false],
    ['listed', false, true],
    ['listed', true, false],
  ])('from the %s invite: race %s, switch %s', async (source, race, switched) => {
    raceSwitch.set(switched);
    const own = { ...(race && { race: true as const }) };
    const endsAt = Date.now() + 60_000;
    if (source === 'remembered') {
      rememberInvite(PLAYER, {
        gameId: 'inv',
        friendshipId: 'f1',
        name: 'Ben',
        mode: 'express',
        endsAt,
        ...own,
      });
    }
    const listed = { ...open(1)[0]!, gameId: 'inv', endsAt, ...own };
    const games = source === 'listed' ? { ...NONE, open: [listed] } : NONE;
    await show(<HomeScreen />, client({ sendInvite, games: async () => games }));

    await press('Play with friends');
    await inviteBen();

    expect(window.location.hash).toBe('#/game/inv');
    expect(sentInvite(PLAYER, 'inv')?.race === true).toBe(race);
  });
});

describe('the two ways to play', () => {
  const NOBODY: MyFriends = { friends: [], requests: [] };
  const marked = (name: string) =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

  it.each([
    ['with friends', async () => BEN, 'Ben'],
    [
      'without friends',
      async () => NOBODY,
      'No friends yet. Share a link, or invite a friend on the Friends page',
    ],
    [
      'after a failed load',
      async (): Promise<MyFriends> => {
        throw new Error('offline');
      },
      'Your friends did not load.',
    ],
  ])('show %s', async (_, friends, text) => {
    await show(<HomeScreen />, client({ friends }));

    await press('Play with friends');

    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText(text)).toBeDefined();
    expect(within(sheet).getByText('You are both here. 60 seconds per turn.')).toBeDefined();
    expect(within(sheet).getByText('Play when it suits you. Up to 3 days per turn.')).toBeDefined();
    expect(marked('Live')).toBe(true);
    expect(marked('Anytime')).toBe(false);
    expect(within(sheet).getByRole('button', { name: 'Share a link' })).toBeDefined();
  });

  it('leads to the Friends page without friends', async () => {
    await show(<HomeScreen />, client({ friends: async () => NOBODY }));

    await press('Play with friends');
    await press('Friends page');

    expect(window.location.hash).toBe('#/friends');
  });

  it('creates a game over several days by link', async () => {
    const fetch = vi.fn(async () => Response.json({ gameId: 'linked' }, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    await show(<HomeScreen />, client());

    await press('Play with friends');
    await press('Anytime');
    await press('Share a link');

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/games'),
      expect.objectContaining({ body: JSON.stringify({ mode: 'express', pace: 'relaxed' }) }),
    );
    expect(window.location.hash).toBe('#/game/linked');
  });

  it('remember the last choice, also for Friends', async () => {
    await show(<HomeScreen />, client());
    await press('Play with friends');
    await press('Anytime');
    cleanup();

    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await show(<FriendsScreen />, client({ sendInvite }));
    await inviteBen();

    expect(marked('Anytime')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /^Standard/ }));
    await press('Send invite');
    expect(sendInvite).toHaveBeenCalledWith('standard', 'f1', 'relaxed', false);
  });

  it('can be chosen with blocked storage', async () => {
    const { getItem, setItem } = Storage.prototype;
    const refuse = (key: string) => {
      if (key === 'milestones.pace') throw new Error('blocked');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      refuse(key);
      return getItem.call(this, key);
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      refuse(key);
      setItem.call(this, key, value);
    });
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await show(<FriendsScreen />, client({ sendInvite }));
    await inviteBen();

    await press('Anytime');
    expect(marked('Anytime')).toBe(true);
    await press('Live');
    fireEvent.click(screen.getByRole('radio', { name: /^Flip/ }));
    await press('Send invite');

    expect(sendInvite).toHaveBeenCalledWith('flip', 'f1', 'live', false);
  });
});

describe('the waiting page of a link', () => {
  it.each([
    ['says that a game over several days waits', true as const, false, 'Anytime'],
    [
      'names the mode of a game over several days',
      true as const,
      true,
      'Milestones · Express · Anytime',
    ],
    ['says nothing of days for a live game', undefined, false, undefined],
  ])('%s', async (_, relaxed, listed, tag) => {
    const games = listed
      ? [{ ...open(1)[0]!, gameId: 'g1', mode: 'express' as const, pace: 'relaxed' as const }]
      : [];
    await game(client({ games: async () => ({ ...NONE, open: games }) }));

    await receive({
      type: 'joined',
      seat: 0,
      gameId: 'g1',
      opponentName: null,
      ...(relaxed && { relaxed }),
    });

    expect(screen.getByRole('heading', { name: 'Waiting for your friend' })).toBeDefined();
    const line = 'The link works for 7 days. You can leave, your game waits here.';
    expect(screen.queryByText(line) !== null).toBe(relaxed === true);
    expect(screen.queryByText('Anytime')?.parentElement?.textContent).toBe(tag);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Home' })).toBeDefined();
  });

  it('offers no Cancel before the server gave this player a seat', async () => {
    await game(client());

    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('keeps the link when the player says so', async () => {
    const endInvite = vi.fn(async () => 'ended' as const);
    await game(client({ endInvite }));
    await receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: null });

    await press('Cancel');
    expect(screen.getByRole('dialog').textContent).toContain(
      'Stop this game? The link no longer works.',
    );
    await press('Keep it');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(endInvite).not.toHaveBeenCalled();
  });

  it.each([
    ['ended' as const, '#/', false],
    ['failed' as const, '#/game/g1', true],
  ])('takes back a link after asking once: %s', async (result, hash, failed) => {
    history.replaceState(null, '', '/#/game/g1');
    const endInvite = vi.fn(async () => result);
    await game(client({ endInvite }));
    await receive({
      type: 'joined',
      seat: 0,
      gameId: 'g1',
      opponentName: null,
      relaxed: true,
    });

    await press('Cancel');
    await press('Stop game');

    expect(endInvite).toHaveBeenCalledWith('g1');
    expect(window.location.hash).toBe(hash);
    expect(screen.queryByText('Could not cancel. Try again.') !== null).toBe(failed);
  });
});

describe('a request from the choice that is on its way', () => {
  it('keeps the sheet open', async () => {
    await show(<HomeScreen />, client({ sendInvite: () => new Promise(() => {}) }));

    await press('Play with friends');
    await inviteBen();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  it('remembers an invite that goes out after the player left', async () => {
    let answer = (): void => {};
    const sendInvite = () =>
      new Promise<{ ok: true; gameId: string }>((resolve) => {
        answer = () => resolve({ ok: true, gameId: 'g1' });
      });
    await show(<HomeScreen />, client({ sendInvite }));

    await press('Play with friends');
    await inviteBen();
    cleanup();
    answer();
    await pass();

    expect(sentInvite(PLAYER, 'g1')).toMatchObject({ name: 'Ben' });
    expect(window.location.hash).toBe('');
  });

  it('gives way to the error of the link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 500 })),
    );
    const sendInvite = async () => ({ ok: false as const, reason: 'not-a-friend' as const });
    await show(<HomeScreen />, client({ sendInvite }));

    await press('Play with friends');
    await inviteBen();
    await press('Share a link');

    expect(screen.getByRole('alert').textContent).toBe('Could not create the game. Try again.');
  });
});

describe('Friends', () => {
  it('asks for the game and version and invites', async () => {
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await show(<FriendsScreen />, client({ sendInvite }));

    await inviteBen();
    fireEvent.click(screen.getByRole('radio', { name: /^Standard/ }));
    await press('Send invite');

    expect(sendInvite).toHaveBeenCalledWith('standard', 'f1', 'live', false);
    expect(window.location.hash).toBe('#/game/g1');
  });

  it.each([
    ['Cancel', () => press('Cancel')],
    [
      'Escape',
      async () => {
        fireEvent.keyDown(document, { key: 'Escape' });
        await pass();
      },
    ],
  ])('closes the invite on %s without sending it', async (_, close) => {
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await show(<FriendsScreen />, client({ sendInvite }));
    await inviteBen();

    await close();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sendInvite).not.toHaveBeenCalled();
  });

  it('keeps the invite open while it is on its way', async () => {
    await show(<FriendsScreen />, client({ sendInvite: () => new Promise(() => {}) }));
    await inviteBen();
    await press('Send invite');

    fireEvent.keyDown(document, { key: 'Escape' });
    await pass();

    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('an invite that waits', () => {
  const screens: [string, React.ReactNode][] = [
    ['Home', <HomeScreen />],
    ['Games', <GamesScreen />],
    ['Stats', <ProfileScreen />],
    ['Friends', <FriendsScreen />],
    ['the result', <ResultScreen scene="standard-win" />],
  ];

  it.each(screens)('shows on %s, and Play opens the game', async (_, element) => {
    await show(element, client({ games: async () => invited() }));

    const region = screen.getByText('Ana invites you').closest('[role="status"]') as HTMLElement;
    expect(region.textContent).toContain('Milestones · Flip');
    expect(within(region).getByRole('button', { name: 'No thanks' })).toBeDefined();
    fireEvent.click(within(region).getByRole('button', { name: 'Play' }));

    expect(window.location.hash).toBe('#/game/inv');
  });

  it('comes before rematch and friend requests', async () => {
    const games: MyGames = {
      ...invited(),
      rematches: [{ ...invite(), gameId: 'done', opponent: 'Cas' }],
      friendRequests: [{ id: 'r', name: 'Dee' }],
    };
    await show(<HomeScreen />, client({ games: async () => games }));

    const region = screen.getByText('Ana invites you').closest('[role="status"]');
    expect(region?.textContent).toMatch(
      /Ana invites you.*Cas wants a rematch.*Dee wants to be friends/,
    );
  });

  it('goes away on No thanks', async () => {
    const endInvite = vi.fn(async () => 'ended' as const);
    await show(<HomeScreen />, client({ games: async () => invited(), endInvite }));

    await press('No thanks');

    expect(endInvite).toHaveBeenCalledWith('inv');
    expect(screen.queryByText('Ana invites you')).toBeNull();
  });

  it('stays at the limit of open games, and says so', async () => {
    await show(<HomeScreen />, client({ games: async () => ({ ...invited(), open: open(5) }) }));

    await press('Play');

    expect(screen.getByText(TOO_MANY_GAMES)).toBeDefined();
    expect(screen.getByText('Ana invites you')).toBeDefined();
    expect(window.location.hash).toBe('');
  });

  const searches = [{ mode: 'flip' as const, endsAt: Date.now() + 1000 }];

  it('counts a waiting search toward the limit', async () => {
    const games = async () => ({ ...invited(), open: open(4), searches });
    await show(<HomeScreen />, client({ games }));

    await press('Play');

    expect(screen.getByText(TOO_MANY_GAMES)).toBeDefined();
    expect(window.location.hash).toBe('');
  });

  it('opens the game just below the limit', async () => {
    const games = async () => ({ ...invited(), open: open(3), searches });
    await show(<HomeScreen />, client({ games }));

    await press('Play');

    expect(window.location.hash).toBe('#/game/inv');
  });

  it('counts in the title of the tab, with the rematch requests', async () => {
    const games = vi.fn(async (): Promise<MyGames> => invited());
    await show(<HomeScreen />, client({ games }));
    expect(document.title).toBe('(1) Milestones');

    games.mockResolvedValue({ ...invited(), rematches: [invite()] });
    await pass(10_000);
    expect(document.title).toBe('(2) Milestones');

    games.mockResolvedValue(NONE);
    await pass(10_000);
    expect(document.title).toBe('Milestones');
  });

  it.each([
    ['live', 'Ana invites you · Milestones · Flip'],
    ['relaxed', 'Ana invites you · Milestones · Flip · Anytime'],
  ] as const)('is one line in a running game, without buttons (%s)', async (pace, text) => {
    await game(client({ games: async () => ({ ...NONE, invites: [{ ...invite(), pace }] }) }));
    await receive({
      type: 'state',
      view: viewFor(newGame('standard', 'seed', 0), 0),
      seats: [
        { name: 'Alex', connected: true },
        { name: 'Cas', connected: true },
      ],
      deadline: null,
      seedHash: null,
    });
    await pass();

    const line = screen.getByText(/^Ana invites you/);
    expect(line.textContent).toBe(text);
    expect(within(line).queryByRole('button')).toBeNull();
    expect(document.title).toBe('(1) Milestones');
  });
});

describe('the wait for an invited friend', () => {
  it('names the friend and counts down, without a link', async () => {
    sent();
    await game(client());

    expect(screen.getByRole('heading').textContent).toBe('Waiting for Ben.');
    expect(screen.getByText('Ben sees your invite in Milestones.')).toBeDefined();
    expect(screen.getByText('10:00 left')).toBeDefined();
    await pass(61_000);
    expect(screen.getByText('8:59 left')).toBeDefined();
    expect(screen.queryByText(/#\/game\//)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
  });

  it.each([
    ['for an invited friend', true],
    ['with a link', false],
  ])('shows an invite of another player %s', async (_, invitedFriend) => {
    if (invitedFriend) sent();
    const games: MyGames = { ...NONE, invites: [invite(), { ...invite(), gameId: 'g1' }] };
    await game(client({ games: async () => games }));
    if (!invitedFriend) {
      await receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: null });
    }

    // Only the other game: this page takes up the invite to its own.
    expect(screen.getAllByText('Ana invites you')).toHaveLength(1);
    await press('Play');
    expect(window.location.hash).toBe('#/game/inv');
  });

  it('keeps why the room was gone when the time is over later', async () => {
    sent(Date.now() + 15_000);
    await game(client());
    await receive({ type: 'error', code: 'expired', message: 'This game is over' });

    await pass(30_000);

    expect(screen.getByRole('alert').textContent).toBe('Ben cannot play now');
  });

  it('takes the invite back on Cancel', async () => {
    sent();
    const endInvite = vi.fn(async () => 'ended' as const);
    await game(client({ endInvite }));

    await press('Cancel');

    expect(endInvite).toHaveBeenCalledWith('g1');
    expect(window.location.hash).toBe('#/');
    expect(sentInvite(PLAYER, 'g1')).toBeNull();
  });

  it('says when Cancel was not sent', async () => {
    sent();
    await game(client({ endInvite: async () => 'failed' }));

    await press('Cancel');

    expect(screen.getByText('Could not cancel. Try again.')).toBeDefined();
  });

  it.each([
    ['invite-declined', 'Ben cannot play now'],
    ['invite-expired', 'Ben did not answer'],
  ] as const)('after %s says so, and invites again', async (code, text) => {
    sent();
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g2' }));
    await game(client({ sendInvite }));

    await receive({ type: 'error', code, message: 'server text' });

    expect(screen.getByRole('alert').textContent).toBe(text);
    expect(screen.getByRole('button', { name: 'Home' })).toBeDefined();
    await press('Invite Ben again');
    expect(sendInvite).toHaveBeenCalledWith('flip', 'f1', 'live', false);
    expect(window.location.hash).toBe('#/game/g2');
  });

  it('does not offer to invite again to a mode that it does not know', async () => {
    rememberInvite(PLAYER, {
      gameId: 'g1',
      friendshipId: 'f1',
      name: 'Ben',
      mode: 'later',
      endsAt: Date.now() + INVITE_TTL_MS,
    });
    await game(client());

    await receive({ type: 'error', code: 'invite-declined', message: 'server text' });

    expect(screen.getByRole('alert').textContent).toBe('Ben cannot play now');
    expect(screen.queryByRole('button', { name: 'Invite Ben again' })).toBeNull();
  });

  it('invites again to a race', async () => {
    rememberInvite(PLAYER, {
      gameId: 'g1',
      friendshipId: 'f1',
      name: 'Ben',
      mode: 'flip',
      race: true,
      endsAt: Date.now() + INVITE_TTL_MS,
    });
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g2' }));
    await game(client({ sendInvite }));

    await receive({ type: 'error', code: 'invite-declined', message: 'server text' });
    await press('Invite Ben again');

    expect(sendInvite).toHaveBeenCalledWith('flip', 'f1', 'live', true);
  });

  it('names an Anytime race in one line while it waits', async () => {
    rememberInvite(PLAYER, {
      gameId: 'g1',
      friendshipId: 'f1',
      name: 'Ben',
      mode: 'flip',
      race: true,
      pace: 'relaxed',
      endsAt: Date.now() + INVITE_TTL_MS,
    });
    await game(client());

    expect(screen.getByText('Anytime').parentElement?.textContent).toBe(
      'Milestones · Flip · Race · Anytime',
    );
    expect(screen.queryByText('Milestones · Flip · Race')).toBeNull();
  });

  it.each(['live', 'relaxed'] as const)('tags a %s invite that is over', async (pace) => {
    rememberInvite(PLAYER, {
      gameId: 'g1',
      friendshipId: 'f1',
      name: 'Ben',
      mode: 'flip',
      pace,
      endsAt: Date.now() + INVITE_TTL_MS,
    });
    await game(client());

    await receive({ type: 'error', code: 'invite-declined', message: 'server text' });

    expect(screen.getByRole('alert').textContent).toBe('Ben cannot play now');
    expect(screen.queryByText('Anytime') !== null).toBe(pace === 'relaxed');
  });

  it.each([
    [60_000, 'Ben cannot play now'],
    [-1, 'Ben did not answer'],
  ])('tells from the time left (%i ms) why the room is gone', async (left, text) => {
    sent(Date.now() + left);
    await game(client());

    await receive({ type: 'error', code: 'expired', message: 'This game is over' });

    expect(screen.getByRole('alert').textContent).toBe(text);
  });
});
