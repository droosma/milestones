// The games this tab knows to be against somebody a search found, so that the
// page before the table never asks to send anybody a link.

const key = (gameId: string): string => `milestones.found.${gameId}`;

/** `name`: whom the search found; empty while only the game is known. */
export function rememberFound(gameId: string, name: string): void {
  try {
    sessionStorage.setItem(key(gameId), name);
  } catch {
    // Blocked storage: the page waits for the server to say whom.
  }
}

/** The name as `rememberFound` got it, or null for any other game. */
export function foundOpponent(gameId: string): string | null {
  try {
    return sessionStorage.getItem(key(gameId));
  } catch {
    return null;
  }
}
