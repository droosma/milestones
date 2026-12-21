import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ProfileId } from '@milestones/engine';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { MatchFoundScreen, fakeCoinToss } from './MatchFoundScreen';

const MODES_IN_PLAY: ProfileId[] = ['standard', 'express', 'flip'];

function renderMatch(mode: ProfileId): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <MatchFoundScreen mode={mode} />
    </AccountProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('MatchFoundScreen', () => {
  it('shows the mode, the opponent and the hand size for Express', () => {
    renderMatch('express');
    expect(screen.getByText('Express · opponent found')).toBeDefined();
    expect(screen.getByText('Tomas W.')).toBeDefined();
    expect(screen.getByText('1512')).toBeDefined();
    expect(screen.getByText('Dealing 5 cards')).toBeDefined();
    expect(screen.getByRole('button', { name: 'To the table' })).toBeDefined();
  });

  it('shows both player cards with name, rating and reliability', () => {
    renderMatch('standard');
    // You, from the fake account: Alex R., 1540, reliability 98.
    expect(screen.getByText('Alex R.')).toBeDefined();
    expect(screen.getByText('1540')).toBeDefined();
    expect(screen.getByText('Reliability 98')).toBeDefined();
    // The Standard opponent: Nora B., 1588, reliability 93.
    expect(screen.getByText('Nora B.')).toBeDefined();
    expect(screen.getByText('1588')).toBeDefined();
    expect(screen.getByText('Reliability 93')).toBeDefined();
  });

  it.each(MODES_IN_PLAY)('reveals the %s coin toss result after 1.2 s', (mode) => {
    vi.useFakeTimers();
    const opponentName = createFakeAccountClient().opponentFor(mode).name;
    const expected = fakeCoinToss(mode) === 'you' ? 'You start' : `${opponentName} starts`;
    renderMatch(mode);
    expect(screen.queryByText(expected)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(screen.getByText(expected)).toBeDefined();
  });

  it('shows the result at once when the user prefers reduced motion', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
      })),
    );
    renderMatch('standard');
    expect(screen.getByText('You start')).toBeDefined();
  });

  it('opens the Flip table from the button', async () => {
    const user = userEvent.setup();
    renderMatch('flip');
    await user.click(screen.getByRole('button', { name: 'To the table' }));
    expect(window.location.hash).toBe('#/table?scene=flip-wild');
  });

  it('opens the Standard table from the button', async () => {
    const user = userEvent.setup();
    renderMatch('standard');
    await user.click(screen.getByRole('button', { name: 'To the table' }));
    expect(window.location.hash).toBe('#/table?scene=standard-hand3');
  });
});

describe('fakeCoinToss', () => {
  it('gives Standard and Flip to you and Express to the opponent', () => {
    expect(fakeCoinToss('standard')).toBe('you');
    expect(fakeCoinToss('flip')).toBe('you');
    expect(fakeCoinToss('express')).toBe('opponent');
  });
});
