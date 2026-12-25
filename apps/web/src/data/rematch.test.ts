import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MyGames } from '@milestones/protocol';

import { acceptRematch, declineRematch, readyRematches, rememberAsked } from './rematch';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(answer: () => Response) {
  const fetch = vi.fn(async () => answer());
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const url = `${location.origin}/api/games/g1/rematch`;

describe('acceptRematch', () => {
  it('posts and returns the new game', async () => {
    const fetch = stubFetch(() => Response.json({ gameId: 'g2' }));

    expect(await acceptRematch('g1')).toEqual({ ok: true, gameId: 'g2' });
    expect(fetch).toHaveBeenCalledWith(url, { signal: expect.any(AbortSignal), method: 'POST' });
  });

  it.each([
    [401, {}, { ok: false, reason: 'signed-out' }],
    [404, { error: 'no-rematch' }, { ok: false, reason: 'over' }],
    [
      409,
      { error: 'too-many-games', player: 'you' },
      { ok: false, reason: 'too-many-games', player: 'you' },
    ],
    [503, { error: 'unavailable' }, { ok: false, reason: 'failed' }],
  ])('reads HTTP %i', async (status, body, result) => {
    stubFetch(() => Response.json(body, { status }));

    expect(await acceptRematch('g1')).toEqual(result);
  });
});

describe('declineRematch', () => {
  it.each([
    [204, 'declined'],
    [404, 'declined'],
    [401, 'signed-out'],
    [500, 'failed'],
  ])('deletes and reads HTTP %i', async (status, result) => {
    const fetch = stubFetch(() => new Response(null, { status }));

    expect(await declineRematch('g1')).toBe(result);
    expect(fetch).toHaveBeenCalledWith(url, { signal: expect.any(AbortSignal), method: 'DELETE' });
  });
});

describe('readyRematches', () => {
  it.each([
    [true, false, []],
    [false, true, []],
    [true, true, ['g2']],
    [false, false, ['g2']],
  ])('after a game with race %s, open game with race %s', (done, opened, ready) => {
    localStorage.clear();
    rememberAsked('p1', 'g1');
    const games: MyGames = {
      finished: [
        {
          gameId: 'g1',
          mode: 'express',
          endedAt: 1,
          won: true,
          endReason: 'completed',
          opponent: 'Ben',
          friend: 'friend',
          ...(done && { race: true as const }),
        },
      ],
      open: [
        {
          gameId: 'g2',
          mode: 'express',
          openedAt: 2,
          opponent: 'Ben',
          pace: 'live',
          yourTurn: false,
          endsAt: null,
          ...(opened && { race: true as const }),
        },
      ],
      rematches: [],
      friendRequests: [],
      invites: [],
      searches: [],
    };

    expect(readyRematches('p1', games).map((game) => game.gameId)).toEqual(ready);
  });
});
