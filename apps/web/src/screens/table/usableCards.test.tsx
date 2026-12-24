import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type Card,
  type Color,
  type Face,
  type LaidMeld,
  type ProfileId,
  createDeck,
  faceOf,
  formMeld,
  getProfile,
} from '@milestones/engine';

import {
  type GameClient,
  GameContext,
  type SceneData,
  createFakeGameClient,
} from '../../data/game';
import { SCENES } from '../../data/scenes';
import { LayDownSheet } from './LayDownSheet';
import { TableBody } from './TableScreen';

const deck = createDeck('express');

function find(matches: (face: Face) => boolean, skip: readonly Card[] = []): Card {
  return deck.find((card) => !skip.includes(card) && matches(faceOf(card, 'color')))!;
}

const num = (value: number, color: Color): Card =>
  find((face) => face.kind === 'number' && face.value === value && face.color === color);
const wild1 = find((face) => face.kind === 'wild');
const wild2 = find((face) => face.kind === 'wild', [wild1]);
const block = find((face) => face.kind === 'block');

/** The number of the milestone of a mode with that label. */
function milestone(mode: ProfileId, label: string): number {
  return getProfile(mode).milestones.findIndex((entry) => entry.label === label) + 1;
}

type Setup = {
  hand: Card[];
  mode?: ProfileId;
  label?: string;
  step?: SceneData['step'];
  arrangement?: Card[][];
  yours?: LaidMeld[];
  theirs?: LaidMeld[];
};

/** A fake client on a table built from `setup`, Express unless it says else. */
function clientFor(setup: Setup): GameClient {
  const base = SCENES['standard-hand3']!();
  SCENES['usable'] = () => ({
    ...base,
    mode: setup.mode ?? 'express',
    step: setup.step ?? 'play',
    you: {
      ...base.you,
      milestone: milestone(setup.mode ?? 'express', setup.label ?? '1 set of 3'),
      hand: setup.hand,
      melds: setup.yours ?? [],
      laidDown: setup.yours !== undefined,
    },
    opponents: [{ ...base.opponents[0]!, melds: setup.theirs ?? [] }],
    scriptedDraws: [num(1, 'amber')],
    arrangement: setup.arrangement?.map((group) => group.map((card) => card.id)) ?? null,
  });
  return createFakeGameClient('usable');
}

function renderWith(client: GameClient, node = <TableBody />): void {
  render(<GameContext.Provider value={client}>{node}</GameContext.Provider>);
}

/** The names of the marked cards. */
const marked = (): string[] =>
  screen
    .queryAllByRole('button', { name: /, can be used$/ })
    .map((button) => button.getAttribute('aria-label')!.replace(', can be used', ''));

const line = (): string | null => screen.getAllByRole('status')[0]!.textContent;
const layDownButton = (): HTMLElement => screen.getByRole('button', { name: 'Lay down' });

afterEach(() => {
  cleanup();
  delete SCENES['usable'];
});

const ready = [num(11, 'amber'), num(11, 'teal'), wild1, num(3, 'coral'), block];

describe('marks on the table before the lay down', () => {
  it.each([
    ['draw', 'Draw a card first, then you can lay down your milestone', true],
    ['play', 'Your milestone is ready: tap Lay down', false],
  ] as const)('marks the cards of a ready milestone in the %s step', (step, text, disabled) => {
    renderWith(clientFor({ hand: ready, step }));
    expect(marked()).toEqual(['amber 11', 'teal 11', 'wild']);
    expect(screen.getByText('Ready to lay down')).toBeDefined();
    expect(line()).toBe(text);
    expect((layDownButton() as HTMLButtonElement).disabled).toBe(disabled);
    expect(layDownButton().className.includes('layDownReady')).toBe(!disabled);
  });

  it('marks nothing when the hand cannot complete the milestone', () => {
    renderWith(clientFor({ hand: [num(11, 'amber'), num(3, 'coral'), wild1, block] }));
    expect(marked()).toEqual([]);
    expect(layDownButton().className).not.toContain('layDownReady');
  });

  it('marks nothing in the turn of the opponent', () => {
    renderWith(clientFor({ hand: ready, step: 'done' }));
    expect(marked()).toEqual([]);
  });
});

describe('marks in the lay-down sheet', () => {
  it('marks the second wild, adds it on a tap and sends all four', async () => {
    const tens = [num(10, 'amber'), num(10, 'teal')];
    const client = clientFor({
      hand: [...tens, wild1, wild2, block],
      arrangement: [[...tens, wild1]],
    });
    const layDown = vi.spyOn(client, 'layDown');
    renderWith(client, <LayDownSheet onClose={() => {}} />);
    const group = screen.getByRole('group', { name: 'Set of 3' });
    expect(within(group).getAllByRole('button')).toHaveLength(4); // the head and three cards
    expect(marked()).toEqual(['wild']);
    expect(line()).toBe(
      'Your milestone is complete. You can add the marked cards too, or press Lay down.',
    );

    await userEvent.click(screen.getByRole('button', { name: 'wild, can be used' }));
    expect(line()).toBe('Your milestone is complete. Press Lay down.');
    await userEvent.click(layDownButton());

    expect(layDown.mock.calls[0]![0][0]!.cardIds).toHaveLength(4);
  });

  it('puts a card that fits only the second group there', async () => {
    const run = [num(2, 'violet'), num(3, 'violet')];
    const sevens = [num(7, 'amber'), num(7, 'teal')];
    const client = clientFor({
      mode: 'flip',
      label: '1 color run of 2 + 1 set of 2',
      hand: [...run, ...sevens, num(7, 'coral')],
      arrangement: [run, sevens],
    });
    renderWith(client, <LayDownSheet onClose={() => {}} />);
    const head = screen.getByRole('button', { name: /^Color run of 2/ });
    expect(head.getAttribute('aria-pressed')).toBe('true');

    await userEvent.click(screen.getByRole('button', { name: 'coral 7, can be used' }));

    const second = screen.getByRole('group', { name: 'Set of 2' });
    expect(within(second).getByRole('button', { name: 'coral 7' })).toBeDefined();
  });
});

describe('marks after the lay down', () => {
  const set = (cards: Card[]): LaidMeld => {
    const meld = formMeld({ kind: 'set', size: 3 }, cards, 'color');
    if (!meld.ok) {
      throw new Error(meld.error);
    }
    return meld.value;
  };
  const yours = [set([num(5, 'amber'), num(5, 'teal'), num(5, 'coral')])];
  const theirs = [set([num(8, 'amber'), num(8, 'teal'), num(8, 'coral')])];
  const hand = [num(5, 'violet'), num(8, 'violet'), num(2, 'amber'), block];

  it('marks only the cards that fit a group of either player', () => {
    renderWith(clientFor({ hand, yours, theirs }));
    expect(marked()).toEqual(['violet 5', 'violet 8']);
  });

  it.each(['draw', 'done'] as const)('marks nothing in the %s step', (step) => {
    renderWith(clientFor({ hand, yours, theirs, step }));
    expect(marked()).toEqual([]);
  });
});
