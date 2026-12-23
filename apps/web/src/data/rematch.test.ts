import { afterEach, describe, expect, it, vi } from 'vitest';

import { acceptRematch, declineRematch } from './rematch';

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
    expect(fetch).toHaveBeenCalledWith(url, { method: 'POST' });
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
    expect(fetch).toHaveBeenCalledWith(url, { method: 'DELETE' });
  });
});
