// The routes of notifications: the public key, and turning them on and off for
// the device of the request.

import { type PushConfig, PushSubscriptionBody, PushUnsubscribeBody } from '@milestones/protocol';

import type { Env } from './env.js';
import type { Player } from './players.js';
import {
  addSubscription,
  allowedEndpoint,
  removeSubscription,
  validKeys,
  vapidKeys,
} from './push.js';
import { sessionHash } from './sessions.js';

const badRequest = () => new Response('Bad request', { status: 400 });
const done = () => new Response(null, { status: 204 });

/** `GET /api/push`. */
export function getPushConfig(env: Env): Response {
  return Response.json({ publicKey: vapidKeys(env)?.publicKey ?? null } satisfies PushConfig);
}

/** `PUT /api/me/push`: 404 when the server sends no notifications. */
export async function putPush(request: Request, env: Env, player: Player): Promise<Response> {
  if (vapidKeys(env) === null) return new Response('Not found', { status: 404 });
  const body = PushSubscriptionBody.safeParse(await request.json().catch(() => undefined));
  if (!body.success || !allowedEndpoint(body.data.endpoint) || !validKeys(body.data.keys)) {
    return badRequest();
  }
  const session = await sessionHash(request);
  await addSubscription(env.DB, player.id, body.data, session, Date.now());
  return done();
}

/** `DELETE /api/me/push`. */
export async function deletePush(request: Request, env: Env, player: Player): Promise<Response> {
  const body = PushUnsubscribeBody.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return badRequest();
  await removeSubscription(env.DB, player.id, body.data.endpoint);
  return done();
}
