import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { AccountProvider, createFakeAccountClient } from '../data/account';
import { ProfileScreen } from './ProfileScreen';

function renderProfile(): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <ProfileScreen />
    </AccountProvider>,
  );
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('ProfileScreen', () => {
  it('shows the name and games count of the signed-in player and the reliability score', () => {
    renderProfile();
    const me = createFakeAccountClient().me();

    expect(screen.getByRole('heading', { level: 1, name: me.name })).toBeDefined();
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

  it('navigates to the games screen when the Games tab is clicked', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/profile');
    render(
      <PlayerProvider client={createFakePlayerClient()}>
        <App />
      </PlayerProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Alex R.' })).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Games' }));

    expect(window.location.hash).toBe('#/games');
  });
});
