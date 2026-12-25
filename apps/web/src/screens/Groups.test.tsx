// A game for a group: inviting several friends, bots, the waiting room for both
// sides and how the screens name the game.

import { newGame, viewFor } from '@milestones/engine';
import type { MyFriends, MyGames, ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakeGameClient } from '../data/game';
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

  it('invites several to a group with a seat for each that the mode takes', async () => {
    await sheet(/^Standard/);
    await check('Ben');
    await check('Mia');
    await check('Noor');

    await press('Invite 3 friends');

    expect(posted).toEqual([{ mode: 'standard', seats: 6, friendshipIds: ['f0', 'f1', 'f2'] }]);
    expect(location.hash).toBe('#/game/g1');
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
    await sheet(/^Standard/);
    await check('Ben');
    await check('Mia');
    await press('Invite 2 friends');

    cleanup();
    answer();
    await pass();

    expect(location.hash).toBe('');
  });

  it('never offers more than 3 players of Express', async () => {
    await sheet(/^Express/);
    await check('Ben');
    await check('Mia');

    expect(screen.getByText('Express is for 2 or 3 players')).toBeDefined();
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Noor' }).disabled).toBe(true);
    const counts = within(screen.getByRole('combobox', { name: 'Players by link' }));
    expect(counts.getAllByRole('option').map((option) => option.textContent)).toEqual(['2', '3']);
  });

  it('shares a link for the chosen number of players', async () => {
    await sheet(/^Flip/);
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

  async function finished(gameId: string, stats: StatsClient): Promise<void> {
    await show(
      <GameScreen gameId={gameId} playerId={PLAYER} name="Alex" socketFactory={factory} />,
      stats,
    );
    await receive({ type: 'joined', seat: 2, gameId, opponentName: null });
    const game = newGame('standard', 'seed', 0, { players: 4 });
    await receive({
      type: 'state',
      view: viewFor(game, 2),
      seats: NAMES.map((name) => ({ name, connected: true })),
      deadline: null,
      seedHash: null,
    });
    await pass();
  }

  const over = async () => {
    await receive({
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

  describe.each([
    ['Ben', 0],
    ['Mia', 1],
    ['Noor', 3],
  ])('for %s at seat %i', (name, seat) => {
    it.each([
      ['the menu', async () => press('Game menu')],
      ['the result', over],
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
