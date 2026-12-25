import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type GameClient, GameContext, createFakeGameClient, nextToPlay } from '../../data/game';
import { ResultView } from '../ResultScreen';
import { TableBody } from './TableScreen';

function renderTable(client: GameClient): void {
  render(
    <GameContext.Provider value={client}>
      <TableBody />
    </GameContext.Provider>,
  );
}

/** The client with parts of its view replaced. */
function withView(client: GameClient, change: Partial<ReturnType<GameClient['view']>>): GameClient {
  const view = { ...client.view(), ...change };
  return { ...client, view: () => view };
}

const tiles = (): HTMLElement[] =>
  within(screen.getByRole('list', { name: 'Opponents, in the order of play' })).getAllByRole(
    'group',
    { name: / cards?, milestone/ },
  );

const discardBlock = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
  await user.click(screen.getAllByRole('button', { name: 'block' })[0]!);
  await user.click(screen.getByRole('button', { name: 'Discard block' }));
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the table of a group', () => {
  it('lists the opponents in the order of play and says who comes next', () => {
    renderTable(createFakeGameClient('group-6'));

    const names = tiles().map((tile) => tile.getAttribute('aria-label')!.split(',')[0]);
    expect(names).toEqual(['Mira K.', 'Ben', 'Noor', 'Sam', 'Lena']);
    expect(tiles()[0]!.getAttribute('aria-label')).toBe(
      'Mira K., 7 cards, milestone 2, 0 points, laid down, plays next',
    );
  });

  it('skips who is out or blocked when it says who comes next', () => {
    const view = createFakeGameClient('group-4').view();
    const [first, second, third] = view.opponents;

    expect(
      nextToPlay({
        ...view,
        opponents: [{ ...first!, out: true }, { ...second!, blocked: true }, third!],
      }),
    ).toBe(3);
  });

  it('shows the groups of everybody who laid down, each with a name, on a phone', () => {
    vi.stubGlobal('innerWidth', 390);
    renderTable(createFakeGameClient('group-4'));

    const table = screen.getByRole('region', { name: 'Groups on the table' });
    expect(
      within(table)
        .getAllByRole('group')
        .map((group) => group.getAttribute('aria-label')),
    ).toEqual(["Mira K.'s laid-down melds", "Ben's laid-down melds"]);
  });

  it('adds a card to the group of any player', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('group-4');
    const { hand } = client.view().you;
    client.layDown([{ cardIds: [hand[0]!.id, hand[1]!.id] }, { cardIds: [] }]);
    const patched = withView(client, {
      you: { ...client.view().you, laidDown: true },
      opponents: client.view().opponents.map((opponent, index) =>
        index === 1
          ? {
              ...opponent,
              melds: [
                { ...opponent.melds[0]!, value: 9, cards: hand.slice(0, 2), faces: [] },
                ...opponent.melds.slice(1),
              ],
            }
          : opponent,
      ),
    });
    const hit = vi.spyOn(patched, 'hit');
    renderTable(patched);

    await user.click(screen.getAllByRole('button', { name: /^amber 2\b|^teal 2\b/ })[0]!);
    const targets = screen.queryAllByRole('button', { name: /^Hit / });
    expect(targets.map((target) => target.getAttribute('aria-label'))).toContain(
      "Hit Mira K.'s meld 1",
    );
    await user.click(screen.getByRole('button', { name: "Hit Mira K.'s meld 1" }));
    expect(hit.mock.calls[0]![1]).toBe(1);
  });

  it('asks who loses a turn to a Block, and Cancel keeps the card', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('group-4');
    const discard = vi.spyOn(client, 'discard');
    renderTable(client);

    await discardBlock(user);
    const dialog = screen.getByRole('dialog', { name: 'Who loses a turn?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(discard).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Discard block' }));
    await user.click(screen.getByRole('button', { name: 'Ben' }));
    expect(discard).toHaveBeenCalledWith(expect.any(Number), 2);
    expect(tiles()[1]!.getAttribute('aria-label')).toContain('blocked');
  });

  it('asks nothing when only one player can be chosen', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('group-3');
    const [mira, ben] = client.view().opponents;
    const patched = withView(client, { opponents: [{ ...mira!, blocked: true }, ben!] });
    const discard = vi.spyOn(patched, 'discard').mockImplementation(() => undefined);
    renderTable(patched);

    await discardBlock(user);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(discard).toHaveBeenCalledWith(expect.any(Number), 2);
  });

  it('goes on without the player whose time is over, and asks once', async () => {
    const user = userEvent.setup();
    const client = withView(createFakeGameClient('group-3'), {
      step: 'done',
      turn: 2,
      deadline: 0,
    });
    const claim = vi.spyOn(client, 'claimTimeout');
    renderTable(client);

    expect(screen.getByText('Ben has not played for a while · you are next')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Go on without Ben' }));
    expect(
      screen.getByText('Go on without Ben? Ben is out, with a loss and a strike.'),
    ).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Go on without Ben' }));
    expect(claim).toHaveBeenCalledOnce();
  });

  it('says who plays, what happened to you and that you are next', () => {
    const client = createFakeGameClient('group-3');
    const view = client.view();
    renderTable(
      withView(client, { step: 'done', turn: 2, you: { ...view.you, blockedBy: 'Mira K.' } }),
    );

    expect(screen.getByText('Mira K. blocked you')).toBeDefined();
    expect(screen.getByText('Ben is playing · you are next')).toBeDefined();
  });

  it('still says who plays and who comes next after your lay down in a race', () => {
    const client = createFakeGameClient('group-3');
    const view = client.view();
    const done = {
      race: true as const,
      step: 'done' as const,
      turn: 2 as const,
      you: { ...view.you, laidDown: true },
    };
    renderTable(withView(client, done));
    expect(screen.getByRole('status').textContent).toContain(
      'Ben is playing · you are next. You are done.',
    );

    cleanup();
    renderTable(withView(client, { ...done, deadline: 0 }));
    expect(screen.getByText('Ben has not played for a while · you are next')).toBeDefined();
  });

  it('lists everybody after a hand, by place', () => {
    renderTable(createFakeGameClient('group-6-hand-end'));

    const rows = within(screen.getByRole('dialog')).getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    expect(rows[0]!.textContent).toContain('1. You');
    expect(screen.getByText('Ben went out')).toBeDefined();
  });

  it('lists everybody on the result, with place, parts of the points and who is out', () => {
    render(<ResultView client={createFakeGameClient('group-3-win')} />);

    const players = screen.getByRole('region', { name: 'Players' });
    expect(within(players).getByText('1.')).toBeDefined();
    expect(within(players).getByText('15 + 5')).toBeDefined();
    expect(within(players).getByText('Ben · Out')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Rematch' })).toBeDefined();
  });

  it('leaves a game of two without the tiles', () => {
    renderTable(createFakeGameClient('standard-hand3'));

    expect(screen.queryByRole('list', { name: 'Opponents, in the order of play' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Groups on the table' })).toBeNull();
  });
});
