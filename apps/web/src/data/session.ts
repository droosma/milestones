// The token that proves your seat in a game, kept per tab in `sessionStorage`.
// The accounts goal swaps it for the sign-in cookie (DESIGN.md section 10).

const tokenKey = (gameId: string): string => `milestones.token.${gameId}`;

export const loadToken = (gameId: string): string | null =>
  sessionStorage.getItem(tokenKey(gameId));

export function saveToken(gameId: string, token: string): void {
  sessionStorage.setItem(tokenKey(gameId), token);
}

/** A rematch keeps the tokens of both seats, so the tab takes its own along. */
export function carryToken(fromGameId: string, toGameId: string): void {
  const token = loadToken(fromGameId);
  if (token !== null) {
    saveToken(toGameId, token);
  }
}
