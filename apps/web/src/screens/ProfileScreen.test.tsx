import type { PlayerStats } from '@milestones/protocol';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider, type PlayerClient } from '../data/player';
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

/** Sets the size of the window of jsdom, and tells the app. */
function resize(width: number, height: number): void {
  act(() => {
    window.innerWidth = width;
    window.innerHeight = height;
    window.dispatchEvent(new Event('resize'));
  });
}

afterEach(() => {
  cleanup();
  resize(1024, 768);
  history.replaceState(null, '', '/');
  sessionStorage.clear();
  localStorage.clear();
});

describe('ProfileScreen', () => {
  it('offers to install the app when the browser does', async () => {
    await renderProfileRoute();

    act(() => {
      window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }));
    });

    expect(await screen.findByRole('button', { name: 'Install on this phone' })).toBeDefined();
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
  });

  it('shows the name, the games count and the join month, without a region', async () => {
    await renderProfileRoute();

    expect(await screen.findByText('212 games · since March')).toBeDefined();
    expect(document.body.textContent).not.toContain('EU West');
  });

  it('links to the privacy page at the bottom', async () => {
    await renderProfileRoute();

    const link = screen.getByRole('link', { name: 'Privacy' });
    expect(link.getAttribute('href')).toBe('/privacy.html');
    const remove = screen.getByRole('button', { name: 'Delete account' });
    expect(remove.compareDocumentPosition(link)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  const none = { games: 0, wins: 0, losses: 0 };
  const some = { games: 4, wins: 3, losses: 1 };

  async function showModes(modes: Partial<PlayerStats['modes']>): Promise<void> {
    const stats = await fakeStats();
    await renderProfileRoute({
      stats: statsClient(async () => ({
        ...stats,
        modes: {
          express: none,
          flip: none,
          standard: none,
          pileup: none,
          dozen: none,
          stepup: none,
          ...modes,
        },
      })),
    });
    await screen.findByRole('region', { name: 'Finishing games' });
  }

  const block = (name: string) => screen.queryByRole('region', { name });
  const sums = (name: string) => block(name)!.querySelector('dl')!.textContent;

  it('sums the versions of a game in one block, with a line for each version', async () => {
    await renderProfileRoute();
    await screen.findByRole('region', { name: 'Milestones' });

    expect(sums('Milestones')).toBe('Games212Wins123Win rate58%');
    expect(texts('Milestones', '[aria-label="Versions of Milestones"] li')).toEqual([
      'Express62 W · 44 L106 games',
      'Flip29 W · 31 L60 games',
      'Standard32 W · 14 L46 games',
    ]);
    expect(block('Pile-up')).toBeNull();
  });

  it('has a block for Blind Dozen once a game of it was played', async () => {
    await showModes({ dozen: some });

    expect(sums('Blind Dozen')).toBe('Games4Wins3Win rate75%');
  });

  it('has a block for Step-up once a game of it was played', async () => {
    await showModes({ stepup: some });

    expect(sums('Step-up')).toBe('Games4Wins3Win rate75%');
  });

  it('shows every version of a game of which one was played', async () => {
    await showModes({ flip: some });

    expect(sums('Milestones')).toBe('Games4Wins3Win rate75%');
    expect(texts('Milestones', '[aria-label="Versions of Milestones"] li')).toEqual([
      'Express0 W · 0 L0 games',
      'Flip3 W · 1 L4 games',
      'Standard0 W · 0 L0 games',
    ]);
    expect(block('Pile-up')).toBeNull();
  });

  it('shows only the block of Pile-up, without the numbers of Milestones', async () => {
    await showModes({ pileup: some });

    expect(sums('Pile-up')).toBe('Games4Wins3Win rate75%');
    expect(block('Pile-up')!.querySelector('li')).toBeNull();
    expect(block('Milestones')).toBeNull();
    expect(document.body.textContent).not.toMatch(/per hand|Hits per game|Blocks played/);
  });

  it('shows no block of a game never played', async () => {
    await showModes({});

    expect(block('Milestones')).toBeNull();
    expect(block('Pile-up')).toBeNull();
  });

  it('shows how the player finishes games, without a score', async () => {
    await renderProfileRoute();
    const region = await screen.findByRole('region', { name: 'Finishing games' });

    expect(region.textContent).toBe(
      'Finishing gamesStrikes1Games that ended because you did not respondReconnects4 of 4',
    );
  });

  it('lists the other stats', async () => {
    await renderProfileRoute();
    await screen.findByRole('region', { name: 'Stats' });

    expect(texts('Stats', 'li')).toEqual([
      'Median turn time6.4 s',
      'Win rate starting first / second61% / 55%',
      'Longest win streak7',
    ]);
    expect(texts('Milestones', 'li').slice(3)).toEqual([
      'Milestones per hand0.62',
      'Avg penalty per hand18 pts',
      'Hits per game9.1',
      'Blocks played / received41 / 37',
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
      modes: { express: none, flip: none, standard: none, pileup: none, dozen: none, stepup: none },
      winRate: null,
      streak: null,
      longestWinStreak: 0,
      strikes: 0,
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
    expect(screen.queryByRole('region', { name: 'Milestones' })).toBeNull();
  });

  it('says that the stats are loading', async () => {
    await renderProfileRoute({ stats: statsClient(() => new Promise(() => {})) });

    // The rematch requests have a status region of their own.
    expect(screen.getByText('Loading your stats…').getAttribute('role')).toBe('status');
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

    await user.click(screen.getByRole('button', { name: /^Games/ }));

    expect(window.location.hash).toBe('#/games');
  });
});

describe('ProfileScreen, delete account', () => {
  async function openSheet(deleteAccount: PlayerClient['deleteAccount']) {
    const user = userEvent.setup();
    await renderProfileRoute({ client: { ...createFakePlayerClient(), deleteAccount } });
    await user.click(screen.getByRole('button', { name: 'Delete account' }));
    return user;
  }

  const confirmButton = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'Delete my account' });

  it('says what happens before anything is deleted', async () => {
    const deleteAccount = vi.fn<PlayerClient['deleteAccount']>();
    await openSheet(deleteAccount);

    expect(screen.getByRole('dialog', { name: 'Delete account' }).textContent).toContain(
      'Your name, sign-in and stats are deleted. Your opponents keep their games, ' +
        'with you as Deleted player. This cannot be undone.',
    );
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it.each(['Keep my account', 'Escape'])('changes nothing on %s', async (how) => {
    const deleteAccount = vi.fn<PlayerClient['deleteAccount']>();
    sessionStorage.setItem('milestones.dev', 'Ana');
    const user = await openSheet(deleteAccount);

    if (how === 'Escape') await user.keyboard('{Escape}');
    else await user.click(screen.getByRole('button', { name: how }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Alex R.' })).toBeDefined();
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('milestones.dev')).toBe('Ana');
  });

  it('deletes once on a double tap, clears its keys and shows the sign-in screen', async () => {
    let answer: (outcome: 'deleted') => void = () => {};
    const deleteAccount = vi.fn<PlayerClient['deleteAccount']>(
      () => new Promise((resolve) => (answer = resolve)),
    );
    sessionStorage.setItem('milestones.dev', 'Ana');
    sessionStorage.setItem('milestones.progress.g1', '{}');
    localStorage.setItem('milestones.any', '1');
    localStorage.setItem('other', '1');
    const user = await openSheet(deleteAccount);

    await user.dblClick(confirmButton());
    await user.keyboard('{Escape}');

    expect(screen.getByRole('dialog')).toBeDefined();
    expect(deleteAccount).toHaveBeenCalledTimes(1);

    answer('deleted');

    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(Object.keys(localStorage)).toEqual(['other']);
  });

  it('asks to finish the open games first, with a link to Games', async () => {
    sessionStorage.setItem('milestones.progress.g1', '{}');
    const user = await openSheet(async () => 'open-games');

    await user.click(confirmButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Finish or resign your open games first');
    expect(alert.textContent).toContain(
      'A game that has not started ends by itself after 10 minutes',
    );
    expect(screen.getByRole('link', { name: 'Go to Games' }).getAttribute('href')).toBe('#/games');
    expect(sessionStorage.getItem('milestones.progress.g1')).toBe('{}');
  });

  it('keeps the sheet open with an error on a failure, and can try again', async () => {
    const deleteAccount = vi
      .fn<PlayerClient['deleteAccount']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue('deleted');
    const user = await openSheet(deleteAccount);

    await user.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your account was not deleted. Try again.',
    );
    expect(screen.getByRole('dialog')).toBeDefined();
    expect(confirmButton().disabled).toBe(false);

    await user.click(confirmButton());

    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeDefined();
  });
});

describe.each([
  { layout: 'phone', width: 390, height: 844, statsFirst: true },
  { layout: 'wide', width: 1440, height: 900, statsFirst: false },
])('Stats in the $layout layout', ({ width, height, statsFirst }) => {
  it('puts the list of stats in the page where it shows', async () => {
    resize(width, height);
    await renderProfileRoute();

    const stats = await screen.findByRole('region', { name: 'Stats' });
    const remove = screen.getByRole('button', { name: 'Delete account' });
    expect(stats.compareDocumentPosition(remove)).toBe(
      statsFirst ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING,
    );
  });
});

describe('Show friends when I am online', () => {
  const switchOf = () => screen.getByRole('switch', { name: 'Show friends when I am online' });

  it('is on at first and turns off and on', async () => {
    await renderProfileRoute();
    expect(switchOf().getAttribute('aria-checked')).toBe('true');

    await userEvent.click(switchOf());
    expect(switchOf().getAttribute('aria-checked')).toBe('false');
    await userEvent.click(switchOf());
    expect(switchOf().getAttribute('aria-checked')).toBe('true');
  });

  it('stays and says so when it could not be changed', async () => {
    const setShowOnline = async () => {
      throw new TypeError('Failed to fetch');
    };
    await renderProfileRoute({ client: { ...createFakePlayerClient(), setShowOnline } });

    await userEvent.click(switchOf());

    expect(screen.getByRole('alert').textContent).toBe('Could not change it. Try again.');
    expect(switchOf().getAttribute('aria-checked')).toBe('true');
  });
});
