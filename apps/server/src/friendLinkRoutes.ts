// The routes of the friend link: making and stopping the own ones, and opening
// and accepting that of another player. No reply holds the id of a player.

import { FriendLinkCode, type FriendLinkStatus, type FriendLinkView } from '@milestones/protocol';

import type { Env } from './env.js';
import {
  findFriendLink,
  friendLinkEndsAt,
  makeFriendLink,
  stopFriendLinks,
} from './friendLinks.js';
import { areFriends, befriendByLink, friendLimit } from './friends.js';
import type { Player } from './players.js';
import { notify } from './push.js';

const uncached = (body: unknown) =>
  Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
const refused = (status: number, body: object) => Response.json(body, { status });

/** `GET /api/me/friend-link`. */
export async function getFriendLink(env: Env, player: Player): Promise<Response> {
  const endsAt = await friendLinkEndsAt(env.DB, player.id, Date.now());
  return uncached({ endsAt } satisfies FriendLinkStatus);
}

/** `POST /api/me/friend-link`: the link to share. */
export async function postFriendLink(
  request: Request,
  env: Env,
  player: Player,
): Promise<Response> {
  const body = FriendLinkCode.partial().safeParse(await request.json().catch(() => ({})));
  if (!body.success) return new Response('Bad request', { status: 400 });
  return uncached(await makeFriendLink(env.DB, player.id, body.data.code, Date.now()));
}

/** `DELETE /api/me/friend-link`: stops every link of the player at once. */
export async function deleteFriendLink(env: Env, player: Player): Promise<Response> {
  await stopFriendLinks(env.DB, player.id);
  return new Response(null, { status: 204 });
}

/** The link of the code in the body, or the answer that says why not. */
async function linkOf(request: Request, env: Env, player: Player) {
  const body = FriendLinkCode.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return new Response('Bad request', { status: 400 });
  const link = await findFriendLink(env.DB, player.id, body.data.code, Date.now());
  if (link === 'limited') return refused(429, { error: 'too-many-tries' });
  return link === 'not-found' ? new Response('Not found', { status: 404 }) : link;
}

/** `POST /api/friend-link/open`: what the page behind the link shows. A POST,
 *  so that the code is in no address. */
export async function openFriendLink(
  request: Request,
  env: Env,
  player: Player,
): Promise<Response> {
  const link = await linkOf(request, env, player);
  if (link instanceof Response) return link;
  const { ownerId, name } = link;
  if (ownerId === player.id) return uncached({ state: 'own' } satisfies FriendLinkView);
  if (await areFriends(env.DB, player.id, ownerId)) {
    return uncached({ state: 'friends', name } satisfies FriendLinkView);
  }
  const limit = await friendLimit(env.DB, player.id, ownerId);
  const view: FriendLinkView = limit
    ? { state: 'full', name, player: limit.player }
    : { state: 'ask', name };
  return uncached(view);
}

/** `POST /api/friend-link/accept`: the two are friends at once. */
export async function acceptFriendLink(
  request: Request,
  env: Env,
  player: Player,
  ctx: ExecutionContext,
): Promise<Response> {
  const link = await linkOf(request, env, player);
  if (link instanceof Response) return link;
  const { ownerId, codeHash } = link;
  if (ownerId === player.id) return refused(409, { error: 'own-link' });
  const result = await befriendByLink(env.DB, ownerId, player.id, codeHash, Date.now());
  if (result === 'gone') return new Response('Not found', { status: 404 });
  if (result === 'already-friends') return refused(409, { error: result });
  if ('error' in result) return refused(409, result);
  const { friendshipId } = result;
  ctx.waitUntil(notify(env, ownerId, { kind: 'friend-accepted', from: player.name, friendshipId }));
  return new Response(null, { status: 204 });
}
