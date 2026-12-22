import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { ResultScreen } from './ResultScreen';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('ResultScreen', () => {
  it('shows the winner, the mode line, the player rows and the rating before and after', () => {
    render(<ResultScreen scene="standard-win" />);

    expect(screen.getByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
    expect(screen.getByText('Standard · 9 hands · 31 min')).toBeDefined();

    // One row per player: the avatar initials, the milestone count and the
    // total penalty points, as docs/design/Result.dc.html draws them.
    const players = screen.getByRole('region', { name: 'Players' });
    expect(within(players).getByText('You')).toBeDefined();
    expect(within(players).getByText('Mira K.')).toBeDefined();
    expect(within(players).getByText('AR')).toBeDefined();
    expect(within(players).getByText('MK')).toBeDefined();
    expect(within(players).getByText('10 of 10 milestones')).toBeDefined();
    expect(within(players).getByText('9 of 10 milestones')).toBeDefined();
    expect(within(players).getByText('85')).toBeDefined();
    expect(within(players).getByText('120')).toBeDefined();
    expect(within(players).getAllByText('penalty pts')).toHaveLength(2);

    // The rating shows the before and after values and the change.
    const rating = screen.getByRole('region', { name: 'Rating' });
    expect(within(rating).getByText('Standard rating')).toBeDefined();
    expect(within(rating).getByText('1602 → 1616')).toBeDefined();
    expect(within(rating).getByText('+14')).toBeDefined();
  });

  it('shows the six KPI tiles of the design', () => {
    render(<ResultScreen scene="standard-win" />);

    const kpis = screen.getByRole('region', { name: 'Key stats' });
    expect(within(kpis).getByText('Avg turn')).toBeDefined();
    expect(within(kpis).getByText('6.2 s')).toBeDefined();
    expect(within(kpis).getByText('Hands won')).toBeDefined();
    expect(within(kpis).getByText('5 of 9')).toBeDefined();
    expect(within(kpis).getByText('Hits')).toBeDefined();
    expect(within(kpis).getByText('Blocks played')).toBeDefined();
    expect(within(kpis).getByText('Wilds used')).toBeDefined();
    expect(within(kpis).getByText('Timeouts')).toBeDefined();
  });

  it('shows the fair shuffle line with the seed revealed', () => {
    render(<ResultScreen scene="standard-win" />);

    const fair = screen.getByRole('region', { name: 'Fair shuffle' });
    expect(within(fair).getByText('Fair shuffle verified · seed revealed')).toBeDefined();
    expect(within(fair).getByText('Details')).toBeDefined();
  });

  it('shows the waiting text on Rematch and stays on the screen', async () => {
    const user = userEvent.setup();
    render(<ResultScreen scene="standard-win" />);

    await user.click(screen.getByRole('button', { name: 'Rematch Mira' }));

    expect(screen.getByText('Waiting for Mira K.…')).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe('');
    expect(window.location.hash).toBe(''); // stayed: both players must accept
  });

  it('goes home on "Home"', async () => {
    const user = userEvent.setup();
    render(<ResultScreen scene="standard-win" />);

    await user.click(screen.getByRole('button', { name: 'Home' }));

    expect(window.location.hash).toBe('#/');
  });

  it('stretches to the frame, so the spacer keeps Home and Rematch at the bottom', () => {
    // jsdom computes no layout, so the test reads the stylesheet: a
    // percentage height does not resolve inside AppFrame's flex column.
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'ResultScreen.module.css'),
      'utf8',
    );

    expect(/\.screen \{[^}]*\}/.exec(css)?.[0]).toContain('flex: 1;');
  });
});
