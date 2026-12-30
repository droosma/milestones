import { type DozenView, type DozenViewSlot } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFakePlayerClient, PlayerProvider } from '../../data/player';
import { createFakeStatsClient, StatsProvider } from '../../data/stats';
import { FakeSocket } from '../../data/test-socket';
import { GameScreen } from '../GameScreen';

const NAMES = ['Ana', 'Mira', 'Ben', 'Noor'];

type Events = Extract<ServerMessage, { type: 'events' }>['events'];

let socket: FakeSocket;
const factory = (url: string): WebSocket => {
  socket = new FakeSocket(url);
  return socket as unknown as WebSocket;
};

const card = (id: number, value: number) => ({ id, value });
const GRID: DozenViewSlot[] = [card(1, 5), card(2, 7), ...Array<'down'>(10).fill('down')];
const GRIDS = [
  [card(1, 5), card(2, 7), card(3, 2), null, ...Array<null>(8).fill(null)],
  [card(4, 1), card(5, -2), ...Array<null>(10).fill(null)],
];

function dozen(players: number, patch: Partial<DozenView> = {}, points = [0, 0, 0, 0]): DozenView {
  return {
    profileId: 'dozen',
    you: 0,
    players: Array.from({ length: players }, (_, seat) => ({ grid: GRID, points: points[seat]! })),
    discardTop: card(40, 4),
    drawCount: 100,
    discardCount: 1,
    drawn: null,
    current: 1,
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

function receive(message: ServerMessage): void {
  act(() => {
    socket.receive(message);
  });
}

function show(
  view: DozenView,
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
  view: DozenView,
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

const grids = (players: number) => Array.from({ length: players }, (_, seat) => GRIDS[seat % 2]!);

function handEnd(players: number, points: number[], next: boolean): Events {
  return [
    {
      type: 'handEnded',
      handNumber: 1,
      wentOut: 1,
      grids: grids(players),
      points: points.slice(0, players),
      doubled: true,
    },
    next
      ? { type: 'handStarted', handNumber: 2, starter: 1 }
      : { type: 'gameEnded', winner: players > 2 ? 2 : 0 },
  ];
}

function gameOver(
  players: number,
  patch: Partial<Extract<ServerMessage, { type: 'gameOver' }>> = {},
): void {
  const each = <T,>(value: (seat: number) => T): T[] =>
    Array.from({ length: players }, (_, seat) => value(seat));
  receive({
    type: 'gameOver',
    winner: 0,
    endReason: 'completed',
    seed: 'seed',
    rematchVotes: each(() => false),
    rematchGameId: null,
    summary: {
      hands: 2,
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
    handPenalties: [each((seat) => 20 + seat), each((seat) => 8 + seat)],
    columns: each((seat) => 3 - seat),
    handsClosed: each((seat) => (seat === 0 ? 1 : 0)),
    ...(players > 2 && { places: each((seat) => seat + 1) }),
    ...patch,
  });
}

const sheet = () => within(screen.getByRole('dialog'));
const rows = () => sheet().getAllByRole('listitem');
const tiles = () => screen.getByRole('region', { name: 'Key stats' }).textContent;
const player = (index: number) =>
  within(screen.getByRole('region', { name: 'Players' })).getByText(NAMES[index]!);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(cleanup);

describe('the end of a hand', () => {
  it.each([2, 4])('shows how every total of %i players is made up', async (count) => {
    open(dozen(count));
    receive({ type: 'events', events: handEnd(count, [14, 98, 14, -1], true) });
    show(dozen(count, { handNumber: 2 }, [14, 98, 14, -1]));

    expect(sheet().getByRole('heading', { name: 'Mira closed the hand' })).toBeDefined();
    expect(rows()).toHaveLength(count);
    expect(rows()[0]!.textContent).toContain('Sum 14');
    expect(rows()[0]!.textContent).not.toContain('Doubled');
    expect(rows()[1]!.textContent).toContain('Sum -1 · Doubled: 98');
    expect(sheet().getByRole('img', { name: 'Mira, row 1, column 2: -2' })).toBeDefined();
    expect(
      sheet().getByRole('progressbar', { name: 'Mira: 98 of 100 points, fewer is better' }),
    ).toBeDefined();
    expect(sheet().getByText(/^Fewer points is better/)).toBeDefined();

    await userEvent.click(sheet().getByRole('button', { name: 'Next hand' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Next hand outside the list of players, which scrolls', () => {
    open(dozen(2, { handNumber: 2 }, [14, 8]), { lastHandEnd: handEnd(2, [14, 8], true) });

    const list = sheet().getByRole('list');
    expect(list.contains(sheet().getByRole('button', { name: 'Next hand' }))).toBe(false);
  });

  it('turns only the cards that were face down', () => {
    open(dozen(2));
    receive({ type: 'events', events: handEnd(2, [14, 0], true) });
    show(dozen(2, { handNumber: 2 }, [14, 0]));

    const turned = [...screen.getByRole('dialog').querySelectorAll('[data-reveal]')].map((each) =>
      each.getAttribute('aria-label'),
    );
    expect(turned).toEqual(['You, row 1, column 3: 2']);
  });

  it('shows the sheet after a reload until it was closed', async () => {
    const view = dozen(2, { handNumber: 2 }, [14, 8]);
    open(view, { lastHandEnd: handEnd(2, [14, 8], true) });
    expect(screen.getByRole('dialog')).toBeDefined();
    await userEvent.click(sheet().getByRole('button', { name: 'Next hand' }));
    cleanup();

    open(view, { lastHandEnd: handEnd(2, [14, 8], true) });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the end of a game', () => {
  const finish = (
    count: number,
    points: number[],
    winner: NonNullable<DozenView['winner']>,
    race?: true,
  ) => {
    open(dozen(count, { ...(race && { race }) }));
    receive({ type: 'events', events: handEnd(count, points, false) });
    const patch = {
      status: 'finished' as const,
      winner,
      endReason: 'completed' as const,
    };
    show(dozen(count, { ...patch, ...(race && { race }) }, points));
    gameOver(count, { winner, ...(race && { race, handPenalties: [points.slice(0, count)] }) });
  };

  it.each([
    [2, 0, 'You win!'],
    [4, 2, 'Ben wins'],
  ] as const)(
    'of %i players shows the sheet and then the result',
    async (count, winner, headline) => {
      finish(count, [14, 101, 9, 30], winner);

      expect(sheet().getByRole('heading', { name: headline })).toBeDefined();
      expect(screen.queryByRole('region', { name: 'Players' })).toBeNull();
      await userEvent.click(sheet().getByRole('button', { name: 'See result' }));

      expect(screen.getByRole('heading', { name: headline })).toBeDefined();
      expect(screen.getByRole('table', { name: 'Points per hand' })).toBeDefined();
      expect(tiles()).toBe('Avg turn5.0 sBest hand8Columns3Hands closed1');
    },
  );

  it('lists the places by fewest points, also of two', async () => {
    open(dozen(2, { status: 'finished', winner: 1, endReason: 'completed' }, [30, 12]));
    gameOver(2, { winner: 1 });

    const places = screen.getByRole('region', { name: 'Players' }).textContent;
    expect(places).toMatch(/^1\..*Mira.*12.*2\..*Ana.*30/);
  });

  it('shows the points of a race without the totals to 100', async () => {
    finish(2, [3, 20], 0, true);

    expect(sheet().queryByRole('progressbar')).toBeNull();
    expect(sheet().getByText('The lowest sum wins.')).toBeDefined();
    await userEvent.click(sheet().getByRole('button', { name: 'See result' }));

    expect(screen.getByRole('heading', { name: 'You win the race!' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'Players' }).textContent).toContain('20points');
    expect(screen.getByRole('table', { name: 'Points per hand' })).toBeDefined();
  });

  it('goes to the result at once after a resign, and offers a rematch', async () => {
    open(dozen(2));
    receive({ type: 'events', events: [{ type: 'gameEnded', winner: 0 }] });
    show(dozen(2, { status: 'finished', winner: 0, endReason: 'resign' }));
    gameOver(2, { endReason: 'resign', handPenalties: [] });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tiles()).toContain('Best hand–');
    await userEvent.click(screen.getByRole('button', { name: 'Rematch Mira' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'rematch' });
    expect(player(1)).toBeDefined();
  });

  it('says why a game ended by a timeout', () => {
    open(dozen(2, { status: 'finished', winner: 0, endReason: 'timeout-forfeit' }));
    gameOver(2, { endReason: 'timeout-forfeit' });

    expect(screen.getByText(/did not respond/)).toBeDefined();
  });

  it('shows the result of a game opened after its end', () => {
    open(dozen(4, { status: 'finished', winner: 0, endReason: 'completed' }, [9, 101, 14, 30]));
    gameOver(4);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Home' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'Shuffle check' })).toBeDefined();
  });
});
