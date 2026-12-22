import { PROFILES, type ProfileId } from '@milestones/engine';
import { Join } from '@milestones/protocol';
import { z } from 'zod';

import type { Env } from './env.js';
import type { InitBody } from './room.js';
import { newSeatToken } from './session.js';

export { GameRoom } from './room.js';

/** The body of `POST /api/games`. */
const CreateGame = z.object({
  mode: z.enum(Object.keys(PROFILES) as [ProfileId, ...ProfileId[]]),
  name: Join.shape.name,
});

/** Creates a room with the caller in seat 0; the token proves that seat. */
async function createGame(request: Request, env: Env): Promise<Response> {
  const body = CreateGame.safeParse(await request.json().catch(() => undefined));
  if (!body.success) {
    return new Response('Bad request', { status: 400 });
  }
  const id = env.GAME_ROOM.newUniqueId();
  const token = newSeatToken();
  const { mode, name } = body.data;
  const init: InitBody = { mode, seats: [{ name, token }], rematchOf: null };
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/api/health') {
      return Response.json({ ok: true });
    }
    if (request.method === 'POST' && pathname === '/api/games') {
      return createGame(request, env);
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
