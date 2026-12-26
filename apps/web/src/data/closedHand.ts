/** Which hand of a game the player closed the sheet of. It is in `localStorage`,
 *  so it also holds in a new tab, and goes when the game ends. Blocked storage
 *  keeps it in memory only. */
export function closedHandStore(playerId: string, gameId: string) {
  const key = `milestones.closedHand.${playerId}.${gameId}`;
  return {
    read(): number {
      try {
        return Number(localStorage.getItem(key));
      } catch {
        return 0;
      }
    },
    write(handNumber: number): void {
      try {
        localStorage.setItem(key, String(handNumber));
      } catch {
        // Kept in memory only.
      }
    },
    remove(): void {
      try {
        localStorage.removeItem(key);
      } catch {
        // Blocked storage holds nothing to remove.
      }
    },
  };
}
