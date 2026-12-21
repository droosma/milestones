import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type CardId, faceOf, getProfile } from '@milestones/engine';

import { createFakeGameClient } from '../../data/game';
import { Hand } from './Hand';
import { MilestonePanel, milestoneProgress } from './MilestonePanel';
import { TableScreen } from './TableScreen';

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
    expect(buttons[0]?.style.marginTop).toBe('-14px');
    expect(
      buttons.find((button) => button.getAttribute('aria-label') === 'teal 9')?.style.marginTop,
    ).toBe('-14px');
    expect(
      buttons.find((button) => button.getAttribute('aria-label') === 'amber 7')?.style.marginTop,
    ).toBe('-14px');
    expect(
      buttons.find((button) => button.getAttribute('aria-label') === 'violet 12')?.style.marginTop,
    ).toBe('0px');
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
  it('shows the milestone, the cards away and the have/need of each group', () => {
    const progress = milestoneProgress(
      sceneHand(),
      'color',
      getProfile('standard').milestones[2],
      3,
      10,
    );
    expect(progress.groups).toEqual([
      { label: 'Set of 4', have: 3, need: 4 },
      { label: 'Run of 4', have: 4, need: 4 },
    ]);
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
    const progress = milestoneProgress(
      sceneHand(),
      'color',
      getProfile('standard').milestones[2],
      3,
      10,
    );
    render(<MilestonePanel progress={progress} laidDown />);
    expect(screen.getByText('Laid down')).toBeDefined();
    expect(screen.queryByText('1 card away')).toBeNull();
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
    expect(screen.getByRole('button', { name: 'teal 7' }).style.marginTop).toBe('-14px');

    // Selecting a card lifts it and names it on the Discard button.
    await user.click(screen.getByRole('button', { name: 'teal 9' }));
    expect(screen.getByRole('button', { name: 'teal 9' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Discard teal 9' }));

    // The card is on the discard pile and the turn is done: both buttons off.
    expect(screen.getByRole('button', { name: /discard pile/i }).getAttribute('aria-label')).toBe(
      'Discard pile, top card teal 9',
    );
    expect(screen.queryByRole('button', { name: 'teal 9' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Discard' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('moves the selection to a second card', async () => {
    const user = userEvent.setup();
    renderTable();

    await user.click(screen.getByRole('button', { name: /draw pile/i }));
    await user.click(screen.getByRole('button', { name: 'amber 7' }));
    expect(screen.getByRole('button', { name: 'amber 7' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'teal 9' }));
    expect(screen.getByRole('button', { name: 'amber 7' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: 'teal 9' }).getAttribute('aria-pressed')).toBe(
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
