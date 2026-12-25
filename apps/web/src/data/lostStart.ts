// A start of a game whose answer got lost may still have arrived. Before the
// next start the list of games is loaded again, so that no second game is made
// without the player knowing.

import type { ProfileId } from '@milestones/engine';
import type { MyGames, SearchItem } from '@milestones/protocol';

import { CHANGE_LIMIT_MS, isNoAnswer } from './api';
import { sameSearch } from './search';

/** What a player reads when the last start may have made a game or a search. */
export const MAY_HAVE_MADE =
  'Your last try may have made a game or a search: look in My games. Tap again to go on.';

type Games = { games(): Promise<MyGames | null> };

type Search = { mode: ProfileId; race?: boolean | undefined };

/** What one list of games holds. */
type Listed = { games: Set<string>; searches: Set<string> };

/** The last list, per client. */
const listed = new WeakMap<Games, Listed>();
/** Set after a lost answer: what was listed before that start, if anything was. */
const lost = new WeakMap<Games, { before: Listed | undefined }>();
/** The games the player has seen here: none of them is one they do not know of. */
const opened = new Set<string>();

const searchId = ({ mode, race, endsAt }: SearchItem): string =>
  `${mode}:${race === true}:${endsAt}`;

export function rememberListed(client: Games, { open, finished, searches }: MyGames): void {
  listed.set(client, {
    games: new Set([...open, ...finished].map(({ gameId }) => gameId)),
    searches: new Set(searches.map(searchId)),
  });
}

export function noteOpened(gameId: string): void {
  opened.add(gameId);
}

/** Whether the list holds a game or a search that the player may not know of.
 *  Without a list from before, each one can be it. Asking again for a search
 *  that waits makes no second one, so that search does not count. */
function mayHaveMade(
  { open, searches }: MyGames,
  before: Listed | undefined,
  asked: Search | undefined,
): boolean {
  return (
    open.some(({ gameId }) => !before?.games.has(gameId) && !opened.has(gameId)) ||
    searches.some(
      (search) =>
        !before?.searches.has(searchId(search)) &&
        !(asked && sameSearch(search, asked)),
    )
  );
}

type Stopped = {
  ok: false;
  reason: 'signed-out' | 'no-answer' | 'failed' | 'may-have-made';
};

/** The answer of `start`, or `no-answer` once `ms` have passed. */
async function within<T>(start: Promise<T>, ms: number): Promise<T | Stopped> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<Stopped>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, reason: 'no-answer' }), ms);
  });
  try {
    return await Promise.race([start, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs `start`, unless the last start got no answer and the list of games now
 *  holds something that was not there before it, or cannot be loaded. The list
 *  and the start then share the limit of one change. `asked`: the search that
 *  `start` asks for. */
export async function guardedStart<T extends { ok: true } | { ok: false; reason: string }>(
  client: Games,
  start: () => Promise<T>,
  asked?: Search,
): Promise<T | Stopped> {
  const doubt = lost.get(client);
  const until = Date.now() + CHANGE_LIMIT_MS;
  if (doubt) {
    let games: MyGames | null;
    try {
      games = await client.games();
    } catch (error) {
      return { ok: false, reason: isNoAnswer(error) ? 'no-answer' : 'failed' };
    }
    if (games === null) return { ok: false, reason: 'signed-out' };
    lost.delete(client);
    rememberListed(client, games);
    if (mayHaveMade(games, doubt.before, asked)) return { ok: false, reason: 'may-have-made' };
  }
  const before = listed.get(client);
  const result = await (doubt ? within(start(), until - Date.now()) : start());
  if (!result.ok && result.reason === 'no-answer') lost.set(client, { before });
  return result;
}
