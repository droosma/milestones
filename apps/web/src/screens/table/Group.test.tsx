import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type GameClient,
  type GameResult,
  GameContext,
  createFakeGameClient,
  nextToPlay,
} from '../../data/game';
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
  vi.restoreAllMocks();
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

  it.each([
    [1, 'Mira K.', 1024],
    [2, 'Ben', 1024],
    [1, 'Mira K.', 390],
    [2, 'Ben', 390],
  ])('adds a card to the group of seat %i, %s, at %i px', async (owner, name, width) => {
    vi.stubGlobal('innerWidth', width);
    const user = userEvent.setup();
    const client = createFakeGameClient('group-4');
    const { hand } = client.view().you;
    client.layDown([{ cardIds: [hand[0]!.id, hand[1]!.id] }, { cardIds: [] }]);
    const [mira, ben, third] = client.view().opponents;
    const patched = withView(client, {
      you: { ...client.view().you, laidDown: true },
      // Both have the same first group, so the card fits either of them.
      opponents: [mira!, { ...ben!, melds: mira!.melds }, third!],
    });
    const hit = vi.spyOn(patched, 'hit');
    renderTable(patched);

    await user.click(screen.getAllByRole('button', { name: /^amber 2\b|^teal 2\b/ })[0]!);
    await user.click(screen.getByRole('button', { name: `Hit ${name}'s meld 1` }));

    expect(hit.mock.calls[0]!.slice(1, 3)).toEqual([owner, 0]);
  });

  it('marks the edges of a column with more groups above or below', () => {
    vi.stubGlobal('innerWidth', 1366);
    // jsdom has no layout: 300 px of groups in a column of 100 px.
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100);
    renderTable(createFakeGameClient('group-4'));
    const area = screen.getByRole('group', { name: "Mira K.'s laid-down melds" }).parentElement!;
    const edges = () => [
      area.hasAttribute('data-more-above'),
      area.hasAttribute('data-more-below'),
    ];
    const scrollTo = (top: number) => {
      Object.defineProperty(area, 'scrollTop', { configurable: true, value: top });
      fireEvent.scroll(area);
    };

    expect(edges()).toEqual([false, true]);
    scrollTo(100);
    expect(edges()).toEqual([true, true]);
    scrollTo(200);
    expect(edges()).toEqual([true, false]);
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

  it('ranks who completed the last milestone first after a tie, as the result does', () => {
    const client = createFakeGameClient('group-6-hand-end');
    const view = client.view();
    const summary = view.handSummary!;
    const [mira, ben, noor] = view.opponents;
    const score = (total: number, milestone: number, advanced: boolean) => ({
      ...summary.you,
      total,
      milestone,
      advanced,
    });
    // Standard has 10 milestones. You and Mira are tied and set back to the
    // last one; Ben completed it with more points, and Noor is still on it.
    renderTable(
      withView(client, {
        mode: 'standard',
        opponents: [mira!, { ...ben!, out: true }, { ...noor!, out: true }],
        handSummary: {
          ...summary,
          suddenDeath: true,
          you: score(40, 10, true),
          opponents: [score(40, 10, true), score(60, 11, true), score(5, 10, false)],
        },
      }),
    );

    const rows = within(screen.getByRole('dialog')).getAllByRole('listitem');
    expect(rows.map((row) => row.getAttribute('data-anchor'))).toEqual([
      'milestone-0',
      'milestone-1',
      'milestone-2',
      'milestone-3',
    ]);
    expect(rows[0]!.textContent).toContain('1. You');
    expect(rows[1]!.textContent).toContain('1. Mira');
  });

  it('lists everybody on the result, with place, total points and who is out', () => {
    render(<ResultView client={createFakeGameClient('group-3-win')} />);

    const players = screen.getByRole('region', { name: 'Players' });
    expect(within(players).getByText('1.')).toBeDefined();
    // With three and more, only the total: no points of each hand.
    expect(within(players).queryByText('15 + 5')).toBeNull();
    expect(within(players).getByText('30')).toBeDefined();
    expect(within(players).getByText('Ben · Out')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeDefined();
  });

  it('keeps each group in a box of its own', () => {
    renderTable(createFakeGameClient('group-6-full'));

    for (const name of ['Your', "Mira K.'s", "Lena's"]) {
      const groups = screen.getByRole('group', { name: `${name} laid-down melds` }).children;
      expect([...groups].map((group) => within(group as HTMLElement).getAllByRole('img').length))
        // The Bot mark is not in the groups.
        .toEqual([6, 6]);
    }
  });

  it('leaves a game of two without the tiles', () => {
    renderTable(createFakeGameClient('standard-hand3'));

    expect(screen.queryByRole('list', { name: 'Opponents, in the order of play' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Groups on the table' })).toBeNull();
  });
});

/** The table of a scene, which `set` changes as news of the game would. */
function renderChanging(scene: string) {
  const fake = createFakeGameClient(scene);
  let client: GameClient = fake;
  const table = () => (
    <GameContext.Provider value={client}>
      <TableBody />
    </GameContext.Provider>
  );
  const { rerender } = render(table());
  return (change: Partial<ReturnType<GameClient['view']>>): void => {
    client = withView(client, change);
    rerender(table());
  };
}

const otherSide = (name: string): HTMLElement | null =>
  screen.queryByRole('group', { name: `The other side of ${name}'s hand` });

const tileOf = (name: string): HTMLElement =>
  screen.getByRole('button', { name: new RegExp(`^${name.replace('.', '\\.')}, `) });

const pressed = (name: string): string | null => tileOf(name).getAttribute('aria-pressed');

describe.each([390, 1024])('the other side of a hand in a Flip group at %i px', (width) => {
  const wide = width === 1024;

  /** A wide window has it in the column of its player, a phone below the tiles. */
  const expectShown = (name: string): void => {
    const shown = screen.getAllByRole('group', { name: /^The other side of / });
    expect(shown).toEqual([otherSide(name)]);
    expect(tileOf(name).closest('li')!.contains(shown[0]!)).toBe(wide);
    expect(screen.queryByText(/^You can see the other side of /) === null).toBe(wide);
    expect(pressed(name)).toBe('true');
  };

  it('is that of the next player, and a tap on another tile shows theirs', async () => {
    vi.stubGlobal('innerWidth', width);
    const user = userEvent.setup();
    renderTable(createFakeGameClient('group-flip-6'));
    expectShown('Mira K.');
    expect(pressed('Ben')).toBe('false');

    await user.click(tileOf('Ben'));

    expectShown('Ben');
    expect(pressed('Mira K.')).toBe('false');
  });

  it('is that of the first one still playing once the picked one goes out', async () => {
    vi.stubGlobal('innerWidth', width);
    const user = userEvent.setup();
    const set = renderChanging('group-flip-6');
    const [mira, ben, ...rest] = createFakeGameClient('group-flip-6').view().opponents;
    await user.click(tileOf('Ben'));

    set({ opponents: [mira!, { ...ben!, out: true }, ...rest] });

    expectShown('Mira K.');
    // Who is out has no tile to tap.
    expect(screen.queryByRole('button', { name: /^Ben, / })).toBeNull();

    set({ opponents: [{ ...mira!, out: true }, { ...ben!, out: true }, ...rest] });
    expectShown('Noor');
  });
});

describe('what only a group shows', () => {
  const three = () => createFakeGameClient('group-3').view();

  it('tells you that you are out, and offers to leave in place of Resign', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('group-3');
    renderTable(withView(client, { step: 'done', you: { ...three().you, out: true } }));

    expect(screen.getByRole('status').textContent).toBe('You are out. You can watch how it ends.');
    await user.click(screen.getByRole('button', { name: 'Game menu' }));
    expect(screen.getByRole('button', { name: 'Home' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Resign' })).toBeNull();
  });

  it('tells you that you lose your next turn, and that the others may go on', () => {
    const client = createFakeGameClient('group-3');
    renderTable(withView(client, { deadline: 0, you: { ...three().you, blocked: true } }));

    expect(screen.getByText('You lose your next turn')).toBeDefined();
    expect(screen.getByRole('status').textContent).toContain(
      'the others may now go on without you',
    );
  });

  it.each([
    [
      'a bot is on turn',
      { opponents: three().opponents.map((o) => ({ ...o, bot: true as const })) },
    ],
    ['you are out', { you: { ...three().you, out: true as const } }],
  ])('offers no going on when %s', (_, change) => {
    const client = createFakeGameClient('group-3');
    renderTable(withView(client, { step: 'done', turn: 2, deadline: 0, ...change }));

    expect(screen.queryByRole('button', { name: /^Go on without/ })).toBeNull();
  });

  it('says in an Anytime game who can play now and that you are next', () => {
    const client = createFakeGameClient('group-3');
    renderTable(withView(client, { relaxed: true, step: 'done', turn: 2 }));

    expect(screen.getByRole('status').textContent).toContain('Ben can play now · you are next');
    expect(screen.getByRole('group', { name: "Ben's turn" })).toBeDefined();
  });

  it('drops the question about going on once the turn moves to another player', async () => {
    const user = userEvent.setup();
    const set = renderChanging('group-3');
    set({ step: 'done', turn: 2, deadline: 0 });
    await user.click(screen.getByRole('button', { name: 'Go on without Ben' }));

    set({ turn: 1 });

    expect(screen.queryByRole('button', { name: 'Keep waiting' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Go on without Mira' })).toBeDefined();
  });

  it('names everybody who lost the connection', () => {
    const client = createFakeGameClient('group-4');
    renderTable(
      withView(client, {
        connection: {
          you: 'connected',
          opponents: ['reconnecting', 'connected', 'reconnecting'],
        },
      }),
    );

    expect(screen.getByText('Mira K., Noor disconnected')).toBeDefined();
  });

  it.each([390, 1024])('shows the recap once, at %i px', (width) => {
    vi.stubGlobal('innerWidth', width);
    renderTable(withView(createFakeGameClient('group-3'), { recap: 'Ben drew a card.' }));

    const recap = screen.getByText('Ben drew a card.');
    const groups = screen.queryByRole('region', { name: 'Groups on the table' });
    expect(groups?.contains(recap) ?? false).toBe(width === 390);
  });

  it('heads the table with your points only', () => {
    renderTable(createFakeGameClient('group-3'));

    expect(screen.getByText('You 20 pts')).toBeDefined();
    expect(screen.queryByText(/· Mira \d+ pts/)).toBeNull();
  });

  it('asks who loses a turn also for a Block dropped on the pile, and Escape keeps it', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('group-3');
    const discard = vi.spyOn(client, 'discard');
    renderTable(client);

    await user.click(screen.getAllByRole('button', { name: 'block' })[0]!);
    await user.click(screen.getByRole('button', { name: /discard the selected card here/ }));
    expect(screen.getByRole('dialog', { name: 'Who loses a turn?' })).toBeDefined();
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(discard).not.toHaveBeenCalled();
  });

  it('takes the question of a Block away when your turn ends', async () => {
    const user = userEvent.setup();
    const set = renderChanging('group-3');
    await discardBlock(user);

    set({ step: 'done', turn: 1 });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks nothing for a Block that is your last card', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('group-3');
    const block = three().you.hand.find((card) => card.front.kind === 'block')!;
    const patched = withView(client, { you: { ...three().you, hand: [block] } });
    const discard = vi.spyOn(patched, 'discard').mockImplementation(() => undefined);
    renderTable(patched);

    await discardBlock(user);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(discard).toHaveBeenCalledWith(block.id);
  });

  it('says on the sheet that everybody laid down, who is tied and who starts', () => {
    const client = createFakeGameClient('group-3-hand-end');
    const summary = client.view().handSummary!;
    renderTable(
      withView(client, {
        handSummary: { ...summary, bothLaidDown: true, suddenDeath: true, starter: 2 },
      }),
    );

    expect(screen.getByText('Everybody laid down')).toBeDefined();
    expect(
      screen.getByText('Sudden death: those who are tied play the last milestone.'),
    ).toBeDefined();
    expect(screen.getByText('Ben starts the next hand.')).toBeDefined();
  });

  it.each<[string, Partial<GameResult>, string]>([
    [
      'who asks',
      { rematchAsked: { you: false, opponents: [false, true] } },
      'Ben asks for a rematch',
    ],
    [
      'who declined',
      { rematchRefused: { reason: 'declined', player: 2 } },
      'Ben does not want a rematch now',
    ],
  ])('names %s on the result', (_, change, text) => {
    const client = createFakeGameClient('group-3-win');
    const result = { ...client.result()!, ...change };
    render(<ResultView client={{ ...client, result: () => result }} />);

    expect(screen.getByText(text)).toBeDefined();
  });

  it('waits for nobody after you asked for a rematch', () => {
    const client = createFakeGameClient('group-3-win');
    const result = { ...client.result()!, rematchAsked: { you: true, opponents: [false, false] } };
    render(<ResultView client={{ ...client, result: () => result }} />);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Play again' }).disabled).toBe(
      false,
    );
    expect(screen.queryByText(/sees your request/)).toBeNull();
  });
});
