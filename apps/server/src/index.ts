import { BOT_LEVELS, MAX_PLAYERS, MIN_PLAYERS, maxPlayersOf } from '@milestones/engine';
import { type AlreadyInvited, LiveSearchQuery, Mode, PlayerIndex } from '@milestones/protocol';
import { z } from 'zod';

import { devSignInAllowed, playerOf, sameOrigin } from './auth.js';
import type { Env } from './env.js';
import {
  acceptFriendLink,
  deleteFriendLink,
  deleteFriendLinks,
  getFriendLinks,
  openFriendLink,
  patchFriendLink,
  postFriendLink,
  postFriendLinkExtend,
  postOwnFriendLink,
} from './friendLinkRoutes.js';
import { answerFriend, getGameFriend, getMyFriends, postGameFriend } from './friendRoutes.js';
import { addGameInvite, removeGameInvite } from './gameInvites.js';
import { friendById } from './friends.js';
import { finishGoogle, startGoogle } from './google.js';
import { getHealth } from './health.js';
import { inviteTtlMs } from './clock.js';
import { acceptInvite, endInvite } from './inviteRoutes.js';
import { deleteMe, getMe, getMyGames, getMyStats, patchMe, signOut } from './me.js';
import { claimOpenGame, removeOpenGame } from './openGames.js';
import { type Player, getPlayer } from './players.js';
import { notify } from './push.js';
import { deletePush, getPushConfig, putPush } from './pushRoutes.js';
import { changeBlock, deleteBlock, deleteSearch, getMyBlocks, postSearch } from './searchRoutes.js';
import { serverGameOf } from './play.js';
import { GAME_OPTIONS } from './play/engine.js';
import type { AnswerBody, InitBody } from './room.js';
import type { Group } from './storage.js';

export { Matchmaker } from './matchmaker.js';
export { GameRoom } from './room.js';

/** The body of `POST /api/games`. */
const CreateGame = z.object({
  mode: Mode,
  /** The second seat is kept for the friend of this friendship. */
  friendshipId: z.string().optional(),
  /** The bot takes the second seat. */
  opponent: z.literal('bot').optional(),
  /** The level of the bot; Normal without one. */
  level: z.enum(BOT_LEVELS).optional(),
  /** `relaxed`, for a game with a person: turns of days. */
  pace: z.enum(['live', 'relaxed']).optional(),
  /** The first through all milestones wins, without penalty points. */
  race: z.boolean().optional(),
  /** Pile-up only: `false` makes a game without passing penalties on. */
  passOn: z.boolean().optional(),
  /** With 3 or more, a game for a group, which first has a waiting room. */
  seats: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS).optional(),
  /** Friends of a group to invite, by friendship. */
  friendshipIds: z
    .array(z.string())
    .max(MAX_PLAYERS - 1)
    .optional(),
  /** Seats of a group for the bot, by level. */
  bots: z
    .array(z.enum(BOT_LEVELS))
    .max(MAX_PLAYERS - 1)
    .optional(),
});

type CreateBody = z.infer<typeof CreateGame>;

/** Whether the fields of a new game fit together. */
function validGame({ mode, opponent, level, pace, friendshipId, ...body }: CreateBody): boolean {
  const { seats = MIN_PLAYERS, friendshipIds = [], bots = [] } = body;
  const others = friendshipIds.length + bots.length;
  const { options } = serverGameOf(mode);
  if (GAME_OPTIONS.some((option) => body[option] !== undefined && !options.includes(option))) {
    return false;
  }
  if (seats === MIN_PLAYERS) {
    return (
      others === 0 &&
      !(opponent && friendshipId !== undefined) &&
      !(level && !opponent) &&
      !(pace === 'relaxed' && opponent)
    );
  }
  return (
    !opponent &&
    !level &&
    friendshipId === undefined &&
    seats <= maxPlayersOf(mode) &&
    others < seats &&
    new Set(friendshipIds).size === friendshipIds.length
  );
}

const unavailable = () => Response.json({ error: 'unavailable' }, { status: 503 });

/** Removes what D1 holds of a game that was not created. */
async function forgetNewGame(env: Env, gameId: string): Promise<void> {
  try {
    await removeOpenGame(env.DB, gameId);
    await removeGameInvite(env.DB, gameId);
  } catch (error) {
    console.error('could not remove the new game', error);
  }
}

/** Creates the waiting room of a group, with the player in seat 0, and invites
 *  the friends. */
async function createGroup(
  env: Env,
  player: Player,
  ctx: ExecutionContext,
  { mode, seats, friendshipIds = [], bots = [], ...body }: CreateBody,
): Promise<Response> {
  const id = env.GAME_ROOM.newUniqueId();
  const gameId = id.toString();
  const pace = body.pace === 'relaxed' ? ('relaxed' as const) : undefined;
  const relaxed = pace === 'relaxed';
  const race = body.race ? (true as const) : undefined;
  const passOn = body.passOn === false ? (false as const) : undefined;
  const invited: Group['invited'] = [];
  for (const friendshipId of friendshipIds) {
    const friendId = await friendById(env.DB, friendshipId, player.id);
    const friend = friendId === null ? null : await getPlayer(env.DB, friendId);
    if (!friend) {
      return Response.json({ error: 'not-a-friend' }, { status: 404 });
    }
    invited.push({ playerId: friend.id, name: friend.name });
  }
  const openedAt = Date.now();
  try {
    const endsAt = relaxed ? openedAt + inviteTtlMs(pace) : undefined;
    const row = { gameId, playerId: player.id, mode, openedAt, relaxed, race, endsAt };
    if (!(await claimOpenGame(env.DB, row))) {
      return Response.json({ error: 'too-many-games' }, { status: 409 });
    }
    for (const { playerId: askedId } of invited) {
      const invite = { gameId, askerId: player.id, askedId, mode, askedAt: openedAt };
      const open = await addGameInvite(env.DB, { ...invite, relaxed, race });
      if (open !== null) {
        await forgetNewGame(env, gameId);
        const refused: AlreadyInvited = { error: 'already-invited', gameId: open };
        return Response.json(refused, { status: 409 });
      }
    }
  } catch (error) {
    console.error('could not add the group', error);
    await forgetNewGame(env, gameId);
    return unavailable();
  }
  const init: InitBody = {
    mode,
    seats: [{ playerId: player.id, name: player.name }],
    rematchOf: null,
    createdAt: openedAt,
    group: { size: seats!, invited, bots },
    ...(pace && { pace }),
    ...(race && { race }),
    ...(passOn === false && { passOn }),
  };
  try {
    const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify(init),
    });
    if (response.ok) {
      const from = player.name;
      for (const { playerId } of invited) {
        ctx.waitUntil(notify(env, playerId, { kind: 'invite', from, mode, race, gameId, pace }));
      }
      return Response.json({ gameId }, { status: 201 });
    }
  } catch (error) {
    console.error('could not set up the room', error);
  }
  await forgetNewGame(env, gameId);
  return new Response('Could not create the game', { status: 500 });
}

/** Creates a room with the player in seat 0, under the account name. With a
 *  friendship the second seat is kept for the friend, who is invited; with the
 *  bot as opponent the game starts at once. */
async function createGame(
  request: Request,
  env: Env,
  player: Player,
  ctx: ExecutionContext,
): Promise<Response> {
  const body = CreateGame.safeParse(await request.json().catch(() => undefined));
  if (!body.success || !validGame(body.data)) {
    return new Response('Bad request', { status: 400 });
  }
  if ((body.data.seats ?? MIN_PLAYERS) > MIN_PLAYERS) {
    return createGroup(env, player, ctx, body.data);
  }
  const id = env.GAME_ROOM.newUniqueId();
  const gameId = id.toString();
  const { mode, friendshipId, opponent } = body.data;
  const bot = opponent === 'bot' ? (true as const) : undefined;
  const level = bot && (body.data.level ?? 'normal');
  const relaxed = body.data.pace === 'relaxed';
  const pace = relaxed ? ('relaxed' as const) : undefined;
  const race = body.data.race ? (true as const) : undefined;
  const passOn = body.data.passOn === false ? (false as const) : undefined;
  let invitedId: string | null = null;
  if (friendshipId !== undefined) {
    invitedId = await friendById(env.DB, friendshipId, player.id);
    if (invitedId === null) {
      return Response.json({ error: 'not-a-friend' }, { status: 404 });
    }
  }
  // The place is taken before the room exists: no row, no room.
  const openedAt = Date.now();
  try {
    // A game that waits for a friend, or for whoever opens a relaxed link.
    const waits = invitedId !== null || relaxed;
    const endsAt = waits ? openedAt + inviteTtlMs(pace) : undefined;
    const host = { gameId, playerId: player.id, mode, openedAt };
    const row = { ...host, bot, level, relaxed, race, endsAt };
    if (!(await claimOpenGame(env.DB, row))) {
      return Response.json({ error: 'too-many-games' }, { status: 409 });
    }
  } catch (error) {
    console.error('could not add the open game', error);
    return unavailable();
  }
  if (invitedId !== null) {
    const askedAt = openedAt;
    const asked = { gameId, askerId: player.id, askedId: invitedId, mode, askedAt };
    const invite = { ...asked, relaxed, race };
    let openInvite: string | null;
    try {
      openInvite = await addGameInvite(env.DB, invite);
    } catch (error) {
      console.error('could not add the invite', error);
      await forgetNewGame(env, gameId);
      return unavailable();
    }
    if (openInvite !== null) {
      await forgetNewGame(env, gameId);
      const refused: AlreadyInvited = { error: 'already-invited', gameId: openInvite };
      return Response.json(refused, { status: 409 });
    }
  }
  const seat = { playerId: player.id, name: player.name };
  const init: InitBody = {
    mode,
    seats: [seat],
    rematchOf: null,
    ...(bot && { bot, level }),
    ...(invitedId !== null && { invitedId, createdAt: openedAt }),
    ...(pace && { pace }),
    ...(race && { race }),
    ...(passOn === false && { passOn }),
  };
  try {
    const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify(init),
    });
    if (response.ok) {
      if (invitedId !== null) {
        const from = player.name;
        ctx.waitUntil(notify(env, invitedId, { kind: 'invite', from, mode, race, gameId, pace }));
      }
      return Response.json({ gameId }, { status: 201 });
    }
  } catch (error) {
    console.error('could not set up the room', error);
  }
  await forgetNewGame(env, gameId);
  return new Response('Could not create the game', { status: 500 });
}

/** Hands the answer of the player to a rematch request to the finished room. */
async function answerRematch(
  env: Env,
  gameId: string,
  player: Player,
  accept: boolean,
): Promise<Response> {
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const body: AnswerBody = { playerId: player.id, accept };
  const response = await env.GAME_ROOM.get(id).fetch('https://room/rematch', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  // A copy: the headers of a fetched response cannot change.
  return new Response(response.body, response);
}

/** Hands the WebSocket upgrade of a signed-in player to the room with that id,
 *  and tells the room who the player is. */
async function openSocket(request: Request, env: Env, gameId: string): Promise<Response> {
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  // The room trusts these headers, so the client's own never reach it.
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) {
    if (name.startsWith('x-player-')) headers.delete(name);
  }
  const auth = await playerOf(request, env);
  if (auth === null) {
    return unauthorized();
  }
  headers.set('X-Player-Id', auth.player.id);
  // A header holds no text outside Latin-1.
  headers.set('X-Player-Name', encodeURIComponent(auth.player.name));
  const response = await env.GAME_ROOM.get(id).fetch(new Request(request, { headers }));
  return socketWithCookie(response, auth.setCookie);
}

/** Adds the renewed session cookie to the reply of a WebSocket upgrade. */
function socketWithCookie(response: Response, setCookie: string | null): Response {
  if (!setCookie) {
    return response;
  }
  // The headers of a fetched response cannot change.
  return new Response(null, {
    status: response.status,
    webSocket: response.webSocket,
    headers: { 'Set-Cookie': setCookie },
  });
}

/** Hands the WebSocket upgrade of a search for a live game to the matchmaker,
 *  and tells it who the player is. */
async function openSearch(request: Request, env: Env): Promise<Response> {
  const auth = await playerOf(request, env);
  if (auth === null) {
    return unauthorized();
  }
  const { searchParams, search } = new URL(request.url);
  if (!LiveSearchQuery.safeParse(Object.fromEntries(searchParams)).success) {
    return new Response('Bad request', { status: 400 });
  }
  const headers = { Upgrade: 'websocket', 'X-Player-Id': auth.player.id };
  const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('live'));
  const response = await stub.fetch(`https://matchmaker/live${search}`, { headers });
  return socketWithCookie(response, auth.setCookie);
}

const unauthorized = () => new Response('Unauthorized', { status: 401 });

/** Answers for the signed-in player, with 401 when there is none. */
async function forPlayer(
  request: Request,
  env: Env,
  answer: (player: Player) => Response | Promise<Response>,
): Promise<Response> {
  const auth = await playerOf(request, env);
  if (auth === null) {
    return unauthorized();
  }
  return withCookie(await answer(auth.player), auth.setCookie);
}

/** Adds the renewed session cookie to the response, when there is one and the
 *  answer sets none itself. */
function withCookie(response: Response, setCookie: string | null): Response {
  if (setCookie !== null && !response.headers.has('Set-Cookie')) {
    response.headers.append('Set-Cookie', setCookie);
  }
  return response;
}

const forbidden = () => new Response('Forbidden', { status: 403 });

/** `?seat=` names one player of a group; null when it is no seat at all. */
function seatParam(url: URL): z.infer<typeof PlayerIndex> | null | undefined {
  const seat = url.searchParams.get('seat');
  if (seat === null) return undefined;
  const parsed = PlayerIndex.safeParse(/^\d$/.test(seat) ? Number(seat) : null);
  return parsed.success ? parsed.data : null;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/api/health') {
      return getHealth(env);
    }
    if (request.method === 'GET' && pathname === '/api/auth/google/start') {
      return startGoogle(request, env);
    }
    if (request.method === 'GET' && pathname === '/api/auth/google/callback') {
      return finishGoogle(request, env);
    }
    if (request.method === 'POST' && pathname === '/api/games') {
      // The player first: a caller without one gets 401 from any origin.
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? createGame(request, env, player, ctx) : forbidden(),
      );
    }
    if (pathname === '/api/search' && (request.method === 'POST' || request.method === 'DELETE')) {
      return forPlayer(request, env, (player) => {
        if (!sameOrigin(request, env)) return forbidden();
        return request.method === 'POST'
          ? postSearch(request, env, player, ctx)
          : deleteSearch(request, env, player);
      });
    }
    if (
      request.method === 'GET' &&
      pathname === '/api/search/live' &&
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      return sameOrigin(request, env) ? openSearch(request, env) : forbidden();
    }
    if (
      pathname === '/api/me/blocks' &&
      (request.method === 'POST' || request.method === 'DELETE')
    ) {
      const block = request.method === 'POST';
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? changeBlock(request, env, player, block) : forbidden(),
      );
    }
    if (request.method === 'GET' && pathname === '/api/me/blocks') {
      return forPlayer(request, env, (player) => getMyBlocks(env, player));
    }
    const blockId = /^\/api\/me\/blocks\/([^/]+)$/.exec(pathname)?.[1];
    if (blockId !== undefined && request.method === 'DELETE') {
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? deleteBlock(env, blockId, player) : forbidden(),
      );
    }
    if (request.method === 'GET' && pathname === '/api/me') {
      return forPlayer(request, env, getMe);
    }
    if (request.method === 'GET' && pathname === '/api/me/stats') {
      return forPlayer(request, env, (player) => getMyStats(env, player));
    }
    if (request.method === 'GET' && pathname === '/api/me/games') {
      return forPlayer(request, env, (player) => getMyGames(request, env, player));
    }
    if (request.method === 'PATCH' && pathname === '/api/me') {
      if (!sameOrigin(request, env)) return forbidden();
      return forPlayer(request, env, (player) => patchMe(request, env, player));
    }
    if (request.method === 'DELETE' && pathname === '/api/me') {
      if (!sameOrigin(request, env)) return forbidden();
      return forPlayer(request, env, (player) => deleteMe(request, env, player));
    }
    if (request.method === 'GET' && pathname === '/api/push') {
      return getPushConfig(env);
    }
    if (pathname === '/api/me/push' && (request.method === 'PUT' || request.method === 'DELETE')) {
      const change = request.method === 'PUT' ? putPush : deletePush;
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? change(request, env, player) : forbidden(),
      );
    }
    if (request.method === 'GET' && pathname === '/api/auth/config') {
      return Response.json({ dev: devSignInAllowed(request, env) });
    }
    if (request.method === 'POST' && pathname === '/api/auth/signout') {
      return sameOrigin(request, env) ? signOut(request, env) : forbidden();
    }
    const rematchOf = /^\/api\/games\/([^/]+)\/rematch$/.exec(pathname)?.[1];
    if (rematchOf !== undefined && (request.method === 'POST' || request.method === 'DELETE')) {
      const accept = request.method === 'POST';
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? answerRematch(env, rematchOf, player, accept) : forbidden(),
      );
    }
    const inviteOf = /^\/api\/games\/([^/]+)\/invite$/.exec(pathname)?.[1];
    if (inviteOf !== undefined && (request.method === 'POST' || request.method === 'DELETE')) {
      const answer = request.method === 'POST' ? acceptInvite : endInvite;
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? answer(env, inviteOf, player) : forbidden(),
      );
    }
    const friendOfGame = /^\/api\/games\/([^/]+)\/friend$/.exec(pathname)?.[1];
    if (friendOfGame !== undefined && (request.method === 'GET' || request.method === 'POST')) {
      const seat = seatParam(new URL(request.url));
      return forPlayer(request, env, (player) => {
        const asks = request.method === 'POST';
        if (asks && !sameOrigin(request, env)) return forbidden();
        if (seat === null) return Response.json({ error: 'invalid-seat' }, { status: 400 });
        return asks
          ? postGameFriend(env, friendOfGame, player, ctx, seat)
          : getGameFriend(env, friendOfGame, player, seat);
      });
    }
    if (request.method === 'GET' && pathname === '/api/me/friends') {
      return forPlayer(request, env, (player) => getMyFriends(env, player));
    }
    const friendId = /^\/api\/me\/friends\/([^/]+)$/.exec(pathname)?.[1];
    if (friendId !== undefined && (request.method === 'POST' || request.method === 'DELETE')) {
      const accept = request.method === 'POST';
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? answerFriend(env, friendId, player, accept) : forbidden(),
      );
    }
    if (pathname === '/api/me/friend-links') {
      if (request.method === 'GET') {
        return forPlayer(request, env, (player) => getFriendLinks(env, player));
      }
      if (request.method === 'POST' || request.method === 'DELETE') {
        const answer = request.method === 'POST' ? postFriendLink : deleteFriendLinks;
        return forPlayer(request, env, (player) =>
          sameOrigin(request, env) ? answer(env, player) : forbidden(),
        );
      }
    }
    if (pathname === '/api/me/friend-links/own' && request.method === 'POST') {
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env) ? postOwnFriendLink(request, env, player) : forbidden(),
      );
    }
    const ownLink = /^\/api\/me\/friend-links\/([^/]+)(\/extend)?$/.exec(pathname);
    if (ownLink !== null) {
      const id = ownLink[1]!;
      const change = ownLink[2]
        ? request.method === 'POST' && ((player: Player) => postFriendLinkExtend(env, player, id))
        : (request.method === 'PATCH' &&
            ((player: Player) => patchFriendLink(request, env, player, id))) ||
          (request.method === 'DELETE' && ((player: Player) => deleteFriendLink(env, player, id)));
      if (change) {
        return forPlayer(request, env, (player) =>
          sameOrigin(request, env) ? change(player) : forbidden(),
        );
      }
    }
    const linkAction = /^\/api\/friend-link\/(open|accept)$/.exec(pathname)?.[1];
    if (linkAction !== undefined && request.method === 'POST') {
      return forPlayer(request, env, (player) => {
        if (!sameOrigin(request, env)) return forbidden();
        return linkAction === 'open'
          ? openFriendLink(request, env, player)
          : acceptFriendLink(request, env, player, ctx);
      });
    }
    const gameId = /^\/api\/games\/([^/]+)$/.exec(pathname)?.[1];
    if (
      request.method === 'GET' &&
      gameId !== undefined &&
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      return sameOrigin(request, env) ? openSocket(request, env, gameId) : forbidden();
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
