// Who sends a request, and from where (DESIGN.md section 10).

import type { Env } from './env.js';
import { type Player, findOrCreatePlayer, getPlayer, renamePlayer } from './players.js';
import { readSession } from './sessions.js';

/** Never true on the real site: the deploy does not set the variable, and its host is not local. */
export function devSignInAllowed(request: Request, env: Env): boolean {
  const { hostname } = new URL(request.url);
  return env.DEV_SIGN_IN === 'true' && (hostname === 'localhost' || hostname === '127.0.0.1');
}

/** The test player of that name, created on first use with the name as chosen. */
async function testPlayer(db: D1Database, name: string): Promise<Player | null> {
  const player = await findOrCreatePlayer(db, { provider: 'dev', subject: name }, name);
  // `player.name` passes the name rule, and a later rename stays.
  return player.nameChosen ? player : renamePlayer(db, player.id, player.name);
}

/** The signed-in player of the request, or null when there is none. A
 *  `setCookie` that is not null belongs on the response. Where the dev sign-in
 *  is allowed, `?dev=<name>` picks a test player and the cookie is not read, so
 *  two tabs of one browser can be two players. */
export async function playerOf(
  request: Request,
  env: Env,
): Promise<{ player: Player; setCookie: string | null } | null> {
  const devName = new URL(request.url).searchParams.get('dev');
  if (devName && devSignInAllowed(request, env)) {
    const player = await testPlayer(env.DB, devName);
    return player && { player, setCookie: null };
  }
  const session = await readSession(env.DB, request, Date.now());
  if (session === null) {
    return null;
  }
  const player = await getPlayer(env.DB, session.playerId);
  return player && { player, setCookie: session.setCookie };
}

/**
 * The origin of the app: the address of the request, unless `APP_ORIGIN` names
 * another one, as in development, where Vite serves the app and proxies the API.
 */
export function appOrigin(request: Request, env: Env): string {
  return env.APP_ORIGIN || new URL(request.url).origin;
}

/**
 * Whether the request comes from the app itself. A browser sends `Origin` with
 * every change, so another site cannot act with the player's cookie.
 */
export function sameOrigin(request: Request, env: Env): boolean {
  return request.headers.get('Origin') === appOrigin(request, env);
}
