import { SELF, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, vi } from 'vitest';

import { type PlayerIndex, other } from '@milestones/engine';
import { type ServerMessage, parseServerMessage } from '@milestones/protocol';

import { getGame, getRoom } from '../src/storage.js';

/** The length of an express turn, the mode of these rooms. */
export const TURN_MS = 20_000;
export const START = 1_900_000_000_000;

/** Sets the clock of the room and of the test. */
export const setClock = (now: number) => vi.spyOn(Date, 'now').mockReturnValue(now);

export async function createRoom(name = 'Ana') {
  const response = await SELF.fetch('https://example.com/api/games', {
    method: 'POST',
    body: JSON.stringify({ mode: 'express', name }),
  });
  expect(response.status).toBe(201);
  const created = await response.json<{ gameId: string; token: string }>();
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(created.gameId));
  return { ...created, stub };
}

export const ORIGIN = 'https://example.com';

/** A WebSocket upgrade from the app itself; `headers` adds to it or overrides it. */
export const upgrade = (gameId: string, headers: Record<string, string> = {}) =>
  SELF.fetch(`${ORIGIN}/api/games/${gameId}`, {
    headers: { Upgrade: 'websocket', Origin: ORIGIN, ...headers },
  });

/** A test client: `next` resolves with the server messages in order. */
export async function connect(gameId: string, headers: Record<string, string> = {}) {
  const response = await upgrade(gameId, headers);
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

/** A room dealt at `START`, with the player on turn and the one waiting. */
export async function runningRoom() {
  setClock(START);
  const room = await dealtRoom();
  const current: PlayerIndex = room.creatorState.view.current;
  const seated = (seat: PlayerIndex) => ({
    seat,
    client: [room.creator, room.guest][seat]!,
    token: [room.token, room.joined.token][seat]!,
    state: [room.creatorState, room.guestState][seat]!,
  });
  return { ...room, onTurn: seated(current), waiting: seated(other(current)) };
}

/** Joins with the token of a seat and reads `joined` and `state`. */
export async function rejoin(gameId: string, token: string) {
  const client = await connect(gameId);
  client.join(token);
  const joined = await nextOf(client, 'joined');
  const state = await nextOf(client, 'state');
  return { ...client, joined, state };
}
