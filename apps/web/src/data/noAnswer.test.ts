import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiFetch, CHANGE_LIMIT_MS, devSignInOffered, READ_LIMIT_MS } from './api';
import { createGame, createGroup } from './friendGame';
import { acceptFriendLink, makeFriendLink, openFriendLink, stopFriendLinks } from './friendLink';
import { acceptFriend, askFriend, friendStatus, removeFriend } from './friends';
import { endInvite, sendInvite } from './invite';
import { createPlayerClient } from './player';
import { syncSubscription } from './push';
import { acceptRematch, declineRematch } from './rematch';
import { blockPlayer, loadBlocks, searchOpponent, stopSearch, unblockPlayer } from './search';
import { createStatsClient } from './stats';

/** As `fetch` on a network that died silently: only the signal ends it. */
function neverAnswers(_url: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    const signal = init!.signal!;
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(neverAnswers));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What the request gave just before its limit and at it. */
async function atLimit(request: () => Promise<unknown>, limit: number): Promise<unknown[]> {
  const settled: unknown[] = [];
  void request().then(
    (value) => settled.push(value),
    (error: Error) => settled.push(error.name),
  );
  await vi.advanceTimersByTimeAsync(limit - 1);
  const before = [...settled];
  await vi.advanceTimersByTimeAsync(1);
  return [before, settled[0]];
}

const stats = createStatsClient();
const player = createPlayerClient();
const failed = { ok: false, reason: 'failed' };
const noAnswer = { ok: false, reason: 'no-answer' };

describe.each([
  ['stats', () => stats.stats(), 'TimeoutError'],
  ['games', () => stats.games(), 'TimeoutError'],
  ['friends', () => stats.friends(), 'TimeoutError'],
  ['friend links', () => stats.friendLinks(), 'TimeoutError'],
  ['blocks', loadBlocks, 'TimeoutError'],
  ['friend status', () => friendStatus('g1', 1), 'none'],
  ['developer sign-in', devSignInOffered, false],
])('a read with no answer: %s', (_, request, result) => {
  it('fails after the limit for reading', async () => {
    expect(await atLimit(request, READ_LIMIT_MS)).toEqual([[], result]);
  });
});

describe.each([
  ['a game', () => createGame('express'), noAnswer],
  ['a group', () => createGroup({ mode: 'express', seats: 3 }), noAnswer],
  ['a search', () => searchOpponent('express'), noAnswer],
  ['a stopped search', () => stopSearch('express'), 'failed'],
  ['a block', () => blockPlayer('g1'), 'failed'],
  ['an unblock', () => unblockPlayer('b1'), 'failed'],
  ['an invite', () => sendInvite('express', 'f1', 'live'), noAnswer],
  ['an ended invite', () => endInvite('g1'), 'failed'],
  ['a friend request', () => askFriend('g1'), failed],
  ['an accepted friend', () => acceptFriend('f1'), failed],
  ['a removed friend', () => removeFriend('f1'), 'failed'],
  ['an accepted rematch', () => acceptRematch('g1'), failed],
  ['a declined rematch', () => declineRematch('g1'), 'failed'],
  ['a new friend link', makeFriendLink, failed],
  ['an opened friend link', () => openFriendLink('abc'), failed],
  ['an accepted friend link', () => acceptFriendLink('abc'), failed],
  ['stopped friend links', stopFriendLinks, 'failed'],
  ['a new name', () => player.rename('Ana'), 'TimeoutError'],
  ['a sign-out', () => player.signOut(), 'TimeoutError'],
  ['a deleted account', () => player.deleteAccount(), 'TimeoutError'],
])('a change with no answer: %s', (_, request, result) => {
  it('fails after the limit for a change', async () => {
    expect(await atLimit(request, CHANGE_LIMIT_MS)).toEqual([[], result]);
  });
});

describe('a notification setting with no answer', () => {
  it('is given up after the limit for a change', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const current = { toJSON: () => ({ endpoint: 'https://push.test' }) };
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'granted' });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: async () => ({ pushManager: { getSubscription: async () => current } }),
      },
    });
    localStorage.setItem('milestones.push', 'p1');

    expect(await atLimit(() => syncSubscription('p1'), CHANGE_LIMIT_MS)).toEqual([[], undefined]);
    expect(warn).toHaveBeenCalledOnce();

    localStorage.clear();
    warn.mockRestore();
  });
});

describe('apiFetch', () => {
  it('leaves the limit to a caller that brings its own signal', async () => {
    const own = new AbortController();
    void apiFetch('/api/me', { signal: own.signal });

    expect(vi.mocked(fetch).mock.calls[0]![1]!.signal).toBe(own.signal);
  });
});

describe('requests to the server', () => {
  it('all go through apiFetch', () => {
    const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const direct = Object.entries(sources)
      .filter(([, source]) => /\bfetch\(/.test(source.replaceAll('`fetch`', '')))
      .map(([file]) => file);

    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(direct).toEqual(['./api.ts']);
  });
});
