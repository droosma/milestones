/// <reference types="vite/client" />
import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env.js';
import worker from '../src/index.js';
import type { Player } from '../src/players.js';
import wranglerToml from '../wrangler.toml?raw';

const LOCAL = 'http://localhost';
const allowed: Env = { ...env, DEV_SIGN_IN: 'true' };

const get = (url: string, bindings: Env, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(url, { headers }), bindings, createExecutionContext());

async function me(name: string, origin = LOCAL): Promise<Player> {
  const response = await get(`${origin}/api/me?dev=${encodeURIComponent(name)}`, allowed);
  expect(response.status).toBe(200);
  expect(response.headers.get('Set-Cookie')).toBeNull();
  return response.json();
}

/** Every case in which the dev sign-in is not allowed. */
const refused: [string, string, Env][] = [
  ['the variable is missing', LOCAL, env],
  ['the variable is false', LOCAL, { ...env, DEV_SIGN_IN: 'false' }],
  ['the host is the real site', 'https://milestones.example.workers.dev', allowed],
  ['the host only starts with localhost', 'http://localhost.evil.example', allowed],
];

describe('dev sign-in', () => {
  it('gives the test player of the name, with the name already chosen', async () => {
    const ana = await me('Ana');

    expect(ana).toMatchObject({ name: 'Ana', nameChosen: true });
    expect((await me('Ana')).id).toBe(ana.id);
    expect((await me('Ana', 'http://127.0.0.1:8787')).id).toBe(ana.id);
    expect((await me('Ben')).id).not.toBe(ana.id);
  });

  it('cuts a long name to the name rule and still tells the players apart', async () => {
    const first = await me(`${'a'.repeat(20)}1`);
    const second = await me(`${'a'.repeat(20)}2`);

    expect(first).toMatchObject({ name: 'a'.repeat(20), nameChosen: true });
    expect(second.id).not.toBe(first.id);
  });

  it.each(refused)('answers 401 when %s', async (_case, origin, bindings) => {
    const response = await get(`${origin}/api/me?dev=Mallory`, bindings);

    expect(response.status).toBe(401);
    const stored = await env.DB.prepare('SELECT * FROM identities WHERE subject = ?')
      .bind('Mallory')
      .first();
    expect(stored).toBeNull();
  });
});

describe('GET /api/auth/config', () => {
  const config = async (origin: string, bindings: Env) =>
    (await get(`${origin}/api/auth/config`, bindings)).json();

  it('offers the dev sign-in where it is allowed', async () => {
    expect(await config(LOCAL, allowed)).toEqual({ dev: true });
    expect(await config('http://127.0.0.1:8787', allowed)).toEqual({ dev: true });
  });

  it.each(refused)('does not offer it when %s', async (_case, origin, bindings) => {
    expect(await config(origin, bindings)).toEqual({ dev: false });
  });
});

describe('wrangler.toml', () => {
  it('does not set DEV_SIGN_IN, because the deploy reads it', () => {
    expect(wranglerToml).toContain('name = "milestones"');
    expect(wranglerToml).not.toContain('DEV_SIGN_IN');
  });
});
