// The search for an opponent of an Anytime game, and blocking players
// (DESIGN.md 8): the requests, and what this browser remembers of its searches,
// so that it can say that a game was found or that nobody came.

import { createContext } from 'react';

import type { ListedModeId } from '@milestones/engine';
import {
  BlockRequest,
  type FinishedGameItem,
  MyBlocks,
  type MyGames,
  type OpenGameItem,
  type SearchItem,
  SearchReply,
} from '@milestones/protocol';

import { apiFetch, isSignedOut } from './api';
import { sentInvite } from './invite';
import { hasOpened } from './rematch';

/** How long the server keeps a search (docs/server.md). */
export const SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type SearchResult =
  | { ok: true; reply: SearchReply }
  | { ok: false; reason: 'signed-out' | 'too-many-games' | 'failed' | 'no-answer' };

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

const searchBody = (mode: ListedModeId, race?: boolean) => ({ mode, ...(race && { race }) });

export async function searchOpponent(mode: ListedModeId, race?: boolean): Promise<SearchResult> {
  try {
    const response = await apiFetch('/api/search', json('POST', searchBody(mode, race)));
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 409) return { ok: false, reason: 'too-many-games' };
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, reply: SearchReply.parse(await response.json()) };
  } catch {
    return { ok: false, reason: 'no-answer' };
  }
}

/** `gone`: there is no such search, also once it found a game. */
export async function stopSearch(mode: ListedModeId, race?: boolean): Promise<StopSearchResult> {
  try {
    const response = await apiFetch('/api/search', json('DELETE', searchBody(mode, race)));
    if (isSignedOut(response)) return 'signed-out';
    if (response.status === 404) return 'gone';
    return response.ok ? 'stopped' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Blocks the other player of the game, or the one at `seat` of a group. */
export async function blockPlayer(gameId: string, seat?: number): Promise<BlockResult> {
  try {
    const body = BlockRequest.parse({ gameId, seat });
    const response = await apiFetch('/api/me/blocks', json('POST', body));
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
  const response = await apiFetch('/api/me/blocks');
  if (isSignedOut(response)) return null;
  if (!response.ok) throw new Error(`/api/me/blocks answered HTTP ${response.status}`);
  return MyBlocks.parse(await response.json());
}

/** Takes back the block with that id. One that is gone already counts. */
export async function unblockPlayer(id: string): Promise<UnblockResult> {
  try {
    const response = await apiFetch(`/api/me/blocks/${id}`, { method: 'DELETE' });
    if (isSignedOut(response)) return 'signed-out';
    return response.ok || response.status === 404 ? 'unblocked' : 'failed';
  } catch {
    return 'failed';
  }
}

// The games whose opponent was blocked in this tab, so that the menu of the
// table and the result agree, also after a reload. A game id names one pair of
// players, so it needs no player in the key.
const BLOCKED_KEY = 'milestones.blocked';

function blockedGames(): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(BLOCKED_KEY) ?? '[]');
    return Array.isArray(stored) ? (stored as string[]) : [];
  } catch {
    return [];
  }
}

export const wasBlocked = (gameId: string): boolean => blockedGames().includes(gameId);

export function rememberBlocked(gameId: string): void {
  try {
    sessionStorage.setItem(BLOCKED_KEY, JSON.stringify([...blockedGames(), gameId]));
  } catch {
    // Without storage, only the place that blocked says so.
  }
}

/** After an unblock: a block does not say which game it came from. */
export function forgetBlocked(): void {
  try {
    sessionStorage.removeItem(BLOCKED_KEY);
  } catch {
    // Nothing was remembered.
  }
}

// The prefix lets the deletion of the account and a sign-out clear it.
const key = (playerId: string): string => `milestones.search.${playerId}`;

/** A search as this browser remembers it. */
export type RememberedSearch = SearchItem & {
  /** The games listed while it waited: none of them can be the one it found. */
  seen?: string[];
};

export function rememberedSearches(playerId: string): RememberedSearch[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(playerId)) ?? '[]');
    return Array.isArray(stored) ? (stored as RememberedSearch[]) : [];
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

export const sameSearch = (a: SearchItem, b: { mode: ListedModeId; race?: boolean | undefined }) =>
  a.mode === b.mode && (a.race === true) === (b.race === true);

export function forgetSearch(playerId: string, mode: ListedModeId, race?: boolean): void {
  const searches = rememberedSearches(playerId);
  writeSearches(
    playerId,
    searches.filter((search) => !sameSearch(search, { mode, race })),
  );
}

export function rememberSearch(playerId: string, search: SearchItem): void {
  // Asking again for a search that waits keeps what was seen of it.
  const seen = seenBy(rememberedSearches(playerId), search);
  forgetSearch(playerId, search.mode, search.race);
  writeSearches(playerId, [...rememberedSearches(playerId), withSeen(search, seen)]);
}

/** A later search of the same kind ends at another time. */
const seenBy = (remembered: RememberedSearch[], search: SearchItem): string[] =>
  remembered.find((other) => sameSearch(other, search) && other.endsAt === search.endsAt)?.seen ??
  [];

const withSeen = (search: SearchItem, seen: string[]): RememberedSearch =>
  seen.length === 0 ? search : { ...search, seen };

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
  const remembered = rememberedSearches(playerId);
  // The server takes a search away in the step that opens its game, and reads
  // the searches after the games: a game beside a waiting search is another one.
  const listed = [...games.open, ...games.finished].map((game) => game.gameId);
  const waits = games.searches.map((search) =>
    withSeen(search, [...new Set([...seenBy(remembered, search), ...listed])]),
  );
  const followed: Followed = { kept: waits, found: [], missed: [] };
  for (const search of remembered) {
    if (games.searches.some((waiting) => sameSearch(waiting, search))) continue;
    // Both times are of the server.
    const askedAt = search.endsAt - SEARCH_TTL_MS;
    // Whether a game, open or finished, can be the one this search found.
    const fits = (game: OpenGameItem | FinishedGameItem, startedAt: number): boolean =>
      game.pace === 'relaxed' &&
      !game.bot &&
      !search.seen?.includes(game.gameId) &&
      startedAt >= askedAt &&
      sameSearch(search, game) &&
      sentInvite(playerId, game.gameId) === null;
    const matches = games.open.filter(
      (game) => game.waits === undefined && fits(game, game.openedAt),
    );
    const unseen = matches.find((game) => !hasOpened(playerId, game.gameId));
    if (unseen) {
      followed.found.push({ search, game: unseen });
      followed.kept.push(search);
    } else if (
      matches.length === 0 &&
      !games.finished.some((game) => fits(game, game.startedAt ?? 0)) &&
      now >= search.endsAt
    ) {
      followed.missed.push(search);
      followed.kept.push(search);
    }
  }
  return followed;
}
