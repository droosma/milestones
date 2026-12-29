import { describe, expectTypeOf, it } from 'vitest';

import type { GameId, ModeId } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';

import type { GAME_SCREENS } from '.';
import type { GAME_CHOICES } from './options';
import type { GAME_RESULTS } from './results';

describe('the tables by game', () => {
  it('have an entry for every game', () => {
    expectTypeOf<keyof typeof GAME_SCREENS>().toEqualTypeOf<GameId>();
    expectTypeOf<keyof typeof GAME_RESULTS>().toEqualTypeOf<GameId>();
    expectTypeOf<keyof typeof GAME_CHOICES>().toEqualTypeOf<GameId>();
  });

  it('get a view of every mode from the server', () => {
    type View = Extract<ServerMessage, { type: 'state' }>['view'];
    expectTypeOf<View['profileId']>().toEqualTypeOf<ModeId>();
  });
});
