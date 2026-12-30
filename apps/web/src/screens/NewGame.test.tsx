import { dozenViewFor, newDozenGame, newStepupGame, stepupViewFor } from '@milestones/engine';
import { modeTitle, MyGames, PlayerStats, type ServerMessage } from '@milestones/protocol';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { FakeSocket } from '../data/test-socket';
import { GameScreen } from './GameScreen';
import { PICKER_GAMES, MODE_ORDER } from './modes';

let socket: FakeSocket;
const factory = (url: string): WebSocket => {
  socket = new FakeSocket(url);
  return socket as unknown as WebSocket;
};

const pass = () => act(() => vi.advanceTimersByTimeAsync(0));

async function open(...messages: object[]): Promise<void> {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />
      </StatsProvider>
    </PlayerProvider>,
  );
  await pass();
  await act(async () => {
    socket.open();
    for (const message of messages) socket.receive(message as ServerMessage);
  });
}

const joined = { type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Ben' };
const state = (view: object) => ({
  type: 'state',
  view,
  seats: [
    { name: 'Ana', connected: true },
    { name: 'Ben', connected: true },
  ],
  deadline: null,
  seedHash: null,
});
const dozen = dozenViewFor(newDozenGame('seed'), 0);
const reload = () => screen.queryByText('Reload to open this game');

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a game that this page cannot draw', () => {
  it('asks to reload for Blind Dozen', async () => {
    await open(joined, state(dozen));
    expect(reload()).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
  });

  it('asks to reload for Step-up', async () => {
    await open(joined, state(stepupViewFor(newStepupGame('seed'), 0)));
    expect(reload()).not.toBeNull();
  });

  it('asks to reload for the state of a mode it does not know', async () => {
    await open(joined, state({ ...dozen, profileId: 'later' }));
    expect(reload()).not.toBeNull();
  });

  it('asks to reload for a waiting room of a mode it does not know', async () => {
    await open(joined, { type: 'room', mode: 'later' });
    expect(reload()).not.toBeNull();
  });

  it('ignores another message it does not know', async () => {
    await open(joined, { type: 'somethingElse' });
    expect(reload()).toBeNull();
  });
});

describe('a list with a game of a mode this page does not know', () => {
  it('is read, and names it New game', () => {
    const games = MyGames.parse({
      open: [],
      finished: [
        {
          gameId: 'g1',
          mode: 'later',
          endedAt: 0,
          won: true,
          endReason: 'completed',
          opponent: 'Ben',
          friend: 'none',
        },
      ],
      rematches: [],
      friendRequests: [],
      invites: [],
      searches: [],
    });
    const { mode } = games.finished[0]!;
    expect(modeTitle(mode)).toBe('New game');
    expect(modeTitle(mode, true)).toBe('New game · Race');
  });

  it('keeps the stats readable', async () => {
    const stats = (await createFakeStatsClient().stats())!;
    const record = { games: 1, wins: 1, losses: 0 };
    const read = PlayerStats.parse({ ...stats, modes: { ...stats.modes, later: record } });
    expect(read.modes).toEqual(stats.modes);
  });
});

describe('Blind Dozen', () => {
  it('is not offered yet', () => {
    expect(PICKER_GAMES.map((game) => game.id)).toEqual(['milestones', 'pileup']);
    expect(MODE_ORDER).not.toContain('dozen');
  });
});

describe('Step-up', () => {
  it('is not offered yet', () => {
    expect(PICKER_GAMES.map((game) => game.id)).toEqual(['milestones', 'pileup']);
    expect(MODE_ORDER).not.toContain('stepup');
  });
});
