import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { type Card, type CardId, type Color, type MeldError } from '@milestones/engine';

import { GameContext, createFakeGameClient } from '../../data/game';
import { MELD_ERROR_TEXT, LayDownSheet, groupStatus } from './LayDownSheet';
import { TableScreen } from './TableScreen';

/** A hand-built number card, for the status tests that need cards a scene
 *  does not provide. */
function numberCard(id: CardId, value: number, color: Color): Card {
  return { id, front: { kind: 'number', value, color, flip: false }, back: null };
}

/** A hand-built wild card. */
function wildCard(id: CardId): Card {
  return { id, front: { kind: 'wild', color: null, flip: false }, back: null };
}

/** Renders the lay-down sheet over the fake client of one scene, on its own
 *  route. */
function renderSheet(scene: string): void {
  window.location.hash = `#/table?scene=${scene}&sheet=laydown`;
  render(
    <GameContext.Provider value={createFakeGameClient(scene)}>
      <LayDownSheet />
    </GameContext.Provider>,
  );
}

/** Renders the lay-down sheet over one client, on its own route. */
function renderSheetWith(client: ReturnType<typeof createFakeGameClient>): void {
  window.location.hash = '#/table?scene=standard-hand3&sheet=laydown';
  render(
    <GameContext.Provider value={client}>
      <LayDownSheet />
    </GameContext.Provider>,
  );
}

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('groupStatus', () => {
  it('says Ready for a set the cards complete', () => {
    const status = groupStatus(
      { kind: 'set', size: 4 },
      [
        numberCard(1, 7, 'amber'),
        numberCard(2, 7, 'violet'),
        wildCard(3),
        numberCard(4, 7, 'teal'),
      ],
      'color',
    );
    expect(status.ok).toBe(true);
    expect(status.text).toBe('Ready · 7s');
  });

  it('names the cards a short set still needs', () => {
    const status = groupStatus(
      { kind: 'set', size: 4 },
      [numberCard(1, 7, 'amber'), numberCard(2, 7, 'violet'), wildCard(3)],
      'color',
    );
    expect(status.ok).toBe(false);
    expect(status.text).toBe('Needs 1 more card');
  });

  it('names the gap of a run whose values do not fit', () => {
    const status = groupStatus(
      { kind: 'run', size: 4 },
      [
        numberCard(1, 3, 'amber'),
        numberCard(2, 4, 'teal'),
        numberCard(3, 6, 'coral'),
        numberCard(4, 7, 'violet'),
      ],
      'color',
    );
    expect(status.ok).toBe(false);
    // The run 3, 4, _, 6, 7 misses the 5.
    expect(status.text).toContain('5');
  });

  it('names the value a short run misses', () => {
    const status = groupStatus(
      { kind: 'run', size: 4 },
      [numberCard(1, 9, 'teal'), numberCard(2, 10, 'coral'), numberCard(3, 12, 'violet')],
      'color',
    );
    expect(status.ok).toBe(false);
    expect(status.text).toBe('Needs an 11 or a Wild');
  });

  it('says Ready for a run the cards complete', () => {
    const status = groupStatus(
      { kind: 'run', size: 4 },
      [
        numberCard(1, 3, 'amber'),
        numberCard(2, 4, 'teal'),
        numberCard(3, 5, 'coral'),
        numberCard(4, 6, 'violet'),
      ],
      'color',
    );
    expect(status.ok).toBe(true);
    expect(status.text).toBe('Ready · 3 to 6');
  });

  it('names the cards an empty run still needs', () => {
    const status = groupStatus({ kind: 'run', size: 4 }, [], 'color');
    expect(status.ok).toBe(false);
    expect(status.text).toBe('Needs 4 more cards');
  });

  it('maps every MeldError member to a text', () => {
    const members: MeldError[] = [
      'too-few-cards',
      'contains-block',
      'no-number-card',
      'mixed-values',
      'mixed-colors',
      'wrong-parity',
      'duplicate-value',
      'not-consecutive',
      'out-of-range',
      'not-pairs',
    ];
    for (const member of members) {
      expect(MELD_ERROR_TEXT[member]).toBeTruthy();
    }
  });
});

describe('LayDownSheet', () => {
  it('shows the milestone, one row per group, the hand hint and the buttons', () => {
    renderSheet('standard-hand3');

    expect(screen.getByText('Lay down milestone 3')).toBeDefined();
    expect(
      screen.getByRole('heading', { level: 1, name: '1 set of 4 + 1 run of 4' }),
    ).toBeDefined();

    // The arrangement of the scene fills the groups: the set of 4 holds the
    // two 7s and the wild, the run of 4 holds the 9, 10 and 12.
    const setGroup = screen.getByRole('group', { name: 'Set of 4' });
    expect(within(setGroup).getByText('Needs 1 more card')).toBeDefined();
    expect(within(setGroup).getByRole('button', { name: 'amber 7' })).toBeDefined();
    expect(within(setGroup).getByRole('button', { name: 'violet 7' })).toBeDefined();
    expect(within(setGroup).getByRole('button', { name: 'wild' })).toBeDefined();

    const runGroup = screen.getByRole('group', { name: 'Run of 4' });
    expect(within(runGroup).getByText('Needs an 11 or a Wild')).toBeDefined();
    expect(within(runGroup).getByRole('button', { name: 'teal 9' })).toBeDefined();
    expect(within(runGroup).getByRole('button', { name: 'coral 10' })).toBeDefined();
    expect(within(runGroup).getByRole('button', { name: 'violet 12' })).toBeDefined();

    // The hand holds what the arrangement left: the 11, the 3, the 5, the
    // block and the 2.
    const hand = screen.getByRole('group', { name: 'Your hand' });
    expect(within(hand).getByRole('button', { name: 'amber 11' })).toBeDefined();
    expect(within(hand).getByRole('button', { name: 'coral 3' })).toBeDefined();
    expect(within(hand).getByRole('button', { name: 'teal 5' })).toBeDefined();
    expect(within(hand).getByRole('button', { name: 'block' })).toBeDefined();
    expect(within(hand).getByRole('button', { name: 'amber 2' })).toBeDefined();

    expect(screen.getByText('Tap a card to add it to the highlighted group')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Auto-arrange' })).toBeDefined();
    expect((screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    // The first render of the sheet; a loaded machine needs more than the default 5 s.
  }, 20_000);

  it('adds a tapped hand card to the highlighted group', async () => {
    const user = userEvent.setup();
    renderSheet('standard-hand3');

    // Highlight the run of 4, then add the amber 11: the run is ready.
    await user.click(screen.getByRole('button', { name: /^Run of 4/ }));
    await user.click(screen.getByRole('button', { name: 'amber 11' }));

    const runGroup = screen.getByRole('group', { name: 'Run of 4' });
    expect(within(runGroup).getByRole('button', { name: 'amber 11' })).toBeDefined();
    expect(within(runGroup).getByText('Ready · 9 to 12')).toBeDefined();
    // The 11 left the hand; the set still misses a card, so Lay down stays off.
    expect(
      within(screen.getByRole('group', { name: 'Your hand' })).queryByRole('button', {
        name: 'amber 11',
      }),
    ).toBeNull();
    expect((screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('returns a tapped group card to the hand', async () => {
    const user = userEvent.setup();
    renderSheet('standard-hand3');

    await user.click(
      within(screen.getByRole('group', { name: 'Run of 4' })).getByRole('button', {
        name: 'teal 9',
      }),
    );

    expect(
      within(screen.getByRole('group', { name: 'Your hand' })).getByRole('button', {
        name: 'teal 9',
      }),
    ).toBeDefined();
    expect(
      within(screen.getByRole('group', { name: 'Run of 4' })).queryByRole('button', {
        name: 'teal 9',
      }),
    ).toBeNull();
  });

  it('closes back to the table without changing the hand', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('standard-hand3');
    window.location.hash = '#/table?scene=standard-hand3&sheet=laydown';
    render(
      <GameContext.Provider value={client}>
        <LayDownSheet />
      </GameContext.Provider>,
    );

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(window.location.hash).toBe('#/table?scene=standard-hand3');
    // The sheet only ever assembles locally: the hand is untouched.
    expect(client.view().you.hand).toHaveLength(11);
    expect(client.view().you.laidDown).toBe(false);
    expect(client.view().you.melds).toHaveLength(0);
  });

  it('moves focus into the sheet when it opens', () => {
    renderSheet('standard-hand3');
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
  });

  it('closes the sheet on Escape', async () => {
    const user = userEvent.setup();
    renderSheet('standard-hand3');

    await user.keyboard('{Escape}');

    expect(window.location.hash).toBe('#/table?scene=standard-hand3');
  });

  it('keeps the focus inside the sheet', async () => {
    const user = userEvent.setup();
    renderSheet('standard-hand3');

    // The Lay down button is disabled while the set is not ready, so the
    // Auto-arrange button is the last control of the sheet.
    // Tab from the last control wraps to the first one.
    screen.getByRole('button', { name: 'Auto-arrange' }).focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));

    // Shift+Tab from the first control wraps to the last one.
    screen.getByRole('button', { name: 'Close' }).focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Auto-arrange' }));
  });

  it('refills the groups from the arrangement on Auto-arrange', async () => {
    const user = userEvent.setup();
    renderSheet('standard-hand3');

    // Take the teal 9 out of the run, then auto-arrange it back in.
    await user.click(
      within(screen.getByRole('group', { name: 'Run of 4' })).getByRole('button', {
        name: 'teal 9',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Auto-arrange' }));

    const runGroup = screen.getByRole('group', { name: 'Run of 4' });
    expect(within(runGroup).getByRole('button', { name: 'teal 9' })).toBeDefined();
    expect(within(runGroup).getByText('Needs an 11 or a Wild')).toBeDefined();
  });

  it('lays the milestone down when every group is ok', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('standard-hand3');
    // The play step, with the scripted teal 7 that completes the set of 4.
    client.draw('pile');
    renderSheetWith(client);

    // The arrangement now fills the set of 4; the run still misses the 11.
    expect(
      within(screen.getByRole('group', { name: 'Set of 4' })).getByText('Ready · 7s'),
    ).toBeDefined();
    expect(
      within(screen.getByRole('group', { name: 'Run of 4' })).getByText('Needs an 11 or a Wild'),
    ).toBeDefined();
    expect((screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    await user.click(screen.getByRole('button', { name: /^Run of 4/ }));
    await user.click(screen.getByRole('button', { name: 'amber 11' }));
    expect((screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement).disabled).toBe(
      false,
    );

    await user.click(screen.getByRole('button', { name: 'Lay down' }));

    // The view shows the milestone laid down and the two melds on the table.
    expect(client.view().you.laidDown).toBe(true);
    expect(client.view().you.melds).toHaveLength(2);
    expect(client.view().you.melds[0]?.kind).toBe('set');
    expect(client.view().you.melds[0]?.cards).toHaveLength(4);
    expect(client.view().you.melds[1]?.kind).toBe('run');
    expect(client.view().you.melds[1]?.cards).toHaveLength(4);
    // And the sheet navigated back to the table.
    expect(window.location.hash).toBe('#/table?scene=standard-hand3');
  });

  const top = (): string | null => screen.getAllByRole('status')[0]!.textContent;
  const notice = (): string | null => screen.getAllByRole('status')[1]!.textContent;
  const layDownButton = (): HTMLButtonElement =>
    screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement;
  const pressed = (name: RegExp): string | null =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed');

  /** A client whose hand completes the milestone, with that arrangement. */
  function completeClient(): ReturnType<typeof createFakeGameClient> {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile'); // the teal 7 completes the set of 4
    const arrangement = client.arrangement()!;
    const eleven = client
      .view()
      .you.hand.find((card) => card.front.kind === 'number' && card.front.value === 11)!;
    arrangement[1]!.push(eleven.id);
    return { ...client, arrangement: () => arrangement };
  }

  it('says that a filled sheet is complete and marks Lay down', () => {
    renderSheetWith(completeClient());
    expect(top()).toBe('Your milestone is complete. Press Lay down.');
    expect(layDownButton().disabled).toBe(false);
    expect(layDownButton().className).toContain('layDownReady');
  });

  it('says what an incomplete hand misses', () => {
    renderSheet('standard-hand3');
    expect(top()).toMatch(
      /^Not complete yet: you still need cards for 1 (set|run) of 4\. Close this sheet to go back to the table\.$/,
    );
    expect(layDownButton().className).not.toContain('layDownReady');
  });

  it('counts two open groups of one shape together', () => {
    const client = createFakeGameClient('standard-hand3');
    const view = client.view();
    const group = { requirement: { kind: 'set', size: 3 } as const, have: 1 };
    const patched = {
      ...view,
      you: { ...view.you, progress: { ...view.you.progress, away: 4, groups: [group, group] } },
    };
    renderSheetWith({ ...client, view: () => patched });
    expect(top()).toContain('you still need cards for 2 sets of 3.');
  });

  it('moves the highlight on when a tap completes a group', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    renderSheetWith({ ...client, arrangement: () => null });
    expect(top()).toBe(
      'Your cards can complete this milestone. Fill every group, then press Lay down.',
    );

    for (const name of ['amber 7', 'violet 7', 'wild']) {
      await user.click(screen.getByRole('button', { name }));
    }
    expect(pressed(/^Set of 4/)).toBe('true');
    await user.click(screen.getByRole('button', { name: 'teal 7' }));
    expect(pressed(/^Run of 4/)).toBe('true');
    expect(pressed(/^Set of 4/)).toBe('false');
  });

  it('moves the highlight on when Auto-arrange completes a group', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    // The arrangement fills the set and leaves the run one card short.
    renderSheetWith(client);
    await user.click(screen.getByRole('button', { name: /^Set of 4/ }));
    await user.click(
      within(screen.getByRole('group', { name: 'Set of 4' })).getByRole('button', {
        name: 'teal 7',
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Auto-arrange' }));

    expect(pressed(/^Run of 4/)).toBe('true');
    expect(pressed(/^Set of 4/)).toBe('false');
  });

  it('counts two open color groups of one size together', () => {
    const client = createFakeGameClient('standard-hand3');
    const view = client.view();
    const group = { requirement: { kind: 'color', size: 4 } as const, have: 1 };
    const patched = {
      ...view,
      you: { ...view.you, progress: { ...view.you.progress, away: 6, groups: [group, group] } },
    };
    renderSheetWith({ ...client, view: () => patched });
    expect(top()).toContain('you still need cards for 2 groups of 4 cards of one color.');
  });

  it('keeps a complete group highlighted for an extra card', async () => {
    const user = userEvent.setup();
    renderSheetWith(completeClient());
    await user.click(screen.getByRole('button', { name: /^Set of 4/ }));
    // A card that the set cannot take still goes where the player put it.
    await user.click(screen.getByRole('button', { name: 'coral 3' }));
    expect(
      within(screen.getByRole('group', { name: 'Set of 4' })).getByRole('button', {
        name: 'coral 3',
      }),
    ).toBeDefined();
    expect(pressed(/^Set of 4/)).toBe('true');
  });

  it('highlights the group a card leaves when the highlighted group is complete', async () => {
    const user = userEvent.setup();
    renderSheetWith(completeClient());
    expect(pressed(/^Set of 4/)).toBe('true');
    const run = (): HTMLElement => screen.getByRole('group', { name: 'Run of 4' });

    await user.click(within(run()).getByRole('button', { name: 'teal 9' }));
    expect(pressed(/^Run of 4/)).toBe('true');
    expect(pressed(/^Set of 4/)).toBe('false');

    await user.click(screen.getByRole('button', { name: 'teal 9' }));
    expect(within(run()).getByRole('button', { name: 'teal 9' })).toBeDefined();
  });

  it('keeps an incomplete group highlighted when a card leaves another group', async () => {
    const user = userEvent.setup();
    renderSheetWith(completeClient());
    const set = screen.getByRole('group', { name: 'Set of 4' });
    const run = screen.getByRole('group', { name: 'Run of 4' });

    await user.click(within(run).getByRole('button', { name: 'teal 9' }));
    await user.click(within(set).getByRole('button', { name: 'teal 7' }));

    expect(pressed(/^Run of 4/)).toBe('true');
    expect(pressed(/^Set of 4/)).toBe('false');
  });

  it('keeps a complete group picked by hand when a card leaves an incomplete group', async () => {
    const user = userEvent.setup();
    renderSheetWith(completeClient());
    const run = screen.getByRole('group', { name: 'Run of 4' });

    await user.click(within(run).getByRole('button', { name: 'teal 9' }));
    await user.click(screen.getByRole('button', { name: /^Set of 4/ }));
    await user.click(within(run).getByRole('button', { name: 'coral 10' }));

    expect(pressed(/^Set of 4/)).toBe('true');
    expect(pressed(/^Run of 4/)).toBe('false');
  });

  it.each([
    ['no arrangement', null],
    ['an arrangement that drops a placed card', []],
  ])('keeps the placed cards when Auto-arrange finds %s', async (_, found) => {
    const user = userEvent.setup();
    const client = createFakeGameClient('standard-hand3');
    let arrangement: CardId[][] | null = client.arrangement();
    renderSheetWith({ ...client, arrangement: () => arrangement });
    arrangement = found;

    await user.click(screen.getByRole('button', { name: 'Auto-arrange' }));

    const runGroup = screen.getByRole('group', { name: 'Run of 4' });
    expect(within(runGroup).getByRole('button', { name: 'teal 9' })).toBeDefined();
    expect(notice()).toContain('Auto-arrange found no way');
    // It stands with the buttons, outside the part that holds the hand and scrolls.
    const footer = screen.getAllByRole('status')[1]!.parentElement!;
    expect(within(footer).getByRole('button', { name: 'Auto-arrange' })).toBeDefined();
    expect(within(footer).queryByRole('group', { name: 'Your hand' })).toBeNull();

    await user.click(within(runGroup).getByRole('button', { name: 'teal 9' }));
    expect(notice()).toBe('');
  });

  it('opens over the table when the route carries sheet=laydown', () => {
    window.location.hash = '#/table?scene=standard-hand3&sheet=laydown';
    render(<TableScreen scene="standard-hand3" sheet="laydown" />);

    expect(
      screen.getByRole('heading', { level: 1, name: '1 set of 4 + 1 run of 4' }),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Auto-arrange' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Close' })).toBeDefined();
  });
});
