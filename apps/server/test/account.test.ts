import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { findOrCreatePlayer } from '../src/players.js';
import { createSession } from '../src/sessions.js';
import {
  ORIGIN,
  START,
  TURN_MS,
  connect,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  setClock,
  upgrade,
} from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const DAY = 24 * 60 * 60 * 1000;

async function signIn(name: string, seenAt = Date.now()) {
  const identity = { provider: 'dev', subject: crypto.randomUUID() } as const;
  const player = await findOrCreatePlayer(env.DB, identity, name);
  const { setCookie } = await createSession(env.DB, player.id, seenAt);
  return { ...player, cookie: setCookie.split(';')[0]! };
}

type SignedIn = Awaited<ReturnType<typeof signIn>>;

async function createGameOf({ cookie }: SignedIn) {
  const response = await SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body: JSON.stringify({ mode: 'express' }),
  });
  const created = await response.json<{ gameId: string; token: string }>();
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(created.gameId));
  return { ...created, stub };
}

/** A socket of the player that has sent a `join` with no token and another name. */
async function joinAs(gameId: string, { cookie }: SignedIn, token: string | null = null) {
  const client = await connect(gameId, { cookie });
  client.join(token, 'Mallory');
  return client;
}

/** A game of two accounts, dealt at `START`. */
async function dealtGame() {
  setClock(START);
  const [ana, bo] = [await signIn('Ana'), await signIn('Bø 🎲')];
  const game = await createGameOf(ana);
  const creator = await joinAs(game.gameId, ana);
  await nextOf(creator, 'joined');
  const guest = await joinAs(game.gameId, bo);
  const joined = await nextOf(guest, 'joined');
  const states = [await nextOf(creator, 'state'), await nextOf(guest, 'state')] as const;
  return { ...game, ana, bo, creator, guest, joined, states };
}

describe('a join by a signed-in player', () => {
  it('seats two accounts under their account names and deals', async () => {
    const { stub, ana, bo, joined, states } = await dealtGame();

    expect(joined.seat).toBe(1);
    expect(states[1].view.you).toBe(1);
    expect(states[1].seats.map((seat) => seat.name)).toEqual(['Ana', 'Bø 🎲']);
    const { room } = await readStorage(stub);
    expect(room.seats.map((seat) => seat.playerId)).toEqual([ana.id, bo.id]);
    expect(room.seats[1].token).toBe(joined.token);
  });

  it.each([
    ['no token', null],
    ['an unknown token', 'nope'],
  ])('gives the creator seat 0 again, never seat 1, with %s', async (_case, sent) => {
    const ana = await signIn('Ana');
    const { gameId, token, stub } = await createGameOf(ana);
    const first = await joinAs(gameId, ana);
    await nextOf(first, 'joined');

    const second = await joinAs(gameId, ana, sent);

    expect(await second.next()).toEqual({ type: 'joined', seat: 0, token, gameId });
    expect(await first.closed).toBe(4000);
    const { room, game } = await readStorage(stub);
    expect(room.seats[1]).toMatchObject({ playerId: null, token: null });
    expect(game).toBeUndefined();
  });

  it('turns a third account away', async () => {
    const { gameId } = await dealtGame();

    const third = await joinAs(gameId, await signIn('Cy'));

    expect(await third.next()).toMatchObject({ type: 'error', code: 'room-full' });
    expect(await third.closed).toBe(1008);
  });

  it('lets a dropped player rejoin by account and resume the turn', async () => {
    const { gameId, ana, bo, creator, guest, states } = await dealtGame();
    const seat = states[0].view.current;
    const [onTurn, waiting] = seat === 0 ? [creator, guest] : [guest, creator];
    setClock(START + TURN_MS - 12_000);
    onTurn.close();
    await nextOf(waiting, 'state');

    const back = START + TURN_MS - 7_000;
    setClock(back);
    const again = await joinAs(gameId, [ana, bo][seat]!);

    expect((await nextOf(again, 'joined')).seat).toBe(seat);
    const state = await nextOf(again, 'state');
    expect(state.view.hand).toEqual(states[seat].view.hand);
    expect(state).toMatchObject({ paused: false, deadline: back + 12_000 });
  });

  it.each([0, 1] as const)(
    'gives seat %i, taken before the sign-in, to the account that sends its token',
    async (seat) => {
      const room = await dealtRoom();
      const token = [room.token, room.joined.token][seat];
      const cy = await signIn('Cy');

      const again = await joinAs(room.gameId, cy, token);

      expect(await nextOf(again, 'joined')).toMatchObject({ seat, token });
      expect((await nextOf(again, 'state')).seats[seat].name).toBe('Cy');
      const stored = await readStorage(room.stub);
      expect(stored.room.seats[seat].playerId).toBe(cy.id);
    },
  );

  it('keeps seat 1 free for a creator who signs in before the deal', async () => {
    const { gameId, token, stub } = await createRoom();

    const creator = await joinAs(gameId, await signIn('Cy'), token);

    expect((await nextOf(creator, 'joined')).seat).toBe(0);
    const { room, game } = await readStorage(stub);
    expect(room.seats[1].token).toBeNull();
    expect(game).toBeUndefined();
  });

  it('does not give the seat of an account to another one with its token', async () => {
    const { gameId, joined } = await dealtGame();

    const third = await joinAs(gameId, await signIn('Cy'), joined.token);

    expect(await third.next()).toMatchObject({ type: 'error', code: 'room-full' });
  });

  it('renews the cookie of a session last seen two days ago', async () => {
    const ana = await signIn('Ana', Date.now() - 2 * DAY);
    const gameId = env.GAME_ROOM.newUniqueId().toString();

    const response = await upgrade(gameId, { cookie: ana.cookie });

    expect(response.status).toBe(101);
    expect(response.headers.get('Set-Cookie')).toContain(`${ana.cookie}; HttpOnly`);
    response.webSocket!.accept();
    response.webSocket!.close(1000);
  });
});

describe('a WebSocket upgrade', () => {
  it.each([
    ['without a session', false],
    ['with a session of its own', true],
  ])('ignores forged player headers %s', async (_case, signedIn) => {
    const ana = await signIn('Ana');
    const { gameId, stub } = await createGameOf(ana);
    const mallory = signedIn ? await signIn('Mal') : null;

    const client = await connect(gameId, {
      ...(mallory ? { cookie: mallory.cookie } : {}),
      'X-Player-Id': ana.id,
      'X-Player-Name': 'Ana',
    });
    client.join(null, 'Mal');

    expect((await nextOf(client, 'joined')).seat).toBe(1);
    const { room } = await readStorage(stub);
    expect(room.seats[1]).toMatchObject({ playerId: mallory?.id ?? null, name: 'Mal' });
  });

  it('answers 403 for a foreign origin', async () => {
    const { gameId } = await createGameOf(await signIn('Ana'));

    expect((await upgrade(gameId, { Origin: 'https://evil.test' })).status).toBe(403);
  });

  it('answers 403 without an Origin header', async () => {
    const { gameId } = await createGameOf(await signIn('Ana'));

    const response = await SELF.fetch(`${ORIGIN}/api/games/${gameId}`, {
      headers: { Upgrade: 'websocket' },
    });

    expect(response.status).toBe(403);
  });
});
