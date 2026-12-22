import { SELF, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { viewFor } from '@milestones/engine';
import { type ServerMessage, parseServerMessage } from '@milestones/protocol';

import { hashSeed } from '../src/shuffle.js';
import { getGame, getRoom } from '../src/storage.js';

async function createRoom() {
  const response = await SELF.fetch('https://example.com/api/games', {
    method: 'POST',
    body: JSON.stringify({ mode: 'express', name: 'Ana' }),
  });
  const created = await response.json<{ gameId: string; token: string }>();
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(created.gameId));
  return { ...created, stub };
}

const upgrade = (gameId: string) =>
  SELF.fetch(`https://example.com/api/games/${gameId}`, { headers: { Upgrade: 'websocket' } });

/** A test client: `next` resolves with the server messages in order. */
async function connect(gameId: string) {
  const response = await upgrade(gameId);
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const inbox: ServerMessage[] = [];
  const waiting: ((message: ServerMessage) => void)[] = [];
  ws.addEventListener('message', (event) => {
    const parsed = parseServerMessage(event.data as string);
    if (!parsed.ok) {
      throw new Error(`not a server message: ${String(event.data)}`);
    }
    const resolve = waiting.shift();
    if (resolve) {
      resolve(parsed.value);
    } else {
      inbox.push(parsed.value);
    }
  });
  const closed = new Promise<number>((resolve) => {
    ws.addEventListener('close', (event) => resolve(event.code));
  });
  ws.accept();
  return {
    closed,
    send: (data: string | ArrayBuffer) => ws.send(data),
    join: (token: string | null, name = 'Bo') =>
      ws.send(JSON.stringify({ type: 'join', token, name })),
    next: () =>
      new Promise<ServerMessage>((resolve) => {
        const message = inbox.shift();
        if (message) {
          resolve(message);
        } else {
          waiting.push(resolve);
        }
      }),
  };
}

type Client = Awaited<ReturnType<typeof connect>>;

async function nextOf<T extends ServerMessage['type']>(client: Client, type: T) {
  const message = await client.next();
  expect(message.type).toBe(type);
  return message as Extract<ServerMessage, { type: T }>;
}

const readStorage = (stub: Awaited<ReturnType<typeof createRoom>>['stub']) =>
  runInDurableObject(stub, async (_room, state) => ({
    room: (await getRoom(state.storage))!,
    game: await getGame(state.storage),
    alarm: await state.storage.getAlarm(),
  }));

/** A room with both seats filled and both first states read. */
async function dealtRoom() {
  const room = await createRoom();
  const creator = await connect(room.gameId);
  creator.join(room.token, 'Ana');
  await nextOf(creator, 'joined');
  const guest = await connect(room.gameId);
  guest.join(null);
  const joined = await nextOf(guest, 'joined');
  const creatorState = await nextOf(creator, 'state');
  const guestState = await nextOf(guest, 'state');
  return { ...room, creator, guest, joined, creatorState, guestState };
}

describe('GET /api/games/:id', () => {
  it('seats both players and deals each their own hand', async () => {
    const { gameId, token, stub } = await createRoom();
    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    expect(await creator.next()).toEqual({ type: 'joined', seat: 0, token, gameId });
    const waiting = await readStorage(stub);
    expect(waiting.game).toBeUndefined();
    expect(waiting.alarm).not.toBeNull();

    const guest = await connect(gameId);
    guest.join(null);
    const joined = await nextOf(guest, 'joined');
    expect(joined).toMatchObject({ seat: 1, gameId });
    expect(joined.token).not.toBe(token);

    const states = [await nextOf(creator, 'state'), await nextOf(guest, 'state')] as const;
    const { room, game, alarm } = await readStorage(stub);
    expect(alarm).toBeNull();
    expect(room.seats).toEqual([
      { token, name: 'Ana', connected: true, graceUsed: false },
      { token: joined.token, name: 'Bo', connected: true, graceUsed: false },
    ]);
    expect(game).toMatchObject({ deadline: null, pausedRemaining: null, graceDeadline: null });
    expect(game!.state.profileId).toBe('express');
    for (const seat of [0, 1] as const) {
      expect(states[seat]).toEqual({
        type: 'state',
        view: viewFor(game!.state, seat),
        seats: [
          { name: 'Ana', connected: true, graceUsed: false },
          { name: 'Bo', connected: true, graceUsed: false },
        ],
        deadline: null,
        paused: false,
        seedHash: await hashSeed(game!.seed),
      });
      expect(states[seat].view.you).toBe(seat);
      expect(states[seat].view.hand.map((card) => card.id)).toEqual(
        game!.state.players[seat].hand.map((card) => card.id),
      );
    }
  });

  it('sends the current state to a seat that rejoins after the deal', async () => {
    const { gameId, stub, joined, guestState } = await dealtRoom();
    const { game } = await readStorage(stub);

    const again = await connect(gameId);
    again.join(joined.token);

    expect(await again.next()).toEqual(joined);
    expect(await again.next()).toEqual(guestState);
    expect((await readStorage(stub)).game).toEqual(game);
  });

  it('deals for a guest who joins before the creator connects', async () => {
    const { gameId, token } = await createRoom();
    const guest = await connect(gameId);
    guest.join(null);
    await nextOf(guest, 'joined');
    expect((await nextOf(guest, 'state')).view.you).toBe(1);

    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    await nextOf(creator, 'joined');

    expect((await nextOf(creator, 'state')).view.you).toBe(0);
  });

  it.each([
    ['room-full', null],
    ['unknown-token', 'nope'],
  ] as const)('answers %s and closes the socket', async (code, token) => {
    const { gameId } = await dealtRoom();
    const client = await connect(gameId);

    client.join(token);

    expect(await client.next()).toMatchObject({ type: 'error', code });
    expect(await client.closed).toBe(1008);
  });

  it.each([
    ['a second join', null],
    ['a join after an unknown token', 'nope'],
  ])('ignores %s from a refused client and keeps the players connected', async (_case, token) => {
    const { gameId, stub, creator, guest, joined } = await dealtRoom();
    const before = await readStorage(stub);
    const client = await connect(gameId);

    client.join(token);
    client.join(null);

    await nextOf(client, 'error');
    expect(await client.closed).toBe(1008);
    // A reset of the room would have dropped the seated sockets.
    for (const player of [creator, guest]) {
      player.join(joined.token);
      expect(await player.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    }
    expect(await readStorage(stub)).toEqual(before);
  });

  it('leaves seat 1 and the alarm alone for a join that follows a refused one', async () => {
    const { gameId, stub } = await createRoom();
    const client = await connect(gameId);

    client.join('nope');
    client.join(null);

    await nextOf(client, 'error');
    expect(await client.closed).toBe(1008);
    const { room, alarm } = await readStorage(stub);
    expect(room.seats[1].token).toBeNull();
    expect(alarm).not.toBeNull();
    const guest = await connect(gameId);
    guest.join(null);
    await nextOf(guest, 'joined');
  });

  it('answers expired for a room that no longer exists', async () => {
    const gameId = env.GAME_ROOM.newUniqueId().toString();
    const client = await connect(gameId);

    client.join(null);

    expect(await client.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await client.closed).toBe(1008);
  });

  it.each([
    ['another message', JSON.stringify({ type: 'draw', source: 'pile' })],
    ['a join without a name', JSON.stringify({ type: 'join', token: null })],
    ['text that is not JSON', 'join'],
    ['a binary frame', new ArrayBuffer(4)],
  ])('answers not-joined for %s before the join', async (_case, data) => {
    const { gameId } = await createRoom();
    const client = await connect(gameId);

    client.send(data);

    expect(await client.next()).toMatchObject({ type: 'error', code: 'not-joined' });
    client.join(null);
    await nextOf(client, 'joined');
  });

  it('does not give a joined socket a second seat', async () => {
    const { gameId, token, stub } = await createRoom();
    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    await nextOf(creator, 'joined');

    creator.join(null);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    expect((await readStorage(stub)).room.seats[1].token).toBeNull();
  });

  it('answers 404 for a malformed id', async () => {
    expect((await upgrade('not-an-id')).status).toBe(404);
  });

  it('answers 404 without an upgrade', async () => {
    const { gameId } = await createRoom();

    const response = await SELF.fetch(`https://example.com/api/games/${gameId}`);

    expect(response.status).toBe(404);
  });
});
