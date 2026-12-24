import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';

import { createFakeAccountClient, AccountProvider } from '../data/account';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { ProfileScreen } from '../screens/ProfileScreen';
import { applyMotionSwitch, motionSwitch, setMotionSwitch } from './preference';

afterEach(() => {
  cleanup();
  setMotionSwitch(true);
});

it('turns motion off on this device with the switch on Stats', async () => {
  render(
    <PlayerProvider client={createFakePlayerClient(true)}>
      <StatsProvider client={createFakeStatsClient()}>
        <AccountProvider client={createFakeAccountClient()}>
          <ProfileScreen />
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  const toggle = screen.getByRole('switch', { name: 'Motion and vibration' });
  expect(toggle.getAttribute('aria-checked')).toBe('true');

  await userEvent.click(toggle);

  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(motionSwitch()).toBe(false);
  expect(localStorage.getItem('milestones.motion')).toBe('off');
  expect(document.documentElement.dataset.motion).toBe('off');
});

it('keeps the choice for the next start', () => {
  localStorage.setItem('milestones.motion', 'off');
  applyMotionSwitch();
  expect(document.documentElement.dataset.motion).toBe('off');
});

it('follows the cleared storage after the account is deleted', async () => {
  setMotionSwitch(false);
  const client = createFakePlayerClient(true);
  const { result } = renderHook(() => usePlayer(), {
    wrapper: ({ children }) => <PlayerProvider client={client}>{children}</PlayerProvider>,
  });

  await act(() => result.current.deleteAccount());

  expect(motionSwitch()).toBe(true);
  expect(document.documentElement.dataset.motion).toBe('on');
});
