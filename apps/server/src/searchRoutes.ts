// The routes of the search for an opponent and of the blocked players. No reply
// holds the id of a player.

import { PROFILES, type ProfileId } from '@milestones/engine';
import { BlockRequest, type MyBlocks, SearchRequest, type SearchReply } from '@milestones/protocol';

import { addBlock, listBlocks, removeBlock, removeBlockById } from './blocks.js';
import { SEARCH_TTL_MS } from './clock.js';
import type { Env } from './env.js';
import { opponentOf } from './friendRoutes.js';
import { endInvite } from './inviteRoutes.js';
import { openMatch, wakeMatchmaker } from './matchmaker.js';
import { type Player, getPlayer } from './players.js';
import { STRUCK_WAIT_MS, type SearchKey, isStruck, startSearch, stopSearch } from './searches.js';

const badRequest = () => new Response('Bad request', { status: 400 });
const notFound = () => new Response('Not found', { status: 404 });
const unavailable = () => Response.json({ error: 'unavailable' }, { status: 503 });
const done = () => new Response(null, { status: 204 });

async function keyOf(request: Request, { id }: Player) {
  const body = SearchRequest.safeParse(await request.json().catch(() => undefined));
  if (!body.success || !Object.hasOwn(PROFILES, body.data.mode)) return null;
  const mode: ProfileId = body.data.mode;
  return { playerId: id, mode, race: body.data.race === true };
}

/** `POST /api/search`: the game when somebody was waiting, else the player
 *  waits. */
export async function postSearch(
  request: Request,
  env: Env,
  player: Player,
  ctx: ExecutionContext,
): Promise<Response> {
  const key = await keyOf(request, player);
  if (key === null) return badRequest();
  // A client that leaves cancels the request: the match and its room must not
  // stop half way.
  const work = searchFor(env, player, ctx, key);
  ctx.waitUntil(work);
  return work;
}

async function searchFor(
  env: Env,
  player: Player,
  ctx: ExecutionContext,
  key: SearchKey,
): Promise<Response> {
  const id = env.GAME_ROOM.newUniqueId();
  const gameId = id.toString();
  const now = Date.now();
  let result: Awaited<ReturnType<typeof startSearch>>;
  try {
    const struck = await isStruck(env.DB, player.id);
    result = await startSearch(env.DB, key, struck, gameId, now);
  } catch (error) {
    console.error('could not search', error);
    return unavailable();
  }
  if (result === 'too-many') {
    return Response.json({ error: 'too-many-games' }, { status: 409 });
  }
  if ('match' in result) {
    const asker = { playerId: player.id, now };
    if (!(await openMatch(env, ctx, id, key, result.match, asker))) return unavailable();
    return Response.json({ state: 'matched', gameId } satisfies SearchReply, { status: 201 });
  }
  const { askedAt, struck } = result.waiting;
  if (struck) await wakeMatchmaker(env, askedAt + STRUCK_WAIT_MS);
  const reply: SearchReply = { state: 'waiting', endsAt: askedAt + SEARCH_TTL_MS };
  return Response.json(reply, { status: 202 });
}

/** `DELETE /api/search`: 404 when the player has no such search, also once it
 *  found a game. */
export async function deleteSearch(request: Request, env: Env, player: Player): Promise<Response> {
  const key = await keyOf(request, player);
  if (key === null) return badRequest();
  return (await stopSearch(env.DB, key, Date.now())) ? done() : notFound();
}

/** `POST /api/me/blocks` blocks the other player of a game; `DELETE` takes it
 *  back. */
export async function changeBlock(
  request: Request,
  env: Env,
  player: Player,
  block: boolean,
): Promise<Response> {
  const body = BlockRequest.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return badRequest();
  const opponentId = await opponentOf(env, body.data.gameId, player.id, body.data.seat);
  if (opponentId === undefined) return notFound();
  if (opponentId === null || !(await getPlayer(env.DB, opponentId))) {
    return Response.json({ error: 'player-gone' }, { status: 409 });
  }
  if (!block) {
    await removeBlock(env.DB, player.id, opponentId);
    // The two may both be waiting.
    await wakeMatchmaker(env, Date.now());
    return done();
  }
  if (!(await addBlock(env.DB, player.id, opponentId, Date.now()))) {
    return Response.json({ error: 'too-many-blocks' }, { status: 409 });
  }
  // An invite between the two ends like a No, or as taken back.
  const { results } = await env.DB.prepare(
    `SELECT game_id AS gameId FROM game_invites
     WHERE (asker_id = ?1 AND asked_id = ?2) OR (asker_id = ?2 AND asked_id = ?1)`,
  )
    .bind(player.id, opponentId)
    .all<{ gameId: string }>();
  for (const { gameId } of results) {
    if ((await endInvite(env, gameId, player)).status === 503) return unavailable();
  }
  return done();
}

/** `GET /api/me/blocks`. */
export async function getMyBlocks(env: Env, player: Player): Promise<Response> {
  const blocks = await listBlocks(env.DB, player.id);
  return Response.json({ blocks } satisfies MyBlocks, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

/** `DELETE /api/me/blocks/:id`. */
export async function deleteBlock(env: Env, id: string, player: Player): Promise<Response> {
  if (!(await removeBlockById(env.DB, player.id, id))) return notFound();
  // The two may both be waiting.
  await wakeMatchmaker(env, Date.now());
  return done();
}
