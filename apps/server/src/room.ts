import { DurableObject } from 'cloudflare:workers';

import {
  type BotLevel,
  type ModeId,
  type PlayerIndex,
  duelOpponent,
  nextSeat,
} from '@milestones/engine';
import {
  type ClientMessage,
  type ErrorCode,
  type Intent,
  type ReactionId,
  type ServerMessage,
  parseClientMessage,
} from '@milestones/protocol';

import { hasBlocked } from './blocks.js';
import { BOT_NAME, BOT_SEAT, playBot } from './bot.js';
import { botsOnly } from './seats.js';
import {
  botSeat,
  freeSeats,
  inLobby,
  lobbyEnds,
  lobbyInvitesEnd,
  places,
  waitingRoom,
} from './lobby.js';
import {
  INVITE_RETRY_MS,
  KEEP_FINISHED_MS,
  LIVE_JOIN_MS,
  REMIND_BEFORE_MS,
  deadlineAfterMove,
  idleMs,
  inviteTtlMs,
  nextAlarm,
  saveDelay,
  turnLengthMs,
  voteEndsAt,
  waitEndsAt,
} from './clock.js';
import type { Env } from './env.js';
import { removeGameInvite } from './gameInvites.js';
import { type FinishedGame, saveGame } from './games.js';
import type { LogEntry } from './log.js';
import {
  RENEW_AFTER_MS,
  claimOpenGame,
  followOpenGame,
  markBotGame,
  removeOpenGame,
  removeOpenGameOf,
} from './openGames.js';
import { answerPings } from './pings.js';
import { type AnyEvent, activeSeats, applyIntent, engineOf, serverGameOf } from './play.js';
import { getPlayer } from './players.js';
import { eventsFor } from './privacy.js';
import { notify } from './push.js';
import { putRematchInvite, removeRematchInvite } from './rematchInvites.js';
import { createSeed } from './shuffle.js';
import { recordOf, summarize } from './summary.js';
import {
  type Ending,
  type Group,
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

/** A player sends at most one reaction in this time, */
const REACTION_GAP_MS = 1000;
/** and at most this many in this window. */
const REACTION_WINDOW_MS = 60_000;
const REACTIONS_PER_WINDOW = 10;

/** A seat that is taken when the room is created. */
type SeatInit = { playerId: string; name: string };

/** The body of the internal `POST /init`, sent by the Worker for a new game
 *  and by a finished room for its rematch. */
export type InitBody = {
  mode: ModeId;
  seats: SeatInit[]; // the seats taken at once, from seat 0
  rematchOf: string | null;
  // A game for a friend: who the second seat is kept for, and the time of the
  // invite, from which its end counts.
  invitedId?: string;
  createdAt?: number;
  // A relaxed game between two players. With both seats it is dealt at once.
  pace?: 'relaxed';
  // A game against the bot, which takes the second seat; `seats` then holds
  // only the player. The game is relaxed and dealt at once.
  bot?: true;
  // For a relaxed rematch: the players who are there to see its deal.
  present?: string[];
  level?: BotLevel;
  race?: true;
  // A Pile-up game in which penalties cannot be passed on.
  passOn?: false;
  // A game for a group, which first waits: `seats` then holds only who made
  // it.
  group?: { size: number; invited: Group['invited']; bots: BotLevel[] };
};

/** The body of the internal `POST /end-invite`, by which the Worker declines an
 *  invite or takes it back for a player. */
export type EndInviteBody = { playerId: string };

/** The body of the internal `POST /accept-invite`, by which the Worker accepts
 *  a relaxed invite for a player. */
export type AcceptInviteBody = { playerId: string; name: string };

/** The body of the internal `POST /rematch`, the answer of a player to a
 *  rematch request, sent by the Worker. */
export type AnswerBody = { playerId: string; accept: boolean };

/** The body of the internal `POST /opponent`, by which the Worker asks for the
 *  other player of a dealt game. The reply stays in the Worker. */
export type OpponentBody = { playerId: string; seat?: number };

/** The body of the internal `POST /playing`, by which the Worker asks whether a
 *  player is connected to the running live game of the room. */
export type PlayingBody = { playerId: string };

/** The reply of the internal `POST /join-check`, by which the matchmaker asks
 *  whether the game of a live match started, and who joined it. */
export type JoinCheck = { started: boolean; joined: string[] };

/** Kept on every socket; it survives hibernation. The socket has joined once
 *  it has a seat. */
type Attachment = {
  player: { id: string; name: string };
  seat: PlayerIndex | null;
  /** True while the page of this socket is hidden. */
  hidden?: boolean;
};

const ERROR_TEXT = {
  'bad-message': 'This message is not supported',
  'not-joined': 'Join the game first',
  'room-full': 'This game already has two players',
  removed: 'You were removed from this game',
  left: 'You left this game',
  'seats-changed': 'The seats changed. Try again',
  'not-host': 'Only the player who made this game can do that',
  'too-few-players': 'A game needs at least two players',
  'no-free-seat': 'No seat is free',
  'too-many-games': 'You already have the most open games allowed',
  'invite-declined': 'Your friend declined the invite',
  'invite-expired': 'The time of the invite is over',
  unavailable: 'The server could not add the game. Try again in a moment',
  expired: 'This game is over',
  'not-started': 'The game has not started yet',
  'claim-too-early': 'Your opponent still has time',
  'claim-own-turn': 'You cannot claim the game on your own turn',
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
  'nothing-to-take-back': 'There is nothing to take back',
  'block-target-missing': 'Choose who loses a turn',
  'block-target-not-allowed': 'That player cannot be chosen',
  'player-out': 'You are no longer in this game',
  'penalty-pending': 'Take the penalty or add to it first',
  'no-penalty': 'There is no penalty to take',
  'wild-four-not-allowed': 'You hold a card of the color in play',
  'color-missing': 'Choose a color',
  'color-not-allowed': 'Only a Wild takes a color',
  'nothing-to-call': 'You have nothing to call',
  'nobody-to-catch': 'There is nobody to catch',
  'no-such-slot': 'That place does not exist',
  'slot-gone': 'There is no card in that place',
  'card-face-up': 'That card lies face up already',
  'no-such-pile': 'That pile does not exist',
  'pile-empty': 'That pile has no card',
  'hand-not-empty': 'You still have cards in your hand',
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

/** Why a socket is turned away for good. */
type Refusal =
  | 'room-full'
  | 'too-many-games'
  | 'expired'
  | 'invite-declined'
  | 'invite-expired'
  | 'removed'
  | 'left';

/** The messages of the waiting room of a group. */
type LobbyMessage = Extract<ClientMessage, { type: 'start' | 'addBot' | 'removeSeat' }>;

/** Turns a socket away: the error, then the close. */
function refuse(ws: WebSocket, code: Refusal, message = ERROR_TEXT[code]): void {
  send(ws, { type: 'error', code, message });
  ws.close(1008, code);
}

/** Counts a change of who is at which index of the `room` message. */
const seatsChanged = (group: Group) => {
  group.revision = (group.revision ?? 0) + 1;
};

/** What a group answers to whoever cannot sit: also to a blocked player, who
 *  is not told more. */
const GROUP_FULL = 'This game is full';

/** The events that say how a hand ended: who went out and how, the points and
 *  who starts the next one. */
const HAND_END_EVENTS: readonly AnyEvent['type'][] = [
  'discarded',
  'played',
  'drewCards',
  'wentOut',
  'handEnded',
  'handStarted',
  'swapped',
  'turnedUp',
  'columnCleared',
  'closed',
  'built',
  'pileTurned',
  'setAside',
];

/** A logged `handEnded` from before it said why: without a race, a hand ends by
 *  going out or for lack of cards. */
const withReason = (event: AnyEvent): AnyEvent => {
  if (event.type !== 'handEnded' || !('penalties' in event)) {
    return event;
  }
  const logged: { wentOut: PlayerIndex | null; reason?: typeof event.reason } = event;
  return { ...event, reason: logged.reason ?? (logged.wentOut === null ? 'no-cards' : 'went-out') };
};

/** How the last hand of a running game ended, from the event log; undefined in
 *  the first hand and once the game ended. */
function lastHandEnd(storage: DurableObjectStorage, { state }: StoredGame) {
  if (state.status === 'finished' || state.handNumber === 1) {
    return undefined;
  }
  for (const { entry } of listEvents(storage).reverse()) {
    if ('events' in entry && entry.events.some((event) => event.type === 'handEnded')) {
      return entry.events.filter((event) => HAND_END_EVENTS.includes(event.type)).map(withReason);
    }
  }
  return undefined;
}

/** The level of the bot in `seat`, or of the bot of a game of two. */
const botLevel = (room: Room, seat: number = BOT_SEAT): BotLevel =>
  room.seats[seat]?.level ?? room.level ?? 'normal';

/** The events without the lay downs that were taken back: what stayed. A take
 *  back undoes the lay down and the added cards of its turn. */
function whatStayed(events: AnyEvent[]): AnyEvent[] {
  return events.reduce<AnyEvent[]>((stayed, event) => {
    if (event.type !== 'tookBack') {
      return [...stayed, event];
    }
    // Every turn opens with a draw. In a race a turn can end with a lay down.
    const turn = stayed.findLastIndex(({ type }) => type === 'drew') + 1;
    return [
      ...stayed.slice(0, turn),
      ...stayed.slice(turn).filter(({ type }) => type !== 'laidDown' && type !== 'hit'),
    ];
  }, []);
}

/** What the other seats did since the last turn of `seat` ended: its events,
 *  from the event log, without what it took back. */
function movesSince(storage: DurableObjectStorage, seat: PlayerIndex, group: boolean): AnyEvent[] {
  const since: AnyEvent[] = [];
  for (const { entry } of listEvents(storage).reverse()) {
    if (!('events' in entry)) {
      continue;
    }
    const turnEnded =
      entry.seat === seat &&
      entry.events.some(
        (event) =>
          event.type === 'discarded' ||
          event.type === 'handEnded' ||
          (event.type === 'turnEnded' && event.player === seat),
      );
    if (turnEnded) {
      break;
    }
    // A `blocked` names who lost the turn: in a group also a block of you is news.
    since.unshift(
      ...entry.events.filter(
        (event) =>
          'player' in event && (event.player !== seat || (group && event.type === 'blocked')),
      ),
    );
  }
  return whatStayed(since);
}

/** The only other seat of the room, where a duel is meant: a rematch request
 *  and the name of the opponent. */
const opposite = (room: Room, seat: PlayerIndex) => duelOpponent(seat, room.seats.length);

/** The `state` message for one seat: only what that seat may see. `handEnd` and
 *  `moves` are for a socket that joins. */
function stateFor(
  room: Room,
  game: StoredGame,
  seat: PlayerIndex,
  handEnd?: AnyEvent[],
  moves?: AnyEvent[],
): ServerMessage {
  const seatInfo = ({ name, connected, bot, level }: Seat) => ({
    name,
    connected,
    ...(bot && { bot, level: level ?? botLevel(room) }),
  });
  return {
    type: 'state',
    view: engineOf(room.mode).view(game.state, seat),
    seats: room.seats.map(seatInfo),
    deadline: game.deadline,
    seedHash: game.seedHash,
    ...(handEnd && { lastHandEnd: eventsFor(handEnd, seat) }),
    ...(moves && moves.length > 0 && { lastMoves: eventsFor(moves, seat) }),
  };
}

/** Whether the seat lost its socket because the server was replaced, not because the player left. */
function lostToDeploy(seat: Seat, currentVersion: string): boolean {
  return seat.version !== currentVersion;
}

/** Whether the room still waits for the friend it was created for. */
const invitePending = (room: Room) => room.invitedId !== undefined && !room.seats[1]?.playerId;

const inviteOver = (room: Room) => room.createdAt + inviteTtlMs(room.pace) <= Date.now();

/** Whether the room is that of a link, live or relaxed, that waits for whoever
 *  opens it. */
const linkPending = (room: Room) =>
  !room.group && room.invitedId === undefined && !room.seats[1]!.playerId && !room.seats[1]!.bot;

/** Whether the room is that of a relaxed link that nobody took in time. */
const linkOver = (room: Room) =>
  room.pace === 'relaxed' && linkPending(room) && waitEndsAt(room) <= Date.now();

/** A relaxed game between two players: they need not be connected, so a closed
 *  socket is no drop. */
const isAsync = (room: Room) => room.pace === 'relaxed' && !botsOnly(room);

/** Whether a move at `now` must renew the rows of the open games. */
const renewalDue = (room: Room, game: StoredGame, now: number) =>
  now - (game.openRenewedAt ?? room.createdAt) >= RENEW_AFTER_MS;

/** The bots of the room as the list of games names them, or null without one. */
const botNames = ({ seats }: Room) =>
  seats
    .filter((seat) => seat.bot)
    .map(({ name }) => `${name} (bot)`)
    .join(', ') || null;

const emptySeat = (): Seat => ({
  playerId: null,
  name: null,
  connected: false,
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
  const bot = botsOnly(room);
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
    playerIds: room.seats.map(({ playerId }) => playerId ?? null),
    bot,
    ...(bot && {
      level: botLevel(
        room,
        room.seats.findIndex((seat) => seat.bot),
      ),
    }),
    relaxed: room.pace === 'relaxed',
    race: room.race === true,
    log,
  };
}

/** When the time of a turn that starts now is over. */
const turnEnd = (room: Room) => Date.now() + turnLengthMs(room);

/** The deadline after a move: none once the game ended and against the bot,
 *  the full time for a new turn. A turn with a take back keeps its deadline,
 *  so that changing again and again cannot stretch the clock. */
function deadlineFor(room: Room, game: StoredGame, newTurn: boolean): number | null {
  if (game.state.status === 'finished' || botsOnly(room)) {
    return null;
  }
  if (newTurn || game.deadline === null) {
    return turnEnd(room);
  }
  return game.tookBack
    ? game.deadline
    : deadlineAfterMove(turnLengthMs(room), game.deadline, Date.now());
}

const botTurn = (room: Room, { state }: StoredGame) =>
  state.status === 'playing' && room.seats[state.current]!.bot === true;

/** The game with the time of the next move of the bot, when it is the turn of
 *  the bot: after the delay of the engine while somebody `watched`, else at
 *  once. */
function withBotTime(room: Room, stored: StoredGame, watched: boolean): StoredGame {
  const game = { ...stored };
  delete game.botAt;
  const delay = watched ? engineOf(room.mode).botDelay(game.state) : 0;
  return botTurn(room, game) ? { ...game, botAt: Date.now() + delay } : game;
}

export class GameRoom extends DurableObject<Env> {
  /** The game that the last change finished, until `saveFinished` takes it. */
  private unsaved: { room: Room; game: StoredGame } | null = null;
  /** Set by a change that the rows of the open games must follow, until
   *  `followChange` takes it. */
  private unlisted = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    answerPings(ctx);
  }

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
    if (request.method === 'POST' && pathname === '/opponent') {
      return this.opponentOf(await request.json<OpponentBody>());
    }
    if (request.method === 'POST' && pathname === '/playing') {
      return this.playing(await request.json<PlayingBody>());
    }
    if (request.method === 'POST' && pathname === '/end-invite') {
      const body = await request.json<EndInviteBody>();
      const response = await this.ctx.blockConcurrencyWhile(() => this.answerEndInvite(body));
      await this.followChange();
      return response;
    }
    if (request.method === 'POST' && pathname === '/join-check') {
      return this.ctx.blockConcurrencyWhile(() => this.joinCheck());
    }
    if (request.method === 'POST' && pathname === '/accept-invite') {
      const body = await request.json<AcceptInviteBody>();
      const response = await this.ctx.blockConcurrencyWhile(() => this.acceptInvite(body));
      await this.followChange();
      return response;
    }
    if (request.method !== 'POST' || pathname !== '/init') {
      return new Response('Not found', { status: 404 });
    }
    const {
      mode,
      seats,
      rematchOf,
      invitedId,
      createdAt = Date.now(),
      pace,
      bot,
      present,
      level,
      race,
      passOn,
      group,
    } = await request.json<InitBody>();
    // A room has two seats until larger rooms are supported, so a body with
    // another number of players is refused rather than cut short.
    if (seats.length < 1 || seats.length > 2) {
      return new Response('A room takes 1 or 2 players', { status: 400 });
    }
    if (group) {
      const host = { ...emptySeat(), ...seats[0]! };
      const lobby: Room = {
        gameId: this.ctx.id.toString(),
        mode,
        createdAt,
        seats: [host],
        group: {
          size: group.size,
          hostId: host.playerId!,
          invited: group.invited,
          removed: [],
          ...(pace && { pace }),
        },
        ...(pace && { pace }),
        ...(race && { race }),
        ...(passOn === false && { passOn }),
        rematchOf,
        rematchVotes: [],
        rematchGameId: null,
      };
      for (const botLevelOf of group.bots) {
        lobby.seats.push(botSeat(lobby.seats, botLevelOf));
      }
      await this.ctx.blockConcurrencyWhile(() => this.afterLobbyChange(lobby));
      await this.followChange();
      return new Response(null, { status: 204 });
    }
    const [first, second] = seats.map((seat): Seat => ({ ...emptySeat(), ...seat }));
    const duelBot: Seat = { playerId: null, name: BOT_NAME, connected: true, bot: true };
    const taken = [first!, bot ? duelBot : (second ?? emptySeat())];
    const room: Room = {
      gameId: this.ctx.id.toString(),
      mode,
      createdAt,
      seats: taken,
      ...((bot || pace) && { pace: 'relaxed' as const }),
      ...(bot && { level: level ?? 'normal' }),
      ...(race && { race }),
      ...(passOn === false && { passOn }),
      rematchOf,
      rematchVotes: taken.map(() => false),
      rematchGameId: null,
      ...(invitedId !== undefined && { invitedId }),
    };
    await putRoom(this.ctx.storage, room);
    // Nobody else is needed: a game against the bot starts at once, and so does
    // a relaxed rematch, which both players agreed to.
    if (bot || (pace && second)) {
      await this.deal(room, present);
      await this.followChange();
    } else {
      await this.schedule(room, null);
    }
    return new Response(null, { status: 204 });
  }

  /** A live match started when its game is dealt, one with the bot when the
   *  player joined. A game that did not start goes without a result. Runs only
   *  inside `blockConcurrencyWhile`, which the caller holds. */
  private async joinCheck(): Promise<Response> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    if (!room) {
      return Response.json({ started: false, joined: [] } satisfies JoinCheck);
    }
    const joined = room.seats.flatMap(({ playerId, version }) =>
      playerId && version !== undefined ? [playerId] : [],
    );
    const started = room.seats[1]!.bot
      ? joined.length > 0
      : (await getGame(this.ctx.storage)) !== undefined;
    if (!started && !(await this.endInvite(room.gameId, 'expired'))) {
      return Response.json({ error: 'unavailable' }, { status: 503 });
    }
    return Response.json({ started, joined } satisfies JoinCheck);
  }

  /** Seats the friend of a relaxed invite, who accepts it, and deals. Runs
   *  only inside `blockConcurrencyWhile`, which the caller holds. */
  private async acceptInvite({ playerId, name }: AcceptInviteBody): Promise<Response> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    if (room?.group) {
      return this.acceptGroupInvite(room, { id: playerId, name });
    }
    if (!room || room.pace !== 'relaxed' || room.invitedId !== playerId) {
      return new Response('Not found', { status: 404 });
    }
    const accepted = () => Response.json({ gameId: room.gameId });
    // A repeat of an answer.
    if (!invitePending(room)) {
      return accepted();
    }
    const unavailable = () => Response.json({ error: 'unavailable' }, { status: 503 });
    // Still here after its time: D1 did not take the end of the invite.
    if (inviteOver(room)) {
      return unavailable();
    }
    try {
      const row = { gameId: room.gameId, playerId, mode: room.mode, openedAt: Date.now() };
      const { race } = room;
      if (!(await claimOpenGame(this.env.DB, { ...row, relaxed: true, race }))) {
        return Response.json({ error: 'too-many-games' }, { status: 409 });
      }
    } catch (error) {
      console.error('could not add the open game', error);
      return unavailable();
    }
    room.seats[1] = { ...emptySeat(), playerId, name };
    // Whoever accepts is about to open the game.
    await this.deal(room, [playerId]);
    await this.forgetGameInvite(room.gameId);
    return accepted();
  }

  /** Ends the invite for one of its two players: the friend declines, or the
   *  player who asked takes it back. So does the creator of a waiting
   *  link. Runs only inside `blockConcurrencyWhile`, which the caller holds. */
  private async answerEndInvite({ playerId }: EndInviteBody): Promise<Response> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    if (room?.group) {
      return this.leaveLobby(room, playerId);
    }
    const declined = playerId === room?.invitedId;
    const pending = room && (invitePending(room) || linkPending(room));
    if (!room || !pending || (!declined && playerId !== room.seats[0]!.playerId)) {
      return new Response('Not found', { status: 404 });
    }
    return (await this.endInvite(room.gameId, declined ? 'invite-declined' : 'expired'))
      ? new Response(null, { status: 204 })
      : Response.json({ error: 'unavailable' }, { status: 503 });
  }

  /** Ends a game whose second player has not joined: frees the place of the player who
   *  asked, removes the invite and deletes the room. D1 goes first: when it
   *  fails, the room stays, so that this can run again, and the result is false. */
  private async endInvite(gameId: string, code: Refusal): Promise<boolean> {
    try {
      await removeOpenGame(this.env.DB, gameId);
      await removeGameInvite(this.env.DB, gameId);
    } catch (error) {
      console.error('could not end the invite', error);
      return false;
    }
    await this.ctx.storage.deleteAll();
    this.turnAway(code);
    return true;
  }

  /** The id of the other player, for a player with a seat in a dealt game. */
  private async opponentOf({ playerId, seat: asked }: OpponentBody): Promise<Response> {
    const room = await getRoom(this.ctx.storage);
    const seat = room?.seats.findIndex((taken) => taken.playerId === playerId) ?? -1;
    // Rooms written before sign-in have seats without a player. A group has
    // no one opponent: the request names a seat.
    let opponentId: string | null | undefined = null;
    if (seat !== -1 && room!.seats.length === 2) {
      opponentId =
        asked === undefined ? room!.seats[opposite(room!, seat as PlayerIndex)]!.playerId : null;
    } else if (seat !== -1 && asked !== undefined && asked !== seat) {
      opponentId = room!.seats[asked]?.playerId;
    }
    if (!opponentId || !(await getGame(this.ctx.storage))) {
      return new Response('Not found', { status: 404 });
    }
    return Response.json({ opponentId });
  }

  /** 204 when the player is connected to this room and its live game runs. */
  private async playing({ playerId }: PlayingBody): Promise<Response> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    const running = room && !room.pace && game && game.state.status !== 'finished';
    const there =
      running && this.joinedSockets().some(({ seat }) => room.seats[seat]!.playerId === playerId);
    return new Response(null, { status: there ? 204 : 404 });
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
      if (parsed.value.type === 'react') {
        await this.react(seat, parsed.value.reaction);
        return;
      }
      if (parsed.value.type === 'visibility') {
        const { hidden } = parsed.value;
        ws.serializeAttachment({ player, seat, hidden } satisfies Attachment);
        return;
      }
      if (parsed.value.type === 'claimTimeout') {
        await this.claimTimeout(ws, seat);
        return;
      }
      const { value } = parsed;
      if (value.type === 'start' || value.type === 'addBot' || value.type === 'removeSeat') {
        await this.ctx.blockConcurrencyWhile(() => this.manageLobby(ws, value));
        await this.followChange();
        return;
      }
      await this.play(ws, seat, value as Intent);
      return;
    }
    if (!parsed?.ok || parsed.value.type !== 'join') {
      sendError(ws, 'not-joined');
      return;
    }
    // One join at a time: the deal awaits the seed hash, and a second join
    // must not run in between and deal again.
    await this.ctx.blockConcurrencyWhile(() => this.join(ws, player));
    await this.followChange();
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
    if (attachmentOf(ws).seat !== null) {
      // Read again inside: the seats of a waiting room can move.
      await this.ctx.blockConcurrencyWhile(async () => {
        const { seat } = attachmentOf(ws);
        if (seat !== null) {
          await this.disconnect(seat);
        }
      });
      await this.followChange();
      await this.saveFinished();
    }
  }

  /** Marks the seat of a lost socket disconnected, which ends nothing. In a
   *  running game a drop is logged and shown; after a deploy the player on turn
   *  gets the full time again, which the rows of the open games must follow. */
  private async disconnect(seat: PlayerIndex): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    // A close can follow an error of the same socket: the seat is then already
    // disconnected.
    if (!room || !room.seats[seat]!.connected) {
      return;
    }
    const dropped = room.seats[seat]!;
    dropped.connected = false;
    if (inLobby(room)) {
      await putRoom(this.ctx.storage, room);
      this.sendLobby(room);
      return;
    }
    const byDeploy = lostToDeploy(dropped, this.env.CF_VERSION.id);
    if (byDeploy) {
      dropped.lostToDeploy = true;
    } else {
      delete dropped.lostToDeploy;
    }
    const game = await this.readGame(room);
    if (!game || game.state.status === 'finished') {
      await putRoom(this.ctx.storage, room);
      if (game) {
        this.showSeats(room, game, seat);
      }
      return;
    }
    const retimed = byDeploy && room.pace !== 'relaxed';
    const timed = retimed
      ? {
          ...game,
          deadline: turnEnd(room),
          rowDue: { at: Date.now() + saveDelay(1), attempts: 0 },
        }
      : game;
    if (retimed) {
      this.unlisted = true;
    }
    // With nobody watching, the bot plays on at once.
    const changed = withBotTime(room, timed, this.joinedSockets().length > 0);
    // No await between the writes: they are stored together or not at all.
    if (!byDeploy && !isAsync(room)) {
      appendEvent(this.ctx.storage, Date.now(), { type: 'drop', seat });
    }
    await Promise.all([
      putRoom(this.ctx.storage, room),
      putGame(this.ctx.storage, changed),
      // For the next move of the bot, or the next try to write the rows.
      ...(retimed || botTurn(room, changed) ? [this.schedule(room, changed)] : []),
    ]);
    this.broadcast(room, changed);
  }

  /** After the end of a game: shows the other player whether `seat` is still
   *  there, which decides whether they can send it a reaction. */
  private showSeats(room: Room, game: StoredGame, seat: PlayerIndex): void {
    if (botsOnly(room)) {
      return;
    }
    for (const joined of this.joinedSockets()) {
      if (joined.seat !== seat) {
        send(joined.socket, stateFor(room, game, joined.seat));
      }
    }
  }

  /** The stored game. A running one that an earlier version wrote comes under
   *  the current rule: its turn, paused or not, gets the full time, and it is
   *  kept from now. Its reconnect windows are gone. */
  private async readGame(room: Room): Promise<StoredGame | undefined> {
    const game = await getGame(this.ctx.storage);
    if (!game || game.state.status === 'finished' || game.movedAt !== undefined) {
      return game;
    }
    const { state, seed, seedHash } = game;
    const now = Date.now();
    const current = { state, seed, seedHash, deadline: turnEnd(room), movedAt: now };
    await Promise.all([putGame(this.ctx.storage, current), this.schedule(room, current)]);
    return current;
  }

  /** Brings the room up to date before anything reads it. An invite whose time
   *  is over ends the waiting game. A running game ends without a result when
   *  nobody moved for too long. A restart can close sockets
   *  without `webSocketClose`: drops each seat that a deploy left marked
   *  connected without a socket. Runs only inside `blockConcurrencyWhile`,
   *  which the caller holds. */
  private async settle(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room) {
      return;
    }
    if (inLobby(room)) {
      await this.settleLobby(room);
      return;
    }
    // The alarm can be late, or D1 failed it.
    if (invitePending(room) && inviteOver(room)) {
      if (!(await this.endInvite(room.gameId, 'invite-expired'))) {
        await this.ctx.storage.setAlarm(Date.now() + INVITE_RETRY_MS);
      }
      return;
    }
    const game = await this.readGame(room);
    // The alarm can be late: a relaxed link does not work after its time.
    if (!game && linkOver(room)) {
      await this.expire(room.gameId);
      return;
    }
    if (!game || game.state.status === 'finished') {
      return;
    }
    // The alarm can be late, so every message checks the age of the game too.
    if (game.movedAt + idleMs(room) <= Date.now()) {
      await this.expire(room.gameId);
      return;
    }
    const open = new Set(this.joinedSockets().map(({ seat }) => seat));
    for (const [index, info] of room.seats.entries()) {
      const seat = index as PlayerIndex;
      if (
        info.connected &&
        !info.bot &&
        !open.has(seat) &&
        lostToDeploy(info, this.env.CF_VERSION.id)
      ) {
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

  /** Ends the game for the waiting player `seat` once the time of the other is
   *  over. A refused claim changes nothing and is answered to the sender only. */
  private async claimTimeout(ws: WebSocket, seat: PlayerIndex): Promise<void> {
    // Nothing may run between the check of the clock and the writes.
    await this.ctx.blockConcurrencyWhile(async () => {
      await this.settle();
      const room = await getRoom(this.ctx.storage);
      // `settle` expired the room and closed this socket.
      if (!room) {
        return;
      }
      const game = await getGame(this.ctx.storage);
      if (!game) {
        sendError(ws, 'not-started');
        return;
      }
      if (game.state.status === 'finished') {
        sendError(ws, 'game-over');
        return;
      }
      if (game.state.current === seat) {
        sendError(ws, 'claim-own-turn');
        return;
      }
      if (!activeSeats(game.state).includes(seat)) {
        sendError(ws, 'player-out');
        return;
      }
      // A game of bots has no deadline: nobody can ever claim it. A bot
      // always responds.
      const absent = room.seats[game.state.current]!;
      if (game.deadline === null || Date.now() < game.deadline || absent.bot) {
        sendError(ws, 'claim-too-early');
        return;
      }
      const engine = engineOf(room.mode);
      const forfeited = engine.forfeit(game.state);
      if (!forfeited.ok) {
        throw new Error(`forfeit failed: ${forfeited.error}`);
      }
      const { state, events } = forfeited.value;
      const entry = { type: 'forfeit', seat: game.state.current, events } as const;
      const newTurn = state.current !== game.state.current || engine.endsTurn(events);
      // The claim counts as a move, so that the game does not end as idle.
      const movedAt = room.seats.length > 2 ? Date.now() : game.movedAt;
      await this.commit(room, { ...game, state, movedAt }, entry, newTurn);
      await this.endWithoutPeople(room);
    });
    await this.followChange();
    await this.saveFinished();
  }

  /** The seat that the socket takes, which changes `room`: that of its player,
   *  else the empty second one, which a game for a friend keeps for them. */
  private claimSeat(room: Room, player: Attachment['player']): PlayerIndex | 'room-full' {
    const own = room.seats.findIndex((seat) => seat.playerId === player.id);
    if (own !== -1) {
      return own as PlayerIndex;
    }
    const kept = room.invitedId !== undefined && room.invitedId !== player.id;
    if (room.seats[1]!.playerId || room.seats[1]!.bot || kept) {
      return 'room-full';
    }
    room.seats[1] = { ...emptySeat(), playerId: player.id, name: player.name, connected: true };
    return 1;
  }

  /** Whether both seats have a joined, open socket. The stored `connected` flag
   *  is not enough: a deploy can close a socket without `webSocketClose`. */
  private readyToDeal(room: Room): boolean {
    return new Set(this.joinedSockets().map(({ seat }) => seat)).size === room.seats.length;
  }

  /** Seats the socket, then deals or sends the current state. A seat that comes
   *  back to a running game is shown to both players. Runs only inside
   *  `blockConcurrencyWhile`, which the caller holds. */
  private async join(ws: WebSocket, player: Attachment['player']): Promise<void> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    if (!room) {
      // `settle` turns every socket away when it expires the room.
      if (ws.readyState === WebSocket.READY_STATE_OPEN) {
        refuse(ws, 'expired');
      }
      return;
    }
    if (inLobby(room)) {
      await this.joinLobby(ws, room, player);
      return;
    }
    // Still here after its time: D1 did not take the end of the invite.
    if (player.id === room.invitedId && invitePending(room) && inviteOver(room)) {
      sendError(ws, 'unavailable');
      ws.close(1011, 'unavailable');
      return;
    }
    const playersBefore = room.seats.map((taken) => taken.playerId);
    const seat = this.claimSeat(room, player);
    if (typeof seat === 'string') {
      refuse(ws, seat, room.group ? GROUP_FULL : undefined);
      return;
    }
    // A new seat counts toward the limit before the player gets it.
    const newSeat = room.seats[seat]!.playerId !== playersBefore[seat];
    if (newSeat && !(await this.takePlace(ws, room, player))) {
      return;
    }
    // A game against the bot and that of a group are dealt before some seats
    // ever joined, which is then no return.
    const dealtFirst = botsOnly(room) || room.group !== undefined;
    const firstJoin = dealtFirst && room.seats[seat]!.version === undefined;
    const returning = !room.seats[seat]!.connected && !firstJoin;
    room.seats[seat]!.connected = true;
    room.seats[seat]!.version = this.env.CF_VERSION.id;
    const game = await getGame(this.ctx.storage);
    // The one who was there first gets the full time again to come back.
    const restartsWait = newSeat && !game;
    if (restartsWait) {
      room.waitingSince = Date.now();
    }
    const returned = returning && game !== undefined && game.state.status !== 'finished';
    // No await between the writes: they are stored together or not at all.
    if (returned) {
      const { lostToDeploy: afterDeploy } = room.seats[seat]!;
      delete room.seats[seat]!.lostToDeploy;
      if (!isAsync(room)) {
        appendEvent(this.ctx.storage, Date.now(), {
          type: 'rejoin',
          seat,
          ...(afterDeploy && { afterDeploy }),
        });
      }
    }
    await Promise.all([
      putRoom(this.ctx.storage, room),
      ...(restartsWait ? [this.schedule(room, null)] : []),
      // Sets the alarm of the bot again, should it ever be lost.
      ...(game && botTurn(room, game) ? [this.schedule(room, game)] : []),
    ]);
    if (newSeat && room.invitedId !== undefined) {
      await this.forgetGameInvite(room.gameId);
    }
    this.replaceSockets(seat);
    ws.serializeAttachment({ player, seat } satisfies Attachment);
    this.sendJoined(ws, room, seat);

    const handEnd = game && lastHandEnd(this.ctx.storage, game);
    const moves =
      game && isAsync(room) ? movesSince(this.ctx.storage, seat, room.seats.length > 2) : undefined;
    if (returned) {
      this.broadcast(room, game, [], { socket: ws, handEnd, moves });
    } else if (game) {
      send(ws, stateFor(room, game, seat, handEnd, moves));
      if (game.state.status === 'finished') {
        if (returning) {
          this.showSeats(room, game, seat);
        }
        // The client follows a linked rematch, so do not send it to a gone one.
        if (await this.forgetExpiredRematch(room)) {
          // The alarm has nothing left to clear, so tell the other one here.
          this.sendResult(room, game);
        } else {
          send(ws, this.gameOverFor(room, game, seat));
        }
      }
    } else if (this.readyToDeal(room) || (isAsync(room) && room.seats[1]!.playerId)) {
      // A relaxed game does not wait for both to be there.
      await this.deal(room);
    }
  }

  private sendJoined(ws: WebSocket, room: Room, seat: PlayerIndex): void {
    // A group has no one opponent.
    const opponent =
      !inLobby(room) && room.seats.length === 2 ? room.seats[opposite(room, seat)] : undefined;
    const relaxed = inLobby(room) ? room.pace === 'relaxed' : isAsync(room);
    send(ws, {
      type: 'joined',
      seat,
      gameId: room.gameId,
      opponentName: opponent?.name ?? null,
      ...(opponent?.bot && { opponentBot: true as const }),
      ...(relaxed && { relaxed: true as const }),
      ...(room.race && { race: room.race }),
      pings: true,
      ...(room.passOn === false && { passOn: room.passOn }),
    });
  }

  /** Counts the game toward the limit of the player. Turns the socket away,
   *  and returns false, at the limit or when D1 fails. */
  private async takePlace(
    ws: WebSocket,
    room: Room,
    { id }: Attachment['player'],
  ): Promise<boolean> {
    try {
      const { gameId, mode, race } = room;
      const game = { gameId, playerId: id, mode, openedAt: Date.now() };
      const relaxed = inLobby(room) ? room.pace === 'relaxed' : isAsync(room);
      const row = { ...game, relaxed, race };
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

  /** Removes the invite to this room. A failure is logged: the row ends by
   *  itself. */
  private async forgetGameInvite(gameId: string, askedId?: string): Promise<void> {
    try {
      await removeGameInvite(this.env.DB, gameId, askedId);
    } catch (error) {
      console.error('could not remove the invite', error);
    }
  }

  /** Passes a reaction of `seat` to the sockets of both players. It touches
   *  neither the game, its log nor the alarm. Before the deal, against the bot
   *  and above the limits it is dropped without an answer. */
  private async react(seat: PlayerIndex, reaction: ReactionId): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room || botsOnly(room) || !(await getGame(this.ctx.storage))) {
      return;
    }
    // In storage, so that hibernation or a new socket does not reset the limits.
    const key = `reactionTimes:${seat}`;
    const now = Date.now();
    const sent = ((await this.ctx.storage.get<number[]>(key)) ?? []).filter(
      (at) => now - at < REACTION_WINDOW_MS,
    );
    const last = sent[sent.length - 1];
    if (
      sent.length >= REACTIONS_PER_WINDOW ||
      (last !== undefined && now - last < REACTION_GAP_MS)
    ) {
      return;
    }
    await this.ctx.storage.put(key, [...sent, now]);
    for (const { socket } of this.joinedSockets()) {
      send(socket, { type: 'reaction', from: seat, reaction });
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
    if (room.group) {
      await this.groupRematch(ws, room, game, seat);
      return;
    }
    const repeated = room.rematchVotes[seat];
    const first = !room.rematchVotes.some(Boolean);
    room.rematchVotes[seat] = true;
    // The bot always agrees.
    for (const [index, { bot }] of room.seats.entries()) {
      if (bot) {
        room.rematchVotes[index] = true;
      }
    }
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
    if (room.group) {
      return this.answerGroupRematch(room, playerId, accept);
    }
    const asked = room.rematchVotes[opposite(room, seat)];
    if (!accept) {
      // Both votes without a room: an accept failed, and can still be taken back.
      if (!asked || room.rematchGameId !== null) {
        return noRematch();
      }
      room.rematchVotes = room.seats.map(() => false);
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
    const refused = await this.openRematch(room, game, playerId);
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
    const askerId = room.seats[seat]!.playerId;
    const askedId = room.seats[opposite(room, seat)]!.playerId;
    // Rooms written before sign-in have seats without a player.
    if (!askerId || !askedId) {
      return;
    }
    try {
      // A blocked player cannot invite, and is not told.
      if (await hasBlocked(this.env.DB, askedId, askerId)) {
        return;
      }
      const { gameId, mode, race, rematchAskedAt } = room;
      const row = { gameId, askerId, askedId, mode, race, askedAt: rematchAskedAt! };
      await putRematchInvite(this.env.DB, row);
      // A player who is still in this room sees the request already.
      if (this.joinedSockets().some((joined) => joined.seat === opposite(room, seat))) {
        return;
      }
      const from = room.seats[seat]!.name!;
      const request = { kind: 'rematch' as const, from, mode, race, gameId, pace: room.pace };
      this.ctx.waitUntil(notify(this.env, askedId, request));
    } catch (error) {
      console.error('could not add the rematch request', error);
    }
  }

  /** Removes the request of this room. A failure is logged: the row ends by
   *  itself. */
  private async forgetInvite(gameId: string, askedId?: string): Promise<void> {
    try {
      await removeRematchInvite(this.env.DB, gameId, askedId);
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
    room.rematchVotes = room.seats.map(() => false);
    await putRoom(this.ctx.storage, room);
    await this.forgetInvite(room.gameId);
    return true;
  }

  /** Counts the rematch `id` toward the limit of both seats. Returns why a
   *  seat cannot start it, or undefined when both can. Throws when D1 fails. */
  private async claimRematch(room: Room, id: string): Promise<RematchRefusal> {
    const { gameId, mode, seats } = room;
    const openedAt = Date.now();
    for (const [index, taken] of seats.entries()) {
      const seat = index as PlayerIndex;
      if (taken.bot) {
        continue;
      }
      const playerId = taken.playerId!;
      if (!(await getPlayer(this.env.DB, playerId))) {
        return { reason: 'player-gone', seat };
      }
      // The finished game still has its row while its save is not done.
      const bot = seats[BOT_SEAT]!.bot;
      const row = {
        gameId: id,
        playerId,
        mode,
        openedAt,
        bot,
        ...(bot && { level: botLevel(room) }),
        relaxed: isAsync(room),
        race: room.race,
      };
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
  private async openRematch(
    room: Room,
    game: StoredGame,
    answeredBy?: string,
  ): Promise<RematchRefusal> {
    const id = this.env.GAME_ROOM.newUniqueId();
    const seatInit = ({ playerId, name }: Seat): SeatInit => ({
      playerId: playerId!,
      name: name!,
    });
    const second = room.seats[1]!;
    const init: InitBody = {
      mode: room.mode,
      rematchOf: room.gameId,
      ...(room.race && { race: room.race }),
      ...(room.passOn === false && { passOn: room.passOn }),
      ...(second.bot
        ? { seats: [seatInit(room.seats[0]!)], bot: true, level: botLevel(room) }
        : { seats: room.seats.map(seatInit) }),
      ...(isAsync(room) && {
        pace: 'relaxed' as const,
        present: [
          ...this.visibleSockets().map(({ seat }) => room.seats[seat]!.playerId!),
          ...(answeredBy === undefined ? [] : [answeredBy]),
        ],
      }),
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
      room.rematchVotes = room.seats.map(() => false);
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
    { state, seed, left }: StoredGame,
    seat: PlayerIndex,
  ): Extract<ServerMessage, { type: 'gameOver' }> {
    room.summaries ??= summarize(listEvents(this.ctx.storage), room.seats.length);
    room.record ??= recordOf(listEvents(this.ctx.storage), room.seats.length);
    return {
      type: 'gameOver',
      winner: state.winner!,
      endReason: state.endReason!,
      seed,
      rematchVotes: room.rematchVotes,
      rematchGameId: room.rematchGameId,
      summary: room.summaries[seat]!,
      ...room.record,
      ...(room.race && { race: room.race }),
      ...(room.seats.length > 2 && { places: places(room.mode, state) }),
      ...(left && { left }),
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
    room.rematchVotes = room.seats.map(() => false);
    await putRoom(this.ctx.storage, room);
    return false;
  }

  /** Applies a move of `seat`. A refused move changes nothing and is answered
   *  to the sender only. */
  private async play(ws: WebSocket, seat: PlayerIndex, intent: Intent): Promise<void> {
    await this.ctx.blockConcurrencyWhile(() => this.settle());
    const room = await getRoom(this.ctx.storage);
    // `settle` expired the room and closed this socket.
    if (!room) {
      return;
    }
    const game = await getGame(this.ctx.storage);
    if (!game) {
      sendError(ws, 'not-started');
      return;
    }
    const applied = applyIntent(room.mode, game, seat, intent);
    if (!applied.ok) {
      sendError(ws, applied.error);
      return;
    }
    const { events } = applied.value;
    const moved = { ...applied.value.game, movedAt: Date.now() };
    // In a group, the one on turn can also leave, which passes the turn.
    const leftOnTurn =
      intent.type === 'resign' && seat === game.state.current && room.seats.length > 2;
    const entry = {
      type: 'move',
      seat,
      intent,
      events,
      ...(leftOnTurn && { passedTurn: true as const }),
    } as const;
    const newTurn =
      engineOf(room.mode).endsTurn(events) || moved.state.current !== game.state.current;
    // Who resigns from a group, calls or catches out of turn leaves the clock
    // as it is.
    const outOfTurn = seat !== game.state.current;
    const aside =
      !newTurn &&
      (intent.type === 'resign' ||
        (outOfTurn && (intent.type === 'call' || intent.type === 'catch')));
    await this.commit(room, moved, entry, newTurn, aside);
    if (intent.type === 'resign') {
      await this.ctx.blockConcurrencyWhile(() => this.endWithoutPeople(room));
    }
    await this.followChange();
    await this.saveFinished();
  }

  /** Writes the rows of the open games, when a change asked for it. Call it
   *  after that change. */
  private async followChange(): Promise<void> {
    if (this.unlisted) {
      this.unlisted = false;
      await this.followRows();
    }
  }

  /** Brings the rows of the open games of a running game up to date: whose turn
   *  it is and until when. A failure sets the time of the next attempt. D1 is
   *  not awaited inside `blockConcurrencyWhile`: it must not hold back the
   *  room. */
  private async followRows(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    if (!room || !game || game.state.status === 'finished') {
      return;
    }
    const { movedAt, deadline } = game;
    let written = true;
    try {
      for (const seat of game.left ?? []) {
        const { playerId } = room.seats[seat]!;
        if (playerId) {
          await removeOpenGameOf(this.env.DB, room.gameId, playerId);
        }
      }
      // The rows of a group were made before anybody knew it plays bots only.
      if (room.group && botsOnly(room)) {
        const bot = room.seats.findIndex((seat) => seat.bot);
        await markBotGame(this.env.DB, room.gameId, botLevel(room, bot));
      }
      // A live group writes only the two rows that change each turn, to stay
      // within the writes of the free plan (docs/server.md).
      const changedOnly =
        room.seats.length > 2 && !isAsync(room) && !renewalDue(room, game, movedAt);
      await followOpenGame(
        this.env.DB,
        room.gameId,
        {
          movedAt,
          turnOf: room.seats[game.state.current]!.playerId,
          endsAt: deadline,
          bots: room.group ? botNames(room) : null,
        },
        changedOnly,
      );
    } catch (error) {
      written = false;
      console.error('could not update the open game', error);
    }
    const renewed = written && renewalDue(room, game, movedAt);
    // Nothing to note: the rows were not marked behind and no renewal was due.
    if (written && !renewed && !game.rowDue) {
      return;
    }
    await this.ctx.blockConcurrencyWhile(async () => {
      const current = await getGame(this.ctx.storage);
      // A later move or a new deadline writes the rows itself.
      const changed = current?.movedAt !== movedAt || current.deadline !== deadline;
      if (!current || changed || current.state.status === 'finished') {
        return;
      }
      const next = { ...current, ...(renewed && { openRenewedAt: movedAt }) };
      if (written) {
        delete next.rowDue;
      } else {
        const attempts = (current.rowDue?.attempts ?? 0) + 1;
        next.rowDue = { at: Date.now() + saveDelay(attempts), attempts };
      }
      await Promise.all([putGame(this.ctx.storage, next), this.schedule(room, next)]);
    });
  }

  /** Stores a changed game with its log entry and the next deadline, sets the
   *  alarm and broadcasts the events of the change. A change that finishes the
   *  game leaves it for `saveFinished`. */
  private async commit(
    room: Room,
    changed: StoredGame,
    entry: Extract<LogEntry, { events: AnyEvent[] }>,
    newTurn: boolean,
    keepDeadline = false,
  ): Promise<void> {
    const moved = { ...changed };
    if (newTurn) {
      delete moved.tookBack;
    } else if (entry.events.some((event) => event.type === 'tookBack')) {
      moved.tookBack = true;
    }
    const gone = entry.events.flatMap((event) => (event.type === 'left' ? [event.player] : []));
    if (gone.length > 0) {
      moved.left = [...(moved.left ?? []), ...gone];
    }
    const deadline =
      keepDeadline && moved.state.status === 'playing'
        ? moved.deadline
        : deadlineFor(room, moved, newTurn);
    const timed = {
      ...moved,
      deadline,
      ...(newTurn &&
        isAsync(room) &&
        deadline !== null && { remindAt: deadline - REMIND_BEFORE_MS }),
      ...(room.seats.length === 2 &&
        room.seats[BOT_SEAT]!.bot && {
          // What the seat after the bot, which can take the bot's discard, took
          // from the discard pile.
          picked: engineOf(room.mode).notePickups(
            changed.picked ?? [],
            entry.events,
            nextSeat(BOT_SEAT, room.seats.length),
          ),
        }),
    };
    const now = Date.now();
    const finished = timed.state.status === 'finished';
    const turnChanged =
      !botsOnly(room) && (newTurn || gone.length > 0 || timed.deadline !== changed.deadline);
    const listed =
      !finished && (turnChanged || timed.rowDue !== undefined || renewalDue(room, timed, now));
    this.unlisted = listed;
    const game = withBotTime(
      room,
      // Marked before D1 is asked: nobody may be there to make another move.
      listed && isAsync(room)
        ? { ...timed, rowDue: { at: now + saveDelay(1), attempts: 0 } }
        : timed,
      this.joinedSockets().length > 0,
    );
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
      room.summaries = summarize(log, room.seats.length);
      room.record = recordOf(log, room.seats.length);
    }
    await Promise.all([
      putGame(this.ctx.storage, game),
      ...(finished ? [putRoom(this.ctx.storage, room)] : []),
      this.schedule(room, game),
    ]);
    this.broadcast(room, game, entry.events);
    if (newTurn && !finished) {
      this.tellTurn(room, game);
    }
    if (finished) {
      this.unsaved = { room, game };
    }
  }

  /** Tells the player on turn of a relaxed game, unless they see it or
   *  are one of `present`, who are about to. */
  private tellTurn(
    room: Room,
    { state, deadline, left }: StoredGame,
    { present = [], reminder = false }: { present?: string[]; reminder?: boolean } = {},
  ): void {
    const seat = state.current;
    const playerId = room.seats[seat]!.playerId;
    const from = room.seats
      .filter((_, other) => other !== seat && !left?.includes(other as PlayerIndex))
      .map(({ name }) => name)
      .join(', ');
    if (!isAsync(room) || !playerId || !from || deadline === null || present.includes(playerId)) {
      return;
    }
    if (this.visibleSockets().some((joined) => joined.seat === seat)) {
      return;
    }
    const { gameId, mode, race } = room;
    const turn = { kind: 'turn' as const, from, mode, race, gameId, endsAt: deadline, reminder };
    this.ctx.waitUntil(notify(this.env, playerId, turn));
  }

  /** Sends the reminder of the turn, when it is due: once, and not after the
   *  time of the turn. Returns the game without it. */
  private async remind(room: Room, game: StoredGame): Promise<StoredGame> {
    const now = Date.now();
    if (game.remindAt === undefined || game.remindAt > now || game.state.status === 'finished') {
      return game;
    }
    const reminded = { ...game };
    delete reminded.remindAt;
    await putGame(this.ctx.storage, reminded);
    if (game.deadline !== null && now < game.deadline) {
      this.tellTurn(room, reminded, { reminder: true });
    }
    return reminded;
  }

  /** Makes the next move of the bot, when it is due. One move for each alarm,
   *  so that the moves can be followed and a restart goes on where it was. */
  private async moveBot(): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      const room = await getRoom(this.ctx.storage);
      const game = await getGame(this.ctx.storage);
      if (!room || !game || !botTurn(room, game)) {
        return;
      }
      if (game.botAt !== undefined && game.botAt > Date.now()) {
        await this.schedule(room, game);
        return;
      }
      const seat = game.state.current;
      const { game: played, intent, events } = playBot(room.mode, game, botLevel(room, seat), seat);
      const entry = { type: 'move', seat, intent, events } as const;
      const newTurn = engineOf(room.mode).endsTurn(events) || played.state.current !== seat;
      await this.commit(room, { ...played, movedAt: Date.now() }, entry, newTurn);
    });
    await this.followChange();
    await this.saveFinished();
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
    this.turnAway('expired');
    await this.forgetOpenGame(gameId);
    await this.forgetInvite(gameId);
    await this.forgetGameInvite(gameId);
  }

  /** Turns every open socket away. */
  private turnAway(code: Refusal): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.READY_STATE_OPEN) {
        refuse(socket, code);
      }
    }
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
      const agreed = !room.group && room.rematchVotes.every(Boolean) && room.rematchGameId === null;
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

  /** The joined sockets whose page is not hidden. */
  private visibleSockets(): { socket: WebSocket; seat: PlayerIndex }[] {
    return this.joinedSockets().filter(({ socket }) => !attachmentOf(socket).hidden);
  }

  /** Sends every joined socket its own view, after the events that led to it.
   *  The result follows the final view. `joining` is the socket that gets how
   *  the last hand ended with its view. */
  private broadcast(
    room: Room,
    game: StoredGame,
    events: AnyEvent[] = [],
    joining?: {
      socket: WebSocket;
      handEnd: AnyEvent[] | undefined;
      moves: AnyEvent[] | undefined;
    },
  ): void {
    for (const { socket, seat } of this.joinedSockets()) {
      if (events.length > 0) {
        send(socket, { type: 'events', events: eventsFor(events, seat) });
      }
      const own = socket === joining?.socket ? joining : undefined;
      send(socket, stateFor(room, game, seat, own?.handEnd, own?.moves));
      if (game.state.status === 'finished') {
        send(socket, this.gameOverFor(room, game, seat));
      }
    }
  }

  /** Deals the first hand and sends every joined socket its own view. */
  private async deal(room: Room, present: string[] = []): Promise<void> {
    const { seed, seedHash } = await createSeed();
    // The coin toss: one random byte picks the starter.
    const [random] = crypto.getRandomValues(new Uint8Array(1));
    const toss = (random! % room.seats.length) as PlayerIndex;
    const state = engineOf(room.mode).deal(seed, toss, {
      race: room.race,
      passOn: room.passOn,
      players: room.seats.length,
    });
    const starter = serverGameOf(room.mode).starter?.(state) ?? toss;
    const now = Date.now();
    const deadline = botsOnly(room) ? null : turnEnd(room);
    const dealt: StoredGame = {
      state,
      seed,
      seedHash,
      deadline,
      ...(isAsync(room) && { remindAt: deadline! - REMIND_BEFORE_MS }),
      movedAt: now,
      ...(isAsync(room) && { rowDue: { at: now + saveDelay(1), attempts: 0 } }),
    };
    // The rows of a game against the bot do not follow its turns; those of a
    // group that turned out to be one are marked.
    this.unlisted = !botsOnly(room) || room.group !== undefined;
    // The delay also when nobody is there yet: the player connects just after
    // the game is created, and sees the bot start.
    const game = withBotTime(room, dealt, true);
    // No await between the writes: they are stored together or not at all.
    appendEvent(this.ctx.storage, Date.now(), {
      type: 'deal',
      starter,
      ...(room.race && { race: room.race }),
      ...(room.seats.length > 2 && { players: room.seats.length }),
      ...(room.passOn === false && { passOn: room.passOn }),
    });
    await Promise.all([
      putRoom(this.ctx.storage, room),
      putGame(this.ctx.storage, game),
      this.schedule(room, game),
    ]);
    this.broadcast(room, game);
    this.tellTurn(room, game, { present });
  }

  /** Expires a room whose wait for the deal is over. Runs only inside
   *  `blockConcurrencyWhile`, which the caller holds: a join that ran since the
   *  alarm fired may have dealt or restarted the wait. */
  private async expireUndealt(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room || (await getGame(this.ctx.storage))) {
      return;
    }
    // `settle` did what was due in a waiting room.
    if (inLobby(room)) {
      await this.schedule(room, null);
      return;
    }
    // `settle` ends an invite whose time is over, and sets the alarm when it
    // cannot.
    if (invitePending(room)) {
      if (!inviteOver(room)) {
        await this.schedule(room, null);
      }
      return;
    }
    // A relaxed link waits from its creation, a room that someone joined from then.
    const waits = room.waitingSince !== undefined || room.pace === 'relaxed';
    if (waits && waitEndsAt(room) > Date.now()) {
      await this.schedule(room, null);
      return;
    }
    await this.expire(room.gameId);
  }

  /** Ends a game of a group that no person plays any more: the bots that are
   *  left resign until one wins. Runs only inside `blockConcurrencyWhile`,
   *  which the caller holds. */
  private async endWithoutPeople(room: Room): Promise<void> {
    for (;;) {
      const game = await getGame(this.ctx.storage);
      if (!game || game.state.status === 'finished') {
        return;
      }
      const gone = new Set(game.left);
      if (room.seats.some(({ bot }, seat) => !bot && !gone.has(seat as PlayerIndex))) {
        return;
      }
      const seat = activeSeats(game.state).at(-1)!;
      const intent: Intent = { type: 'resign' };
      const applied = applyIntent(room.mode, game, seat, intent);
      if (!applied.ok) {
        throw new Error(`a bot could not resign: ${applied.error}`);
      }
      const { events } = applied.value;
      const entry = { type: 'move', seat, intent, events } as const;
      await this.commit(room, applied.value.game, entry, false);
    }
  }

  /** The seats of the room with a joined socket. */
  private connectedSeats(): Set<number> {
    return new Set(this.joinedSockets().map(({ seat }) => seat));
  }

  /** Sends every joined socket the waiting room. */
  private sendLobby(room: Room): void {
    const connected = this.connectedSeats();
    for (const { socket, seat } of this.joinedSockets()) {
      send(socket, waitingRoom(room, seat, connected));
    }
  }

  /** Gives every socket the seat its player has now, after seats moved. Turns
   *  away who has none; `leaver` left by their own choice. */
  private reseat(room: Room, leaver?: string): void {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = attachmentOf(socket);
      if (attachment.seat === null) {
        continue;
      }
      const seat = room.seats.findIndex(({ playerId }) => playerId === attachment.player.id);
      socket.serializeAttachment({
        ...attachment,
        seat: seat === -1 ? null : (seat as PlayerIndex),
      } satisfies Attachment);
      if (seat === -1 && socket.readyState === WebSocket.READY_STATE_OPEN) {
        refuse(socket, attachment.player.id === leaver ? 'left' : 'removed');
      }
    }
  }

  /** What follows every change of a waiting room: it starts by itself when
   *  every seat is taken, and a started one deals once all are there. Runs
   *  only inside `blockConcurrencyWhile`, which the caller holds. */
  private async afterLobbyChange(room: Room, present: string[] = []): Promise<void> {
    const started = room.group!.startsAt !== undefined;
    const ready = started
      ? room.seats.length >= 2 && this.allConnected(room)
      : room.seats.length === room.group!.size;
    if (ready) {
      await this.startGroup(room, present);
      return;
    }
    await Promise.all([putRoom(this.ctx.storage, room), this.schedule(room, null)]);
    this.sendLobby(room);
  }

  /** Whether every person with a seat has a joined socket. */
  private allConnected(room: Room): boolean {
    const connected = this.connectedSeats();
    return room.seats.every(({ bot }, seat) => bot || connected.has(seat));
  }

  /** Deals a waiting room that starts. A live game waits a moment for who is
   *  not there; nobody has to be there for an Anytime game or one of bots. */
  private async startGroup(room: Room, present: string[] = []): Promise<void> {
    if (room.group!.pace === 'relaxed' || botsOnly(room) || this.allConnected(room)) {
      await this.dealGroup(room, present);
      return;
    }
    room.group!.startsAt = Date.now() + LIVE_JOIN_MS;
    await Promise.all([putRoom(this.ctx.storage, room), this.schedule(room, null)]);
    this.sendLobby(room);
  }

  /** Ends the waiting room: whoever did not join loses the invite, and the
   *  cards are dealt to who sits. */
  private async dealGroup(room: Room, present: string[] = []): Promise<void> {
    const group = room.group!;
    group.invited = [];
    delete group.startsAt;
    group.dealt = true;
    if (botsOnly(room)) {
      room.pace = 'relaxed';
    }
    room.rematchVotes = room.seats.map(() => false);
    await this.forgetGameInvite(room.gameId);
    if (room.rematchOf !== null) {
      await this.forgetInvite(room.rematchOf);
    }
    for (const { socket, seat } of this.joinedSockets()) {
      this.sendJoined(socket, room, seat);
    }
    await this.deal(room, present);
    if (isAsync(room)) {
      await this.tellStart(room, present);
    }
  }

  /** Tells who does not see the room that its Anytime game was dealt. The
   *  player on turn hears of their turn instead. */
  private async tellStart(room: Room, present: string[]): Promise<void> {
    const { state } = (await getGame(this.ctx.storage))!;
    const visible = new Set(this.visibleSockets().map(({ seat }) => seat as number));
    for (const [seat, { playerId }] of room.seats.entries()) {
      if (!playerId || seat === state.current || visible.has(seat) || present.includes(playerId)) {
        continue;
      }
      const from = room.seats
        .filter((_, other) => other !== seat)
        .map(({ name }) => name)
        .join(', ');
      const { gameId, mode, race } = room;
      const request = { kind: 'start' as const, from, mode, race, gameId };
      this.ctx.waitUntil(notify(this.env, playerId, request));
    }
  }

  /** Does what is due in a waiting room. */
  private async settleLobby(room: Room): Promise<void> {
    const now = Date.now();
    const group = room.group!;
    if (group.startsAt !== undefined) {
      if (group.startsAt <= now) {
        await this.endCountdown(room);
      }
      return;
    }
    if (lobbyEnds(room) <= now) {
      await this.expire(room.gameId);
      await this.forgetRematchRequests(room);
      return;
    }
    if (group.invited.length > 0 && lobbyInvitesEnd(room) <= now) {
      group.invited = [];
      seatsChanged(group);
      await this.forgetGameInvite(room.gameId);
      await this.afterLobbyChange(room);
    }
  }

  /** The time to join a started live game is over: whoever is not there is
   *  taken out, without a loss. With fewer than two, or no person, left, the
   *  room waits on, and keeps the seat of who made it. */
  private async endCountdown(room: Room): Promise<void> {
    const group = room.group!;
    delete group.startsAt;
    const connected = this.connectedSeats();
    const there = room.seats.filter(({ bot }, seat) => bot || connected.has(seat));
    // Bots alone do not start it: a game that no person plays ends at once.
    const enough = there.length >= 2 && there.some(({ bot }) => !bot);
    const kept = enough
      ? there
      : room.seats.filter((seat) => there.includes(seat) || seat.playerId === group.hostId);
    for (const { playerId } of room.seats.filter((seat) => !kept.includes(seat))) {
      await this.freePlace(room.gameId, playerId!);
    }
    if (kept.length < room.seats.length) {
      seatsChanged(group);
    }
    room.seats = kept;
    this.reseat(room);
    if (enough) {
      await this.dealGroup(room);
      return;
    }
    await Promise.all([putRoom(this.ctx.storage, room), this.schedule(room, null)]);
    this.sendLobby(room);
  }

  /** Frees the place of the game for one player. A failure is logged: the row
   *  ends by itself. */
  private async freePlace(gameId: string, playerId: string): Promise<void> {
    try {
      await removeOpenGameOf(this.env.DB, gameId, playerId);
    } catch (error) {
      console.error('could not remove the open game', error);
    }
  }

  /** Whether the player may take a seat: their own kept one or a free one, and
   *  nobody who sits blocked them. Throws when D1 fails. */
  private async maySit(room: Room, playerId: string): Promise<boolean> {
    const group = room.group!;
    const invited = group.invited.some((friend) => friend.playerId === playerId);
    // A started game takes no new player, only the invited ones.
    const open = invited || (group.startsAt === undefined && freeSeats(room) > 0);
    if (!open || group.removed.includes(playerId)) {
      return false;
    }
    for (const seat of room.seats) {
      if (seat.playerId && (await hasBlocked(this.env.DB, seat.playerId, playerId))) {
        return false;
      }
    }
    return true;
  }

  /** Puts a player who has a place on a seat of the waiting room. */
  private async sit(room: Room, { id, name }: Attachment['player']): Promise<void> {
    const group = room.group!;
    group.invited = group.invited.filter(({ playerId }) => playerId !== id);
    seatsChanged(group);
    room.seats.push({ ...emptySeat(), playerId: id, name });
    room.waitingSince = Date.now();
    await this.forgetGameInvite(room.gameId, id);
    if (room.rematchOf !== null) {
      await this.forgetInvite(room.rematchOf, id);
    }
  }

  /** Seats the socket in the waiting room, or gives it its seat again. */
  private async joinLobby(ws: WebSocket, room: Room, player: Attachment['player']): Promise<void> {
    let seat = room.seats.findIndex(({ playerId }) => playerId === player.id);
    if (seat === -1) {
      let may: boolean;
      try {
        may = await this.maySit(room, player.id);
      } catch (error) {
        console.error('could not check the blocks', error);
        sendError(ws, 'unavailable');
        ws.close(1011, 'unavailable');
        return;
      }
      if (!may) {
        refuse(ws, 'room-full', GROUP_FULL);
        return;
      }
      if (!(await this.takePlace(ws, room, player))) {
        return;
      }
      await this.sit(room, player);
      seat = room.seats.length - 1;
    }
    room.seats[seat]!.connected = true;
    room.seats[seat]!.version = this.env.CF_VERSION.id;
    this.replaceSockets(seat as PlayerIndex);
    ws.serializeAttachment({ player, seat: seat as PlayerIndex } satisfies Attachment);
    this.sendJoined(ws, room, seat as PlayerIndex);
    await this.afterLobbyChange(room);
  }

  /** Accepts the invite to an Anytime group for a player, without a socket. */
  private async acceptGroupInvite(room: Room, player: Attachment['player']): Promise<Response> {
    const accepted = () => Response.json({ gameId: room.gameId });
    if (room.seats.some(({ playerId }) => playerId === player.id)) {
      return accepted();
    }
    const invited = room.group!.invited.some(({ playerId }) => playerId === player.id);
    if (!inLobby(room) || room.pace !== 'relaxed' || !invited) {
      return new Response('Not found', { status: 404 });
    }
    try {
      if (!(await this.maySit(room, player.id))) {
        return Response.json({ error: 'room-full' }, { status: 409 });
      }
      const { gameId, mode, race } = room;
      const row = { gameId, playerId: player.id, mode, openedAt: Date.now(), race };
      if (!(await claimOpenGame(this.env.DB, { ...row, relaxed: true }))) {
        return Response.json({ error: 'too-many-games' }, { status: 409 });
      }
    } catch (error) {
      console.error('could not add the open game', error);
      return Response.json({ error: 'unavailable' }, { status: 503 });
    }
    await this.sit(room, player);
    // Whoever accepts is about to open the game.
    await this.afterLobbyChange(room, [player.id]);
    return accepted();
  }

  /** `DELETE /api/games/:id/invite` on a group: who made it ends the waiting
   *  room, an invited player declines and a seated one leaves. */
  private async leaveLobby(room: Room, playerId: string): Promise<Response> {
    const group = room.group!;
    const seat = room.seats.findIndex((taken) => taken.playerId === playerId);
    const invited = group.invited.findIndex((friend) => friend.playerId === playerId);
    if (!inLobby(room) || (seat === -1 && invited === -1)) {
      return new Response('Not found', { status: 404 });
    }
    if (playerId === group.hostId) {
      if (!(await this.endInvite(room.gameId, 'expired'))) {
        return Response.json({ error: 'unavailable' }, { status: 503 });
      }
      await this.forgetRematchRequests(room);
      return new Response(null, { status: 204 });
    }
    await this.freeSeat(room, seat === -1 ? room.seats.length + invited : seat, playerId);
    return new Response(null, { status: 204 });
  }

  /** Removes the rematch requests that lead to this room, which ended without
   *  a game. */
  private async forgetRematchRequests({ rematchOf }: Room): Promise<void> {
    if (rematchOf !== null) {
      await this.forgetInvite(rematchOf);
    }
  }

  /** Frees the seat at that index of the `room` message. `leaver` is the
   *  player who frees their own. */
  private async freeSeat(room: Room, index: number, leaver?: string): Promise<void> {
    const group = room.group!;
    seatsChanged(group);
    if (index >= room.seats.length) {
      const [friend] = group.invited.splice(index - room.seats.length, 1);
      await this.forgetGameInvite(room.gameId, friend!.playerId);
      if (room.rematchOf !== null) {
        await this.forgetInvite(room.rematchOf, friend!.playerId);
      }
    } else {
      const [taken] = room.seats.splice(index, 1);
      if (taken!.playerId) {
        await this.freePlace(room.gameId, taken!.playerId);
      }
      this.reseat(room, leaver);
    }
    await this.afterLobbyChange(room);
  }

  /** What only the one who made a waiting room does: start, add a bot, free a
   *  seat. Runs only inside `blockConcurrencyWhile`, which the caller holds. */
  private async manageLobby(ws: WebSocket, message: LobbyMessage): Promise<void> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    const { seat, player } = attachmentOf(ws);
    if (!room || seat === null) {
      return;
    }
    if (!inLobby(room) || room.group!.startsAt !== undefined) {
      sendError(ws, 'bad-message');
      return;
    }
    const group = room.group!;
    if (player.id !== group.hostId) {
      sendError(ws, 'not-host');
      return;
    }
    if (message.type === 'start') {
      if (room.seats.length < 2) {
        sendError(ws, 'too-few-players');
        return;
      }
      await this.startGroup(room);
      return;
    }
    if (message.type === 'addBot') {
      if (freeSeats(room) <= 0) {
        sendError(ws, 'no-free-seat');
        return;
      }
      room.seats.push(botSeat(room.seats, message.level ?? 'normal'));
      seatsChanged(group);
      await this.afterLobbyChange(room);
      return;
    }
    // The index is of the seats that the sender saw.
    if (message.revision !== (group.revision ?? 0)) {
      sendError(ws, 'seats-changed');
      return;
    }
    const taken = room.seats[message.seat];
    // The seat must be there, and who made the game keeps theirs.
    if (message.seat >= room.seats.length + group.invited.length || taken?.playerId === player.id) {
      sendError(ws, 'bad-message');
      return;
    }
    if (taken?.playerId) {
      group.removed.push(taken.playerId);
    }
    await this.freeSeat(room, message.seat);
  }

  /** A player of a finished group asks for a rematch. The first one opens a
   *  new waiting room with the same settings, where everybody of the last game
   *  has a kept seat; the others find it in `rematchGameId`. */
  private async groupRematch(
    ws: WebSocket,
    room: Room,
    game: StoredGame,
    seat: PlayerIndex,
  ): Promise<void> {
    if (room.rematchGameId !== null) {
      room.rematchVotes[seat] = true;
      await putRoom(this.ctx.storage, room);
      this.sendResult(room, game);
      return;
    }
    const id = this.env.GAME_ROOM.newUniqueId();
    const gameId = id.toString();
    const { mode, race } = room;
    const { pace, size } = room.group!;
    const { passOn } = room;
    const askerId = room.seats[seat]!.playerId!;
    const name = room.seats[seat]!.name!;
    const askedAt = Date.now();
    const invited: Group['invited'] = [];
    try {
      const row = { gameId, playerId: askerId, mode, openedAt: askedAt, race };
      const claimed = { ...row, relaxed: pace === 'relaxed' };
      if (!(await claimOpenGame(this.env.DB, claimed, room.gameId))) {
        this.sendResult(room, game, { reason: 'too-many-games', seat });
        return;
      }
      for (const other of room.seats) {
        const { playerId } = other;
        if (playerId && playerId !== askerId && (await getPlayer(this.env.DB, playerId))) {
          invited.push({ playerId, name: other.name! });
        }
      }
      const bots = room.seats.flatMap((other, index) => (other.bot ? [botLevel(room, index)] : []));
      const init: InitBody = {
        mode,
        seats: [{ playerId: askerId, name }],
        rematchOf: room.gameId,
        createdAt: askedAt,
        group: { size, invited, bots },
        ...(pace && { pace }),
        ...(race && { race }),
        ...(passOn === false && { passOn }),
      };
      const response = await this.env.GAME_ROOM.get(id).fetch('https://room/init', {
        method: 'POST',
        body: JSON.stringify(init),
      });
      if (!response.ok) {
        throw new Error(`the rematch room answered ${response.status}`);
      }
    } catch (error) {
      console.error('could not open the rematch', error);
      await this.forgetOpenGame(gameId);
      sendError(ws, 'unavailable');
      return;
    }
    room.rematchGameId = gameId;
    room.rematchVotes[seat] = true;
    await putRoom(this.ctx.storage, room);
    this.sendResult(room, game);
    try {
      for (const { playerId: askedId } of invited) {
        if (await hasBlocked(this.env.DB, askedId, askerId)) {
          continue;
        }
        const asked = { gameId: room.gameId, askerId, askedId, mode, race, askedAt };
        await putRematchInvite(this.env.DB, asked);
        const request = { kind: 'rematch' as const, from: name, mode, race };
        this.ctx.waitUntil(notify(this.env, askedId, { ...request, gameId: room.gameId, pace }));
      }
    } catch (error) {
      console.error('could not add the rematch request', error);
    }
  }

  /** The answer to the rematch request of a group: the new waiting room, or a
   *  No, which frees the kept seat. */
  private async answerGroupRematch(
    room: Room,
    playerId: string,
    accept: boolean,
  ): Promise<Response> {
    const { rematchGameId } = room;
    if (rematchGameId === null) {
      return noRematch();
    }
    if (accept) {
      return Response.json({ gameId: rematchGameId });
    }
    // Who asked has nothing to decline: they made the new room.
    const seat = room.seats.findIndex((taken) => taken.playerId === playerId);
    if (room.rematchVotes[seat]) {
      return noRematch();
    }
    await this.forgetInvite(room.gameId, playerId);
    const id = this.env.GAME_ROOM.idFromString(rematchGameId);
    await this.env.GAME_ROOM.get(id).fetch('https://room/end-invite', {
      method: 'POST',
      body: JSON.stringify({ playerId } satisfies EndInviteBody),
    });
    return new Response(null, { status: 204 });
  }

  /** In a running game on the turn of the bot: makes its next move. Before the
   *  deal: expires a room that was not dealt in time: deletes all of
   *  its storage and turns away whoever waits. In a running game: ends it
   *  without a result when nobody moved for too long. The end of a turn does
   *  nothing. After the end: deletes a saved room that was kept long enough,
   *  else does what is due of trying again to open an agreed rematch, while a
   *  player still waits, of clearing an unanswered rematch vote and of saving
   *  the game. */
  override async alarm(): Promise<void> {
    await this.ctx.blockConcurrencyWhile(() => this.settle());
    await this.followChange();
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
    if (game.rowDue && game.rowDue.at <= Date.now()) {
      await this.followRows();
    }
    if (botTurn(room, game)) {
      await this.moveBot();
      return;
    }
    // Read both again: the game can have ended while D1 was busy.
    await this.ctx.blockConcurrencyWhile(async () => {
      const current = await getRoom(this.ctx.storage);
      const stored = await getGame(this.ctx.storage);
      if (current && stored) {
        await this.schedule(current, await this.remind(current, stored));
      }
    });
  }
}
