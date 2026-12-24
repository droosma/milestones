import { applyD1Migrations, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';

it('runs the later migrations on a database that has the first three', async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 3));
  await env.DB.prepare('INSERT INTO players (id, name, created_at) VALUES (?, ?, ?)')
    .bind('p1', 'Mira', 0)
    .run();

  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

  const count = (table: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first();
  expect(await count('players')).toEqual({ n: 1 });
  expect(await count('rematch_invites')).toEqual({ n: 0 });
  expect(await count('friendships')).toEqual({ n: 0 });
  expect(await count('game_invites')).toEqual({ n: 0 });
  expect(await count('push_subscriptions')).toEqual({ n: 0 });
});
