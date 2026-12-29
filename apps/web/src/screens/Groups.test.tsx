// A game for a group: inviting several friends, bots, the waiting room for both
// sides and how the screens name the game.

import { newGame, type PlayerIndex, viewFor } from '@milestones/engine';
import type { MyFriends, MyGames, ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakeGameClient } from '../data/game';
import { TOO_MANY_GAMES } from '../data/friendGame';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { GameScreen } from './GameScreen';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';
import { InvitedScreen } from './InvitedScreen';
import { ProfileScreen } from './ProfileScreen';
import { ResultView } from './ResultScreen';

const PLAYER = createFakeAccountClient().me().id;

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const FRIENDS: MyFriends = {
  friends: ['Ben', 'Mia', 'Noor', 'Sam', 'Lena', 'Kim'].map((name, index) => ({
    id: `f${index}`,
    name,
  })),
  requests: [],
};

const client = (overrides: Partial<StatsClient> = {}): StatsClient => ({
  ...createFakeStatsClient(),
  games: async () => NONE,
  friends: async () => FRIENDS,
  ...overrides,
});

class FakeSocket extends EventTarget {
  readyState = 1;
  sent: unknown[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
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

/** The bodies of the games that were asked for. */
let posted: unknown[] = [];

function SignedIn({ children }: { children: React.ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function show(element: React.ReactNode, stats = client()): Promise<void> {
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

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await pass();
};
const check = async (name: string) => {
  fireEvent.click(screen.getByRole('checkbox', { name }));
  await pass();
};
const choose = async (name: string, value: string) => {
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
  await pass();
};
const receive = async (message: ServerMessage) => {
  await act(async () => {
    socket.receive(message);
  });
};

type Room = Extract<ServerMessage, { type: 'room' }>;
type Seat = Room['seats'][number];

const person = (name: string, state: 'joined' | 'invited' = 'joined'): Seat => ({
  state,
  name,
  connected: state === 'joined',
});

const room = (change: Partial<Room> = {}): Room => ({
  type: 'room',
  gameId: 'g1',
  mode: 'standard',
  pace: 'live',
  size: 4,
  you: 0,
  host: 0,
  startsAt: null,
  revision: 3,
  seats: [person('Alex'), person('Ben', 'invited'), person('Mia', 'invited')],
  ...change,
});

/** The game page with the waiting room that the server sent. */
async function waitingRoom(message = room()): Promise<void> {
  await show(<GameScreen gameId="g1" playerId={PLAYER} name="Alex" socketFactory={factory} />);
  await receive({
    type: 'joined',
    seat: message.you,
    gameId: 'g1',
    opponentName: null,
  });
  await receive(message);
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  posted = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)));
      return Response.json({ gameId: 'g1' }, { status: 201 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('Play with friends', () => {
  const sheet = async (mode: RegExp) => {
    await show(<HomeScreen />);
    await press(mode);
    await press('Play with friends');
  };

  it('invites one friend with one tap, as a game of two', async () => {
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await show(<HomeScreen />, client({ sendInvite }));
    await press('Play with friends');

    await press('Invite Ben');

    expect(sendInvite).toHaveBeenCalledWith('express', 'f0', 'live', false);
    expect(posted).toEqual([]);
  });

  it('invites one checked friend as a game of two', async () => {
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await show(<HomeScreen />, client({ sendInvite }));
    await press('Play with friends');

    await check('Ben');
    expect(screen.queryByRole('button', { name: 'Invite Mia' })).toBeNull();
    await press('Invite Ben');

    expect(sendInvite).toHaveBeenCalledWith('express', 'f0', 'live', false);
    expect(posted).toEqual([]);
  });

  it('says who is here for a live game of more than two', async () => {
    await sheet(/^Milestones · Standard/);
    const two = 'You are both here. 60 seconds per turn.';
    const more = 'Everybody is here. 60 seconds per turn.';
    await check('Ben');
    expect(screen.getByText(two)).toBeDefined();

    await check('Mia');
    expect(screen.getByText(more)).toBeDefined();
    await check('Mia');
    expect(screen.getByText(two)).toBeDefined();

    await choose('Players by link', '3');
    expect(screen.getByText(more)).toBeDefined();
  });

  it('invites several to a group with a seat for each that the mode takes', async () => {
    await sheet(/^Milestones · Standard/);
    await check('Ben');
    await check('Mia');
    await check('Noor');

    await press('Invite 3 friends');

    expect(posted).toEqual([{ mode: 'standard', seats: 6, friendshipIds: ['f0', 'f1', 'f2'] }]);
    expect(location.hash).toBe('#/game/g1');
  });

  it.each([
    ['404', () => Response.json({}, { status: 404 }), 'One of them is not your friend anymore'],
    [
      '409 with an open invite',
      () => Response.json({ error: 'already-invited', gameId: 'g9' }, { status: 409 }),
      'You have an open invite with one of them already. Answer or cancel that one first.',
    ],
    ['another 409', () => Response.json({ error: 'full' }, { status: 409 }), TOO_MANY_GAMES],
    ['409 without a body', () => new Response(null, { status: 409 }), TOO_MANY_GAMES],
    ['400', () => Response.json({}, { status: 400 }), 'Could not create the game. Try again.'],
    ['500', () => new Response(null, { status: 500 }), 'Could not create the game. Try again.'],
    [
      'no answer',
      () => {
        throw new TypeError('offline');
      },
      'No connection. Could not create the game. Try again.',
    ],
  ])('says why no group was made after %s and can be used again', async (_case, answer, text) => {
    const request = vi.fn(async () => answer());
    vi.stubGlobal('fetch', request);
    await sheet(/^Milestones · Standard/);
    await check('Ben');
    await check('Mia');

    await press('Invite 2 friends');

    expect(screen.getByRole('alert').textContent).toBe(text);
    expect(location.hash).toBe('');
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Noor' }).disabled).toBe(false);
    expect(button('Share a link').disabled).toBe(false);
    expect(button('Cancel').disabled).toBe(false);

    await press('Invite 2 friends');
    expect(request).toHaveBeenCalledTimes(2);
  });

  describe.each([
    ['Anytime', { pace: 'relaxed' }, async () => press(/^Anytime/)],
    [
      'with Race on',
      { race: true },
      async () => {
        fireEvent.click(screen.getByRole('switch', { name: 'Race' }));
        await pass();
      },
    ],
  ])('a group %s', (_name, sent, turnOn) => {
    // The race switch is on Home, the pace in the sheet.
    const chooseIt = async () => {
      await show(<HomeScreen />);
      if ('race' in sent) await turnOn();
      await press(/^Milestones · Standard/);
      await press('Play with friends');
      if ('pace' in sent) await turnOn();
    };

    // The choices are stored on the device and outlive a test.
    afterEach(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage'));
    });

    it.each([2, 3])('is asked for by inviting %i friends', async (count) => {
      await chooseIt();
      for (const name of ['Ben', 'Mia', 'Noor'].slice(0, count)) await check(name);

      await press(`Invite ${count} friends`);

      expect(posted).toEqual([
        {
          mode: 'standard',
          seats: 6,
          friendshipIds: ['f0', 'f1', 'f2'].slice(0, count),
          ...sent,
        },
      ]);
    });

    it.each([3, 6])('is asked for by a link for %i players', async (players) => {
      await chooseIt();
      await choose('Players by link', String(players));

      await press('Share a link');

      expect(posted).toEqual([{ mode: 'standard', seats: players, ...sent }]);
    });
  });

  it('leaves a player who left while the group was made where they are', async () => {
    let answer = (): void => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer = () => {
              resolve(Response.json({ gameId: 'g1' }, { status: 201 }));
            };
          }),
      ),
    );
    await sheet(/^Milestones · Standard/);
    await check('Ben');
    await check('Mia');
    await press('Invite 2 friends');

    cleanup();
    answer();
    await pass();

    expect(location.hash).toBe('');
  });

  it('never offers more than 3 players of Express', async () => {
    await sheet(/^Milestones · Express/);
    await check('Ben');
    await check('Mia');

    expect(screen.getByText('Milestones · Express is for 2 or 3 players')).toBeDefined();
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Noor' }).disabled).toBe(true);
    const counts = within(screen.getByRole('combobox', { name: 'Players by link' }));
    expect(counts.getAllByRole('option').map((option) => option.textContent)).toEqual(['2', '3']);
  });

  it('shares a link for the chosen number of players', async () => {
    await sheet(/^Milestones · Flip/);
    await choose('Players by link', '4');
    await press('Share a link');

    expect(posted).toEqual([{ mode: 'flip', seats: 4 }]);
  });
});

describe('Play the bot', () => {
  it('takes one bot at first and more up to the limit of the mode', async () => {
    localStorage.setItem('milestones.botLevel', 'hard');
    await show(<HomeScreen />);
    const bots = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Bots:' });
    expect(bots.value).toBe('1');
    expect(within(bots).getAllByRole('option')).toHaveLength(2);

    await choose('Bots:', '2');
    await press('Play the bot');

    expect(posted).toEqual([{ mode: 'express', seats: 3, bots: ['hard', 'hard'] }]);
  });
});

describe('the waiting room', () => {
  it('shows the seats and lets the host take back, add a bot and share', async () => {
    await waitingRoom();

    const seats = within(screen.getByRole('list', { name: 'Seats' }))
      .getAllByRole('listitem')
      .map((seat) => seat.textContent);
    expect(seats).toHaveLength(4);
    expect(seats[1]).toContain('BenInvited');
    expect(seats[3]).toBe('Free seat');

    await press('Take back Mia');
    expect(socket.sent).toContainEqual({ type: 'removeSeat', seat: 2, revision: 3 });

    await choose('Level of the bot', 'easy');
    await press('Add Milo');
    expect(socket.sent).toContainEqual({ type: 'addBot', level: 'easy' });

    const share = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, share });
    await press('Share the link');
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining('from=Alex&with=Ben&with=Mia') as string,
      }),
    );
  });

  it.each([3, 4, 5, 6])(
    'says the turn time of a live game for %i players with free seats',
    async (size) => {
      await waitingRoom(room({ size, seats: [person('Alex'), person('Ben', 'invited')] }));

      expect(screen.getAllByText('Free seat')).toHaveLength(size - 2);
      expect(screen.getByRole('heading', { name: 'Waiting room' }).nextSibling?.textContent).toBe(
        'Milestones · Standard · Live · 60 seconds per turn',
      );
      expect(document.body.textContent).not.toContain('You are both here');
    },
  );

  it('says no turn time of an Anytime game', async () => {
    await waitingRoom(room({ pace: 'relaxed' }));

    expect(document.body.textContent).not.toContain('seconds per turn');
  });

  it('marks the bots, names the next one and removes one', async () => {
    const bot: Seat = { state: 'bot', name: 'Milo', connected: true, bot: true, level: 'hard' };
    await waitingRoom(room({ seats: [person('Alex'), bot] }));

    expect(screen.getByText('Bot · Hard')).toBeDefined();
    expect(button('Add Luna')).toBeDefined();
    await press('Remove Milo');
    expect(socket.sent).toContainEqual({ type: 'removeSeat', seat: 1, revision: 3 });
  });

  it('asks before it starts without who is invited, also after a last join', async () => {
    await waitingRoom();
    expect(button('Start').disabled).toBe(true);

    await receive(
      room({ seats: [person('Alex'), person('Ben', 'invited'), person('Mia', 'invited')] }),
    );
    await receive(room({ seats: [person('Alex'), person('Ben'), person('Mia', 'invited')] }));
    await press('Start');
    expect(screen.getByRole('dialog').textContent).toContain('Start without waiting for Mia?');

    await receive(room({ seats: [person('Alex'), person('Ben'), person('Mia')] }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await press('Start');

    expect(socket.sent).toContainEqual({ type: 'start' });
  });

  it('tells the others who starts the game and lets them leave only', async () => {
    await waitingRoom(room({ you: 1, seats: [person('Ana'), person('Alex')] }));

    expect(screen.getByText('Ana starts the game')).toBeDefined();
    expect(button('Leave')).toBeDefined();
    for (const name of ['Start', 'Share the link', /^Add/, /^Remove/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('says why somebody who was removed is out', async () => {
    await waitingRoom(room({ you: 1, seats: [person('Ana'), person('Alex')] }));
    await receive({ type: 'error', code: 'removed', message: 'You were removed' });

    expect(screen.getByRole('alert').textContent).toBe('You were removed');
    expect(screen.queryByRole('list', { name: 'Seats' })).toBeNull();
  });

  it('says why a blocked player cannot sit', async () => {
    await show(<GameScreen gameId="g1" playerId={PLAYER} name="Alex" socketFactory={factory} />);
    await receive({ type: 'error', code: 'room-full', message: 'This game is full' });

    expect(screen.getByRole('alert').textContent).toBe('This game is full');
  });
});

describe('how a group is named', () => {
  const games: MyGames = {
    ...NONE,
    open: [
      {
        gameId: 'g2',
        mode: 'standard',
        openedAt: 0,
        opponent: 'Ben, Mia, Noor, Sam',
        others: ['Ben', 'Mia', 'Noor', 'Sam'],
        turnName: 'Mia',
        pace: 'live',
        yourTurn: false,
        endsAt: null,
      },
    ],
    invites: [
      {
        gameId: 'inv',
        mode: 'standard',
        opponent: 'Ana',
        others: ['Ben', 'Mia'],
        endsAt: Date.now() + 60_000,
        pace: 'relaxed',
      },
    ],
    finished: [
      {
        gameId: 'done',
        mode: 'flip',
        endedAt: 0,
        won: true,
        endReason: 'completed',
        opponent: 'Milo',
        friend: 'none',
        bot: true,
        players: 4,
      },
    ],
  };

  it('names it on Home with whose turn it is, and says who is invited', async () => {
    await show(<HomeScreen />, client({ games: async () => games }));

    expect(button(/Back to your game with Ben, Mia and 2 more · Mia's turn/)).toBeDefined();
    expect(screen.getByText('Ana invites you to play with Ben and Mia')).toBeDefined();
  });

  it.each([
    ['as one person', 3, ['Mia, M.', 'Ben'], 'Mia, M., Ben', 'Mia, M. and Ben'],
    ['as one person among more', 4, ['Mia, M.'], 'Mia, M.', 'Mia, M. and 2 more'],
    // An answer without the array is read as before.
    ['by the joined names of an old answer', 3, undefined, 'Ben, Mia', 'Ben and Mia'],
  ])('names a finished game %s', async (_case, players, others, opponent, name) => {
    const finished: MyGames['finished'] = [
      {
        gameId: 'done',
        mode: 'flip',
        endedAt: 0,
        won: true,
        endReason: 'completed',
        friend: 'none',
        players,
        opponent,
        ...(others && { others }),
      },
    ];
    await show(<GamesScreen />, client({ games: async () => ({ ...NONE, finished }) }));

    expect(screen.getByRole('region', { name: 'Finished' }).textContent).toContain(
      `Won against ${name} ·`,
    );
  });

  it('names it on Games', async () => {
    await show(<GamesScreen />, client({ games: async () => games }));

    expect(screen.getByRole('button', { name: /Ben, Mia and 2 more.*Mia's turn/ })).toBeDefined();
    expect(screen.getByText(/Won against Milo and 2 more/)).toBeDefined();
  });

  it('says it on the page before a game by link', async () => {
    await show(
      <InvitedScreen
        gameId="g1"
        words={{ mode: 'standard', pace: 'relaxed', from: 'Ana', with: ['Ben', 'Mia'] }}
      />,
    );

    expect(screen.getByRole('heading').textContent).toBe(
      'Ana invites you to play with Ben and Mia',
    );
  });

  it('counts the games of a group in a line of their own on Stats', async () => {
    await show(<ProfileScreen />);

    expect(screen.getByText('With 3 or more players: 8 games · 3 wins')).toBeDefined();
  });
});

describe('the result of a group', () => {
  it('plays again with everybody', async () => {
    const game = createFakeGameClient('group-3-win');
    const rematch = vi.spyOn(game, 'rematch');
    await show(<ResultView client={game} />);

    await press('Play again');

    expect(rematch).toHaveBeenCalled();
  });

  // Your seat of the server is 2, so the others are not where the screen
  // lists them.
  const NAMES = ['Ben', 'Mia', 'Alex', 'Noor'];

  async function finished(
    gameId: string,
    stats: StatsClient,
    outOfView: number[] = [],
  ): Promise<void> {
    await show(
      <GameScreen gameId={gameId} playerId={PLAYER} name="Alex" socketFactory={factory} />,
      stats,
    );
    await receive({ type: 'joined', seat: 2, gameId, opponentName: null });
    const view = viewFor(newGame('standard', 'seed', 0, { players: 4 }), 2);
    await receive({
      type: 'state',
      view: {
        ...view,
        players: view.players.map((player, seat) =>
          outOfView.includes(seat) ? { ...player, out: true as const } : player,
        ),
      },
      seats: NAMES.map((name) => ({ name, connected: true })),
      deadline: null,
      seedHash: null,
    });
    await pass();
  }

  const over = async (left?: PlayerIndex[]) => {
    await receive({
      ...(left && { left }),
      type: 'gameOver',
      winner: 0,
      endReason: 'completed',
      seed: 'seed',
      rematchVotes: [false, false, false, false],
      rematchGameId: null,
      summary: {
        hands: 1,
        milestones: 0,
        penalty: 0,
        hits: 0,
        blocksPlayed: 0,
        blocksReceived: 0,
        timeouts: 0,
        drops: 0,
        reconnects: 0,
        turnMs: [],
      },
      startedAt: 0,
      endedAt: 60_000,
      handPenalties: [],
      places: [1, 2, 3, 4],
    });
    await pass();
  };

  it('marks as out who left, not who was not in the deciding hand', async () => {
    // Ben and Noor are not in the last hand, but only Noor left.
    await finished('decided', client(), [0, 3]);
    await over([3]);

    const rows = within(screen.getByRole('region', { name: 'Players' }));
    expect(rows.getAllByText(/· Out/).map((row) => row.textContent)).toEqual(['Noor · Out']);
  });

  describe.each([
    ['Ben', 0],
    ['Mia', 1],
    ['Noor', 3],
  ])('for %s at seat %i', (name, seat) => {
    it.each([
      ['the menu', async () => press('Game menu')],
      ['the result', async () => over()],
    ])('adds and blocks that player alone on %s', async (place, open) => {
      // This browser remembers a block, so each case has a game of its own.
      const gameId = `${name}-${place.replace(' ', '-')}`;
      const askFriend = vi.fn(async () => ({ ok: true as const, friend: 'asked' as const }));
      const block = vi.fn(async () => 'blocked' as const);
      await finished(gameId, client({ askFriend, block, friendStatus: async () => 'none' }));
      await open();

      await press(`Add ${name}`);
      expect(askFriend.mock.calls).toEqual([[gameId, seat]]);

      await press(`Block ${name}`);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Block/ }));
      await pass();
      expect(block.mock.calls).toEqual([[gameId, seat]]);
      expect(screen.getByText(`${name} is blocked`)).toBeDefined();
    });
  });
});
