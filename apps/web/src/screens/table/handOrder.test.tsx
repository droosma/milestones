import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Card } from '@milestones/engine';

import { type GameClient, GameContext, createFakeGameClient } from '../../data/game';
import { sortHand } from './handOrder';
import { LayDownSheet } from './LayDownSheet';
import { TableBody } from './TableScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** The names of the hand cards, from left to right. */
const shown = (): string[] =>
  within(screen.getByRole('group', { name: 'Your hand' }))
    .getAllByRole('button')
    .map((card) => card.getAttribute('aria-label')!.replace(', can be used', ''));

function renderWith(client: GameClient, node = <TableBody />): void {
  render(<GameContext.Provider value={client}>{node}</GameContext.Provider>);
}

const number = (id: number, value: number, color: 'amber' | 'teal' | null): Card => ({
  id,
  front: { kind: 'number', color, value, flip: false },
  back: null,
});

const BY_NUMBER = [
  'amber 2',
  'coral 3',
  'teal 5',
  'amber 7',
  'violet 7',
  'teal 9',
  'coral 10',
  'amber 11',
  'violet 12',
  'wild',
  'block',
];

describe('sortHand', () => {
  const back = (id: number, value: number): Card => ({
    id,
    front: { kind: 'block' },
    back: { kind: 'number', color: null, value, flip: false },
  });
  const ids = (cards: Card[]): number[] => cards.map((card) => card.id);

  it('orders by number then color, and by color then number', () => {
    const hand = [number(1, 9, 'amber'), number(2, 3, 'teal'), number(3, 3, 'amber')];
    expect(ids(sortHand(hand, 'color', 'number'))).toEqual([3, 2, 1]);
    expect(ids(sortHand(hand, 'color', 'color'))).toEqual([3, 1, 2]);
  });

  it('sorts the faces of the wild side by number in both orders', () => {
    const hand = [back(1, 8), back(2, 2), back(3, 5)];
    expect(ids(sortHand(hand, 'wild', 'number'))).toEqual([2, 3, 1]);
    expect(ids(sortHand(hand, 'wild', 'color'))).toEqual([2, 3, 1]);
  });
});

describe('the order of the hand', () => {
  it('sorts by number, with wild cards and blocks at the right', () => {
    renderWith(createFakeGameClient('standard-hand3'));
    expect(shown()).toEqual(BY_NUMBER);
  });

  it('switches to colors and back', async () => {
    const user = userEvent.setup();
    renderWith(createFakeGameClient('standard-hand3'));

    await user.click(screen.getByRole('button', { name: 'Sorted by number' }));
    expect(shown().slice(0, 4)).toEqual(['amber 2', 'amber 7', 'amber 11', 'teal 5']);
    expect(shown().slice(-2)).toEqual(['wild', 'block']);

    await user.click(screen.getByRole('button', { name: 'Sorted by color' }));
    expect(shown()).toEqual(BY_NUMBER);
  });

  it('keeps the choice on this device and uses it in the lay-down sheet', async () => {
    const user = userEvent.setup();
    renderWith(createFakeGameClient('standard-hand3'));
    await user.click(screen.getByRole('button', { name: 'Sorted by number' }));
    const byColor = shown();
    cleanup();

    expect(localStorage.getItem('milestones.handOrder')).toBe('color');
    renderWith(createFakeGameClient('standard-hand3'));
    expect(shown()).toEqual(byColor);
    cleanup();

    renderWith(createFakeGameClient('standard-hand3'), <LayDownSheet />);
    const inSheet = shown();
    expect(inSheet.length).toBeGreaterThan(1);
    expect(inSheet).toEqual(byColor.filter((name) => inSheet.includes(name)));
  });

  it('still switches when the storage is blocked', async () => {
    const blocked = (): never => {
      throw new Error('blocked');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    const user = userEvent.setup();
    renderWith(createFakeGameClient('standard-hand3'));

    await user.click(screen.getByRole('button', { name: 'Sorted by number' }));
    expect(screen.getByRole('button', { name: 'Sorted by color' })).toBeDefined();
    expect(shown()[1]).toBe('amber 7');
    await user.click(screen.getByRole('button', { name: 'Sorted by color' }));
  });
});
