import { type Color, type PileCard, type PileFace, createPileDeck } from '@milestones/engine';

import { type GameResult, initials } from './game';
import { OPPONENT_COLOR, YOUR_COLOR } from './gameConnection';
import type { PileClient, PileTableView } from './pileGame';

const DECK = createPileDeck();

function card(kind: PileFace['kind'], color: Color | null, value?: number, nth = 0): PileCard {
  return DECK.filter(
    ({ face }) =>
      face.kind === kind &&
      face.color === color &&
      (face.kind !== 'number' || face.value === value),
  )[nth]!;
}

const NAMES = ['Mira', 'Ben', 'Noor', 'Sam', 'Ada'];

const players = (count: number): PileTableView['opponents'] =>
  NAMES.slice(0, count).map((name, index) => ({
    name,
    avatarColor: OPPONENT_COLOR,
    handCount: 3 + index * 2,
    points: 40 * index,
    serverSeat: index + 1,
  }));

const HAND: PileCard[] = [
  card('number', 'teal', 7),
  card('number', 'amber', 3),
  card('block', 'teal'),
  card('turn', 'violet'),
  card('plusTwo', 'coral'),
  card('wild', null),
  card('wildFour', null),
];

function scene(patch: Partial<PileTableView>): PileTableView {
  return {
    mode: 'pileup',
    connection: { you: 'connected', opponents: ['connected'] },
    handNumber: 2,
    step: 'play',
    turn: 0,
    secondsLeft: 42,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    you: { name: 'You', points: 65 },
    opponents: players(3),
    hand: HAND,
    playable: [HAND[0]!.id, HAND[2]!.id, HAND[5]!.id],
    drawn: false,
    discardTop: card('number', 'teal', 4),
    color: 'teal',
    direction: 1,
    penalty: null,
    exposed: null,
    drawCount: 61,
    passOn: true,
    winner: null,
    lastEvent: 'Noor played teal 4',
    handSummary: null,
    joins: 1,
    ...patch,
  };
}

const PENALTY: Partial<PileTableView> = {
  discardTop: card('wildFour', null, undefined, 1),
  color: 'violet',
  penalty: { count: 6, kind: 'wildFour' },
  playable: [HAND[6]!.id],
  lastEvent: 'Mira passed on 4: you face +6',
};

const MANY = [...HAND, ...DECK.filter((each) => !HAND.includes(each)).slice(1, 14)];

export const PILE_SCENES: Record<string, () => PileTableView> = {
  turn: () => scene({}),
  penalty: () => scene(PENALTY),
  caught: () =>
    scene({
      step: 'done',
      turn: 2,
      playable: [],
      exposed: 1,
      opponents: players(3).map((player, index) =>
        index === 0 ? { ...player, handCount: 1 } : player,
      ),
      lastEvent: 'Mira played teal 4',
    }),
  hand: () =>
    scene({
      opponents: players(3),
      you: { name: 'You', points: 190 },
      handSummary: {
        handNumber: 1,
        wentOut: 0,
        scored: 125,
        starter: 1,
        held: [
          { numbers: 0, twenties: 0, fifties: 0 },
          { numbers: 12, twenties: 1, fifties: 0 },
          { numbers: 3, twenties: 0, fifties: 1 },
          { numbers: 20, twenties: 1, fifties: 0 },
        ],
      },
    }),
  duel: () =>
    scene({
      opponents: players(1).map((player) => ({ ...player, bot: true })),
      step: 'done',
      turn: 1,
      playable: [],
    }),
  sixhand: () =>
    scene({
      opponents: players(5),
      handSummary: {
        handNumber: 1,
        wentOut: 1,
        scored: 125,
        starter: 1,
        held: Array.from({ length: 6 }, () => ({ numbers: 12, twenties: 1, fifties: 1 })),
      },
    }),
  result: () => scene({ opponents: players(1), winner: 0 }),
  group: () => scene({ winner: 0 }),
  six: () =>
    scene({
      ...PENALTY,
      opponents: players(5),
      hand: MANY,
      direction: -1,
    }),
};

const HANDS = [
  [125, 0, 0, 0],
  [0, 210, 0, 0],
  [190, 0, 0, 0],
  [0, 0, 64, 0],
  [205, 0, 0, 0],
];

function result(view: PileTableView): GameResult {
  const seats = [view.you, ...view.opponents];
  const hands = HANDS.map((hand) => hand.slice(0, seats.length));
  const totals = seats.map((_, seat) => hands.reduce((sum, hand) => sum + hand[seat]!, 0));
  return {
    winner: 0,
    endReason: 'completed',
    rematchAsked: { you: false, opponents: view.opponents.map(() => false) },
    rematchGameId: null,
    hands: hands.map(([you, ...opponents]) => ({ you: you!, opponents })),
    minutes: 14,
    players: seats.map(({ name }, seat) => ({
      name,
      initials: initials(name),
      avatarColor: seat === 0 ? YOUR_COLOR : OPPONENT_COLOR,
      milestonesDone: 0,
      points: totals[seat]!,
      ...(seats.length > 2 && {
        place: totals.filter((total) => total > totals[seat]!).length + 1,
      }),
    })),
    rating: null,
    kpis: [
      { label: 'Avg turn', value: '6 s' },
      { label: 'Hands won', value: '3' },
      { label: 'Points', value: String(totals[0]) },
      { label: 'Best hand', value: '205' },
    ],
    fairShuffle: { seed: 'preview', seedHash: null },
  };
}

export function createFakePileClient(id: string): PileClient {
  const factory = PILE_SCENES[id];
  if (factory === undefined) {
    throw new Error('unknown scene');
  }
  let view = factory();
  const over = view.winner === null ? null : result(view);
  const listeners = new Set<() => void>();
  const nothing = (): void => {};
  return {
    view: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    result: () => over,
    rematch: nothing,
    closeHandSummary: () => {
      view = { ...view, handSummary: null };
      listeners.forEach((listener) => listener());
    },
    resign: nothing,
    claimTimeout: nothing,
    play: nothing,
    draw: nothing,
    keep: nothing,
    take: nothing,
    call: nothing,
    catch: nothing,
  };
}
