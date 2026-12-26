import { newGame, viewFor } from '@milestones/engine';
import type { MyGames, ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { dropResign, keptResigns } from '../data/keptResign';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider, type StatsClient } from '../data/stats';
import { FakeSocket } from '../data/test-socket';
import { GameScreen } from './GameScreen';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';
import { KeptResigns } from './KeptResigns';

const NO_CONNECTION = 'No connection. Trying again…';
const RESIGNING = 'You resign as soon as the connection is back';
const LIVE_NOTE = 'You can come back. The clock of your turn goes on.';
const WAITING_NOTE = 'You can leave, your game waits here.';

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;
const factory = (url: string): WebSocket => {
  sockets.push(new FakeSocket(url));
  return socket() as unknown as WebSocket;
};

const joined: ServerMessage = { type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Ben' };

function state(options: { bot?: boolean; status?: 'finished'; step?: 'play' } = {}): ServerMessage {
  const view = viewFor(newGame('standard', 'seed', 0), 0);
  return {
    type: 'state',
    view: {
      ...view,
      ...(options.status && { status: options.status }),
      ...(options.step && { step: options.step }),
    },
    seats: [
      { name: 'Ana', connected: true },
      { name: 'Ben', connected: true, ...(options.bot && { bot: true }) },
    ],
    deadline: null,
    seedHash: null,
  };
}

const over: ServerMessage = {
  type: 'gameOver',
  winner: 0,
  endReason: 'resign',
  seed: 'seed',
  rematchVotes: [false, false],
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
  endedAt: 0,
  handPenalties: [[0, 20]],
};

function renderIn(element: ReactElement, stats: Partial<StatsClient> = {}) {
  return render(element, {
    wrapper: ({ children }) => (
      <PlayerProvider client={createFakePlayerClient()}>
        <StatsProvider client={{ ...createFakeStatsClient(), ...stats }}>{children}</StatsProvider>
      </PlayerProvider>
    ),
  });
}

const open = () =>
  renderIn(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);

function server(...messages: ServerMessage[]): void {
  act(() => {
    for (const message of messages) socket().receive(message);
  });
}

function connect(...messages: ServerMessage[]): void {
  act(() => {
    socket().open();
  });
  server(joined, ...messages);
}

const pass = (ms: number): Promise<unknown> => act(() => vi.advanceTimersByTimeAsync(ms));

function lose(): void {
  act(() => {
    socket().drop();
  });
}

async function comeBack(...messages: ServerMessage[]): Promise<void> {
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  connect(...messages);
  await pass(0);
}

const button = (name: string | RegExp) => screen.queryByRole<HTMLButtonElement>('button', { name });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

function resign(): void {
  press('Game menu');
  press('Resign');
  press('Resign');
}

const resigns = (): unknown[] =>
  sockets.flatMap((each) =>
    each.sent.filter((message) => (message as { type?: string }).type === 'resign'),
  );

beforeEach(() => {
  sockets = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

describe('the menu', () => {
  it.each([
    ['a live game', {}, LIVE_NOTE],
    ['a game against the bot', { bot: true }, WAITING_NOTE],
  ])('leads Home from %s, with and without a connection', async (_, options, note) => {
    open();
    connect(state(options));
    press('Game menu');
    expect(screen.getByText(note)).toBeDefined();
    lose();
    await pass(1000);
    expect(screen.getByText(note)).toBeDefined();
    expect(screen.getAllByRole('button', { name: 'Home' })).toHaveLength(2);
    location.hash = '#/game/g1';
    fireEvent.click(screen.getAllByRole('button', { name: 'Home' })[0]!);
    expect(location.hash).toBe('#/');
  });
});

describe('the banner', () => {
  it('shows nothing for an interruption of less than a second', async () => {
    open();
    connect(state());
    lose();
    await pass(900);
    expect(screen.queryByText(NO_CONNECTION)).toBeNull();
    await comeBack(state());
    await pass(1000);
    expect(screen.queryByText(NO_CONNECTION)).toBeNull();
    expect(screen.queryByText('You are back')).toBeNull();
  });

  it('offers Try now and Home after a second, and says that you are back', async () => {
    open();
    connect(state());
    lose();
    await pass(1000);
    expect(screen.getByText(NO_CONNECTION).getAttribute('role')).toBe('status');
    expect(button('Home')).not.toBeNull();
    const made = sockets.length;
    press('Try now');
    expect(sockets.length).toBe(made + 1);
    connect(state());
    expect(screen.getByText('You are back')).toBeDefined();
    await pass(2000);
    expect(screen.queryByText('You are back')).toBeNull();
  });
});

describe('the table without a connection', () => {
  it('disables what needs the server, and still selects cards', async () => {
    open();
    connect(state());
    const pile = () => button(/^Draw pile/)!;
    expect(pile().disabled).toBe(false);
    lose();
    await pass(1000);
    expect(pile().disabled).toBe(true);
    expect(button(/^Discard pile/)!.disabled).toBe(true);
    expect(button('Lay down')!.disabled).toBe(true);
    expect(button('Discard')!.disabled).toBe(true);
    expect(button(/^Sorted by/)!.disabled).toBe(false);
  });

  it('disables Lay down and Discard in the play step', async () => {
    open();
    connect(state({ step: 'play' }));
    expect(button('Lay down')!.disabled).toBe(false);
    lose();
    await pass(1000);
    const card = screen
      .getByRole('group', { name: 'Your hand' })
      .querySelector<HTMLButtonElement>('button')!;
    fireEvent.click(card);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(button('Lay down')!.disabled).toBe(true);
    expect(button(/^Discard(?! pile)/)!.disabled).toBe(true);
  });
});

describe('a resignation without a connection', () => {
  async function resignOffline() {
    const page = open();
    connect(state());
    lose();
    resign();
    return page;
  }

  it('is said at once and sent once when the connection is back', async () => {
    await resignOffline();
    expect(screen.getByText(RESIGNING)).toBeDefined();
    expect(resigns()).toEqual([]);
    await comeBack(state());
    server(state());
    expect(resigns()).toHaveLength(1);
    server(over);
    expect(keptResigns('p1')).toEqual([]);
  });

  it('can be undone', async () => {
    await resignOffline();
    press('Undo');
    await comeBack(state());
    expect(resigns()).toEqual([]);
  });

  it('gets no line about a lost move once it is undone', async () => {
    open();
    connect(state());
    resign();
    lose();
    await pass(1000);
    press('Undo');
    await comeBack(state());
    expect(screen.queryByText(/Your last move did not arrive/)).toBeNull();
    expect(resigns()).toHaveLength(1);
  });

  it('can be undone after Home when the list of games does not load', async () => {
    const { id } = (await createFakePlayerClient().me())!;
    const screenOfGame = () =>
      renderIn(<GameScreen gameId="g1" playerId={id} name="Ana" socketFactory={factory} />);
    const page = screenOfGame();
    connect(state());
    lose();
    resign();
    page.unmount();
    const home = renderIn(
      <AccountProvider client={createFakeAccountClient()}>
        <HomeScreen />
      </AccountProvider>,
      { games: () => Promise.reject(new TypeError('offline')) },
    );
    await pass(0);
    press(/Resigns when you are online/);
    expect(location.hash).toBe('#/game/g1');
    home.unmount();
    screenOfGame();
    await pass(3000);
    press('Undo');
    await comeBack(state());
    expect(resigns()).toEqual([]);
    expect(keptResigns(id)).toEqual([]);
  });

  it('is kept when the storage is full', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await resignOffline();
    expect(keptResigns('p1')).toEqual(['g1']);
    await comeBack(state());
    expect(resigns()).toHaveLength(1);
    server(over);
    expect(keptResigns('p1')).toEqual([]);
  });

  it('is dropped when the game ended meanwhile', async () => {
    await resignOffline();
    await comeBack(state({ status: 'finished' }), over);
    expect(resigns()).toEqual([]);
    expect(keptResigns('p1')).toEqual([]);
  });

  it('is sent in the background after the player left the game', async () => {
    const page = await resignOffline();
    page.unmount();
    expect(keptResigns('p1')).toEqual(['g1']);
    renderIn(<KeptResigns playerId="p1" openGameId={null} socketFactory={factory} />);
    await pass(0);
    connect(state());
    expect(resigns()).toHaveLength(1);
    server(state({ status: 'finished' }));
    await pass(0);
    expect(keptResigns('p1')).toEqual([]);
    expect(socket().readyState).toBe(3);
  });

  it('is left to the screen of the game while that is open', async () => {
    await resignOffline();
    const made = sockets.length;
    renderIn(<KeptResigns playerId="p1" openGameId="g1" socketFactory={factory} />);
    await pass(0);
    expect(sockets.length).toBe(made);
  });

  it('is forgotten after a day', async () => {
    await resignOffline();
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    expect(keptResigns('p1')).toEqual([]);
    expect(localStorage.length).toBe(0);
    await comeBack(state());
    expect(resigns()).toEqual([]);
  });
});

describe('the lists of games', () => {
  const games: MyGames = {
    open: [
      {
        gameId: 'g1',
        mode: 'standard',
        openedAt: 0,
        opponent: 'Ben',
        pace: 'live',
        yourTurn: true,
        endsAt: null,
      },
    ],
    finished: [],
    rematches: [],
    friendRequests: [],
    invites: [],
    searches: [],
  };

  it.each([
    ['Home', <HomeScreen key="home" />],
    ['My games', <GamesScreen key="games" />],
  ])('say on %s that a game resigns later', async (_, element) => {
    let loads = 0;
    const { id } = (await createFakePlayerClient().me())!;
    localStorage.setItem(`milestones.resign.${id}.g1`, String(Date.now()));
    renderIn(<AccountProvider client={createFakeAccountClient()}>{element}</AccountProvider>, {
      games: async () => (loads++ === 0 ? games : { ...games, open: [] }),
    });
    await pass(0);
    expect(screen.getByText(/Resigns when you are online/)).toBeDefined();
    act(() => {
      dropResign(id, 'g1');
    });
    await pass(0);
    expect(screen.queryByText(/Back to your game|Your turn|Ben/)).toBeNull();
  });
});

describe('a page that stopped following the game', () => {
  it('says so, leads Home and disables what it cannot send', () => {
    open();
    connect(state());
    act(() => {
      socket().drop(4000);
    });
    expect(screen.getByText('This game stopped on this page')).toBeDefined();
    expect(button('Home')).not.toBeNull();
    expect(button('Try now')).toBeNull();
    expect(button(/^Draw pile/)!.disabled).toBe(true);
    press('Game menu');
    expect(button('Resign')!.disabled).toBe(true);
  });
});

describe('before the table', () => {
  it('offers Try now and Home after 3 seconds, and opens by itself', async () => {
    open();
    await pass(2900);
    expect(screen.queryByText(NO_CONNECTION)).toBeNull();
    await pass(100);
    expect(screen.getByText(NO_CONNECTION)).toBeDefined();
    expect(screen.getAllByRole('button', { name: 'Home' })).toHaveLength(1);
    const made = sockets.length;
    press('Try now');
    expect(sockets.length).toBe(made + 1);
    connect(state());
    expect(button('Game menu')).not.toBeNull();
    expect(screen.getByText('You are back')).toBeDefined();
  });

  it('shows the banner while you wait for your friend', async () => {
    open();
    connect();
    lose();
    await pass(1000);
    expect(screen.getByRole('heading', { name: 'Waiting for Ben' })).toBeDefined();
    expect(screen.getByText(NO_CONNECTION)).toBeDefined();
  });

  it('shows the banner in the waiting room, with the changes disabled', async () => {
    open();
    connect({
      type: 'room',
      gameId: 'g1',
      mode: 'express',
      pace: 'live',
      size: 3,
      you: 0,
      host: 0,
      seats: [
        { name: 'Ana', state: 'joined', connected: true },
        { name: 'Ben', state: 'joined', connected: true },
      ],
      revision: 1,
      startsAt: null,
    });
    lose();
    await pass(1000);
    expect(screen.getByText(NO_CONNECTION)).toBeDefined();
    for (const name of [/^Add /, 'Remove Ben', 'Start', 'Cancel']) {
      expect(button(name)!.disabled).toBe(true);
    }
  });
});

describe('the result without a connection', () => {
  it('disables rematch before the banner shows', () => {
    open();
    connect(state(), over);
    lose();
    expect(screen.queryByText(NO_CONNECTION)).toBeNull();
    expect(button('Rematch Ben')!.disabled).toBe(true);
  });

  it('shows the banner and disables rematch', async () => {
    open();
    connect(state(), over);
    lose();
    await pass(1000);
    expect(screen.getByText(NO_CONNECTION)).toBeDefined();
    expect(button('Rematch Ben')!.disabled).toBe(true);
  });
});
