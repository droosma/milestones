// The connection to one game of a GameRoom over WebSocket, in the messages of
// `@milestones/protocol`: the socket, the retries, the seats, the waiting room
// and the reactions. It knows no table: it hands `state`, `events` and
// `gameOver` messages to a table part, which draws them.

import { type PlayerIndex, type PlayerView, otherSeats } from '@milestones/engine';
import {
  type ClientMessage,
  type ReactionId,
  type ServerMessage,
  parseServerMessage,
} from '@milestones/protocol';

import { wsUrl } from './api';
import { TOO_MANY_GAMES, isBotGame, rememberBotGame } from './friendGame';
import type { ConnectionState } from './game';
import type { Reaction } from './reactions';

export type StateMessage = Extract<ServerMessage, { type: 'state' }>;
export type EventsMessage = Extract<ServerMessage, { type: 'events' }>;
export type GameOverMessage = Extract<ServerMessage, { type: 'gameOver' }>;
export type RoomMessage = Extract<ServerMessage, { type: 'room' }>;
/** What the one who made a waiting room does there. */
export type RoomIntent = Extract<ClientMessage, { type: 'start' | 'addBot' | 'removeSeat' }>;
type ErrorCode = Extract<ServerMessage, { type: 'error' }>['code'];

/** The wait before each reconnect attempt; the last one repeats. */
const RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 5000];
/** How long after a drop the client stops trying to reconnect. */
const GIVE_UP_MS = 60_000;
/** How long the other player is gone before the table says so: a page that
 *  changes its socket, as at the start of a game, is back sooner. */
const AWAY_AFTER_MS = 1000;
/** After this many closes without a new `joined`, the session may have ended:
 *  a refused socket carries no status to tell. Each later close asks again
 *  until the server answers. */
const CLOSES_BEFORE_SESSION_CHECK = 3;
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
/** `WebSocket.OPEN`, also for a fake socket in a test. */
const OPEN = 1;

/** No avatar colour is stored for a player: each side has a fixed one. */
export const YOUR_COLOR = '#1F4A47';
export const OPPONENT_COLOR = '#5B3A6E';

/** A seat of the server counted from yours, as the screens do. */
export function relativeSeat(game: PlayerView, seat: PlayerIndex): PlayerIndex {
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
  state(message: StateMessage, previous: StateMessage | null, joined: boolean): void;
  /** The events of a change, before the state they lead to. */
  events(message: EventsMessage): void;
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
  /** The waiting room of a group as the server sent it last, or null. */
  room(): RoomMessage | null;
  /** Starts the game or changes the seats of the waiting room. */
  manage(intent: RoomIntent): void;
  /** The error that turned this client away for good, or null. */
  refusal(): ErrorCode | null;
  resign(): void;
  claimTimeout(): void;
  rematch(): void;
  /** Sends a quick reaction; while disconnected it is lost. */
  react(reaction: ReactionId): void;
  /** Tells of every reaction of either player that arrives. */
  onReaction(listener: (reaction: Reaction) => void): () => void;
  close(): void;
};

/** What a table part asks the connection beyond the screens. */
export type GameConnection = ConnectedGame & {
  /** Sends an intent; false while there is no seat to send it from. */
  send(message: ClientMessage): boolean;
  /** Draws the table anew and tells the listeners. */
  notify(): void;
  /** The last state of the game, or null before the deal. */
  latest(): StateMessage | null;
  /** The end of the current turn as the server sent it, or null. */
  deadline(): number | null;
  seats(): StateMessage['seats'];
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
  checkSession: () => Promise<boolean>,
  tableOf: (connection: GameConnection) => Part,
  socketFactory: (url: string) => WebSocket = (url) => new WebSocket(url),
): { connection: GameConnection; table: Part } {
  const keptKey = `milestones.progress.${gameId}`;
  let kept = JSON.parse(readStored(keptKey) ?? '{}') as Kept;
  const listeners = new Set<() => void>();
  const reactionListeners = new Set<(reaction: Reaction) => void>();

  let table: Part;
  let socket: WebSocket;
  let joined = false; // the current socket holds a seat
  let everJoined = false; // some socket of this client did
  let stopped = false; // closed for good: no more reconnects
  let retries = 0;
  let sessionChecked = false; // in this outage: asked, or about to be answered
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
  let awayTimer: ReturnType<typeof setTimeout> | undefined;
  let away = false; // the other player is gone for `AWAY_AFTER_MS`

  let latest: StateMessage | null = null;
  let room: RoomMessage | null = null; // of a group, before the deal
  let opponentName: string | null = null; // from `joined`
  let bot = isBotGame(gameId); // confirmed by `joined`
  let relaxed = false; // said by `joined`
  let race = false; // said by `joined`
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

  function connectionState(): ConnectionState {
    if (latest === null) {
      return { you, opponents: ['connected'] };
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
    return { you, opponents };
  }

  function send(message: ClientMessage): boolean {
    if (!joined || socket.readyState !== OPEN) {
      return false;
    }
    errorText = null;
    socket.send(JSON.stringify(message));
    return true;
  }

  /** A relaxed game notifies a player who does not see it. */
  function sayVisibility(): void {
    if (relaxed && joined && socket.readyState === OPEN) {
      const hidden = document.visibilityState === 'hidden';
      socket.send(JSON.stringify({ type: 'visibility', hidden } satisfies ClientMessage));
    }
  }

  function stop(): void {
    document.removeEventListener('visibilitychange', sayVisibility);
    stopped = true;
    joined = false;
    you = 'reconnecting'; // the seam has no other state for "not connected"
    clearTimeout(retryTimer);
    clearTimeout(giveUpTimer);
    giveUpTimer = undefined;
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
        if (message.opponentBot) {
          bot = true;
          rememberBotGame(gameId);
        }
        // A new socket counts as visible until it says otherwise.
        if (document.visibilityState === 'hidden') sayVisibility();
        retries = 0;
        sessionChecked = false;
        clearTimeout(giveUpTimer);
        giveUpTimer = undefined;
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
        kept.seedHash ??= message.seedHash;
        writeStored(keptKey, JSON.stringify(kept));
        table.state(message, previous, rejoined);
        break;
      }
      case 'events':
        errorText = null;
        table.events(message);
        break;
      case 'error':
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
        table.gameOver(message);
        if (latest === null) {
          return; // the server sends the final state first
        }
        over = message;
        break;
      }
    }
    notify();
  }

  function connect(): void {
    const current = socketFactory(wsUrl(`/api/games/${gameId}`));
    socket = current;
    awaitingState = true;
    current.addEventListener('open', () => {
      current.send(JSON.stringify({ type: 'join' } satisfies ClientMessage));
    });
    current.addEventListener('message', (event) => {
      const message = parseServerMessage(String(event.data));
      if (current === socket && !stopped && message.ok) {
        receive(message.value);
      }
    });
    current.addEventListener('close', (event) => {
      if (current !== socket || stopped) {
        return;
      }
      joined = false;
      if (event.code === REPLACED_CLOSE_CODE) {
        stop();
        errorText = 'This game is open somewhere else';
        notify();
        return;
      }
      you = 'reconnecting';
      // Before the deal nothing is lost by being away, so keep trying. Only a
      // seat without a state tells that: a client that never joined, say after
      // a reload, may be missing from a running game.
      if (!everJoined || latest !== null) {
        giveUpTimer ??= setTimeout(() => {
          errorText = 'Connection lost';
          stop();
          notify();
        }, GIVE_UP_MS);
      }
      const delay = RETRY_DELAYS_MS[Math.min(retries, RETRY_DELAYS_MS.length - 1)]!;
      retries += 1;
      if (retries >= CLOSES_BEFORE_SESSION_CHECK && !sessionChecked) {
        sessionChecked = true;
        void checkSession().then((answered) => {
          if (!answered) {
            sessionChecked = false;
          }
        });
      }
      retryTimer = setTimeout(connect, delay);
      notify();
    });
  }

  const connection: GameConnection = {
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
    error: () => errorText,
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
    room: () => room,
    manage(intent) {
      if (send(intent)) notify();
    },
    refusal: () => refusal,

    resign() {
      if (latest !== null && over === null) {
        send({ type: 'resign' });
      }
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
      if (joined && socket.readyState === OPEN) {
        socket.send(JSON.stringify({ type: 'react', reaction } satisfies ClientMessage));
      }
    },

    onReaction(listener) {
      reactionListeners.add(listener);
      return () => {
        reactionListeners.delete(listener);
      };
    },

    close: stop,
  };

  table = tableOf(connection);
  document.addEventListener('visibilitychange', sayVisibility);
  connect();
  return { connection, table };
}
