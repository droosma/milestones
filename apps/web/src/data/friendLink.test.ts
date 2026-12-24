import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  acceptFriendLink,
  friendLinkUrl,
  makeFriendLink,
  openFriendLink,
  stopFriendLink,
} from './friendLink';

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

const LIMIT = { error: 'too-many-friends', player: 'opponent' } as const;
const no = (reason: string) => ({ ok: false, reason });

describe('the calls of a friend link', () => {
  it('puts the code after the hash', () => {
    expect(friendLinkUrl('abc')).toBe(`${location.origin}${location.pathname}#/friend/abc`);
  });

  it('sends the saved code to get the same link again', async () => {
    const link = { code: 'abc', endsAt: 1 };
    const fetch = answer(200, link);

    expect(await makeFriendLink('abc')).toEqual({ ok: true, link });
    expect(fetch.mock.calls[0]![1]!.body).toBe('{"code":"abc"}');
    await makeFriendLink(null);
    expect(fetch.mock.calls[1]![1]!.body).toBe('{}');
  });

  it.each([
    [204, 'stopped'],
    [401, 'signed-out'],
    [500, 'failed'],
  ])('reads HTTP %i of a stop', async (status, result) => {
    answer(status);

    expect(await stopFriendLink()).toBe(result);
  });

  it.each([
    [200, { state: 'own' }, { ok: true, view: { state: 'own' } }],
    [400, undefined, no('over')],
    [401, undefined, no('signed-out')],
    [404, undefined, no('over')],
    [429, undefined, no('limited')],
    [500, undefined, no('failed')],
  ])('reads HTTP %i of an open', async (status, body, result) => {
    answer(status, body);

    expect(await openFriendLink('abc')).toEqual(result);
  });

  it.each([
    [204, undefined, { ok: true }],
    [404, undefined, no('over')],
    [409, { error: 'own-link' }, no('own-link')],
    [409, { error: 'already-friends' }, no('already-friends')],
    [409, LIMIT, { ok: false, reason: 'limit', ...LIMIT }],
  ])('reads HTTP %i of an accept', async (status, body, result) => {
    const fetch = answer(status, body);

    expect(await acceptFriendLink('abc')).toEqual(result);
    // The code is in the body, never in the address.
    expect(fetch.mock.calls[0]![0]).toBe(`${location.origin}/api/friend-link/accept`);
  });
});
