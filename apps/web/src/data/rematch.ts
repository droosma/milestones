// Rematch requests outside the finished game: the answers to a request, and
// what this browser remembers to say that the other player accepted yours.

import type { MyGames, OpenGameItem } from '@milestones/protocol';

import { apiUrl, isSignedOut } from './api';

export type AcceptResult =
  | { ok: true; gameId: string }
  | { ok: false; reason: 'signed-out' | 'over' | 'failed' }
  | { ok: false; reason: 'too-many-games' | 'player-gone'; player: 'you' | 'opponent' };

export type DeclineResult = 'declined' | 'signed-out' | 'failed';

const path = (gameId: string): string => apiUrl(`/api/games/${gameId}/rematch`);

/** Accepts the request of the finished game `gameId`. */
export async function acceptRematch(gameId: string): Promise<AcceptResult> {
  try {
    const response = await fetch(path(gameId), { method: 'POST' });
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 404) return { ok: false, reason: 'over' };
    if (response.status === 409) {
      const { error, player } = (await response.json()) as {
        error: 'too-many-games' | 'player-gone';
        player: 'you' | 'opponent';
      };
      return { ok: false, reason: error, player };
    }
    if (!response.ok) return { ok: false, reason: 'failed' };
    const { gameId: next } = (await response.json()) as { gameId: string };
    return { ok: true, gameId: next };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** Declines it. A request that is over already counts as declined. */
export async function declineRematch(gameId: string): Promise<DeclineResult> {
  try {
    const response = await fetch(path(gameId), { method: 'DELETE' });
    if (isSignedOut(response)) return 'signed-out';
    return response.ok || response.status === 404 ? 'declined' : 'failed';
  } catch {
    return 'failed';
  }
}

/** A request lives 10 minutes, and so does the new game until both joined. */
const ASKED_TTL_MS = 20 * 60 * 1000;
const OPENED_KEPT = 20;

type Memory = {
  /** The finished games this player asked a rematch of. */
  asked: { gameId: string; at: number }[];
  /** The games this player had on screen. */
  opened: string[];
};

// The prefix lets a sign-out clear it.
const key = (playerId: string): string => `milestones.rematch.${playerId}`;

function read(playerId: string): Memory {
  try {
    const stored = JSON.parse(localStorage.getItem(key(playerId)) ?? '{}') as Partial<Memory>;
    return { asked: stored.asked ?? [], opened: stored.opened ?? [] };
  } catch {
    return { asked: [], opened: [] };
  }
}

function write(playerId: string, memory: Memory): void {
  try {
    localStorage.setItem(key(playerId), JSON.stringify(memory));
  } catch {
    // Without storage, only the "ready for the rematch" notice is missing.
  }
}

/** Remembers that the player asked a rematch of the finished game `gameId`. */
export function rememberAsked(playerId: string, gameId: string): void {
  const { asked, opened } = read(playerId);
  const now = Date.now();
  const kept = asked.filter((ask) => ask.gameId !== gameId && ask.at > now - ASKED_TTL_MS);
  write(playerId, { asked: [...kept, { gameId, at: now }], opened });
}

/** Remembers that the player saw the deal of the game `gameId`. */
export function rememberOpened(playerId: string, gameId: string): void {
  const { asked, opened } = read(playerId);
  const others = opened.filter((id) => id !== gameId);
  write(playerId, { asked, opened: [...others, gameId].slice(-OPENED_KEPT) });
}

/** Whether the player saw the deal of the game `gameId`. */
export const hasOpened = (playerId: string, gameId: string): boolean =>
  read(playerId).opened.includes(gameId);

/** The open games that are a rematch the player asked for and has not seen: a
 *  game against the same opponent, in the same mode and race option, opened after the end of
 *  the finished game. Both times are of the server. */
export function readyRematches(playerId: string, games: MyGames): OpenGameItem[] {
  const { asked, opened } = read(playerId);
  const now = Date.now();
  const finished = games.finished.filter((game) =>
    asked.some((ask) => ask.gameId === game.gameId && ask.at > now - ASKED_TTL_MS),
  );
  return games.open.filter(
    (game) =>
      !opened.includes(game.gameId) &&
      finished.some(
        (done) =>
          done.opponent !== null &&
          done.opponent === game.opponent &&
          done.mode === game.mode &&
          done.race === game.race &&
          game.openedAt >= done.endedAt,
      ),
  );
}
