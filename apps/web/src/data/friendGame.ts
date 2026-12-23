// A game with a friend: the name rule of a display name, and the request that
// creates a game on the server.

import type { ProfileId } from '@milestones/engine';
import { PlayerName } from '@milestones/protocol';

import { apiUrl, isSignedOut } from './api';

/** What a player at the limit of open games reads. */
export const TOO_MANY_GAMES = 'You already have 5 open games. Finish one first.';

/** The name as the server takes it (1 to 20 characters, trimmed), or null. */
export function validName(name: string): string | null {
  const parsed = PlayerName.safeParse(name);
  return parsed.success ? parsed.data : null;
}

export type CreateResult =
  { ok: true; gameId: string } | { ok: false; reason: 'signed-out' | 'too-many-games' | 'failed' };

/** Creates a game with the signed-in player in the first seat. */
export async function createGame(mode: ProfileId): Promise<CreateResult> {
  try {
    const response = await fetch(apiUrl('/api/games'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (isSignedOut(response)) {
      return { ok: false, reason: 'signed-out' };
    }
    if (!response.ok) {
      return { ok: false, reason: response.status === 409 ? 'too-many-games' : 'failed' };
    }
    const { gameId } = (await response.json()) as { gameId: string };
    return { ok: true, gameId };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
