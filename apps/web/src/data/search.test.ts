import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FinishedGameItem, MyGames, OpenGameItem, SearchItem } from '@milestones/protocol';

import { rememberInvite } from './invite';
import { rememberOpened } from './rematch';
import {
  SEARCH_TTL_MS,
  blockPlayer,
  followSearches,
  loadBlocks,
  rememberSearch,
  rememberedSearches,
  searchOpponent,
  stopSearch,
  unblockPlayer,
  writeSearches,
} from './search';

const NOW = 2_000_000_000_000;
const ASKED = NOW - 1000;
const SEARCH: SearchItem = { mode: 'express', endsAt: ASKED + SEARCH_TTL_MS };

const GAME: OpenGameItem = {
  gameId: 'g1',
  mode: 'express',
  openedAt: ASKED + 500,
  opponent: 'Mia',
  pace: 'relaxed',
  yourTurn: false,
  endsAt: null,
};

const games = (change: Partial<MyGames> = {}): MyGames => ({
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
  ...change,
});

function server(status: number, body: unknown = null) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
    status === 204 ? new Response(null, { status }) : Response.json(body, { status }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('followSearches', () => {
  const follow = (data: MyGames, now = NOW) => followSearches('me', data, now);

  it('keeps what the server lists, also a search of another device', () => {
    expect(follow(games({ searches: [SEARCH] })).kept).toEqual([SEARCH]);
  });

  /** One load of the games, which the browser remembers. */
  const load = (data: MyGames) => writeSearches('me', follow(data).kept);

  // To this browser an accepted invite and a rematch are the same: a game
  // against a person that it did not invite to.
  it.each<[string, Partial<OpenGameItem>]>([
    ['an accepted invite or a rematch', {}],
    ['a shared link that somebody opens later', { waits: 'link', opponent: null }],
  ])('does not take %s for the found game', (_, before) => {
    rememberSearch('me', SEARCH);
    load(games({ searches: [SEARCH], open: [{ ...GAME, ...before }] }));
    expect(follow(games({ open: [GAME] })).found).toEqual([]);
    expect(follow(games({ open: [GAME] }), SEARCH.endsAt).missed).toHaveLength(1);
  });

  it('finds the game of the search beside one that was there while it waited', () => {
    rememberSearch('me', SEARCH);
    load(games({ searches: [SEARCH], open: [GAME] }));
    // Asked again on this device: the same search.
    rememberSearch('me', SEARCH);
    const other = { ...GAME, gameId: 'g2' };
    expect(follow(games({ open: [GAME, other] })).found.map(({ game }) => game)).toEqual([other]);
  });

  it('forgets what an earlier search saw', () => {
    rememberSearch('me', SEARCH);
    load(games({ searches: [SEARCH], open: [GAME] }));
    rememberSearch('me', { ...SEARCH, endsAt: SEARCH.endsAt + 1 });
    expect(rememberedSearches('me')).toEqual([{ ...SEARCH, endsAt: SEARCH.endsAt + 1 }]);
  });

  it('finds the game of a search until the player saw it', () => {
    rememberSearch('me', SEARCH);
    expect(follow(games({ open: [GAME] })).found).toEqual([{ search: SEARCH, game: GAME }]);
    rememberOpened('me', 'g1');
    expect(follow(games({ open: [GAME] }))).toEqual({ kept: [], found: [], missed: [] });
    expect(follow(games({ open: [GAME] }), SEARCH.endsAt + 1).missed).toEqual([]);
  });

  it.each<[string, Partial<OpenGameItem>]>([
    ['of another mode', { mode: 'flip' }],
    ['that is a race', { race: true }],
    ['that is live', { pace: 'live' }],
    ['against the bot', { bot: true }],
    ['that waits for a friend', { waits: 'link' }],
    ['that is older than the search', { openedAt: ASKED - 1 }],
  ])('does not take a game %s for the found one', (_, change) => {
    rememberSearch('me', SEARCH);
    expect(follow(games({ open: [{ ...GAME, ...change }] })).found).toEqual([]);
  });

  it('says that nobody came only after the search ran out', () => {
    rememberSearch('me', SEARCH);
    // Stopped on another device.
    expect(follow(games()).kept).toEqual([]);
    expect(follow(games(), SEARCH.endsAt).missed).toEqual([SEARCH]);
  });

  const FINISHED: FinishedGameItem = {
    gameId: 'g1',
    mode: 'express',
    startedAt: ASKED + 500,
    endedAt: ASKED + 600,
    won: true,
    endReason: 'resign',
    opponent: 'Mia',
    friend: 'none',
    pace: 'relaxed',
  };

  it('does not say so when the game is over already', () => {
    rememberSearch('me', SEARCH);
    expect(follow(games({ finished: [FINISHED] }), SEARCH.endsAt).missed).toEqual([]);
  });

  it('still says so after a game that was there while the search waited', () => {
    rememberSearch('me', SEARCH);
    load(games({ searches: [SEARCH], open: [GAME] }));
    expect(follow(games({ finished: [FINISHED] }), SEARCH.endsAt).missed).toHaveLength(1);
  });

  it.each<[string, Partial<FinishedGameItem>]>([
    ['that started before the search', { startedAt: ASKED - 1 }],
    ['against the bot', { bot: true }],
  ])('still says so after a finished game %s', (_, change) => {
    rememberSearch('me', SEARCH);
    const finished = [{ ...FINISHED, ...change }];
    expect(follow(games({ finished }), SEARCH.endsAt).missed).toEqual([SEARCH]);
  });

  it('still says so after a finished game from a sent invite', () => {
    rememberSearch('me', SEARCH);
    rememberInvite('me', {
      gameId: 'g1',
      friendshipId: 'f1',
      name: 'Mia',
      mode: 'express',
      pace: 'relaxed',
      endsAt: ASKED,
    });
    expect(follow(games({ finished: [FINISHED] }), SEARCH.endsAt).missed).toEqual([SEARCH]);
  });
});

describe('the requests', () => {
  it('searches with the mode and the race option', async () => {
    const fetch = server(201, { state: 'matched', gameId: 'g1' });
    expect(await searchOpponent('express', true)).toEqual({
      ok: true,
      reply: { state: 'matched', gameId: 'g1' },
    });
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({
      mode: 'express',
      race: true,
    });
  });

  it.each([
    [401, 'signed-out'],
    [409, 'too-many-games'],
    [503, 'failed'],
  ])('names a search answered with %s %s', async (status, reason) => {
    server(status, { error: 'x' });
    expect(await searchOpponent('express')).toEqual({ ok: false, reason });
  });

  it.each([
    [204, 'stopped'],
    [404, 'gone'],
    [401, 'signed-out'],
    [500, 'failed'],
  ])('names a stop answered with %s %s', async (status, result) => {
    server(status);
    expect(await stopSearch('express')).toBe(result);
  });

  it.each([
    [204, null, 'blocked'],
    [409, { error: 'player-gone' }, 'player-gone'],
    [409, { error: 'too-many-blocks' }, 'too-many-blocks'],
    [401, null, 'signed-out'],
    [404, null, 'failed'],
  ])('names a block answered with %s %o %s', async (status, body, result) => {
    server(status, body);
    expect(await blockPlayer('g1')).toBe(result);
  });

  it.each([
    [204, 'unblocked'],
    [404, 'unblocked'],
    [401, 'signed-out'],
    [500, 'failed'],
  ])('names an unblock answered with %s %s', async (status, result) => {
    server(status);
    expect(await unblockPlayer('b1')).toBe(result);
  });

  it('lists the blocked players', async () => {
    const blocks = [{ id: 'b1', name: 'Mia', blockedAt: 1 }];
    server(200, { blocks });
    expect(await loadBlocks()).toEqual({ blocks });
    server(500);
    await expect(loadBlocks()).rejects.toThrow('500');
  });
});
