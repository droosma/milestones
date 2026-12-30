import type { GameState, ListedModeId, ModeId } from '@milestones/engine';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { type FinishedGameItem, MyGames, PlayerStats } from './account.js';

describe('the account replies', () => {
  it('use the modes and end reasons of the engine', () => {
    expectTypeOf<FinishedGameItem['mode']>().toEqualTypeOf<ListedModeId>();
    expectTypeOf<keyof PlayerStats['modes']>().toEqualTypeOf<ModeId>();
    expectTypeOf<FinishedGameItem['endReason']>().toEqualTypeOf<
      NonNullable<GameState['endReason']>
    >();
  });

  it('need the record of every mode', () => {
    const record = { games: 0, wins: 0, losses: 0 };
    const modes = PlayerStats.shape.modes;
    const all = { standard: record, express: record, flip: record, pileup: record, dozen: record };
    expect(modes.safeParse(all).success).toBe(true);
    expect(modes.safeParse({ standard: record, express: record }).success).toBe(false);
  });

  it('read a reply without a Blind Dozen record as no such game', () => {
    const record = { games: 1, wins: 1, losses: 0 };
    const sent = { standard: record, express: record, flip: record, pileup: record };
    expect(PlayerStats.shape.modes.parse(sent).dozen).toEqual({ games: 0, wins: 0, losses: 0 });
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
