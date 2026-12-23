// The end of an invite to a game by one of its two players. The waiting room
// decides.

import type { Env } from './env.js';
import type { EndInviteBody } from './room.js';

/** Ends the invite of the game for `playerId`, who declines it or takes it
 *  back: 204, 404 when there is no such invite for them, or 503 when D1 fails. */
export async function endInvite(env: Env, gameId: string, playerId: string): Promise<Response> {
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const body: EndInviteBody = { playerId };
  const response = await env.GAME_ROOM.get(id).fetch('https://room/end-invite', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  // A copy: the headers of a fetched response cannot change.
  return new Response(response.body, response);
}
