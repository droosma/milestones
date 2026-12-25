import { afterEach, describe, expect, it, vi } from 'vitest';

import { endInvite, sendInvite } from './invite';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(answer: () => Response) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => answer());
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const offline = (): Response => {
  throw new TypeError('Failed to fetch');
};

describe('sendInvite', () => {
  it('posts the friendship and returns the new game', async () => {
    const fetch = stubFetch(() => Response.json({ gameId: 'g1' }));

    expect(await sendInvite('flip', 'f1', 'live')).toEqual({ ok: true, gameId: 'g1' });
    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/games`, {
      signal: expect.any(AbortSignal),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'flip', friendshipId: 'f1' }),
    });
  });

  it('asks for a relaxed game with its pace', async () => {
    const fetch = stubFetch(() => Response.json({ gameId: 'g1' }));

    await sendInvite('flip', 'f1', 'relaxed');

    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        body: JSON.stringify({ mode: 'flip', friendshipId: 'f1', pace: 'relaxed' }),
      }),
    );
  });

  it.each([
    [
      409,
      { error: 'already-invited', gameId: 'g2' },
      { ok: false, reason: 'already-invited', gameId: 'g2' },
    ],
    [409, { error: 'too-many-games' }, { ok: false, reason: 'too-many-games' }],
    [404, { error: 'not-a-friend' }, { ok: false, reason: 'not-a-friend' }],
    [401, {}, { ok: false, reason: 'signed-out' }],
    [500, {}, { ok: false, reason: 'failed' }],
  ])('reads HTTP %i %o', async (status, body, result) => {
    stubFetch(() => Response.json(body, { status }));

    expect(await sendInvite('flip', 'f1', 'live')).toEqual(result);
  });

  // The server always says in JSON why it refuses. Without that, the reason is
  // unknown, and the player must not be told that they have too many games.
  it('fails on a 409 with a body that is not JSON', async () => {
    stubFetch(() => new Response('Conflict', { status: 409 }));

    expect(await sendInvite('flip', 'f1', 'live')).toEqual({ ok: false, reason: 'failed' });
  });

  it('fails without a network', async () => {
    stubFetch(offline);

    expect(await sendInvite('flip', 'f1', 'live')).toEqual({ ok: false, reason: 'no-answer' });
  });
});

describe('endInvite', () => {
  it.each([
    [204, 'ended'],
    [404, 'gone'],
    [401, 'signed-out'],
    [500, 'failed'],
  ])('deletes and reads HTTP %i', async (status, result) => {
    const fetch = stubFetch(() => new Response(null, { status }));

    expect(await endInvite('g1')).toBe(result);
    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/games/g1/invite`, {
      signal: expect.any(AbortSignal),
      method: 'DELETE',
    });
  });

  it('fails without a network', async () => {
    stubFetch(offline);

    expect(await endInvite('g1')).toBe('failed');
  });
});
