import { PROFILES, type ProfileId } from '@milestones/engine';
import { z } from 'zod';

import { devSignInAllowed, playerOf, sameOrigin } from './auth.js';
import type { Env } from './env.js';
import { finishGoogle, startGoogle } from './google.js';
import { getHealth } from './health.js';
import { deleteMe, getMe, getMyGames, getMyStats, patchMe, signOut } from './me.js';
import { MAX_OPEN_GAMES, type OpenGame, listOpenGames } from './openGames.js';
import type { Player } from './players.js';
import type { InitBody } from './room.js';

export { GameRoom } from './room.js';

/** The body of `POST /api/games`. */
const CreateGame = z.object({
  mode: z.enum(Object.keys(PROFILES) as [ProfileId, ...ProfileId[]]),
});

/** The open games of the player when they are at the limit, else null. A
 *  failed read is logged and limits nobody. */
async function gamesAtLimit(env: Env, player: Player): Promise<OpenGame[] | null> {
  try {
    const games = await listOpenGames(env.DB, player.id, Date.now());
    return games.length < MAX_OPEN_GAMES ? null : games;
  } catch (error) {
    console.error('could not read the open games', error);
    return null;
  }
}

/** Creates a room with the player in seat 0, under the account name. */
async function createGame(request: Request, env: Env, player: Player): Promise<Response> {
  const body = CreateGame.safeParse(await request.json().catch(() => undefined));
  if (!body.success) {
    return new Response('Bad request', { status: 400 });
  }
  if (await gamesAtLimit(env, player)) {
    return Response.json({ error: 'too-many-games' }, { status: 409 });
  }
  const id = env.GAME_ROOM.newUniqueId();
  const seat = { playerId: player.id, name: player.name };
  const init: InitBody = { mode: body.data.mode, seats: [seat], rematchOf: null };
  const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
    method: 'POST',
    body: JSON.stringify(init),
  });
  if (!response.ok) {
    return new Response('Could not create the game', { status: 500 });
  }
  return Response.json({ gameId: id.toString() }, { status: 201 });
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
  const open = await gamesAtLimit(env, auth.player);
  // The id as the room writes it, whatever the case of the path.
  if (open && !open.some((game) => game.gameId === id.toString())) {
    headers.set('X-Player-Full', '1');
  }
  const response = await env.GAME_ROOM.get(id).fetch(new Request(request, { headers }));
  if (!auth.setCookie) {
    return response;
  }
  // The headers of a fetched response cannot change.
  return new Response(null, {
    status: response.status,
    webSocket: response.webSocket,
    headers: { 'Set-Cookie': auth.setCookie },
  });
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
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
        sameOrigin(request, env) ? createGame(request, env, player) : forbidden(),
      );
    }
    if (request.method === 'GET' && pathname === '/api/me') {
      return forPlayer(request, env, getMe);
    }
    if (request.method === 'GET' && pathname === '/api/me/stats') {
      return forPlayer(request, env, (player) => getMyStats(env, player));
    }
    if (request.method === 'GET' && pathname === '/api/me/games') {
      return forPlayer(request, env, (player) => getMyGames(env, player));
    }
    if (request.method === 'PATCH' && pathname === '/api/me') {
      if (!sameOrigin(request, env)) return forbidden();
      return forPlayer(request, env, (player) => patchMe(request, env, player));
    }
    if (request.method === 'DELETE' && pathname === '/api/me') {
      if (!sameOrigin(request, env)) return forbidden();
      return forPlayer(request, env, (player) => deleteMe(request, env, player));
    }
    if (request.method === 'GET' && pathname === '/api/auth/config') {
      return Response.json({ dev: devSignInAllowed(request, env) });
    }
    if (request.method === 'POST' && pathname === '/api/auth/signout') {
      return sameOrigin(request, env) ? signOut(request, env) : forbidden();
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
