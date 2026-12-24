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

it('gives an id to each block from before the block ids', async () => {
  await reset();
  const earlier = env.TEST_MIGRATIONS.findIndex(({ name }) => name.startsWith('0018'));
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, earlier));
  await env.DB.prepare(
    `INSERT INTO players (id, name, created_at)
       VALUES ('p1', 'Mira', 0), ('p2', 'Noor', 0), ('p3', 'Oli', 0)`,
  ).run();
  // As the server from before adds a block, also while the deploy runs.
  const block = (blocked: string, at: number) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES ('p1', ?, ?)`,
    )
      .bind(blocked, at)
      .run();
  await block('p2', 1);

  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await block('p3', 2);

  const { results } = await env.DB.prepare(
    'SELECT id, blocker_id, blocked_id, created_at FROM blocks ORDER BY created_at',
  ).all<{ id: string }>();
  expect(results).toMatchObject([
    { blocker_id: 'p1', blocked_id: 'p2', created_at: 1 },
    { blocker_id: 'p1', blocked_id: 'p3', created_at: 2 },
  ]);
  for (const { id } of results) expect(id).toMatch(/^[0-9a-f]{32}$/);
  expect(results[0]!.id).not.toBe(results[1]!.id);
});
