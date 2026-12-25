// Changing and taking back the lay down of this turn, on the scripted table.

import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type JSX, useState, useSyncExternalStore } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  type GameClient,
  GameContext,
  createFakeGameClient,
  handBeforeLayDown,
} from '../../data/game';
import { momentsBetween } from '../../motion/moments';
import { LayDownSheet } from './LayDownSheet';
import { TableBody } from './TableScreen';
import { warmUpTable } from './test-warm-up';

warmUpTable();

function Table({ client }: { client: GameClient }): JSX.Element {
  const [open, setOpen] = useState(false);
  useSyncExternalStore(client.subscribe, client.view);
  return (
    <GameContext.Provider value={client}>
      <TableBody onLayDown={() => setOpen(true)} />
      {open && <LayDownSheet onClose={() => setOpen(false)} />}
    </GameContext.Provider>
  );
}

/** The table of the scene after the draw and the lay down. */
async function laidDown() {
  window.location.hash = '#/table?scene=standard-hand3';
  const client = createFakeGameClient('standard-hand3');
  client.draw('pile');
  const user = userEvent.setup();
  render(<Table client={client} />);
  const before = client.view();
  await layDown(user);
  return { client, user, before, laid: client.view() };
}

/** Lays down from the sheet. The scripted arrangement leaves out the 11 of the
 *  run, which a tap adds. */
async function layDown(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Lay down' }));
  const sheet = screen.getByRole('dialog');
  const hand = within(sheet).getByRole('group', { name: 'Your hand' });
  await user.click(within(hand).getByRole('button', { name: /11/ }));
  await user.click(within(sheet).getByRole('button', { name: 'Lay down' }));
}

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Change' }));
  return within(screen.getByRole('dialog'));
};

const ids = (cards: readonly { id: number }[]) => cards.map((card) => card.id).sort();

afterEach(cleanup);

describe('the lay down of this turn', () => {
  it('opens with the laid groups, and closing changes nothing', async () => {
    const { client, user, laid } = await laidDown();
    expect(
      screen.getByText('Your milestone is down. You can still change it until you discard.'),
    ).toBeTruthy();

    const sheet = await open(user);

    expect(sheet.getAllByText(/^Ready/)).toHaveLength(2);
    expect(sheet.queryByText(/come back to your hand/)).toBeNull();
    await user.click(sheet.getByRole('button', { name: 'Close' }));
    expect(client.view()).toBe(laid);
  });

  it('takes everything back, and lays down again without a second celebration', async () => {
    const { client, user, before, laid } = await laidDown();
    expect(momentsBetween(before, laid)).toMatchObject([{ type: 'laid-down', who: 'you' }]);

    await user.click((await open(user)).getByRole('button', { name: 'Take back' }));

    const back = client.view();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(back.you).toMatchObject({ laidDown: false, melds: [] });
    expect(ids(back.you.hand)).toEqual(ids(before.you.hand));

    await layDown(user);
    expect(client.view().you.laidDown).toBe(true);
    expect(momentsBetween(back, client.view())).toEqual([]);
  });

  it('brings added cards back, and says so', async () => {
    const { client, user, before } = await laidDown();
    // The amber 2 goes below the run of the opponent.
    act(() => {
      expect(client.hit(before.you.hand[10]!.id, 1, 0).ok).toBe(true);
    });
    expect(client.view().you.takeBack!.added).toHaveLength(1);
    expect(ids(handBeforeLayDown(client.view()))).toEqual(ids(before.you.hand));

    const sheet = await open(user);
    expect(sheet.getByText('The cards you added this turn come back to your hand.')).toBeTruthy();
    await user.click(sheet.getByRole('button', { name: 'Lay down' }));

    expect(client.view().you.takeBack!.added).toEqual([]);
    expect(client.view().opponents[0]!.melds).toEqual(before.opponents[0]!.melds);
  });

  it('cannot change after the discard', async () => {
    const { client } = await laidDown();

    act(() => {
      client.discard(client.view().you.hand[0]!.id);
    });

    expect(client.view().you.takeBack).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
  });
});
