// A start of a game whose answer got lost may still have arrived. Before the
// next start the list of games is loaded again, so that no second game is made
// without the player knowing.

import type { MyGames } from '@milestones/protocol';

/** What a player reads when the last start may have made a game. */
export const MAY_HAVE_MADE =
  'Your last try may have made a game: look in My games. Tap again to make another one.';

type Games = { games(): Promise<MyGames | null> };

/** The ids of the games of the last list, per client. */
const listed = new WeakMap<Games, Set<string>>();
/** Set after a lost answer: the games listed before that start, if any were. */
const lost = new WeakMap<Games, { before: Set<string> | undefined }>();

export function rememberListed(client: Games, { open, finished }: MyGames): void {
  listed.set(client, new Set([...open, ...finished].map(({ gameId }) => gameId)));
}

type Stopped = { ok: false; reason: 'signed-out' | 'no-answer' | 'may-have-made' };

/** Runs `start`, unless the last start got no answer and the list of games now
 *  holds a game that was not there before it, or cannot be loaded. */
export async function guardedStart<T extends { ok: true } | { ok: false; reason: string }>(
  client: Games,
  start: () => Promise<T>,
): Promise<T | Stopped> {
  const doubt = lost.get(client);
  if (doubt) {
    const games = await client.games().catch(() => undefined);
    if (games === null) return { ok: false, reason: 'signed-out' };
    if (games === undefined) return { ok: false, reason: 'no-answer' };
    lost.delete(client);
    rememberListed(client, games);
    // Without a list from before, every open game can be the one.
    if (games.open.some(({ gameId }) => !doubt.before?.has(gameId))) {
      return { ok: false, reason: 'may-have-made' };
    }
  }
  const before = listed.get(client);
  const result = await start();
  if (!result.ok && result.reason === 'no-answer') lost.set(client, { before });
  return result;
}
