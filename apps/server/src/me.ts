// The signed-in player: `/api/me`, their stats and games, signing out
// and deleting the account.

import { type MyGames, PlayerName } from '@milestones/protocol';
import { z } from 'zod';

import type { Env } from './env.js';
import { listInviteItems, listInvitedGameIds } from './gameInvites.js';
import { listFriendRequests } from './friends.js';
import { listFinishedGames, listStatsRows } from './games.js';
import { endInvite } from './inviteRoutes.js';
import { listOpenGameItems, listOpenGames } from './openGames.js';
import { type Player, deletePlayer, renamePlayer } from './players.js';
import { VISIBLE_HEADER, setShowOnline, signOfLife } from './presence.js';
import { listRematchItems } from './rematchInvites.js';
import { listSearches } from './searches.js';
import { endSession } from './sessions.js';
import { computeStats } from './stats.js';

/** The body of `PATCH /api/me`: one of the two. */
const Change = z.union([
  z.strictObject({ name: PlayerName }),
  z.strictObject({ showOnline: z.boolean() }),
]);

/** An answer about the player, which no cache may keep. */
const uncached = (body: unknown) =>
  Response.json(body, { headers: { 'Cache-Control': 'no-store' } });

/** The player is gone, so nobody is signed in. */
const gone = () => new Response('Unauthorized', { status: 401 });

/** The answer of `GET /api/me` and of `PATCH /api/me`. */
export function getMe({ id, name, nameChosen, createdAt, showOnline }: Player): Response {
  return uncached({ id, name, nameChosen, createdAt, showOnline });
}

/** `GET /api/me/stats`: the `PlayerStats` of the player. */
export async function getMyStats(env: Env, player: Player): Promise<Response> {
  return uncached(computeStats(await listStatsRows(env.DB, player.id)));
}

/** `GET /api/me/games`: the open games, the searches, the last finished ones and
 *  the rematch requests, friend requests and invites that wait for this player. From a
 *  visible page it is a sign of life too. */
export async function getMyGames(request: Request, env: Env, player: Player): Promise<Response> {
  if (request.headers.has(VISIBLE_HEADER)) {
    try {
      await signOfLife(env.DB, player.id, Date.now());
    } catch (error) {
      // The games still load.
      console.error('could not store the sign of life', error);
    }
  }
  const [open, finished, rematches, friendRequests, invites] = await Promise.all([
    listOpenGameItems(env.DB, player.id, Date.now()),
    listFinishedGames(env.DB, player.id),
    listRematchItems(env.DB, player.id, Date.now()),
    listFriendRequests(env.DB, player.id),
    listInviteItems(env.DB, player.id, Date.now()),
  ]);
  // After the games: a search that still waits now did not open any of them,
  // which the web app relies on.
  const searches = await listSearches(env.DB, player.id, Date.now());
  const games = { open, finished, rematches, friendRequests, invites, searches };
  return uncached(games satisfies MyGames);
}

/** `PATCH /api/me`: the player chooses a name, or whether friends see that
 *  they are online. */
export async function patchMe(request: Request, env: Env, player: Player): Promise<Response> {
  const body = Change.safeParse(await request.json().catch(() => undefined));
  if (!body.success) {
    return new Response('Bad request', { status: 400 });
  }
  if ('showOnline' in body.data) {
    const { showOnline } = body.data;
    const stored = await setShowOnline(env.DB, player.id, showOnline);
    return stored ? getMe({ ...player, showOnline }) : gone();
  }
  const renamed = await renamePlayer(env.DB, player.id, body.data.name);
  return renamed ? getMe(renamed) : gone();
}

/** `DELETE /api/me`: removes the account. An open game must end first, so that
 *  no running game loses a player. */
export async function deleteMe(request: Request, env: Env, player: Player): Promise<Response> {
  const open = await listOpenGames(env.DB, player.id, Date.now());
  if (open.length > 0) {
    return Response.json({ error: 'open-games' }, { status: 409 });
  }
  // The games that wait for this player end first, so that none stays behind.
  for (const gameId of await listInvitedGameIds(env.DB, player.id)) {
    if ((await endInvite(env, gameId, player)).status === 503) {
      return Response.json({ error: 'unavailable' }, { status: 503 });
    }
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
