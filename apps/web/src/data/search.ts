// The search for an opponent of an Anytime game, and blocking players
// (DESIGN.md 8): the requests, and what this browser remembers of its searches,
// so that it can say that a game was found or that nobody came.

import { createContext } from 'react';

import type { ProfileId } from '@milestones/engine';
import {
  BlockRequest,
  MyBlocks,
  type MyGames,
  type OpenGameItem,
  type SearchItem,
  SearchReply,
} from '@milestones/protocol';

import { apiUrl, isSignedOut } from './api';
import { sentInvite } from './invite';
import { hasOpened } from './rematch';

/** How long the server keeps a search (docs/server.md). */
export const SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type SearchResult =
  | { ok: true; reply: SearchReply }
  | { ok: false; reason: 'signed-out' | 'too-many-games' | 'failed' };

export type StopSearchResult = 'stopped' | 'gone' | 'signed-out' | 'failed';

export type BlockResult = 'blocked' | 'signed-out' | 'player-gone' | 'too-many-blocks' | 'failed';

export type UnblockResult = 'unblocked' | 'signed-out' | 'failed';

/** The game of the running table, when its opponent can be blocked. */
export const BlockContext = createContext<string | null>(null);

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const searchBody = (mode: ProfileId, race?: boolean) => ({ mode, ...(race && { race }) });

export async function searchOpponent(mode: ProfileId, race?: boolean): Promise<SearchResult> {
  try {
    const response = await fetch(apiUrl('/api/search'), json('POST', searchBody(mode, race)));
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 409) return { ok: false, reason: 'too-many-games' };
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, reply: SearchReply.parse(await response.json()) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** `gone`: there is no such search, also once it found a game. */
export async function stopSearch(mode: ProfileId, race?: boolean): Promise<StopSearchResult> {
  try {
    const response = await fetch(apiUrl('/api/search'), json('DELETE', searchBody(mode, race)));
    if (isSignedOut(response)) return 'signed-out';
    if (response.status === 404) return 'gone';
    return response.ok ? 'stopped' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Blocks the other player of the game. */
export async function blockPlayer(gameId: string): Promise<BlockResult> {
  try {
    const body = BlockRequest.parse({ gameId });
    const response = await fetch(apiUrl('/api/me/blocks'), json('POST', body));
    if (isSignedOut(response)) return 'signed-out';
    if (response.status === 409) {
      const { error } = (await response.json()) as { error?: unknown };
      return error === 'player-gone' || error === 'too-many-blocks' ? error : 'failed';
    }
    return response.ok ? 'blocked' : 'failed';
  } catch {
    return 'failed';
  }
}

/** The blocked players; null when signed out, throws when it failed. */
export async function loadBlocks(): Promise<MyBlocks | null> {
  const response = await fetch(apiUrl('/api/me/blocks'));
  if (isSignedOut(response)) return null;
  if (!response.ok) throw new Error(`/api/me/blocks answered HTTP ${response.status}`);
  return MyBlocks.parse(await response.json());
}

/** Takes back the block with that id. One that is gone already counts. */
export async function unblockPlayer(id: string): Promise<UnblockResult> {
  try {
    const response = await fetch(apiUrl(`/api/me/blocks/${id}`), { method: 'DELETE' });
    if (isSignedOut(response)) return 'signed-out';
    return response.ok || response.status === 404 ? 'unblocked' : 'failed';
  } catch {
    return 'failed';
  }
}

// The prefix lets the deletion of the account and a sign-out clear it.
const key = (playerId: string): string => `milestones.search.${playerId}`;

export function rememberedSearches(playerId: string): SearchItem[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(playerId)) ?? '[]');
    return Array.isArray(stored) ? (stored as SearchItem[]) : [];
  } catch {
    return [];
  }
}

export function writeSearches(playerId: string, searches: SearchItem[]): void {
  try {
    if (searches.length === 0) localStorage.removeItem(key(playerId));
    else localStorage.setItem(key(playerId), JSON.stringify(searches));
  } catch {
    // Without storage, a found game is only in the list of games.
  }
}

export const sameSearch = (a: SearchItem, b: { mode: ProfileId; race?: boolean | undefined }) =>
  a.mode === b.mode && (a.race === true) === (b.race === true);

export function forgetSearch(playerId: string, mode: ProfileId, race?: boolean): void {
  const searches = rememberedSearches(playerId);
  writeSearches(
    playerId,
    searches.filter((search) => !sameSearch(search, { mode, race })),
  );
}

export function rememberSearch(playerId: string, search: SearchItem): void {
  forgetSearch(playerId, search.mode, search.race);
  writeSearches(playerId, [...rememberedSearches(playerId), search]);
}

export type Followed = {
  /** What the browser must still remember. */
  kept: SearchItem[];
  /** The searches that found a game the player has not seen. */
  found: { search: SearchItem; game: OpenGameItem }[];
  /** The searches that ended without one. */
  missed: SearchItem[];
};

/** What became of the searches this browser remembers, as the list of games
 *  tells it. A search the server no longer lists found a game, ran out, or was
 *  stopped somewhere else. */
export function followSearches(playerId: string, games: MyGames, now: number): Followed {
  const followed: Followed = { kept: [...games.searches], found: [], missed: [] };
  for (const search of rememberedSearches(playerId)) {
    if (games.searches.some((waiting) => sameSearch(waiting, search))) continue;
    // Both times are of the server.
    const askedAt = search.endsAt - SEARCH_TTL_MS;
    const matches = games.open.filter(
      (game) =>
        game.pace === 'relaxed' &&
        !game.bot &&
        game.waits === undefined &&
        game.openedAt >= askedAt &&
        sameSearch(search, game) &&
        sentInvite(playerId, game.gameId) === null,
    );
    const unseen = matches.find((game) => !hasOpened(playerId, game.gameId));
    if (unseen) {
      followed.found.push({ search, game: unseen });
      followed.kept.push(search);
    } else if (
      matches.length === 0 &&
      !games.finished.some(
        (game) => game.pace === 'relaxed' && game.endedAt >= askedAt && sameSearch(search, game),
      ) &&
      now >= search.endsAt
    ) {
      followed.missed.push(search);
      followed.kept.push(search);
    }
  }
  return followed;
}
