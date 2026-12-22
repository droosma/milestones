// The signed-in player: `/api/me` and signing out.

import { PlayerName } from '@milestones/protocol';
import { z } from 'zod';

import type { Env } from './env.js';
import { type Player, renamePlayer } from './players.js';
import { endSession } from './sessions.js';

/** The body of `PATCH /api/me`. */
const Rename = z.object({ name: PlayerName });

/** The answer of `GET /api/me` and of `PATCH /api/me`, which no cache may keep. */
export function getMe({ id, name, nameChosen, createdAt }: Player): Response {
  return Response.json(
    { id, name, nameChosen, createdAt },
    { headers: { 'Cache-Control': 'no-store' } },
  );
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

/** `POST /api/auth/signout`: ends the session, if there is one. */
export async function signOut(request: Request, env: Env): Promise<Response> {
  const { setCookie } = await endSession(env.DB, request);
  return new Response(null, { status: 204, headers: { 'Set-Cookie': setCookie } });
}
