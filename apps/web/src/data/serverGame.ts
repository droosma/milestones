// The server-backed `GameClient` of the milestone modes: their table over the
// connection of `gameConnection.ts`. The server is authoritative (DESIGN.md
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
  type GameId,
  gameOf,
} from '@milestones/engine';
import { closedHandStore } from './closedHand';
import { type DozenClient, dozenTable } from './dozenGame';
import { formatTurnTime } from './format';
import { type PileClient, pileTable } from './pileGame';
import { type StepupClient, stepupTable } from './stepupGame';
import {
  type AnyEventsMessage,
  type AnyStateMessage,
  type ConnectedGame,
  type EventsMessage,
  type GameConnection,
  type GameOverMessage,
  OPPONENT_COLOR,
  type StateMessage,
  YOUR_COLOR,
  createGameConnection,
  relativeSeat,
} from './gameConnection';
import { describeGroupMoves, describeMoves } from './relaxed';
import {
  type GameClient,
  type GameResult,
  type HandSummary,
  type KpiTile,
  type LastDraw,
  type Step,
  type TableView,
  checkLayDown,
  handBeforeLayDown,
  initials,
  milestoneProgress,
} from './game';

type GameEvent = EventsMessage['events'][number];

/** What this table keeps of a game over a reload. */
type Progress = {
  /** By seat, the last hand in which the player took a lay down back. */
  tookBack?: Partial<Record<PlayerIndex, number>>;
};

/** The tiles of the result, from the numbers of your seat. */
function kpisOf(summary: GameOverMessage['summary'], relaxed: boolean): KpiTile[] {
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

/** The last draw of the current hand among the moves since you were here. */
function lastDrawOf(moves: GameEvent[], view: StateMessage['view']): LastDraw | null {
  const hand = moves.slice(moves.findLastIndex((event) => event.type === 'handStarted') + 1);
  const drew = hand.findLast((event) => event.type === 'drew');
  return drew === undefined ? null : { seat: relativeSeat(view, drew.player), source: drew.source };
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

/** A `GameClient` over the server, with what only a real game has. */
export type ServerGameClient = GameClient &
  ConnectedGame & {
    /** True once the server sent the first state of the game. */
    dealt(): boolean;
    pileUp(): PileClient | null;
    dozen(): DozenClient | null;
    stepup(): StepupClient | null;
    newGame(): boolean;
    shown(): GameClient | PileClient | DozenClient | StepupClient;
  };

/** Joins the game `gameId` and follows it on the table of its mode, which the
 *  view of its first state names. `name` is what the screens show until the
 *  server sends the seats; the rest is as in `createGameConnection`. */
export function createServerGameClient(
  gameId: string,
  playerId: string,
  name: string,
  checkSession: () => Promise<boolean>,
  socketFactory?: (url: string) => WebSocket,
): ServerGameClient {
  let game: GameId = 'milestones';
  const { connection, table } = createGameConnection(
    gameId,
    playerId,
    checkSession,
    (link) => {
      const milestones = milestoneTable(link, gameId, playerId, name);
      const pile = pileTable(link, gameId, playerId, name);
      const dozen = dozenTable(link, gameId, playerId, name);
      const stepup = stepupTable(link, name);
      const tables: Record<GameId, GameTable> = {
        milestones: milestones as GameTable,
        pileup: pile as GameTable,
        dozen: dozen as GameTable,
        stepup: stepup as GameTable,
      };
      return {
        milestones,
        pile,
        dozen,
        stepup,
        state(message: AnyStateMessage, previous: AnyStateMessage | null, joined: boolean) {
          game = gameOf(message.view.profileId).id;
          tables[game].state(message, previous, joined);
        },
        events: (message: AnyEventsMessage) => tables[game].events(message),
        gameOver: (message: GameOverMessage) => tables[game].gameOver(message),
        expired: milestones.expired,
        changed: () => tables[game].changed(),
      };
    },
    socketFactory,
  );
  const pileClients: Record<GameId, PileClient | null> = {
    milestones: null,
    pileup: table.pile.client,
    dozen: null,
    stepup: null,
  };
  const dozenClients: Record<GameId, DozenClient | null> = {
    milestones: null,
    pileup: null,
    dozen: table.dozen.client,
    stepup: null,
  };
  const stepupClients: Record<GameId, StepupClient | null> = {
    milestones: null,
    pileup: null,
    dozen: null,
    stepup: table.stepup.client,
  };
  const client: ServerGameClient = {
    ...connection,
    ...table.milestones.client,
    pileUp: () => pileClients[game],
    dozen: () => dozenClients[game],
    stepup: () => stepupClients[game],
    newGame: () => connection.unknownGame(),
    shown: () => pileClients[game] ?? dozenClients[game] ?? stepupClients[game] ?? client,
  };
  return client;
}

type GameTable = {
  state(message: AnyStateMessage, previous: AnyStateMessage | null, joined: boolean): void;
  events(message: AnyEventsMessage): void;
  gameOver(message: GameOverMessage): void;
  changed(): void;
};

/** The table of the milestone modes over the connection `link`. */
function milestoneTable(link: GameConnection, gameId: string, playerId: string, name: string) {
  const progress = () => link.kept<Progress>();
  let recap: string | null = null; // from the state of a join, until the next move
  let events: GameEvent[] = []; // of the last change
  // From the live events, or from the state of a join, after a reload or a
  // reconnect. Which hand the player closed is stored, so it stays closed.
  let endedHand: EndedHand | null = null;
  const closedHands = closedHandStore(playerId, gameId);
  let closedHand = closedHands.read();
  let drawnCardId: CardId | null = null;
  let block: TableView['block'];
  let blockedBy: PlayerIndex | null = null; // the seat that blocked you, in a group
  let lastDraw: TableView['lastDraw'] = null;
  let secondsLeft = 0;
  let result: GameResult | null = null;
  let view = render();

  function latestState(): StateMessage | null {
    return link.latest() as StateMessage | null;
  }

  function render(): TableView {
    const latest = latestState();
    const errorText = link.error();
    const shared = { joins: link.joins(), connection: link.connection() };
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
        moveError: null,
        lastDraw: null,
        handSummary: null,
      };
    }

    const { view: game } = latest;
    const seats = link.seats();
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
    const skipped =
      blockedBy === null && events.some((e) => e.type === 'turnSkipped' && e.player === me);
    return {
      ...shared,
      mode: game.profileId,
      handNumber: game.handNumber,
      step,
      secondsLeft,
      secondsTotal: getProfile(game.profileId).turnSeconds,
      deadline: link.deadline(),
      paused: false,
      ...(link.severalDays() && { relaxed: true as const }),
      ...(game.race && { race: true as const }),
      ...(recap !== null && { recap }),
      side: game.side,
      turn: relativeSeat(game, game.current),
      you: {
        name: seats[me]!.name ?? name,
        ...(you.blocked && { blocked: true as const }),
        ...(you.out && { out: true as const }),
        ...(blockedBy !== null && { blockedBy: nameOf(blockedBy) }),
        ...(skipped && { turnSkipped: true as const }),
        points: you.penalty,
        milestone,
        hand,
        melds: you.melds.map(meldOf),
        laidDown: you.laidDown,
        ...(game.takeBack && { takeBack: game.takeBack }),
        ...(progress().tookBack?.[me] === game.handNumber && { tookBack: true as const }),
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
          ...(progress().tookBack?.[seat] === game.handNumber && { tookBack: true as const }),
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
      lastEvent: last === undefined ? null : lineOf(last),
      moveError: errorText,
      lastDraw,
      handSummary: endedHand?.event.handNumber === closedHand ? null : summaryOf(endedHand, game),
      ...(block !== undefined && { block }),
    };
  }

  function state(message: StateMessage, previous: StateMessage | null, joined: boolean): void {
    const { turnSeconds } = getProfile(message.view.profileId);
    const wholeSeconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));
    if (message.deadline !== null) {
      secondsLeft = wholeSeconds(message.deadline - Date.now());
    } else {
      secondsLeft = turnSeconds;
    }
    // A block of the last hand is over.
    if (previous !== null && message.view.handNumber !== previous.view.handNumber) {
      blockedBy = null;
      lastDraw = null;
    }
    if (joined) {
      const { view: game, seats } = message;
      const nameOf = (seat: PlayerIndex): string => seats[seat]!.name ?? 'Opponent';
      const moves = message.lastMoves ?? [];
      lastDraw = lastDrawOf(moves, game);
      recap =
        game.players.length > 2
          ? describeGroupMoves(moves, game.you, nameOf, game.discardTop)
          : describeMoves(moves, nameOf(duelOpponent(game.you, 2)), game.discardTop);
    }
    if (message.view.current === message.view.you && message.view.step === 'draw') {
      blockedBy = null;
    }
    endedHand = endedHandOf(message.lastHandEnd ?? []) ?? endedHand;
  }

  function changes(message: EventsMessage): void {
    const latest = latestState();
    events = message.events;
    endedHand = endedHandOf(events) ?? endedHand;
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
        link.keep<Progress>({
          tookBack: { ...progress().tookBack, [event.player]: latest.view.handNumber },
        });
      }
      if (event.type === 'drew') {
        lastDraw = { seat: relativeSeat(latest.view, event.player), source: event.source };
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
  }

  function gameOver(message: GameOverMessage): void {
    closedHands.remove(); // also on a join of a game that ended meanwhile
    const latest = latestState();
    if (latest === null) {
      return;
    }
    const { view: game } = latest;
    const seats = link.seats();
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
      kpis: kpisOf(message.summary, link.severalDays()),
      replay: !link.sawPlay(),
      ...(link.endedAway() && { resumed: true }),
      fairShuffle: { seed: message.seed, seedHash: link.seedHash() },
    };
  }

  const client = {
    view: () => view,

    draw(source) {
      if (view.step === 'draw') {
        link.send({ type: 'draw', source });
      }
    },

    discard(cardId, target) {
      const latest = latestState();
      if (view.step === 'play' && view.you.hand.some((card) => card.id === cardId)) {
        const seat =
          target === undefined || latest === null
            ? undefined
            : (((latest.view.you + target) % latest.view.players.length) as PlayerIndex);
        link.send({ type: 'discard', cardId, ...(seat !== undefined && { target: seat }) });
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
      const sent = link.send({
        type: 'layDown',
        groups: groups.map((group) => ({ ...group, cardIds: [...group.cardIds] })),
      });
      return sent ? ok(undefined) : err({ group: -1, error: 'wrong-step' });
    },

    takeBack() {
      if (view.step === 'play' && view.you.takeBack !== undefined) {
        link.send({ type: 'takeBack' });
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
      const sent = link.send({
        type: 'changeLayDown',
        groups: groups.map((group) => ({ ...group, cardIds: [...group.cardIds] })),
      });
      return sent ? ok(undefined) : err({ group: -1, error: 'wrong-step' });
    },

    hit(cardId, owner, meldIndex, end, secondCardId) {
      const latest = latestState();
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
      const sent = link.send({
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

    claimTimeout() {
      if (view.step === 'done') {
        link.claimTimeout();
      }
    },

    closeHandSummary() {
      if (endedHand !== null) {
        closedHand = endedHand.event.handNumber;
        closedHands.write(closedHand);
      }
      link.notify();
    },

    // The engine's planner stands where the fake's scripted arrangement does.
    arrangement() {
      const milestone = getProfile(view.mode).milestones[view.you.milestone - 1];
      if (latestState() === null || milestone === undefined) {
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

    dealt: () => link.latest() !== null,
  } satisfies Partial<ServerGameClient>;

  return {
    client,
    state,
    events: changes,
    gameOver,
    expired: closedHands.remove,
    changed() {
      view = render();
    },
  };
}
