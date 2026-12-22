import { SELF, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect } from 'vitest';

import { type ServerMessage, parseServerMessage } from '@milestones/protocol';

import { getGame, getRoom } from '../src/storage.js';

export async function createRoom() {
  const response = await SELF.fetch('https://example.com/api/games', {
    method: 'POST',
    body: JSON.stringify({ mode: 'express', name: 'Ana' }),
  });
  const created = await response.json<{ gameId: string; token: string }>();
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(created.gameId));
  return { ...created, stub };
}

export const upgrade = (gameId: string) =>
  SELF.fetch(`https://example.com/api/games/${gameId}`, { headers: { Upgrade: 'websocket' } });

/** A test client: `next` resolves with the server messages in order. */
export async function connect(gameId: string) {
  const response = await upgrade(gameId);
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const inbox: ServerMessage[] = [];
  // As sent: parsing strips unknown fields, which would hide a leak.
  const frames: string[] = [];
  const waiting: ((message: ServerMessage) => void)[] = [];
  ws.addEventListener('message', (event) => {
    frames.push(event.data as string);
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
    frames,
    close: () => ws.close(1000),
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

export async function nextOf<T extends ServerMessage['type']>(client: Client, type: T) {
  const message = await client.next();
  expect(message.type).toBe(type);
  return message as Extract<ServerMessage, { type: T }>;
}

export const readStorage = (stub: Awaited<ReturnType<typeof createRoom>>['stub']) =>
  runInDurableObject(stub, async (_room, state) => ({
    room: (await getRoom(state.storage))!,
    game: await getGame(state.storage),
    alarm: await state.storage.getAlarm(),
  }));

/** A room with both seats filled and both first states read. */
export async function dealtRoom() {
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
