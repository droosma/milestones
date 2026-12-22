import { PROFILES, type ProfileId } from '@milestones/engine';
import { Join } from '@milestones/protocol';
import { z } from 'zod';

import { devSignInAllowed, playerOf, sameOrigin } from './auth.js';
import type { Env } from './env.js';
import { finishGoogle, startGoogle } from './google.js';
import { getMe, patchMe, signOut } from './me.js';
import type { Player } from './players.js';
import type { InitBody } from './room.js';
import { newSeatToken } from './session.js';

export { GameRoom } from './room.js';

/** The body of `POST /api/games`. */
const CreateGame = z.object({
  mode: z.enum(Object.keys(PROFILES) as [ProfileId, ...ProfileId[]]),
  name: Join.shape.name,
});

/** Creates a room with the caller in seat 0; the token proves that seat. A
 *  signed-in caller sends only the mode, and the seat is that player's. */
async function createGame(request: Request, env: Env, player: Player | null): Promise<Response> {
  const sent: unknown = await request.json().catch(() => undefined);
  // The account name replaces any name in the body.
  const body = CreateGame.safeParse(player ? { ...(sent as object), name: player.name } : sent);
  if (!body.success) {
    return new Response('Bad request', { status: 400 });
  }
  const id = env.GAME_ROOM.newUniqueId();
  const token = newSeatToken();
  const { mode, name } = body.data;
  const seat = { ...(player ? { playerId: player.id } : {}), name, token };
  const init: InitBody = { mode, seats: [seat], rematchOf: null };
  const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
    method: 'POST',
    body: JSON.stringify(init),
  });
  if (!response.ok) {
    return new Response('Could not create the game', { status: 500 });
  }
  return Response.json({ gameId: id.toString(), token }, { status: 201 });
}

/** Hands a WebSocket upgrade to the room with that id. */
function openSocket(request: Request, env: Env, gameId: string): Response | Promise<Response> {
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  return env.GAME_ROOM.get(id).fetch(request);
}

/** Answers for the signed-in player, with 401 when there is none. */
async function forPlayer(
  request: Request,
  env: Env,
  answer: (player: Player) => Response | Promise<Response>,
): Promise<Response> {
  const auth = await playerOf(request, env);
  if (auth === null) {
    return new Response('Unauthorized', { status: 401 });
  }
  return withCookie(await answer(auth.player), auth.setCookie);
}

/** Adds the renewed session cookie to the response, when there is one. */
function withCookie(response: Response, setCookie: string | null): Response {
  if (setCookie !== null) {
    response.headers.append('Set-Cookie', setCookie);
  }
  return response;
}

const forbidden = () => new Response('Forbidden', { status: 403 });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/api/health') {
      return Response.json({ ok: true });
    }
    if (request.method === 'GET' && pathname === '/api/auth/google/start') {
      return startGoogle(request, env);
    }
    if (request.method === 'GET' && pathname === '/api/auth/google/callback') {
      return finishGoogle(request, env);
    }
    if (request.method === 'POST' && pathname === '/api/games') {
      // Signing in is not required yet, so this is not `forPlayer`.
      const auth = await playerOf(request, env);
      if (auth === null) return createGame(request, env, null);
      if (!sameOrigin(request, env)) return forbidden();
      return withCookie(await createGame(request, env, auth.player), auth.setCookie);
    }
    if (request.method === 'GET' && pathname === '/api/me') {
      return forPlayer(request, env, getMe);
    }
    if (request.method === 'PATCH' && pathname === '/api/me') {
      if (!sameOrigin(request, env)) return forbidden();
      return forPlayer(request, env, (player) => patchMe(request, env, player));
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
      return openSocket(request, env, gameId);
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
