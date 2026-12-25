import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GameContext, createFakeGameClient } from '../../data/game';
import { ActionBar } from './ActionBar';
import { Board } from './Board';
import { TableScreen } from './TableScreen';
import { TimerRing } from './TimerRing';
import { warmUpTable } from './test-warm-up';

warmUpTable();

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
    // The avatar wears the avatar colour of the view, as the scene serves it.
    expect(screen.getByText('MK').style.backgroundColor).toBe('rgb(58, 46, 92)');
    expect(screen.getByText('Mira K.')).toBeDefined();
    expect(screen.getByText(/1512/)).toBeDefined();
    expect(screen.getByText(/Milestone 4/)).toBeDefined();
    expect(screen.getByRole('img', { name: 'Mira K. holds 8 cards' })).toBeDefined();

    // The draw pile shows its count, the discard pile its top card.
    expect(screen.getByText('61')).toBeDefined();
    expect(screen.getByRole('img', { name: 'coral 3' })).toBeDefined();

    // The timer ring of the scene: 18 of the 30-second Standard turn left, as
    // docs/design/Main.dc.html draws it.
    expect(screen.getByText('18s')).toBeDefined();
    expect(screen.getByText('Your turn')).toBeDefined();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('18');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('60');

    // The milestone trail of both players: one segment per milestone.
    expect(screen.getByRole('img', { name: "Mira K.'s milestones: 3 of 10 done" })).toBeDefined();
    expect(screen.getByRole('img', { name: 'Your milestones: 2 of 10 done' })).toBeDefined();
  });

  it('shows the result of the current game in place of the table after a resign', async () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);

    await userEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    await userEvent.click(screen.getByRole('button', { name: 'Resign' }));
    await userEvent.click(screen.getByRole('button', { name: 'Resign' }));

    expect(screen.getByRole('heading', { level: 1, name: 'Mira K. wins' })).toBeDefined();
    // The points of the game on the table, not of a fresh scene.
    const players = screen.getByRole('region', { name: 'Players' });
    expect(within(players).getByText('20')).toBeDefined();
    expect(within(players).getByText('35')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Home' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Game menu' })).toBeNull();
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

  it.each([
    [1, '1s', '1 second'],
    [59, '59s', '59 seconds'],
    [60, '60s', '60 seconds'],
    [61, '1m', '1 minute'],
    [3599, '59m', '59 minutes'],
    [3600, '1h', '1 hour'],
    [86399, '23h', '23 hours'],
    [86400, '24h', '24 hours'],
  ])('shows %i seconds left as %s', (secondsLeft, short, long) => {
    render(<TimerRing secondsLeft={secondsLeft} turnSeconds={86400} label="Your turn" />);

    expect(screen.getByText(short)).toBeDefined();
    const ring = screen.getByRole('progressbar', {
      name: `Turn timer: ${long} of 24 hours left`,
    });
    expect(ring.getAttribute('aria-valuetext')).toBe(`${long} left`);
    expect(ring.getAttribute('aria-valuenow')).toBe(String(secondsLeft));
  });
});

describe('Flip table', () => {
  it('shows the WILD SIDE banner on the wild side and not on the standard table', () => {
    const wild = render(<TableScreen scene="flip-wild" sheet={null} />);
    expect(screen.getByText('WILD SIDE')).toBeDefined();
    wild.unmount();

    render(<TableScreen scene="standard-hand3" sheet={null} />);
    expect(screen.queryByText('WILD SIDE')).toBeNull();
  });

  it("shows the opponent's other side as a row of small cards with their faces", () => {
    render(<TableScreen scene="flip-wild" sheet={null} />);

    expect(screen.getByText("You can see the other side of Mira's hand")).toBeDefined();
    const row = screen.getByRole('group', { name: "The other side of Mira K.'s hand" });
    // One small card per card of the opponent's hand, named by their faces.
    expect(within(row).getAllByRole('img')).toHaveLength(8);
    expect(within(row).getByRole('img', { name: 'amber 3' })).toBeDefined();
    expect(within(row).getByRole('img', { name: 'teal 8' })).toBeDefined();
    expect(within(row).getByRole('img', { name: 'violet star' })).toBeDefined();
    expect(within(row).getByRole('img', { name: 'coral 12, flip card' })).toBeDefined();
  });

  it('shows the wild-side hand, the draw pile note and the last event', () => {
    render(<TableScreen scene="flip-wild" sheet={null} />);

    // The hand holds the wild-side faces, named like "wild 9".
    expect(screen.getAllByRole('button', { name: /^wild 9\b/ })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'wild 4' })).toBeDefined();

    // The draw pile shows that its other side is visible, and the discard
    // carries the last event of the hand.
    expect(screen.getByText('other side shown')).toBeDefined();
    expect(screen.getByText('Mira flipped it')).toBeDefined();

    // The milestone panel reminds that the color is picked on lay down.
    expect(
      screen.getByText('Wild side: pick the color when you lay the cards down.'),
    ).toBeDefined();
  });

  it('shows no other side, draw note or milestone note on the standard table', () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);

    expect(screen.queryByText(/other side of/)).toBeNull();
    expect(screen.queryByText('other side shown')).toBeNull();
    expect(screen.queryByText('Mira flipped it')).toBeNull();
    expect(screen.queryByText('Wild side: pick the color when you lay the cards down.')).toBeNull();
  });

  it('draws the other side of the draw pile top card face up, not its back', () => {
    render(<TableScreen scene="flip-wild" sheet={null} />);

    // docs/design/Flip.dc.html draws a teal 9 under the pile: the other side
    // of its top card, on the color side while the wild side is in play.
    const drawPile = screen.getByRole('button', { name: /draw pile/i });
    expect(within(drawPile).getByRole('img', { name: 'teal 9' })).toBeDefined();
    // No card back is left on the Flip table: the opponent's hand shows its
    // other side and the draw pile its top card's other side.
    expect(screen.queryAllByRole('img', { name: 'card back' })).toHaveLength(0);
  });

  it('reads the ready milestone "Ready to lay down" and hides the chips and trail', () => {
    render(<TableScreen scene="flip-wild" sheet={null} />);

    // The wild-side hand fills milestone 3, and docs/design/Flip.dc.html
    // draws the Flip milestone panel without the group chips and the
    // milestone trail the other modes show.
    expect(screen.getByText('Ready to lay down')).toBeDefined();
    expect(screen.queryByText('Color run of 2')).toBeNull();
    expect(screen.queryByText('Set of 3')).toBeNull();
    expect(screen.queryByRole('img', { name: /Your milestones/ })).toBeNull();
  });

  it('shows the card count beside the opponent name, not the rating', () => {
    render(<TableScreen scene="flip-wild" sheet={null} />);

    // docs/design/Flip.dc.html draws "· 8 cards" where Main.dc.html draws
    // the rating.
    expect(screen.getByText('· 8 cards')).toBeDefined();
    expect(screen.queryByText(/1512/)).toBeNull();
  });

  it.each(['express', 'flip', 'standard'] as const)(
    'makes Lay down gold only when the hand completes the milestone, on %s',
    (mode) => {
      for (const away of [0, 1]) {
        const client = createFakeGameClient('standard-hand3');
        client.draw('pile');
        const view = client.view();
        const patched = {
          ...view,
          mode,
          you: { ...view.you, progress: { ...view.you.progress, away } },
        };
        const { unmount } = render(
          <GameContext.Provider value={{ ...client, view: () => patched }}>
            <ActionBar selectedId={null} onDiscard={() => undefined} />
          </GameContext.Provider>,
        );
        const layDown = screen.getByRole('button', { name: 'Lay down' }) as HTMLButtonElement;
        const discard = screen.getByRole('button', { name: 'Discard' });
        expect(layDown.disabled).toBe(false);
        expect(layDown.className).toContain(away === 0 ? 'primaryAction' : 'secondaryAction');
        expect(discard.className).toContain(away === 0 ? 'secondaryAction' : 'primaryAction');
        unmount();
      }
    },
  );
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

describe('Turn ring', () => {
  it('names you on your turn and the opponent on theirs', async () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);
    expect(screen.getByText('Your turn')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: /draw pile/i }));
    expect(screen.getByText('Your turn')).toBeDefined();

    // Discarding a selected card ends the turn.
    await userEvent.click(screen.getByRole('button', { name: /^amber 7\b/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard amber 7' }));
    expect(screen.getByText('Their turn')).toBeDefined();
    expect(screen.queryByText('Your turn')).toBeNull();
  });
});
