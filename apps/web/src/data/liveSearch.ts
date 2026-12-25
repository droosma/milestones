// The search for a live game against a stranger (docs/server.md, Live
// searches): the WebSocket of the search, and the game of its match, which is
// joined here so that the table opens only once the cards are dealt. A match
// that the other player does not join leaves the search waiting.

import type { BotLevel, ProfileId } from '@milestones/engine';
import { type LiveSearchMessage, parseLiveSearchMessage } from '@milestones/protocol';

import { wsUrl } from './api';
import { rememberFound } from './found';
import { rememberBotGame } from './friendGame';
import { type ServerGameClient, createServerGameClient } from './serverGame';

/** How long a search waits for a stranger before the server gives it the bot. */
export const LIVE_BOT_AFTER_MS = 60_000;
/** How long the bot waits, so that the player can still say no. The server
 *  drops the game of a player who did not join within 15 seconds. */
export const BOT_START_MS = 3000;

/** The wait before each reconnect attempt; the last one repeats. */
const RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 5000];
/** After this many lost sockets in a row, the session may have ended: a refused
 *  socket carries no status to tell. */
const CLOSES_BEFORE_SESSION_CHECK = 3;
/** How long a new socket waits for the first word of the server. */
export const ANSWER_LIMIT_MS = 10_000;
/** A bot game that was left counts as open until the server drops it, so a new
 *  search can be refused for this long. */
const LEFT_GAME_MS = 20_000;
const LEFT_GAME_RETRY_MS = 3000;

const retryDelay = (attempt: number): number =>
  RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length) - 1]!;

export type Refusal = Extract<LiveSearchMessage, { type: 'refused' }>['code'];

export type LiveMatch = {
  gameId: string;
  bot: boolean;
  /** Whom the player plays; null until the game says it. */
  name: string | null;
  /** True once this page takes its seat. */
  joining: boolean;
  /** True once the cards are dealt: the table can open. */
  dealt: boolean;
};

export type LiveSearchState = {
  /** When the search started, on the clock of this device. */
  since: number;
  /** The connection was lost and is not back yet. */
  offline: boolean;
  /** The last opponent did not come. */
  missed: boolean;
  match: LiveMatch | null;
  refused: Refusal | null;
};

export type LiveSearch = {
  state: () => LiveSearchState;
  subscribe: (listener: () => void) => () => void;
  /** True while the search can still be called off. */
  waits: () => boolean;
  /** Starts over, with a new minute. */
  again: () => void;
  stop: () => void;
};

/** Ends the goodbye that still tries to reach the server. */
let endGoodbye: (() => void) | null = null;

/** Tells the server that a search stopped while it could not be reached:
 *  connects once more and closes normally at the first answer. It gives up when
 *  the minute of a search is over. */
function sayGoodbye(url: string, socketFactory: (url: string) => WebSocket): void {
  const until = Date.now() + LIVE_BOT_AFTER_MS;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;

  const end = (): void => {
    clearTimeout(timer);
    const current = socket;
    socket = null;
    current?.close(1000);
    endGoodbye = null;
  };
  const attempt = (): void => {
    const current = socketFactory(url);
    socket = current;
    current.addEventListener('message', () => {
      if (current === socket) end();
    });
    current.addEventListener('close', () => {
      if (current !== socket) return;
      socket = null;
      attempts += 1;
      if (Date.now() < until) timer = setTimeout(attempt, retryDelay(attempts));
    });
  };

  endGoodbye = end;
  attempt();
}

export function createLiveSearch(options: {
  mode: ProfileId;
  race: boolean;
  level: BotLevel | null;
  playerId: string;
  name: string;
  checkSession: () => Promise<boolean>;
  socketFactory?: (url: string) => WebSocket;
}): LiveSearch {
  const { mode, race, level, playerId, name, checkSession } = options;
  const socketFactory = options.socketFactory ?? ((url: string) => new WebSocket(url));
  const query = new URLSearchParams({ mode, ...(race && { race: '1' }), ...(level && { level }) });
  const url = wsUrl(`/api/search/live?${query.toString()}`);
  const listeners = new Set<() => void>();
  /** Matches this page let go: the server can still name one once more. */
  const left = new Set<string>();
  let leftAt = -Infinity;

  const fresh = (): LiveSearchState => ({
    since: Date.now(),
    offline: false,
    missed: false,
    match: null,
    refused: null,
  });
  let state = fresh();
  let socket: WebSocket | null = null;
  let game: ServerGameClient | null = null;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let botTimer: ReturnType<typeof setTimeout> | undefined;
  let answerTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  /** True while the server may still hold a search that it lost touch with. */
  let unheard = false;

  function update(change: Partial<LiveSearchState>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  /** Closes the search socket. A normal close ends the search on the server,
   *  another code keeps it. */
  function hangUp(code = 1000): void {
    clearTimeout(retryTimer);
    clearTimeout(answerTimer);
    const current = socket;
    socket = null;
    current?.close(code);
  }

  function letGo(): void {
    clearTimeout(botTimer);
    game?.close();
    game = null;
  }

  function join(gameId: string): void {
    const client = createServerGameClient(gameId, playerId, name, checkSession, socketFactory);
    game = client;
    const follow = (): void => {
      const { match } = state;
      if (game !== client || match === null || match.dealt) return;
      const dealt = client.dealt();
      const opponent = match.name ?? client.waitingFor();
      if (dealt) hangUp();
      if (!match.bot && opponent !== null) rememberFound(gameId, opponent);
      if (dealt || opponent !== match.name) {
        update({ offline: false, match: { ...match, name: opponent, dealt } });
      }
    };
    client.subscribe(follow);
  }

  function matched(message: Extract<LiveSearchMessage, { type: 'matched' }>): void {
    const { gameId, bot } = message;
    if (left.has(gameId)) {
      // Asked again before the server heard that the search stopped.
      hangUp();
      retryTimer = setTimeout(connect, RETRY_DELAYS_MS[0]);
      return;
    }
    if (state.match?.gameId === gameId) {
      update({ offline: false });
      return;
    }
    letGo();
    const match = { gameId, bot, name: bot ? 'Milo' : null, joining: !bot, dealt: false };
    update({ offline: false, missed: false, match });
    if (!bot) {
      join(gameId);
      return;
    }
    botTimer = setTimeout(() => {
      // Now, not when the table opens: the page may be closed before that.
      rememberBotGame(gameId);
      update({ match: { ...match, joining: true } });
      join(gameId);
    }, BOT_START_MS);
  }

  function receive(message: LiveSearchMessage): void {
    retries = 0;
    unheard = false;
    switch (message.type) {
      case 'searching': {
        // After a match: the other player did not join it.
        const missed = state.missed || state.match !== null;
        letGo();
        update({ since: Date.now() - message.waitedMs, offline: false, missed, match: null });
        break;
      }
      case 'matched':
        matched(message);
        break;
      case 'refused':
        hangUp();
        letGo();
        if (message.code === 'too-many-games' && Date.now() - leftAt < LEFT_GAME_MS) {
          retryTimer = setTimeout(connect, LEFT_GAME_RETRY_MS);
          break;
        }
        update({ offline: false, match: null, refused: message.code });
        break;
    }
  }

  function lost(): void {
    clearTimeout(answerTimer);
    socket = null;
    retries += 1;
    if (retries === CLOSES_BEFORE_SESSION_CHECK) void checkSession();
    unheard = true;
    retryTimer = setTimeout(connect, retryDelay(retries));
    update({ offline: true });
  }

  function connect(): void {
    const current = socketFactory(url);
    socket = current;
    current.addEventListener('message', (event) => {
      const message = parseLiveSearchMessage(String((event as MessageEvent).data));
      if (current !== socket || !message.ok) return;
      clearTimeout(answerTimer);
      receive(message.value);
    });
    current.addEventListener('close', () => {
      // Every close that this side did not ask for and no message explained.
      if (current === socket) lost();
    });
    // A dead network can leave a socket connecting for minutes.
    answerTimer = setTimeout(() => {
      hangUp(4001);
      lost();
    }, ANSWER_LIMIT_MS);
  }

  /** A browser that knows it is offline may keep a dead socket for long. */
  function offline(): void {
    if (socket === null) return;
    hangUp(4001);
    lost();
  }

  function waits(): boolean {
    return !stopped && state.refused === null && state.match?.dealt !== true;
  }

  // A new search takes the place of the old one on the server by itself.
  endGoodbye?.();
  window.addEventListener('offline', offline);
  connect();

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    waits,
    again() {
      if (state.match !== null) {
        left.add(state.match.gameId);
        leftAt = Date.now();
      }
      hangUp();
      letGo();
      retries = 0;
      update(fresh());
      connect();
    },
    stop() {
      const untold = unheard && waits();
      stopped = true;
      window.removeEventListener('offline', offline);
      hangUp();
      letGo();
      if (untold) sayGoodbye(url, socketFactory);
    },
  };
}
