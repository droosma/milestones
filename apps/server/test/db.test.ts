import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';

it('has the players, identities and sessions tables', async () => {
  const { results } = await env.DB.prepare(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND name IN ('players', 'identities', 'sessions')
     ORDER BY name`,
  ).all<{ name: string }>();

  expect(results.map((table) => table.name)).toEqual(['identities', 'players', 'sessions']);
});

it('refuses a second identity with the same provider and subject', async () => {
  const player = env.DB.prepare('INSERT INTO players (id, name, created_at) VALUES (?, ?, ?)');
  await env.DB.batch([player.bind('p1', 'Mira', 0), player.bind('p2', 'Noor', 0)]);
  const identity = env.DB.prepare(
    'INSERT INTO identities (provider, subject, player_id) VALUES (?, ?, ?)',
  );
  await identity.bind('dev', 'mira', 'p1').run();

  await expect(identity.bind('dev', 'mira', 'p2').run()).rejects.toThrow(
    'UNIQUE constraint failed',
  );
});
