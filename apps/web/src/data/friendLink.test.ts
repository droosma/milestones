import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  acceptFriendLink,
  adoptSavedCode,
  extendFriendLink,
  friendLinkUrl,
  makeFriendLink,
  openFriendLink,
  renameFriendLink,
  saveLinkCode,
  savedLinkCodes,
  stopFriendLink,
  stopFriendLinks,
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

  it('makes a link and reads the refusal of a sixth', async () => {
    const link = { id: 'l1', code: 'abc', endsAt: 1 };
    answer(200, link);
    expect(await makeFriendLink()).toEqual({ ok: true, link });
    answer(409, { error: 'too-many-links' });
    expect(await makeFriendLink()).toEqual(no('too-many'));
    answer(401);
    expect(await makeFriendLink()).toEqual(no('signed-out'));
    answer(500);
    expect(await makeFriendLink()).toEqual(no('failed'));
  });

  it.each([
    [204, 'done'],
    [401, 'signed-out'],
    [404, 'gone'],
    [500, 'failed'],
  ])('reads HTTP %i of a change', async (status, result) => {
    const fetch = answer(status);

    expect(await renameFriendLink('l1', 'Team')).toBe(result);
    expect(await extendFriendLink('l1')).toBe(result);
    expect(await stopFriendLink('l1')).toBe(result);
    expect(await stopFriendLinks()).toBe(result);
    const own = `${location.origin}/api/me/friend-links`;
    expect(fetch.mock.calls.map(([url, init]) => [init!.method, url])).toEqual([
      ['PATCH', `${own}/l1`],
      ['POST', `${own}/l1/extend`],
      ['DELETE', `${own}/l1`],
      ['DELETE', own],
    ]);
  });

  it('gives a code from before the id of its link, once', async () => {
    localStorage.setItem('milestones.friendLink.p1', 'abc');
    const failing = async () => {
      throw new Error('offline');
    };
    await adoptSavedCode('p1', failing);
    expect(savedLinkCodes('p1')).toEqual({});

    const idOf = vi.fn(async () => 'l1');
    await adoptSavedCode('p1', idOf);
    await adoptSavedCode('p1', idOf);
    saveLinkCode('p1', 'l2', 'def');

    expect(idOf.mock.calls).toEqual([['abc']]);
    expect(savedLinkCodes('p1')).toEqual({ l1: 'abc', l2: 'def' });
    localStorage.clear();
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
