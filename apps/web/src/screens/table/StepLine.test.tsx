import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDeck, faceOf } from '@milestones/engine';

import { GameContext, type TableView, createFakeGameClient } from '../../data/game';
import { MOVE_ERROR_MS } from './StepLine';
import { TableBody } from './TableScreen';

const DRAW_BOTH = 'Draw a card: tap the draw pile or the discard pile';
const PLAY = 'Tap a card, then Discard to end your turn';

/** The table over the Standard scene, its view patched by `patch`. */
function renderTable(patch?: (view: TableView) => Partial<TableView>): void {
  const client = createFakeGameClient('standard-hand3');
  const patched =
    patch === undefined
      ? client
      : (() => {
          const view = { ...client.view(), ...patch(client.view()) };
          return { ...client, view: () => view };
        })();
  render(
    <GameContext.Provider value={patched}>
      <TableBody />
    </GameContext.Provider>,
  );
}

const line = (): string | null => screen.getByRole('status').textContent;
const button = (name: string | RegExp): HTMLButtonElement =>
  screen.getByRole('button', { name }) as HTMLButtonElement;

afterEach(cleanup);

describe('StepLine', () => {
  it('gives the step back once the text of a refused move had its time', () => {
    vi.useFakeTimers();
    renderTable(() => ({ moveError: 'Not your turn' }));
    expect(line()).toContain('Not your turn');

    act(() => {
      vi.advanceTimersByTime(MOVE_ERROR_MS);
    });

    expect(line()).not.toContain('Not your turn');
    expect(line()).toContain('Draw a card');
    vi.useRealTimers();
  });

  it.each([
    [true, 'Your time is up: '],
    [false, 'Take your time, but '],
  ])('says once the time is up (over several days: %s) "%s…"', (relaxed, start) => {
    renderTable(() => ({ deadline: Date.now() - 1000, ...(relaxed && { relaxed: true }) }));

    expect(line()).toContain(start);
    expect(line()).toContain('may now end the game');
    expect(line()?.includes('Your time is up')).toBe(relaxed);
  });

  it.each([
    ['names the pace in the menu of a game over several days', true],
    ['names no pace in the menu of a live game', false],
  ])('%s', async (_, relaxed) => {
    renderTable(() => (relaxed ? { relaxed: true } : {}));

    await userEvent.click(screen.getByRole('button', { name: 'Game menu' }));

    expect(screen.queryByText('You can leave, your game waits here.') !== null).toBe(relaxed);
    // In the header and in the menu.
    expect(screen.queryAllByText('Anytime')).toHaveLength(relaxed ? 2 : 0);
  });

  it('asks to draw in the draw step and offers both piles', () => {
    renderTable();
    expect(line()).toBe(DRAW_BOTH);
    expect(button(/^Draw pile/).disabled).toBe(false);
    expect(button(/^Discard pile/).disabled).toBe(false);
  });

  it.each([
    ['empty', null],
    ['topped by a block', createDeck('classic').find((c) => faceOf(c, 'color').kind === 'block')!],
  ])('does not offer a discard pile that is %s', (_, discardTop) => {
    renderTable(() => ({ discardTop }));
    expect(line()).toBe('Draw a card: tap the draw pile');
    expect(button(/^Discard pile/).disabled).toBe(true);
  });

  it('keeps the selection of a tap in the draw step and marks the line', async () => {
    renderTable();
    await userEvent.click(button('teal 9'));
    expect(button('teal 9').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('status').firstElementChild?.className).toContain('stepNudge');
    expect(line()).toBe(DRAW_BOTH);
    expect(button('Discard').disabled).toBe(true);
  });

  it('says how to end the turn after the draw', async () => {
    renderTable();
    await userEvent.click(button(/^Discard pile/));
    expect(line()).toBe(PLAY);
    expect(screen.getByRole('status').firstElementChild?.className).not.toContain('stepNudge');
  });

  it('says that the milestone is ready', async () => {
    renderTable();
    // The scripted teal 7 completes the set of 4.
    await userEvent.click(button(/^Draw pile/));
    expect(line()).toBe('Your milestone is ready: tap Lay down');
  });

  it('offers the melds after laying down only when a card fits one', () => {
    // Mira's run is 3 to 9: the hand holds a wild and a 2.
    renderTable((view) => ({ step: 'play', you: { ...view.you, laidDown: true } }));
    expect(line()).toBe(
      'Your milestone is down: tap a card to add it to a highlighted meld, or Discard it to end your turn',
    );
    cleanup();
    renderTable((view) => ({
      step: 'play',
      you: { ...view.you, laidDown: true },
      opponents: [{ ...view.opponents[0]!, melds: [] }],
    }));
    expect(line()).toBe(`Your milestone is down. ${PLAY}`);
  });

  it.each([
    [
      'a meld takes it',
      true,
      'Last card: add it to a highlighted meld or Discard it. Either one ends the hand',
    ],
    ['no meld takes it', false, 'Last card: tap it, then Discard to end the hand'],
  ])('says that the last card ends the hand when %s', (_, fits, text) => {
    renderTable((view) => ({
      step: 'play',
      you: {
        ...view.you,
        laidDown: true,
        // The wild of the hand fits Mira's run.
        hand: view.you.hand.filter((card) => faceOf(card, view.side).kind === 'wild'),
      },
      opponents: [fits ? view.opponents[0]! : { ...view.opponents[0]!, melds: [] }],
    }));
    expect(line()).toBe(text);
  });

  it('names the opponent on their turn and offers nothing to tap', () => {
    renderTable(() => ({ step: 'done' }));
    expect(line()).toBe('Mira is playing');
    for (const name of [/^Draw pile/, /^Discard pile/, 'Lay down', 'Discard', 'teal 9']) {
      expect(button(name).disabled).toBe(true);
    }
  });
});
