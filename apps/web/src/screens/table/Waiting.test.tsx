// The table once a turn's time is over (DESIGN.md 6), over the server client.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore } from 'react';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { newGame, viewFor } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';

import { GameContext } from '../../data/game';
import { NoticeContext, type NoticePhase } from '../../data/offline';
import { type ServerGameClient, createServerGameClient } from '../../data/serverGame';
import { TableBody } from './TableScreen';

const NOW = new Date('2026-12-23T12:00:00Z').getTime();
const QUESTION = 'End the game? You win, and Ben gets a strike for not responding.';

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
let client: ServerGameClient;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  client.close();
  vi.useRealTimers();
});

/** The state for seat 0 of a fresh deal in which `starter` is on turn. */
function state(starter: 0 | 1, deadline: number, connected = true, name = 'Ben'): ServerMessage {
  return {
    type: 'state',
    view: viewFor(newGame('standard', 'seed', starter), 0),
    seats: [
      { name: 'Ana', connected: true },
      { name, connected },
    ],
    deadline,
    seedHash: null,
  };
}

function Table({ phase }: { phase: NoticePhase }): JSX.Element {
  useSyncExternalStore(client.subscribe, client.view);
  const notice = { phase, resigning: false, retry: () => {}, undo: () => {} };
  return (
    <NoticeContext.Provider value={notice}>
      <GameContext.Provider value={client}>
        <TableBody />
      </GameContext.Provider>
    </NoticeContext.Provider>
  );
}

function renderTable(
  starter: 0 | 1,
  seconds: number,
  connected = true,
  name = 'Ben',
  phase: NoticePhase = null,
): ReturnType<typeof render> {
  client = createServerGameClient(
    'g1',
    'p1',
    'Ana',
    async () => true,
    () => (socket = new FakeSocket()) as unknown as WebSocket,
  );
  socket.receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: name });
  socket.receive(state(starter, NOW + seconds * 1000, connected, name));
  return render(<Table phase={phase} />);
}

const pass = (seconds: number): void => {
  act(() => {
    vi.advanceTimersByTime(seconds * 1000);
  });
};

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const ring = () => screen.getByRole('progressbar');

describe('on your own turn', () => {
  it('shows no more than a whole turn when the clock runs behind', () => {
    renderTable(0, 90);
    expect(screen.getByText('60s')).toBeDefined();
    expect(ring().getAttribute('aria-valuenow')).toBe('60');
  });

  it('counts the ring down from 60, stands out at 15 and waits calmly at 0', () => {
    renderTable(0, 60);
    expect(screen.getByText('60s')).toBeDefined();
    expect(ring().className).not.toContain('timerUrgent');
    pass(45);
    expect(screen.getByText('15s')).toBeDefined();
    expect(ring().className).toContain('timerUrgent');
    pass(15);
    expect(screen.getByText('Waiting')).toBeDefined();
    expect(ring().className).toContain('timerWaiting');
    expect(ring().className).not.toContain('timerUrgent');
    expect(ring().getAttribute('aria-valuetext')).toBe('Time is up, the game waits');
  });

  it('says what the other player may do, and everything still works', async () => {
    renderTable(0, 60);
    expect(screen.queryByText(/may now end the game/)).toBeNull();
    pass(60);
    expect(screen.getByRole('status').textContent).toBe(
      'Take your time, but Ben may now end the gameDraw a card: tap the draw pile or the discard pile',
    );
    expect(button('End game')).toBeNull();
    await user().click(screen.getByRole('button', { name: /^Draw pile/ }));
    expect(socket.sent).toContainEqual({ type: 'draw', source: 'pile' });
  });
});

describe('a name of 20 characters', () => {
  const NAME = 'Maximiliaan Vreeland'; // 20 characters

  it('stays out of the ring in your turn', () => {
    renderTable(0, 60, true, NAME);
    expect(ring().textContent).toBe('60sYour turn');
    expect(ring().getAttribute('aria-label')).toBe('Turn timer: 60 seconds of 60 seconds left');
  });

  it("is only in the timer's accessible name in the opponent's turn", () => {
    renderTable(1, 60, true, NAME);
    expect(ring().textContent).toBe('60sTheir turn');
    expect(ring().getAttribute('aria-label')).toBe(
      `Turn timer: 60 seconds of 60 seconds left, ${NAME}'s turn`,
    );
    expect(screen.getByRole('status').textContent).toBe('Maximiliaan is playing');
    pass(60);
    expect(ring().getAttribute('aria-label')).toBe(
      `Turn timer: time is up, the game waits, ${NAME}'s turn`,
    );
  });
});

describe('while you wait', () => {
  it('leaves the ring of the opponent calm in its last seconds', () => {
    renderTable(1, 10);
    expect(ring().className).not.toContain('timerUrgent');
  });

  it('offers the end after 60 seconds and asks once', async () => {
    renderTable(1, 60);
    pass(59);
    expect(button('End game')).toBeNull();
    pass(1);
    expect(screen.getByRole('status').textContent).toBe('Ben has not played for a while');

    await user().click(button('End game')!);
    expect(screen.getByRole('group', { name: QUESTION })).toBeDefined();
    expect(document.activeElement).toBe(button('Keep waiting'));
    await user().click(button('Keep waiting')!);
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(document.activeElement).toBe(button('End game'));
    expect(socket.sent).not.toContainEqual({ type: 'claimTimeout' });

    await user().click(button('End game')!);
    await user().click(button('End game')!);
    expect(socket.sent).toContainEqual({ type: 'claimTimeout' });
  });

  it('closes the question when the opponent plays', async () => {
    renderTable(1, 0);
    await user().click(button('End game')!);
    socket.receive(state(1, NOW + 60_000));
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(button('End game')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Ben is playing');
    // The next wait starts with the offer again, not with the old question.
    pass(61);
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(button('End game')).not.toBeNull();
  });

  it('keeps the game open when the server refuses the claim', async () => {
    renderTable(1, 0);
    await user().click(button('End game')!);
    await user().click(button('End game')!);
    socket.receive({
      type: 'error',
      code: 'claim-too-early',
      message: 'Your opponent still has time',
    });
    expect(client.result()).toBeNull();
    expect(screen.getByText('Your opponent still has time')).toBeDefined();
    expect(document.activeElement).toBe(button('End game'));
  });

  it('disables the offer while your own connection is lost', async () => {
    renderTable(1, 0, true, 'Ben', 'offline');
    const offer = () => button('End game') as HTMLButtonElement;
    expect(offer().disabled).toBe(true);
    await user().click(offer());
    expect(screen.queryByText(QUESTION)).toBeNull();
  });

  it('disables the confirmation of an open question when the banner comes', async () => {
    const { rerender } = renderTable(1, 0);
    await user().click(button('End game')!);
    rerender(<Table phase="offline" />);
    expect((button('End game') as HTMLButtonElement).disabled).toBe(true);
  });

  it('disables the confirmation as soon as the connection is lost', async () => {
    renderTable(1, 0);
    await user().click(button('End game')!);
    act(() => {
      socket.dispatchEvent(new CloseEvent('close', { code: 1006 }));
    });
    expect((button('End game') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says that the opponent is disconnected, and offers the end only after 60 seconds', () => {
    renderTable(1, 60, false);
    pass(1);
    const banner = screen.getByText('Ben disconnected');
    expect(banner.getAttribute('role')).toBe('status');
    expect(button('End game')).toBeNull();
    pass(59);
    expect(banner.textContent).toBe('Ben disconnected');
    expect(button('End game')).not.toBeNull();
  });
});
