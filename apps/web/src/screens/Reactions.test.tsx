import { newGame, viewFor } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { setReactionsHidden } from '../data/reactions';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { GameScreen } from './GameScreen';

class FakeSocket extends EventTarget {
  readyState = 1;
  sent: unknown[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.readyState = 3;
  }
  receive(message: ServerMessage): void {
    act(() => {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    });
  }
}

let socket: FakeSocket;
const factory = (): WebSocket => {
  socket = new FakeSocket();
  return socket as unknown as WebSocket;
};

const seat = { name: 'Ana', connected: true };

const state = (opponent: { bot?: true; connected?: boolean } = {}): ServerMessage => ({
  type: 'state',
  view: viewFor(newGame('standard', 'seed', 0), 0),
  seats: [seat, { ...seat, name: 'Ben Bos', ...opponent }],
  deadline: null,
  seedHash: null,
});

const gameOver: ServerMessage = {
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

async function open(first: ServerMessage = state()) {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />
      </StatsProvider>
    </PlayerProvider>,
  );
  await act(async () => {});
  socket.receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Ben Bos' });
  socket.receive(first);
}

const button = () => screen.queryByRole('button', { name: 'Send a reaction' });
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const from = (seatIndex: 0 | 1) => {
  socket.receive({ type: 'reaction', from: seatIndex, reaction: 'clap' });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setReactionsHidden(false);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('quick reactions', () => {
  it('opens the six by name, sends one and closes them', async () => {
    await open();
    click('Send a reaction');
    const names = ['clapping', 'nervous smile', 'surprised', 'celebrating', 'thinking', 'waving'];
    for (const name of names) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    click('waving');
    expect(socket.sent).toContainEqual({ type: 'react', reaction: 'wave' });
    expect(screen.queryByRole('group', { name: 'Reactions' })).toBeNull();
  });

  it('shows the reaction of either player for two seconds', async () => {
    await open();
    from(1);
    expect(screen.getByText('Ben: clapping')).toBeTruthy();
    from(0);
    expect(screen.getByText('You: clapping')).toBeTruthy();
    wait(2000);
    expect(screen.queryByText(/clapping/)).toBeNull();
  });

  it('hides those of the opponent only, from the menu, and shows them again', async () => {
    await open();
    click('Game menu');
    click('Hide reactions');
    from(1);
    from(0);
    expect(screen.queryByText('Ben: clapping')).toBeNull();
    expect(screen.getByText('You: clapping')).toBeTruthy();
    expect(localStorage.getItem('milestones.hideReactions')).toBe('on');

    click('Game menu');
    click('Show reactions');
    from(1);
    expect(screen.getByText('Ben: clapping')).toBeTruthy();
  });

  it('stays on the result page until the opponent leaves', async () => {
    await open();
    socket.receive(state());
    socket.receive(gameOver);
    expect(screen.getByRole('heading', { name: 'You win!' })).toBeTruthy();
    expect(button()).toBeTruthy();
    from(1);
    expect(screen.getByText('Ben: clapping')).toBeTruthy();

    socket.receive(state({ connected: false }));
    expect(button()).toBeNull();
  });

  it('is not there against the bot', async () => {
    await open(state({ bot: true }));
    expect(button()).toBeNull();
    click('Game menu');
    expect(screen.queryByRole('button', { name: 'Hide reactions' })).toBeNull();
  });
});
