// Who sends a request, and from where (DESIGN.md section 10).

import type { Env } from './env.js';
import { type Player, getPlayer } from './players.js';
import { readSession } from './sessions.js';

/** The signed-in player of the request, or null when there is none. A
 *  `setCookie` that is not null belongs on the response. */
export async function playerOf(
  request: Request,
  env: Env,
): Promise<{ player: Player; setCookie: string | null } | null> {
  const session = await readSession(env.DB, request, Date.now());
  if (session === null) {
    return null;
  }
  const player = await getPlayer(env.DB, session.playerId);
  return player && { player, setCookie: session.setCookie };
}

/**
 * Whether the request comes from the app itself. A browser sends `Origin` with
 * every change, so another site cannot act with the player's cookie. The app
 * has the address of the request, unless `APP_ORIGIN` names another one, as in
 * development, where Vite serves the app and proxies the API.
 */
export function sameOrigin(request: Request, env: Env): boolean {
  return request.headers.get('Origin') === (env.APP_ORIGIN || new URL(request.url).origin);
}
