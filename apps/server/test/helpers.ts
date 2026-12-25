import { SELF, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, vi } from 'vitest';

import { type GameEvent, type GameState, type PlayerIndex, duelOpponent } from '@milestones/engine';
import type { PlayerView } from '@milestones/engine';
import {
  type MilestoneViewerEvent,
  type ServerMessage as AnyServerMessage,
  parseServerMessage,
} from '@milestones/protocol';

import type { LogEntry } from '../src/log.js';
import { findOrCreatePlayer } from '../src/players.js';
import { createSession } from '../src/sessions.js';
import * as storageOf from '../src/storage.js';
import { type StoredGame, getRoom, listEvents, putGame } from '../src/storage.js';

/** A server message of a game of a milestone mode. */
export type ServerMessage =
  | Exclude<AnyServerMessage, { type: 'state' | 'events' }>
  | (Omit<Extract<AnyServerMessage, { type: 'state' }>, 'view' | 'lastHandEnd' | 'lastMoves'> & {
      view: PlayerView;
      lastHandEnd?: MilestoneViewerEvent[] | undefined;
      lastMoves?: MilestoneViewerEvent[] | undefined;
    })
  | { type: 'events'; events: MilestoneViewerEvent[] };

/** The stored game of a room of a milestone mode. */
export type MilestoneGame = Omit<StoredGame, 'state'> & { state: GameState };

export const getGame = (storage: DurableObjectStorage) =>
  storageOf.getGame(storage) as Promise<MilestoneGame | undefined>;

/** The length of an express turn, the mode of these rooms. */
export const TURN_MS = 60_000;
export const START = 1_900_000_000_000;

/** Sets the clock of the room and of the test. */
export const setClock = (now: number) => vi.spyOn(Date, 'now').mockReturnValue(now);

export const ORIGIN = 'https://example.com';

/** A new player with a session; `cookie` signs their requests. */
export async function signIn(name = 'Ana', seenAt = Date.now()) {
  const identity = { provider: 'dev', subject: crypto.randomUUID() } as const;
  const player = await findOrCreatePlayer(env.DB, identity, name);
  const { setCookie } = await createSession(env.DB, player.id, seenAt);
  return { ...player, cookie: setCookie.split(';')[0]! };
}

export type SignedIn = Awaited<ReturnType<typeof signIn>>;

/** A room that a new player of that name created. */
export async function createRoom(name = 'Ana') {
  const host = await signIn(name);
  const response = await SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie: host.cookie, origin: ORIGIN },
    body: JSON.stringify({ mode: 'express' }),
  });
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));
  return { gameId, host, stub };
}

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
    const message = parsed.value as ServerMessage;
    const resolve = waiting.shift();
    if (resolve) {
      resolve(message);
    } else {
      inbox.push(message);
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
    join: () => ws.send(JSON.stringify({ type: 'join' })),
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

/** A socket of the player, who has not joined yet. */
export const connectAs = (gameId: string, { cookie }: SignedIn) => connect(gameId, { cookie });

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

type MilestoneEntry<E = LogEntry> = E extends { events: unknown }
  ? Omit<E, 'events'> & { events: GameEvent[] }
  : E;

/** The entries of the event log, oldest first, without their times. */
export const readLog = (stub: Awaited<ReturnType<typeof createRoom>>['stub']) =>
  runInDurableObject(stub, async (_room, state) =>
    listEvents(state.storage).map((row) => row.entry as MilestoneEntry),
  );

/** A 4 odd of express milestone 1 (amber 1, teal 3, violet 5, coral 7), a fifth
 *  odd card (amber 5) and a card that stays (amber 2). */
export const ODDS = [0, 14, 28, 42];
export const FIFTH_ODD = 4;
export const KEPT = 1;

/** Gives the player on turn of a dealt express game, in the play step, the
 *  cards of `ODDS`, `FIFTH_ODD` and `KEPT`. */
export const giveOdds = (stub: Awaited<ReturnType<typeof createRoom>>['stub']) =>
  runInDurableObject(stub, async (_room, { storage }) => {
    const game = (await getGame(storage))!;
    const { state } = game;
    const seat = state.current;
    const hand = [...ODDS, FIFTH_ODD, KEPT];
    const all = [...state.players[0]!.hand, ...state.players[1]!.hand].concat(
      state.drawPile,
      state.discardPile,
    );
    const rest = all.filter((card) => !hand.includes(card.id));
    const players: GameState['players'] = [...state.players];
    players[seat] = { ...players[seat]!, hand: hand.map((id) => all.find((c) => c.id === id)!) };
    players[duelOpponent(seat, 2)] = {
      ...players[duelOpponent(seat, 2)]!,
      hand: rest.splice(0, 5),
    };
    const discardPile = rest.splice(0, 1);
    await putGame(storage, {
      ...game,
      state: { ...state, players, discardPile, drawPile: rest, step: 'play' },
    });
  });

/** A room with both seats filled and both first states read. */
export async function dealtRoom() {
  const room = await createRoom();
  const creator = await connectAs(room.gameId, room.host);
  creator.join();
  await nextOf(creator, 'joined');
  const other = await signIn('Bo');
  const guest = await connectAs(room.gameId, other);
  guest.join();
  const joined = await nextOf(guest, 'joined');
  const creatorState = await nextOf(creator, 'state');
  const guestState = await nextOf(guest, 'state');
  const players = [room.host, other] as const;
  return { ...room, players, creator, guest, joined, creatorState, guestState };
}

/** A room dealt at `START`, with the player on turn and the one waiting. */
export async function runningRoom() {
  setClock(START);
  const room = await dealtRoom();
  const current: PlayerIndex = room.creatorState.view.current;
  const seated = (seat: PlayerIndex) => ({
    seat,
    client: [room.creator, room.guest][seat]!,
    player: room.players[seat as 0 | 1],
    state: [room.creatorState, room.guestState][seat]!,
  });
  return { ...room, onTurn: seated(current), waiting: seated(duelOpponent(current, 2)) };
}

/** Joins the seat of the player again and reads `joined` and `state`. */
export async function rejoin(gameId: string, player: SignedIn) {
  const client = await connectAs(gameId, player);
  client.join();
  const joined = await nextOf(client, 'joined');
  const state = await nextOf(client, 'state');
  return { ...client, joined, state };
}
