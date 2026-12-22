import { DurableObject } from 'cloudflare:workers';

import {
  type GameEvent,
  type PlayerIndex,
  type ProfileId,
  applyTimeout,
  newGame,
  viewFor,
} from '@milestones/engine';
import {
  type ClientMessage,
  type ErrorCode,
  type Intent,
  type ServerMessage,
  parseClientMessage,
} from '@milestones/protocol';

import { nextAlarm, turnSeconds } from './clock.js';
import type { Env } from './env.js';
import { applyIntent } from './play.js';
import { eventsFor } from './privacy.js';
import { createSeed } from './shuffle.js';
import {
  type Room,
  type Seat,
  type StoredGame,
  appendEvent,
  createEventsTable,
  getGame,
  getRoom,
  putGame,
  putRoom,
} from './storage.js';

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
  'not-started': 'The game has not started yet',
  'game-over': 'The game is over',
  'hand-over': 'This hand is over',
  'not-your-turn': 'It is not your turn',
  'wrong-step': 'You cannot do that at this point of your turn',
  'card-not-in-hand': 'That card is not in your hand',
  'discard-pile-empty': 'The discard pile is empty',
  'cannot-take-block': 'A Block cannot be taken from the discard pile',
  'already-laid-down': 'You already laid down this hand',
  'wrong-group-count': 'The milestone needs a different number of groups',
  'duplicate-card': 'A card is used twice',
  'must-lay-down-first': 'Lay down your milestone first',
  'no-such-meld': 'That meld does not exist',
  'too-few-cards': 'A group has too few cards',
  'contains-block': 'A Block cannot be part of a meld',
  'no-number-card': 'A meld needs at least one number card',
  'mixed-values': 'The cards must have the same number',
  'mixed-colors': 'The cards must have the same color',
  'wrong-parity': 'The cards must be all odd or all even',
  'duplicate-value': 'A run cannot repeat a number',
  'not-consecutive': 'The numbers are not in sequence',
  'out-of-range': 'The run goes past the lowest or highest number',
  'not-pairs': 'The run needs two cards of each number',
  'card-does-not-fit': 'That card does not fit this meld',
  'run-is-full': 'That run is full',
  'invalid-meld': 'That meld cannot be extended',
} satisfies Record<ErrorCode, string>;

const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));

const sendError = (ws: WebSocket, code: ErrorCode) =>
  send(ws, { type: 'error', code, message: ERROR_TEXT[code] });

/** Refuses a join: the error, then the close. */
function refuse(ws: WebSocket, code: 'room-full' | 'unknown-token' | 'expired'): void {
  sendError(ws, code);
  ws.close(1008, code);
}

/** The `state` message for one seat: only what that seat may see. */
function stateFor(room: Room, game: StoredGame, seat: PlayerIndex): ServerMessage {
  const seatInfo = ({ name, connected, graceUsed }: Seat) => ({ name, connected, graceUsed });
  return {
    type: 'state',
    view: viewFor(game.state, seat),
    seats: [seatInfo(room.seats[0]), seatInfo(room.seats[1])],
    deadline: game.deadline,
    paused: false,
    seedHash: game.seedHash,
  };
}

const emptySeat = (): Seat => ({ token: null, name: null, connected: false, graceUsed: false });

/** The `gameOver` message of a finished game; it reveals the seed. */
function gameOverFor(room: Room, { state, seed }: StoredGame): ServerMessage {
  return {
    type: 'gameOver',
    winner: state.winner!,
    endReason: state.endReason!,
    seed,
    rematchGameId: room.rematchGameId,
  };
}

/** The turn deadline after a change: none once the game ended, a full turn
 *  when `newTurn`, the running one otherwise. */
function deadlineAfter(room: Room, game: StoredGame, newTurn: boolean): number | null {
  if (game.state.status === 'finished') {
    return null;
  }
  return newTurn ? Date.now() + turnSeconds(room.mode) * 1000 : game.deadline;
}

/** Whether a move ended a turn: a discard does (also a Block, which gives the
 *  same player the next turn), and so does the deal of a new hand. */
const endsTurn = (events: GameEvent[]) =>
  events.some((event) => event.type === 'discarded' || event.type === 'handStarted');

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
    const room: Room = {
      gameId: this.ctx.id.toString(),
      mode,
      createdAt,
      seats: [{ ...emptySeat(), token, name }, emptySeat()],
      rematchOf: null,
      rematchVotes: [false, false],
      rematchGameId: null,
    };
    await putRoom(this.ctx.storage, room);
    await this.schedule(room, null);
    return new Response(null, { status: 204 });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // A message that was in flight when we closed the socket is still delivered.
    // Sending to that socket throws, which would reset the room.
    if (ws.readyState !== WebSocket.READY_STATE_OPEN) {
      return;
    }
    const parsed = typeof message === 'string' ? parseClientMessage(message) : null;
    const attachment = ws.deserializeAttachment() as Attachment | null;
    if (attachment !== null) {
      // A joined socket has its seat, and rematch is not handled yet.
      if (!parsed?.ok || parsed.value.type === 'join' || parsed.value.type === 'rematch') {
        sendError(ws, 'bad-message');
        return;
      }
      await this.play(ws, attachment.seat, parsed.value);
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

  /** Applies a move of `seat`. A refused move changes nothing and is answered
   *  to the sender only. */
  private async play(ws: WebSocket, seat: PlayerIndex, intent: Intent): Promise<void> {
    const game = await getGame(this.ctx.storage);
    if (!game) {
      sendError(ws, 'not-started');
      return;
    }
    const room = (await getRoom(this.ctx.storage))!;
    const applied = applyIntent(game, seat, intent);
    if (!applied.ok) {
      sendError(ws, applied.error);
      return;
    }
    const { events } = applied.value;
    await this.commit(room, applied.value.game, events, endsTurn(events));
  }

  /** Stores a changed game with its events and the next turn deadline, sets
   *  the alarm and broadcasts the change. */
  private async commit(
    room: Room,
    changed: StoredGame,
    events: GameEvent[],
    newTurn: boolean,
  ): Promise<void> {
    const game = { ...changed, deadline: deadlineAfter(room, changed, newTurn) };
    // No await between the writes: they are stored together or not at all.
    appendEvent(this.ctx.storage, Date.now(), events);
    await Promise.all([putGame(this.ctx.storage, game), this.schedule(room, game)]);
    this.broadcast(room, game, events);
  }

  /** Sets the one alarm of the room to whatever is due next. */
  private schedule(room: Room, game: StoredGame | null): Promise<void> {
    const at = nextAlarm(room, game, Date.now());
    return at === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(at);
  }

  /** Sends every joined socket its own view, after the events that led to it.
   *  The result follows the final view. */
  private broadcast(room: Room, game: StoredGame, events: GameEvent[] = []): void {
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (attachment && ws.readyState === WebSocket.READY_STATE_OPEN) {
        if (events.length > 0) {
          send(ws, { type: 'events', events: eventsFor(events, attachment.seat) });
        }
        send(ws, stateFor(room, game, attachment.seat));
        if (game.state.status === 'finished') {
          send(ws, gameOverFor(room, game));
        }
      }
    }
  }

  /** Deals the first hand and sends every joined socket its own view. */
  private async deal(room: Room): Promise<void> {
    const { seed, seedHash } = await createSeed();
    // The coin toss: one random bit picks the starter.
    const starter = (crypto.getRandomValues(new Uint8Array(1))[0]! & 1) as PlayerIndex;
    const dealt: StoredGame = {
      state: newGame(room.mode, seed, starter),
      seed,
      seedHash,
      deadline: null,
      pausedRemaining: null,
      graceDeadline: null,
    };
    const game = { ...dealt, deadline: deadlineAfter(room, dealt, true) };
    await Promise.all([putGame(this.ctx.storage, game), this.schedule(room, game)]);
    this.broadcast(room, game);
  }

  /** Expires a room that nobody joined: all of its storage is deleted. In a
   *  dealt game, plays the timeout move when the turn deadline has passed. */
  override async alarm(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room) {
      return;
    }
    if (room.seats[1].token === null) {
      await this.ctx.storage.deleteAll();
      return;
    }
    const game = await getGame(this.ctx.storage);
    if (!game) {
      return;
    }
    if (game.deadline === null || game.deadline > Date.now()) {
      await this.schedule(room, game);
      return;
    }
    const timedOut = applyTimeout(game.state);
    if (!timedOut.ok) {
      // A running game has a deadline, so this is a turn that cannot advance.
      throw new Error(`timeout move failed: ${JSON.stringify(timedOut.error)}`);
    }
    const { state, events } = timedOut.value;
    // A timeout always ends the turn.
    await this.commit(room, { ...game, state }, events, true);
  }
}
