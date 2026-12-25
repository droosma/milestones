// The choice of the number of a wild card in a run, on a scripted table.

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type JSX, useState, useSyncExternalStore } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Card, createDeck, faceOf } from '@milestones/engine';

import { type GameClient, GameContext, createFakeGameClient } from '../../data/game';
import { SCENES } from '../../data/scenes';
import { LayDownSheet } from './LayDownSheet';
import styles from './LayDownSheet.module.css';
import { TableBody, TableScreen } from './TableScreen';
import { warmUpTable } from './test-warm-up';

warmUpTable();

const deck = createDeck('express');

/** Distinct express cards: a color and a number, or null for a wild. */
function cards(values: (number | null)[]): Card[] {
  const used = new Set<number>();
  return values.map((value) => {
    const card = deck.find((candidate) => {
      const face = faceOf(candidate, 'color');
      return (
        !used.has(candidate.id) &&
        (value === null ? face.kind === 'wild' : face.kind === 'number' && face.value === value)
      );
    })!;
    used.add(card.id);
    return card;
  });
}

/** An express table on milestone 6, a run of 4, with the given hand. The first
 *  `arranged` cards are what the sheet opens with. */
function clientWith(values: (number | null)[], arranged: number): GameClient {
  const hand = cards(values);
  SCENES['wild-run'] = () => {
    const scene = SCENES['standard-hand3']!();
    return {
      ...scene,
      mode: 'express',
      step: 'play',
      you: { ...scene.you, milestone: 6, hand },
      opponents: [{ ...scene.opponents[0]!, melds: [] }],
      arrangement: [hand.slice(0, arranged).map((card) => card.id)],
    };
  };
  return createFakeGameClient('wild-run');
}

function Table({ client }: { client: GameClient }): JSX.Element {
  const [open, setOpen] = useState(true);
  useSyncExternalStore(client.subscribe, client.view);
  return (
    <GameContext.Provider value={client}>
      <TableBody onLayDown={() => setOpen(true)} />
      {open && <LayDownSheet onClose={() => setOpen(false)} />}
    </GameContext.Provider>
  );
}

const sheet = () => within(screen.getByRole('dialog'));
const group = () => within(sheet().getByRole('group', { name: 'Run of 4' }));
const hand = () => within(sheet().getByRole('group', { name: 'Your hand' }));
const choice = (name: string) => group().getByRole('button', { name });
const pressed = (name: string) => choice(name).getAttribute('aria-pressed') === 'true';

/** The accessible names of the cards of the group, in order. */
const laidOut = () =>
  group()
    .getAllByRole('button', { name: /^(amber|teal|violet|coral|wild)/ })
    .map((button) => button.getAttribute('aria-label')!.replace(/^(amber|teal|violet|coral) /, ''));

afterEach(() => {
  cleanup();
  delete SCENES['wild-run'];
  vi.unstubAllGlobals();
});

describe('choosing the number of a wild', () => {
  it('starts with the lowest run and moves the cards on a tap', async () => {
    const user = userEvent.setup();
    render(<Table client={clientWith([7, null, 6, 8, 2], 3)} />);
    // 6, 7 and a wild are three cards: the run of 4 is not ready yet.
    expect(group().queryByText(/Where do/)).toBeNull();
    expect(laidOut()).toEqual(['7', 'wild', '6']);

    await user.click(hand().getByRole('button', { name: /8$/ }));
    expect(laidOut()).toEqual(['wild as 5', '6', '7', '8']);
    expect(group().getByText('Where does the wild go?')).toBeDefined();
    expect(pressed('5 6 7 8')).toBe(true);

    await user.click(choice('6 7 8 9'));
    expect(laidOut()).toEqual(['6', '7', '8', 'wild as 9']);
    expect(group().getByText('Ready · 6 to 9')).toBeDefined();
    expect(pressed('6 7 8 9')).toBe(true);
  });

  it('keeps the choice while the cards allow it', async () => {
    const user = userEvent.setup();
    render(<Table client={clientWith([6, 7, 8, null, 2], 4)} />);
    await user.click(choice('6 7 8 9'));

    await user.click(group().getByRole('button', { name: /(amber|teal|violet|coral) 8$/ }));
    await user.click(hand().getByRole('button', { name: /8$/ }));
    expect(pressed('6 7 8 9')).toBe(true);

    await user.click(sheet().getByRole('button', { name: 'Auto-arrange' }));
    expect(pressed('6 7 8 9')).toBe(true);

    // A tap on the wild takes it out, and with it the choice.
    await user.click(group().getByRole('button', { name: 'wild as 9' }));
    expect(group().queryByText('Where does the wild go?')).toBeNull();
    await user.click(hand().getByRole('button', { name: 'wild' }));
    expect(pressed('6 7 8 9')).toBe(true);
  });

  it.each([
    [5, '5 6 7 8 9', 'wild as 8', '6 7 8 9 10'],
    [10, '6 7 8 9 10', 'wild as 8', '5 6 7 8 9'],
  ])('selects the run an extra %i fits', async (extra, run, wild, other) => {
    const user = userEvent.setup();
    render(<Table client={clientWith([6, 7, 9, null, extra], 4)} />);
    // 6, 7, wild, 9 has one run only, so there is nothing to choose.
    expect(group().queryByText(/Where do/)).toBeNull();
    expect(laidOut()).toEqual(['6', '7', 'wild as 8', '9']);

    await user.click(hand().getByRole('button', { name: new RegExp(`${extra}\\b`) }));
    expect(
      group().getByText(`Ready · ${run.split(' ')[0]} to ${run.split(' ').at(-1)}`),
    ).toBeDefined();
    expect(laidOut()).toContain(wild);
    expect(group().queryByRole('button', { name: other })).toBeNull();
  });

  it.each([5, 10])('moves to the run an extra %i extends', async (extra) => {
    const user = userEvent.setup();
    const client = clientWith([7, 8, null, null, extra], 4);
    const layDown = vi.spyOn(client, 'layDown');
    render(<Table client={client} />);
    await user.click(choice(extra === 5 ? '6 7 8 9' : '7 8 9 10'));

    await user.click(hand().getByRole('button', { name: new RegExp(`${extra}\\b`) }));
    await user.click(sheet().getByRole('button', { name: 'Lay down' }));
    expect(layDown.mock.calls[0]![0][0]!.runStart).toBe(extra === 5 ? 5 : 6);
  });

  it('lays down the chosen run, shows it on the table and reopens on it', async () => {
    const user = userEvent.setup();
    const client = clientWith([6, 7, 8, null, 2], 4);
    render(<Table client={client} />);
    await user.click(choice('6 7 8 9'));
    await user.click(sheet().getByRole('button', { name: 'Lay down' }));

    expect(client.view().you.melds[0]!.start).toBe(6);
    const melds = within(screen.getByRole('group', { name: 'Your laid-down melds' }));
    expect(melds.getByRole('img', { name: 'wild as 9' }).textContent).toContain('9');

    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(pressed('6 7 8 9')).toBe(true);
  });

  it('keeps the buttons below the scrolling part on a small phone', () => {
    vi.stubGlobal('innerWidth', 360);
    vi.stubGlobal('innerHeight', 640);
    clientWith([6, 7, 8, null, 2], 4);
    render(<TableScreen scene="wild-run" sheet="laydown" />);
    // The phone styles of the sheet scroll its body only (LayDownSheet.module.css).
    expect(screen.getByRole('dialog').closest('[data-phone]')).not.toBeNull();
    const body = choice('6 7 8 9').closest(`.${styles.body}`);
    expect(body).not.toBeNull();
    for (const name of ['Auto-arrange', 'Lay down']) {
      expect(body!.contains(sheet().getByRole('button', { name }))).toBe(false);
    }
  });

  it('asks about the wilds of a run of pairs', () => {
    SCENES['wild-run'] = () => {
      const scene = SCENES['standard-hand3']!();
      const pairHand = cards([6, 6, null, null]);
      return {
        ...scene,
        mode: 'express',
        step: 'play',
        you: { ...scene.you, milestone: 4, hand: pairHand },
        arrangement: [pairHand.map((card) => card.id)],
      };
    };
    render(<Table client={createFakeGameClient('wild-run')} />);
    expect(sheet().getByText('Where do the wilds go?')).toBeDefined();
    expect(sheet().getByRole('button', { name: '5 5 6 6' })).toBeDefined();
    expect(sheet().getByRole('button', { name: '6 6 7 7' })).toBeDefined();
  });

  it('shows the number of a wild on the wild side of Flip', () => {
    SCENES['wild-run'] = () => {
      const scene = SCENES['flip-wild']!();
      // Milestone 1 of Flip and the hand 4, 5 and a wild.
      return {
        ...scene,
        you: { ...scene.you, milestone: 1 },
        arrangement: [[scene.you.hand[0]!.id, scene.you.hand[1]!.id, scene.you.hand[4]!.id], []],
      };
    };
    render(<Table client={createFakeGameClient('wild-run')} />);
    expect(sheet().getByRole('button', { name: 'wild as 3' })).toBeDefined();
    expect(sheet().getByRole('button', { name: '4 5 6' })).toBeDefined();
  });
});
