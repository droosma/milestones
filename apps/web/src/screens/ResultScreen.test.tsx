import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { createFakeGameClient } from '../data/game';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { SAMPLE_SHUFFLE } from '../data/scenes';
import { ResultScreen, ResultView } from './ResultScreen';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

const renderSample = () =>
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <ResultScreen scene="standard-win" />
      </StatsProvider>
    </PlayerProvider>,
  );

/** The text of the live regions of the screen; the empty ones add nothing. */
const statusText = () =>
  screen
    .getAllByRole('status')
    .map((region) => region.textContent)
    .join('');

describe('ResultScreen', () => {
  it('shows the winner, the mode line, the player rows and the rating before and after', () => {
    renderSample();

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
    renderSample();

    const kpis = screen.getByRole('region', { name: 'Key stats' });
    expect(within(kpis).getByText('Avg turn')).toBeDefined();
    expect(within(kpis).getByText('6.2 s')).toBeDefined();
    expect(within(kpis).getByText('Hands won')).toBeDefined();
    expect(within(kpis).getByText('5 of 9')).toBeDefined();
    expect(within(kpis).getByText('Hits')).toBeDefined();
    expect(within(kpis).getByText('Blocks played')).toBeDefined();
    expect(within(kpis).getByText('Wilds used')).toBeDefined();
    expect(within(kpis).getByText('Milestones')).toBeDefined();
  });

  it('checks the seed against the hash of the deal and shows both in Details', async () => {
    const user = userEvent.setup();
    renderSample();

    const check = screen.getByRole('region', { name: 'Shuffle check' });
    expect(
      await within(check).findByText('The revealed seed matches the hash from the deal'),
    ).toBeDefined();
    expect(within(check).queryByRole('alert')).toBeNull();

    await user.click(within(check).getByText('Details'));
    expect(check.querySelector('details')?.open).toBe(true);
    expect(within(check).getByText(SAMPLE_SHUFFLE.seed)).toBeDefined();
    expect(within(check).getByText(SAMPLE_SHUFFLE.seedHash)).toBeDefined();
  });

  it.each([
    [null, 'The revealed seed was not checked against a hash from the deal'],
    ['0'.repeat(64), 'Warning: the revealed seed does not match the hash from the deal'],
  ])('with the hash %s says "%s"', async (seedHash, text) => {
    const fake = createFakeGameClient('standard-win');
    const result = fake.result()!;
    const client = {
      ...fake,
      result: () => ({ ...result, fairShuffle: { seed: 'abc123', seedHash } }),
    };
    render(<ResultView client={client} />);

    expect(await screen.findByText(text)).toBeDefined();
    expect(screen.queryByRole('alert') !== null).toBe(seedHash !== null);
  });

  it.each([
    ['timeout-forfeit', 'you', 'Mira did not respond. Mira gets a strike.'],
    ['timeout-forfeit', 'opponent', 'You did not respond in time. You get a strike.'],
    ['abandon', 'you', 'Mira did not respond. Mira gets a strike.'],
  ] as const)('names the strike of a %s that %s won', (endReason, winner, text) => {
    const fake = createFakeGameClient('standard-win');
    const result = { ...fake.result()!, endReason, winner };
    render(<ResultView client={{ ...fake, result: () => result }} />);

    expect(screen.getByText(text)).toBeDefined();
  });

  it('names no strike for a completed game', () => {
    renderSample();
    expect(screen.queryByText(/strike/)).toBeNull();
  });

  it.each([
    ['too-many-games', 'you', 'You already have 5 open games. Finish one first.'],
    ['too-many-games', 'opponent', 'Mira K. already has 5 open games'],
    ['player-gone', 'opponent', 'Your opponent deleted the account'],
    ['declined', 'opponent', 'Mira K. does not want a rematch now'],
  ] as const)('says why no rematch started: %s, %s', (reason, player, text) => {
    const fake = createFakeGameClient('standard-win');
    const result = { ...fake.result()!, rematchRefused: { reason, player } };
    render(<ResultView client={{ ...fake, result: () => result }} />);

    expect(statusText()).toBe(text);
    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Mira' });
    expect(rematch.disabled).toBe(false);
  });

  it('shows the waiting text on Rematch and stays on the screen', async () => {
    const user = userEvent.setup();
    renderSample();

    await user.click(screen.getByRole('button', { name: 'Rematch Mira' }));

    expect(screen.getByText('Waiting for Mira K.…')).toBeDefined();
    expect(statusText()).toBe('Mira K. sees your request when they open Milestones');
    expect(window.location.hash).toBe(''); // stayed: both players must accept
  });

  it.each([
    ['names the pace of the rematch of a game over several days', true],
    ['names no pace for the rematch of a live game', false],
  ])('%s', (_, relaxed) => {
    const client = createFakeGameClient('standard-win');
    const view = { ...client.view(), ...(relaxed && { relaxed: true as const }) };
    render(<ResultView client={{ ...client, view: () => view }} />);

    expect(screen.queryByText('Rematch: Over several days') !== null).toBe(relaxed);
  });

  it('goes home on "Home"', async () => {
    const user = userEvent.setup();
    renderSample();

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
