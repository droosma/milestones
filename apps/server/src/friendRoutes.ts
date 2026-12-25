// The friend routes: asking the other player of a game, and the friends and
// requests of the signed-in player. No reply holds the id of another player.

import type { FriendAsked, FriendState, MyFriends } from '@milestones/protocol';

import type { Env } from './env.js';
import { acceptFriend, askFriend, friendStatus, listFriends, removeFriend } from './friends.js';
import { savedOpponent } from './games.js';
import { type Player, getPlayer } from './players.js';
import { friendPresence } from './presence.js';
import { notify } from './push.js';
import type { OpponentBody } from './room.js';

const notFound = () => new Response('Not found', { status: 404 });

/** The other player of the game: from the saved game, which outlives its room,
 *  else from the room. Null when their account is gone, undefined when the
 *  player has no seat in a dealt game of that id. `seat` picks the player of a
 *  group; a game of two takes none. */
export async function opponentOf(
  env: Env,
  gameId: string,
  playerId: string,
  seat?: number,
): Promise<string | null | undefined> {
  const saved = await savedOpponent(env.DB, gameId, playerId, seat);
  if (saved !== undefined) return saved;
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return undefined;
  }
  const body: OpponentBody = { playerId, ...(seat !== undefined && { seat }) };
  const response = await env.GAME_ROOM.get(id).fetch('https://room/opponent', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return response.ok ? (await response.json<{ opponentId: string }>()).opponentId : undefined;
}

/** `POST /api/games/:id/friend`: asks the other player of the game. */
export async function postGameFriend(
  env: Env,
  gameId: string,
  player: Player,
  ctx: ExecutionContext,
  seat?: number,
): Promise<Response> {
  const opponentId = await opponentOf(env, gameId, player.id, seat);
  if (opponentId === undefined) return notFound();
  if (opponentId === null || !(await getPlayer(env.DB, opponentId))) {
    return Response.json({ error: 'player-gone' }, { status: 409 });
  }
  const result = await askFriend(env.DB, player.id, opponentId, Date.now(), (friendshipId) => {
    ctx.waitUntil(notify(env, opponentId, { kind: 'friend', from: player.name, friendshipId }));
  });
  if (result === 'blocked') return Response.json({ error: 'blocked' }, { status: 409 });
  return typeof result === 'string'
    ? Response.json({ friend: result } satisfies FriendAsked)
    : Response.json(result, { status: 409 });
}

/** `GET /api/games/:id/friend`: what the player and the other one are. */
export async function getGameFriend(
  env: Env,
  gameId: string,
  player: Player,
  seat?: number,
): Promise<Response> {
  const opponentId = await opponentOf(env, gameId, player.id, seat);
  if (!opponentId || !(await getPlayer(env.DB, opponentId))) return notFound();
  const friend = await friendStatus(env.DB, player.id, opponentId);
  return Response.json({ friend } satisfies FriendState);
}

/** `GET /api/me/friends`. */
export async function getMyFriends(env: Env, player: Player): Promise<Response> {
  const [{ friends, requests }, states] = await Promise.all([
    listFriends(env.DB, player.id),
    friendPresence(env, player.id, Date.now()),
  ]);
  const marked = friends.map((friend) => {
    const presence = states.get(friend.id);
    return presence ? { ...friend, presence } : friend;
  });
  // Online first; the sort is stable, so each part stays by name.
  marked.sort((a, b) => Number(states.has(b.id)) - Number(states.has(a.id)));
  return Response.json({ friends: marked, requests } satisfies MyFriends, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

/** `POST /api/me/friends/:id` accepts; `DELETE` declines a request or ends a
 *  friendship. */
export async function answerFriend(
  env: Env,
  id: string,
  player: Player,
  accept: boolean,
): Promise<Response> {
  const done = new Response(null, { status: 204 });
  if (!accept) {
    return (await removeFriend(env.DB, id, player.id)) ? done : notFound();
  }
  const refused = await acceptFriend(env.DB, id, player.id);
  if (refused === 'not-found') return notFound();
  return refused ? Response.json(refused, { status: 409 }) : done;
}
