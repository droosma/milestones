import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { BOT_OFFER_SECONDS, FAKE_MATCH_SECONDS, SearchingScreen } from './SearchingScreen';

function renderSearching(props: { mode: 'flip'; hold?: boolean }): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <SearchingScreen {...props} />
    </AccountProvider>,
  );
}

/** Advances the fake clock by `ms`, flushing the React updates it causes. */
function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

describe('SearchingScreen', () => {
  it('shows the mode with its hand size and the region in the header', () => {
    vi.useFakeTimers();
    renderSearching({ mode: 'flip' });
    expect(screen.getByText('Flip · 10-card hand')).toBeDefined();
    expect(screen.getByText('EU West')).toBeDefined();
    expect(screen.getByText('0:00')).toBeDefined();
    advance(2000);
    expect(screen.getByText('0:02')).toBeDefined();
  });

  it('opens Match found for the mode after the fake match seconds', () => {
    vi.useFakeTimers();
    renderSearching({ mode: 'flip' });
    advance(FAKE_MATCH_SECONDS * 1000 - 1000);
    expect(window.location.hash).toBe('');
    advance(1000);
    expect(window.location.hash).toBe('#/match?mode=flip');
  });

  it('returns home on Cancel and does not navigate afterwards', () => {
    vi.useFakeTimers();
    renderSearching({ mode: 'flip' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(window.location.hash).toBe('#/');
    advance(10_000);
    expect(window.location.hash).toBe('#/');
  });

  it('keeps searching with hold and never navigates', () => {
    vi.useFakeTimers();
    history.replaceState(null, '', '/#/searching?mode=flip&hold=1');
    renderSearching({ mode: 'flip', hold: true });
    advance(10_000);
    expect(window.location.hash).toBe('#/searching?mode=flip&hold=1');
    expect(screen.getByText('0:10')).toBeDefined();
  });

  it('offers a disabled Play the bot button at 90 seconds only', () => {
    vi.useFakeTimers();
    renderSearching({ mode: 'flip', hold: true });
    expect(
      screen.getByText("No match after 1:30? We'll offer a game against a bot."),
    ).toBeDefined();
    advance((BOT_OFFER_SECONDS - 1) * 1000);
    expect(screen.queryByRole('button', { name: 'Play the bot' })).toBeNull();
    advance(1000);
    const bot = screen.getByRole('button', { name: 'Play the bot' });
    expect(bot.hasAttribute('disabled')).toBe(true);
  });
});
