import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFakeGameClient } from '../data/game';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { SAMPLE_SHUFFLE } from '../data/scenes';
import { ResultScreen, ResultView } from './ResultScreen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

const renderSample = () =>
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <ResultScreen scene="standard-win" />
      </StatsProvider>
    </PlayerProvider>,
  );

/** The text of the live regions of the screen; the empty ones add nothing. */
const statusText = () =>
  screen
    .getAllByRole('status')
    .map((region) => region.textContent)
    .join('');

describe('ResultScreen', () => {
  it('shows the winner, the mode line, the player rows and the rating before and after', () => {
    renderSample();

    expect(screen.getByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
    expect(screen.getByText('Milestones · Standard · 9 hands · 31 min')).toBeDefined();

    // One row per player: the avatar initials, the milestone count and the
    // total penalty points, as docs/design/Result.dc.html draws them.
    const players = screen.getByRole('region', { name: 'Players' });
    expect(within(players).getByText('You')).toBeDefined();
    expect(within(players).getByText('Mira K.')).toBeDefined();
    expect(within(players).getByText('AR')).toBeDefined();
    expect(within(players).getByText('MK')).toBeDefined();
    expect(within(players).getByText('10 of 10 milestones')).toBeDefined();
    expect(within(players).getByText('9 of 10 milestones')).toBeDefined();
    expect(within(players).getByText('85')).toBeDefined();
    expect(within(players).getByText('120')).toBeDefined();
    expect(within(players).getAllByText('penalty pts')).toHaveLength(2);

    // The rating shows the before and after values and the change.
    const rating = screen.getByRole('region', { name: 'Rating' });
    expect(within(rating).getByText('Milestones · Standard rating')).toBeDefined();
    expect(within(rating).getByText('1602 → 1616')).toBeDefined();
    expect(within(rating).getByText('+14')).toBeDefined();
  });

  it('shows the six KPI tiles of the design', () => {
    renderSample();

    const kpis = screen.getByRole('region', { name: 'Key stats' });
    expect(within(kpis).getByText('Avg turn')).toBeDefined();
    expect(within(kpis).getByText('6.2 s')).toBeDefined();
    expect(within(kpis).getByText('Hands won')).toBeDefined();
    expect(within(kpis).getByText('5 of 9')).toBeDefined();
    expect(within(kpis).getByText('Hits')).toBeDefined();
    expect(within(kpis).getByText('Blocks played')).toBeDefined();
    expect(within(kpis).getByText('Wilds used')).toBeDefined();
    expect(within(kpis).getByText('Milestones')).toBeDefined();
  });

  const START = 'The order of the cards was fixed before the first card was dealt.';
  const FIXED =
    `${START} Milestones gave your device a fingerprint of it at the start and the key to it ` +
    'at the end.';
  const NO_FINGERPRINT =
    'Milestones gave your device the key to it at the end, but this device does not have the ' +
    'fingerprint from the start.';
  const MATCHED = 'They match, so the order was not changed during the game.';
  const DIFFERED = 'They do not match, so the order may have been changed during the game.';
  const UNCOMPARED = 'They could not be compared, so the order was not checked.';

  /** The sample result with a key and a fingerprint of its own. */
  function renderShuffle(seed: string, seedHash: string | null) {
    const fake = createFakeGameClient('standard-win');
    const result = { ...fake.result()!, fairShuffle: { seed, seedHash } };
    render(<ResultView client={{ ...fake, result: () => result }} />);
    return screen.getByRole('region', { name: 'Shuffle check' });
  }

  /** The text of the explanation in "What is this?". */
  function explanation(check: HTMLElement): string | null | undefined {
    return check.querySelector('details p')?.textContent;
  }

  it('says that the shuffle is checked and explains it under "What is this?"', async () => {
    const user = userEvent.setup();
    renderSample();

    const check = screen.getByRole('region', { name: 'Shuffle check' });
    expect(await within(check).findByText('Fair shuffle: checked')).toBeDefined();
    expect(within(check).queryByRole('alert')).toBeNull();

    await user.click(within(check).getByText('What is this?'));
    expect(check.querySelector('details')?.open).toBe(true);
    expect(explanation(check)).toBe(`${FIXED} ${MATCHED}`);
    const names = [...check.querySelectorAll('dt')].map((name) => name.textContent);
    expect(names).toEqual(['Fingerprint at the start', 'Key at the end']);
    const values = [...check.querySelectorAll('dd')].map((value) => value.textContent);
    expect(values).toEqual([SAMPLE_SHUFFLE.seedHash, SAMPLE_SHUFFLE.seed]);
  });

  it('says that the shuffle is being checked, with no claim of a match', async () => {
    const check = renderShuffle(SAMPLE_SHUFFLE.seed, SAMPLE_SHUFFLE.seedHash);

    expect(within(check).getByText('Checking the shuffle…')).toBeDefined();
    expect(explanation(check)).toBe(FIXED);
    // The check ends inside the test.
    await within(check).findByText('Fair shuffle: checked');
  });

  it('says that a shuffle with no fingerprint could not be checked', async () => {
    const check = renderShuffle('abc123', null);

    expect(await within(check).findByText('The shuffle could not be checked')).toBeDefined();
    expect(within(check).queryByRole('alert')).toBeNull();
    expect(explanation(check)).toBe(`${START} ${NO_FINGERPRINT} ${UNCOMPARED}`);
  });

  it('says that the two values could not be compared without Web Crypto', async () => {
    vi.stubGlobal('crypto', {});
    const check = renderShuffle(SAMPLE_SHUFFLE.seed, SAMPLE_SHUFFLE.seedHash);

    expect(await within(check).findByText('The shuffle could not be checked')).toBeDefined();
    expect(explanation(check)).toBe(`${FIXED} ${UNCOMPARED}`);
  });

  it('warns when the shuffle check fails', async () => {
    const check = renderShuffle('abc123', '0'.repeat(64));

    const warning = await within(check).findByRole('alert');
    expect(warning.textContent).toBe(
      'The shuffle check failed. The cards may have been changed during the game.',
    );
    expect(explanation(check)).toBe(`${FIXED} ${DIFFERED}`);
  });

  it.each([
    ['timeout-forfeit', 'you', 0, 'Mira did not respond. Mira gets a strike.'],
    ['timeout-forfeit', 'opponent', 1, 'You did not respond in time. You get a strike.'],
    ['abandon', 'you', 0, 'Mira did not respond. Mira gets a strike.'],
  ] as const)('names the strike of a %s that %s won', (endReason, _who, winner, text) => {
    const fake = createFakeGameClient('standard-win');
    const result = { ...fake.result()!, endReason, winner };
    render(<ResultView client={{ ...fake, result: () => result }} />);

    expect(screen.getByText(text)).toBeDefined();
  });

  it('names no strike for a completed game', () => {
    renderSample();
    expect(screen.queryByText(/strike/)).toBeNull();
  });

  it.each([
    [
      'too-many-games',
      'you',
      0,
      'You are at the limit of 5 open games and searches. Finish a game or stop a search first.',
    ],
    ['too-many-games', 'opponent', 1, 'Mira K. already has 5 open games'],
    ['player-gone', 'opponent', 1, 'Your opponent deleted the account'],
    ['declined', 'opponent', 1, 'Mira K. does not want a rematch now'],
  ] as const)('says why no rematch started: %s, %s', (reason, _who, player, text) => {
    const fake = createFakeGameClient('standard-win');
    const result = { ...fake.result()!, rematchRefused: { reason, player } };
    render(<ResultView client={{ ...fake, result: () => result }} />);

    expect(statusText()).toBe(text);
    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Mira' });
    expect(rematch.disabled).toBe(false);
  });

  it('shows the waiting text on Rematch and stays on the screen', async () => {
    const user = userEvent.setup();
    renderSample();

    await user.click(screen.getByRole('button', { name: 'Rematch Mira' }));

    expect(screen.getByText('Waiting for Mira K.…')).toBeDefined();
    expect(statusText()).toBe('Mira K. sees your request when they open Milestones');
    expect(window.location.hash).toBe(''); // stayed: both players must accept
  });

  it.each([
    ['names the pace of the rematch of a game over several days', true],
    ['names no pace for the rematch of a live game', false],
  ])('%s', (_, relaxed) => {
    const client = createFakeGameClient('standard-win');
    const view = { ...client.view(), ...(relaxed && { relaxed: true as const }) };
    render(<ResultView client={{ ...client, view: () => view }} />);

    const tags = screen.queryAllByText('Anytime');
    // The mode line of the result and the line about the rematch.
    expect(tags.map((tag) => tag.parentElement?.textContent?.split(' · ').slice(0, 3))).toEqual(
      relaxed
        ? [
            ['Milestones', 'Standard', 'Anytime'],
            ['Rematch: Milestones', 'Standard', 'Anytime'],
          ]
        : [],
    );
  });

  it('goes home on "Home"', async () => {
    const user = userEvent.setup();
    renderSample();

    await user.click(screen.getByRole('button', { name: 'Home' }));

    expect(window.location.hash).toBe('#/');
  });

  it('stretches to the frame, so the spacer keeps Home and Rematch at the bottom', () => {
    // jsdom computes no layout, so the test reads the stylesheet: a
    // percentage height does not resolve inside AppFrame's flex column.
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'ResultScreen.module.css'),
      'utf8',
    );

    expect(/\.screen \{[^}]*\}/.exec(css)?.[0]).toContain('flex: 1;');
  });
});
