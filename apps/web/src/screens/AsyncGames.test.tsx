// Games with a friend at your own pace: inviting, the lists, the counts and the
// table.

import { newGame, viewFor } from '@milestones/engine';
import type { MyGames, OpenGameItem, ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { describeMoves, formatTimeLeft } from '../data/relaxed';
import { sentInvite } from '../data/invite';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { createFakeAccountClient } from '../data/account';

const PLAYER = createFakeAccountClient().me().id;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const relaxed = (
  gameId: string,
  opponent: string | null,
  yourTurn: boolean,
  left: number,
): OpenGameItem => ({
  gameId,
  mode: 'express',
  openedAt: Date.now(),
  opponent,
  pace: 'relaxed',
  yourTurn,
  endsAt: Date.now() + left,
});

const games = (open: OpenGameItem[]) => async (): Promise<MyGames> => ({ ...NONE, open });

class FakeSocket extends EventTarget {
  static last: FakeSocket;
  readyState = 1;
  sent: string[] = [];
  constructor() {
    super();
    FakeSocket.last = this;
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
}

const receive = (...messages: ServerMessage[]) =>
  act(async () => {
    for (const message of messages) {
      FakeSocket.last.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    }
  });

const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(hash: string, stats: Partial<StatsClient>): Promise<void> {
  window.location.hash = hash;
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), ...stats }}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
  await pass();
}

const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await pass();
};

/** Checks Ben, unless he is checked already, and invites him. */
const inviteBen = async () => {
  const box = screen.getByRole<HTMLInputElement>('checkbox', { name: /^Ben/ });
  if (!box.checked) fireEvent.click(box);
  await press('Invite Ben');
};

/** A dealt game in which it is the turn of the player, or of the other one. */
function state(yourTurn: boolean, deadline: number, more: object = {}): ServerMessage {
  const game = newGame('express', 'seed', 0);
  const view = viewFor(game, yourTurn ? 0 : 1);
  return {
    type: 'state',
    view,
    seats: [
      { name: yourTurn ? 'Alex' : 'Ben', connected: yourTurn },
      { name: yourTurn ? 'Ben' : 'Alex', connected: !yourTurn },
    ],
    deadline,
    seedHash: null,
    ...more,
  };
}

async function table(yourTurn: boolean, deadline: number, more: object = {}): Promise<void> {
  await receive(
    {
      type: 'joined',
      seat: yourTurn ? 0 : 1,
      gameId: 'g1',
      opponentName: 'Ben',
      relaxed: true,
    },
    state(yourTurn, deadline, more),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.title = '';
});

describe('the time left', () => {
  it.each([
    [3 * DAY - 1000, '2 days left'],
    [DAY + HOUR, '1 day left'],
    [DAY - 1, '23 hours left'],
    [HOUR, '1 hour left'],
    [HOUR - 1, 'Less than 1 hour left'],
    [0, 'Time is over'],
    [-DAY, 'Time is over'],
  ])('reads %i ms as "%s"', (left, text) => {
    expect(formatTimeLeft(left, 0)).toBe(text);
  });
});

describe('the line with the last moves', () => {
  const top = { id: 7, face: { kind: 'number', value: 7, color: 'teal', flip: false } } as const;

  it('says what the opponent drew, laid down, added and discarded', () => {
    expect(
      describeMoves(
        [
          { type: 'drew', player: 1, source: 'discard', cardId: 3 },
          { type: 'laidDown', player: 1, milestone: 0 },
          { type: 'hit', player: 1, owner: 1, meldIndex: 0, cardId: 1 },
          { type: 'hit', player: 1, owner: 1, meldIndex: 0, cardId: 2 },
          { type: 'discarded', player: 1, cardId: 7 },
        ],
        'Ben',
        top,
      ),
    ).toBe('Ben drew from the discard, laid down, added 2 cards to melds and discarded teal 7.');
  });

  it('does not name a discarded card that is no longer on top, and is null without moves', () => {
    expect(describeMoves([{ type: 'discarded', player: 1, cardId: 2 }], 'Ben', top)).toBe(
      'Ben discarded a card.',
    );
    expect(describeMoves([], 'Ben', top)).toBeNull();
  });
});

describe.each([
  ['live', 'Live', 10 * 60 * 1000],
  ['relaxed', 'Anytime', 7 * DAY],
] as const)('a %s invite from Home', (pace, label, ttl) => {
  it('goes out with its pace, which the waiting page keeps', async () => {
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    await open('#/', {
      games: games([]),
      friends: async () => ({ friends: [{ id: 'f1', name: 'Ben' }], requests: [] }),
      sendInvite,
    });
    await press('Play with friends');

    await press(label);
    expect(screen.getByRole('button', { name: 'Share a link' })).toBeDefined();
    const sentAt = Date.now();
    await inviteBen();

    expect(sendInvite).toHaveBeenCalledWith('express', 'f1', pace, false);
    expect(sentInvite(PLAYER, 'g1')).toMatchObject({ pace, endsAt: sentAt + ttl });
    expect(screen.getByRole('heading', { name: 'Waiting for Ben.' })).toBeDefined();
    expect(screen.getByText(pace === 'live' ? '10:00 left' : '7 days left')).toBeDefined();
    expect(screen.queryByText('Anytime') !== null).toBe(pace === 'relaxed');
  });
});

describe('an invite that waits', () => {
  it('says which pace it is', async () => {
    await open('#/', {
      games: async () => ({
        ...NONE,
        invites: [
          { gameId: 'i', mode: 'flip', opponent: 'Ana', pace: 'relaxed', endsAt: Date.now() + DAY },
        ],
      }),
    });

    expect(screen.getByText('Anytime').parentElement?.textContent).toBe(
      'Milestones · Flip · Anytime',
    );
  });
});

describe('the games that wait for you', () => {
  const list = () => [
    relaxed('new', 'Cas', true, 2 * DAY + HOUR),
    relaxed('theirs', 'Dee', false, 5 * HOUR + 1000),
    relaxed('old', 'Ben', true, 3 * HOUR + 1000),
  ];

  it('are on Home, the one that waits longest first', async () => {
    await open('#/', { games: games(list()) });

    const banners = screen.getAllByRole('button', { name: /^Your turn against/ });
    expect(banners.map((banner) => banner.textContent)).toEqual([
      'Your turn against BenMilestones · Express · Anytime',
      'Your turn against CasMilestones · Express · Anytime',
    ]);
    await press(/^Your turn against Ben/);
    expect(window.location.hash).toBe('#/game/old');
  });

  it.each([
    [0, null],
    [1, 'Anytime games: 1 waits for you'],
    [3, 'Anytime games: 3 wait for you'],
  ])('are counted below the buttons of Home: %i', async (count, text) => {
    const waiting = Array.from({ length: count }, (_, at) => relaxed(`g${at}`, 'Ben', true, DAY));
    await open('#/', { games: games([...waiting, relaxed('theirs', 'Dee', false, DAY)]) });

    const line = screen.queryByRole('button', { name: /^Anytime games/ });
    expect(line?.textContent ?? null).toBe(text);
    if (line !== null) {
      const bot = screen.getByRole('button', { name: 'Play the bot' });
      expect(bot.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      await press(/^Anytime games/);
      expect(window.location.hash).toBe('#/games');
    }
  });

  it('are counted on the Games tab and in the title of the browser tab', async () => {
    await open('#/', { games: games(list()) });

    expect(screen.getByRole('button', { name: /^Games/ }).textContent).toBe(
      'Games2 waiting for you',
    );
    expect(document.title).toBe('(2) Milestones');
  });

  it('are apart from the waiting ones on Games, each with its time left', async () => {
    await open('#/games', { games: games(list()) });

    const rows = (name: string) =>
      within(screen.getByRole('region', { name }))
        .getAllByRole('button')
        .map((row) => row.textContent);
    expect(rows('Your turn')).toEqual([
      expect.stringMatching(/Ben.*3 hours left/),
      expect.stringMatching(/Cas.*2 days left/),
    ]);
    expect(rows('Waiting')).toEqual([expect.stringMatching(/Dee.*5 hours left/)]);
    expect(screen.queryByRole('region', { name: 'Open' })).toBeNull();
  });

  it('name an opponent without a name on Games by whose turn it is', async () => {
    await open('#/games', {
      games: games([relaxed('gone', null, true, DAY), relaxed('open', null, false, DAY)]),
    });

    const region = (name: string) => screen.getByRole('region', { name });
    expect(within(region('Your turn')).getByText('Deleted player')).toBeDefined();
    expect(within(region('Waiting')).getByText('Waiting for a friend')).toBeDefined();
  });
});

describe('the table of a relaxed game', () => {
  it('shows your turn with the days left, and counts no seconds', async () => {
    await open('#/game/g1', { games: games([]) });
    await table(true, Date.now() + 3 * DAY - 1000);

    expect(screen.getByText('2 days left')).toBeDefined();
    expect(screen.queryByRole('progressbar', { name: /Turn timer/ })).toBeNull();
    expect(screen.queryByText(/disconnected/)).toBeNull();
    await pass(5000);
    expect(screen.getByText('2 days left')).toBeDefined();
  });

  it('says after your turn that you can leave, and leads to the next game', async () => {
    await open('#/game/g1', {
      games: games([
        relaxed('g1', 'Ben', true, DAY),
        relaxed('later', 'Cas', true, 2 * DAY),
        relaxed('next', 'Dee', true, HOUR),
      ]),
    });
    await table(false, Date.now() + 2 * DAY + HOUR);

    expect(screen.getByText('Ben can play now. You can leave, your game waits here')).toBeDefined();
    const next = screen.getByRole('button', { name: /^Next: your turn against Dee/ });
    expect(next.textContent).toBe('Next: your turn against Dee · Milestones · Express · Anytime');
    await press(/^Next: your turn against Dee/);
    expect(window.location.hash).toBe('#/game/next');
  });

  it('marks the turn of the opponent without their name, however long', async () => {
    const name = 'Maximiliaan Vreeland'; // 20 characters
    await open('#/game/g1', { games: games([]) });
    await table(false, Date.now() + 2 * DAY + HOUR, {
      seats: [
        { name, connected: false },
        { name: 'Alex', connected: true },
      ],
    });

    const mark = screen.getByRole('group', { name: `${name}'s turn` });
    expect(mark.textContent).toBe('Their turn2 days left');
  });

  it('shows the last moves of the opponent on coming back, until you end your turn', async () => {
    await open('#/game/g1', { games: games([]) });
    await table(true, Date.now() + DAY, {
      lastMoves: [{ type: 'drew', player: 1, source: 'pile' }],
    });

    expect(screen.getByText('Ben drew from the pile.')).toBeDefined();
    await receive({ type: 'events', events: [{ type: 'drew', player: 0, source: 'pile' }] });
    expect(screen.getByText('Ben drew from the pile.')).toBeDefined();
    await receive({ type: 'events', events: [{ type: 'discarded', player: 0, cardId: 1 }] });
    expect(screen.queryByText('Ben drew from the pile.')).toBeNull();
  });

  it('drops the last moves when your turn ends the hand without a discard', async () => {
    await open('#/game/g1', { games: games([]) });
    await table(true, Date.now() + DAY, {
      lastMoves: [{ type: 'drew', player: 1, source: 'pile' }],
    });

    await receive({
      type: 'events',
      events: [
        { type: 'hit', player: 0, owner: 0, meldIndex: 0, cardId: 1 },
        { type: 'wentOut', player: 0 },
        {
          type: 'handEnded',
          handNumber: 1,
          wentOut: 0,
          reason: 'went-out',
          penalties: [0, 30],
          advanced: [true, false],
        },
        { type: 'handStarted', handNumber: 2, starter: 1 },
      ],
    });

    expect(screen.queryByText('Ben drew from the pile.')).toBeNull();
  });

  it('shows no times on the result', async () => {
    await open('#/game/g1', { games: games([]) });
    await table(true, Date.now() + DAY);
    await receive({
      type: 'gameOver',
      winner: 0,
      endReason: 'resign',
      seed: 'abc123',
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
        turnMs: [2 * DAY],
      },
      startedAt: Date.now() - 4 * DAY,
      endedAt: Date.now(),
      handPenalties: [[5, 40]],
    });

    expect(screen.getByText('Blocks played')).toBeDefined();
    expect(screen.queryByText('Avg turn')).toBeNull();
    expect(screen.queryByText(/\bmin\b/)).toBeNull();
  });

  it('lets you end a game once the 3 days are over, after a question', async () => {
    await open('#/game/g1', { games: games([]) });
    await table(false, Date.now() + HOUR);
    expect(screen.queryByRole('button', { name: 'End game' })).toBeNull();

    await pass(HOUR);
    await press('End game');
    expect(screen.getByText(/You win, and Ben gets a strike/)).toBeDefined();
    await press('End game');

    expect(FakeSocket.last.sent).toContain(JSON.stringify({ type: 'claimTimeout' }));
  });
});
