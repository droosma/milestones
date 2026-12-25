import { afterEach, describe, expect, it, vi } from 'vitest';

import { acceptFriend, askFriend, limitText, removeFriend } from './friends';

afterEach(() => {
  vi.unstubAllGlobals();
});

function answer(status: number, body?: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    body === undefined ? new Response(null, { status }) : Response.json(body, { status }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const LIMIT = { error: 'too-many-friends', player: 'you' } as const;

describe('askFriend', () => {
  it.each([
    [200, { friend: 'asked' }, { ok: true, friend: 'asked' }],
    [401, undefined, { ok: false, reason: 'signed-out' }],
    [409, { error: 'player-gone' }, { ok: false, reason: 'player-gone' }],
    [409, LIMIT, { ok: false, reason: 'limit', ...LIMIT }],
    [404, undefined, { ok: false, reason: 'failed' }],
    [500, undefined, { ok: false, reason: 'failed' }],
  ])('reads HTTP %i %o', async (status, body, result) => {
    const fetch = answer(status, body);

    expect(await askFriend('g1')).toEqual(result);
    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/games/g1/friend`, {
      signal: expect.any(AbortSignal),
      method: 'POST',
    });
  });
});

describe('acceptFriend', () => {
  it.each([
    [204, undefined, { ok: true }],
    [401, undefined, { ok: false, reason: 'signed-out' }],
    [404, undefined, { ok: false, reason: 'over' }],
    [409, LIMIT, { ok: false, reason: 'limit', ...LIMIT }],
    [500, undefined, { ok: false, reason: 'failed' }],
  ])('reads HTTP %i %o', async (status, body, result) => {
    const fetch = answer(status, body);

    expect(await acceptFriend('f1')).toEqual(result);
    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/me/friends/f1`, {
      signal: expect.any(AbortSignal),
      method: 'POST',
    });
  });
});

describe('removeFriend', () => {
  it.each([
    [204, 'removed'],
    [404, 'removed'],
    [401, 'signed-out'],
    [500, 'failed'],
  ])('reads HTTP %i', async (status, result) => {
    const fetch = answer(status);

    expect(await removeFriend('f1')).toBe(result);
    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/me/friends/f1`, {
      signal: expect.any(AbortSignal),
      method: 'DELETE',
    });
  });

  it('fails without a network', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));

    expect(await removeFriend('f1')).toBe('failed');
  });
});

describe('limitText', () => {
  it('names who is at which limit', () => {
    expect(limitText(LIMIT, 'Ben')).toBe('You already have 100 friends');
    expect(limitText({ error: 'too-many-requests', player: 'opponent' }, 'Ben')).toBe(
      'Ben already has 100 open requests',
    );
  });
});
