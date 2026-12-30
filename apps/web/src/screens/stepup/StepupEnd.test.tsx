import type { StepupCard, StepupView } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFakePlayerClient, PlayerProvider } from '../../data/player';
import { createFakeStatsClient, StatsProvider } from '../../data/stats';
import { FakeSocket } from '../../data/test-socket';
import { GameScreen } from '../GameScreen';

const NAMES = ['Ana', 'Mira', 'Ben', 'Noor', 'Sam'];

let socket: FakeSocket;
const factory = (url: string): WebSocket => {
  socket = new FakeSocket(url);
  return socket as unknown as WebSocket;
};

const num = (id: number, value: number): StepupCard => ({
  id,
  kind: 'number',
  color: 'teal',
  value,
});

function stepup(left: number[], patch: Partial<StepupView> = {}): StepupView {
  return {
    profileId: 'stepup',
    you: 0,
    hand: [num(1, 4)],
    fits: [],
    players: left.map((pileCount, seat) => ({
      handCount: 4,
      pileTop: pileCount === 0 ? null : num(20 + seat, 6),
      pileCount,
      discards: [[], [], [], []],
    })),
    building: Array.from({ length: 4 }, () => ({ number: 0, top: null })),
    drawCount: 60,
    asideCount: 0,
    current: 1,
    step: 'play',
    handNumber: 1,
    handStarter: 0,
    status: 'finished',
    winner: 0,
    endReason: 'completed',
    ...patch,
  };
}

function receive(message: ServerMessage): void {
  act(() => {
    socket.receive(message);
  });
}

function open(view: StepupView, relaxed?: true): void {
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
  receive({
    type: 'joined',
    seat: 0,
    gameId: 'g1',
    opponentName: 'Mira',
    ...(relaxed && { relaxed }),
  });
  show(view);
}

function show(view: StepupView): void {
  receive({
    type: 'state',
    view,
    seats: view.players.map((_, seat) => ({ name: NAMES[seat]!, connected: true })),
    deadline: null,
    seedHash: null,
  });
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
      hands: 1,
      milestones: 0,
      penalty: 0,
      hits: 0,
      blocksPlayed: 0,
      blocksReceived: 0,
      timeouts: 0,
      drops: 0,
      reconnects: 0,
      turnMs: [4000, 8000],
    },
    startedAt: 0,
    endedAt: 600_000,
    handPenalties: [],
    cardsPlayed: each((seat) => 30 - seat),
    ...(players > 2 && { places: each((seat) => seat + 1) }),
    ...patch,
  });
}

const players = () => screen.getByRole('region', { name: 'Players' }).textContent;
const tiles = () => screen.getByRole('region', { name: 'Key stats' }).textContent;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(cleanup);

describe('the end of a game of Step-up', () => {
  it.each([
    [[0, 7], 'You win!', 0],
    [[5, 9, 0, 1], 'Ben wins', 2],
  ] as const)('shows the result of the piles %j after the last card', (left, headline, winner) => {
    open(stepup([...left], { status: 'playing', winner: null, endReason: null }));
    receive({ type: 'events', events: [{ type: 'gameEnded', winner }] });
    show(stepup([...left], { winner }));
    gameOver(left.length, { winner });

    expect(screen.getByRole('heading', { name: headline })).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(players()).toContain(`${20 - left[1]} of 20 own-pile cards played`);
    expect(players()).toContain(`${left[1]}cards left`);
    expect(tiles()).toBe(`Avg turn6.0 sCards played30Longest turn8.0 sOwn pile${left[0]} left`);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/\d hands?\b/)).toBeNull();
    expect(screen.queryByText(/Nobody could play/)).toBeNull();
  });

  it('shows no turn times of an Anytime game', () => {
    open(stepup([0, 7]), true);
    gameOver(2);

    expect(tiles()).toBe('Cards played30Own pile0 left');
  });

  it('lists the places by the fewest cards left, also of two', () => {
    open(stepup([8, 0], { winner: 1 }));
    gameOver(2, { winner: 1 });

    expect(players()).toMatch(/^1\..*Mira.*0cards left.*2\..*Ana.*8cards left/);
  });

  it('counts the own pile of a race', () => {
    open(stepup([0, 1], { race: true }));
    gameOver(2, { race: true });

    expect(screen.getByRole('heading', { name: 'You win the race!' })).toBeDefined();
    expect(players()).toContain('9 of 10 own-pile cards played');
    expect(players()).toContain('1card left');
  });

  it('counts the smaller own pile of a big table', () => {
    open(stepup([0, 3, 4, 5, 6]));
    gameOver(5);

    expect(players()).toContain('12 of 15 own-pile cards played');
  });

  it('says why the fewest cards won when nobody went out', () => {
    open(stepup([3, 7]));
    gameOver(2);

    expect(screen.getByText(/Nobody could play any more/)).toBeDefined();
  });

  it('names no total of who left a group', () => {
    open(stepup([0, 0, 4]));
    gameOver(3, { left: [1] });

    const mira = screen.getByText('Mira · Out').closest('div')!.parentElement!;
    expect(mira.textContent).not.toContain('left');
    expect(mira.textContent).not.toContain('own-pile');
  });

  it('goes to the result after a resign, and asks for a rematch', async () => {
    open(stepup([12, 9], { endReason: 'resign' }));
    gameOver(2, { endReason: 'resign' });

    expect(screen.queryByText(/Nobody could play/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Rematch Mira' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'rematch' });
  });

  it('says why a game ended by a timeout', () => {
    open(stepup([12, 9], { endReason: 'timeout-forfeit' }));
    gameOver(2, { endReason: 'timeout-forfeit' });

    expect(screen.getByText(/did not respond/)).toBeDefined();
  });

  it('shows the result of a game opened after its end', () => {
    open(stepup([0, 4, 5, 6]));
    gameOver(4);

    expect(within(screen.getByRole('region', { name: 'Players' })).getByText('Noor')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'Shuffle check' })).toBeDefined();
  });
});
