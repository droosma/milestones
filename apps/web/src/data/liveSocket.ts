// A WebSocket that stays: it notices a socket that is dead without a close,
// and connects again for as long as it is not closed (docs/web/data.md, Lost
// connections). The game and the live search each use one.

import { PING, PONG } from '@milestones/protocol';

/** A page that heard nothing for this long asks whether the socket works. */
const IDLE_MS = 10_000;
/** A move without an answer for this long makes the page ask. */
const MOVE_MS = 3000;
/** No message for this long after a ping: the socket is dead. */
const PONG_MS = 5000;
/** A socket that is not joined this long after it was made is dead. */
export const JOIN_MS = 8000;
/** The waits before the first attempts after a loss. */
const FIRST_DELAYS_MS = [500, 1000, 2000, 4000];
/** After those, an attempt starts this often in the first `SOON_MS` of a loss, */
const SOON_EVERY_MS = 5000;
const SOON_MS = 60_000;
/** and this often after that. */
const LATER_EVERY_MS = 15_000;
/** A hidden page makes at most one attempt in this time. */
const HIDDEN_EVERY_MS = 60_000;
/** The code by which the page lets a dead socket go. It is not a normal close,
 *  so the server keeps what belongs to the socket. */
const DEAD_CLOSE_CODE = 4001;
/** `WebSocket.CONNECTING` and `WebSocket.OPEN`, also for a fake socket. */
const CONNECTING = 0;
const OPEN = 1;

export type LiveSocket = {
  /** False when no socket is open to send on. */
  send(data: string): boolean;
  /** The server took this socket. `pings` says that it answers `PING`. */
  joined(pings: boolean): void;
  /** A move was sent, which the server answers. */
  moved(): void;
  /** No move waits for an answer. */
  answered(): void;
  /** Connects at once, or asks an open socket whether it works, and starts the
   *  waits again. */
  retryNow(): void;
  tryNow(): void;
  /** Closes for good. */
  close(code?: number): void;
};

const hidden = (): boolean => document.visibilityState === 'hidden';

/** Connects to `url` at once. `lost` is told of each socket that closed or is
 *  dead; a `code` comes only with a `close` of the server. Only the messages of
 *  the current socket arrive. */
export function createLiveSocket(options: {
  url: string;
  socketFactory: (url: string) => WebSocket;
  open?: (socket: WebSocket) => void;
  message: (data: string) => void;
  lost: (code?: number) => void;
}): LiveSocket {
  const { url, socketFactory } = options;
  let socket: WebSocket | null = null;
  let madeAt = 0;
  let lostAt: number | null = null; // since the last `joined`
  let attempts = 0;
  let pings = false; // the current socket is joined and its server answers
  let closed = false;
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let moveTimer: ReturnType<typeof setTimeout> | undefined;
  let pongTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  /** Stops the wait for a message: one has arrived, or none counts now. */
  function settle(): void {
    clearTimeout(idleTimer);
    clearTimeout(pongTimer);
    pongTimer = undefined;
  }

  /** Stops the wait for the answer to a move. */
  function answered(): void {
    clearTimeout(moveTimer);
    moveTimer = undefined;
  }

  function quiet(): void {
    settle();
    answered();
  }

  /** Lets the socket go without waiting for its `close`, which can take
   *  minutes on a dead connection. */
  function letGo(code?: number): void {
    quiet();
    clearTimeout(joinTimer);
    clearTimeout(retryTimer);
    pings = false;
    const current = socket;
    socket = null;
    current?.close(code);
  }

  function drop(code?: number): void {
    letGo(DEAD_CLOSE_CODE);
    lostAt ??= Date.now();
    const every = Date.now() - lostAt < SOON_MS ? SOON_EVERY_MS : LATER_EVERY_MS;
    const wait = FIRST_DELAYS_MS[attempts] ?? Math.max(0, madeAt + every - Date.now());
    attempts += 1;
    retryTimer = setTimeout(attempt, wait);
    options.lost(code);
  }

  function attempt(): void {
    const rest = madeAt + HIDDEN_EVERY_MS - Date.now();
    if (hidden() && rest > 0) {
      retryTimer = setTimeout(attempt, rest);
    } else {
      connect();
    }
  }

  function ping(): void {
    if (!pings || hidden() || pongTimer !== undefined || socket?.readyState !== OPEN) return;
    socket.send(PING);
    pongTimer = setTimeout(drop, PONG_MS);
  }

  function heard(): void {
    settle();
    if (pings && !hidden()) idleTimer = setTimeout(ping, IDLE_MS);
  }

  function connect(): void {
    const current = socketFactory(url);
    socket = current;
    madeAt = Date.now();
    joinTimer = setTimeout(drop, JOIN_MS);
    current.addEventListener('open', () => {
      if (current === socket) options.open?.(current);
    });
    current.addEventListener('message', (event) => {
      if (current !== socket) return;
      heard();
      const data = String((event as MessageEvent).data);
      if (data !== PONG) options.message(data);
    });
    current.addEventListener('close', (event) => {
      if (current === socket) drop((event as CloseEvent).code);
    });
  }

  function retryNow(): void {
    if (closed) return;
    if (socket !== null) {
      // A first socket that is still connecting is as new as a next one.
      if (lostAt === null || socket.readyState !== CONNECTING) {
        ping();
        return;
      }
    }
    letGo(DEAD_CLOSE_CODE);
    attempts = 0;
    lostAt = Date.now();
    connect();
  }

  function visibility(): void {
    if (hidden()) {
      // A frozen page would find the time of its ping over when it wakes.
      quiet();
    } else {
      retryNow();
    }
  }

  function offline(): void {
    if (socket !== null) drop();
  }

  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pageshow', retryNow);
  window.addEventListener('online', retryNow);
  window.addEventListener('offline', offline);
  connect();

  return {
    send(data) {
      if (socket?.readyState !== OPEN) return false;
      socket.send(data);
      return true;
    },
    joined(answers) {
      clearTimeout(joinTimer);
      attempts = 0;
      lostAt = null;
      pings = answers;
      if (pings && !hidden()) {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(ping, IDLE_MS);
      }
    },
    moved() {
      // A wait that runs is not started again: it counts from the first move.
      if (!pings || moveTimer !== undefined) return;
      moveTimer = setTimeout(() => {
        moveTimer = undefined;
        ping();
      }, MOVE_MS);
    },
    answered,
    retryNow,
    tryNow() {
      if (!pings) lostAt ??= Date.now();
      retryNow();
    },
    close(code) {
      closed = true;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pageshow', retryNow);
      window.removeEventListener('online', retryNow);
      window.removeEventListener('offline', offline);
      letGo(code);
    },
  };
}
