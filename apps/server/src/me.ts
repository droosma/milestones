// The signed-in player: `/api/me`, their stats and games, signing out
// and deleting the account.

import { type MyGames, PlayerName } from '@milestones/protocol';
import { z } from 'zod';

import type { Env } from './env.js';
import { listFriendRequests } from './friends.js';
import { listFinishedGames, listStatsRows } from './games.js';
import { listOpenGameItems, listOpenGames } from './openGames.js';
import { type Player, deletePlayer, renamePlayer } from './players.js';
import { listRematchItems } from './rematchInvites.js';
import { endSession } from './sessions.js';
import { computeStats } from './stats.js';

/** The body of `PATCH /api/me`. */
const Rename = z.object({ name: PlayerName });

/** An answer about the player, which no cache may keep. */
const uncached = (body: unknown) =>
  Response.json(body, { headers: { 'Cache-Control': 'no-store' } });

/** The answer of `GET /api/me` and of `PATCH /api/me`. */
export function getMe({ id, name, nameChosen, createdAt }: Player): Response {
  return uncached({ id, name, nameChosen, createdAt });
}

/** `GET /api/me/stats`: the `PlayerStats` of the player. */
export async function getMyStats(env: Env, player: Player): Promise<Response> {
  return uncached(computeStats(await listStatsRows(env.DB, player.id)));
}

/** `GET /api/me/games`: the open games, the last finished ones and the rematch
 *  and friend requests that wait for this player. */
export async function getMyGames(env: Env, player: Player): Promise<Response> {
  const [open, finished, rematches, friendRequests] = await Promise.all([
    listOpenGameItems(env.DB, player.id, Date.now()),
    listFinishedGames(env.DB, player.id),
    listRematchItems(env.DB, player.id, Date.now()),
    listFriendRequests(env.DB, player.id),
  ]);
  return uncached({ open, finished, rematches, friendRequests } satisfies MyGames);
}

/** `PATCH /api/me`: the player chooses a name. */
export async function patchMe(request: Request, env: Env, player: Player): Promise<Response> {
  const body = Rename.safeParse(await request.json().catch(() => undefined));
  if (!body.success) {
    return new Response('Bad request', { status: 400 });
  }
  const renamed = await renamePlayer(env.DB, player.id, body.data.name);
  // Null: the player is gone, so nobody is signed in.
  return renamed ? getMe(renamed) : new Response('Unauthorized', { status: 401 });
}

/** `DELETE /api/me`: removes the account. An open game must end first, so that
 *  no running game loses a player. */
export async function deleteMe(request: Request, env: Env, player: Player): Promise<Response> {
  const open = await listOpenGames(env.DB, player.id, Date.now());
  if (open.length > 0) {
    return Response.json({ error: 'open-games' }, { status: 409 });
  }
  await deletePlayer(env.DB, player.id);
  // The sessions are gone with the player; this clears the cookie.
  return signOut(request, env);
}

/** `POST /api/auth/signout`: ends the session, if there is one. */
export async function signOut(request: Request, env: Env): Promise<Response> {
  const { setCookie } = await endSession(env.DB, request);
  return new Response(null, { status: 204, headers: { 'Set-Cookie': setCookie } });
}
