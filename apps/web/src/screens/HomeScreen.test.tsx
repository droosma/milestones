import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { HomeScreen } from './HomeScreen';

function renderHome(): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <HomeScreen />
    </AccountProvider>,
  );
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('HomeScreen', () => {
  it('renders the name and rating of the signed-in player', () => {
    renderHome();
    expect(screen.getByText('Alex R.')).toBeDefined();
    expect(screen.getByText('1540')).toBeDefined();
  });

  it('selects Express by default and offers to find an Express opponent', () => {
    renderHome();
    expect(screen.getByRole('button', { name: /^Express/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'Find Express opponent' })).toBeDefined();
  });

  it('marks Standard selected on click and updates the find button', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: /^Standard/ }));
    expect(screen.getByRole('button', { name: /^Standard/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'Find Standard opponent' })).toBeDefined();
  });

  it('opens Searching for the selected mode on the find button', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: /^Standard/ }));
    await user.click(screen.getByRole('button', { name: 'Find Standard opponent' }));
    expect(window.location.hash).toBe('#/searching?mode=standard');
  });

  it('shows the count of async games on your turn in the banner', () => {
    renderHome();
    expect(screen.getByText('Your turn in 1 of 3 async games')).toBeDefined();
  });

  it('opens the games screen from the banner', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByText('Your turn in 1 of 3 async games'));
    expect(window.location.hash).toBe('#/games');
  });

  it('opens the buddies screen from the challenge button', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Challenge a buddy' }));
    expect(window.location.hash).toBe('#/buddies');
  });
});
