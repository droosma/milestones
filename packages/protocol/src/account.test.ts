import type { GameState, ProfileId } from '@milestones/engine';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { type FinishedGameItem, MyGames, PlayerStats } from './account.js';

describe('the account replies', () => {
  it('use the modes and end reasons of the engine', () => {
    expectTypeOf<FinishedGameItem['mode']>().toEqualTypeOf<ProfileId>();
    expectTypeOf<keyof PlayerStats['modes']>().toEqualTypeOf<ProfileId>();
    expectTypeOf<FinishedGameItem['endReason']>().toEqualTypeOf<
      NonNullable<GameState['endReason']>
    >();
  });

  it('need the record of every mode', () => {
    const record = { games: 0, wins: 0, losses: 0 };
    const modes = PlayerStats.shape.modes;
    expect(modes.safeParse({ standard: record, express: record, flip: record }).success).toBe(true);
    expect(modes.safeParse({ standard: record, express: record }).success).toBe(false);
  });

  it('allow an opponent who is gone', () => {
    const game = {
      gameId: 'g',
      mode: 'flip',
      openedAt: 1,
      opponent: null,
      pace: 'live',
      yourTurn: false,
      endsAt: null,
    };
    expect(
      MyGames.safeParse({
        open: [game],
        finished: [],
        rematches: [],
        friendRequests: [],
        invites: [],
        searches: [],
      }).success,
    ).toBe(true);
  });
});
