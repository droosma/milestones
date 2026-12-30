import { type DozenView, type DozenViewSlot } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakePlayerClient, PlayerProvider } from '../../data/player';
import { createFakeStatsClient, StatsProvider } from '../../data/stats';
import { FakeSocket } from '../../data/test-socket';
import { GameScreen } from '../GameScreen';

const NAMES = ['Ana', 'Mira', 'Ben', 'Noor', 'Sam', 'Ada'];

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;
const factory = (url: string): WebSocket => {
  sockets.push(new FakeSocket(url));
  return socket() as unknown as WebSocket;
};

const GRID: DozenViewSlot[] = [
  { id: 1, value: 5 },
  'down',
  null,
  'down',
  'down',
  { id: 2, value: 12 },
  null,
  'down',
  'down',
  'down',
  null,
  { id: 3, value: -2 },
];

function dozen(patch: Partial<DozenView> = {}, count = 2): DozenView {
  return {
    profileId: 'dozen',
    you: 0,
    players: Array.from({ length: count }, (_, seat) => ({ grid: GRID, points: seat * 10 })),
    discardTop: { id: 40, value: 4 },
    drawCount: 100,
    discardCount: 1,
    drawn: null,
    current: 0,
    step: 'choose',
    closer: null,
    lastTurns: [],
    handNumber: 1,
    handStarter: 0,
    status: 'playing',
    winner: null,
    endReason: null,
    ...patch,
  };
}

const DRAWN = { step: 'drawn', drawn: { id: 50, value: 7 } } as const;

function receive(message: ServerMessage): void {
  act(() => {
    socket().receive(message);
  });
}

function show(view: DozenView, lastMoves?: unknown[]): void {
  receive({
    type: 'state',
    view,
    seats: view.players.map((_, seat) => ({ name: NAMES[seat]!, connected: true })),
    deadline: null,
    seedHash: null,
    ...(lastMoves && { lastMoves }),
  } as ServerMessage);
}

function join(): void {
  act(() => {
    socket().open();
  });
  receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Mira' });
}

function mount(): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />
      </StatsProvider>
    </PlayerProvider>,
  );
  join();
}

function open(view: DozenView = dozen()): void {
  mount();
  show(view);
}

const moves = (): unknown[] =>
  socket().sent.filter((message) => (message as { type?: string }).type !== 'join');
const button = (name: string | RegExp): HTMLButtonElement =>
  screen.getByRole<HTMLButtonElement>('button', { name });
const query = (name: string | RegExp) => screen.queryByRole('button', { name });
const tap = (name: string | RegExp) => userEvent.click(button(name));
const own = () => within(screen.getByRole('group', { name: 'Your cards' }));
const usable = (): string[] =>
  own()
    .queryAllByRole<HTMLButtonElement>('button')
    .filter((card) => !card.disabled)
    .map((card) => card.getAttribute('aria-label')!);
const drawPile = () => button(/^Draw pile/);
const discardPile = () => button('Discard pile, 4 on top');

beforeEach(() => {
  sockets = [];
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'elementFromPoint');
});

describe('the names', () => {
  it('names each own card and place', () => {
    open();
    expect(own().getByRole('button', { name: 'row 1, column 1: 5' })).toBeDefined();
    expect(own().getByRole('button', { name: 'row 1, column 2: face down' })).toBeDefined();
    expect(own().getByRole('img', { name: 'row 1, column 3: empty' })).toBeDefined();
    expect(screen.getByText('Open: 15')).toBeDefined();
  });

  it.each([2, 6])('shows the others of %i players with their open cards', (count) => {
    open(dozen({ current: 1 }, count));
    const others = within(screen.getByRole('list', { name: 'Other players' }));
    expect(others.getAllByRole('listitem')).toHaveLength(count - 1);
    expect(others.getByRole('listitem', { name: 'Mira, 10 points, playing now' })).toBeDefined();
    expect(others.getByRole('img', { name: 'Mira, row 2, column 2: 12' })).toBeDefined();
    expect(screen.getByText("Mira's turn")).toBeDefined();
  });
});

describe('the points of the others', () => {
  it('shows none in a race', () => {
    open(dozen({ race: true, current: 1 }));
    const others = within(screen.getByRole('list', { name: 'Other players' }));
    expect(others.getByRole('listitem', { name: 'Mira, playing now' })).toBeDefined();
    expect(screen.queryByText(/\bpts\b/)).toBeNull();
  });

  it('says out instead of the points of a player who left', () => {
    const view = dozen({}, 3);
    open({
      ...view,
      players: view.players.map((player, seat) =>
        seat === 1 ? { ...player, out: true as const } : player,
      ),
    });
    const others = within(screen.getByRole('list', { name: 'Other players' }));
    const gone = within(others.getByRole('listitem', { name: 'Mira, 10 points, out' }));
    expect(gone.getByText('out')).toBeDefined();
    expect(gone.queryByText('10 pts')).toBeNull();
    expect(others.getByText('20 pts')).toBeDefined();
  });
});

describe('the moves', () => {
  it('takes the discard card and swaps it with two taps', async () => {
    open();
    expect(usable()).toEqual([]);

    await userEvent.click(discardPile());
    expect(moves()).toEqual([]);
    expect(screen.getByRole('group', { name: 'Held card: 4' })).toBeDefined();
    expect(usable()).toHaveLength(9);
    expect(drawPile().disabled).toBe(true);

    await tap('row 1, column 2: face down, can be used');
    expect(moves()).toEqual([{ type: 'takeDiscard', slot: 1 }]);
  });

  it.each([
    ['the pile', 'Put the 4 back on the discard pile'],
    ['the button', 'Put it back'],
  ])('puts the discard card back with %s', async (_, name) => {
    open();
    await userEvent.click(discardPile());
    await tap(name);
    expect(screen.getByRole('group', { name: 'No held card' })).toBeDefined();
    expect(usable()).toEqual([]);
    expect(moves()).toEqual([]);
  });

  it('draws and places the card', async () => {
    open();
    await userEvent.click(drawPile());
    expect(moves()).toEqual([{ type: 'draw' }]);
    show(dozen(DRAWN));
    expect(screen.getByRole('group', { name: 'Held card: 7' })).toBeDefined();
    expect(drawPile().disabled).toBe(true);
    expect(discardPile().disabled).toBe(true);

    await tap('row 1, column 1: 5, can be used');
    expect(moves().at(-1)).toEqual({ type: 'place', slot: 0 });
  });

  it('draws once on a double tap', async () => {
    open();
    await userEvent.dblClick(drawPile());
    expect(moves()).toEqual([{ type: 'draw' }]);
  });

  it('discards the drawn card and turns up a face-down card only', async () => {
    open(dozen(DRAWN));
    await tap('Discard it');
    expect(usable().every((name) => name.includes('face down'))).toBe(true);
    expect(usable()).toHaveLength(6);
    expect(screen.getByText('Turn one up')).toBeDefined();

    await tap('row 2, column 1: face down, can be used');
    expect(moves()).toEqual([{ type: 'flip', slot: 4 }]);
  });

  it('can change its mind about discarding', async () => {
    open(dozen(DRAWN));
    await tap('Discard it');
    await tap('Discard it');
    expect(usable()).toHaveLength(9);
  });

  it.each([
    ['the discard pile', {}, () => discardPile(), { type: 'takeDiscard', slot: 1 }],
    [
      'the held card',
      DRAWN,
      () => screen.getByRole('group', { name: 'Held card: 7' }).querySelector('button')!,
      { type: 'place', slot: 1 },
    ],
    [
      'the held card of the discard pile',
      {},
      () => {
        fireEvent.click(discardPile());
        return screen.getByRole('group', { name: 'Held card: 4' }).querySelector('button')!;
      },
      { type: 'takeDiscard', slot: 1 },
    ],
  ] as const)('drags from %s to a slot', async (_, patch, source, sent) => {
    open(dozen(patch));
    vi.useFakeTimers();
    try {
      const card = source();
      pointer('pointerDown', card, 0);
      pointer('pointerMove', window, 30);
      const target = button('row 1, column 2: face down, can be used');
      document.elementFromPoint = () => target;
      pointer('pointerUp', window, 30);
      await act(() => vi.runAllTimersAsync());
    } finally {
      vi.useRealTimers();
    }
    expect(moves()).toEqual([sent]);
  });
});

function pointer(
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  element: Element | Window,
  x: number,
): void {
  const event = createEvent[type](element);
  for (const [key, value] of Object.entries({
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: 0,
  })) {
    Object.defineProperty(event, key, { value });
  }
  fireEvent(element, event);
}

describe('what cannot be done', () => {
  it('disables everything in the turn of another', () => {
    open(dozen({ current: 1 }));
    expect(drawPile().disabled).toBe(true);
    expect(discardPile().disabled).toBe(true);
    expect(usable()).toEqual([]);
    expect(query('Discard it')).toBeNull();
  });

  it('disables everything without a connection and brings the held card back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      open();
      await userEvent.click(discardPile());
      act(() => {
        socket().drop();
      });
      await act(() => vi.advanceTimersByTimeAsync(1500));
      expect(usable()).toEqual([]);
      expect(drawPile().disabled).toBe(true);
      expect(button('Put it back').disabled).toBe(true);

      await act(() => vi.advanceTimersByTimeAsync(20_000));
      join();
      show(dozen());
      expect(screen.getByRole('group', { name: 'Held card: 4' })).toBeDefined();
      expect(usable()).toHaveLength(9);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a move that did not arrive', () => {
  it.each([
    ['takeDiscard', dozen(), () => userEvent.click(discardPile()), 9],
    ['place', dozen(DRAWN), () => Promise.resolve(), 9],
    ['flip', dozen(DRAWN), () => tap('Discard it'), 6],
  ])('is told of after a lost %s, which can be sent again', async (type, view, take, count) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      open(view);
      await take();
      await tap('row 1, column 2: face down, can be used');
      expect(moves()).toEqual([{ type, slot: 1 }]);
      act(() => {
        socket().drop();
      });
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      join();
      show(view);

      expect(
        screen.getByText('You are back. Your last move did not arrive, play it again.'),
      ).toBeDefined();
      expect(moves()).toEqual([]);
      expect(usable()).toHaveLength(count);
      await tap('row 1, column 2: face down, can be used');
      expect(moves()).toEqual([{ type, slot: 1 }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a reload in the middle of a turn', () => {
  it.each([
    [
      'a card from the discard pile',
      dozen(),
      () => userEvent.click(discardPile()),
      'Held card: 4',
      9,
    ],
    ['a drawn card', dozen(DRAWN), () => Promise.resolve(), 'Held card: 7', 9],
    ['a card to discard', dozen(DRAWN), () => tap('Discard it'), 'Held card: 7', 6],
  ])('keeps %s', async (_, view, move, held, count) => {
    open(view);
    await move();
    cleanup();

    open(view);
    expect(screen.getByRole('group', { name: held })).toBeDefined();
    expect(usable()).toHaveLength(count);
  });
});

describe('the lines', () => {
  it('says who closed and who is still to play', () => {
    open(dozen({ current: 2, closer: 1, lastTurns: [2, 0] }, 3));
    expect(screen.getByText(/^Mira closed the hand\. Last turn for everybody/).textContent).toBe(
      'Mira closed the hand. Last turn for everybody · Still to play: Ben, you',
    );
  });

  it('says the last move and what happened in an Anytime game', () => {
    mount();
    show(dozen(), [{ type: 'drew', player: 1, source: 'pile' }]);
    expect(screen.getByText('Mira drew a card.')).toBeDefined();

    receive({
      type: 'events',
      events: [
        {
          type: 'turnedUp',
          player: 1,
          slot: 1,
          card: { id: 9, value: 3 },
          discarded: { id: 8, value: 11 },
        },
      ],
    });
    show(dozen({ discardCount: 2 }));
    expect(screen.getByText('Mira discarded an 11 and turned up a 3')).toBeDefined();
    expect(screen.queryByText('Mira drew a card.')).toBeNull();
  });

  it('names the winner of a finished game', () => {
    open(dozen({ status: 'finished', winner: 1, endReason: 'completed' }));
    expect(screen.getByRole('heading', { name: 'Mira wins' })).toBeDefined();
    expect(query(/^Draw pile/)).toBeNull();
  });
});

describe('the menu of a Blind Dozen table', () => {
  it('opens the rules over the table and closes them with Escape', async () => {
    open();
    await tap('Game menu');

    await tap('How to play');
    const rules = within(screen.getByRole('dialog', { name: 'How to play Blind Dozen' }));
    expect(rules.getByRole('heading', { name: 'Doubling' })).toBeDefined();
    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sockets).toHaveLength(1);
  });
});
