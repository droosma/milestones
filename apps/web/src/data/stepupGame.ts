import {
  STEPUP_TURN_SECONDS,
  type PlayerIndex,
  type StepupCard,
  type StepupSource,
  type StepupView,
  otherSeats,
} from '@milestones/engine';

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

export type StepupSeat = {
  pileTop: StepupCard | null;
  pileCount: number;
  discards: StepupCard[][];
  out?: true;
};

export type StepupPlayerView = StepupSeat & {
  name: string;
  avatarColor: string;
  bot?: true;
  serverSeat?: number;
};

export type StepupStep =
  | {
      type: 'built';
      seat: number;
      from: StepupSource['kind'];
      pile?: number;
      onto: number;
      card: StepupCard;
      number: number;
    }
  | { type: 'turned'; seat: number }
  | { type: 'setAside'; seat: number; onto: number; card: StepupCard }
  | { type: 'discarded'; seat: number; pile: number; card: StepupCard };

export type StepupMove = { id: number; steps: StepupStep[] };

export type StepupTableView = Omit<SharedView, 'mode' | 'you' | 'opponents'> & {
  mode: 'stepup';
  you: StepupSeat & { name: string };
  opponents: StepupPlayerView[];
  hand: StepupCard[];
  fits: StepupView['fits'];
  building: StepupView['building'];
  drawCount: number;
  selected: number | null;
  ending: boolean;
  held: number | null;
  winner: number | null;
  lastEvent: string | null;
  race?: true;
  joins: number;
  recap?: string;
  move?: StepupMove;
};

export type StepupClient = Omit<SharedClient, 'view'> & {
  view(): StepupTableView;
  tap(cardId: number): void;
  pick(cardId: number): void;
  drop(): void;
  build(onto: number): void;
  discard(pile: number): void;
  toggleEnd(): void;
  result(): GameResult | null;
  rematch(): void;
};

type Kept = {
  stepupCard?: number | undefined;
  stepupEnding?: true | undefined;
  stepupTurn?: string | undefined;
};

type StepupEvent = AnyEventsMessage['events'][number];

export function stepupCardName(card: StepupCard): string {
  return card.kind === 'wild' ? 'Wild' : `${card.color} ${card.value}`;
}

export function sourceOf(
  view: Pick<StepupTableView, 'hand' | 'you'>,
  cardId: number,
): StepupSource | null {
  if (view.hand.some((card) => card.id === cardId)) return { kind: 'hand', cardId };
  if (view.you.pileTop?.id === cardId) return { kind: 'own' };
  const pile = view.you.discards.findIndex((cards) => cards.at(-1)?.id === cardId);
  return pile === -1 ? null : { kind: 'discard', pile };
}

export function targetsOf(
  view: Pick<StepupTableView, 'hand' | 'you' | 'fits'>,
  cardId: number,
): number[] {
  const source = sourceOf(view, cardId);
  if (source === null) return [];
  return view.fits
    .filter(({ from }) => {
      if (from.kind === 'hand') return source.kind === 'hand' && from.cardId === cardId;
      if (from.kind === 'own') return source.kind === 'own';
      return source.kind === 'discard' && from.pile === source.pile;
    })
    .map(({ onto }) => onto);
}

function turnMark(game: StepupView): string {
  const { pileTop, discards } = game.players[game.you]!;
  return JSON.stringify([game.hand, pileTop, discards]);
}

function playedLine(name: string, count: number, left: number): string {
  const played = count === 0 ? 'no cards' : `${count} ${count === 1 ? 'card' : 'cards'}`;
  return `${name} played ${played}, ${left} left`;
}

export function describeStepupMoves(
  events: readonly StepupEvent[],
  me: PlayerIndex,
  nameOf: (seat: PlayerIndex) => string,
  leftOf: (seat: PlayerIndex) => number,
): string | null {
  const counts = new Map<PlayerIndex, number>();
  const gone = new Set<PlayerIndex>();
  for (const event of events) {
    if (!('player' in event) || event.player === me) continue;
    if (event.type === 'built') {
      counts.set(event.player, (counts.get(event.player) ?? 0) + 1);
    } else if (event.type === 'turnEnded') {
      counts.set(event.player, counts.get(event.player) ?? 0);
    } else if (event.type === 'left') {
      gone.add(event.player);
    }
  }
  const lines = [
    ...[...counts]
      .filter(([seat]) => !gone.has(seat))
      .map(([seat, count]) => `${playedLine(nameOf(seat), count, leftOf(seat))}.`),
    ...[...gone].map((seat) => `${nameOf(seat)} left the game.`),
  ];
  return lines.length === 0 ? null : lines.join('\n');
}

function stepsOf(events: readonly StepupEvent[], game: StepupView): StepupStep[] {
  const steps: StepupStep[] = [];
  for (const event of events) {
    if (event.type === 'built') {
      const { from, pile, onto, card, number } = event;
      const seat = relativeSeat(game, event.player);
      steps.push({
        type: 'built',
        seat,
        from,
        ...(pile !== undefined && { pile }),
        onto,
        card,
        number,
      });
    } else if (event.type === 'pileTurned') {
      steps.push({ type: 'turned', seat: relativeSeat(game, event.player) });
    } else if (event.type === 'setAside') {
      const built = steps.findLast((step) => step.type === 'built' && step.onto === event.onto);
      if (built?.type === 'built') {
        steps.push({ type: 'setAside', seat: built.seat, onto: event.onto, card: built.card });
      }
    } else if (event.type === 'discarded' && event.card !== undefined) {
      const seat = relativeSeat(game, event.player);
      steps.push({ type: 'discarded', seat, pile: event.pile!, card: event.card });
    }
  }
  return steps;
}

function kpisOf(message: GameOverMessage, game: StepupView, relaxed: boolean): KpiTile[] {
  const me = game.you;
  const { turnMs } = message.summary;
  const times =
    turnMs.length === 0
      ? { average: null, longest: null }
      : {
          average: turnMs.reduce((sum, ms) => sum + ms, 0) / turnMs.length,
          longest: Math.max(...turnMs),
        };
  const played = { label: 'Cards played', value: String(message.cardsPlayed?.[me] ?? 0) };
  const own = {
    label: 'Own pile',
    value: message.left?.includes(me) ? '–' : `${game.players[me]!.pileCount} left`,
  };
  return relaxed
    ? [played, own]
    : [
        { label: 'Avg turn', value: formatTurnTime(times.average) },
        played,
        { label: 'Longest turn', value: formatTurnTime(times.longest) },
        own,
      ];
}

export function stepupTable(link: GameConnection, name: string) {
  let events: StepupEvent[] = [];
  let line: string | null = null;
  let recap: string | null = null;
  let secondsLeft = STEPUP_TURN_SECONDS;
  let view: StepupTableView | null = null;
  let held: number | null = null;
  let move: StepupMove | undefined;
  let moveId = 0;
  let result: GameResult | null = null;
  const tally = new Map<PlayerIndex, number>();
  const kept = (): Kept => link.kept<Kept>();
  const keep = (change: Kept): void => link.keep<Kept>(change);

  const nameIn = (seats: AnyStateMessage['seats'], seat: PlayerIndex): string =>
    seats[seat]!.name ?? 'Opponent';

  function seatOf(game: StepupView, seat: PlayerIndex): StepupSeat {
    const { pileTop, pileCount, discards, out } = game.players[seat]!;
    return { pileTop, pileCount, discards, ...(out && { out }) };
  }

  function render(): void {
    const latest = link.latest();
    if (latest === null) return;
    const game = latest.view as StepupView;
    const seats = link.seats();
    const me = game.you;
    const mine = game.status === 'playing' && game.current === me;
    view = {
      mode: 'stepup',
      connection: link.connection(),
      step: mine ? 'play' : 'done',
      turn: relativeSeat(game, game.current),
      secondsLeft,
      secondsTotal: STEPUP_TURN_SECONDS,
      deadline: link.deadline(),
      paused: false,
      ...(link.severalDays() && { relaxed: true as const }),
      ...(game.race && { race: true as const }),
      you: { name: seats[me]!.name ?? name, ...seatOf(game, me) },
      opponents: otherSeats(me, game.players.length).map((seat) => ({
        name: nameIn(seats, seat),
        avatarColor: OPPONENT_COLOR,
        ...(seats[seat]!.bot && { bot: true as const }),
        serverSeat: seat,
        ...seatOf(game, seat),
      })),
      hand: game.hand,
      fits: game.fits,
      building: game.building,
      drawCount: game.drawCount,
      selected: mine ? (kept().stepupCard ?? null) : null,
      ending: mine && kept().stepupEnding === true,
      held: mine ? held : null,
      winner: game.winner === null ? null : relativeSeat(game, game.winner),
      lastEvent: link.error() ?? line,
      joins: link.joins(),
      ...(recap !== null && { recap }),
      ...(move !== undefined && { move }),
    };
  }

  const choose = (change: Kept): void => {
    keep({ ...change, stepupTurn: turnMark(link.latest()!.view as StepupView) });
    link.notify();
  };

  function build(cardId: number, onto: number): void {
    const from = sourceOf(view!, cardId);
    if (from === null) return;
    keep({ stepupCard: undefined, stepupEnding: undefined });
    link.send({ type: 'build', from, onto });
    link.notify();
  }

  function pick(cardId: number): void {
    held = cardId;
    choose({ stepupCard: cardId });
  }

  function drop(): void {
    if (held === null) return;
    held = null;
    choose({ stepupCard: undefined });
  }

  const client: StepupClient = {
    view: () => view!,
    subscribe: link.subscribe,
    resign: link.resign,
    claimTimeout: link.claimTimeout,
    rematch: link.rematch,
    result: () => result,
    pick,
    drop,
    tap(cardId) {
      const { selected, ending, hand, building, step } = view!;
      if (step !== 'play') return;
      if (selected === cardId) {
        choose({ stepupCard: undefined });
        return;
      }
      if (ending) {
        if (hand.some((card) => card.id === cardId)) choose({ stepupCard: cardId });
        return;
      }
      const targets = targetsOf(view!, cardId);
      if (targets.length === 0) return;
      if (new Set(targets.map((onto) => building[onto]!.number)).size === 1) {
        build(cardId, targets[0]!);
      } else {
        choose({ stepupCard: cardId });
      }
    },
    build(onto) {
      const { selected } = view!;
      if (selected !== null && targetsOf(view!, selected).includes(onto)) build(selected, onto);
    },
    discard(pile) {
      const { selected, ending, held, hand } = view!;
      if ((ending || held === selected) && hand.some((card) => card.id === selected)) {
        link.send({ type: 'endTurn', cardId: selected!, pile });
      }
    },
    toggleEnd() {
      if (view!.step !== 'play') return;
      if (view!.hand.length === 0) {
        link.send({ type: 'endTurnEmpty' });
        return;
      }
      choose({ stepupCard: undefined, stepupEnding: view!.ending ? undefined : true });
    },
  };

  function follow(game: StepupView, seats: AnyStateMessage['seats']): void {
    for (const event of events) {
      if (!('player' in event) || event.player === game.you) continue;
      const who = nameIn(seats, event.player);
      const left = game.players[event.player]!.pileCount;
      if (event.type === 'built') {
        const count = (tally.get(event.player) ?? 0) + 1;
        tally.set(event.player, count);
        line = playedLine(who, count, left);
      } else if (event.type === 'turnEnded') {
        if (!game.players[event.player]!.out) {
          line = playedLine(who, tally.get(event.player) ?? 0, left);
        }
        tally.delete(event.player);
      } else if (event.type === 'left') {
        line = `${who} left the game`;
      }
    }
  }

  return {
    client,
    state(message: AnyStateMessage, _previous: AnyStateMessage | null, joined: boolean): void {
      secondsLeft =
        message.deadline === null
          ? STEPUP_TURN_SECONDS
          : Math.max(0, Math.ceil((message.deadline - Date.now()) / 1000));
      const game = message.view as StepupView;
      const mine = game.status === 'playing' && game.current === game.you;
      if (!mine || kept().stepupTurn !== turnMark(game)) {
        held = null;
        keep({ stepupCard: undefined, stepupEnding: undefined });
      }
      move = undefined;
      if (joined) {
        line = null;
        tally.clear();
        for (const event of message.lastMoves ?? []) {
          if (!('player' in event) || event.player === game.you) continue;
          if (event.type === 'built') {
            tally.set(event.player, (tally.get(event.player) ?? 0) + 1);
          } else if (event.type === 'turnEnded') {
            tally.delete(event.player);
          }
        }
        recap = describeStepupMoves(
          message.lastMoves ?? [],
          game.you,
          (seat) => nameIn(message.seats, seat),
          (seat) => game.players[seat]!.pileCount,
        );
      } else {
        follow(game, message.seats);
        const steps = stepsOf(events, game);
        if (steps.length > 0) move = { id: ++moveId, steps };
      }
      events = [];
    },
    events(message: AnyEventsMessage): void {
      events = message.events;
      const me = (link.latest()?.view as StepupView | undefined)?.you;
      if (events.some((each) => 'player' in each && each.player !== me)) recap = null;
    },
    gameOver(message: GameOverMessage): void {
      const game = link.latest()?.view as StepupView | undefined;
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
          points: game.players[seat]!.pileCount,
          place: message.places?.[seat] ?? (message.winner === seat ? 1 : 2),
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
        hands: [],
        minutes: Math.round((message.endedAt - message.startedAt) / 60_000),
        players: [row(game.you, YOUR_COLOR), ...them.map((seat) => row(seat, OPPONENT_COLOR))],
        rating: null,
        kpis: kpisOf(message, game, link.severalDays()),
        replay: !link.sawPlay(),
        ...(link.endedAway() && { resumed: true }),
        fairShuffle: { seed: message.seed, seedHash: link.seedHash() },
      };
    },
    changed: render,
  };
}
