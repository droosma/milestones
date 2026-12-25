import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { type Card, createDeck, faceOf, formMeld } from '@milestones/engine';

import { type GameClient, GameContext, createFakeGameClient } from '../../data/game';
import { SCENES } from '../../data/scenes';
import { TableBody } from './TableScreen';
import { warmUpTable } from './test-warm-up';

warmUpTable();

/** The table in the play step, laid down, with Mira's run of pairs 9, 9, 10,
 *  10 and a hand of the given numbers; null is a wild. */
function renderPairs(values: (number | null)[]): GameClient {
  const deck = createDeck('express');
  const pick = (value: number | null): Card => {
    const index = deck.findIndex((card) => {
      const face = faceOf(card, 'color');
      return value === null ? face.kind === 'wild' : face.kind === 'number' && face.value === value;
    });
    return deck.splice(index, 1)[0]!;
  };
  const run = formMeld({ kind: 'pairRun', size: 4 }, [9, 9, 10, 10].map(pick), 'color');
  if (!run.ok) throw new Error(run.error);
  const hand = values.map(pick);
  SCENES['pairs'] = () => {
    const scene = SCENES['standard-hand3']!();
    return {
      ...scene,
      mode: 'express',
      step: 'play',
      you: { ...scene.you, hand, laidDown: true, melds: [] },
      opponents: [{ ...scene.opponents[0]!, melds: [run.value] }],
    };
  };
  const client = createFakeGameClient('pairs');
  render(
    <GameContext.Provider value={client}>
      <TableBody />
    </GameContext.Provider>,
  );
  return client;
}

const targets = () => screen.queryAllByRole('button', { name: /^Hit / });
const card = (name: string) =>
  screen.getAllByRole('button', { name: new RegExp(`^${name}\\b`) })[0]!;

afterEach(() => {
  cleanup();
  delete SCENES['pairs'];
});

describe('adding a pair', () => {
  it('offers "Both 11s" and adds both on a tap, keeping the wild', async () => {
    const user = userEvent.setup();
    const client = renderPairs([11, null, 11, 3]);

    await user.click(card('amber 11'));
    expect(targets()).toHaveLength(1);
    const target = screen.getByRole('button', { name: "Hit Mira K.'s meld 1: Both 11s" });
    expect(target.textContent).toBe('Both 11s');
    await user.click(target);

    expect(client.view().opponents[0]!.melds[0]!.end).toBe(11);
    expect(client.view().you.hand).toHaveLength(2);
    expect(
      within(screen.getByRole('group', { name: 'Laid-down melds' })).getAllByRole('img'),
    ).toHaveLength(6);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says "11 + Wild" when only a wild can be the partner', async () => {
    const user = userEvent.setup();
    renderPairs([11, null, 3]);

    await user.click(card('amber 11'));
    expect(targets()).toHaveLength(1);
    expect(targets()[0]!.textContent).toBe('11 + Wild');
  });

  it('offers nothing for a single 11', async () => {
    const user = userEvent.setup();
    renderPairs([11, 3]);

    await user.click(card('amber 11'));
    expect(targets()).toHaveLength(0);
  });

  it('says that the last two cards end the hand, and they do', async () => {
    const user = userEvent.setup();
    const client = renderPairs([8, 8]);
    expect(screen.getByText(/add both to a highlighted meld to end the hand/)).toBeDefined();

    await user.click(card('amber 8'));
    await user.click(screen.getByRole('button', { name: "Hit Mira K.'s meld 1: Both 8s" }));

    expect(client.view().step).toBe('done');
    expect(client.view().you.hand).toHaveLength(0);
  });
});
