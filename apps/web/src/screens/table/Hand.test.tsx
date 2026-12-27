import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type CardId, faceOf } from '@milestones/engine';

import { type GameClient, GameContext, createFakeGameClient } from '../../data/game';
import { Hand } from './Hand';
import { MilestonePanel } from './MilestonePanel';
import { TableBody, TableScreen } from './TableScreen';

/** The hand of the standard-hand3 scene, before the draw. */
function sceneHand() {
  return createFakeGameClient('standard-hand3').view().you.hand;
}

/** The id of the card of the scene hand with one face. */
function idOf(value: number, color: string): CardId {
  const card = sceneHand().find((candidate) => {
    const face = faceOf(candidate, 'color');
    return face.kind === 'number' && face.value === value && face.color === color;
  });
  if (card === undefined) {
    throw new Error('test: the scene hand has no such card');
  }
  return card.id;
}

/** Renders the table of the standard-hand3 scene on its own route. */
function renderTable(): void {
  window.location.hash = '#/table?scene=standard-hand3';
  render(<TableScreen scene="standard-hand3" sheet={null} />);
}

/** The table of the standard-hand3 scene, with the teal 7 drawn, on views that
 *  the test sets. */
function renderTurns(): {
  drawn: ReturnType<GameClient['view']>;
  show: (view: ReturnType<GameClient['view']>) => void;
} {
  const fake = createFakeGameClient('standard-hand3');
  fake.draw('pile');
  const drawn = fake.view();
  let view = drawn;
  let notify = (): void => {};
  const client: GameClient = {
    ...fake,
    view: () => view,
    subscribe: (listener) => {
      notify = listener;
      return () => {};
    },
  };
  render(
    <GameContext.Provider value={client}>
      <TableBody />
    </GameContext.Provider>,
  );
  return {
    drawn,
    show: (next) => {
      act(() => {
        view = next;
        notify();
      });
    },
  };
}

/** The names of the hand cards that stand up. */
function standing(): (string | null)[] {
  const hand = screen.getByRole('group', { name: 'Your hand' });
  return within(hand)
    .getAllByRole('button')
    .filter((card) => card.style.transform !== '')
    .map((card) => card.getAttribute('aria-label')?.replace(', can be used', '') ?? null);
}

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('Hand', () => {
  it('renders one button per card and selects on tap', async () => {
    const onSelect = vi.fn();
    render(
      <Hand
        cards={sceneHand()}
        side="color"
        selectedId={null}
        raisedId={null}
        onSelect={onSelect}
      />,
    );

    expect(screen.getAllByRole('button')).toHaveLength(11);
    expect(screen.getByRole('button', { name: 'amber 7' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'block' })).toBeDefined();

    const user = userEvent.setup();
    const teal9 = idOf(9, 'teal');
    const button = screen.getByRole('button', { name: 'teal 9' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await user.click(button);
    expect(onSelect).toHaveBeenCalledWith(teal9);
  });

  it('raises the drawn card and lifts the selected card', () => {
    const hand = sceneHand();
    render(
      <Hand
        cards={hand}
        side="color"
        selectedId={idOf(9, 'teal')}
        raisedId={hand[0]!.id}
        onSelect={() => {}}
      />,
    );

    const buttons = screen.getAllByRole('button');
    // The raised card and the selected card lift; the rest stay put.
    expect(buttons[0]?.style.transform).toBe('translateY(-14px)');
    expect(
      buttons.find((button) => button.getAttribute('aria-label') === 'teal 9')?.style.transform,
    ).toBe('translateY(-14px)');
    expect(
      buttons.find((button) => button.getAttribute('aria-label') === 'amber 7')?.style.transform,
    ).toBe('translateY(-14px)');
    expect(
      buttons.find((button) => button.getAttribute('aria-label') === 'violet 12')?.style.transform,
    ).toBe('');
    expect(
      buttons
        .find((button) => button.getAttribute('aria-label') === 'teal 9')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      buttons
        .find((button) => button.getAttribute('aria-label') === 'teal 5')
        ?.getAttribute('aria-pressed'),
    ).toBe('false');
  });
});

describe('MilestonePanel', () => {
  it('draws the progress the client reports', () => {
    const progress = createFakeGameClient('standard-hand3').view().you.progress;
    expect(progress.milestone).toBe(3);
    expect(progress.total).toBe(10);
    expect(progress.label).toBe('1 set of 4 + 1 run of 4');
    expect(progress.groups.map((group) => group.have)).toEqual([3, 4]);
    expect(progress.away).toBe(1);

    render(<MilestonePanel progress={progress} laidDown={false} />);
    expect(screen.getByText('Your milestone 3 of 10')).toBeDefined();
    expect(screen.getByText('1 card away')).toBeDefined();
    expect(screen.getByText('1 set of 4 + 1 run of 4')).toBeDefined();
    expect(screen.getByText('Set of 4')).toBeDefined();
    expect(screen.getByText('3/4')).toBeDefined();
    expect(screen.getByText('Run of 4')).toBeDefined();
    expect(screen.getByText('4/4')).toBeDefined();
  });

  it('shows that the milestone is laid down', () => {
    const progress = createFakeGameClient('standard-hand3').view().you.progress;
    render(<MilestonePanel progress={progress} laidDown />);
    expect(screen.getByText('Laid down')).toBeDefined();
    expect(screen.queryByText('1 card away')).toBeNull();
    // The group progress counts the remaining hand, so no chip is drawn.
    expect(screen.queryByText('Set of 4')).toBeNull();
    expect(screen.queryByText('3/4')).toBeNull();
    expect(screen.getByRole('img', { name: /Your milestones/ })).toBeDefined();
  });

  it('shows the milestone as ready when nothing is away', () => {
    // The scripted draw of the scene is a teal 7, which completes the set.
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    const progress = client.view().you.progress;
    expect(progress.away).toBe(0);

    render(<MilestonePanel progress={progress} laidDown={false} />);
    expect(screen.getByText('Ready to lay down')).toBeDefined();
    // Both groups are complete: the set of 4 and the run of 4.
    expect(screen.getAllByText('4/4')).toHaveLength(2);
  });

  it('hides the group chips and the trail when the panel hides progress', () => {
    // docs/design/Flip.dc.html draws the Flip milestone panel without the
    // chips and the trail the other modes show.
    const progress = createFakeGameClient('standard-hand3').view().you.progress;
    render(<MilestonePanel progress={progress} laidDown={false} showProgress={false} />);
    expect(screen.getByText('1 card away')).toBeDefined();
    expect(screen.queryByText('Set of 4')).toBeNull();
    expect(screen.queryByRole('img', { name: /Your milestones/ })).toBeNull();
  });

  it('words the requirements of another profile', () => {
    // The Flip scene is on a color run and a set, which the panel words its
    // own way.
    const progress = createFakeGameClient('flip-wild').view().you.progress;
    expect(progress.label).toBe('1 color run of 2 + 1 set of 3');
    render(<MilestonePanel progress={progress} laidDown={false} />);
    expect(screen.getByText('Color run of 2')).toBeDefined();
    expect(screen.getByText('Set of 3')).toBeDefined();
  });
});

describe('TableScreen hand slot', () => {
  it('disables both action buttons before the draw', () => {
    renderTable();
    expect((screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Discard' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('draws, selects a card and discards it by clicks', async () => {
    const user = userEvent.setup();
    renderTable();

    // The draw raises the new card in the hand.
    await user.click(screen.getByRole('button', { name: /draw pile/i }));
    expect(screen.getByRole('button', { name: /^teal 7\b/ }).style.transform).toBe(
      'translateY(-14px)',
    );

    // Selecting a card lifts it and names it on the Discard button.
    await user.click(screen.getByRole('button', { name: /^teal 9\b/ }));
    expect(screen.getByRole('button', { name: /^teal 9\b/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Discard teal 9' }));

    // The card is on the discard pile and the turn is done: both buttons off.
    expect(screen.getByRole('button', { name: /discard pile/i }).getAttribute('aria-label')).toBe(
      'Discard pile, top card teal 9',
    );
    expect(screen.queryByRole('button', { name: /^teal 9\b/ })).toBeNull();
    expect((screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Discard' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('leaves only the selected card standing after a draw', async () => {
    const user = userEvent.setup();
    renderTurns();
    expect(standing()).toEqual(['teal 7']);

    await user.click(screen.getByRole('button', { name: /^teal 9\b/ }));
    expect(standing()).toEqual(['teal 9']);
  });

  it('raises the drawn card when it is selected', async () => {
    const user = userEvent.setup();
    renderTurns();

    await user.click(screen.getByRole('button', { name: /^teal 9\b/ }));
    await user.click(screen.getByRole('button', { name: /^teal 7\b/ }));
    expect(standing()).toEqual(['teal 7']);
  });

  it('keeps the drawn card down when the selection goes away in the same turn', async () => {
    const user = userEvent.setup();
    const { drawn, show } = renderTurns();
    await user.click(screen.getByRole('button', { name: /^amber 7\b/ }));
    const gone = drawn.you.hand.filter((card) => card.id !== idOf(7, 'amber'));

    show({ ...drawn, you: { ...drawn.you, hand: gone } });
    expect(standing()).toEqual([]);

    // The drawn card leaves the hand and comes back, as with a take back.
    show({ ...drawn, you: { ...drawn.you, hand: gone }, drawnCardId: null });
    show({ ...drawn, you: { ...drawn.you, hand: gone } });
    expect(standing()).toEqual([]);
  });

  it('raises the card of the next draw again', async () => {
    const user = userEvent.setup();
    const { drawn, show } = renderTurns();
    await user.click(screen.getByRole('button', { name: /^teal 9\b/ }));
    const hand = drawn.you.hand.filter((card) => card.id !== idOf(9, 'teal'));
    const next = { ...drawn, you: { ...drawn.you, hand } };

    show({ ...next, step: 'done', drawnCardId: null });
    show({ ...next, step: 'draw', drawnCardId: null });
    show(next);
    expect(standing()).toEqual(['teal 7']);
  });

  it('moves the selection to a second card', async () => {
    const user = userEvent.setup();
    renderTable();

    await user.click(screen.getByRole('button', { name: /draw pile/i }));
    await user.click(screen.getByRole('button', { name: /^amber 7\b/ }));
    expect(screen.getByRole('button', { name: /^amber 7\b/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    await user.click(screen.getByRole('button', { name: /^teal 9\b/ }));
    expect(screen.getByRole('button', { name: /^amber 7\b/ }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: /^teal 9\b/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('opens the lay-down sheet from Lay down', async () => {
    const user = userEvent.setup();
    renderTable();

    // Lay down needs the play step: draw first.
    await user.click(screen.getByRole('button', { name: /draw pile/i }));
    await user.click(screen.getByRole('button', { name: 'Lay down' }));
    expect(window.location.hash).toBe('#/table?scene=standard-hand3&sheet=laydown');
  });

  it('shows the milestone panel with the cards away', () => {
    renderTable();
    expect(screen.getByText('Your milestone 3 of 10')).toBeDefined();
    expect(screen.getByText('1 card away')).toBeDefined();
    expect(screen.getByText('3/4')).toBeDefined();
    expect(screen.getByText('Lay down your milestone to play cards here')).toBeDefined();
  });
});
