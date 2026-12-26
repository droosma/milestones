import { type Color, type PileCard, type PileFace, createPileDeck } from '@milestones/engine';

import { OPPONENT_COLOR } from './gameConnection';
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
  six: () =>
    scene({
      ...PENALTY,
      opponents: players(5),
      hand: MANY,
      direction: -1,
    }),
};

export function createFakePileClient(id: string): PileClient {
  const factory = PILE_SCENES[id];
  if (factory === undefined) {
    throw new Error('unknown scene');
  }
  const view = factory();
  const nothing = (): void => {};
  return {
    view: () => view,
    subscribe: () => nothing,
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
