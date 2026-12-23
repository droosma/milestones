import { DurableObject } from 'cloudflare:workers';

import {
  type GameEvent,
  type PlayerIndex,
  type ProfileId,
  applyAbandon,
  applyTimeout,
  newGame,
  other,
  viewFor,
} from '@milestones/engine';
import {
  type ErrorCode,
  type Intent,
  type ServerMessage,
  parseClientMessage,
} from '@milestones/protocol';

import {
  DEPLOY_MIN_TURN_MS,
  GRACE_MS,
  JOIN_TIMEOUT_MS,
  KEEP_FINISHED_MS,
  graceDeadline,
  inGrace,
  nextAlarm,
  saveDelay,
  turnSeconds,
  voteEndsAt,
} from './clock.js';
import type { Env } from './env.js';
import { type FinishedGame, saveGame } from './games.js';
import type { LogEntry } from './log.js';
import { claimOpenGame, removeOpenGame } from './openGames.js';
import { applyIntent } from './play.js';
import { getPlayer } from './players.js';
import { eventsFor } from './privacy.js';
import { putRematchInvite, removeRematchInvite } from './rematchInvites.js';
import { createSeed } from './shuffle.js';
import { recordOf, summarize } from './summary.js';
import {
  type Ending,
  type Room,
  type Seat,
  type StoredGame,
  appendEvent,
  getGame,
  getRoom,
  listEvents,
  putGame,
  putRoom,
} from './storage.js';

/** How long a finished room waits to try again after it could not create the
 *  rematch room. */
export const REMATCH_RETRY_MS = 5000;

/** The close code of a socket that a newer socket of its seat replaced. The
 *  client does not reconnect after it. */
const REPLACED_CLOSE_CODE = 4000;

/** A seat that is taken when the room is created. */
type SeatInit = { playerId: string; name: string };

/** The body of the internal `POST /init`, sent by the Worker for a new game
 *  and by a finished room for its rematch. */
export type InitBody = {
  mode: ProfileId;
  seats: [SeatInit] | [SeatInit, SeatInit];
  rematchOf: string | null;
};

/** The body of the internal `POST /rematch`, the answer of a player to a
 *  rematch request, sent by the Worker. */
export type AnswerBody = { playerId: string; accept: boolean };

/** Kept on every socket; it survives hibernation. The socket has joined once
 *  it has a seat. */
type Attachment = {
  player: { id: string; name: string };
  seat: PlayerIndex | null;
};

const ERROR_TEXT = {
  'bad-message': 'This message is not supported',
  'not-joined': 'Join the game first',
  'room-full': 'This game already has two players',
  'too-many-games': 'You already have the most open games allowed',
  unavailable: 'The server could not add the game. Try again in a moment',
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

type RematchRefusal = Extract<ServerMessage, { type: 'gameOver' }>['rematchRefused'];

const noRematch = () => Response.json({ error: 'no-rematch' }, { status: 404 });

const attachmentOf = (ws: WebSocket) => ws.deserializeAttachment() as Attachment;

/** The signed-in player of an upgrade, as the Worker names them. */
function playerFrom({ headers }: Request): Attachment['player'] {
  const id = headers.get('X-Player-Id')!;
  const name = decodeURIComponent(headers.get('X-Player-Name')!);
  return { id, name };
}

const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));

const sendError = (ws: WebSocket, code: ErrorCode) =>
  send(ws, { type: 'error', code, message: ERROR_TEXT[code] });

/** Turns a socket away: the error, then the close. */
function refuse(ws: WebSocket, code: 'room-full' | 'too-many-games' | 'expired'): void {
  sendError(ws, code);
  ws.close(1008, code);
}

/** The `state` message for one seat: only what that seat may see. */
function stateFor(room: Room, game: StoredGame, seat: PlayerIndex): ServerMessage {
  const seatInfo = (info: Seat) => ({
    name: info.name,
    connected: info.connected,
    graceUsed: info.graceUsed,
    graceEndsAt: inGrace(info) ? info.graceDeadline! : null,
  });
  return {
    type: 'state',
    view: viewFor(game.state, seat),
    seats: [seatInfo(room.seats[0]), seatInfo(room.seats[1])],
    deadline: game.deadline,
    paused: game.pausedRemaining !== null,
    pausedRemaining: game.pausedRemaining,
    seedHash: game.seedHash,
  };
}

/** Whether the seat lost its socket because the server was replaced, not because the player left. */
function lostToDeploy(seat: Seat, currentVersion: string): boolean {
  return seat.version !== currentVersion;
}

const emptySeat = (): Seat => ({
  playerId: null,
  name: null,
  connected: false,
  graceUsed: false,
});

/** The ending of a finished room that has none yet: nothing to do. A room that
 *  finished before games were saved keeps this one. */
const settled = (endedAt: number): Ending => ({
  endedAt,
  saved: true,
  saveAttempts: 0,
  nextSaveAt: null,
  rematchRetryAt: null,
});

/** The row of a finished game, from what its room keeps. */
function finishedGame(
  room: Room,
  { state, seed }: StoredGame,
  log: FinishedGame['log'],
): FinishedGame {
  // The log of a dealt game starts with the deal.
  const { at, entry } = log[0]!;
  const [first, second] = room.seats;
  return {
    gameId: room.gameId,
    mode: room.mode,
    startedAt: at,
    endedAt: room.ending!.endedAt,
    starter: (entry as Extract<LogEntry, { type: 'deal' }>).starter,
    winner: state.winner!,
    endReason: state.endReason!,
    hands: state.handNumber,
    seed,
    rematchOf: room.rematchOf,
    playerIds: [first.playerId ?? null, second.playerId ?? null],
    log,
  };
}

type Timers = Pick<StoredGame, 'deadline' | 'pausedRemaining' | 'graceDeadline'>;

/** The timers after a change: none once the game ended, the running ones
 *  within a turn. A new turn gets its full time, held back while its player
 *  is away. */
function timersAfter(room: Room, game: StoredGame, newTurn: boolean): Timers {
  const { status, current } = game.state;
  if (status === 'finished') {
    return { deadline: null, pausedRemaining: null, graceDeadline: null };
  }
  if (!newTurn) {
    return game;
  }
  const turn = turnSeconds(room.mode) * 1000;
  const away = inGrace(room.seats[current]);
  return {
    deadline: away ? null : Date.now() + turn,
    pausedRemaining: away ? turn : null,
    graceDeadline: game.graceDeadline,
  };
}

/** Takes a seat that came back out of its reconnect window, which changes
 *  `room`. Its own paused turn runs on with the time that was left. */
function resume(room: Room, game: StoredGame, seat: PlayerIndex): StoredGame {
  delete room.seats[seat].graceDeadline;
  delete room.seats[seat].lostToDeploy;
  const resumed = { ...game, graceDeadline: graceDeadline(room) };
  if (game.state.current !== seat || game.pausedRemaining === null) {
    return resumed;
  }
  return { ...resumed, deadline: Date.now() + game.pausedRemaining, pausedRemaining: null };
}

/** Whether a move ended a turn: a discard does (also a Block, which gives the
 *  same player the next turn), and so does the deal of a new hand. */
const endsTurn = (events: GameEvent[]) =>
  events.some((event) => event.type === 'discarded' || event.type === 'handStarted');

export class GameRoom extends DurableObject<Env> {
  /** The game that the last change finished, until `saveFinished` takes it. */
  private unsaved: { room: Room; game: StoredGame } | null = null;

  override async fetch(request: Request): Promise<Response> {
    // The Worker forwards only WebSocket upgrades of `GET /api/games/:id` here.
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ player: playerFrom(request), seat: null } satisfies Attachment);
      return new Response(null, { status: 101, webSocket: client });
    }
    const { pathname } = new URL(request.url);
    // Asked by the finished room that links to this one as its rematch.
    if (request.method === 'GET' && pathname === '/status') {
      return new Response(null, { status: (await getRoom(this.ctx.storage)) ? 204 : 404 });
    }
    if (request.method === 'POST' && pathname === '/rematch') {
      const body = await request.json<AnswerBody>();
      return this.ctx.blockConcurrencyWhile(() => this.answerRematch(body));
    }
    if (request.method !== 'POST' || pathname !== '/init') {
      return new Response('Not found', { status: 404 });
    }
    const { mode, seats, rematchOf } = await request.json<InitBody>();
    const [first, second] = seats.map((seat): Seat => ({ ...emptySeat(), ...seat }));
    const createdAt = Date.now();
    const room: Room = {
      gameId: this.ctx.id.toString(),
      mode,
      createdAt,
      seats: [first!, second ?? emptySeat()],
      rematchOf,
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
    const { player, seat } = attachmentOf(ws);
    if (seat !== null) {
      // A joined socket has its seat.
      if (!parsed?.ok || parsed.value.type === 'join') {
        sendError(ws, 'bad-message');
        return;
      }
      if (parsed.value.type === 'rematch') {
        // One vote at a time: a second vote must not run while the rematch
        // room is being created and create another one.
        await this.ctx.blockConcurrencyWhile(() => this.rematch(ws, seat));
        return;
      }
      await this.play(ws, seat, parsed.value);
      return;
    }
    if (!parsed?.ok || parsed.value.type !== 'join') {
      sendError(ws, 'not-joined');
      return;
    }
    // One join at a time: the deal awaits the seed hash, and a second join
    // must not run in between and deal again.
    await this.ctx.blockConcurrencyWhile(() => this.join(ws, player));
    await this.saveFinished();
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.drop(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.drop(ws);
  }

  /** Handles the loss of a socket. It waits for a running join, so that a drop
   *  during the deal sees the dealt game. */
  private async drop(ws: WebSocket): Promise<void> {
    const { seat } = attachmentOf(ws);
    if (seat !== null) {
      await this.ctx.blockConcurrencyWhile(() => this.disconnect(seat));
      await this.saveFinished();
    }
  }

  /** Marks the seat of a lost socket disconnected. In a running game the first
   *  drop opens the reconnect window, which uses up the one of the game, and
   *  pauses the seat's own turn; a second one abandons the game. A drop by a
   *  deploy only opens the window. */
  private async disconnect(seat: PlayerIndex): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    // A close can follow an error of the same socket: the seat is then already
    // disconnected.
    if (!room || !room.seats[seat].connected) {
      return;
    }
    const dropped = room.seats[seat];
    dropped.connected = false;
    const byDeploy = lostToDeploy(dropped, this.env.CF_VERSION.id);
    if (byDeploy) {
      dropped.lostToDeploy = true;
    } else {
      delete dropped.lostToDeploy;
    }
    const game = await getGame(this.ctx.storage);
    if (!game || game.state.status === 'finished') {
      await putRoom(this.ctx.storage, room);
      return;
    }
    if (!byDeploy && dropped.graceUsed) {
      // No await up to the writes of the abandon: they are stored with the drop.
      appendEvent(this.ctx.storage, Date.now(), { type: 'drop', seat });
      await this.abandon(room, game, seat);
      return;
    }
    const now = Date.now();
    if (!byDeploy) {
      dropped.graceUsed = true;
    }
    dropped.graceDeadline = now + GRACE_MS;
    const changed: StoredGame = { ...game, graceDeadline: graceDeadline(room) };
    if (game.state.current === seat && game.deadline !== null) {
      // A deploy can be noticed only after the turn ran out.
      const least = byDeploy ? DEPLOY_MIN_TURN_MS : 0;
      changed.pausedRemaining = Math.max(least, game.deadline - now);
      changed.deadline = null;
    }
    // No await between the writes: they are stored together or not at all.
    if (!byDeploy) {
      appendEvent(this.ctx.storage, now, { type: 'drop', seat });
    }
    await Promise.all([
      putRoom(this.ctx.storage, room),
      putGame(this.ctx.storage, changed),
      this.schedule(room, changed),
    ]);
    this.broadcast(room, changed);
  }

  /** A restart can close sockets without `webSocketClose`: drops each seat of a
   *  running game that a deploy left marked connected without a socket. Runs
   *  only inside `blockConcurrencyWhile`, which the caller holds. */
  private async dropLostSeats(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    if (!room || !game || game.state.status === 'finished') {
      return;
    }
    const open = new Set(this.joinedSockets().map(({ seat }) => seat));
    for (const seat of [0, 1] as const) {
      const info = room.seats[seat];
      if (info.connected && !open.has(seat) && lostToDeploy(info, this.env.CF_VERSION.id)) {
        await this.disconnect(seat);
      }
    }
  }

  /** Closes the other sockets of `seat`, which the joining one replaces.
   *  A replaced socket loses its seat, so its close is no
   *  drop. */
  private replaceSockets(seat: PlayerIndex): void {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = attachmentOf(socket);
      if (attachment.seat !== seat) {
        continue;
      }
      socket.serializeAttachment({ ...attachment, seat: null } satisfies Attachment);
      if (socket.readyState === WebSocket.READY_STATE_OPEN) {
        socket.close(REPLACED_CLOSE_CODE, 'replaced');
      }
    }
  }

  /** Ends the game because `seat` left for good. */
  private async abandon(room: Room, game: StoredGame, seat: PlayerIndex): Promise<void> {
    const abandoned = applyAbandon(game.state, seat);
    if (!abandoned.ok) {
      throw new Error(`abandon failed: ${abandoned.error}`);
    }
    const { state, events } = abandoned.value;
    // The game is over, so `commit` stores the room too.
    await this.commit(room, { ...game, state }, { type: 'abandon', seat, events }, false);
  }

  /** Abandons the game for the seat whose reconnect window ran out. Returns
   *  whether there was one. */
  private async abandonExpired(room: Room, game: StoredGame): Promise<boolean> {
    if (game.graceDeadline === null || game.graceDeadline > Date.now()) {
      return false;
    }
    // A rejoin recomputes `graceDeadline`, so the seat that owns it is gone.
    const gone = room.seats.findIndex(
      (seat) => inGrace(seat) && seat.graceDeadline === game.graceDeadline,
    );
    await this.abandon(room, game, gone as PlayerIndex);
    return true;
  }

  /** The seat that the socket takes, which changes `room`: that of its player,
   *  else the empty second one. */
  private claimSeat(room: Room, player: Attachment['player']): PlayerIndex | 'room-full' {
    const own = room.seats.findIndex((seat) => seat.playerId === player.id);
    if (own !== -1) {
      return own as PlayerIndex;
    }
    if (room.seats[1].playerId) {
      return 'room-full';
    }
    room.seats[1] = { ...emptySeat(), playerId: player.id, name: player.name, connected: true };
    return 1;
  }

  /** Whether both seats have a joined, open socket. The stored `connected` flag
   *  is not enough: a deploy can close a socket without `webSocketClose`. */
  private readyToDeal(): boolean {
    return new Set(this.joinedSockets().map(({ seat }) => seat)).size === 2;
  }

  /** Seats the socket, then deals or sends the current state. A seat that comes
   *  back to a running game resumes it for both players. Runs only inside
   *  `blockConcurrencyWhile`, which the caller holds. */
  private async join(ws: WebSocket, player: Attachment['player']): Promise<void> {
    await this.dropLostSeats();
    let room = await getRoom(this.ctx.storage);
    if (!room) {
      refuse(ws, 'expired');
      return;
    }
    // The alarm can be late: a window that ran out ends the game before anyone
    // is seated again.
    const running = await getGame(this.ctx.storage);
    if (running && (await this.abandonExpired(room, running))) {
      // The save changed the stored room.
      room = (await getRoom(this.ctx.storage))!;
    }
    const playersBefore = room.seats.map((taken) => taken.playerId);
    const seat = this.claimSeat(room, player);
    if (typeof seat === 'string') {
      refuse(ws, seat);
      return;
    }
    // A new seat counts toward the limit before the player gets it.
    const newSeat = room.seats[seat].playerId !== playersBefore[seat];
    if (newSeat && !(await this.takePlace(ws, room, player))) {
      return;
    }
    const returning = !room.seats[seat].connected;
    room.seats[seat].connected = true;
    room.seats[seat].version = this.env.CF_VERSION.id;
    const game = await getGame(this.ctx.storage);
    // The one who was there first gets the full time again to come back.
    const restartsWait = newSeat && !game;
    if (restartsWait) {
      room.waitingSince = Date.now();
    }
    // Read before `resume`, which removes the window.
    const closesWindow = room.seats[seat].graceDeadline !== undefined;
    const afterDeploy = room.seats[seat].lostToDeploy;
    const resumed =
      returning && game && game.state.status !== 'finished' ? resume(room, game, seat) : null;
    // No await between the writes: they are stored together or not at all.
    if (resumed && closesWindow) {
      appendEvent(this.ctx.storage, Date.now(), {
        type: 'rejoin',
        seat,
        ...(afterDeploy && { afterDeploy }),
      });
    }
    await Promise.all([
      putRoom(this.ctx.storage, room),
      ...(resumed ? [putGame(this.ctx.storage, resumed), this.schedule(room, resumed)] : []),
      ...(restartsWait ? [this.schedule(room, null)] : []),
    ]);
    this.replaceSockets(seat);
    ws.serializeAttachment({ player, seat } satisfies Attachment);
    const opponentName = room.seats[other(seat)].name;
    send(ws, { type: 'joined', seat, gameId: room.gameId, opponentName });

    if (resumed) {
      this.broadcast(room, resumed);
    } else if (game) {
      send(ws, stateFor(room, game, seat));
      if (game.state.status === 'finished') {
        // The client follows a linked rematch, so do not send it to a gone one.
        if (await this.forgetExpiredRematch(room)) {
          // The alarm has nothing left to clear, so tell the other one here.
          this.sendResult(room, game);
        } else {
          send(ws, this.gameOverFor(room, game, seat));
        }
      }
    } else if (this.readyToDeal()) {
      await this.deal(room);
    }
  }

  /** Counts the game toward the limit of the player. Turns the socket away,
   *  and returns false, at the limit or when D1 fails. */
  private async takePlace(
    ws: WebSocket,
    { gameId, mode }: Room,
    { id }: Attachment['player'],
  ): Promise<boolean> {
    try {
      const row = { gameId, playerId: id, mode, openedAt: Date.now() };
      if (await claimOpenGame(this.env.DB, row)) {
        return true;
      }
      refuse(ws, 'too-many-games');
    } catch (error) {
      console.error('could not add the open game', error);
      // Not a refusal: the client connects again.
      sendError(ws, 'unavailable');
      ws.close(1011, 'unavailable');
    }
    return false;
  }

  /** Frees the place of the game for its players. A failure is logged. */
  private async forgetOpenGame(gameId: string): Promise<void> {
    try {
      await removeOpenGame(this.env.DB, gameId);
    } catch (error) {
      console.error('could not remove the open game', error);
    }
  }

  /** Records the vote of `seat` for a rematch and tells both seats. Once both
   *  seats voted, opens the rematch room. */
  private async rematch(ws: WebSocket, seat: PlayerIndex): Promise<void> {
    const game = await getGame(this.ctx.storage);
    if (game?.state.status !== 'finished') {
      sendError(ws, 'not-started');
      return;
    }
    const room = (await getRoom(this.ctx.storage))!;
    await this.forgetExpiredRematch(room);
    const repeated = room.rematchVotes[seat];
    const first = !room.rematchVotes.some(Boolean);
    room.rematchVotes[seat] = true;
    if (first) {
      room.rematchAskedAt = Date.now();
    }
    await putRoom(this.ctx.storage, room);
    if (!room.rematchVotes.every(Boolean)) {
      if (!repeated) {
        await this.schedule(room, game);
        this.sendResult(room, game);
        // After the result: a slow D1 must not delay the answer.
        await this.invite(room, seat);
      }
    } else if (room.rematchGameId === null) {
      await this.openRematch(room, game);
    }
  }

  /** Accepts or declines the rematch that the other player asked for. The
   *  votes of this room decide, not the row in D1. Runs only inside
   *  `blockConcurrencyWhile`, which the caller holds. */
  private async answerRematch({ playerId, accept }: AnswerBody): Promise<Response> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    if (!room || game?.state.status !== 'finished') {
      return noRematch();
    }
    const seat = room.seats.findIndex((taken) => taken.playerId === playerId) as PlayerIndex | -1;
    if (seat === -1) {
      return noRematch();
    }
    if (await this.forgetExpiredRematch(room)) {
      this.sendResult(room, game);
    }
    const asked = room.rematchVotes[other(seat)];
    if (!accept) {
      // Both votes without a room: an accept failed, and can still be taken back.
      if (!asked || room.rematchGameId !== null) {
        return noRematch();
      }
      room.rematchVotes = [false, false];
      await putRoom(this.ctx.storage, room);
      await this.schedule(room, game);
      await this.forgetInvite(room.gameId);
      this.sendResult(room, game, { reason: 'declined', seat });
      return new Response(null, { status: 204 });
    }
    if (!asked) {
      return noRematch();
    }
    // A repeated answer gets the room that is open already.
    if (room.rematchGameId !== null) {
      return Response.json({ gameId: room.rematchGameId });
    }
    room.rematchVotes[seat] = true;
    await putRoom(this.ctx.storage, room);
    const refused = await this.openRematch(room, game);
    if (refused) {
      const player = refused.seat === seat ? 'you' : 'opponent';
      return Response.json({ error: refused.reason, player }, { status: 409 });
    }
    // Null when D1 or the new room failed: the votes are kept.
    return room.rematchGameId === null
      ? Response.json({ error: 'unavailable' }, { status: 503 })
      : Response.json({ gameId: room.rematchGameId });
  }

  /** Shows the request of `seat` to the other player, also after they left.
   *  A failure is logged: both can still agree in this room. */
  private async invite(room: Room, seat: PlayerIndex): Promise<void> {
    const askerId = room.seats[seat].playerId;
    const askedId = room.seats[other(seat)].playerId;
    // Rooms written before sign-in have seats without a player.
    if (!askerId || !askedId) {
      return;
    }
    try {
      const { gameId, mode, rematchAskedAt } = room;
      const row = { gameId, askerId, askedId, mode, askedAt: rematchAskedAt! };
      await putRematchInvite(this.env.DB, row);
    } catch (error) {
      console.error('could not add the rematch request', error);
    }
  }

  /** Removes the request of this room. A failure is logged: the row ends by
   *  itself. */
  private async forgetInvite(gameId: string): Promise<void> {
    try {
      await removeRematchInvite(this.env.DB, gameId);
    } catch (error) {
      console.error('could not remove the rematch request', error);
    }
  }

  /** Clears a rematch vote that got no answer in time, so that a late answer
   *  opens no game. Returns whether it did. Runs only inside
   *  `blockConcurrencyWhile`, which the caller holds. */
  private async forgetUnansweredVote(room: Room): Promise<boolean> {
    const endsAt = voteEndsAt(room);
    if (endsAt === null || endsAt > Date.now()) {
      return false;
    }
    room.rematchVotes = [false, false];
    await putRoom(this.ctx.storage, room);
    await this.forgetInvite(room.gameId);
    return true;
  }

  /** Counts the rematch `id` toward the limit of both seats. Returns why a
   *  seat cannot start it, or undefined when both can. Throws when D1 fails. */
  private async claimRematch({ gameId, mode, seats }: Room, id: string): Promise<RematchRefusal> {
    const openedAt = Date.now();
    for (const seat of [0, 1] as const) {
      const playerId = seats[seat].playerId!;
      if (!(await getPlayer(this.env.DB, playerId))) {
        return { reason: 'player-gone', seat };
      }
      // The finished game still has its row while its save is not done.
      const row = { gameId: id, playerId, mode, openedAt };
      if (!(await claimOpenGame(this.env.DB, row, gameId))) {
        return { reason: 'too-many-games', seat };
      }
    }
    return undefined;
  }

  /** Creates the rematch room and tells both seats its id. When a seat cannot
   *  start a game, clears the votes and tells both seats why. When D1 or the
   *  new room fails, the votes are kept, both seats are told of them and the
   *  alarm tries again. Returns the refusal, if there is one. */
  private async openRematch(room: Room, game: StoredGame): Promise<RematchRefusal> {
    const id = this.env.GAME_ROOM.newUniqueId();
    const seatInit = ({ playerId, name }: Seat): SeatInit => ({
      playerId: playerId!,
      name: name!,
    });
    const init: InitBody = {
      mode: room.mode,
      seats: [seatInit(room.seats[0]), seatInit(room.seats[1])],
      rematchOf: room.gameId,
    };
    let created = false;
    let refused: RematchRefusal;
    // A rejection that escapes `blockConcurrencyWhile` resets this room.
    try {
      refused = await this.claimRematch(room, id.toString());
      if (!refused) {
        const response = await this.env.GAME_ROOM.get(id).fetch('https://room/init', {
          method: 'POST',
          body: JSON.stringify(init),
        });
        created = response.ok;
      }
    } catch (error) {
      console.error('could not open the rematch', error);
    }
    if (created) {
      room.rematchGameId = id.toString();
    } else {
      await this.forgetOpenGame(id.toString());
    }
    if (refused) {
      room.rematchVotes = [false, false];
    }
    room.ending ??= settled(Date.now());
    room.ending.rematchRetryAt = created || refused ? null : Date.now() + REMATCH_RETRY_MS;
    await Promise.all([putRoom(this.ctx.storage, room), this.schedule(room, game)]);
    // Kept while D1 or the new room fails, so the answer can be given again.
    if (created || refused) {
      await this.forgetInvite(room.gameId);
    }
    this.sendResult(room, game, refused);
    return refused;
  }

  /** Sends every joined socket the result with the state of the rematch. */
  private sendResult(room: Room, game: StoredGame, refused?: RematchRefusal): void {
    for (const { socket, seat } of this.joinedSockets()) {
      send(socket, { ...this.gameOverFor(room, game, seat), rematchRefused: refused });
    }
  }

  /** The `gameOver` message of a finished game for one seat; it reveals the
   *  seed. A room that finished without stored summaries or record reads them
   *  from its log. */
  private gameOverFor(
    room: Room,
    { state, seed }: StoredGame,
    seat: PlayerIndex,
  ): Extract<ServerMessage, { type: 'gameOver' }> {
    room.summaries ??= summarize(listEvents(this.ctx.storage));
    room.record ??= recordOf(listEvents(this.ctx.storage));
    return {
      type: 'gameOver',
      winner: state.winner!,
      endReason: state.endReason!,
      seed,
      rematchVotes: room.rematchVotes,
      rematchGameId: room.rematchGameId,
      summary: room.summaries[seat],
      ...room.record,
    };
  }

  /** Unlinks a rematch room that expired and clears an unanswered vote, so the
   *  players can ask again. Returns whether it cleared a vote. Writes
   *  `room` back after a fetch, so it runs only inside `blockConcurrencyWhile`,
   *  which the caller holds. */
  private async forgetExpiredRematch(room: Room): Promise<boolean> {
    if (room.rematchGameId === null) {
      return this.forgetUnansweredVote(room);
    }
    const id = this.env.GAME_ROOM.idFromString(room.rematchGameId);
    const expired = await this.env.GAME_ROOM.get(id)
      .fetch('https://room/status')
      .then(
        (response) => response.status === 404,
        // Unreachable is not expired: keep the link.
        () => false,
      );
    if (!expired) {
      return false;
    }
    room.rematchGameId = null;
    room.rematchVotes = [false, false];
    await putRoom(this.ctx.storage, room);
    return false;
  }

  /** Applies a move of `seat`. A refused move changes nothing and is answered
   *  to the sender only. */
  private async play(ws: WebSocket, seat: PlayerIndex, intent: Intent): Promise<void> {
    await this.ctx.blockConcurrencyWhile(() => this.dropLostSeats());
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
    const entry = { type: 'move', seat, intent, events } as const;
    await this.commit(room, applied.value.game, entry, endsTurn(events));
    await this.saveFinished();
  }

  /** Stores a changed game with its log entry and the next timers, sets the
   *  alarm and broadcasts the events of the change. A change that finishes the
   *  game leaves it for `saveFinished`. */
  private async commit(
    room: Room,
    changed: StoredGame,
    entry: Extract<LogEntry, { events: GameEvent[] }>,
    newTurn: boolean,
  ): Promise<void> {
    const game = { ...changed, ...timersAfter(room, changed, newTurn) };
    const now = Date.now();
    const finished = game.state.status === 'finished';
    if (finished) {
      // The alarm saves the game if the room restarts before it is saved.
      room.ending = {
        ...settled(now),
        saved: false,
        nextSaveAt: now + saveDelay(1),
      };
    }
    // No await between the writes: they are stored together or not at all.
    appendEvent(this.ctx.storage, now, entry);
    if (finished) {
      // Once, with the last entry: a rejoin does not read the log again.
      const log = listEvents(this.ctx.storage);
      room.summaries = summarize(log);
      room.record = recordOf(log);
    }
    await Promise.all([
      putGame(this.ctx.storage, game),
      ...(finished ? [putRoom(this.ctx.storage, room)] : []),
      this.schedule(room, game),
    ]);
    this.broadcast(room, game, entry.events);
    if (finished) {
      this.unsaved = { room, game };
    }
  }

  /** Saves the game that a change just finished. Call it outside
   *  `blockConcurrencyWhile`: a slow D1 must not hold back the room. */
  private async saveFinished(): Promise<void> {
    const ended = this.unsaved;
    this.unsaved = null;
    if (ended) {
      await this.save(ended.room, ended.game);
    }
  }

  /** Saves the finished game and frees its places among the open games. A
   *  failure sets the time of the next attempt. */
  private async save(room: Room, game: StoredGame): Promise<void> {
    let saved = true;
    try {
      await saveGame(this.env.DB, finishedGame(room, game, listEvents(this.ctx.storage)));
      await removeOpenGame(this.env.DB, room.gameId);
    } catch {
      saved = false;
      console.error('could not save the game', room.gameId);
    }
    // The room can have changed while D1 was busy, so read it again, and not
    // while a join or a rematch holds an older copy.
    await this.ctx.blockConcurrencyWhile(async () => {
      const current = (await getRoom(this.ctx.storage))!;
      const ending = current.ending!;
      // The alarm can run beside a slow first save.
      if (ending.saved) {
        return;
      }
      ending.saved = saved;
      ending.saveAttempts += 1;
      ending.nextSaveAt = saved ? null : Date.now() + saveDelay(ending.saveAttempts);
      await Promise.all([putRoom(this.ctx.storage, current), this.schedule(current, game)]);
    });
  }

  /** Deletes all storage of the room and turns away every open socket. */
  private async expire(gameId: string): Promise<void> {
    await this.ctx.storage.deleteAll();
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.READY_STATE_OPEN) {
        refuse(socket, 'expired');
      }
    }
    await this.forgetOpenGame(gameId);
    await this.forgetInvite(gameId);
  }

  /** The alarm of a finished room. It has more than one reason to fire, so it
   *  does only what is due and then sets the alarm for the rest. */
  private async finishedAlarm(game: StoredGame): Promise<void> {
    const expired = await this.ctx.blockConcurrencyWhile(async () => {
      const room = (await getRoom(this.ctx.storage))!;
      const { ending } = room;
      if (ending?.saved && ending.endedAt + KEEP_FINISHED_MS <= Date.now()) {
        await this.expire(room.gameId);
        return true;
      }
      if (await this.forgetUnansweredVote(room)) {
        this.sendResult(room, game);
      }
      const retryAt = room.ending?.rematchRetryAt ?? null;
      // A room without an ending set its alarm only for the rematch.
      if (room.ending && (retryAt === null || retryAt > Date.now())) {
        return false;
      }
      if (room.ending) {
        room.ending.rematchRetryAt = null;
        await putRoom(this.ctx.storage, room);
      }
      const agreed = room.rematchVotes.every(Boolean) && room.rematchGameId === null;
      if (agreed && this.joinedSockets().length > 0) {
        await this.openRematch(room, game);
      }
      return false;
    });
    if (expired) {
      return;
    }
    const room = (await getRoom(this.ctx.storage))!;
    const nextSaveAt = room.ending?.nextSaveAt ?? null;
    if (nextSaveAt !== null && nextSaveAt <= Date.now()) {
      await this.save(room, game);
    }
    // The alarm that fired is gone: set it for what is still to come.
    await this.ctx.blockConcurrencyWhile(async () => {
      await this.schedule((await getRoom(this.ctx.storage))!, game);
    });
  }

  /** Sets the one alarm of the room to whatever is due next. */
  private schedule(room: Room, game: StoredGame | null): Promise<void> {
    const at = nextAlarm(room, game, Date.now());
    return at === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(at);
  }

  /** The open sockets that have joined, each with its seat. */
  private joinedSockets(): { socket: WebSocket; seat: PlayerIndex }[] {
    return this.ctx.getWebSockets().flatMap((socket) => {
      const { seat } = attachmentOf(socket);
      return seat !== null && socket.readyState === WebSocket.READY_STATE_OPEN
        ? [{ socket, seat }]
        : [];
    });
  }

  /** Sends every joined socket its own view, after the events that led to it.
   *  The result follows the final view. */
  private broadcast(room: Room, game: StoredGame, events: GameEvent[] = []): void {
    for (const { socket, seat } of this.joinedSockets()) {
      if (events.length > 0) {
        send(socket, { type: 'events', events: eventsFor(events, seat) });
      }
      send(socket, stateFor(room, game, seat));
      if (game.state.status === 'finished') {
        send(socket, this.gameOverFor(room, game, seat));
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
    const game = { ...dealt, ...timersAfter(room, dealt, true) };
    // No await between the writes: they are stored together or not at all.
    appendEvent(this.ctx.storage, Date.now(), { type: 'deal', starter });
    await Promise.all([putGame(this.ctx.storage, game), this.schedule(room, game)]);
    this.broadcast(room, game);
  }

  /** Expires a room whose wait for the deal is over. Runs only inside
   *  `blockConcurrencyWhile`, which the caller holds: a join that ran since the
   *  alarm fired may have dealt or restarted the wait. */
  private async expireUndealt(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room || (await getGame(this.ctx.storage))) {
      return;
    }
    if (room.waitingSince !== undefined && room.waitingSince + JOIN_TIMEOUT_MS > Date.now()) {
      await this.schedule(room, null);
      return;
    }
    await this.expire(room.gameId);
  }

  /** Before the deal: expires a room that was not dealt in time: deletes all of
   *  its storage and turns away whoever waits. In a running game:
   *  abandons it when a reconnect window ran out, and plays the timeout move
   *  when the turn deadline has passed. After the end: deletes a saved room
   *  that was kept long enough, else does what is due of trying again to open
   *  an agreed rematch, while a player still waits, of clearing an unanswered
   *  rematch vote and of saving the game. */
  override async alarm(): Promise<void> {
    await this.ctx.blockConcurrencyWhile(() => this.dropLostSeats());
    const room = await getRoom(this.ctx.storage);
    if (!room) {
      return;
    }
    const game = await getGame(this.ctx.storage);
    if (game?.state.status === 'finished') {
      await this.finishedAlarm(game);
      return;
    }
    if (!game) {
      await this.ctx.blockConcurrencyWhile(() => this.expireUndealt());
      return;
    }
    if (await this.abandonExpired(room, game)) {
      await this.saveFinished();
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
    const seat = game.state.current;
    // A timeout always ends the turn.
    await this.commit(room, { ...game, state }, { type: 'timeout', seat, events }, true);
    await this.saveFinished();
  }
}
