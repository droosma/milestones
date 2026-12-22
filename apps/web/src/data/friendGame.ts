// A game with a friend: the display name of this browser, and the request that
// creates a game on the server.

import type { ProfileId } from '@milestones/engine';
import { Join } from '@milestones/protocol';

import { apiUrl } from './api';

const NAME_KEY = 'milestones.name';

/** The key of the seat token of one game in `sessionStorage`. */
export const tokenKey = (gameId: string): string => `milestones.token.${gameId}`;

/** The name as the server takes it (1 to 20 characters, trimmed), or null. */
export function validName(name: string): string | null {
  const parsed = Join.shape.name.safeParse(name);
  return parsed.success ? parsed.data : null;
}

/** The stored display name, or null when none is stored. */
export function loadName(): string | null {
  return validName(localStorage.getItem(NAME_KEY) ?? '');
}

export function saveName(name: string): void {
  localStorage.setItem(NAME_KEY, name);
}

/** Creates a game with the caller in the first seat and keeps the token of
 *  that seat. Returns the game id, or null when the server did not create it. */
export async function createGame(mode: ProfileId, name: string): Promise<string | null> {
  try {
    const response = await fetch(apiUrl('/api/games'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, name }),
    });
    if (!response.ok) {
      return null;
    }
    const { gameId, token } = (await response.json()) as { gameId: string; token: string };
    sessionStorage.setItem(tokenKey(gameId), token);
    return gameId;
  } catch {
    return null;
  }
}
