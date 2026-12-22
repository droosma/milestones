import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import {
  BOT_OFFER_SECONDS,
  FAKE_MATCH_SECONDS,
  SearchingScreen,
  matchingCriteria,
} from './SearchingScreen';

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

  it('shows the Matching-on panel with the four criteria rows', () => {
    vi.useFakeTimers();
    renderSearching({ mode: 'flip', hold: true });
    expect(screen.getByText('Matching on')).toBeDefined();
    expect(screen.getByText('Skill · rating 1540 ± 120')).toBeDefined();
    expect(screen.getByText('Widening')).toBeDefined();
    expect(screen.getByText('Reliability · 98')).toBeDefined();
    expect(screen.getByText('Pace · fast turns')).toBeDefined();
    // Reliability and pace are both matched before 0:20.
    expect(screen.getAllByText('Matched')).toHaveLength(2);
    expect(screen.getByText('Region · EU West')).toBeDefined();
    expect(screen.getByText('Until 0:40')).toBeDefined();
  });

  it('advances the criteria states with the wait', () => {
    vi.useFakeTimers();
    renderSearching({ mode: 'flip', hold: true });
    advance(10_000);
    expect(screen.getByText('Skill · rating 1540 ± 140')).toBeDefined();
    advance(10_000);
    expect(screen.getByText('Skill · rating 1540 ± 160')).toBeDefined();
    expect(screen.getByText('Dropped at 0:20')).toBeDefined();
    expect(screen.getAllByText('Matched')).toHaveLength(1);
    expect(screen.getByText('Until 0:40')).toBeDefined();
    advance(20_000);
    expect(screen.getByText('Skill · rating 1540 ± 200')).toBeDefined();
    expect(screen.getByText('Dropped at 0:40')).toBeDefined();
    expect(screen.queryByText('Until 0:40')).toBeNull();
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

describe('matchingCriteria', () => {
  const me = createFakeAccountClient().me();

  it('shows the four criteria rows of Searching.dc.html at 0:00', () => {
    expect(matchingCriteria(0, me)).toEqual([
      { label: 'Skill · rating 1540 ± 120', state: 'Widening', ink: 'gold' },
      { label: 'Reliability · 98', state: 'Matched', ink: 'matched' },
      { label: 'Pace · fast turns', state: 'Matched', ink: 'matched' },
      { label: 'Region · EU West', state: 'Until 0:40', ink: 'muted' },
    ]);
  });

  it('widens the skill window by 20 every 10 seconds', () => {
    expect(matchingCriteria(9, me)[0]?.label).toBe('Skill · rating 1540 ± 120');
    expect(matchingCriteria(10, me)[0]?.label).toBe('Skill · rating 1540 ± 140');
    expect(matchingCriteria(25, me)[0]?.label).toBe('Skill · rating 1540 ± 160');
  });

  it('drops pace at 0:20 and region at 0:40', () => {
    expect(matchingCriteria(19, me)[2]?.state).toBe('Matched');
    expect(matchingCriteria(20, me)[2]).toMatchObject({
      state: 'Dropped at 0:20',
      ink: 'muted',
    });
    expect(matchingCriteria(39, me)[3]?.state).toBe('Until 0:40');
    expect(matchingCriteria(40, me)[3]).toMatchObject({
      state: 'Dropped at 0:40',
      ink: 'muted',
    });
  });
});
