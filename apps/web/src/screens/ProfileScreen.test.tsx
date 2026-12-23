import type { PlayerStats } from '@milestones/protocol';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';

const FAKE_STATS = createFakeStatsClient();

async function fakeStats(): Promise<PlayerStats> {
  const stats = await FAKE_STATS.stats();
  if (stats === null) throw new Error('The fake player is signed in');
  return stats;
}

const statsClient = (stats: StatsClient['stats']): StatsClient => ({ ...FAKE_STATS, stats });

async function renderProfileRoute({
  client = createFakePlayerClient(),
  stats = FAKE_STATS,
} = {}): Promise<void> {
  history.replaceState(null, '', '/#/profile');
  render(
    <PlayerProvider client={client}>
      <StatsProvider client={stats}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Alex R.' });
}

/** The texts of the list items or blocks of a region, in order. */
function texts(region: string, selector: string): (string | null)[] {
  const found = screen.getByRole('region', { name: region }).querySelectorAll(selector);
  return Array.from(found, (element) => element.textContent);
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('ProfileScreen', () => {
  it('shows the name, the games count and the join month, without a region', async () => {
    await renderProfileRoute();

    expect(await screen.findByText('212 games · since March')).toBeDefined();
    expect(document.body.textContent).not.toContain('EU West');
  });

  it('shows the record and the games of each mode', async () => {
    await renderProfileRoute();
    await screen.findByRole('region', { name: 'Modes' });

    expect(texts('Modes', 'li')).toEqual([
      'Express62 W · 44 L106 games',
      'Flip29 W · 31 L60 games',
      'Standard32 W · 14 L46 games',
    ]);
  });

  it('shows how the player finishes games, without a score', async () => {
    await renderProfileRoute();
    const region = await screen.findByRole('region', { name: 'Finishing games' });

    expect(region.textContent).toBe('Finishing gamesAbandoned1Timeout losses0Reconnects4 of 4');
  });

  it('lists the other stats', async () => {
    await renderProfileRoute();
    await screen.findByRole('region', { name: 'Stats' });

    expect(texts('Stats', 'li')).toEqual([
      'Median turn time6.4 s',
      'Milestones per hand0.62',
      'Avg penalty per hand18 pts',
      'Hits per game9.1',
      'Blocks played / received41 / 37',
      'Win rate starting first / second61% / 55%',
      'Longest win streak7',
    ]);
  });

  it('does not say "rating"', async () => {
    await renderProfileRoute();
    await screen.findByRole('region', { name: 'Stats' });

    expect(document.body.innerHTML).not.toMatch(/rating/i);
  });

  it('asks a new player to play a first game, without empty numbers', async () => {
    const none = { games: 0, wins: 0, losses: 0 };
    const empty: PlayerStats = {
      ...(await fakeStats()),
      total: none,
      modes: { express: none, flip: none, standard: none },
      winRate: null,
      streak: null,
      longestWinStreak: 0,
      abandoned: 0,
      timeoutLosses: 0,
      drops: 0,
      reconnects: 0,
      medianTurnMs: null,
      milestonesPerHand: null,
      penaltyPerHand: null,
      hitsPerGame: null,
      blocksPlayed: 0,
      blocksReceived: 0,
      winRateStarting: null,
      winRateSecond: null,
    };
    await renderProfileRoute({ stats: statsClient(async () => empty) });

    expect(await screen.findByText('Play your first game to see your stats.')).toBeDefined();
    expect(screen.getByText('0 games · since March')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/NaN|null|0%/);
    expect(screen.queryByRole('region', { name: 'Modes' })).toBeNull();
  });

  it('says that the stats are loading', async () => {
    await renderProfileRoute({ stats: statsClient(() => new Promise(() => {})) });

    expect(screen.getByRole('status').textContent).toBe('Loading your stats…');
    expect(screen.queryByRole('region', { name: 'Stats' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeDefined();
  });

  it('loads again on "Try again" after a failure', async () => {
    const user = userEvent.setup();
    let failures = 1;
    await renderProfileRoute({
      stats: statsClient(() =>
        failures-- > 0 ? Promise.reject(new Error('offline')) : FAKE_STATS.stats(),
      ),
    });
    expect((await screen.findByRole('alert')).textContent).toBe('Your stats did not load.');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('212 games · since March')).toBeDefined();
    expect(screen.getByRole('region', { name: 'Stats' })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('changes the name, and the header shows it', async () => {
    const user = userEvent.setup();
    await renderProfileRoute();

    await user.click(screen.getByRole('button', { name: 'Change name' }));
    const input = screen.getByRole('textbox', { name: 'Display name' });
    expect((input as HTMLInputElement).value).toBe('Alex R.');
    await user.clear(input);
    await user.type(input, 'Sunny Day');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sunny Day' })).toBeDefined();
    expect(screen.getByText('SD')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the name when the change is cancelled', async () => {
    const user = userEvent.setup();
    await renderProfileRoute();

    await user.click(screen.getByRole('button', { name: 'Change name' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Alex R.' })).toBeDefined();
  });

  it('signs out to the sign-in screen', async () => {
    const user = userEvent.setup();
    await renderProfileRoute();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeDefined();
  });

  it('stays signed in and says so when the sign-out fails', async () => {
    const user = userEvent.setup();
    await renderProfileRoute({
      client: {
        ...createFakePlayerClient(),
        signOut: () => Promise.reject(new Error('offline')),
      },
    });

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sign-out did not work. Try again.',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Alex R.' })).toBeDefined();
  });

  it('navigates to the games screen when the Games tab is clicked', async () => {
    const user = userEvent.setup();
    await renderProfileRoute();

    await user.click(screen.getByRole('button', { name: 'Games' }));

    expect(window.location.hash).toBe('#/games');
  });
});
