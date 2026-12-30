import {
  DOZEN_COLUMNS,
  DOZEN_TURN_SECONDS,
  type DozenCard,
  type DozenView,
  type DozenViewSlot,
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
import type { GameResult } from './game';
import type { SharedClient, SharedView } from './tableContext';

export type DozenPlayerView = {
  name: string;
  avatarColor: string;
  bot?: true;
  serverSeat?: number;
  grid: DozenViewSlot[];
  points: number;
  out?: true;
};

export type DozenHeld = { from: 'draw' | 'discard'; card: DozenCard };

export type DozenTableView = Omit<SharedView, 'mode' | 'you' | 'opponents'> & {
  mode: 'dozen';
  handNumber: number;
  you: { name: string; grid: DozenViewSlot[]; points: number; out?: true };
  opponents: DozenPlayerView[];
  discardTop: DozenCard;
  drawCount: number;
  held: DozenHeld | null;
  discarding: boolean;
  closer: number | null;
  lastTurns: number[];
  winner: number | null;
  lastEvent: string | null;
  race?: true;
  joins: number;
  recap?: string;
};

export type DozenClient = Omit<SharedClient, 'view'> & {
  view(): DozenTableView;
  draw(): void;
  hold(): void;
  putBack(): void;
  discardDrawn(on: boolean): void;
  choose(slot: number): void;
  result(): GameResult | null;
  rematch(): void;
};

type Kept = { dozenTaken?: number | undefined; dozenDiscard?: number | undefined };

type DozenEvent = AnyEventsMessage['events'][number];

export function slotPlace(slot: number): string {
  return `row ${Math.floor(slot / DOZEN_COLUMNS) + 1}, column ${(slot % DOZEN_COLUMNS) + 1}`;
}

export function openSum(grid: readonly DozenViewSlot[]): number {
  return grid.reduce((sum, slot) => sum + (slot && slot !== 'down' ? slot.value : 0), 0);
}

const card = ({ value }: DozenCard): string =>
  `${value === 8 || value === 11 ? 'an' : 'a'} ${value}`;

function phraseOf(events: readonly DozenEvent[], player: PlayerIndex): string | null {
  const parts: string[] = [];
  for (const event of events) {
    if (!('player' in event) || event.player !== player) continue;
    if (event.type === 'swapped') {
      const from = event.source === 'discard' ? 'from the discard pile' : 'from the draw pile';
      parts.push(`put ${card(event.card)} ${from} for ${card(event.discarded)}`);
    } else if (event.type === 'turnedUp') {
      parts.push(`discarded ${card(event.discarded)} and turned up ${card(event.card)}`);
    } else if (event.type === 'columnCleared') {
      parts.push(`cleared a column of ${event.cards[0]!.value}`);
    } else if (event.type === 'left') {
      parts.push('left the game');
    }
  }
  if (parts.length > 0) return parts.join(' and ');
  return events.some((event) => event.type === 'drew' && event.player === player)
    ? 'drew a card'
    : null;
}

export function describeDozenMove(
  events: readonly DozenEvent[],
  me: PlayerIndex,
  nameOf: (seat: PlayerIndex) => string,
): string | null {
  const who = (seat: PlayerIndex): string => (seat === me ? 'You' : nameOf(seat));
  const ended = events.find((event) => event.type === 'handEnded');
  if (ended?.type === 'handEnded') {
    const scored = ended.points?.[me];
    return [
      `Hand ${ended.handNumber} ended`,
      scored !== undefined && `you scored ${scored}`,
      ended.doubled &&
        ended.wentOut !== null &&
        `${ended.wentOut === me ? 'your' : `${nameOf(ended.wentOut)}'s`} points were doubled`,
    ]
      .filter(Boolean)
      .join(', ');
  }
  const moved = events.find(
    (event) =>
      event.type === 'left' ||
      event.type === 'swapped' ||
      event.type === 'turnedUp' ||
      event.type === 'drew',
  );
  if (moved === undefined || !('player' in moved)) return null;
  return `${who(moved.player)} ${phraseOf(events, moved.player)!}`;
}

export function describeDozenMoves(
  events: readonly DozenEvent[],
  me: PlayerIndex,
  nameOf: (seat: PlayerIndex) => string,
): string | null {
  const others = new Set<PlayerIndex>();
  for (const event of events) {
    if ('player' in event && event.player !== me) others.add(event.player);
  }
  const lines = [...others].flatMap((seat) => {
    const phrase = phraseOf(events, seat);
    return phrase === null ? [] : [`${nameOf(seat)} ${phrase}.`];
  });
  return lines.length === 0 ? null : lines.join('\n');
}

export function dozenTable(link: GameConnection, name: string) {
  let events: DozenEvent[] = [];
  let line: string | null = null;
  let recap: string | null = null;
  let secondsLeft = DOZEN_TURN_SECONDS;
  let view: DozenTableView | null = null;
  const kept = (): Kept => link.kept<Kept>();
  const keep = (change: Kept): void => link.keep<Kept>(change);

  const nameIn = (seats: AnyStateMessage['seats'], seat: PlayerIndex): string =>
    seats[seat]!.name ?? 'Opponent';

  function heldIn(game: DozenView): DozenHeld | null {
    if (game.status !== 'playing' || game.current !== game.you) return null;
    if (game.step === 'drawn') {
      return game.drawn === null ? null : { from: 'draw', card: game.drawn };
    }
    return kept().dozenTaken === game.discardTop.id
      ? { from: 'discard', card: game.discardTop }
      : null;
  }

  function render(): void {
    const latest = link.latest();
    if (latest === null) return;
    const game = latest.view as DozenView;
    const seats = link.seats();
    const me = game.you;
    const you = game.players[me]!;
    const mine = game.status === 'playing' && game.current === me;
    const held = heldIn(game);
    view = {
      mode: 'dozen',
      connection: link.connection(),
      handNumber: game.handNumber,
      step: mine ? 'play' : 'done',
      turn: relativeSeat(game, game.current),
      secondsLeft,
      secondsTotal: DOZEN_TURN_SECONDS,
      deadline: link.deadline(),
      paused: false,
      ...(link.severalDays() && { relaxed: true as const }),
      ...(game.race && { race: true as const }),
      you: {
        name: seats[me]!.name ?? name,
        grid: you.grid,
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
          grid: other.grid,
          points: other.points,
          ...(other.out && { out: true as const }),
        };
      }),
      discardTop: game.discardTop,
      drawCount: game.drawCount,
      held,
      discarding: held?.from === 'draw' && kept().dozenDiscard === held.card.id,
      closer: game.closer === null ? null : relativeSeat(game, game.closer),
      lastTurns: game.lastTurns.map((seat) => relativeSeat(game, seat)),
      winner: game.winner === null ? null : relativeSeat(game, game.winner),
      lastEvent: link.error() ?? line,
      joins: link.joins(),
      ...(recap !== null && { recap }),
    };
  }

  const change = (next: Kept): void => {
    keep(next);
    link.notify();
  };

  const client: DozenClient = {
    view: () => view!,
    subscribe: link.subscribe,
    resign: link.resign,
    claimTimeout: link.claimTimeout,
    draw: () => void link.send({ type: 'draw' }),
    hold: () => change({ dozenTaken: view!.discardTop.id }),
    putBack: () => change({ dozenTaken: undefined }),
    discardDrawn: (on) => change({ dozenDiscard: on ? view!.held?.card.id : undefined }),
    choose(slot) {
      const { held, discarding } = view!;
      if (held === null) return;
      const type = held.from === 'discard' ? 'takeDiscard' : discarding ? 'flip' : 'place';
      link.send({ type, slot });
    },
    result: () => null,
    rematch: link.rematch,
  };

  return {
    client,
    state(message: AnyStateMessage, _previous: AnyStateMessage | null, joined: boolean): void {
      secondsLeft =
        message.deadline === null
          ? DOZEN_TURN_SECONDS
          : Math.max(0, Math.ceil((message.deadline - Date.now()) / 1000));
      const game = message.view as DozenView;
      const held = heldIn(game);
      if (held?.from !== 'discard' && kept().dozenTaken !== undefined) {
        keep({ dozenTaken: undefined });
      }
      if (held?.from !== 'draw' && kept().dozenDiscard !== undefined) {
        keep({ dozenDiscard: undefined });
      }
      const nameOf = (seat: PlayerIndex): string => nameIn(message.seats, seat);
      if (joined) {
        line = null;
        recap = describeDozenMoves(message.lastMoves ?? [], game.you, nameOf);
      } else if (events.length > 0) {
        line = describeDozenMove(events, game.you, nameOf) ?? line;
      }
      events = [];
    },
    events(message: AnyEventsMessage): void {
      events = message.events;
      const me = (link.latest()?.view as DozenView | undefined)?.you;
      if (events.some((each) => 'player' in each && each.player !== me)) recap = null;
    },
    gameOver(): void {},
    changed: render,
  };
}
