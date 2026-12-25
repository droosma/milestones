// The server-backed `GameClient`: one game of a GameRoom over WebSocket, in the
// messages of `@milestones/protocol`. The server is authoritative (DESIGN.md
// section 4): the client sends intents and draws what the server sends back.

import {
  type Card,
  type CardId,
  type Face,
  type LaidMeld,
  type PlayerIndex,
  type PlayerView,
  getProfile,
  hit,
  hitPair,
  ok,
  err,
  duelOpponent,
  faceOf,
  otherSeats,
  planMilestone,
} from '@milestones/engine';
import {
  type ClientMessage,
  type ReactionId,
  type ServerMessage,
  parseServerMessage,
} from '@milestones/protocol';

import { wsUrl } from './api';
import { formatTurnTime } from './format';
import { TOO_MANY_GAMES, isBotGame, rememberBotGame } from './friendGame';
import { describeGroupMoves, describeMoves } from './relaxed';
import {
  type ConnectionState,
  type GameClient,
  type GameResult,
  type HandSummary,
  type KpiTile,
  type Step,
  type TableView,
  checkLayDown,
  handBeforeLayDown,
  initials,
  milestoneProgress,
} from './game';
import type { Reaction } from './reactions';

type StateMessage = Extract<ServerMessage, { type: 'state' }>;
export type RoomMessage = Extract<ServerMessage, { type: 'room' }>;
/** What the one who made a waiting room does there. */
export type RoomIntent = Extract<ClientMessage, { type: 'start' | 'addBot' | 'removeSeat' }>;
type GameEvent = Extract<ServerMessage, { type: 'events' }>['events'][number];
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

/** What the result needs of this browser: the seed hash of the deal, kept in
 *  `sessionStorage` so it survives a reload. The first one received stays: a
 *  later, different one must not replace what the reveal is checked against. */
type Progress = {
  seedHash?: string | null;
  /** By seat, the last hand in which the player took a lay down back. */
  tookBack?: Partial<Record<PlayerIndex, number>>;
};

/** The tiles of the result, from the numbers of your seat. */
function kpisOf(
  summary: Extract<ServerMessage, { type: 'gameOver' }>['summary'],
  relaxed: boolean,
): KpiTile[] {
  const { turnMs, milestones, hits, blocksPlayed } = summary;
  const average =
    turnMs.length === 0 ? null : turnMs.reduce((sum, ms) => sum + ms, 0) / turnMs.length;
  return [
    // A turn of days has no useful time in seconds.
    ...(relaxed ? [] : [{ label: 'Avg turn', value: formatTurnTime(average) }]),
    { label: 'Milestones', value: String(milestones) },
    { label: 'Hits', value: String(hits) },
    { label: 'Blocks played', value: String(blocksPlayed) },
  ];
}

/** A card built from the one face the server shows. `faceOf` answers that face
 *  on either side, so a meld laid before a flip keeps the face it lies with. */
const cardOf = (id: CardId, face: Face): Card => ({ id, front: face, back: null });

function meldOf(meld: PlayerView['players'][number]['melds'][number]): LaidMeld {
  return { ...meld, cards: meld.cards.map((card) => cardOf(card.id, card.face)) };
}

/** The line the table shows for an event. */
function describeEvent(
  event: GameEvent,
  me: PlayerIndex,
  nameOf: (seat: PlayerIndex) => string,
): string {
  const who = (player: PlayerIndex): string => (player === me ? 'You' : nameOf(player));
  switch (event.type) {
    case 'drew':
      return `${who(event.player)} drew from the ${event.source === 'pile' ? 'pile' : 'discard'}`;
    case 'reshuffled':
      return 'The discard pile was reshuffled';
    case 'laidDown':
      return `${who(event.player)} laid down`;
    case 'tookBack':
      return `${who(event.player)} changed the cards on the table`;
    case 'hit':
      return `${who(event.player)} hit a meld`;
    case 'discarded':
      return `${who(event.player)} discarded`;
    case 'flipped':
      return `${who(event.player)} flipped it`;
    case 'blocked':
      return `${who(event.player)} played a block`;
    case 'turnSkipped':
      return event.player === me
        ? 'Your turn is skipped'
        : `${nameOf(event.player)}'s turn is skipped`;
    case 'wentOut':
      return `${who(event.player)} went out`;
    case 'handEnded':
      return `Hand ${event.handNumber} ended`;
    case 'handStarted':
      return `Hand ${event.handNumber} started`;
    case 'left':
      return event.player === me ? 'You left the game' : `${nameOf(event.player)} left the game`;
    case 'timedOut':
      return `${who(event.player)} did not respond`;
    case 'gameEnded':
      return event.winner === me ? 'You win' : `${nameOf(event.winner)} wins`;
  }
}

/** What the events of the change that ended a hand say about it. The totals and
 *  milestones are those of the state that follows. */
type EndedHand = {
  event: Extract<GameEvent, { type: 'handEnded' }>;
  starter: PlayerIndex;
  byDiscard: boolean;
  /** Whose melds the hit of this change joined. */
  hitOwner: PlayerIndex | undefined;
};

/** A seat of the server counted from yours, as the screens do. */
function relativeSeat(game: PlayerView, seat: PlayerIndex): PlayerIndex {
  const { length } = game.players;
  return ((seat - game.you + length) % length) as PlayerIndex;
}

/** The hand end in `events`, or null. The hand that ends the game starts no
 *  next one, so it has none: the result screen shows it. */
function endedHandOf(events: GameEvent[]): EndedHand | null {
  const event = events.find((candidate) => candidate.type === 'handEnded');
  const next = events.find((candidate) => candidate.type === 'handStarted');
  if (event === undefined || next === undefined) {
    return null;
  }
  return {
    event,
    starter: next.starter,
    hitOwner: events.find((candidate) => candidate.type === 'hit')?.owner,
    byDiscard: events.some(
      (candidate) => candidate.type === 'discarded' && candidate.player === event.wentOut,
    ),
  };
}

/** The summary of `ended`, once the state of the next hand is here. */
function summaryOf(ended: EndedHand | null, game: PlayerView): HandSummary | null {
  if (ended === null || game.handNumber !== ended.event.handNumber + 1) {
    return null;
  }
  const { event, starter, byDiscard, hitOwner } = ended;
  const who = (seat: PlayerIndex): PlayerIndex => relativeSeat(game, seat);
  const score = (seat: PlayerIndex): HandSummary['you'] => ({
    points: event.penalties[seat]!,
    total: game.players[seat]!.penalty,
    milestone: game.players[seat]!.milestone + 1,
    advanced: event.advanced[seat]!,
    ...(event.parts && { parts: event.parts[seat]! }),
  });
  return {
    handNumber: event.handNumber,
    wentOut: event.wentOut === null ? null : who(event.wentOut),
    byDiscard,
    ...(hitOwner !== undefined && { meldOwner: who(hitOwner) }),
    you: score(game.you),
    opponents: otherSeats(game.you, game.players.length).map(score),
    starter: who(starter),
    suddenDeath: game.suddenDeath,
    ...(event.reason === 'both-laid-down' && { bothLaidDown: true as const }),
  };
}

/** Which hand of a game the player closed the sheet of. It is in `localStorage`,
 *  so it also holds in a new tab, and goes when the game ends. Blocked storage
 *  keeps it in memory only. */
function closedHandStore(playerId: string, gameId: string) {
  const key = `milestones.closedHand.${playerId}.${gameId}`;
  return {
    read(): number {
      try {
        return Number(localStorage.getItem(key));
      } catch {
        return 0;
      }
    },
    write(handNumber: number): void {
      try {
        localStorage.setItem(key, String(handNumber));
      } catch {
        // Kept in memory only.
      }
    },
    remove(): void {
      try {
        localStorage.removeItem(key);
      } catch {
        // Blocked storage holds nothing to remove.
      }
    },
  };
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

/** A `GameClient` over the server, with what only a real game has. */
export type ServerGameClient = GameClient & {
  /** True once the server sent the first state of the game. */
  dealt(): boolean;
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
  /** Sends a quick reaction; while disconnected it is lost. */
  react(reaction: ReactionId): void;
  /** Tells of every reaction of either player that arrives. */
  onReaction(listener: (reaction: Reaction) => void): () => void;
  close(): void;
};

/** Joins the game `gameId` and follows it. The sign-in cookie names the player,
 *  so a reload or a reconnect takes the same seat; `name` is what the screens
 *  show until the server sends the seats. `checkSession` asks whether the
 *  session still stands during an outage that reconnecting does not end, and
 *  resolves false when the server gave no answer. `socketFactory` lets a test pass a fake socket. */
export function createServerGameClient(
  gameId: string,
  playerId: string,
  name: string,
  checkSession: () => Promise<boolean>,
  socketFactory: (url: string) => WebSocket = (url) => new WebSocket(url),
): ServerGameClient {
  const progressKey = `milestones.progress.${gameId}`;
  const progress = JSON.parse(readStored(progressKey) ?? '{}') as Progress;
  const listeners = new Set<() => void>();
  const reactionListeners = new Set<(reaction: Reaction) => void>();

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
  let recap: string | null = null; // from the state of a join, until the next move
  let events: GameEvent[] = []; // of the last change
  // From the live events, or from the state of a join, after a reload or a
  // reconnect. Which hand the player closed is stored, so it stays closed.
  let endedHand: EndedHand | null = null;
  const closedHands = closedHandStore(playerId, gameId);
  let closedHand = closedHands.read();
  let errorText: string | null = null;
  let refusal: ErrorCode | null = null;
  let drawnCardId: CardId | null = null;
  let block: TableView['block'];
  let blockedBy: PlayerIndex | null = null; // the seat that blocked you, in a group
  let sawPlay = false; // some state showed the game in play
  let awaitingState = true; // the current socket has sent no state yet
  let joins = 0;
  let endedAway = false; // the game was over in the state of a join
  let secondsLeft = 0;
  let result: GameResult | null = null;
  let connection: ConnectionState['you'] = 'connected';
  let view = render();

  function notify(): void {
    view = render();
    for (const listener of listeners) {
      listener();
    }
  }

  function render(): TableView {
    const shared = {
      joins,
      connection: {
        you: connection,
        opponents: ['connected'] as ConnectionState['opponents'],
      },
    };
    if (latest === null) {
      // Before the deal there is no game to draw: an empty table.
      return {
        ...shared,
        mode: 'standard',
        handNumber: 1,
        turn: 1,
        step: 'done',
        secondsLeft: 0,
        secondsTotal: getProfile('standard').turnSeconds,
        deadline: null,
        paused: false,
        side: 'color',
        you: {
          name,
          points: 0,
          milestone: 1,
          hand: [],
          melds: [],
          laidDown: false,
          progress: milestoneProgress('standard', 1, [], 'color'),
        },
        opponents: [
          {
            name: 'Opponent',
            avatarColor: OPPONENT_COLOR,
            rating: null,
            points: 0,
            milestone: 1,
            handCount: 0,
            melds: [],
            laidDown: false,
            otherSide: [],
          },
        ],
        drawCount: 0,
        drawTopOtherSide: null,
        discardTop: null,
        discardCount: 0,
        drawnCardId: null,
        lastEvent: errorText,
        handSummary: null,
      };
    }

    const { view: game, seats } = latest;
    const me = game.you;
    const them = otherSeats(me, game.players.length);
    const you = game.players[me]!;
    const nameOf = (seat: PlayerIndex): string => seats[seat]!.name ?? 'Opponent';
    const hand = game.hand.map((card) => cardOf(card.id, card.face));
    // The engine counts completed milestones; the screens number from 1.
    const milestone = you.milestone + 1;
    const step: Step =
      game.status === 'playing' && game.current === me && game.step !== 'hand-over'
        ? game.step
        : 'done';
    let last = events[events.length - 1];
    const group = game.players.length > 2;
    // Who blocked whom says more than whose turn was skipped by it.
    if (group && last?.type === 'turnSkipped') {
      last = events.find((event) => event.type === 'blocked') ?? last;
    }
    // A change is a take back and a lay down: it reads as one.
    if (last?.type === 'laidDown') {
      last = events.find((event) => event.type === 'tookBack') ?? last;
    }
    const lineOf = (event: GameEvent): string => {
      const by = events.find((other) => other.type === 'discarded')?.player;
      if (group && event.type === 'blocked' && by !== undefined) {
        const who = (seat: PlayerIndex): string => (seat === me ? 'you' : nameOf(seat));
        const line = `${who(by)} blocked ${who(event.player)}`;
        return line.charAt(0).toUpperCase() + line.slice(1);
      }
      return describeEvent(event, me, nameOf);
    };
    // In a relaxed game nobody has to be there.
    // The result has no such wait: it only offers what needs the other player.
    const connections = them.map((seat) => {
      if (game.players[seat]!.out || seats[seat]!.connected || relaxed || (!away && !result)) {
        return 'connected';
      }
      return result?.endReason === 'abandon' ? 'gone' : 'reconnecting';
    });

    return {
      ...shared,
      connection: { you: connection, opponents: connections },
      mode: game.profileId,
      handNumber: game.handNumber,
      step,
      secondsLeft,
      secondsTotal: getProfile(game.profileId).turnSeconds,
      deadline: latest.deadline,
      paused: false,
      ...(relaxed && { relaxed: true as const }),
      ...(game.race && { race: true as const }),
      ...(recap !== null && { recap }),
      side: game.side,
      turn: relativeSeat(game, game.current),
      you: {
        name: seats[me]!.name ?? name,
        ...(you.blocked && { blocked: true as const }),
        ...(you.out && { out: true as const }),
        ...(blockedBy !== null && { blockedBy: nameOf(blockedBy) }),
        points: you.penalty,
        milestone,
        hand,
        melds: you.melds.map(meldOf),
        laidDown: you.laidDown,
        ...(game.takeBack && { takeBack: game.takeBack }),
        ...(progress.tookBack?.[me] === game.handNumber && { tookBack: true as const }),
        progress: milestoneProgress(game.profileId, milestone, hand, game.side),
      },
      opponents: them.map((seat) => {
        const opponent = game.players[seat]!;
        const { bot: isBot, level } = seats[seat]!;
        return {
          name: nameOf(seat),
          avatarColor: OPPONENT_COLOR,
          ...(isBot && { bot: true as const }),
          ...(level && { level }),
          rating: null, // ratings come with matchmaking
          points: opponent.penalty,
          milestone: opponent.milestone + 1,
          handCount: opponent.handCount,
          melds: opponent.melds.map(meldOf),
          laidDown: opponent.laidDown,
          ...(progress.tookBack?.[seat] === game.handNumber && { tookBack: true as const }),
          ...(opponent.blocked && { blocked: true as const }),
          ...(opponent.out && { out: true as const }),
          serverSeat: seat,
          // These faces have no ids: negative ones keep them apart from cards.
          // The view of a duel holds that one hand, a group one for each player.
          otherSide: (game.opponentOtherSide ?? opponent.otherSide ?? []).map((face, index) =>
            cardOf(-1 - index, face),
          ),
        };
      }),
      drawCount: game.drawCount,
      drawTopOtherSide: game.drawTopOtherSide,
      discardTop:
        game.discardTop === null ? null : cardOf(game.discardTop.id, game.discardTop.face),
      discardCount: game.discardCount,
      drawnCardId:
        step === 'play' && hand.some((card) => card.id === drawnCardId) ? drawnCardId : null,
      // The table has no other line for text, so an error takes this one.
      lastEvent: errorText ?? (last === undefined ? null : lineOf(last)),
      handSummary: endedHand?.event.handNumber === closedHand ? null : summaryOf(endedHand, game),
      ...(block !== undefined && { block }),
    };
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
    connection = 'reconnecting'; // the seam has no other state for "not connected"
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
        connection = 'connected';
        errorText = null;
        break;
      case 'state': {
        const { turnSeconds } = getProfile(message.view.profileId);
        const wholeSeconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));
        if (message.deadline !== null) {
          secondsLeft = wholeSeconds(message.deadline - Date.now());
        } else {
          secondsLeft = turnSeconds;
        }
        // A block of the last hand is over.
        if (latest !== null && message.view.handNumber !== latest.view.handNumber) {
          blockedBy = null;
        }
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
        if (awaitingState) {
          awaitingState = false;
          joins += 1;
          endedAway = message.view.status !== 'playing';
          const { view: game, seats } = message;
          const nameOf = (seat: PlayerIndex): string => seats[seat]!.name ?? 'Opponent';
          const moves = message.lastMoves ?? [];
          recap =
            game.players.length > 2
              ? describeGroupMoves(moves, game.you, nameOf, game.discardTop)
              : describeMoves(moves, nameOf(duelOpponent(game.you, 2)), game.discardTop);
        }
        if (message.view.current === message.view.you && message.view.step === 'draw') {
          blockedBy = null;
        }
        sawPlay ||= message.view.status === 'playing';
        errorText = null;
        progress.seedHash ??= message.seedHash;
        writeStored(progressKey, JSON.stringify(progress));
        endedHand = endedHandOf(message.lastHandEnd ?? []) ?? endedHand;
        break;
      }
      case 'events':
        events = message.events;
        endedHand = endedHandOf(events) ?? endedHand;
        errorText = null;
        // A move of the opponent, or the end of your turn, makes the line old.
        if (
          events.some(
            (event) =>
              event.type === 'discarded' ||
              // Going out on the melds ends a turn without a discard.
              event.type === 'handEnded' ||
              ('player' in event && event.player !== latest?.view.you),
          )
        ) {
          recap = null;
        }
        for (const event of events) {
          // The server sends the events before the state they lead to.
          if (latest === null) {
            break;
          }
          const me = latest.view.you;
          if (event.type === 'tookBack') {
            progress.tookBack = {
              ...progress.tookBack,
              [event.player]: latest.view.handNumber,
            };
            writeStored(progressKey, JSON.stringify(progress));
          }
          if (event.type === 'drew' && event.player === me) {
            drawnCardId = event.cardId ?? null;
          }
          if (event.type === 'blocked') {
            block = { at: relativeSeat(latest.view, event.player), count: (block?.count ?? 0) + 1 };
            // The state still is the one before: its player on turn blocked.
            if (event.player === me && latest.view.players.length > 2) {
              blockedBy = latest.view.current;
            }
          }
        }
        break;
      case 'error':
        errorText = message.code === 'too-many-games' ? TOO_MANY_GAMES : message.message;
        if (message.code === 'expired') {
          closedHands.remove();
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
        closedHands.remove(); // also on a join of a game that ended meanwhile
        if (latest === null) {
          return; // the server sends the final state first
        }
        const { view: game, seats } = latest;
        const row = (seat: PlayerIndex, color: string): GameResult['players'][number] => {
          const playerName = seats[seat]!.name ?? (seat === game.you ? name : 'Opponent');
          return {
            name: playerName,
            initials: initials(playerName),
            avatarColor: color,
            milestonesDone: game.players[seat]!.milestone,
            points: game.players[seat]!.penalty,
            ...(message.places && { place: message.places[seat]! }),
            // Not the view: its `out` is also who was not in the deciding hand.
            ...(message.left?.includes(seat) && { out: true as const }),
          };
        };
        const them = otherSeats(game.you, game.players.length);
        result = {
          winner: relativeSeat(game, message.winner),
          endReason: message.endReason,
          rematchAsked: {
            you: message.rematchVotes[game.you]!,
            opponents: them.map((seat) => message.rematchVotes[seat]!),
          },
          rematchGameId: message.rematchGameId,
          ...(message.rematchRefused && {
            rematchRefused: {
              reason: message.rematchRefused.reason,
              player: relativeSeat(game, message.rematchRefused.seat),
            },
          }),
          hands: message.handPenalties.map((hand) => ({
            you: hand[game.you]!,
            opponents: them.map((seat) => hand[seat]!),
          })),
          minutes: Math.round((message.endedAt - message.startedAt) / 60_000),
          players: [row(game.you, YOUR_COLOR), ...them.map((seat) => row(seat, OPPONENT_COLOR))],
          rating: null, // ratings come with matchmaking
          kpis: kpisOf(message.summary, relaxed),
          replay: !sawPlay,
          ...(endedAway && { resumed: true }),
          fairShuffle: { seed: message.seed, seedHash: progress.seedHash ?? null },
        };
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
      connection = 'reconnecting';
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

  document.addEventListener('visibilitychange', sayVisibility);
  connect();

  return {
    view: () => view,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    draw(source) {
      if (view.step === 'draw') {
        send({ type: 'draw', source });
      }
    },

    discard(cardId, target) {
      if (view.step === 'play' && view.you.hand.some((card) => card.id === cardId)) {
        const seat =
          target === undefined || latest === null
            ? undefined
            : (((latest.view.you + target) % latest.view.players.length) as PlayerIndex);
        send({ type: 'discard', cardId, ...(seat !== undefined && { target: seat }) });
      }
    },

    layDown(groups) {
      const checked = checkLayDown(
        {
          mode: view.mode,
          step: view.step,
          laidDown: view.you.laidDown,
          milestone: view.you.milestone,
          hand: view.you.hand,
          side: view.side,
        },
        groups,
      );
      if (!checked.ok) {
        return checked;
      }
      const sent = send({
        type: 'layDown',
        groups: groups.map((group) => ({ ...group, cardIds: [...group.cardIds] })),
      });
      return sent ? ok(undefined) : err({ group: -1, error: 'wrong-step' });
    },

    takeBack() {
      if (view.step === 'play' && view.you.takeBack !== undefined) {
        send({ type: 'takeBack' });
      }
    },

    changeLayDown(groups) {
      if (view.you.takeBack === undefined) {
        return err({ group: -1, error: 'wrong-step' });
      }
      const checked = checkLayDown(
        {
          mode: view.mode,
          step: view.step,
          laidDown: false,
          milestone: view.you.milestone,
          hand: handBeforeLayDown(view),
          side: view.side,
        },
        groups,
      );
      if (!checked.ok) {
        return checked;
      }
      const sent = send({
        type: 'changeLayDown',
        groups: groups.map((group) => ({ ...group, cardIds: [...group.cardIds] })),
      });
      return sent ? ok(undefined) : err({ group: -1, error: 'wrong-step' });
    },

    hit(cardId, owner, meldIndex, end, secondCardId) {
      if (latest === null || view.step !== 'play') {
        return err('wrong-step');
      }
      if (!view.you.laidDown) {
        return err('must-lay-down-first');
      }
      const card = view.you.hand.find((candidate) => candidate.id === cardId);
      // `owner` is relative to you here, and a seat on the wire.
      const meld = (owner === 0 ? view.you : view.opponents[owner - 1])?.melds[meldIndex];
      const second = view.you.hand.find((candidate) => candidate.id === secondCardId);
      if (
        card === undefined ||
        meld === undefined ||
        (secondCardId !== undefined && second === undefined)
      ) {
        return err('unknown-card');
      }
      const fits =
        second === undefined
          ? hit(meld, card, view.side, end)
          : hitPair(meld, [card, second], view.side);
      if (!fits.ok) {
        return err(fits.error);
      }
      const me = latest.view.you;
      const sent = send({
        type: 'hit',
        cardId,
        ...(secondCardId === undefined ? {} : { secondCardId }),
        // The opponents count in the order of play from your seat.
        owner: ((me + owner) % latest.view.players.length) as PlayerIndex,
        meldIndex,
        ...(end === undefined ? {} : { end }),
      });
      return sent ? ok(undefined) : err('wrong-step');
    },

    resign() {
      if (latest !== null && result === null) {
        send({ type: 'resign' });
      }
    },

    claimTimeout() {
      if (latest !== null && result === null && view.step === 'done') {
        send({ type: 'claimTimeout' });
      }
    },

    closeHandSummary() {
      if (endedHand !== null) {
        closedHand = endedHand.event.handNumber;
        closedHands.write(closedHand);
      }
      notify();
    },

    // The engine's planner stands where the fake's scripted arrangement does.
    arrangement() {
      const milestone = getProfile(view.mode).milestones[view.you.milestone - 1];
      if (latest === null || milestone === undefined) {
        return null;
      }
      const hand = handBeforeLayDown(view).map((card) => ({
        id: card.id,
        face: faceOf(card, view.side),
      }));
      const plan = planMilestone(hand, milestone);
      return plan.groups?.map((group) => [...group.cardIds]) ?? null;
    },

    result: () => result,

    dealt: () => latest !== null,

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

    rematch() {
      if (result !== null) {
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
}
