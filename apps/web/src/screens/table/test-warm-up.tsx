// Test-only: the first render of the table in a test file is many times slower
// than the next ones, and on a busy machine it uses up the time of the first
// test. React and the table compile at their first render, and jsdom sets up
// its styles at the first query by role.

import { cleanup, render, screen } from '@testing-library/react';
import { beforeAll } from 'vitest';

import { GameContext, createFakeGameClient } from '../../data/game';
import { TableBody } from './TableScreen';

/** Renders the table once before the tests of the file. */
export function warmUpTable(): void {
  beforeAll(() => {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    render(
      <GameContext.Provider value={client}>
        <TableBody />
      </GameContext.Provider>,
    );
    screen.getAllByRole('button');
    cleanup();
  });
}
