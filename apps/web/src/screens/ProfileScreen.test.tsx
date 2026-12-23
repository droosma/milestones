import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { AccountProvider, createFakeAccountClient } from '../data/account';
import { ProfileScreen } from './ProfileScreen';

function renderProfile(): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <AccountProvider client={createFakeAccountClient()}>
        <ProfileScreen />
      </AccountProvider>
    </PlayerProvider>,
  );
}

async function renderProfileRoute(client = createFakePlayerClient()): Promise<void> {
  history.replaceState(null, '', '/#/profile');
  render(
    <PlayerProvider client={client}>
      <StatsProvider client={createFakeStatsClient()}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Alex R.' });
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('ProfileScreen', () => {
  it('shows the name and games count of the signed-in player and the reliability score', async () => {
    renderProfile();
    const me = createFakeAccountClient().me();

    expect(await screen.findByRole('heading', { level: 1, name: me.name })).toBeDefined();
    expect(
      screen.getByText(`${me.gamesPlayed} games · since ${me.since} · ${me.region}`),
    ).toBeDefined();
    expect(screen.getByText(String(me.reliability))).toBeDefined();
  });

  it('renders one row per entry of profileStats().stats', () => {
    renderProfile();
    const stats = createFakeAccountClient().profileStats();

    const region = screen.getByRole('region', { name: 'Stats' });
    expect(within(region).getAllByRole('listitem')).toHaveLength(stats.stats.length);
    for (const [label, value] of stats.stats) {
      expect(within(region).getByText(label)).toBeDefined();
      expect(within(region).getByText(value)).toBeDefined();
    }
  });

  it('renders one rating row per mode: Standard, Express and Flip', () => {
    renderProfile();

    const ratings = screen.getByRole('region', { name: 'Mode ratings' });
    expect(within(ratings).getAllByRole('listitem')).toHaveLength(3);
    for (const name of ['Standard', 'Express', 'Flip']) {
      expect(within(ratings).getByText(name)).toBeDefined();
    }
  });

  it('shows the reliability numbers from profileStats()', () => {
    renderProfile();
    const reliability = createFakeAccountClient().profileStats().reliability;

    const region = screen.getByRole('region', { name: 'Reliability' });
    expect(within(region).getByText(String(reliability.abandoned))).toBeDefined();
    expect(within(region).getByText(String(reliability.timeoutLosses))).toBeDefined();
    expect(within(region).getByText(reliability.reconnects)).toBeDefined();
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
      ...createFakePlayerClient(),
      signOut: () => Promise.reject(new Error('offline')),
    });

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sign-out did not work. Try again.',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Alex R.' })).toBeDefined();
  });

  it('navigates to the games screen when the Games tab is clicked', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/profile');
    render(
      <PlayerProvider client={createFakePlayerClient()}>
        <StatsProvider client={createFakeStatsClient()}>
          <App />
        </StatsProvider>
      </PlayerProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Alex R.' })).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Games' }));

    expect(window.location.hash).toBe('#/games');
  });
});
