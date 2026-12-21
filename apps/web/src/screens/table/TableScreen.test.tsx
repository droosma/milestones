import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GameContext, createFakeGameClient } from '../../data/game';
import { Board } from './Board';
import { TableScreen } from './TableScreen';
import { TimerRing } from './TimerRing';

/** Renders a Board on top of the fake client of one scene. */
function renderBoard(scene: string): void {
  render(
    <GameContext.Provider value={createFakeGameClient(scene)}>
      <Board />
    </GameContext.Provider>,
  );
}

afterEach(cleanup);

describe('TableScreen', () => {
  it('renders the standard-hand3 table: mode, hand, opponent, piles, timer and trails', () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Standard · Hand 3' })).toBeDefined();
    expect(screen.getByText('You 20 pts · Mira 35 pts')).toBeDefined();

    // The opponent strip: initials, name, rating, milestone and card count.
    expect(screen.getByText('MK')).toBeDefined();
    expect(screen.getByText('Mira K.')).toBeDefined();
    expect(screen.getByText(/1512/)).toBeDefined();
    expect(screen.getByText(/Milestone 4/)).toBeDefined();
    expect(screen.getByRole('img', { name: 'Mira K. holds 8 cards' })).toBeDefined();

    // The draw pile shows its count, the discard pile its top card.
    expect(screen.getByText('61')).toBeDefined();
    expect(screen.getByRole('img', { name: 'coral 3' })).toBeDefined();

    // The timer ring of the scene: 18 of 60 seconds left.
    expect(screen.getByText('18s')).toBeDefined();
    expect(screen.getByText('Your turn')).toBeDefined();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('18');

    // The milestone trail of both players: one segment per milestone.
    expect(screen.getByRole('img', { name: "Mira K.'s milestones: 3 of 10 done" })).toBeDefined();
    expect(screen.getByRole('img', { name: 'Your milestones: 2 of 10 done' })).toBeDefined();
  });

  it('shows as many small cards in the opponent strip as their melds hold', () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);

    // Mira laid down a run of 7: seven small cards, one per card of the meld.
    const melds = screen.getByRole('group', { name: 'Laid-down melds' });
    expect(within(melds).getAllByRole('img')).toHaveLength(7);
  });

  it('fills the hand slot with the milestone panel, the meld area, the hand and the action bar', () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);

    expect(screen.getByText('Your milestone 3 of 10')).toBeDefined();
    expect(screen.getByText('Lay down your milestone to play cards here')).toBeDefined();
    expect(screen.getByRole('button', { name: 'amber 7' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Lay down' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeDefined();
  });
});

describe('TimerRing', () => {
  it('renders the seconds left and the progress of the turn', () => {
    render(<TimerRing secondsLeft={18} turnSeconds={60} label="Your turn" />);

    expect(screen.getByText('18s')).toBeDefined();
    const ring = screen.getByRole('progressbar');
    expect(ring.getAttribute('aria-valuenow')).toBe('18');
    expect(ring.getAttribute('aria-valuemax')).toBe('60');
    expect(screen.getByText('Your turn')).toBeDefined();
  });
});

describe('Board piles', () => {
  it('calls draw("pile") on the draw pile in the draw step', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('standard-hand3');
    const draw = vi.spyOn(client, 'draw');
    render(
      <GameContext.Provider value={client}>
        <Board />
      </GameContext.Provider>,
    );

    await user.click(screen.getByRole('button', { name: /draw pile/i }));
    expect(draw).toHaveBeenCalledWith('pile');
  });

  it('calls draw("discard") on the discard pile in the draw step', async () => {
    const user = userEvent.setup();
    const client = createFakeGameClient('standard-hand3');
    const draw = vi.spyOn(client, 'draw');
    render(
      <GameContext.Provider value={client}>
        <Board />
      </GameContext.Provider>,
    );

    await user.click(screen.getByRole('button', { name: /discard pile/i }));
    expect(draw).toHaveBeenCalledWith('discard');
  });

  it('disables both piles in the play step', () => {
    // The flip-wild scene is in the play step.
    renderBoard('flip-wild');

    const draw = screen.getByRole('button', { name: /draw pile/i }) as HTMLButtonElement;
    const discard = screen.getByRole('button', { name: /discard pile/i }) as HTMLButtonElement;
    expect(draw.disabled).toBe(true);
    expect(discard.disabled).toBe(true);
  });
});
