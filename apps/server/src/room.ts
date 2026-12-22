import { DurableObject } from 'cloudflare:workers';

import { type PlayerIndex, type ProfileId, newGame, viewFor } from '@milestones/engine';
import {
  type ClientMessage,
  type ErrorCode,
  type ServerMessage,
  parseClientMessage,
} from '@milestones/protocol';

import type { Env } from './env.js';
import { createSeed } from './shuffle.js';
import {
  type Game,
  type Room,
  type Seat,
  createEventsTable,
  getGame,
  getRoom,
  putGame,
  putRoom,
} from './storage.js';

/** How long a new room waits for the second player before it expires. */
export const JOIN_TIMEOUT_MS = 10 * 60 * 1000;

/** The body of the internal `POST /init`, sent only by the Worker. */
export type InitRequest = {
  mode: ProfileId;
  name: string;
  token: string;
};

/** Kept on a socket once it has joined; it survives hibernation. */
type Attachment = { seat: PlayerIndex };

type JoinMessage = Extract<ClientMessage, { type: 'join' }>;

const ERROR_TEXT = {
  'bad-message': 'This message is not supported',
  'not-joined': 'Join the game first',
  'room-full': 'This game already has two players',
  'unknown-token': 'This token does not belong to a seat of this game',
  expired: 'This game no longer exists',
} satisfies Partial<Record<ErrorCode, string>>;

const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));

const sendError = (ws: WebSocket, code: keyof typeof ERROR_TEXT) =>
  send(ws, { type: 'error', code, message: ERROR_TEXT[code] });

/** Refuses a join: the error, then the close. */
function refuse(ws: WebSocket, code: 'room-full' | 'unknown-token' | 'expired'): void {
  sendError(ws, code);
  ws.close(1008, code);
}

/** The `state` message for one seat: only what that seat may see. */
function stateFor(room: Room, game: Game, seat: PlayerIndex): ServerMessage {
  const seatInfo = ({ name, connected, graceUsed }: Seat) => ({ name, connected, graceUsed });
  return {
    type: 'state',
    view: viewFor(game.state, seat),
    seats: [seatInfo(room.seats[0]), seatInfo(room.seats[1])],
    deadline: null,
    paused: false,
    seedHash: game.seedHash,
  };
}

const emptySeat = (): Seat => ({ token: null, name: null, connected: false, graceUsed: false });

export class GameRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    createEventsTable(ctx.storage);
  }

  override async fetch(request: Request): Promise<Response> {
    // The Worker forwards only WebSocket upgrades of `GET /api/games/:id` here.
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    const { pathname } = new URL(request.url);
    if (request.method !== 'POST' || pathname !== '/init') {
      return new Response('Not found', { status: 404 });
    }
    const { mode, name, token } = await request.json<InitRequest>();
    const createdAt = Date.now();
    await putRoom(this.ctx.storage, {
      gameId: this.ctx.id.toString(),
      mode,
      createdAt,
      seats: [{ ...emptySeat(), token, name }, emptySeat()],
      rematchOf: null,
      rematchVotes: [false, false],
      rematchGameId: null,
    });
    await this.ctx.storage.setAlarm(createdAt + JOIN_TIMEOUT_MS);
    return new Response(null, { status: 204 });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // A message that was in flight when we closed the socket is still delivered.
    // Sending to that socket throws, which would reset the room.
    if (ws.readyState !== WebSocket.READY_STATE_OPEN) {
      return;
    }
    const parsed = typeof message === 'string' ? parseClientMessage(message) : null;
    if (ws.deserializeAttachment() !== null) {
      // A joined socket has its seat; no further message is handled yet.
      sendError(ws, 'bad-message');
      return;
    }
    if (!parsed?.ok || parsed.value.type !== 'join') {
      sendError(ws, 'not-joined');
      return;
    }
    const join = parsed.value;
    // One join at a time: the deal awaits the seed hash, and a second join
    // must not run in between and deal again.
    await this.ctx.blockConcurrencyWhile(() => this.join(ws, join));
  }

  /** Seats the socket, then deals or sends the current state. */
  private async join(ws: WebSocket, { token, name }: JoinMessage): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room) {
      refuse(ws, 'expired');
      return;
    }
    let seat: PlayerIndex;
    let seatToken: string;
    if (token !== null) {
      const index = room.seats.findIndex((candidate) => candidate.token === token);
      if (index === -1) {
        refuse(ws, 'unknown-token');
        return;
      }
      seat = index as PlayerIndex;
      seatToken = token;
      room.seats[seat].connected = true;
    } else if (room.seats[1].token === null) {
      seat = 1;
      seatToken = crypto.randomUUID();
      room.seats[seat] = { ...emptySeat(), token: seatToken, name, connected: true };
      await this.ctx.storage.deleteAlarm();
    } else {
      refuse(ws, 'room-full');
      return;
    }
    await putRoom(this.ctx.storage, room);
    ws.serializeAttachment({ seat } satisfies Attachment);
    send(ws, { type: 'joined', seat, token: seatToken, gameId: room.gameId });

    const game = await getGame(this.ctx.storage);
    if (game) {
      send(ws, stateFor(room, game, seat));
    } else if (room.seats.every((candidate) => candidate.token !== null)) {
      await this.deal(room);
    }
  }

  /** Deals the first hand and sends every joined socket its own view. */
  private async deal(room: Room): Promise<void> {
    const { seed, seedHash } = await createSeed();
    // The coin toss: one random bit picks the starter.
    const starter = (crypto.getRandomValues(new Uint8Array(1))[0]! & 1) as PlayerIndex;
    const game: Game = {
      state: newGame(room.mode, seed, starter),
      seed,
      seedHash,
      deadline: null,
      pausedRemaining: null,
      graceDeadline: null,
    };
    await putGame(this.ctx.storage, game);
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (attachment && ws.readyState === WebSocket.READY_STATE_OPEN) {
        send(ws, stateFor(room, game, attachment.seat));
      }
    }
  }

  /** Expires a room that nobody joined: all of its storage is deleted. */
  override async alarm(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (room && room.seats[1].token === null) {
      await this.ctx.storage.deleteAll();
    }
  }
}
