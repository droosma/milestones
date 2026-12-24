import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';
import { createFakePlayerClient, PlayerProvider } from './data/player';
import { createFakeStatsClient, StatsProvider } from './data/stats';
import { parseRoute } from './router';

// A production build: the app without its preview screens.
vi.mock('./previews', () => ({ previewsEnabled: () => false }));

const PREVIEW_HASHES = [
  '#/searching?mode=standard&hold=1',
  '#/match?mode=express',
  '#/buddies',
  '#/buddies?challenge=mira',
  '#/table?scene=standard-hand3',
  '#/result?scene=standard-win',
  '#/cards',
];

function renderApp(hash: string): void {
  history.replaceState(null, '', `/${hash}`);
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
}

const startButton = () => screen.findByRole('button', { name: 'Play a friend' });

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('without previews', () => {
  it.each(PREVIEW_HASHES)('opens Home for %s', async (hash) => {
    renderApp(hash);
    expect(await startButton()).toBeDefined();
    // An effect marks the route, so it can run after the button appears.
    await waitFor(() => {
      expect(document.documentElement.dataset.route).toBe('#/');
    });
  });

  it('keeps the game, games, profile and sign-in routes', () => {
    expect(parseRoute('#/game/abc')).toEqual({ screen: 'game', gameId: 'abc' });
    expect(parseRoute('#/games')).toEqual({ screen: 'games' });
    expect(parseRoute('#/profile')).toEqual({ screen: 'profile' });
    expect(parseRoute('#/signin')).toEqual({ screen: 'signin', failed: false, returnTo: '#/' });
  });

  it('has the Play, Games, Friends and Stats tabs', async () => {
    renderApp('#/');
    await startButton();
    const tabs = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('button');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Play',
      expect.stringMatching(/^Games/),
      'Friends',
      'Stats',
    ]);
  });

  it('opens Friends from its tab', async () => {
    const user = userEvent.setup();
    renderApp('#/');
    await user.click(await screen.findByRole('button', { name: 'Friends' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Friends' })).toBeDefined();
    expect(await screen.findByText('Jonas V.')).toBeDefined();
    expect(location.hash).toBe('#/friends');
  });

  it('has one start button on Home and no banner', async () => {
    renderApp('#/');
    await startButton();
    expect(screen.queryByRole('button', { name: /opponent/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Challenge a buddy' })).toBeNull();
    expect(screen.queryByText(/async games/)).toBeNull();
  });

  it('keeps Home when a preview route is opened later', async () => {
    const user = userEvent.setup();
    renderApp('#/');
    await user.click(await screen.findByRole('button', { name: 'Games' }));
    await screen.findByRole('heading', { level: 1, name: 'My games' });
    location.hash = '#/buddies';
    expect(await startButton()).toBeDefined();
  });
});
