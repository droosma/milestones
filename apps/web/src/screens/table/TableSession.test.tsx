// Resign, the connection banner and the server-driven turn ring of the table.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  GameContext,
  type GameClient,
  type TableView,
  createFakeGameClient,
} from '../../data/game';
import { Board } from './Board';
import { ClaimTimeout } from './ClaimTimeout';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderBoard(client: GameClient): void {
  render(
    <GameContext.Provider value={client}>
      <Board />
    </GameContext.Provider>,
  );
}

/** The fake client of the Standard scene, its view patched: the fake itself
 *  always reports both players connected and no deadline. */
function patchedClient(patch: Partial<TableView>): GameClient {
  const client = createFakeGameClient('standard-hand3');
  const view = { ...client.view(), ...patch };
  return { ...client, view: () => view };
}

describe('Resign', () => {
  async function openSheet(): Promise<ReturnType<typeof vi.fn>> {
    const resign = vi.fn();
    renderBoard({ ...createFakeGameClient('standard-hand3'), resign });
    await userEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    await userEvent.click(screen.getByRole('button', { name: 'Resign' }));
    expect(screen.getByRole('dialog', { name: 'Resign this game?' })).toBeDefined();
    expect(resign).not.toHaveBeenCalled();
    return resign;
  }

  it('resigns after the confirmation and closes the sheet', async () => {
    const resign = await openSheet();
    await userEvent.click(screen.getByRole('button', { name: 'Resign' }));
    expect(resign).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the sheet on Keep playing without resigning', async () => {
    const resign = await openSheet();
    await userEvent.click(screen.getByRole('button', { name: 'Keep playing' }));
    expect(resign).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the focus in the sheet and closes it on Escape', async () => {
    const resign = await openSheet();
    const keep = screen.getByRole('button', { name: 'Keep playing' });
    expect(document.activeElement).toBe(keep);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Resign' }));
    await userEvent.tab();
    expect(document.activeElement).toBe(keep);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(resign).not.toHaveBeenCalled();
  });
});

describe('Connection banner', () => {
  it('shows nothing while both players are connected', () => {
    renderBoard(createFakeGameClient('standard-hand3'));
    expect(screen.queryByText(/disconnected|Reconnecting/)).toBeNull();
  });

  it('counts down the grace period of a disconnected opponent', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    renderBoard(
      patchedClient({
        connection: { you: 'connected', opponent: 'reconnecting', opponentGraceEndsAt: 42_000 },
      }),
    );
    expect(screen.getByText('Mira K. disconnected — 0:42').getAttribute('role')).toBe('status');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText('Mira K. disconnected — 0:40')).toBeDefined();
  });

  it('shows that you are reconnecting', () => {
    renderBoard(
      patchedClient({
        connection: { you: 'reconnecting', opponent: 'connected', opponentGraceEndsAt: null },
      }),
    );
    expect(screen.getByText('Reconnecting…').getAttribute('role')).toBe('status');
  });
});

describe('Turn ring', () => {
  it('counts down to the deadline of the view', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    renderBoard(patchedClient({ deadline: 25_000 }));
    expect(screen.getByText('25s')).toBeDefined();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('20s')).toBeDefined();
  });

  it('says whose turn it is', () => {
    renderBoard(patchedClient({ step: 'done' }));
    expect(screen.getByText("Mira's turn")).toBeDefined();
    expect(screen.queryByText('Your turn')).toBeNull();
  });

  it('stops while the turn timer is paused', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    renderBoard(patchedClient({ deadline: 25_000, paused: true }));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('25s')).toBeDefined();
  });
});

describe('End game after the time of the opponent', () => {
  function renderClaim(patch: Partial<TableView>): ReturnType<typeof vi.fn> {
    const claimTimeout = vi.fn();
    render(
      <GameContext.Provider value={{ ...patchedClient(patch), claimTimeout }}>
        <ClaimTimeout />
      </GameContext.Provider>,
    );
    return claimTimeout;
  }

  it.each([
    ['your own turn', { step: 'draw', deadline: 0 }],
    ['the time of the opponent', { step: 'done', deadline: Date.now() + 60_000 }],
    ['no deadline', { step: 'done', deadline: null }],
  ] as const)('is not offered during %s', (_name, patch) => {
    renderClaim(patch);
    expect(screen.queryByRole('button', { name: 'End game' })).toBeNull();
  });

  it('asks once before it ends the game', async () => {
    const claimTimeout = renderClaim({ step: 'done', deadline: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'End game' }));
    expect(screen.getByText(/You win, and Mira gets a strike/)).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Keep waiting' }));
    expect(claimTimeout).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'End game' }));
    await userEvent.click(screen.getByRole('button', { name: 'End game' }));
    expect(claimTimeout).toHaveBeenCalledOnce();
  });
});
