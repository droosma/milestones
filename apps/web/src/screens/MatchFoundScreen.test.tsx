import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ProfileId } from '@milestones/engine';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { setMotionSwitch } from '../motion/preference';
import { MatchFoundScreen, fakeCoinToss } from './MatchFoundScreen';

const MODES_IN_PLAY: ProfileId[] = ['standard', 'express', 'flip'];

function renderMatch(mode: ProfileId): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <MatchFoundScreen mode={mode} />
    </AccountProvider>,
  );
}

afterEach(() => {
  cleanup();
  setMotionSwitch(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('MatchFoundScreen', () => {
  it('shows the mode, the opponent and the hand size for Express', () => {
    renderMatch('express');
    expect(screen.getByText('Express · opponent found')).toBeDefined();
    expect(screen.getByText('Tomas W.')).toBeDefined();
    expect(screen.getByText('1512')).toBeDefined();
    expect(screen.getByText('Dealing 5 cards')).toBeDefined();
    expect(screen.getByRole('button', { name: 'To the table' })).toBeDefined();
  });

  it('shows both player cards with name, rating and the three stat rows', () => {
    renderMatch('standard');
    // You, from the fake account: Alex R., 1540, reliability 98, pace Fast,
    // 212 games.
    expect(screen.getByText('Alex R.')).toBeDefined();
    expect(screen.getByText('1540')).toBeDefined();
    // The Standard opponent: Nora B., 1588, reliability 93, pace Fast, 176 games.
    expect(screen.getByText('Nora B.')).toBeDefined();
    expect(screen.getByText('1588')).toBeDefined();
    // The design's three rows, Reliability, Pace and Games, on both cards.
    for (const label of ['Reliability', 'Pace', 'Games']) {
      expect(screen.getAllByText(label)).toHaveLength(2);
    }
    expect(screen.getByText('98')).toBeDefined();
    expect(screen.getByText('93')).toBeDefined();
    expect(screen.getAllByText('Fast')).toHaveLength(2);
    expect(screen.getByText('212')).toBeDefined();
    expect(screen.getByText('176')).toBeDefined();
  });

  it.each(MODES_IN_PLAY)('reveals the %s coin toss result after 1.2 s', (mode) => {
    vi.useFakeTimers();
    const opponentName = createFakeAccountClient().opponentFor(mode).name;
    const starter = fakeCoinToss(mode);
    const expected = starter === 'you' ? 'You start' : `${opponentName} starts`;
    // The design names, under the result, who starts hand 2: the starting
    // player alternates each hand.
    const nextStarter = starter === 'you' ? `${opponentName} starts hand 2.` : 'You start hand 2.';
    const subtitle = `Stone side up. ${nextStarter}`;
    renderMatch(mode);
    expect(screen.queryByText(expected)).toBeNull();
    expect(screen.queryByText(subtitle)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(screen.getByText(expected)).toBeDefined();
    expect(screen.getByText(subtitle)).toBeDefined();
  });

  it('shows the result at once when the user prefers reduced motion', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
      })),
    );
    renderMatch('standard');
    expect(screen.getByText('You start')).toBeDefined();
  });

  it('shows the result at once with the switch "Motion and vibration" off', () => {
    setMotionSwitch(false);
    renderMatch('standard');
    expect(screen.getByText('You start')).toBeDefined();
  });

  it('opens the Flip table from the button', async () => {
    const user = userEvent.setup();
    renderMatch('flip');
    await user.click(screen.getByRole('button', { name: 'To the table' }));
    expect(window.location.hash).toBe('#/table?scene=flip-wild');
  });

  it('opens the Standard table from the button', async () => {
    const user = userEvent.setup();
    renderMatch('standard');
    await user.click(screen.getByRole('button', { name: 'To the table' }));
    expect(window.location.hash).toBe('#/table?scene=standard-hand3');
  });

  it('stretches to the frame, so the spacer keeps To the table at the bottom', () => {
    // jsdom computes no layout, so the test reads the stylesheet: a
    // percentage height does not resolve inside AppFrame's flex column.
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MatchFoundScreen.module.css'),
      'utf8',
    );

    expect(/\.screen \{[^}]*\}/.exec(css)?.[0]).toContain('flex: 1;');
  });
});

describe('fakeCoinToss', () => {
  it('gives Standard and Flip to you and Express to the opponent', () => {
    expect(fakeCoinToss('standard')).toBe('you');
    expect(fakeCoinToss('flip')).toBe('you');
    expect(fakeCoinToss('express')).toBe('opponent');
  });
});
