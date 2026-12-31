// The connection to one game of a GameRoom over WebSocket, in the messages of
// `@milestones/protocol`: the socket, the retries, the seats, the waiting room
// and the reactions. It knows no table: it hands `state`, `events` and
// `gameOver` messages to a table part, which draws them.

import { MODE_IDS, type PlayerIndex, type PlayerView, otherSeats } from '@milestones/engine';
import {
  type ClientMessage,
  type Intent,
  type MilestoneViewerEvent,
  type ReactionId,
  type ServerMessage,
  parseServerMessage,
} from '@milestones/protocol';
import { z } from 'zod';

import { wsUrl } from './api';
import { TOO_MANY_GAMES, isBotGame, rememberBotGame } from './friendGame';
import type { ConnectionState } from './game';
import { dropResign, hasKeptResign, keepResign } from './keptResign';
import { createLiveSocket } from './liveSocket';
import type { Reaction } from './reactions';

/** The `state` and `events` of a milestone mode. */
export type StateMessage = Omit<
  Extract<ServerMessage, { type: 'state' }>,
  'view' | 'lastHandEnd' | 'lastMoves'
> & {
  view: PlayerView;
  lastHandEnd?: MilestoneViewerEvent[] | undefined;
  lastMoves?: MilestoneViewerEvent[] | undefined;
};
export type EventsMessage = { type: 'events'; events: MilestoneViewerEvent[] };
export type AnyStateMessage = Extract<ServerMessage, { type: 'state' }>;
export type AnyEventsMessage = Extract<ServerMessage, { type: 'events' }>;
export type GameOverMessage = Extract<ServerMessage, { type: 'gameOver' }>;
export type RoomMessage = Extract<ServerMessage, { type: 'room' }>;
/** What the one who made a waiting room does there. */
export type RoomIntent = Extract<ClientMessage, { type: 'start' | 'addBot' | 'removeSeat' }>;
type ErrorCode = Extract<ServerMessage, { type: 'error' }>['code'];

const NewerMode = z.string().refine((mode) => !(MODE_IDS as readonly string[]).includes(mode));

const NewerGame = z.union([
  z.object({ type: z.literal('state'), view: z.object({ profileId: NewerMode }) }),
  z.object({ type: z.literal('room'), mode: NewerMode }),
]);

function ofUnknownGame(data: string): boolean {
  try {
    return NewerGame.safeParse(JSON.parse(data)).success;
  } catch {
    return false;
  }
}

/** How long the other player is gone before the table says so: a page that
 *  changes its socket, as at the start of a game, is back sooner. */
const AWAY_AFTER_MS = 1000;
/** After this many lost sockets without a new `joined`, the session may have
 *  ended: a refused socket carries no status to tell. Each later loss asks
 *  again until the server answers. */
const CLOSES_BEFORE_SESSION_CHECK = 3;
/** The line after a connection that was lost before the server had a move. */
const MOVE_LOST_TEXT = 'You are back. Your last move did not arrive, play it again.';
/** The messages that are moves of the game, which change the view. */
const MOVES: Record<Intent['type'], true> = {
  draw: true,
  layDown: true,
  takeBack: true,
  changeLayDown: true,
  hit: true,
  discard: true,
  play: true,
  keep: true,
  take: true,
  call: true,
  catch: true,
  takeDiscard: true,
  place: true,
  flip: true,
  build: true,
  endTurn: true,
  endTurnEmpty: true,
  resign: true,
};
/** The close code of a socket that another socket of the same seat replaced:
 *  reconnecting would only take the seat back from that one. */
const REPLACED_CLOSE_CODE = 4000;
/** The errors no retry can fix. */
const FATAL_ERRORS: readonly ErrorCode[] = [
  'room-full',
  'too-many-games',
  'expired',
  'invite-declined',
  'invite-expired',
  'left',
  'removed',
];
/** No avatar colour is stored for a player: each side has a fixed one. */
export const YOUR_COLOR = '#1F4A47';
export const OPPONENT_COLOR = '#5B3A6E';

/** A seat of the server counted from yours, as the screens do. */
export function relativeSeat(
  game: { you: PlayerIndex; players: readonly unknown[] },
  seat: PlayerIndex,
): PlayerIndex {
  const { length } = game.players;
  return ((seat - game.you + length) % length) as PlayerIndex;
}

/** `sessionStorage` can be blocked and then throws: the game goes on without
 *  what it would have kept over a reload. */
function readStored(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Kept in memory only.
  }
}

/** What a tab keeps of a game over a reload. The first hash of the shuffle
 *  received stays: a later, different one must not replace what the reveal is
 *  checked against. A table part keeps its own fields beside it. */
type Kept = { seedHash?: string | null };

/** What a table makes of the messages of its game. */
export type TablePart = {
  /** A new state; `previous` is the one before it, and `joined` is true for the
   *  first one of a socket. */
  state(message: AnyStateMessage, previous: AnyStateMessage | null, joined: boolean): void;
  /** The events of a change, before the state they lead to. */
  events(message: AnyEventsMessage): void;
  /** The end of the game, also when no state came before it. */
  gameOver(message: GameOverMessage): void;
  /** The room of the game is gone. */
  expired(): void;
  /** Something of the game changed: draw it anew, before the listeners hear. */
  changed(): void;
};

/** What the screens ask the connection, whatever the table. */
export type ConnectedGame = {
  subscribe(listener: () => void): () => void;
  /** The name of the other player once the seat is taken; before the deal, whom
   *  the game waits for. */
  waitingFor(): string | null;
  /** True for a game against the bot, as far as this tab knows before the
   *  server answers. */
  againstBot(): boolean;
  /** True once the server gave this player a seat. */
  joined(): boolean;
  /** True for a game over several days with a person, once the server said so. */
  severalDays(): boolean;
  /** True for a race, once the server said so. */
  race(): boolean;
  passOn(): boolean;
  /** The waiting room of a group as the server sent it last, or null. */
  room(): RoomMessage | null;
  /** Starts the game or changes the seats of the waiting room. */
  manage(intent: RoomIntent): void;
  /** The error that turned this client away for good, or null. */
  refusal(): ErrorCode | null;
  resign(): void;
  undoResign(): void;
  claimTimeout(): void;
  rematch(): void;
  /** Sends a quick reaction; while disconnected it is lost. */
  react(reaction: ReactionId): void;
  /** Connects at once after a loss, without the rest of the wait. */
  retryNow(): void;
  /** Tells of every reaction of either player that arrives. */
  onReaction(listener: (reaction: Reaction) => void): () => void;
  close(): void;
};

/** What a table part asks the connection beyond the screens. */
export type GameConnection = ConnectedGame & {
  unknownGame(): boolean;
  /** Sends an intent; false while there is no seat to send it from. */
  send(message: ClientMessage): boolean;
  /** Draws the table anew and tells the listeners. */
  notify(): void;
  /** The last state of the game, or null before the deal. */
  latest(): AnyStateMessage | null;
  /** The end of the current turn as the server sent it, or null. */
  deadline(): number | null;
  seats(): AnyStateMessage['seats'];
  /** Your connection and that of the others, in the order of play from your
   *  seat. */
  connection(): ConnectionState;
  /** The line of the last error, until the next message or intent. */
  error(): string | null;
  /** How often this client took the state anew after joining. */
  joins(): number;
  /** True once some state showed the game in play. */
  sawPlay(): boolean;
  /** True when the game was over in the state of a join. */
  endedAway(): boolean;
  /** The hex SHA-256 of the shuffle seed, or null when this tab holds none. */
  seedHash(): string | null;
  /** What this tab keeps of the game over a reload. */
  kept<T extends object>(): Partial<T>;
  keep<T extends object>(change: Partial<T>): void;
};

/** Joins the game `gameId` and follows it for the table that `tableOf` builds.
 *  The sign-in cookie names the player, so a reload or a reconnect takes the
 *  same seat. `checkSession` asks whether the session still stands during an
 *  outage that reconnecting does not end, and resolves false when the server
 *  gave no answer. `socketFactory` lets a test pass a fake socket. */
export function createGameConnection<Part extends TablePart>(
  gameId: string,
  playerId: string,
  checkSession: () => Promise<boolean>,
  tableOf: (connection: GameConnection) => Part,
  socketFactory: (url: string) => WebSocket = (url) => new WebSocket(url),
): { connection: GameConnection; table: Part } {
  const keptKey = `milestones.progress.${gameId}`;
  let kept = JSON.parse(readStored(keptKey) ?? '{}') as Kept;
  const listeners = new Set<() => void>();
  const reactionListeners = new Set<(reaction: Reaction) => void>();

  let joined = false; // the current socket holds a seat
  let everJoined = false; // some socket of this client did
  let stopped = false; // closed for good: no more reconnects
  let losses = 0; // sockets lost since the last `joined`
  let lostSince: number | null = null;
  let sessionChecked = false; // in this outage: asked, or about to be answered
  /** The move that was sent and has no answer yet, with the view it was sent on. */
  let unanswered: { view: string; resign: boolean } | null = null;
  /** The view on which the player reads that a move did not arrive. */
  let lostMoveView: string | null = null;
  let awayTimer: ReturnType<typeof setTimeout> | undefined;
  let away = false; // the other player is gone for `AWAY_AFTER_MS`

  let latest: AnyStateMessage | null = null;
  let room: RoomMessage | null = null; // of a group, before the deal
  let opponentName: string | null = null; // from `joined`
  let bot = isBotGame(gameId); // confirmed by `joined`
  let relaxed = false; // said by `joined`
  let race = false; // said by `joined`
  let passOn = true;
  let errorText: string | null = null;
  let refusal: ErrorCode | null = null;
  let sawPlay = false; // some state showed the game in play
  let awaitingState = true; // the current socket has sent no state yet
  let joins = 0;
  let endedAway = false; // the game was over in the state of a join
  let over: GameOverMessage | null = null;
  let you: ConnectionState['you'] = 'connected';

  function notify(): void {
    table.changed();
    for (const listener of listeners) {
      listener();
    }
  }

  function followResign({ view }: AnyStateMessage, rejoined: boolean): void {
    if (!hasKeptResign(playerId, gameId)) return;
    if (view.status !== 'playing' || view.players[view.you]!.out) {
      dropResign(playerId, gameId);
    } else if (rejoined) {
      send({ type: 'resign' });
    }
  }

  function connectionState(): ConnectionState {
    const mine = {
      you,
      ...(lostSince !== null && { lostSince }),
      ...(stopped && { stopped: true as const }),
      ...(hasKeptResign(playerId, gameId) && { resignKept: true as const }),
    };
    if (latest === null) {
      return { ...mine, opponents: ['connected'] };
    }
    const { view: game, seats } = latest;
    // In a relaxed game nobody has to be there.
    // The result has no such wait: it only offers what needs the other player.
    const opponents = otherSeats(game.you, game.players.length).map((seat) => {
      if (game.players[seat]!.out || seats[seat]!.connected || relaxed || (!away && !over)) {
        return 'connected';
      }
      return over?.endReason === 'abandon' ? 'gone' : 'reconnecting';
    });
    return { ...mine, opponents };
  }

  function send(message: ClientMessage): boolean {
    if (!joined || !socket.send(JSON.stringify(message))) {
      return false;
    }
    const lineShown = errorText !== null || lostMoveView !== null;
    errorText = null;
    lostMoveView = null;
    if (Object.hasOwn(MOVES, message.type) && latest !== null) {
      unanswered = { view: JSON.stringify(latest.view), resign: message.type === 'resign' };
    }
    socket.moved();
    if (lineShown) notify();
    return true;
  }

  /** A relaxed game notifies a player who does not see it. */
  function sayVisibility(): void {
    if (relaxed && joined) {
      const hidden = document.visibilityState === 'hidden';
      socket.send(JSON.stringify({ type: 'visibility', hidden } satisfies ClientMessage));
    }
  }

  function stop(): void {
    document.removeEventListener('visibilitychange', sayVisibility);
    stopped = true;
    joined = false;
    you = 'reconnecting'; // the seam has no other state for "not connected"
    lostSince = null; // nothing tries to come back
    clearTimeout(awayTimer);
    awayTimer = undefined;
    socket.close();
  }

  function receive(message: ServerMessage): void {
    switch (message.type) {
      case 'room':
        room = message;
        break;
      case 'joined':
        joined = true;
        everJoined = true;
        opponentName = message.opponentName;
        relaxed = message.relaxed === true;
        race = message.race === true;
        passOn = message.passOn !== false;
        if (message.opponentBot) {
          bot = true;
          rememberBotGame(gameId);
        }
        socket.joined(message.pings === true);
        // A new socket counts as visible until it says otherwise.
        if (document.visibilityState === 'hidden') sayVisibility();
        losses = 0;
        lostSince = null;
        sessionChecked = false;
        you = 'connected';
        errorText = null;
        break;
      case 'state': {
        const previous = latest;
        latest = message;
        if (
          otherSeats(message.view.you, message.view.players.length).every(
            (seat) => message.seats[seat]!.connected,
          )
        ) {
          clearTimeout(awayTimer);
          awayTimer = undefined;
          away = false;
        } else {
          awayTimer ??= setTimeout(() => {
            away = true;
            notify();
          }, AWAY_AFTER_MS);
        }
        const rejoined = awaitingState;
        if (rejoined) {
          awaitingState = false;
          joins += 1;
          endedAway = message.view.status !== 'playing';
        }
        sawPlay ||= message.view.status === 'playing';
        errorText = null;
        // A state can also tell of the other seats only, with the same view.
        const view = JSON.stringify(message.view);
        if (view !== lostMoveView) lostMoveView = null;
        if (unanswered !== null) {
          // One can resign out of turn, so the others can change the view first.
          const { players, status, you: seat } = message.view;
          const arrived = unanswered.resign
            ? status !== 'playing' || players[seat]!.out
            : view !== unanswered.view;
          const again = unanswered.resign && hasKeptResign(playerId, gameId);
          if (rejoined && !arrived && !again) lostMoveView = view;
          if (rejoined || arrived) unanswered = null;
        }
        kept.seedHash ??= message.seedHash;
        writeStored(keptKey, JSON.stringify(kept));
        followResign(message, rejoined);
        table.state(message, previous, rejoined);
        break;
      }
      case 'events':
        // The events of another player say nothing about a resignation.
        if (!unanswered?.resign) unanswered = null;
        lostMoveView = null;
        errorText = null;
        table.events(message);
        break;
      case 'error':
        if (unanswered?.resign || FATAL_ERRORS.includes(message.code)) {
          dropResign(playerId, gameId);
        }
        unanswered = null;
        lostMoveView = null;
        errorText = message.code === 'too-many-games' ? TOO_MANY_GAMES : message.message;
        if (message.code === 'expired') {
          table.expired();
        }
        if (FATAL_ERRORS.includes(message.code)) {
          refusal = message.code;
          stop();
        }
        break;
      case 'reaction': {
        if (latest !== null) {
          const from = relativeSeat(latest.view, message.from);
          for (const listener of reactionListeners) {
            listener({ from, reaction: message.reaction });
          }
        }
        return; // the table itself does not change
      }
      case 'gameOver': {
        unanswered = null;
        dropResign(playerId, gameId);
        table.gameOver(message);
        if (latest === null) {
          return; // the server sends the final state first
        }
        over = message;
        break;
      }
    }
    if (unanswered === null) socket.answered();
    notify();
  }

  function lost(code?: number): void {
    joined = false;
    if (code === REPLACED_CLOSE_CODE) {
      stop();
      errorText = 'This game is open somewhere else';
      notify();
      return;
    }
    you = 'reconnecting';
    lostSince ??= Date.now();
    awaitingState = true;
    losses += 1;
    if (losses >= CLOSES_BEFORE_SESSION_CHECK && !sessionChecked) {
      sessionChecked = true;
      void checkSession().then((answered) => {
        if (!answered) {
          sessionChecked = false;
        }
      });
    }
    notify();
  }

  let unknownGame = false;

  const connection: GameConnection = {
    unknownGame: () => unknownGame,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    send,
    notify,
    latest: () => latest,
    deadline: () => latest?.deadline ?? null,
    seats: () => latest?.seats ?? [],
    connection: connectionState,
    error: () => errorText ?? (lostMoveView === null ? null : MOVE_LOST_TEXT),
    joins: () => joins,
    sawPlay: () => sawPlay,
    endedAway: () => endedAway,
    seedHash: () => kept.seedHash ?? null,
    kept: <T extends object>() => kept as Partial<T>,
    keep<T extends object>(change: Partial<T>) {
      kept = { ...kept, ...change };
      writeStored(keptKey, JSON.stringify(kept));
    },

    waitingFor: () => opponentName,
    againstBot: () => bot,
    joined: () => everJoined,
    severalDays: () => relaxed,
    race: () => race,
    passOn: () => passOn,
    room: () => room,
    manage(intent) {
      if (send(intent)) notify();
    },
    refusal: () => refusal,

    resign() {
      if (latest !== null && over === null && !stopped) {
        keepResign(playerId, gameId);
        send({ type: 'resign' });
        notify();
      }
    },

    undoResign() {
      dropResign(playerId, gameId);
      if (unanswered?.resign) unanswered = null;
      notify();
    },

    claimTimeout() {
      if (latest !== null && over === null) {
        send({ type: 'claimTimeout' });
      }
    },

    rematch() {
      if (over !== null) {
        send({ type: 'rematch' });
      }
    },

    // Not through `send`, which also clears the error line: it is no move.
    react(reaction) {
      if (joined) {
        socket.send(JSON.stringify({ type: 'react', reaction } satisfies ClientMessage));
      }
    },

    retryNow() {
      socket.tryNow();
    },

    onReaction(listener) {
      reactionListeners.add(listener);
      return () => {
        reactionListeners.delete(listener);
      };
    },

    close: stop,
  };

  const table = tableOf(connection);
  document.addEventListener('visibilitychange', sayVisibility);
  const socket = createLiveSocket({
    url: wsUrl(`/api/games/${gameId}`),
    socketFactory,
    open: (opened) => {
      opened.send(JSON.stringify({ type: 'join' } satisfies ClientMessage));
    },
    message: (data) => {
      const message = parseServerMessage(data);
      if (!stopped && message.ok) {
        receive(message.value);
      } else if (!stopped && ofUnknownGame(data)) {
        unknownGame = true;
        notify();
      }
    },
    lost,
  });
  return { connection, table };
}
