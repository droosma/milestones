import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { type Identity, findOrCreatePlayer, getPlayer, renamePlayer } from '../src/players.js';

const dev = (subject: string): Identity => ({ provider: 'dev', subject });

const count = async (table: 'players' | 'identities'): Promise<number> =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>('n'))!;

describe('findOrCreatePlayer', () => {
  it('gives the same player for the same identity and keeps a changed name', async () => {
    const first = await findOrCreatePlayer(env.DB, dev('mira'), 'Mira');
    await renamePlayer(env.DB, first.id, 'Mimi');

    const second = await findOrCreatePlayer(env.DB, dev('mira'), 'Mira');

    expect(second).toEqual({ ...first, name: 'Mimi', nameChosen: true });
  });

  it('keeps the same subject of two providers apart', async () => {
    const one = await findOrCreatePlayer(env.DB, dev('same'), 'One');
    const two = await findOrCreatePlayer(env.DB, { provider: 'google', subject: 'same' }, 'Two');

    expect(two.id).not.toBe(one.id);
  });

  it('gives one player and no orphan row for two parallel first sign-ins', async () => {
    const players = await count('players');
    const identities = await count('identities');

    const [a, b] = await Promise.all([
      findOrCreatePlayer(env.DB, dev('twice'), 'Noor'),
      findOrCreatePlayer(env.DB, dev('twice'), 'Noor'),
    ]);

    expect(b).toEqual(a);
    expect(await count('players')).toBe(players + 1);
    expect(await count('identities')).toBe(identities + 1);
  });

  it.each([
    ['cuts a long name', 'a'.repeat(40), 'a'.repeat(20)],
    ['trims before and after the cut', `  ${'a'.repeat(19)} b  `, 'a'.repeat(19)],
    ['does not split a character', `${'a'.repeat(19)}😀`, 'a'.repeat(19)],
    ['names an empty suggestion "Player"', '', 'Player'],
    ['names a blank suggestion "Player"', '   ', 'Player'],
  ])('%s', async (label, suggested, name) => {
    const player = await findOrCreatePlayer(env.DB, dev(label), suggested);

    expect(player.name).toBe(name);
    expect(await getPlayer(env.DB, player.id)).toEqual(player);
  });
});

describe('renamePlayer', () => {
  it('stores the trimmed name and marks it as chosen', async () => {
    const player = await findOrCreatePlayer(env.DB, dev('rename'), 'Old');
    expect(player.nameChosen).toBe(false);

    const renamed = await renamePlayer(env.DB, player.id, '  New  ');

    expect(renamed).toEqual({ ...player, name: 'New', nameChosen: true });
    expect(await getPlayer(env.DB, player.id)).toEqual(renamed);
  });

  it('refuses a name that breaks the name rule', async () => {
    const player = await findOrCreatePlayer(env.DB, dev('refuse'), 'Kept');

    await expect(renamePlayer(env.DB, player.id, '   ')).rejects.toThrow();
    await expect(renamePlayer(env.DB, player.id, 'a'.repeat(21))).rejects.toThrow();
    expect(await getPlayer(env.DB, player.id)).toEqual(player);
  });

  it('gives null for an unknown id', async () => {
    expect(await renamePlayer(env.DB, 'nobody', 'Name')).toBeNull();
    expect(await getPlayer(env.DB, 'nobody')).toBeNull();
  });
});
