import {
  type CardId,
  type Color,
  PILE_TURN_SECONDS,
  type PileCard,
  type PileFace,
  type PileHeld,
  type PileView,
  type PlayerIndex,
  otherSeats,
} from '@milestones/engine';

import { closedHandStore } from './closedHand';
import { formatTurnTime } from './format';
import { type GameResult, type KpiTile, initials } from './game';
import {
  type AnyEventsMessage,
  type AnyStateMessage,
  type GameConnection,
  type GameOverMessage,
  OPPONENT_COLOR,
  YOUR_COLOR,
  relativeSeat,
} from './gameConnection';
import type { SharedClient, SharedView } from './tableContext';

export type PilePlayerView = {
  name: string;
  avatarColor: string;
  bot?: true;
  serverSeat?: number;
  handCount: number;
  points: number;
  out?: true;
};

/** A hand that ended. Seats count from yours, and so does `held`. */
export type PileHandSummary = {
  handNumber: number;
  wentOut: number | null;
  scored: number;
  starter: number;
  held?: PileHeld[];
};

export type PileTableView = Omit<SharedView, 'mode' | 'you' | 'opponents'> & {
  mode: 'pileup';
  handNumber: number;
  you: { name: string; points: number; out?: true };
  opponents: PilePlayerView[];
  hand: PileCard[];
  playable: CardId[];
  drawn: boolean;
  discardTop: PileCard;
  color: Color | null;
  direction: 1 | -1;
  penalty: { count: number; kind: 'plusTwo' | 'wildFour' } | null;
  exposed: number | null;
  drawCount: number;
  passOn: boolean;
  winner: number | null;
  lastEvent: string | null;
  race?: true;
  handSummary: PileHandSummary | null;
  /** How often this client took the state anew after joining. */
  joins: number;
  /** In an Anytime game: what the others did since your last turn. */
  recap?: string;
};

export type PileClient = Omit<SharedClient, 'view'> & {
  view(): PileTableView;
  play(cardId: CardId, options?: { color?: Color | undefined; call?: boolean }): void;
  draw(): void;
  keep(): void;
  take(): void;
  call(): void;
  catch(): void;
  closeHandSummary(): void;
  result(): GameResult | null;
  rematch(): void;
};

export function pileCardLabel(face: PileFace): string {
  switch (face.kind) {
    case 'number':
      return `${face.color} ${face.value}`;
    case 'block':
    case 'turn':
      return `${face.color} ${face.kind}`;
    case 'plusTwo':
      return `${face.color} +2`;
    case 'wild':
      return 'wild';
    case 'wildFour':
      return 'wild +4';
  }
}

type PileEvent = AnyEventsMessage['events'][number];
type Find<T extends PileEvent['type']> = Extract<PileEvent, { type: T }>;

export function describeMove(
  events: readonly PileEvent[],
  game: Pick<PileView, 'you' | 'current' | 'penalty'>,
  nameOf: (seat: PlayerIndex) => string,
): string | null {
  const find = <T extends PileEvent['type']>(type: T): Find<T> | undefined =>
    events.find((event): event is Find<T> => event.type === type);
  const who = (seat: PlayerIndex): string => (seat === game.you ? 'You' : nameOf(seat));
  const whom = (seat: PlayerIndex): string => (seat === game.you ? 'you' : nameOf(seat));
  const does = (seat: PlayerIndex, verb: string): string =>
    seat === game.you ? `you ${verb}` : `${nameOf(seat)} ${verb}s`;

  const ended = find('handEnded');
  if (ended !== undefined) {
    if (ended.wentOut === null) return `Hand ${ended.handNumber} ended without a winner`;
    const scored = ended.scored ? ` and scored ${ended.scored}` : '';
    return `${who(ended.wentOut)} won hand ${ended.handNumber}${scored}`;
  }
  const left = find('left');
  if (left !== undefined) return `${who(left.player)} left the game`;

  const drew = find('drewCards');
  const caught = find('caught');
  if (caught !== undefined) {
    return `${who(caught.by)} caught ${whom(caught.player)}, who drew ${drew?.count ?? 0} cards`;
  }
  const played = find('played');
  if (played !== undefined) {
    const { face, player, color } = played;
    const parts: string[] = [];
    if (face.kind === 'plusTwo' || face.kind === 'wildFour') {
      const value = face.kind === 'plusTwo' ? 2 : 4;
      const taken = drew?.reason === 'penalty' ? drew : undefined;
      const count = taken?.count ?? game.penalty?.count ?? value;
      const verb = count > value ? `passed on ${value}` : `played +${value}`;
      const then = taken
        ? `${whom(taken.player)} took ${count}`
        : `${does(game.current, 'face')} +${count}`;
      parts.push(`${who(player)} ${verb}: ${then}`);
    } else {
      const chosen = face.color === null ? ` and chose ${color}` : '';
      parts.push(`${who(player)} played ${pileCardLabel(face)}${chosen}`);
    }
    const skipped = find('turnSkipped');
    if (skipped !== undefined) parts.push(`${does(skipped.player, 'lose')} a turn`);
    if (find('directionTurned') !== undefined) parts.push('the direction turned');
    if (find('called') !== undefined) parts.push('last card!');
    return parts.join('; ');
  }
  if (drew !== undefined) {
    if (drew.reason === 'turn') {
      return `${who(drew.player)} drew ${drew.count === 0 ? 'nothing' : 'a card'}`;
    }
    return `${who(drew.player)} took ${drew.count} cards`;
  }
  const kept = find('kept');
  if (kept !== undefined) return `${who(kept.player)} kept the card`;
  const called = find('called');
  if (called !== undefined) return `${who(called.player)} called the last card`;
  return null;
}

/** One line for each other player who moved, in the order in which they did. */
export function describePileMoves(
  events: readonly PileEvent[],
  me: PlayerIndex,
  nameOf: (seat: PlayerIndex) => string,
): string | null {
  const moves = new Map<PlayerIndex, string[]>();
  for (const event of events) {
    if (!('player' in event) || event.player === me) continue;
    let phrase: string;
    if (event.type === 'played') phrase = `played ${pileCardLabel(event.face)}`;
    else if (event.type === 'drewCards') {
      if (event.count === 0) continue;
      phrase = event.reason === 'turn' ? 'drew a card' : `took ${event.count} cards`;
    } else if (event.type === 'left') phrase = 'left the game';
    else continue;
    moves.set(event.player, [...(moves.get(event.player) ?? []), phrase]);
  }
  const lines = [...moves].map(([seat, phrases]) => {
    const last = phrases.pop()!;
    const all = phrases.length === 0 ? last : `${phrases.join(', ')} and ${last}`;
    return `${nameOf(seat)} ${all}.`;
  });
  return lines.length === 0 ? null : lines.join('\n');
}

type EndedHand = { event: Find<'handEnded'>; starter: PlayerIndex };

/** The hand end in `events`. The hand that ends the game starts no next one:
 *  the result shows it. */
function endedHandOf(events: readonly PileEvent[]): EndedHand | null {
  const event = events.find((each): each is Find<'handEnded'> => each.type === 'handEnded');
  const next = events.find((each): each is Find<'handStarted'> => each.type === 'handStarted');
  return event === undefined || next === undefined ? null : { event, starter: next.starter };
}

function summaryOf(ended: EndedHand | null, game: PileView): PileHandSummary | null {
  if (ended === null || game.handNumber !== ended.event.handNumber + 1) return null;
  const { event, starter } = ended;
  const { held } = event;
  return {
    handNumber: event.handNumber,
    wentOut: event.wentOut === null ? null : relativeSeat(game, event.wentOut),
    scored: event.scored ?? 0,
    starter: relativeSeat(game, starter),
    ...(held && {
      held: [game.you, ...otherSeats(game.you, game.players.length)].map((seat) => held[seat]!),
    }),
  };
}

function kpisOf(
  message: GameOverMessage,
  me: PlayerIndex,
  winner: boolean,
  race: boolean,
  relaxed: boolean,
): KpiTile[] {
  const { turnMs } = message.summary;
  const average =
    turnMs.length === 0 ? null : turnMs.reduce((sum, ms) => sum + ms, 0) / turnMs.length;
  const mine = message.handPenalties.map((hand) => hand[me]!);
  const won = race
    ? Number(winner)
    : (message.handWinners ?? []).filter((seat) => seat === me).length;
  return [
    // A turn of days has no useful time in seconds.
    ...(relaxed ? [] : [{ label: 'Avg turn', value: formatTurnTime(average) }]),
    { label: 'Hands won', value: String(won) },
    ...(race
      ? []
      : [
          { label: 'Points', value: String(mine.reduce((sum, points) => sum + points, 0)) },
          { label: 'Best hand', value: String(Math.max(0, ...mine)) },
        ]),
  ];
}

export function pileTable(link: GameConnection, gameId: string, playerId: string, name: string) {
  let events: PileEvent[] = [];
  let line: string | null = null;
  let secondsLeft = PILE_TURN_SECONDS;
  let view: PileTableView | null = null;
  let recap: string | null = null;
  let endedHand: EndedHand | null = null;
  let result: GameResult | null = null;
  const closedHands = closedHandStore(playerId, gameId);
  let closedHand = closedHands.read();

  const nameIn = (seats: AnyStateMessage['seats'], seat: PlayerIndex): string =>
    seats[seat]!.name ?? 'Opponent';

  function render(): void {
    const latest = link.latest();
    if (latest === null) return;
    const game = latest.view as PileView;
    const seats = link.seats();
    const me = game.you;
    const you = game.players[me]!;
    const playing = game.status === 'playing';
    const mine = playing && game.current === me;
    view = {
      mode: 'pileup',
      connection: link.connection(),
      handNumber: game.handNumber,
      step: mine ? 'play' : 'done',
      turn: relativeSeat(game, game.current),
      secondsLeft,
      secondsTotal: PILE_TURN_SECONDS,
      deadline: link.deadline(),
      paused: false,
      ...(link.severalDays() && { relaxed: true as const }),
      ...(game.race && { race: true as const }),
      you: {
        name: seats[me]!.name ?? name,
        points: you.points,
        ...(you.out && { out: true as const }),
      },
      opponents: otherSeats(me, game.players.length).map((seat) => {
        const other = game.players[seat]!;
        return {
          name: nameIn(seats, seat),
          avatarColor: OPPONENT_COLOR,
          ...(seats[seat]!.bot && { bot: true as const }),
          serverSeat: seat,
          handCount: other.handCount,
          points: other.points,
          ...(other.out && { out: true as const }),
        };
      }),
      hand: game.hand,
      playable: mine ? game.playable : [],
      drawn: mine && game.step === 'drawn',
      discardTop: game.discardTop,
      color: game.color,
      direction: game.direction,
      penalty: game.penalty,
      exposed: game.exposed === null ? null : relativeSeat(game, game.exposed),
      drawCount: game.drawCount,
      passOn: game.passOn,
      winner: game.winner === null ? null : relativeSeat(game, game.winner),
      lastEvent: link.error() ?? line,
      handSummary: endedHand?.event.handNumber === closedHand ? null : summaryOf(endedHand, game),
      joins: link.joins(),
      ...(recap !== null && { recap }),
    };
  }

  const client: PileClient = {
    view: () => view!,
    subscribe: link.subscribe,
    resign: link.resign,
    claimTimeout: link.claimTimeout,
    play(cardId, { color, call } = {}) {
      link.send({ type: 'play', cardId, ...(color && { color }), ...(call && { call }) });
    },
    draw: () => void link.send({ type: 'draw' }),
    keep: () => void link.send({ type: 'keep' }),
    take: () => void link.send({ type: 'take' }),
    call: () => void link.send({ type: 'call' }),
    catch: () => void link.send({ type: 'catch' }),
    closeHandSummary() {
      if (endedHand !== null) {
        closedHand = endedHand.event.handNumber;
        closedHands.write(closedHand);
      }
      link.notify();
    },
    result: () => result,
    rematch: link.rematch,
  };

  return {
    client,
    state(message: AnyStateMessage, _previous: AnyStateMessage | null, joined: boolean): void {
      secondsLeft =
        message.deadline === null
          ? PILE_TURN_SECONDS
          : Math.max(0, Math.ceil((message.deadline - Date.now()) / 1000));
      endedHand = endedHandOf(message.lastHandEnd ?? []) ?? endedHand;
      if (joined) {
        line = null;
        const { view: game, seats } = message;
        recap = describePileMoves(message.lastMoves ?? [], game.you, (seat) => nameIn(seats, seat));
      } else if (events.length > 0) {
        const { view: game, seats } = message;
        line = describeMove(events, game as PileView, (seat) => nameIn(seats, seat)) ?? line;
      }
      events = [];
    },
    events(message: AnyEventsMessage): void {
      events = message.events;
      endedHand = endedHandOf(events) ?? endedHand;
      const me = (link.latest()?.view as PileView | undefined)?.you;
      // A move of somebody else, or the end of your turn, makes the recap old.
      if (
        events.some((each) => each.type === 'turnEnded' || ('player' in each && each.player !== me))
      ) {
        recap = null;
      }
    },
    gameOver(message: GameOverMessage): void {
      closedHands.remove();
      const game = link.latest()?.view as PileView | undefined;
      if (game === undefined) return;
      const seats = link.seats();
      const them = otherSeats(game.you, game.players.length);
      const row = (seat: PlayerIndex, color: string): GameResult['players'][number] => {
        const playerName = seats[seat]!.name ?? (seat === game.you ? name : 'Opponent');
        return {
          name: playerName,
          initials: initials(playerName),
          avatarColor: color,
          milestonesDone: 0,
          points: game.players[seat]!.points,
          ...(message.places && { place: message.places[seat]! }),
          ...(message.left?.includes(seat) && { out: true as const }),
        };
      };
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
        rating: null,
        kpis: kpisOf(
          message,
          game.you,
          message.winner === game.you,
          game.race === true,
          link.severalDays(),
        ),
        replay: !link.sawPlay(),
        ...(link.endedAway() && { resumed: true }),
        fairShuffle: { seed: message.seed, seedHash: link.seedHash() },
      };
    },
    changed: render,
  };
}
