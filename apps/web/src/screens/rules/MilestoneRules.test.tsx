import { PROFILES, type ProfileId } from '@milestones/engine';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { GameContext, createFakeGameClient } from '../../data/game';
import { parseRoute } from '../../router';
import { Board } from '../table/Board';
import { warmUpTable } from '../table/test-warm-up';
import { MilestoneRulesScreen } from './MilestoneRules';

warmUpTable();

afterEach(cleanup);

const listed = (version: string): (string | null)[] =>
  within(screen.getByRole('list', { name: `Milestones of ${version}` }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

const labels = (mode: ProfileId): string[] => PROFILES[mode].milestones.map(({ label }) => label);

describe('How to play Milestones', () => {
  it.each([
    ['express', 'Express', '54 cards (3 Wilds, 3 Blocks), hands of 5, 2 to 3 players.'],
    ['flip', 'Flip', '104 cards (8 Stars), hands of 10, 2 to 6 players.'],
    ['standard', 'Standard', '108 cards (8 Wilds, 4 Blocks), hands of 10, 2 to 6 players.'],
  ] as const)('opens with %s and lists its profile', (mode, name, facts) => {
    render(<MilestoneRulesScreen mode={mode} />);

    expect(screen.getByRole<HTMLInputElement>('radio', { name }).checked).toBe(true);
    expect(listed(name)).toEqual(labels(mode));
    expect(screen.getByText(facts, { exact: false })).toBeDefined();
  });

  it('explains a turn, the groups, Wild, Block, the points, winning and the race', () => {
    render(<MilestoneRulesScreen mode="standard" />);

    for (const heading of [
      'What you are after',
      'Your turn',
      'Groups',
      'Wild and Block',
      'End of a hand',
      'Winning',
    ]) {
      expect(screen.getByRole('heading', { level: 3, name: heading })).toBeDefined();
    }
    expect(
      screen.getByText(/1 to 9 cost 5, 10 to 12 cost 10, a Block 15, a Wild 25/),
    ).toBeDefined();
    expect(screen.getByText(/^Race:/)).toBeDefined();
    expect(screen.getByRole('img', { name: 'violet 11' })).toBeDefined();
  });

  it('changes to the version that is picked', async () => {
    render(<MilestoneRulesScreen mode="express" />);

    await userEvent.click(screen.getByRole('radio', { name: 'Flip' }));

    expect(listed('Flip')).toEqual(labels('flip'));
    expect(screen.getByRole('heading', { name: 'Star' })).toBeDefined();
    expect(screen.queryByText(/Block/)).toBeNull();
  });

  it.each([
    ['#/cards?game=milestones', 'express'],
    ['#/cards?game=milestones&mode=flip', 'flip'],
    ['#/cards?game=milestones&mode=pileup', 'express'],
    ['#/cards?mode=pileup', 'pileup'],
  ])('has the address %s', (hash, mode) => {
    expect(parseRoute(hash)).toEqual({ screen: 'cards', mode });
  });

  it.each(['standard-hand3', 'flip-wild'])(
    'opens over the running table of %s and closes back to it',
    async (scene) => {
      const client = createFakeGameClient(scene);
      const { mode } = client.view();
      render(
        <GameContext.Provider value={client}>
          <Board />
        </GameContext.Provider>,
      );
      await userEvent.click(screen.getByRole('button', { name: 'Game menu' }));
      expect(screen.getByText('How points work')).toBeDefined();

      await userEvent.click(screen.getByRole('button', { name: 'How to play' }));
      const sheet = screen.getByRole('dialog', { name: 'How to play Milestones' });
      expect(within(sheet).getByRole('list', { name: /^Milestones of/ }).children).toHaveLength(
        PROFILES[mode].milestones.length,
      );
      expect(
        within(sheet)
          .getByRole<HTMLInputElement>('radio', { checked: true })
          .parentElement!.textContent!.toLowerCase(),
      ).toBe(mode);
      await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Game menu' })).toBeDefined();
      expect(document.activeElement?.textContent).toBe('How to play');
    },
  );
});
