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
const TEAL_4 = find((f) => f.kind === 'number' && f.color === 'teal' && f.value === 4);
const TEAL_7 = find((f) => f.kind === 'number' && f.color === 'teal' && f.value === 7);

const NAMES = ['Ana', 'Mira', 'Ben', 'Noor'];

let socket: FakeSocket;
const factory = (url: string): WebSocket => {
  socket = new FakeSocket(url);
  return socket as unknown as WebSocket;
};

function pile(players: number, patch: Partial<PileView> = {}): PileView {
  return {
    profileId: 'pileup',
    you: 0,
    hand: [TEAL_7],
    playable: [],
    players: Array.from({ length: players }, (_, seat) => ({ handCount: 4, points: seat * 10 })),
    discardTop: TEAL_4,
    color: 'teal',
    direction: 1,
    penalty: null,
    exposed: null,
    drawCount: 50,
    discardCount: 1,
    current: 1,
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
    socket.receive(message);
  });
}

function show(
  view: PileView,
  extra: Partial<Extract<ServerMessage, { type: 'state' }>> = {},
): void {
  receive({
    type: 'state',
    view,
    seats: view.players.map((_, seat) => ({ name: NAMES[seat]!, connected: true })),
    deadline: null,
    seedHash: null,
    ...extra,
  });
}

function open(
  view: PileView,
  extra: Partial<Extract<ServerMessage, { type: 'state' }>> = {},
): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />
      </StatsProvider>
    </PlayerProvider>,
  );
  act(() => {
    socket.open();
  });
  receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Mira' });
  show(view, extra);
}

const HAND_END: Extract<ServerMessage, { type: 'events' }>['events'] = [
  {
    type: 'handEnded',
    handNumber: 1,
    wentOut: 1,
    scored: 102,
    held: [
      { numbers: 12, twenties: 2, fifties: 1 },
      { numbers: 0, twenties: 0, fifties: 0 },
    ],
  },
  { type: 'handStarted', handNumber: 2, starter: 1 },
];

const NEXT = pile(2, {
  handNumber: 2,
  players: [
    { handCount: 7, points: 0 },
    { handCount: 7, points: 102 },
  ],
});

function over(players: number, patch: { race?: true; endReason?: 'completed' | 'resign' } = {}) {
  const points = (winner: number, scored: number) =>
    Array.from({ length: players }, (_, seat) => (seat === winner ? scored : 0));
  receive({
    type: 'gameOver',
    winner: 0,
    endReason: patch.endReason ?? 'completed',
    seed: 'seed',
    rematchVotes: points(0, 0).map(() => false),
    rematchGameId: null,
    summary: {
      hands: 3,
      milestones: 0,
      penalty: 0,
      hits: 0,
      blocksPlayed: 0,
      blocksReceived: 0,
      timeouts: 0,
      drops: 0,
      reconnects: 0,
      turnMs: [4000, 6000],
    },
    startedAt: 0,
    endedAt: 600_000,
    handPenalties: patch.race
      ? [points(0, 0)]
      : [points(0, 300), points(1, 40), points(0, 210), points(0, 0), points(0, 0)],
    ...(!patch.race && { handWinners: [0, 1, 0, 0, null] }),
    ...(players > 2 && { places: Array.from({ length: players }, (_, seat) => seat + 1) }),
    ...(patch.race && { race: true as const }),
  });
}

const tiles = (): (string | null)[] =>
  [...screen.getByRole('region', { name: 'Key stats' }).children].map((tile) => tile.textContent);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(cleanup);

describe('the end of a hand', () => {
  it('shows who won, how the points are made up and the way to 500, until closed', async () => {
    open(pile(2));
    receive({ type: 'events', events: HAND_END });
    show(NEXT);
    const sheet = screen.getByRole('dialog', { name: 'Mira won the hand' });
    expect(within(sheet).getByText('Holds 2 × 20 + 1 × 50 + numbers 12 = 102')).toBeDefined();
    expect(
      within(sheet).getByRole<HTMLProgressElement>('progressbar', {
        name: 'Mira: 102 of 500 points',
      }).value,
    ).toBe(102);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Next hand' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Next hand outside the list of players, which scrolls', () => {
    open(NEXT, { lastHandEnd: HAND_END });
    const sheet = screen.getByRole('dialog');
    const list = within(sheet).getByRole('list');
    expect(list.contains(within(sheet).getByRole('button', { name: 'Next hand' }))).toBe(false);
  });

  it('shows the sheet again after a reload, from the state of the join', () => {
    open(NEXT, { lastHandEnd: HAND_END });
    expect(screen.getByRole('dialog', { name: 'Mira won the hand' })).toBeDefined();
  });

  it('shows no points in a race', () => {
    open(pile(2, { race: true }));
    receive({
      type: 'events',
      events: [
        { type: 'handEnded', handNumber: 1, wentOut: null, scored: 0 },
        { type: 'handStarted', handNumber: 2, starter: 1 },
      ],
    });
    show(pile(2, { race: true, handNumber: 2 }));
    const sheet = screen.getByRole('dialog', { name: 'Nobody won the hand' });
    expect(within(sheet).queryByRole('progressbar')).toBeNull();
  });
});

describe('the result', () => {
  it.each([2, 4])('shows the winner, the hands and the tiles for %i players', async (players) => {
    open(pile(players));
    show(pile(players, { status: 'finished', winner: 0, endReason: 'completed' }));
    over(players);
    expect(screen.getByRole('heading', { name: 'You win!' })).toBeDefined();
    const hands = screen.getByRole('table', { name: 'Points per hand' });
    expect(within(hands).getAllByRole('row')).toHaveLength(6);
    expect(tiles()).toEqual(['Avg turn5.0 s', 'Hands won3', 'Points510', 'Best hand300']);
    expect(screen.queryByText(/milestones/)).toBeNull();
    expect(screen.queryByText('1.') !== null).toBe(players > 2);
    await userEvent.click(
      screen.getByRole('button', { name: players > 2 ? 'Play again' : 'Rematch Mira' }),
    );
    expect(socket.sent).toContainEqual({ type: 'rematch' });
  });

  it('shows no points in a race', () => {
    open(pile(2, { race: true }));
    show(pile(2, { race: true, status: 'finished', winner: 0, endReason: 'completed' }));
    over(2, { race: true });
    expect(screen.getByRole('heading', { name: 'You win the race!' })).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
    expect(tiles()).toEqual(['Avg turn5.0 s', 'Hands won1']);
  });

  it('shows after a resign', () => {
    open(pile(2));
    show(pile(2, { status: 'finished', winner: 0, endReason: 'resign' }));
    over(2, { endReason: 'resign' });
    expect(screen.getByRole('heading', { name: 'You win!' })).toBeDefined();
  });

  it('shows for a game opened after its end', () => {
    open(pile(2, { status: 'finished', winner: 0, endReason: 'completed' }));
    over(2);
    expect(screen.getByRole('heading', { name: 'You win!' })).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('recap', () => {
  it('says in a line what the others did, until the next move', () => {
    open(pile(2, { current: 0 }), {
      lastMoves: [
        { type: 'drewCards', player: 1, count: 1, reason: 'turn' },
        { type: 'played', player: 1, cardId: TEAL_4.id, face: TEAL_4.face, color: 'teal' },
        { type: 'turnEnded', player: 1 },
      ],
    });
    expect(screen.getByText('Mira drew a card and played teal 4.')).toBeDefined();
    receive({ type: 'events', events: [{ type: 'turnEnded', player: 0 }] });
    show(pile(2));
    expect(screen.queryByText('Mira drew a card and played teal 4.')).toBeNull();
  });
});
