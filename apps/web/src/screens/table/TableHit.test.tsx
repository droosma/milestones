import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Card, createDeck, err, faceOf, formMeld } from '@milestones/engine';

import { type GameClient, GameContext, createFakeGameClient } from '../../data/game';
import { SCENES } from '../../data/scenes';
import { TableBody } from './TableScreen';
import { warmUpTable } from './test-warm-up';

warmUpTable();

/** Renders the table on a fake client. */
function renderTable(client: GameClient): void {
  render(
    <GameContext.Provider value={client}>
      <TableBody />
    </GameContext.Provider>,
  );
}

/** The standard scene after drawing the teal 7: in the play step, not yet laid
 *  down. The hand keeps coral 3, teal 5, a block and amber 2 after a lay down. */
function drawnClient(): GameClient {
  const client = createFakeGameClient('standard-hand3');
  client.draw('pile');
  return client;
}

/** Lays down milestone 3: the set of 7s and the run 9 to 12. */
function layDown(client: GameClient): void {
  const { hand } = client.view().you;
  const ids = (positions: number[]) => positions.map((position) => hand[position]!.id);
  expect(client.layDown([{ cardIds: ids([0, 1, 2, 11]) }, { cardIds: ids([3, 4, 5, 6]) }]).ok).toBe(
    true,
  );
}

function laidDownClient(): GameClient {
  const client = drawnClient();
  layDown(client);
  return client;
}

const targets = () => screen.queryAllByRole('button', { name: /^Hit / });

afterEach(() => {
  cleanup();
  delete SCENES['two-ends'];
});

describe('hitting a meld', () => {
  it("highlights the opponent's run for a fitting card and hits it on a tap", async () => {
    const user = userEvent.setup();
    const client = laidDownClient();
    const hit = vi.spyOn(client, 'hit');
    renderTable(client);
    // amber 2 is the last card of the hand after the lay down and the draw.
    const amber2 = client.view().you.hand.at(-1)!;

    await user.click(screen.getByRole('button', { name: /^amber 2\b/ }));
    expect(targets()).toHaveLength(1);
    const target = screen.getByRole('button', { name: "Hit Mira K.'s meld 1" });
    expect(target.className).toContain('hitTarget');

    await user.click(target);

    expect(hit).toHaveBeenCalledWith(amber2.id, 1, 0, undefined);
    expect(screen.queryByRole('button', { name: 'amber 2' })).toBeNull();
    const melds = screen.getByRole('group', { name: 'Laid-down melds' });
    expect(within(melds).getByRole('img', { name: 'amber 2' })).toBeDefined();
    expect(targets()).toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('highlights nothing for a card that fits no meld', async () => {
    const user = userEvent.setup();
    renderTable(laidDownClient());

    await user.click(screen.getByRole('button', { name: 'coral 3' }));
    expect(targets()).toHaveLength(0);
  });

  it('offers no target before laying down', async () => {
    const user = userEvent.setup();
    renderTable(drawnClient());

    // amber 2 fits Mira's run, but your milestone is not down.
    await user.click(screen.getByRole('button', { name: 'amber 2' }));
    expect(targets()).toHaveLength(0);
  });

  it('offers no target in the draw step', async () => {
    const user = userEvent.setup();
    SCENES['two-ends'] = () => {
      const scene = SCENES['standard-hand3']!();
      return { ...scene, you: { ...scene.you, laidDown: true } };
    };
    renderTable(createFakeGameClient('two-ends'));

    await user.click(screen.getByRole('button', { name: 'amber 2' }));
    expect(targets()).toHaveLength(0);
  });

  it('offers both ends of a run to a wild and hits the chosen end', async () => {
    const user = userEvent.setup();
    SCENES['two-ends'] = () => {
      const scene = SCENES['standard-hand3']!();
      return { ...scene, step: 'play', you: { ...scene.you, laidDown: true } };
    };
    const client = createFakeGameClient('two-ends');
    const hit = vi.spyOn(client, 'hit');
    renderTable(client);
    const wild = client.view().you.hand[2]!;

    await user.click(screen.getByRole('button', { name: /^wild\b/ }));
    expect(targets()).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: "Hit the high end of Mira K.'s meld 1: High · 10" }),
    ).toBeDefined();
    await user.click(
      screen.getByRole('button', { name: "Hit the low end of Mira K.'s meld 1: Low · 2" }),
    );

    expect(hit).toHaveBeenCalledWith(wild.id, 1, 0, 'low');
    expect(client.view().opponents[0]!.melds[0]!.start).toBe(2);
    // The wild of the run and the one added at the low end show their numbers.
    const melds = screen.getByRole('group', { name: 'Laid-down melds' });
    expect(within(melds).getByRole('img', { name: 'wild as 2' }).textContent).toContain('2');
    expect(within(melds).getByRole('img', { name: 'wild as 5' })).toBeDefined();
  });

  it.each([
    ['amber 10, can be used', 1],
    // The wild joins alone, or with the 11 as a pair.
    ['wild, can be used', 2],
    ['amber 11, can be used', 1],
  ])('highlights a run of pairs for %s %i time(s)', async (name, count) => {
    const user = userEvent.setup();
    const deck = createDeck('express');
    const pick = (value: number | null): Card => {
      const index = deck.findIndex((card) => {
        const face = faceOf(card, 'color');
        return value === null
          ? face.kind === 'wild'
          : face.kind === 'number' && face.value === value && face.color === 'amber';
      });
      return deck.splice(index, 1)[0]!;
    };
    const anyColor = (value: number): Card => {
      const index = deck.findIndex((card) => {
        const face = faceOf(card, 'color');
        return face.kind === 'number' && face.value === value && face.color !== 'amber';
      });
      return deck.splice(index, 1)[0]!;
    };
    const hand = [pick(10), pick(11), pick(null)];
    const run = formMeld(
      { kind: 'pairRun', size: 4 },
      [anyColor(9), anyColor(9), anyColor(10), anyColor(10)],
      'color',
    );
    if (!run.ok) {
      throw new Error(run.error);
    }
    SCENES['two-ends'] = () => {
      const scene = SCENES['standard-hand3']!();
      return {
        ...scene,
        mode: 'express',
        step: 'play',
        you: { ...scene.you, hand, laidDown: true, melds: [] },
        opponents: [{ ...scene.opponents[0]!, melds: [run.value] }],
      };
    };
    renderTable(createFakeGameClient('two-ends'));

    await user.click(screen.getByRole('button', { name }));
    expect(targets()).toHaveLength(count);
  });

  it('hits your own meld', async () => {
    const user = userEvent.setup();
    SCENES['two-ends'] = () => {
      const scene = SCENES['standard-hand3']!();
      return {
        ...scene,
        step: 'play',
        you: { ...scene.you, laidDown: true, melds: scene.opponents[0]!.melds },
        opponents: [{ ...scene.opponents[0]!, melds: [] }],
      };
    };
    const client = createFakeGameClient('two-ends');
    const hit = vi.spyOn(client, 'hit');
    renderTable(client);

    await user.click(screen.getByRole('button', { name: /^amber 2\b/ }));
    await user.click(screen.getByRole('button', { name: 'Hit your meld 1' }));

    expect(hit).toHaveBeenCalledWith(expect.any(Number), 0, 0, undefined);
    expect(client.view().you.melds[0]!.start).toBe(2);
  });

  it('shows the error of a refused hit until another card is selected', async () => {
    const user = userEvent.setup();
    const client = laidDownClient();
    vi.spyOn(client, 'hit').mockReturnValue(err('card-does-not-fit'));
    renderTable(client);

    await user.click(screen.getByRole('button', { name: /^amber 2\b/ }));
    await user.click(screen.getByRole('button', { name: "Hit Mira K.'s meld 1" }));
    expect(screen.getByRole('alert').textContent).toBe('That card does not fit this meld');

    await user.click(screen.getByRole('button', { name: 'coral 3' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
