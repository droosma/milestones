import {
  type CardId,
  type Color,
  PILE_TURN_SECONDS,
  type PileCard,
  type PileFace,
  type PileView,
  type PlayerIndex,
  otherSeats,
} from '@milestones/engine';

import {
  type AnyEventsMessage,
  type AnyStateMessage,
  type GameConnection,
  OPPONENT_COLOR,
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
};

export type PileClient = Omit<SharedClient, 'view'> & {
  view(): PileTableView;
  play(cardId: CardId, options?: { color?: Color | undefined; call?: boolean }): void;
  draw(): void;
  keep(): void;
  take(): void;
  call(): void;
  catch(): void;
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

export function pileTable(link: GameConnection, name: string) {
  let events: PileEvent[] = [];
  let line: string | null = null;
  let secondsLeft = PILE_TURN_SECONDS;
  let view: PileTableView | null = null;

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
  };

  return {
    client,
    state(message: AnyStateMessage, _previous: AnyStateMessage | null, joined: boolean): void {
      secondsLeft =
        message.deadline === null
          ? PILE_TURN_SECONDS
          : Math.max(0, Math.ceil((message.deadline - Date.now()) / 1000));
      if (joined) {
        line = null;
      } else if (events.length > 0) {
        const { view: game, seats } = message;
        line = describeMove(events, game as PileView, (seat) => nameIn(seats, seat)) ?? line;
      }
      events = [];
    },
    events(message: AnyEventsMessage): void {
      events = message.events;
    },
    changed: render,
  };
}
