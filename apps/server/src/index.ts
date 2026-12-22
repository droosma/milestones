import { PROFILES, type ProfileId } from '@milestones/engine';
import { Join } from '@milestones/protocol';
import { z } from 'zod';

import type { Env } from './env.js';
import type { InitRequest } from './room.js';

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
  const token = crypto.randomUUID();
  const init: InitRequest = { ...body.data, token };
  const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
    method: 'POST',
    body: JSON.stringify(init),
  });
  if (!response.ok) {
    return new Response('Could not create the game', { status: 500 });
  }
  return Response.json({ gameId: id.toString(), token }, { status: 201 });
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
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
