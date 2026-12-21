import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { createFakeGameClient } from '../data/game';
import { ResultScreen } from './ResultScreen';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('ResultScreen', () => {
  it('shows the winner, the mode line, the hand penalties with totals and the rating change', () => {
    render(<ResultScreen scene="standard-win" />);

    expect(screen.getByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
    expect(screen.getByText('Standard · 9 hands · 31 min')).toBeDefined();

    // One row per hand, and the totals equal the sums of the rows.
    const hands = screen.getByRole('region', { name: 'Penalty points per hand' });
    expect(within(hands).getAllByRole('listitem')).toHaveLength(9);
    const result = createFakeGameClient('standard-win').result();
    expect(result).not.toBeNull();
    const youSum = result?.hands.reduce((sum, hand) => sum + hand.you, 0);
    const opponentSum = result?.hands.reduce((sum, hand) => sum + hand.opponent, 0);
    expect(within(hands).getByText(String(youSum))).toBeDefined();
    expect(within(hands).getByText(String(opponentSum))).toBeDefined();

    // A positive rating change shows with a plus sign.
    expect(screen.getByText('+14')).toBeDefined();
  });

  it('shows the waiting text on Rematch and stays on the screen', async () => {
    const user = userEvent.setup();
    render(<ResultScreen scene="standard-win" />);

    await user.click(screen.getByRole('button', { name: 'Rematch' }));

    expect(screen.getByText('Waiting for Mira K.…')).toBeDefined();
    expect(window.location.hash).toBe(''); // stayed: both players must accept
  });

  it('goes home on "Back to home"', async () => {
    const user = userEvent.setup();
    render(<ResultScreen scene="standard-win" />);

    await user.click(screen.getByRole('button', { name: 'Back to home' }));

    expect(window.location.hash).toBe('#/');
  });
});
