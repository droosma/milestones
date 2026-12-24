// Whether this version of the server can work, for a check from the outside.

import type { Env } from './env.js';

/** The newest file in `migrations`; `health.test.ts` fails when it is not. */
const NEWEST_MIGRATION = '0010_push_subscriptions.sql';

/** 503 when D1 does not answer or lacks the newest migration. Only the log says why. */
export async function getHealth(env: Env): Promise<Response> {
  try {
    const applied = await env.DB.prepare('SELECT 1 FROM d1_migrations WHERE name = ?')
      .bind(NEWEST_MIGRATION)
      .first();
    if (applied !== null) {
      return Response.json({ ok: true, version: env.CF_VERSION.id });
    }
    console.error(`health: the database lacks ${NEWEST_MIGRATION}`);
  } catch (error) {
    console.error('health: could not read the database', error);
  }
  return Response.json({ ok: false, failed: 'database' }, { status: 503 });
}
