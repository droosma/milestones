import { type PileCard, type PileFace, type PileView, createPileDeck } from '@milestones/engine';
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

const DECK = createPileDeck();
const find = (match: (face: PileFace) => boolean): PileCard =>
  DECK.find((card) => match(card.face))!;
const TEAL_7 = find((f) => f.kind === 'number' && f.color === 'teal' && f.value === 7);
const AMBER_3 = find((f) => f.kind === 'number' && f.color === 'amber' && f.value === 3);
const TEAL_4 = find((f) => f.kind === 'number' && f.color === 'teal' && f.value === 4);
const WILD = find((f) => f.kind === 'wild');
const WILD_4 = find((f) => f.kind === 'wildFour');
const CORAL_2 = find((f) => f.kind === 'plusTwo' && f.color === 'coral');
const TEAL_BLOCK = find((f) => f.kind === 'block' && f.color === 'teal');
const AMBER_7 = find((f) => f.kind === 'number' && f.color === 'amber' && f.value === 7);
const TEAL_3 = find((f) => f.kind === 'number' && f.color === 'teal' && f.value === 3);

const NAMES = ['Ana', 'Mira', 'Ben', 'Noor', 'Sam', 'Ada'];

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;
const factory = (url: string): WebSocket => {
  sockets.push(new FakeSocket(url));
  return socket() as unknown as WebSocket;
};

function pile(patch: Partial<PileView> = {}, players = 2): PileView {
  const hand = patch.hand ?? [TEAL_7, AMBER_3, WILD];
  return {
    profileId: 'pileup',
    you: 0,
    hand,
    playable: [TEAL_7.id, WILD.id],
    players: Array.from({ length: players }, (_, seat) => ({
      handCount: seat === 0 ? hand.length : 4,
      points: seat * 10,
    })),
    discardTop: TEAL_4,
    color: 'teal',
    direction: 1,
    penalty: null,
    exposed: null,
    drawCount: 50,
    discardCount: 1,
    current: 0,
    step: 'play',
    passOn: true,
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

function show(view: PileView): void {
  receive({
    type: 'state',
    view,
    seats: view.players.map((_, seat) => ({ name: NAMES[seat]!, connected: true })),
    deadline: null,
    seedHash: null,
  });
}

function join(): void {
  act(() => {
    socket().open();
  });
  receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Mira' });
}

function open(view: PileView = pile()): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />
      </StatsProvider>
    </PlayerProvider>,
  );
  join();
  show(view);
}

const moves = (): unknown[] =>
  socket().sent.filter((message) => (message as { type?: string }).type !== 'join');

const button = (name: string | RegExp): HTMLButtonElement =>
  screen.getByRole<HTMLButtonElement>('button', { name });
const query = (name: string | RegExp) => screen.queryByRole('button', { name });
const tap = (name: string | RegExp) => userEvent.click(button(name));
const cardsOfHand = (): HTMLButtonElement[] =>
  within(screen.getByRole('group', { name: /^Your hand/ })).getAllByRole('button');
const enabledCards = (): (string | null)[] =>
  cardsOfHand()
    .filter((card) => !card.disabled)
    .map((card) => card.getAttribute('aria-label'));

beforeEach(() => {
  sockets = [];
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'elementFromPoint');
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

async function dragToPile(name: string): Promise<void> {
  vi.useFakeTimers();
  try {
    pointer('pointerDown', button(name), 0);
    pointer('pointerMove', window, 30);
    const target = button(/play the selected card here$/);
    expect(target.dataset.drop).toBe('true');
    document.elementFromPoint = () => target;
    pointer('pointerUp', window, 30);
    await act(() => vi.runAllTimersAsync());
  } finally {
    vi.useRealTimers();
  }
}

describe('playing', () => {
  it('lets only the cards that fit be tapped', () => {
    open();
    expect(enabledCards()).toEqual(['teal 7, can be used', 'wild, can be used']);
    expect(button('amber 3').disabled).toBe(true);
  });

  it('raises only the selected card', async () => {
    const standing = () =>
      cardsOfHand()
        .filter((card) => (card.firstElementChild as HTMLElement).style.transform !== '')
        .map((card) => card.getAttribute('aria-label'));
    open();
    expect(standing()).toEqual([]);

    await tap('teal 7, can be used');
    expect(standing()).toEqual(['teal 7, can be used']);
  });

  it('lets no card be tapped outside your turn', () => {
    open(pile({ current: 1, playable: [] }));
    expect(enabledCards()).toEqual([]);
    expect(button('Draw').disabled).toBe(true);
    expect(button(/^Draw pile/).disabled).toBe(true);
    expect(button('Play').disabled).toBe(true);
  });

  it.each([
    ['a second tap', 'teal 7, can be used'],
    ['the button', 'Play'],
    ['the pile', /play the selected card here$/],
  ])('plays a selected card with %s', async (_, second) => {
    open();
    await tap('teal 7, can be used');
    expect(moves()).toEqual([]);
    await tap(second);
    expect(moves()).toEqual([{ type: 'play', cardId: TEAL_7.id }]);
  });

  it('plays a card that is dragged to the pile, once', async () => {
    open();
    expect(button(/^Pile, top card/).dataset.drop).toBeUndefined();
    await dragToPile('teal 7, can be used');
    expect(moves()).toEqual([{ type: 'play', cardId: TEAL_7.id }]);
  });

  it('asks the color of a Wild that is dragged to the pile', async () => {
    open();
    await dragToPile('wild, can be used');
    expect(screen.getByRole('dialog', { name: 'Choose a color' })).toBeDefined();
    expect(moves()).toEqual([]);
  });

  it('plays nothing with the second click of a double click on the pile', async () => {
    open();
    await tap('teal 7, can be used');
    fireEvent.click(button(/play the selected card here$/), { detail: 2 });
    expect(moves()).toEqual([]);
  });

  it('keeps the drawn card only on a click of its own', () => {
    open(pile({ step: 'drawn', playable: [TEAL_7.id] }));
    fireEvent.click(button('Keep it'), { detail: 2 });
    expect(moves()).toEqual([]);
    fireEvent.click(button('Keep it'), { detail: 1 });
    expect(moves()).toEqual([{ type: 'keep' }]);
  });

  it('asks the color of a Wild by name and shape, in two taps', async () => {
    open();
    await tap('wild, can be used');
    const dialog = screen.getByRole('dialog', { name: 'Choose a color' });
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((choice) => choice.getAttribute('aria-label') ?? choice.textContent),
    ).toEqual(['Amber, circle', 'Teal, triangle', 'Violet, diamond', 'Coral, square', 'Cancel']);
    await tap('Violet, diamond');
    expect(moves()).toEqual([{ type: 'play', cardId: WILD.id, color: 'violet' }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('plays nothing when the color choice is left', async () => {
    open();
    await tap('wild, can be used');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(moves()).toEqual([]);
  });

  it.each([
    ['Play it', { type: 'play', cardId: TEAL_7.id }],
    ['Keep it', { type: 'keep' }],
  ])('offers "%s" after a draw that fits', async (name, sent) => {
    open();
    await tap('Draw');
    expect(moves()).toEqual([{ type: 'draw' }]);
    show(pile({ step: 'drawn', playable: [TEAL_7.id] }));
    expect(button(/^Draw pile/).disabled).toBe(true);
    await tap(name);
    expect(moves()).toEqual([{ type: 'draw' }, sent]);
  });

  it('shows the color in play with a shape and a word', () => {
    open();
    const middle = screen.getByRole('region', { name: 'Draw pile and pile' });
    expect(within(middle).getByRole('img', { name: 'triangle' })).toBeDefined();
    expect(within(middle).getByText('Teal')).toBeDefined();
    expect(button(/^Pile, top card teal 4, color in play teal/)).toBeDefined();
  });
});

describe('penalty', () => {
  const facing = {
    penalty: { count: 6, kind: 'wildFour' as const },
    hand: [TEAL_7, WILD_4],
    playable: [WILD_4.id],
  };

  it('shows its size and lets a draw card be added or all be taken', async () => {
    open(pile(facing));
    expect(screen.getByRole('img', { name: 'Penalty +6' }).textContent).toBe('+6');
    expect(screen.getByText('Add a draw card or take 6')).toBeDefined();
    expect(enabledCards()).toEqual(['wild +4, can be used']);
    expect(button(/^Draw pile/).disabled).toBe(true);
    await tap('Take 6');
    expect(moves()).toEqual([{ type: 'take' }]);
  });

  it('passes it on with the draw card', async () => {
    open(pile(facing));
    await tap('wild +4, can be used');
    await tap('Coral, square');
    expect(moves()).toEqual([{ type: 'play', cardId: WILD_4.id, color: 'coral' }]);
  });

  it('offers only to take it when no card can be added or the option is off', () => {
    open(pile({ ...facing, passOn: false, playable: [] }));
    expect(screen.getByText('Take 6 cards')).toBeDefined();
    expect(button('Take 6')).toBeDefined();
    expect(enabledCards()).toEqual([]);
  });

  it('says in words what was passed on', () => {
    open(pile({ current: 1, playable: [] }));
    receive({
      type: 'events',
      events: [{ type: 'played', player: 1, cardId: WILD_4.id, face: WILD_4.face, color: 'teal' }],
    });
    show(pile(facing));
    expect(screen.getByText('Mira passed on 4: you face +6')).toBeDefined();
  });

  it('says who took a penalty at once', () => {
    open();
    receive({
      type: 'events',
      events: [
        { type: 'played', player: 0, cardId: CORAL_2.id, face: CORAL_2.face, color: 'coral' },
        { type: 'turnEnded', player: 0 },
        { type: 'drewCards', player: 1, count: 2, reason: 'penalty' },
        { type: 'turnEnded', player: 1 },
      ],
    });
    show(pile());
    expect(screen.getByText('You played +2: Mira took 2')).toBeDefined();
  });
});

describe('last card', () => {
  const two = { hand: [TEAL_7, AMBER_3], playable: [TEAL_7.id] };

  it('can be called before the card is played', async () => {
    open(pile(two));
    await tap('Last card!');
    expect(button('Last card!').getAttribute('aria-pressed')).toBe('true');
    await tap('teal 7, can be used');
    await tap('Play');
    expect(moves()).toEqual([{ type: 'play', cardId: TEAL_7.id, call: true }]);
  });

  it('is off again on a second turn in a row', async () => {
    open(pile({ hand: [TEAL_BLOCK, AMBER_3], playable: [TEAL_BLOCK.id] }));
    await tap('Last card!');
    await tap('teal block, can be used');
    await tap('Play');
    show(pile({ hand: [AMBER_3], playable: [] }));
    await tap('Draw');
    show(pile({ hand: [AMBER_3, TEAL_7], step: 'drawn', playable: [TEAL_7.id] }));
    expect(button('Last card!').getAttribute('aria-pressed')).toBe('false');
    await tap('Play it');
    expect(moves()).toEqual([
      { type: 'play', cardId: TEAL_BLOCK.id, call: true },
      { type: 'draw' },
      { type: 'play', cardId: TEAL_7.id },
    ]);
  });

  it('is not offered with more cards or outside your turn', () => {
    open();
    expect(query('Last card!')).toBeNull();
    show(pile({ ...two, current: 1, playable: [] }));
    expect(query('Last card!')).toBeNull();
  });

  it.each([0, 1] as const)('can be called late, on the turn of seat %i', async (current) => {
    open(pile({ hand: [TEAL_7], current, exposed: 0, playable: [] }));
    expect(query(/^Catch!/)).toBeNull();
    await tap('Last card!');
    expect(moves()).toEqual([{ type: 'call' }]);
  });

  it.each([0, 1] as const)(
    'lets the others catch who forgot, on the turn of seat %i',
    async (current) => {
      open(pile({ current, exposed: 1 }));
      await tap('Catch! Mira');
      expect(moves()).toEqual([{ type: 'catch' }]);
      show(pile({ current }));
      expect(query(/^Catch!/)).toBeNull();
    },
  );
});

describe('table', () => {
  it.each([3, 6])('shows the others of %i players and the direction', (players) => {
    open(pile({}, players));
    const others = within(screen.getByRole('list', { name: 'Other players' })).getAllByRole(
      'listitem',
    );
    expect(others.map((item) => item.getAttribute('aria-label')?.split(',')[0])).toEqual(
      NAMES.slice(1, players),
    );
    expect(screen.getByRole('img', { name: 'Play goes left to right' })).toBeDefined();
    show(pile({ direction: -1 }, players));
    expect(screen.getByRole('img', { name: 'Play goes right to left' })).toBeDefined();
  });

  it('shows no arrow for the direction with one opponent', () => {
    open(pile({}, 2));
    expect(screen.getByRole('listitem', { name: /^Mira, 4 cards/ })).toBeDefined();
    expect(screen.queryByRole('img', { name: /^Play goes/ })).toBeNull();
  });

  it('names every button', () => {
    open(pile({ exposed: 1 }, 6));
    const named = screen.getAllByRole('button', { name: /\S/ });
    expect(named).toHaveLength(screen.getAllByRole('button').length);
  });

  it('sorts the hand by number or color', async () => {
    open(pile({ hand: [WILD, TEAL_3, AMBER_7] }));
    const names = () => cardsOfHand().map((card) => card.getAttribute('aria-label')!.split(',')[0]);
    expect(names()).toEqual(['teal 3', 'amber 7', 'wild']);
    await tap('Sorted by number');
    expect(button('Sorted by color')).toBeDefined();
    expect(names()).toEqual(['amber 7', 'teal 3', 'wild']);
  });

  it('names the winner once the game is over', () => {
    open();
    show(pile({ status: 'finished', winner: 1, endReason: 'completed', playable: [] }));
    expect(screen.getByRole('heading', { name: 'Mira wins' })).toBeDefined();
    expect(query('Draw')).toBeNull();
  });

  it('takes the game up again after a reconnect', async () => {
    open();
    await tap('teal 7, can be used');
    act(() => {
      socket().drop();
    });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    join();
    show(pile({ hand: [AMBER_3], current: 1, playable: [] }));
    expect(cardsOfHand()).toHaveLength(1);
    expect(button('Play').disabled).toBe(true);
  });
});

describe('the menu of a Pile-up table', () => {
  const NOTE = 'Draw cards cannot be passed on';

  it.each([true, false])('says when passing on is off: %s', async (passOn) => {
    open(pile({ passOn }));

    await tap('Game menu');

    expect(screen.queryByText(NOTE) === null).toBe(passOn);
  });

  it('opens the rules over the table and closes them with Escape', async () => {
    open(pile({ passOn: false }));
    await tap('Game menu');

    await tap('How to play');
    const rules = within(screen.getByRole('dialog', { name: 'How to play Pile-up' }));
    for (const heading of ['The last card', 'Wild +4', 'Passing on']) {
      expect(rules.getByRole('heading', { name: heading })).toBeDefined();
    }
    expect(rules.getByText(`${NOTE} in this game.`)).toBeDefined();
    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(query('How to play')).not.toBeNull();
    expect(sockets).toHaveLength(1);
  });
});
