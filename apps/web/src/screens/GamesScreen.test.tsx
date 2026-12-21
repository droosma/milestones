import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { type AccountClient, AccountProvider, createFakeAccountClient } from '../data/account';
import { GamesScreen, sceneForMode } from './GamesScreen';

const client = createFakeAccountClient();

function renderGames(): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <GamesScreen />
    </AccountProvider>,
  );
}

/** The section of the screen by its accessible label. Throws when it is gone. */
function section(name: string): HTMLElement {
  const region = screen.getByRole('region', { name });
  return region;
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('GamesScreen', () => {
  it('shows the title and the async count of the account games', () => {
    renderGames();

    expect(screen.getByRole('heading', { level: 1, name: 'My games' })).toBeDefined();
    expect(screen.getByText(`${client.asyncGames().length} of 10 async`)).toBeDefined();
  });

  it('splits the async games by whose turn it is', () => {
    renderGames();

    const yourTurn = within(section('Your turn'));
    const waiting = within(section('Waiting for them'));
    for (const game of client.asyncGames()) {
      const target = game.yourTurn ? yourTurn : waiting;
      expect(target.getByText(game.summary)).toBeDefined();
    }
    expect(yourTurn.getAllByRole('button')).toHaveLength(
      client.asyncGames().filter((game) => game.yourTurn).length,
    );
    expect(waiting.getAllByRole('button')).toHaveLength(
      client.asyncGames().filter((game) => !game.yourTurn).length,
    );
  });

  it('moves an accepted invite into "Waiting for them" and removes the invite', async () => {
    const user = userEvent.setup();
    renderGames();
    const invite = client.invites()[0];
    if (invite === undefined) {
      throw new Error('The sample account has one invite');
    }
    expect(section('Invites')).toBeDefined();
    expect(within(section('Waiting for them')).queryByText(invite.from.name)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Accept' }));

    expect(
      within(section('Waiting for them')).getByText(invite.from.name, { exact: false }),
    ).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Invites' })).toBeNull();
    expect(screen.queryByText(/challenges you/)).toBeNull();
  });

  it('removes a declined invite from the screen', async () => {
    const user = userEvent.setup();
    renderGames();

    await user.click(screen.getByRole('button', { name: 'Decline' }));

    expect(screen.queryByText(/challenges you/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Invites' })).toBeNull();
    expect(
      within(section('Waiting for them')).queryByText(client.invites()[0]?.from.name ?? ''),
    ).toBeNull();
  });

  it('accepts a live invite without adding an async waiting game', async () => {
    const user = userEvent.setup();
    const sample = client.invites()[0];
    if (sample === undefined) {
      throw new Error('The sample account has one invite');
    }
    const liveClient: AccountClient = {
      ...createFakeAccountClient(),
      invites: () => [{ ...sample, id: 'invite-live', pace: 'live', detail: 'Right now' }],
    };
    render(
      <AccountProvider client={liveClient}>
        <GamesScreen />
      </AccountProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Accept' }));

    expect(screen.queryByRole('region', { name: 'Invites' })).toBeNull();
    expect(
      within(section('Waiting for them')).queryByText(sample.from.name, { exact: false }),
    ).toBeNull();
  });

  it('opens a Flip game on the wild-side table scene', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/games');
    renderGames();
    const flip = client.asyncGames().find((game) => game.mode === 'flip');
    if (flip === undefined) {
      throw new Error('The sample account has a Flip game');
    }

    await user.click(
      within(section('Your turn')).getByRole('button', {
        name: new RegExp(`${flip.opponent.name} · Flip`),
      }),
    );

    expect(window.location.hash).toBe('#/table?scene=flip-wild');
  });

  it('opens any other game on the standard hand three scene', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/games');
    renderGames();
    const standard = client.asyncGames().find((game) => game.mode !== 'flip');
    if (standard === undefined) {
      throw new Error('The sample account has a non-Flip game');
    }

    await user.click(
      within(section('Waiting for them')).getByRole('button', {
        name: new RegExp(
          `${standard.opponent.name} · ${standard.mode === 'express' ? 'Express' : 'Standard'}`,
        ),
      }),
    );

    expect(window.location.hash).toBe('#/table?scene=standard-hand3');
  });

  it('lists the finished games with the result and the time', () => {
    renderGames();

    const finished = within(section('Finished'));
    for (const game of client.finishedGames()) {
      expect(
        finished.getByText(
          `${game.won ? 'Won against' : 'Lost against'} ${game.opponent.name} · ${
            game.mode === 'flip' ? 'Flip' : game.mode === 'express' ? 'Express' : 'Standard'
          }`,
        ),
      ).toBeDefined();
      expect(finished.getByText(game.when)).toBeDefined();
    }
  });
});

describe('sceneForMode', () => {
  it('maps Flip to the wild side and every other mode to the standard hand', () => {
    expect(sceneForMode('flip')).toBe('flip-wild');
    expect(sceneForMode('standard')).toBe('standard-hand3');
    expect(sceneForMode('express')).toBe('standard-hand3');
  });
});
