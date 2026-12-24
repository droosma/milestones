// The answers to an invite to a game: a friend accepts a relaxed one, and
// either player ends one. The waiting room decides.

import type { Env } from './env.js';
import type { Player } from './players.js';
import type { AcceptInviteBody, EndInviteBody } from './room.js';

/** Hands `body` to the room of the game at `path`; 404 for a malformed id. */
async function askRoom(env: Env, gameId: string, path: string, body: unknown): Promise<Response> {
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const response = await env.GAME_ROOM.get(id).fetch(`https://room/${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  // A copy: the headers of a fetched response cannot change.
  return new Response(response.body, response);
}

/** Accepts the relaxed invite of the game for the player, which deals it: 200
 *  with the game id, 404 when there is no such invite for them, 409 at the
 *  limit of open games, or 503 when D1 fails. */
export function acceptInvite(env: Env, gameId: string, { id, name }: Player): Promise<Response> {
  const body: AcceptInviteBody = { playerId: id, name };
  return askRoom(env, gameId, 'accept-invite', body);
}

/** Ends the invite of the game for the player, who declines it or takes it
 *  back, or their waiting relaxed link: 204, 404 when there is nothing of
 *  theirs to end, or 503 when D1 fails. */
export function endInvite(env: Env, gameId: string, { id }: { id: string }): Promise<Response> {
  const body: EndInviteBody = { playerId: id };
  return askRoom(env, gameId, 'end-invite', body);
}
