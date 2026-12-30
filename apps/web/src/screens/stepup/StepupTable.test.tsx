import type { StepupCard, StepupView } from '@milestones/engine';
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

const num = (id: number, value: number): StepupCard => ({
  id,
  kind: 'number',
  color: 'teal',
  value,
});
const WILD: StepupCard = { id: 9, kind: 'wild' };
const HAND = [num(1, 4), num(2, 8), WILD, num(3, 1)];

function stepup(patch: Partial<StepupView> = {}, count = 2): StepupView {
  return {
    profileId: 'stepup',
    you: 0,
    hand: HAND,
    fits: [
      { from: { kind: 'hand', cardId: 1 }, onto: 0 },
      ...[0, 1, 2, 3].map((onto) => ({ from: { kind: 'hand' as const, cardId: 9 }, onto })),
      { from: { kind: 'hand', cardId: 3 }, onto: 2 },
      { from: { kind: 'hand', cardId: 3 }, onto: 3 },
      { from: { kind: 'own' }, onto: 1 },
      { from: { kind: 'discard', pile: 0 }, onto: 0 },
    ],
    players: Array.from({ length: count }, (_, seat) => ({
      handCount: 4,
      pileTop: num(20 + seat, 6),
      pileCount: 12 - seat,
      discards: [[num(30 + seat, 5), num(40 + seat, 4)], [], [], []],
    })),
    building: [
      { number: 3, top: num(50, 3) },
      { number: 5, top: num(51, 5) },
      { number: 0, top: null },
      { number: 0, top: null },
    ],
    drawCount: 90,
    asideCount: 0,
    current: 0,
    step: 'play',
    handNumber: 1,
    handStarter: 0,
    status: 'playing',
    winner: null,
    endReason: null,
    ...patch,
  };
}

function receive(message: ServerMessage): void {
  act(() => {
    socket().receive(message);
  });
}

function show(view: StepupView, lastMoves?: unknown[]): void {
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

function open(view: StepupView = stepup()): void {
  mount();
  show(view);
}

const moves = (): unknown[] =>
  socket().sent.filter((message) => (message as { type?: string }).type !== 'join');
const button = (name: string | RegExp): HTMLButtonElement =>
  screen.getByRole<HTMLButtonElement>('button', { name });
const tap = (name: string | RegExp) => userEvent.click(button(name));
const enabled = (): string[] =>
  [
    ...within(screen.getByRole('group', { name: 'Your hand' })).queryAllByRole<HTMLButtonElement>(
      'button',
    ),
    button(/^Your own pile/),
    ...screen.queryAllByRole<HTMLButtonElement>('button', {
      name: /your (discard )?pile \d|Building pile/i,
    }),
  ]
    .filter((each) => !each.disabled)
    .map((each) => each.getAttribute('aria-label')!);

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
  it('names each card and place', () => {
    open();
    expect(button('teal 4, can be used')).toBeDefined();
    expect(button('teal 8')).toBeDefined();
    expect(button('Wild, can be used')).toBeDefined();
    expect(button('Your own pile, teal 6 on top, 12 left, can be used')).toBeDefined();
    expect(button('Your discard pile 1, teal 4 on top, covered teal 5, can be used')).toBeDefined();
    expect(button('Your discard pile 2, empty')).toBeDefined();
    expect(button('Building pile 1, teal 3 on top, needs 4')).toBeDefined();
    expect(button('Building pile 3, empty, needs 1')).toBeDefined();
    expect(screen.getByRole('img', { name: 'Draw pile, 90 cards left' })).toBeDefined();
    expect(screen.getByRole('progressbar', { name: /^Turn timer/ })).toBeDefined();
  });

  it.each([2, 6])('shows the others of %i players and opens their discard piles', async (count) => {
    open(stepup({ current: 1 }, count));
    const others = within(screen.getByRole('list', { name: 'Other players' }));
    expect(others.getAllByRole('listitem')).toHaveLength(count - 1);
    expect(screen.getByText("Mira's turn")).toBeDefined();

    await tap('Mira, 11 left, teal 6 on top, playing now. Show the discard piles');
    const sheet = within(screen.getByRole('dialog', { name: 'Mira: discard piles' }));
    expect(sheet.getByRole('listitem', { name: 'Pile 1: teal 4, then teal 5' })).toBeDefined();
    expect(sheet.getByRole('listitem', { name: 'Pile 2: empty' })).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the moves by tap', () => {
  it.each([
    ['a card of the hand', 'teal 4, can be used', { kind: 'hand', cardId: 1 }, 0],
    ['the own pile', /^Your own pile/, { kind: 'own' }, 1],
    ['a discard pile', /^Your discard pile 1/, { kind: 'discard', pile: 0 }, 0],
  ])('plays %s with one tap', async (_, name, from, onto) => {
    open();
    await tap(name);
    expect(moves()).toEqual([{ type: 'build', from, onto }]);
  });

  it('plays a 1 at once when the piles that fit need the same number', async () => {
    open();
    const fits = stepup().fits.filter(({ from }) => from.kind === 'hand' && from.cardId === 3);
    expect(fits).toHaveLength(2);
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Your hand' })).getAllByRole('button')[3]!,
    );
    expect(moves()).toEqual([{ type: 'build', from: { kind: 'hand', cardId: 3 }, onto: 2 }]);
  });

  it('marks the places of a Wild and plays on the second tap', async () => {
    open();
    await tap('Wild, can be used');
    expect(moves()).toEqual([]);
    expect(button('Wild, can be used').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Choose a building pile')).toBeDefined();

    await tap('Building pile 2, teal 5 on top, needs 6, can be chosen');
    expect(moves()).toEqual([{ type: 'build', from: { kind: 'hand', cardId: 9 }, onto: 1 }]);
  });

  it('lets go of a selected card with a second tap', async () => {
    open();
    await tap('Wild, can be used');
    await tap('Wild, can be used');
    expect(screen.queryByRole('button', { name: /can be chosen/ })).toBeNull();
  });

  it('ends the turn with three taps, also with a card that fits', async () => {
    open();
    await tap('End turn');
    expect(button(/^Your own pile/).disabled).toBe(true);
    await tap('teal 4, can be used');
    await tap('Discard on your pile 2, empty');
    expect(moves()).toEqual([{ type: 'endTurn', cardId: 1, pile: 1 }]);
  });

  it('does not end the turn by itself when nothing fits', async () => {
    open(stepup({ fits: [] }));
    expect(screen.getByText('Nothing fits: tap End turn')).toBeDefined();
    expect(enabled()).toEqual([]);
    expect(moves()).toEqual([]);
    await tap('End turn');
    await tap('teal 8, can be used');
    await tap('Discard on your pile 1, teal 4 on top, covered teal 5');
    expect(moves()).toEqual([{ type: 'endTurn', cardId: 2, pile: 0 }]);
  });

  it('ends a turn with an empty hand in one tap', async () => {
    open(stepup({ hand: [], fits: [] }));
    await tap('End turn');
    expect(moves()).toEqual([{ type: 'endTurnEmpty' }]);
  });

  it('plays once on a double tap', async () => {
    open();
    await userEvent.dblClick(button('teal 4, can be used'));
    expect(moves()).toHaveLength(1);
  });

  it.each([
    [
      'a discard pile',
      'teal 8',
      /^Discard on your pile 3/,
      { type: 'endTurn', cardId: 2, pile: 2 },
    ],
    [
      'a building pile',
      'teal 4, can be used',
      /^Building pile 1/,
      { type: 'build', from: { kind: 'hand', cardId: 1 }, onto: 0 },
    ],
  ])('drags a card to %s', async (_, card, place, sent) => {
    open();
    await dragTo(card, place);
    expect(moves()).toEqual([sent]);
  });

  it('plays with one tap after a card was dragged to a building pile', async () => {
    open();
    await dragTo('teal 4, can be used', /^Building pile 1/);
    show(stepup());
    expect(button('End turn').getAttribute('aria-pressed')).toBe('false');
    await tap(/^Your own pile/);
    expect(moves()).toEqual([
      { type: 'build', from: { kind: 'hand', cardId: 1 }, onto: 0 },
      { type: 'build', from: { kind: 'own' }, onto: 1 },
    ]);
  });

  it('leaves End turn mode when a card that was selected there is played', async () => {
    open();
    await tap('End turn');
    await tap('teal 4, can be used');
    await tap(/^Building pile 1/);
    show(stepup());
    expect(button('End turn').getAttribute('aria-pressed')).toBe('false');
  });

  it.each(['teal 4, can be used', 'teal 8'])(
    'lets go of %s when it is dropped outside a target',
    async (card) => {
      open();
      await dragTo(card, null);
      expect(moves()).toEqual([]);
      expect(button('End turn').getAttribute('aria-pressed')).toBe('false');
      expect(button(card).getAttribute('aria-pressed')).toBe('false');
      expect(screen.getByText('Your turn: tap a gold card')).toBeDefined();
    },
  );

  it.each([
    ['a dragged card', 'Choose a building pile or a discard pile', false],
    ['a card in End turn mode', 'Choose a building pile or a discard pile', true],
  ])('names both kinds of place for %s that fits', async (_, hint, ending) => {
    open();
    if (ending) {
      await tap('End turn');
      await tap('teal 4, can be used');
    } else {
      pointer('pointerDown', button('teal 4, can be used'), 0);
      pointer('pointerMove', window, 30);
    }
    expect(screen.getByText(hint)).toBeDefined();
    expect(button(/^Building pile 1.*can be chosen/)).toBeDefined();
    expect(button('Discard on your pile 2, empty')).toBeDefined();
  });

  it('does not drag the own pile when its top card fits nowhere', () => {
    open(stepup({ fits: [] }));
    pointer('pointerDown', button(/^Your own pile/), 0);
    pointer('pointerMove', window, 30);
    expect(screen.getByText('Nothing fits: tap End turn')).toBeDefined();
  });
});

async function dragTo(card: string, place: RegExp | null): Promise<void> {
  vi.useFakeTimers();
  try {
    pointer('pointerDown', button(card), 0);
    pointer('pointerMove', window, 30);
    const target = place === null ? document.body : button(place);
    document.elementFromPoint = () => target;
    pointer('pointerUp', window, 30);
    await act(() => vi.runAllTimersAsync());
  } finally {
    vi.useRealTimers();
  }
}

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
  it('marks what can be discarded in End turn mode', async () => {
    open();
    await tap('End turn');
    const own = button('Your own pile, teal 6 on top, 12 left');
    expect(own.dataset.usable).toBeUndefined();
    const hand = within(screen.getByRole('group', { name: 'Your hand' })).getAllByRole('button');
    expect(hand).toHaveLength(HAND.length);
    for (const card of hand) {
      expect(card.dataset.usable).toBe('true');
      expect(card.getAttribute('aria-label')).toMatch(/, can be used$/);
    }
  });

  it('disables everything in the turn of another', () => {
    open(stepup({ current: 1, fits: [] }));
    expect(enabled()).toEqual([]);
    expect(button('End turn').disabled).toBe(true);
  });

  it('disables everything without a connection and keeps the selection', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      open();
      await tap('Wild, can be used');
      act(() => {
        socket().drop();
      });
      await act(() => vi.advanceTimersByTimeAsync(1500));
      expect(enabled()).toEqual([]);
      expect(button('End turn').disabled).toBe(true);
      expect(screen.getByText('No connection: you cannot play now')).toBeDefined();

      await act(() => vi.advanceTimersByTimeAsync(20_000));
      join();
      show(stepup());
      expect(button('Wild, can be used').getAttribute('aria-pressed')).toBe('true');
      await tap(/^Building pile 4/);
      expect(moves()).toEqual([{ type: 'build', from: { kind: 'hand', cardId: 9 }, onto: 3 }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a reload in the middle of a turn', () => {
  it('brings back the same table', async () => {
    open();
    await tap('End turn');
    await tap('teal 8, can be used');
    cleanup();

    open();
    expect(button('End turn').getAttribute('aria-pressed')).toBe('true');
    expect(button('teal 8, can be used').getAttribute('aria-pressed')).toBe('true');
    expect(button('Discard on your pile 2, empty').disabled).toBe(false);
  });

  it('forgets the selection after a reconnect in a later turn', async () => {
    open();
    await tap('End turn');
    await tap('teal 8, can be used');
    cleanup();

    const later = stepup({ hand: [num(1, 4), WILD, num(3, 1), num(4, 9)] });
    later.players[0]!.discards = [[num(30, 5), num(40, 4)], [num(2, 8)], [], []];
    open(later);
    expect(button('End turn').getAttribute('aria-pressed')).toBe('false');
    expect(button(/^Your own pile/).disabled).toBe(false);
  });

  it('forgets the selection once the turn is over', async () => {
    open();
    await tap('End turn');
    show(stepup({ current: 1, fits: [] }));
    show(stepup());
    expect(button('End turn').getAttribute('aria-pressed')).toBe('false');
  });
});

describe('the lines', () => {
  const built = {
    type: 'built',
    player: 1,
    from: 'own',
    onto: 0,
    card: num(60, 4),
    number: 4,
  } as const;

  it('counts what another played in a turn', () => {
    open(stepup({ current: 1, fits: [] }));
    receive({ type: 'events', events: [built] });
    show(stepup({ current: 1, fits: [], drawCount: 89 }));
    expect(screen.getByText('Mira played 1 card, 11 left')).toBeDefined();
    receive({ type: 'events', events: [built, { type: 'turnEnded', player: 1 }] });
    show(stepup());
    expect(screen.getByText('Mira played 2 cards, 11 left')).toBeDefined();
  });

  it('keeps the count of a turn that was already running at a join', () => {
    mount();
    show(stepup({ current: 1, fits: [] }), [built, built]);
    receive({ type: 'events', events: [built] });
    show(stepup({ current: 1, fits: [] }));
    expect(screen.getByText('Mira played 3 cards, 11 left')).toBeDefined();
  });

  it('says what happened in an Anytime game', () => {
    mount();
    show(stepup(), [built, { type: 'turnEnded', player: 1 }]);
    expect(screen.getByText('Mira played 1 card, 11 left.')).toBeDefined();
  });

  const left = { type: 'left', player: 1 } as const;
  const withOut = (seat: number, patch: Partial<StepupView> = {}): StepupView => {
    const view = stepup(patch, 3);
    view.players[seat] = {
      handCount: 0,
      pileTop: null,
      pileCount: 0,
      discards: [[], [], [], []],
      out: true,
    };
    return view;
  };

  it.each([
    ['alone', [left]],
    ['with the end of the turn', [left, { type: 'turnEnded', player: 1 } as const]],
  ])('says that another left, %s', (_, events) => {
    open(stepup({ current: 1, fits: [] }, 3));
    receive({ type: 'events', events: [...events] });
    show(withOut(1));
    expect(screen.getByText('Mira left the game')).toBeDefined();
    expect(screen.queryByText(/Mira played/)).toBeNull();
  });

  it('says only that another left after a join', () => {
    mount();
    show(withOut(1), [left, { type: 'turnEnded', player: 1 }]);
    expect(screen.getByText('Mira left the game.')).toBeDefined();
    expect(screen.queryByText(/Mira played/)).toBeNull();
  });

  const topCardOfMira = (pileTop: StepupCard | null): HTMLElement => {
    const view = stepup();
    open({
      ...view,
      players: view.players.map((player, seat) => (seat === 1 ? { ...player, pileTop } : player)),
    });
    return document.querySelector<HTMLElement>('[data-spot="seat-own-1"]')!;
  };

  it.each([10, 11, 12])('shows %i on the top card of another once', (value) => {
    expect(within(topCardOfMira(num(60, value))).getAllByText(String(value))).toHaveLength(1);
  });

  it('shows a Wild on top of the pile of another without a number', () => {
    const top = topCardOfMira(WILD);
    expect(within(top).queryByText(/\d/)).toBeNull();
    expect(top.querySelectorAll('svg')).toHaveLength(1);
  });

  it('shows an empty pile of another', () => {
    expect(topCardOfMira(null).querySelector('[data-empty-pile]')).not.toBeNull();
  });

  it('says how many cards another has left', () => {
    open();
    expect(within(button(/^Mira, /)).getByText('11 left')).toBeDefined();
  });

  it('marks another who is out, with an empty own pile', () => {
    open(withOut(1));
    const mira = button('Mira, out. Show the discard piles');
    expect(mira.dataset.out).toBe('true');
    expect(within(mira).getByText('out')).toBeDefined();
    expect(mira.querySelector('[data-empty-pile]')).not.toBeNull();
  });

  it('lets you only watch when you are out', () => {
    open(withOut(0, { current: 1, hand: [], fits: [] }));
    expect(screen.getByText('You are out. You can watch how it ends.')).toBeDefined();
    expect(enabled()).toEqual([]);
    expect(button('End turn').disabled).toBe(true);
    expect(button(/^Your own pile, empty/).querySelector('[data-empty-pile]')).not.toBeNull();
  });

  it('names the winner of a finished game', () => {
    open(stepup({ status: 'finished', winner: 1, endReason: 'completed', fits: [] }));
    expect(screen.getByRole('heading', { name: 'Mira wins' })).toBeDefined();
    expect(button('End turn').disabled).toBe(true);
  });
});

describe('the motion of a turn of another', () => {
  const animate = vi.fn(() => ({ cancel: () => {} }) as Animation);
  const built = {
    type: 'built',
    player: 1,
    from: 'own',
    onto: 0,
    card: num(60, 4),
    number: 4,
  } as const;

  afterEach(() => {
    animate.mockClear();
    Reflect.deleteProperty(Element.prototype, 'animate');
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it.each([
    ['moves the card', false],
    ['moves nothing with reduced motion', true],
  ])('%s', (_, reduced) => {
    window.matchMedia = vi.fn(() => ({ matches: reduced }) as MediaQueryList);
    Element.prototype.animate = animate;
    open(stepup({ current: 1, fits: [] }));
    receive({
      type: 'events',
      events: [built, { type: 'pileTurned', player: 1, card: num(61, 5) }],
    });
    show(stepup({ current: 1, fits: [] }));

    expect(animate.mock.calls.length > 0).toBe(!reduced);
  });
});

describe('the menu of a Step-up table', () => {
  it('opens the rules over the table and closes them with Escape', async () => {
    open();
    await tap('Game menu');

    await tap('How to play');
    const rules = within(screen.getByRole('dialog', { name: 'How to play Step-up' }));
    expect(rules.getByRole('heading', { name: 'Discarding' })).toBeDefined();
    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sockets).toHaveLength(1);
  });
});
