import { type PileCard, type PileFace, type PileView, createPileDeck } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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

afterEach(cleanup);

describe('playing', () => {
  it('lets only the cards that fit be tapped', () => {
    open();
    expect(enabledCards()).toEqual(['teal 7, can be used', 'wild, can be used']);
    expect(button('amber 3').disabled).toBe(true);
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
  it.each([2, 6])('shows the others of %i players and the direction', (players) => {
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

  it('names every button', () => {
    open(pile({ exposed: 1 }, 6));
    const named = screen.getAllByRole('button', { name: /\S/ });
    expect(named).toHaveLength(screen.getAllByRole('button').length);
  });

  it('sorts the hand by number or color', async () => {
    open(pile({ hand: [WILD, TEAL_7, AMBER_3] }));
    const names = () => cardsOfHand().map((card) => card.getAttribute('aria-label')!.split(',')[0]);
    expect(names()).toEqual(['amber 3', 'teal 7', 'wild']);
    await tap('Sorted by number');
    expect(button('Sorted by color')).toBeDefined();
    expect(names()).toEqual(['amber 3', 'teal 7', 'wild']);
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
